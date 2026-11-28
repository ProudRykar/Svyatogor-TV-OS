#!/usr/bin/env python3
"""
Svyatogor TV OS — read-only UPnP SOAP diagnostic for Samsung UE32ES6307.

Rules enforced:
  * HTTP GET only for XML preparation; POST only for explicitly whitelisted Get* actions.
  * No state-changing actions, no auth bypass, no arbitrary actions.
  * 5 s timeout, sequential requests, >=0.5 s interval, max 1 retry on network error.
  * Abort if any XML cannot be parsed; never ignore SOAP Faults.
  * No passwords / PINs / tokens are read or stored.
"""
import json
import pathlib
import sys
import time
import xml.etree.ElementTree as ET

import requests

HOST = "192.168.88.249"
PORT = 7676  # SSDP-advertised LOCATION port; port 80 returns 403 for /smp_*
BASE = pathlib.Path("/home/proudrykar/Develop/TV_proshivka/diagnostics")
DEV = BASE / "device"
RAW = BASE / "soap/raw"
PARSED = BASE / "soap/parsed"
ERRORS = BASE / "soap/errors"
REPORT = BASE / "report"
RESULTS_PATH = REPORT / "results.json"
SLEEP = 0.5
TIMEOUT = 5

D = "{urn:schemas-upnp-org:device-1-0}"     # device description namespace
S = "{urn:schemas-upnp-org:service-1-0}"    # SCPD namespace
E = "{http://schemas.xmlsoap.org/soap/envelope/}"

# The exact allow-list from the task. Anything else is never sent.
ALLOWED = {
    "MainTVAgent2": [
        "GetAvailableActions", "GetCurrentMainTVChannel", "GetCurrentExternalSource",
        "GetSourceList", "GetCurrentProgramInformationURL", "GetCurrentContentRecognition",
        "GetChannelListURL", "GetScheduleListURL", "GetCurrentBrowserURL",
        "GetMBRDeviceList", "GetDTVInformation", "GetAVOffStatus", "GetBannerInformation",
    ],
    "RenderingControl": [
        "GetVolume", "GetMute", "GetBrightness", "GetContrast", "GetSharpness",
        "GetColorTemperature", "X_GetAudioSelection", "X_GetVideoSelection",
    ],
    "ConnectionManager": [
        "GetProtocolInfo", "GetCurrentConnectionIDs", "GetCurrentConnectionInfo",
    ],
    "AVTransport": [
        "GetMediaInfo", "GetTransportInfo", "GetPositionInfo", "GetDeviceCapabilities",
        "GetTransportSettings", "GetCurrentTransportActions",
    ],
}

# Service -> (device description, SCPD, expected control URL)
SERVICE_FILES = {
    "MainTVAgent2": ("smp_10_", "smp_11_", "/smp_12_"),
    "RenderingControl": ("smp_18_", "smp_19_", "/smp_20_"),
    "ConnectionManager": ("smp_18_", "smp_22_", "/smp_23_"),
    "AVTransport": ("smp_18_", "smp_25_", "/smp_26_"),
}

# Extra hard barrier: even if an action name slipped into ALLOWED, never send these.
FORBIDDEN_PREFIXES = (
    "Set", "Start", "Stop", "Play", "Pause", "Seek", "Next", "Previous",
    "Send", "Run", "Delete", "Modify", "Edit", "Reorder", "Enforce",
    "Check", "Add", "Change", "Prepare", "ConnectionComplete", "Select",
    "X_Update",
)
FORBIDDEN_EXACT = {
    "SetMainTVChannel", "SetMainTVSource", "SetVolume", "SetMute", "SendKeyCode",
    "RunBrowser", "SendBrowserCommand", "Play", "Stop", "Pause", "Seek", "Next",
    "Previous", "StartInstantRecording", "DeleteSchedule", "CheckPIN", "EnforceAKE",
    "SetBrightness", "SetContrast", "SetSharpness", "SetColorTemperature",
}

# Only these input arguments are accepted as read-only query selectors.
SAFE_INPUTS = {"InstanceID", "Channel", "ConnectionID"}

