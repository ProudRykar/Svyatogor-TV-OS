/*
 * Svyatogor TV OS - MP3 tag reader.
 *
 * ES5 only. The parser accepts a byte buffer containing an ID3v2 tag and/or
 * the last 128 bytes of a file for ID3v1. It never opens files by itself and
 * never loads a whole MP3 unless the caller supplies one. On Orsay the caller
 * may have no byte access at all; in that case this module is not used and the
 * UI must say that ID3 is unavailable rather than inventing metadata.
 *
 * Supported: ID3v1, ID3v2.3, ID3v2.4, UTF-8, UTF-16 with BOM, UTF-16BE and
 * the common Cyrillic fallback for ID3v1/Latin1-style tags. APIC is returned
 * as raw bytes so the caller can build a data URL. TIT2/TPE1/TALB/TPE2/TCOM/
 * TCON/TRCK/TDRC/TYER/TLEN/TENC/TCOP/COMM are exposed as named fields. When
 * TLEN is absent but the supplied bytes contain MPEG Layer III frames,
 * duration is estimated from frame headers and marked durationEstimated.
 */
var SvyatogorID3 = (function () {

    var GENRES = [
        "Blues", "Classic Rock", "Country", "Dance", "Disco", "Funk", "Grunge",
        "Hip-Hop", "Jazz", "Metal", "New Age", "Oldies", "Other", "Pop", "R&B",
        "Rap", "Reggae", "Rock", "Techno", "Industrial", "Alternative", "Ska",
        "Death Metal", "Pranks", "Soundtrack", "Euro-Techno", "Ambient",
        "Trip-Hop", "Vocal", "Jazz+Funk", "Fusion", "Trance", "Classical",
        "Instrumental", "Acid", "House", "Game", "Sound Clip", "Gospel",
        "Noise", "AlternRock", "Bass", "Soul", "Punk", "Space", "Meditative",
        "Instrumental Pop", "Instrumental Rock", "Ethnic", "Gothic", "Darkwave",
        "Techno-Industrial", "Electronic", "Pop-Folk", "Eurodance", "Dream",
        "Southern Rock", "Comedy", "Cult", "Gangsta", "Top 40", "Christian Rap",
        "Pop/Funk", "Jungle", "Native American", "Cabaret", "New Wave",
        "Psychedelic", "Rave", "Showtunes", "Trailer", "Lo-Fi", "Tribal",
        "Acid Punk", "Acid Jazz", "Polka", "Retro", "Musical", "Rock & Roll",
        "Hard Rock"
    ];

    /* Layer III bitrate tables in kbit/s. Index 3 is MPEG-1, 2 is MPEG-2 and
       0 is MPEG-2.5. Index 1 is the reserved version and is never valid. */
    var BITRATES = {
        3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
        2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
        0: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
    };
    var SAMPLE_RATES = {
        3: [44100, 48000, 32000],
        2: [22050, 24000, 16000],
        0: [11025, 12000, 8000]
    };

    function asBytes(input) {
        if (typeof Uint8Array !== "undefined" && input instanceof Uint8Array) {
            return input;
        }
        if (Object.prototype.toString.call(input) === "[object ArrayBuffer]" &&
                typeof Uint8Array !== "undefined") {
            return new Uint8Array(input);
        }
        return null;
    }

    function syncSafe(bytes, offset) {
        if (!bytes || offset + 4 > bytes.length) {
            return 0;
        }
        return ((bytes[offset] & 0x7f) << 21) |
            ((bytes[offset + 1] & 0x7f) << 14) |
            ((bytes[offset + 2] & 0x7f) << 7) |
            (bytes[offset + 3] & 0x7f);
    }

    function be32(bytes, offset) {
        if (!bytes || offset + 4 > bytes.length) {
            return 0;
        }
        return ((bytes[offset] & 0xff) << 24) |
            ((bytes[offset + 1] & 0xff) << 16) |
            ((bytes[offset + 2] & 0xff) << 8) |
            (bytes[offset + 3] & 0xff);
    }

    function decodeUtf8(bytes, offset, length) {
        var out = "";
        var i = offset;
        var end = Math.min(offset + length, bytes.length);
        var b1;
        var b2;
        var b3;
        var b4;
        var code;

        while (i < end) {
            b1 = bytes[i++];
            if (b1 < 0x80) {
                out += String.fromCharCode(b1);
            } else if ((b1 & 0xe0) === 0xc0 && i < end) {
                b2 = bytes[i++];
                code = ((b1 & 0x1f) << 6) | (b2 & 0x3f);
                out += String.fromCharCode(code);
            } else if ((b1 & 0xf0) === 0xe0 && i + 1 < end) {
                b2 = bytes[i++];
                b3 = bytes[i++];
                code = ((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
                if (code >= 0xd800 && code <= 0xdfff) {
                    out += "\ufffd";
                } else {
                    out += String.fromCharCode(code);
                }
            } else if ((b1 & 0xf8) === 0xf0 && i + 2 < end) {
                b2 = bytes[i++];
                b3 = bytes[i++];
                b4 = bytes[i++];
                code = ((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) |
                    ((b3 & 0x3f) << 6) | (b4 & 0x3f);
                code -= 0x10000;
                out += String.fromCharCode(0xd800 + (code >> 10),
                    0xdc00 + (code & 0x3ff));
            } else {
                out += "\ufffd";
            }
        }
        return out;
    }

    function decodeWindows1251(bytes, offset, length) {
        var out = "";
        var i;
        var value;
        var mapped = "\u0402\u0403\u201a\u0453\u201e\u2026\u2020\u2021" +
            "\u20ac\u2030\u0409\u2039\u040a\u040c\u040b\u040f" +
            "\u0452\u2018\u2019\u201c\u201d\u2022\u2013\u2014" +
            "\u02dc\u2122\u0459\u203a\u045a\u045c\u045b\u045f";

        for (i = offset; i < Math.min(offset + length, bytes.length); i += 1) {
            value = bytes[i];
            if (value < 0x80 || value === 0xa0) {
                out += String.fromCharCode(value);
                continue;
            }
            if (value >= 0xc0 && value <= 0xff) {
                out += String.fromCharCode(0x0410 + value - 0xc0);
                continue;
            }
            if (value === 0xa8) { out += "\u0401"; continue; }
            if (value === 0xb8) { out += "\u0451"; continue; }
            if (value === 0xa1) { out += "\u040e"; continue; }
            if (value === 0xa2) { out += "\u045e"; continue; }
            if (value === 0xa3) { out += "\u0408"; continue; }
            if (value === 0xb1) { out += "\u00b1"; continue; }
            if (value === 0xb9) { out += "\u2116"; continue; }
            if (value >= 0x80 && value <= 0x9f) {
                out += mapped.charAt(value - 0x80);
            } else {
                out += String.fromCharCode(value);
            }
        }
        return out;
    }

    function looksLikeUtf8(bytes, offset, length) {
        var i = offset;
        var end = Math.min(offset + length, bytes.length);
        var b1;
        var continuation;

        while (i < end) {
            b1 = bytes[i++];
            if (b1 < 0x80) { continue; }
            if ((b1 & 0xe0) === 0xc0) { continuation = 1; }
            else if ((b1 & 0xf0) === 0xe0) { continuation = 2; }
            else if ((b1 & 0xf8) === 0xf0) { continuation = 3; }
            else { return false; }
            if (i + continuation > end) { return false; }
            while (continuation > 0) {
                if ((bytes[i++] & 0xc0) !== 0x80) { return false; }
                continuation -= 1;
            }
        }
        return true;
    }

    function decodeUtf16(bytes, offset, length, bigEndian) {
        var out = "";
        var i = offset;
        var end = offset + length - (length % 2);
        var high;
        var low;
        var code;

        while (i < end) {
            high = bigEndian ? ((bytes[i] << 8) | bytes[i + 1]) :
                ((bytes[i + 1] << 8) | bytes[i]);
            i += 2;
            if (high >= 0xd800 && high <= 0xdbff && i < end) {
                low = bigEndian ? ((bytes[i] << 8) | bytes[i + 1]) :
                    ((bytes[i + 1] << 8) | bytes[i]);
                if (low >= 0xdc00 && low <= 0xdfff) {
                    i += 2;
                    code = 0x10000 + ((high - 0xd800) << 10) + (low - 0xdc00);
                    out += String.fromCharCode(0xd800 + ((code - 0x10000) >> 10),
                        0xdc00 + ((code - 0x10000) & 0x3ff));
                    continue;
                }
            }
            out += String.fromCharCode(high);
        }
        return out;
    }

    function textLength(bytes, offset, length, encoding) {
        var end = Math.min(offset + length, bytes.length);
        var i;

        if (encoding === 1 || encoding === 2) {
            i = offset;
            while (i + 1 < end) {
                if (bytes[i] === 0 && bytes[i + 1] === 0) {
                    return i - offset;
                }
                i += 2;
            }
            return end - offset;
        }
        for (i = offset; i < end; i += 1) {
            if (bytes[i] === 0) {
                return i - offset;
            }
        }
        return end - offset;
    }

    function decodeText(bytes, offset, length, encoding) {
        var text;
        var actual;

        if (!bytes || length <= 0) { return ""; }
        actual = textLength(bytes, offset, length, encoding);
        if (actual <= 0) { return ""; }

        if (encoding === 1) {
            if (bytes[offset] === 0xff && bytes[offset + 1] === 0xfe) {
                return decodeUtf16(bytes, offset + 2, actual - 2, false);
            }
            if (bytes[offset] === 0xfe && bytes[offset + 1] === 0xff) {
                return decodeUtf16(bytes, offset + 2, actual - 2, true);
            }
            return decodeUtf16(bytes, offset, actual, false);
        }
        if (encoding === 2) {
            if (bytes[offset] === 0xfe && bytes[offset + 1] === 0xff) {
                return decodeUtf16(bytes, offset + 2, actual - 2, true);
            }
            return decodeUtf16(bytes, offset, actual, true);
        }
        if (encoding === 3) {
            return decodeUtf8(bytes, offset, actual);
        }
        text = decodeUtf8(bytes, offset, actual);
        if (/\ufffd/.test(text) || !looksLikeUtf8(bytes, offset, actual)) {
            return decodeWindows1251(bytes, offset, actual);
        }
        return text;
    }

    function decodeString(bytes, offset, length) {
        return decodeText(bytes, offset, length, 0).replace(/\s+$/, "");
    }

    function decodeGenre(value) {
        var match = /^\(?(\d+)\)?(.*)$/.exec(String(value || ""));
        var index;

        if (!match) { return String(value || ""); }
        index = Number(match[1]);
        if (GENRES[index]) {
            if (match[2] && match[2].replace(/\s+/g, "") === GENRES[index]) {
                return GENRES[index];
            }
            return GENRES[index] + (match[2] ? " " + match[2] : "");
        }
        return String(value || "");
    }

    function copyBytes(bytes, offset, length) {
        var result = new Uint8Array(length);
        var i;

        for (i = 0; i < length; i += 1) {
            result[i] = bytes[offset + i];
        }
        return result;
    }

    function parseApic(bytes, offset, length) {
        var encoding = bytes[offset];
        var cursor = offset + 1;
        var mimeEnd = cursor;
        var mime;
        var pictureType;
        var descriptionStart;
        var descriptionLength;
        var dataStart;

        while (mimeEnd < offset + length && bytes[mimeEnd] !== 0) {
            mimeEnd += 1;
        }
        mime = decodeText(bytes, cursor, mimeEnd - cursor, 0);
        if (mimeEnd >= offset + length) { return null; }
        pictureType = bytes[mimeEnd + 1];
        descriptionStart = mimeEnd + 2;
        descriptionLength = textLength(bytes, descriptionStart,
            offset + length - descriptionStart, encoding);
        descriptionLength += (encoding === 1 || encoding === 2) ? 2 : 1;
        dataStart = descriptionStart + descriptionLength;
        if (dataStart >= offset + length || offset + length - dataStart > 524288) {
            return null;
        }
        return {
            mime: mime || "image/jpeg",
            pictureType: pictureType,
            data: copyBytes(bytes, dataStart, offset + length - dataStart)
        };
    }

    function parseComment(bytes, offset, length, encoding) {
        var cursor = offset + 1;
        var language;

        if (cursor + 3 > offset + length) { return ""; }
        language = decodeText(bytes, cursor, 3, 0);
        cursor += 3;
        /* Some tags omit the short description; ID3v2.2 used language only. */
        if (cursor < offset + length) {
            if (encoding === 1 || encoding === 2) {
                if (cursor + 1 < offset + length && bytes[cursor] === 0 &&
                        bytes[cursor + 1] === 0) {
                    cursor += 2;
                }
            } else if (bytes[cursor] === 0) {
                cursor += 1;
            }
        }
        if (cursor >= offset + length) { return ""; }
        return decodeText(bytes, cursor, offset + length - cursor, encoding)
            .replace(/\s+$/, "");
    }

    function applyTextFrame(result, id, value) {
        if (id === "TIT2") { result.title = value; }
        else if (id === "TPE1") { result.artist = value; }
        else if (id === "TALB") { result.album = value; }
        else if (id === "TPE2") { result.albumArtist = value; }
        else if (id === "TCOM") { result.composer = value; }
        else if (id === "TENC") { result.encoder = value; }
        else if (id === "TCOP") { result.copyright = value; }
        else if (id === "TRCK") { result.track = String(value).split("/")[0]; }
        else if (id === "TDRC" || id === "TYER") {
            result.year = String(value).substring(0, 4);
        }
        else if (id === "TCON") { result.genre = decodeGenre(value); }
        else if (id === "TLEN") { result.length = String(value).replace(/\s+$/, ""); }
    }

    function parseId3v2(bytes, result) {
        var major = bytes[3];
        var revision = bytes[4];
        var flags = bytes[5];
        var start = 10;
        var end = 10 + syncSafe(bytes, 6);
        var extendedLength;
        var offset;
        var id;
        var size;
        var frameFlags;
        var encoding;
        var value;

        if (end > bytes.length) {
            result.truncated = true;
            end = bytes.length;
        }
        result.version = "2." + major + "." + revision;
        if (flags & 0x40) {
            if (major === 3) {
                extendedLength = be32(bytes, start);
                start += extendedLength;
            } else {
                extendedLength = syncSafe(bytes, start);
                start += extendedLength;
            }
        }

        offset = start;
        while (offset + 10 <= end) {
            id = String.fromCharCode(bytes[offset], bytes[offset + 1],
                bytes[offset + 2], bytes[offset + 3]);
            if (!/^[A-Z0-9]{4}$/.test(id)) { break; }
            size = major === 3 ? be32(bytes, offset + 4) : syncSafe(bytes, offset + 4);
            frameFlags = bytes[offset + 9];
            offset += 10;
            if (size <= 0 || offset + size > bytes.length) {
                result.truncated = true;
                break;
            }
            result.frameCount += 1;
            if (frameFlags & 0x80) { offset += size; continue; }
            if (id.charAt(0) === "T" && id !== "TXXX") {
                encoding = bytes[offset];
                value = decodeText(bytes, offset + 1, size - 1, encoding);
                applyTextFrame(result, id, value);
            } else if (id === "COMM" && !result.comment) {
                encoding = bytes[offset];
                result.comment = parseComment(bytes, offset, size, encoding);
            } else if (id === "APIC" && !result.cover) {
                result.cover = parseApic(bytes, offset, size);
            }
            offset += size;
        }
        return end;
    }

    function parseId3v1(bytes, result) {
        var start = bytes.length - 128;
        var genreIndex;

        if (start < 0 || bytes[start] !== 0x54 || bytes[start + 1] !== 0x41 ||
                bytes[start + 2] !== 0x47) {
            return;
        }
        result.version1 = true;
        genreIndex = bytes[start + 127];
        if (!result.title) { result.title = decodeString(bytes, start + 3, 30); }
        if (!result.artist) { result.artist = decodeString(bytes, start + 33, 30); }
        if (!result.album) { result.album = decodeString(bytes, start + 63, 30); }
        if (!result.year) { result.year = decodeString(bytes, start + 93, 4); }
        if (!result.genre) {
            result.genre = genreIndex < GENRES.length ? GENRES[genreIndex] : "";
        }
        if (!result.track && bytes[start + 125] === 0 && bytes[start + 126] !== 0) {
            result.track = String(bytes[start + 126]);
        }
    }

    function frameInfo(bytes, offset) {
        var header;
        var versionBits;
        var layerBits;
        var bitrateIndex;
        var sampleIndex;
        var padding;
        var bitrate;
        var sampleRate;
        var samples;
        var frameLength;

        if (!bytes || offset + 4 > bytes.length) { return null; }
        header = bytes[offset];
        if (header !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) { return null; }
        versionBits = (bytes[offset + 1] >> 3) & 0x03;
        layerBits = (bytes[offset + 1] >> 1) & 0x03;
        if (versionBits === 1 || layerBits !== 1) { return null; }
        bitrateIndex = (bytes[offset + 2] >> 4) & 0x0f;
        sampleIndex = (bytes[offset + 2] >> 2) & 0x03;
        if (bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) { return null; }
        bitrate = BITRATES[versionBits][bitrateIndex];
        sampleRate = SAMPLE_RATES[versionBits][sampleIndex];
        if (!bitrate || !sampleRate) { return null; }
        padding = (bytes[offset + 2] >> 1) & 0x01;
        samples = versionBits === 3 ? 1152 : 576;
        frameLength = Math.floor((versionBits === 3 ? 144000 : 72000) *
            bitrate / sampleRate) + padding;
        if (frameLength < 4) { return null; }
        return {
            offset: offset,
            length: frameLength,
            samples: samples,
            sampleRate: sampleRate,
            bitrate: bitrate,
            version: versionBits
        };
    }

    /* Estimates duration from MPEG Layer III frame headers. This is only a
       calculation over bytes the caller supplied; it never opens a file. The
       result is marked as estimated so the UI cannot present it as a tag. */
    function estimateDuration(input) {
        var bytes = asBytes(input);
        var end;
        var first = null;
        var offset;
        var info;
        var next;
        var frames = 0;
        var totalSamples = 0;
        var limit;

        if (!bytes || bytes.length < 8) { return ""; }
        offset = 0;
        if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33 &&
                bytes.length >= 10 && bytes[3] >= 2 && bytes[3] <= 4) {
            offset = 10 + syncSafe(bytes, 6);
            if (bytes[3] === 4 && (bytes[5] & 0x10)) { offset += 10; }
        }
        end = bytes.length;
        if (end >= 128 && bytes[end - 128] === 0x54 && bytes[end - 127] === 0x41 &&
                bytes[end - 126] === 0x47) {
            end -= 128;
        }
        limit = Math.min(end, offset + 262144);
        for (; offset + 4 <= limit; offset += 1) {
            info = frameInfo(bytes, offset);
            if (!info || offset + info.length > end) { continue; }
            if (offset + info.length + 4 <= end) {
                next = frameInfo(bytes, offset + info.length);
                if (!next) { continue; }
            }
            first = info;
            break;
        }
        if (!first) { return ""; }

        offset = first.offset;
        while (offset + 4 <= end && frames < 200000) {
            info = frameInfo(bytes, offset);
            if (!info || offset + info.length > end) { break; }
            totalSamples += info.samples;
            frames += 1;
            offset += info.length;
        }
        if (!frames) { return ""; }
        return String(Math.floor(totalSamples * 1000 / first.sampleRate));
    }

    function parse(input) {
        var bytes = asBytes(input);
        var result = {
            version: "", version1: false, title: "", artist: "", album: "",
            albumArtist: "", composer: "", encoder: "", copyright: "",
            comment: "", track: "", year: "", genre: "", length: "",
            durationEstimated: false, cover: null, frameCount: 0,
            truncated: false, hasTags: false
        };

        if (!bytes || bytes.length < 3) { return result; }
        if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33 &&
                bytes.length >= 10 && bytes[3] >= 2 && bytes[3] <= 4) {
            parseId3v2(bytes, result);
        }
        parseId3v1(bytes, result);
        if (!result.length) {
            result.length = estimateDuration(bytes);
            result.durationEstimated = !!result.length;
        }
        result.hasTags = !!(result.version || result.version1 || result.frameCount);
        return result;
    }

    return {
        parse: parse,
        estimateDuration: estimateDuration,
        decodeText: decodeText,
        decodeWindows1251: decodeWindows1251,
        genres: GENRES
    };
}());
