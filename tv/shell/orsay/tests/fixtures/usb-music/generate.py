#!/usr/bin/env python3
"""Generate small rights-cleared MP3 fixtures for USB Music ID3 QA.

The audio is synthetic silence produced by ffmpeg. Tags and the tiny JPEG
cover are generated locally; no copyrighted track or artwork is used.
"""

import io
import math
import os
import struct
import subprocess

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))


def syncsafe(value):
    return bytes((
        (value >> 21) & 0x7f,
        (value >> 14) & 0x7f,
        (value >> 7) & 0x7f,
        value & 0x7f,
    ))


def text_frame(frame_id, text, encoding, version):
    if encoding == 0:
        payload = b"\x00" + text.encode("cp1251") + b"\x00"
    elif encoding == 1:
        payload = b"\x01\xff\xfe" + text.encode("utf-16-le") + b"\x00\x00"
    elif encoding == 2:
        payload = b"\x02" + text.encode("utf-16-be") + b"\x00\x00"
    else:
        payload = b"\x03" + text.encode("utf-8") + b"\x00"
    size = syncsafe(len(payload)) if version == 4 else struct.pack(">I", len(payload))
    return frame_id.encode("ascii") + size + b"\x00\x00" + payload


def apic_frame(cover, encoding, version):
    if encoding == 3:
        payload = b"\x03image/jpeg\x00\x03\x00" + cover
    else:
        payload = b"\x01image/jpeg\x00\x03\xff\xfe\x00\x00" + cover
    size = syncsafe(len(payload)) if version == 4 else struct.pack(">I", len(payload))
    return b"APIC" + size + b"\x00\x00" + payload


def id3v2(frames, major):
    revision = 0
    body = b"".join(frames)
    return b"ID3" + bytes((major, revision, 0)) + syncsafe(len(body)) + body


def id3v1(title, artist, album, year, genre_index):
    def field(value, length):
        return value.encode("cp1251")[:length].ljust(length, b"\x00")

    return (b"TAG" + field(title, 30) + field(artist, 30) +
            field(album, 30) + field(year, 4) + field("USB QA", 28) +
            b"\x00\x00" + bytes((genre_index,)))


def make_cover():
    image = Image.new("RGB", (48, 48), (11, 20, 36))
    pixels = image.load()
    for y in range(48):
        for x in range(48):
            value = int(64 + 120 * math.sin((x + y) / 8.0))
            pixels[x, y] = (value // 3, value // 2, value)
    output = io.BytesIO()
    image.save(output, format="JPEG", quality=80)
    return output.getvalue()


def strip_id3v2(data):
    if len(data) >= 10 and data[:3] == b"ID3":
        size = ((data[6] & 0x7f) << 21) | ((data[7] & 0x7f) << 14) | \
            ((data[8] & 0x7f) << 7) | (data[9] & 0x7f)
        return data[10 + size:]
    return data


def silence(seconds=12):
    command = [
        "ffmpeg", "-y", "-v", "error",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-t", str(seconds), "-q:a", "9", "-f", "mp3", "pipe:1",
    ]
    return strip_id3v2(subprocess.check_output(command))


def main():
    cover = make_cover()
    audio = silence()

    v23 = id3v2([
        text_frame("TIT2", "Русский трек v2.3", 3, 3),
        text_frame("TPE1", "Исполнитель Тест", 3, 3),
        text_frame("TALB", "Альбомv2.3", 3, 3),
        text_frame("TPE2", "Альбомный Исполнитель", 3, 3),
        text_frame("TRCK", "3/12", 0, 3),
        text_frame("TYER", "2012", 0, 3),
        text_frame("TCON", "(17)Rock", 0, 3),
        apic_frame(cover, 3, 3),
    ], 3)
    with open(os.path.join(HERE, "id3v23.mp3"), "wb") as handle:
        handle.write(v23 + audio + id3v1("v2.3 fallback", "", "", "", 17))

    v24 = id3v2([
        text_frame("TIT2", "Юникод v2.4", 1, 4),
        text_frame("TPE1", "Артист UTF-16", 1, 4),
        text_frame("TALB", "Альбом UTF-16", 1, 4),
        text_frame("TPE2", "Various Artists", 3, 4),
        text_frame("TRCK", "7", 0, 4),
        text_frame("TDRC", "2026", 0, 4),
        text_frame("TCON", "Electronic", 3, 4),
        apic_frame(cover, 1, 4),
    ], 4)
    with open(os.path.join(HERE, "id3v24.mp3"), "wb") as handle:
        handle.write(v24 + audio)

    with open(os.path.join(HERE, "id3v1.mp3"), "wb") as handle:
        handle.write(audio + id3v1("Только v1", "Исполнитель v1", "Альбом v1", "1999", 0))

    with open(os.path.join(HERE, "no-tags.mp3"), "wb") as handle:
        handle.write(audio)

    print("generated 4 MP3 fixtures in", HERE)


if __name__ == "__main__":
    main()
