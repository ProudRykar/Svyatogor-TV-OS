#!/usr/bin/env python3
"""
Svyatogor TV OS — stage 3: Samsung Legacy Remote Control handshake only.

Sends ONE documented legacy handshake to TCP 55000, reads the TV response,
then closes the socket. No key codes, no control packets, no reconnects.

Legacy format (samsungctl / sc0ty 2012 reverse-engineering):
    serialize(s) = [len(base64(s))][0x00][base64(s)]
    payload      = 64 00 + serialize(description) + serialize(id) + serialize(name)
    packet       = 00 00 00 + [len(payload)][0x00] + payload

TV response:
    [3-byte header: 00 + 2-byte little-endian TV-name length][TV name]
    [2-byte little-endian response length][response]
    64 00 01 00 = access granted; 64 00 00 00 = denied;
    0A ...      = waiting for confirmation on TV; 65 ... = cancelled/timeout.
"""
import argparse
import base64
import datetime
import json
import pathlib
import socket
import struct
import sys
import time

HOST = "192.168.88.249"
PORT = 55000
TIMEOUT = 5
BASE = pathlib.Path(__file__).resolve().parent
RAW = BASE / "raw"
REPORT = BASE / "report"

# Non-secret client identification only. No MAC, PIN, token or password is stored.
DESCRIPTION = "Svyatogor TV OS"
CLIENT_ID = "192.168.88.254"       # IP of this diagnostic host, not the TV
NAME = "Svyatogor Diagnostics"


def serialize(value, raw=False):
    data = value.encode("utf-8") if isinstance(value, str) else value
    if not raw:
        data = base64.b64encode(data)
    return bytes([len(data)]) + b"\x00" + data


def build_handshake():
    payload = b"\x64\x00" + serialize(DESCRIPTION) + serialize(CLIENT_ID) + serialize(NAME)
    packet = b"\x00\x00\x00" + serialize(payload, raw=True)
    return packet, payload


def describe_packet(packet, payload):
    """Human-readable field breakdown of the exact bytes that will be sent."""
    lines = [
        "Legacy Remote Control handshake — field breakdown",
        "",
        "1) Outer frame",
        "   00                       datagram type (legacy handshake)",
        "   00 00                    app-name length = 0 (empty app identifier)",
        "   %02x                       payload length = %d bytes" % (packet[3], packet[3]),
        "   00                       separator",
        "2) Payload",
        "   64 00                    handshake opcode (0x64 = 100) + subtype",
    ]
    offset = 5
    for label, value in (("description", DESCRIPTION), ("id", CLIENT_ID), ("name", NAME)):
        encoded = base64.b64encode(value.encode("utf-8"))
        field = serialize(value)
        lines.append("   %02x 00 %s  %s, base64(%r)" % (
            field[0], encoded.hex(), label, value))
        offset += len(field)
    return "\n".join(lines)


def recv_exact(sock, count):
    chunks = []
    remaining = count
    while remaining > 0:
        part = sock.recv(remaining)
        if not part:
            raise ConnectionError("TV closed connection while reading %d bytes" % count)
        chunks.append(part)
        remaining -= len(part)
    return b"".join(chunks)


def parse_response(sock):
    header = recv_exact(sock, 3)
    name_len = struct.unpack("<H", header[1:3])[0]
    tv_name = recv_exact(sock, name_len)
    resp_len = struct.unpack("<H", recv_exact(sock, 2))[0]
    response = recv_exact(sock, resp_len)
    return {"header": header, "tv_name": tv_name, "response": response}


