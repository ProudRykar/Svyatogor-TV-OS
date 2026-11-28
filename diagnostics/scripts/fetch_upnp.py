#!/usr/bin/env python3
"""Read-only fetch of Samsung UPnP device descriptions and SCPD XML."""
import socket, os, re, xml.etree.ElementTree as ET
from urllib.parse import urljoin

HOST = "192.168.88.249"
BASE = "/home/proudrykar/Develop/TV_proshivka/diagnostics/upnp"
os.makedirs(BASE, exist_ok=True)

def http_get(path, port=7676, timeout=6):
    req = ("GET %s HTTP/1.1\r\nHost: %s:%d\r\nConnection: close\r\n\r\n" %
           (path, HOST, port)).encode()
    s = socket.create_connection((HOST, port), timeout=timeout)
    s.settimeout(timeout)
    s.sendall(req)
    buf = b""
    while True:
        try:
            chunk = s.recv(8192)
        except socket.timeout:
            break
        if not chunk:
            break
        buf += chunk
        if len(buf) > 200000:
            break
    s.close()
    head, _, body = buf.partition(b"\r\n\r\n")
    return head.decode(errors="replace"), body

def save(tag, head, body):
    with open(os.path.join(BASE, tag + ".headers.txt"), "w") as f:
        f.write(head + "\n")
    with open(os.path.join(BASE, tag + ".body.xml"), "wb") as f:
        f.write(body)
    return len(body)

summary = []
locations = ["/smp_2_", "/smp_6_", "/smp_10_", "/smp_18_"]
for loc in locations:
    tag = loc.strip("/_").replace("/", "_")
    print("=== FETCH", loc, "===")
    try:
        head, body = http_get(loc)
    except Exception as e:
        print("ERROR:", type(e).__name__, e)
        summary.append((loc, "ERROR", str(e)))
        continue
    n = save(tag, head, body)
    print(head.splitlines()[0] if head else "(no headers)", "body bytes:", n)
    info = {"location": loc, "bytes": n}
    try:
        root = ET.fromstring(body)
        ns = {"d": "urn:schemas-upnp-org:device-1-0"}
        dev = root.find(".//d:device", ns)
        if dev is not None:
            def txt(name):
                e = dev.find("d:" + name, ns)
                return e.text.strip() if e is not None and e.text else ""
            for k in ["deviceType", "friendlyName", "manufacturer", "manufacturerURL",
                      "modelDescription", "modelName", "modelNumber", "modelURL",
                      "serialNumber", "UDN", "presentationURL"]:
                info[k] = txt(k)
        svcs = []
        for svc in root.findall(".//d:service", ns):
            def st(name):
                e = svc.find("d:" + name, ns)
                return e.text.strip() if e is not None and e.text else ""
            svcs.append({"serviceType": st("serviceType"), "serviceId": st("serviceId"),
                         "SCPDURL": st("SCPDURL"), "controlURL": st("controlURL"),
                         "eventSubURL": st("eventSubURL")})
        info["services"] = svcs
        print("  friendlyName:", info.get("friendlyName"))
        print("  modelName:", info.get("modelName"), "modelNumber:", info.get("modelNumber"))
        print("  UDN:", info.get("UDN"))
        print("  presentationURL:", info.get("presentationURL"))
        for s in svcs:
            print("  SERVICE:", s["serviceType"], "SCPD:", s["SCPDURL"])
    except Exception as e:
        print("  XML parse ERROR:", type(e).__name__, e)
        info["parse_error"] = str(e)
    summary.append(info)

# Fetch SCPD URLs (read-only) and list actions
scpd_results = []
seen = set()
for info in summary:
    if not isinstance(info, dict) or "services" not in info:
        continue
    for s in info["services"]:
        u = s.get("SCPDURL", "")
        if not u or u in seen:
            continue
        seen.add(u)
        path = urljoin("http://%s:7676%s" % (HOST, info["location"]), u)
        path = path.replace("http://%s:7676" % HOST, "")
        print("=== SCPD", path, "===")
        try:
            head, body = http_get(path)
            print(head.splitlines()[0] if head else "(no headers)", "bytes:", len(body))
            tag = "scpd_" + re.sub(r'[^A-Za-z0-9]+', '_', path).strip('_')
            save(tag, head, body)
            actions = []
            try:
                r = ET.fromstring(body)
                for a in r.findall(".//{urn:schemas-upnp-org:service-1-0}action"):
                    nm = a.find("{urn:schemas-upnp-org:service-1-0}name")
                    args = []
                    for arg in a.findall(".//{urn:schemas-upnp-org:service-1-0}argument"):
                        an = arg.find("{urn:schemas-upnp-org:service-1-0}name")
                        dr = arg.find("{urn:schemas-upnp-org:service-1-0}direction")
                        args.append("%s:%s" % (dr.text if dr is not None else "?",
                                               an.text if an is not None else "?"))
                    actions.append({"name": nm.text if nm is not None else "?",
                                    "args": args})
            except Exception as e:
                print("  SCPD XML parse ERROR:", e)
            for a in actions:
                print("  ACTION:", a["name"], "(", ", ".join(a["args"]), ")")
            scpd_results.append({"path": path, "actions": actions})
        except Exception as e:
            print("  SCPD FETCH ERROR:", type(e).__name__, e)
            scpd_results.append({"path": path, "error": str(e)})

with open(os.path.join(BASE, "parsed_summary.txt"), "w") as f:
    import pprint
    f.write(pprint.pformat({"devices": summary, "scpd": scpd_results}, width=120))
print("Saved:", os.path.join(BASE, "parsed_summary.txt"))