REASONS = {
    "MainTVAgent2": "SCPD: only 'out' args (Result + informational value); no input selectors; not in forbidden list.",
    "RenderingControl": "SCPD: 'in' args are query selectors only (InstanceID / Channel); 'out' args are Current* values; no Set action.",
    "ConnectionManager": "SCPD: no input args for GetProtocolInfo/GetCurrentConnectionIDs; GetCurrentConnectionInfo takes only a ConnectionID obtained from a previous read; no Prepare/Complete.",
    "AVTransport": "SCPD: 'in' arg is InstanceID (query selector); all 'out' args are informational Get* values; no transport-changing action.",
}

NEGATIVE_OUTPUT_NAMES = {"Result"}  # informational status marker, not a value by itself


def install_dirs():
    for d in (RAW, PARSED, ERRORS, REPORT):
        d.mkdir(parents=True, exist_ok=True)


def parse_all_xml():
    """Parse every prepared XML; raise if anything is malformed."""
    parsed = {}
    for service, (desc, scpd, control) in SERVICE_FILES.items():
        desc_path = DEV / "descriptions" / (desc + ".xml")
        scpd_path = DEV / "scpd" / (scpd + ".xml")
        try:
            desc_root = ET.parse(desc_path).getroot()
            scpd_root = ET.parse(scpd_path).getroot()
        except Exception as exc:
            raise RuntimeError("XML parse failed for %s: %s" % (service, exc))

        # Exact serviceType from device description, matched by SCPDURL (never guessed).
        service_type = None
        control_url = None
        for svc in desc_root.findall(".//" + D + "service"):
            if (svc.findtext(D + "SCPDURL") or "").strip() == "/" + scpd:
                service_type = (svc.findtext(D + "serviceType") or "").strip()
                control_url = (svc.findtext(D + "controlURL") or "").strip()
        if not service_type or not control_url:
            raise RuntimeError("%s: serviceType/controlURL not found in device XML" % service)
        if control_url != control:
            raise RuntimeError("%s: controlURL %r != expected %r" % (service, control_url, control))

        state_vars = {}
        for v in scpd_root.findall(".//" + S + "stateVariable"):
            name = (v.findtext(S + "name") or "").strip()
            allowed_values = [x.text for x in v.findall(".//" + S + "allowedValue")]
            state_vars[name] = {
                "dataType": v.findtext(S + "dataType"),
                "allowedValueList": allowed_values,
            }

        actions = {}
        for a in scpd_root.findall(".//" + S + "action"):
            name = (a.findtext(S + "name") or "").strip()
            inputs, outputs = [], []
            for arg in a.findall(S + "argumentList/" + S + "argument"):
                aname = (arg.findtext(S + "name") or "").strip()
                direction = arg.findtext(S + "direction")
                var = (arg.findtext(S + "relatedStateVariable") or "").strip()
                detail = {
                    "name": aname,
                    "direction": direction,
                    "relatedStateVariable": var,
                    "dataType": state_vars.get(var, {}).get("dataType"),
                    "allowedValueList": state_vars.get(var, {}).get("allowedValueList", []),
                }
                (inputs if direction == "in" else outputs).append(detail)
            actions[name] = {"inputs": inputs, "outputs": outputs}

        parsed[service] = {
            "serviceType": service_type,
            "controlURL": control_url,
            "scpd": scpd,
            "actions": actions,
            "stateVariables": state_vars,
        }
    return parsed