def classify(response):
    if response == b"\x64\x00\x01\x00":
        return "ACCESS_GRANTED"
    if response == b"\x64\x00\x00\x00":
        return "ACCESS_DENIED"
    if response[:1] == b"\x0a":
        return "AWAITING_TV_CONFIRMATION"
    if response[:1] == b"\x65":
        return "CONFIRMATION_CANCELLED"
    if response == b"\x00\x00\x00\x00":
        return "CONTROL_ACCEPTED_UNEXPECTED"
    return "UNKNOWN_RESPONSE"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--print-only", action="store_true",
                        help="only show the handshake bytes; do not connect")
    parser.add_argument("--wait-for-tv-confirmation", type=int, default=0, metavar="SECONDS",
                        help="if TV answers 0x0A, keep reading (no new handshake) up to SECONDS "
                             "while the operator confirms on the TV screen")
    args = parser.parse_args()

    RAW.mkdir(parents=True, exist_ok=True)
    REPORT.mkdir(parents=True, exist_ok=True)
    packet, payload = build_handshake()

    print("handshake bytes :", len(packet))
    print("hex             :", packet.hex())
    print("base64          :", base64.b64encode(packet).decode())
    print(describe_packet(packet, payload))
    if args.print_only:
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    transcript = {
        "target": "%s:%d" % (HOST, PORT),
        "timestamp": stamp,
        "sent": {"length": len(packet), "hex": packet.hex(),
                 "base64": base64.b64encode(packet).decode()},
        "client_identification": {"description": DESCRIPTION, "id": CLIENT_ID, "name": NAME},
        "received": [],
        "status": "NOT_STARTED",
        "notes": [],
    }
    log_lines = ["Svyatogor legacy handshake diagnostic — %s" % stamp,
                 "target: %s:%d" % (HOST, PORT),
                 "sent hex: %s" % packet.hex(),
                 "sent base64: %s" % base64.b64encode(packet).decode()]

    sock = None
    try:
        sock = socket.create_connection((HOST, PORT), timeout=TIMEOUT)
        sock.settimeout(TIMEOUT)
        print("TCP connection established; sending handshake once.")
        sock.sendall(packet)

        first = parse_response(sock)
        transcript["received"].append({
            "stage": "handshake response",
            "hex": first["header"].hex() + first["tv_name"].hex() + first["response"].hex(),
            "base64": base64.b64encode(first["header"] + first["tv_name"] + first["response"]).decode(),
            "tv_name": first["tv_name"].decode("utf-8", "replace"),
            "response_hex": first["response"].hex(),
        })
        print("TV name        :", first["tv_name"].decode("utf-8", "replace"))
        print("raw response   :", first["response"].hex())
        status = classify(first["response"])
        print("status         :", status)
        transcript["status"] = status

        if status == "AWAITING_TV_CONFIRMATION":
            print(">>> STOP: TV asks for manual confirmation. No further data will be sent.")
            if args.wait_for_tv_confirmation > 0:
                print(">>> Waiting up to %ds for operator to confirm on the TV screen..." %
                      args.wait_for_tv_confirmation)
                deadline = time.monotonic() + args.wait_for_tv_confirmation
                while time.monotonic() < deadline:
                    try:
                        extra = parse_response(sock)
                        transcript["received"].append({
                            "stage": "post-confirmation response",
                            "hex": extra["response"].hex(),
                            "base64": base64.b64encode(extra["response"]).decode(),
                            "response_hex": extra["response"].hex(),
                        })
                        print("post-confirmation response:", extra["response"].hex())
                        new_status = classify(extra["response"])
                        print("status         :", new_status)
                        transcript["status"] = new_status
                        break
                    except socket.timeout:
                        continue
                else:
                    transcript["notes"].append("manual confirmation not detected in time")
            else:
                transcript["notes"].append("stopped: operator confirmation required; rerun only "
                                           "after explicit user approval")
    except socket.timeout as exc:
        transcript["status"] = "TIMEOUT"
        transcript["notes"].append("socket timeout: %s" % exc)
        print("TIMEOUT:", exc)
    except Exception as exc:
        transcript["status"] = "ERROR"
        transcript["notes"].append("%s: %s" % (type(exc).__name__, exc))
        print("ERROR:", type(exc).__name__, exc)
    finally:
        if sock is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            sock.close()
            print("TCP connection closed; nothing else was sent.")
            transcript["notes"].append("connection closed cleanly")

    (RAW / ("session_%s.json" % stamp)).write_text(
        json.dumps(transcript, ensure_ascii=False, indent=2), encoding="utf-8")
    log_lines += ["received stages: %d" % len(transcript["received"]),
                  "status: %s" % transcript["status"],
                  "notes: %s" % "; ".join(transcript["notes"])]
    (RAW / ("session_%s.log" % stamp)).write_text("\n".join(log_lines) + "\n", encoding="utf-8")
    print("saved:", RAW / ("session_%s.json" % stamp))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("interrupted", file=sys.stderr)
        sys.exit(130)
