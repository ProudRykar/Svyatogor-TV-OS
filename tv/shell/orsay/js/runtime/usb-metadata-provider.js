/*
 * Svyatogor TV OS - Orsay Runtime
 * usb-metadata-provider.js - read-only USB MP3 byte source for MusicMetadata.
 *
 * ES5 only. This provider uses XMLHttpRequest GET with responseType
 * "arraybuffer" and a Range header. CONFIRMED_ON_TV on UE32ES6307: the Range
 * header is accepted but ignored, so the TV returns the whole file; the first
 * bytes of the real MP3 are a valid ID3v2 tag (49 44 33 ... TIT2). No native
 * command, SEF Execute, Player method, USB write, network metadata service or
 * fabricated tag is used. The response is passed to SvyatogorID3 unchanged.
 *
 * The call is asynchronous so a slow USB read cannot freeze navigation.
 * MusicMetadata.read already carries a request token, and a late callback for
 * a previous track is ignored by the UI.
 */
(function (global) {

    var RANGE = "bytes=0-262143";

    function describe(error) {
        try {
            if (error && typeof error === "object") {
                return String(error.name || "Error") + ": " + String(error.message || error);
            }
            return String(error);
        } catch (nested) {
            return "unknown error";
        }
    }

    function read(path, done) {
        var xhr;
        var delivered = false;
        var target;

        function deliver(result) {
            if (delivered) { return; }
            delivered = true;
            done(result);
        }

        if (!path || typeof done !== "function") {
            return null;
        }
        target = String(path);
        if (target.indexOf("/dtv/usb/") !== 0) {
            deliver({error: "Не USB-путь"});
            return null;
        }
        if (typeof XMLHttpRequest === "undefined") {
            deliver({error: "XMLHttpRequest отсутствует"});
            return null;
        }

        try {
            xhr = new XMLHttpRequest();
        } catch (error) {
            deliver({error: "конструктор: " + describe(error)});
            return null;
        }
        try {
            xhr.open("GET", target, true);
        } catch (error) {
            deliver({error: "open: " + describe(error)});
            return null;
        }
        try {
            xhr.responseType = "arraybuffer";
        } catch (error) {
            deliver({error: "responseType: " + describe(error)});
            return null;
        }
        try {
            xhr.setRequestHeader("Range", RANGE);
        } catch (error) {
            /* The TV ignores the range anyway; the full response is usable. */
        }

        xhr.onreadystatechange = function () {
            var bytes;

            if (xhr.readyState !== 4 || delivered) { return; }
            if (xhr.status && xhr.status !== 200) {
                deliver({error: "HTTP " + xhr.status});
                return;
            }
            bytes = xhr.response;
            if (!bytes || typeof bytes.byteLength !== "number" || bytes.byteLength < 3) {
                deliver({error: "Пустой или не бинарный ответ"});
                return;
            }
            deliver({bytes: bytes});
        };
        xhr.onerror = function () {
            deliver({error: "Ошибка XMLHttpRequest"});
        };

        try {
            xhr.send(null);
        } catch (error) {
            deliver({error: "send: " + describe(error)});
        }
        return xhr;
    }

    if (global && (!global.MusicMetadataProvider ||
            typeof global.MusicMetadataProvider.read !== "function")) {
        global.MusicMetadataProvider = {read: read};
    }

}(typeof window !== "undefined" ? window : this));