def classify(service, action, spec, connection_id=None):
    """Return (is_safe, reason, input_values). Never guess."""
    if action not in ALLOWED[service]:
        return False, "not in the explicit allow-list", {}
    if action in FORBIDDEN_EXACT or action.startswith(FORBIDDEN_PREFIXES):
        return False, "matches forbidden state-changing pattern", {}
    if action not in spec["actions"]:
        return False, "action absent from SCPD — not sending", {}
    details = spec["actions"][action]
    for arg in details["inputs"]:
        if arg["name"] not in SAFE_INPUTS:
            return False, "unrecognised input argument %r — ambiguous safety" % arg["name"], {}
    if not details["outputs"]:
        return False, "no declared output arguments — ambiguous purpose", {}

    values = {}
    for arg in details["inputs"]:
        name = arg["name"]
        if name == "InstanceID":
            # Standard UPnP primary instance; SCPD has no allowedValueList for it.
            if arg["allowedValueList"]:
                values[name] = str(arg["allowedValueList"][0])
            else:
                values[name] = "0"
        elif name == "Channel":
            if arg["allowedValueList"]:
                values[name] = str(arg["allowedValueList"][0])
            else:
                return False, "Channel has no SCPD allowed value — ambiguous", {}
        elif name == "ConnectionID":
            if connection_id is None:
                return False, "ConnectionID must come from GetCurrentConnectionIDs first", {}
            values[name] = str(connection_id)
    return True, REASONS[service], values


def envelope(service_type, action, values):
    body = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
        's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">'
        "<s:Body>"
        '<u:%s xmlns:u="%s">%s</u:%s>'
        "</s:Body></s:Envelope>"
    ) % (
        action, service_type,
        "".join("<%s>%s</%s>" % (k, v, k) for k, v in values.items()),
        action,
    )
    return body.encode("utf-8")


def parse_response(body, service_type, action):
    """Return (outputs, fault, error)."""
    try:
        root = ET.fromstring(body)
    except Exception as exc:
        return None, None, "XML parse error: %s" % exc

    fault = root.find(".//" + E + "Fault")
    if fault is not None:
        code = fault.findtext(".//faultcode") or fault.findtext(".//" + E + "faultcode") or ""
        text = fault.findtext(".//faultstring") or fault.findtext(".//" + E + "faultstring") or ""
        detail = {}
        upnp_err = fault.find(".//{urn:schemas-upnp-org:control-1-0}UPnPError")
        if upnp_err is not None:
            detail = {
                "errorCode": upnp_err.findtext("{urn:schemas-upnp-org:control-1-0}errorCode"),
                "errorDescription": upnp_err.findtext("{urn:schemas-upnp-org:control-1-0}errorDescription"),
            }
        return None, {"faultcode": code, "faultstring": text, "upnpError": detail}, None

    resp = root.find(".//{%s}%sResponse" % (service_type, action))
    if resp is None:
        # Some stacks omit the namespace on the response element.
        for candidate in root.iter():
            if candidate.tag.split("}")[-1] == action + "Response":
                resp = candidate
                break
    if resp is None:
        return None, None, "no <%sResponse> element in SOAP body" % action

    outputs = {}
    for child in resp:
        outputs[child.tag.split("}")[-1]] = child.text if child.text is not None else ""
    return outputs, None, None


def main():
    install_dirs()
    session = requests.Session()  # no Retry adapter: automatic retries disabled
    session.headers.clear()
    results = []
    last_request = 0.0
    mode = sys.argv[1] if len(sys.argv) > 1 else "full"
    if mode not in ("full", "connection-info-only"):
        raise RuntimeError("unknown mode %r" % mode)

    print("=== Preparation: parsing downloaded XML ===")
    spec_by_service = parse_all_xml()
    for service, spec in spec_by_service.items():
        print("  %-18s serviceType=%s controlURL=%s actions_in_scpd=%d" % (
            service, spec["serviceType"], spec["controlURL"], len(spec["actions"])))
    print("=== Starting read-only SOAP requests (timeout=5s, interval>=0.5s) ===\n")

    def record(service, action, spec, status, *, http_status=None, success=False,
               duration_ms=0, inputs=None, outputs=None, raw_file="", error=None,
               safety="", fault=None, retries=0):
        item = {
            "service": service,
            "action": action,
            "control_url": spec["controlURL"],
            "soap_action": '"%s#%s"' % (spec["serviceType"], action),
            "http_status": http_status,
            "success": success,
            "duration_ms": duration_ms,
            "input_arguments": inputs or {},
            "output_arguments": outputs or {},
            "raw_response_file": raw_file,
            "error": error,
            "safety_classification": safety,
            "status": status,
            "soap_fault": fault,
            "retries": retries,
        }
        results.append(item)
        (PARSED / ("%s__%s.json" % (service, action))).write_text(
            json.dumps(item, ensure_ascii=False, indent=2), encoding="utf-8")
        if status not in ("SUCCESS", "SKIPPED"):
            (ERRORS / ("%s__%s.txt" % (service, action))).write_text(
                "status=%s\nerror=%s\nfault=%s\n" % (status, error, fault), encoding="utf-8")
        print("[%-11s] %-18s %-32s http=%s out=%s\n" % (
            status, service, action, http_status,
            json.dumps(outputs or {}, ensure_ascii=False)[:220]))

    def send(service, action, values, safety_reason):
        nonlocal last_request
        spec = spec_by_service[service]
        url = "http://%s:%d%s" % (HOST, PORT, spec["controlURL"])
        soap_action = '"%s#%s"' % (spec["serviceType"], action)
        payload = envelope(spec["serviceType"], action, values)
        print("[PREPARE] action=%s" % action)
        print("          url=%s" % url)
        print("          SOAPAction=%s" % soap_action)
        print("          arguments=%s" % json.dumps(values, ensure_ascii=False))
        print("          read-only reason: %s" % safety_reason)

        wait = SLEEP - (time.monotonic() - last_request)
        if wait > 0:
            time.sleep(wait)

        raw_name = "%s__%s" % (service, action)
        retries = 0
        started = time.monotonic()
        response = None
        last_error = None
        while True:
            try:
                response = session.post(
                    url,
                    data=payload,
                    headers={
                        "Content-Type": 'text/xml; charset="utf-8"',
                        "SOAPAction": soap_action,
                        "Connection": "close",
                    },
                    timeout=TIMEOUT,
                )
                last_error = None
                break
            except (requests.exceptions.Timeout, requests.exceptions.ConnectionError) as exc:
                last_error = "%s: %s" % (type(exc).__name__, exc)
                retries += 1
                if retries > 1:
                    break
                time.sleep(SLEEP)
            except requests.exceptions.RequestException as exc:
                last_error = "%s: %s" % (type(exc).__name__, exc)
                break
        duration_ms = int((time.monotonic() - started) * 1000)
        last_request = time.monotonic()

        (RAW / (raw_name + ".request.xml")).write_bytes(payload)
        if response is not None:
            (RAW / (raw_name + ".headers.txt")).write_text(
                "HTTP_STATUS: %s\nURL: %s\nSOAPAction: %s\n%s\n" % (
                    response.status_code, url, soap_action,
                    "\n".join("%s: %s" % kv for kv in response.headers.items())),
                encoding="utf-8")
            (RAW / (raw_name + ".response.xml")).write_bytes(response.content)
            raw_file = str(RAW / (raw_name + ".response.xml"))
            status_code = response.status_code
            body = response.content
        else:
            (RAW / (raw_name + ".headers.txt")).write_text(
                "NO_RESPONSE\nERROR: %s\n" % last_error, encoding="utf-8")
            (RAW / (raw_name + ".response.xml")).write_bytes(b"")
            raw_file = str(RAW / (raw_name + ".response.xml"))
            status_code = None
            body = b""

        if response is None:
            status = "TIMEOUT" if "Timeout" in (last_error or "") else "HTTP_ERROR"
            record(service, action, spec, status, http_status=status_code,
                   duration_ms=duration_ms, inputs=values, raw_file=raw_file,
                   error=last_error, safety="READ_ONLY", retries=retries)
            return None

        outputs, fault, parse_error = parse_response(body, spec["serviceType"], action)
        # A SOAP Fault takes precedence over HTTP 500 (UPnP commonly uses 500 + Fault).
        if fault is not None:
            record(service, action, spec, "SOAP_FAULT", http_status=status_code,
                   duration_ms=duration_ms, inputs=values, raw_file=raw_file,
                   error="SOAP Fault received", safety="READ_ONLY", fault=fault,
                   retries=retries)
            return None
        if status_code < 200 or status_code >= 300:
            record(service, action, spec, "HTTP_ERROR", http_status=status_code,
                   duration_ms=duration_ms, inputs=values, raw_file=raw_file,
                   error="HTTP status %s; %s" % (status_code, parse_error or ""),
                   safety="READ_ONLY", fault=fault, retries=retries)
            return None
        if parse_error is not None:
            record(service, action, spec, "PARSE_ERROR", http_status=status_code,
                   duration_ms=duration_ms, inputs=values, raw_file=raw_file,
                   error=parse_error, safety="READ_ONLY", retries=retries)
            return None
        record(service, action, spec, "SUCCESS", http_status=status_code, success=True,
               duration_ms=duration_ms, inputs=values, outputs=outputs,
               raw_file=raw_file, safety="READ_ONLY", retries=retries)
        return outputs

    def connection_id_from_prior(prior_results):
        """Only a ConnectionID actually returned by GetCurrentConnectionIDs is accepted."""
        conn_item = next((r for r in prior_results
                          if r["service"] == "ConnectionManager"
                          and r["action"] == "GetCurrentConnectionIDs"), None)
        if conn_item is None or conn_item.get("status") != "SUCCESS":
            return None, "GetCurrentConnectionIDs did not succeed — no ConnectionID available"
        raw_ids = conn_item.get("output_arguments", {}).get("ConnectionIDs", "")
        ids = [x.strip() for x in raw_ids.replace(",", " ").split() if x.strip().isdigit()]
        if not ids:
            return None, "GetCurrentConnectionIDs returned no numeric ConnectionID"
        return ids[0], None

    if mode == "connection-info-only":
        # One-action continuation: no other request is re-sent.
        prior = json.loads(RESULTS_PATH.read_text(encoding="utf-8"))
        conn_id, reason = connection_id_from_prior(prior)
        if conn_id is None:
            print("SKIPPED GetCurrentConnectionInfo: %s" % reason)
            return 0
        safe, reason, values = classify("ConnectionManager", "GetCurrentConnectionInfo",
                                        spec_by_service["ConnectionManager"], connection_id=conn_id)
        if not safe:
            print("SKIPPED GetCurrentConnectionInfo: %s" % reason)
            return 0
        old_index = next(i for i, x in enumerate(prior)
                         if x["service"] == "ConnectionManager"
                         and x["action"] == "GetCurrentConnectionInfo"
                         and x["status"] == "SKIPPED")
        results[:] = [x for i, x in enumerate(prior) if i != old_index]
        send("ConnectionManager", "GetCurrentConnectionInfo", values,
             reason + " ConnectionID=%s taken from GetCurrentConnectionIDs." % conn_id)
        new_item = results.pop()
        results.insert(old_index, new_item)
    else:
        # Requests in the exact order given by the task.
        for service in ("MainTVAgent2", "RenderingControl", "ConnectionManager", "AVTransport"):
            spec = spec_by_service[service]
            for action in ALLOWED[service]:
                conn_id = None
                if action == "GetCurrentConnectionInfo":
                    conn_id, err = connection_id_from_prior(results)
                    if conn_id is None:
                        print("[PREPARE] action=%s -> SKIPPED (%s)\n" % (action, err))
                        record(service, action, spec, "SKIPPED", inputs={}, error=err,
                               safety="READ_ONLY")
                        continue
                safe, reason, values = classify(service, action, spec, connection_id=conn_id)
                if not safe:
                    print("[PREPARE] action=%s -> SKIPPED (%s)\n" % (action, reason))
                    record(service, action, spec, "SKIPPED", inputs=values,
                           error=reason, safety="UNSAFE_OR_AMBIGUOUS")
                    continue
                if conn_id is not None:
                    reason += " ConnectionID=%s taken from GetCurrentConnectionIDs." % conn_id
                send(service, action, values, reason)

    out_json = RESULTS_PATH
    out_json.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n=== DONE. results.json: %s ===" % out_json)
    summary = {k: 0 for k in ("SUCCESS", "SOAP_FAULT", "HTTP_ERROR", "TIMEOUT", "SKIPPED", "PARSE_ERROR")}
    for r in results:
        summary[r["status"]] = summary.get(r["status"], 0) + 1
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print("ABORTED before sending anything: %s: %s" % (type(exc).__name__, exc), file=sys.stderr)
        sys.exit(2)
