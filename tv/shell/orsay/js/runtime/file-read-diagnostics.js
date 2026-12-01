/*
 * Svyatogor TV OS - Orsay Runtime
 * file-read-diagnostics.js - isolated, read-only probes for local file access.
 *
 * ES5 only. This module never starts playback, never writes to USB and never
 * calls Execute or an unverified native method. It reports what the widget
 * runtime actually exposes: JavaScript typed-array support, XMLHttpRequest
 * responseType support, FileSystem method names, safe widget-local text reads
 * and USB directory metadata. USB byte reads are ENTER-gated and never run
 * automatically. Every result is a local diagnostic, not a TV confirmation
 * until somebody runs this page on the television.
 */
var FileReadDiagnostics = (function () {

    var KINDS = {
        OK: "ДОСТУПНО",
        NO: "НЕТ",
        ERROR: "ОШИБКА",
        GATE: "ENTER",
        NONE: "НЕТ КАНДИДАТА"
    };
    var MAX_ENTRIES = 5000;
    var state = {
        rows: [],
        fs: null,
        fsMode: "НЕТ ОБЪЕКТА",
        methods: "",
        usbTxtPath: null,
        usbMp3Path: null,
        selected: 0,
        bridge: null
    };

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

    function guard(fn, fallback) {
        try {
            return {ok: true, value: fn()};
        } catch (error) {
            return {ok: false, value: fallback, error: describe(error)};
        }
    }

    function bridgeState() {
        if (!state.bridge || typeof state.bridge.getState !== "function") {
            return {enabled: false, reason: "BRIDGE UNAVAILABLE"};
        }
        return guard(function () { return state.bridge.getState(); }, null).value;
    }

    function emitBridge(event, payload, level) {
        var result;

        if (!state.bridge || typeof state.bridge.log !== "function") {
            return false;
        }
        result = guard(function () {
            state.bridge.log("FILE_READ_DIAGNOSTICS", event, payload, level || "INFO");
            return true;
        }, false);
        return result.ok && result.value === true;
    }

    function flushBridge() {
        if (!state.bridge || typeof state.bridge.flush !== "function") {
            return false;
        }
        return guard(function () {
            state.bridge.flush();
            return true;
        }, false).value === true;
    }

    function preview(value, limit) {
        var text;

        if (value === null || typeof value === "undefined") {
            return "null";
        }
        try {
            text = String(value);
        } catch (error) {
            return "[не преобразуется в строку]";
        }
        text = text.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ");
        return text.length > limit ? text.substring(0, limit) + "…" : text;
    }

    function row(id, name, status, value, detail) {
        return {
            id: id,
            name: name,
            status: status,
            value: value || "",
            detail: detail || "",
            runnable: status === KINDS.GATE
        };
    }

    function safeCall(fn, context, args) {
        try {
            return {ok: true, value: fn.apply(context || null, args || [])};
        } catch (error) {
            return {ok: false, error: describe(error)};
        }
    }

    function typeOfGlobal(name) {
        try {
            return typeof window === "undefined" ? "undefined" : typeof window[name];
        } catch (error) {
            return "error";
        }
    }

    function isList(value) {
        return Object.prototype.toString.call(value) === "[object Array]";
    }

    function listShape(value) {
        var shape = {
            tag: "[недоступно]",
            type: typeof value,
            length: null,
            size: null,
            item: "none",
            get: "none",
            keys: []
        };
        var key;

        if (!value || typeof value !== "object") {
            return shape;
        }
        shape.tag = Object.prototype.toString.call(value);
        if (typeof value.length === "number") {
            shape.length = value.length;
        }
        if (typeof value.size === "number") {
            shape.size = value.size;
        } else if (typeof value.size === "function") {
            shape.size = "function";
        }
        shape.item = typeof value.item;
        shape.get = typeof value.get;
        try {
            for (key in value) {
                if (Object.prototype.hasOwnProperty.call(value, key)) {
                    shape.keys.push(key);
                    if (shape.keys.length >= 20) { break; }
                }
            }
        } catch (error) {
            shape.keys.push("(for-in недоступен)");
        }
        return shape;
    }

    function listValue(list, index) {
        var result;
        var value;

        if (typeof list.item === "function") {
            result = safeCall(list.item, list, [index]);
            if (result.ok && result.value) { return result.value; }
        }
        if (typeof list.get === "function") {
            result = safeCall(list.get, list, [index]);
            if (result.ok && result.value) { return result.value; }
        }
        value = list[index];
        if (!value && index === 0) { value = list[1]; }
        return value;
    }

    function listCount(list, shape) {
        var result;

        if (shape.length !== null) {
            return Math.min(shape.length, MAX_ENTRIES);
        }
        if (typeof list.size === "function") {
            result = safeCall(list.size, list, []);
            if (result.ok && typeof result.value === "number") {
                return Math.min(result.value, MAX_ENTRIES);
            }
        }
        return 0;
    }

    function normalizeList(value) {
        var output = [];
        var shape;
        var count;
        var index;
        var entry;
        var key;

        if (isList(value)) {
            for (index = 0; index < Math.min(value.length, MAX_ENTRIES); index += 1) {
                output.push(value[index]);
            }
            return output;
        }
        if (!value || typeof value !== "object") {
            return output;
        }
        shape = listShape(value);
        count = listCount(value, shape);
        for (index = 0; index < count; index += 1) {
            entry = listValue(value, index);
            if (entry && (typeof entry === "object" || typeof entry === "string")) {
                output.push(entry);
            }
        }
        if (!output.length) {
            try {
                for (key in value) {
                    if (Object.prototype.hasOwnProperty.call(value, key) &&
                            /^\d+$/.test(key)) {
                        entry = value[key];
                        if (entry && typeof entry === "object") { output.push(entry); }
                        if (output.length >= MAX_ENTRIES) { break; }
                    }
                }
            } catch (error) {
                /* Host object may hide enumeration; shape was already captured. */
            }
        }
        if (!output.length && value.name) {
            output.push(value);
        }
        return output;
    }

    function methodNames(object) {
        var names = [];
        var key;

        if (!object || typeof object !== "object") {
            return "(нет объекта)";
        }
        for (key in object) {
            if (Object.prototype.hasOwnProperty.call(object, key)) {
                names.push(key);
            }
        }
        if (!names.length) {
            return "(for-in не перечисляет методы host-объекта)";
        }
        return names.sort().join(", ");
    }

    /*
     * Host objects on legacy WebKit often hide methods from for-in. Inspect
     * names only when the platform explicitly exposes the standard capability;
     * never invoke an unknown property and never walk an unbounded prototype
     * chain. String(fn) is used only as a bounded signature preview.
     */
    function methodSurface(object) {
        var rows = [];
        var current = object;
        var level = 0;
        var names;
        var index;
        var name;
        var value;
        var descriptor;
        var signature;

        if (!object) {
            return "нет объекта";
        }
        if (typeof Object.getOwnPropertyNames !== "function") {
            return "Object.getOwnPropertyNames недоступен; for-in=" + methodNames(object);
        }
        while (current && level < 4) {
            try {
                names = Object.getOwnPropertyNames(current);
            } catch (error) {
                rows.push("prototype[" + level + "] names=ОШИБКА " + describe(error));
                break;
            }
            for (index = 0; index < names.length && rows.length < 80; index += 1) {
                name = names[index];
                if (name === "constructor") { continue; }
                try {
                    if (typeof Object.getOwnPropertyDescriptor === "function") {
                        descriptor = Object.getOwnPropertyDescriptor(current, name);
                        if (descriptor && (descriptor.get || descriptor.set)) {
                            rows.push("p" + level + "." + name + "=accessor (не вызывается)");
                            continue;
                        }
                        value = descriptor ? descriptor.value : undefined;
                    } else {
                        rows.push("p" + level + "." + name + "=тип неизвестен (descriptor API недоступен)");
                        continue;
                    }
                    signature = typeof value === "function" ? preview(String(value), 100) : "";
                    rows.push("p" + level + "." + name + "=" + typeof value +
                        (signature ? " · " + signature : ""));
                } catch (propertyError) {
                    rows.push("p" + level + "." + name + "=ОШИБКА " + describe(propertyError));
                }
            }
            try {
                current = Object.getPrototypeOf(current);
            } catch (prototypeError) {
                rows.push("prototype next=ОШИБКА " + describe(prototypeError));
                break;
            }
            level += 1;
        }
        return rows.length ? rows.join("\n") : "свойства не обнаружены";
    }

    function addCandidate(list, name, value) {
        var fn;
        var result;

        if (!value) {
            return;
        }
        fn = value.readDir;
        if (typeof fn === "function") {
            list.push({name: name, object: value, mode: "прямой объект"});
            return;
        }
        try {
            result = new value();
            if (result && typeof result.readDir === "function") {
                list.push({name: name, object: result, mode: "new " + name});
            }
        } catch (error) {
            /* Some JSC host objects are constructible but throw here. */
        }
    }

    function findFileSystem() {
        var candidates = [];
        var globalObject;

        if (typeof window === "undefined" || !window) {
            return {ok: false, mode: "window недоступен", attempts: []};
        }
        if (typeof FileSystem !== "undefined") {
            addCandidate(candidates, "FileSystem", FileSystem);
        }
        addCandidate(candidates, "window.FileSystem", window.FileSystem);
        try {
            globalObject = window;
            addCandidate(candidates, "self.FileSystem", globalObject.self && globalObject.self.FileSystem);
        } catch (error) {
            /* Cross-frame lookup can be blocked; other candidates still count. */
        }
        if (!candidates.length) {
            return {ok: false, mode: "readDir не найден", attempts: []};
        }
        state.fs = candidates[0].object;
        state.fsMode = candidates[0].mode;
        state.methods = methodSurface(candidates[0].object);
        return {ok: true, mode: candidates[0].mode, attempts: candidates};
    }

    function isDirEntry(entry) {
        return !!entry && (entry.isDir === true || entry.isDirectory === true);
    }

    function isDotEntry(entry) {
        var name = entry && typeof entry.name === "string" ? entry.name : "";
        return name === "." || name === "..";
    }

    function isSystemDir(entry) {
        var name = entry && typeof entry.name === "string" ? entry.name : "";
        return /^(System Volume Information|\$RECYCLE\.BIN|\.fseventsd|\.Trashes)$/i.test(name);
    }

    function entryDetails(entries) {
        var list = [];
        var index;
        var entry;

        for (index = 0; index < entries.length; index += 1) {
            entry = entries[index];
            list.push({
                name: entry && entry.name ? String(entry.name) : "",
                isDir: isDirEntry(entry),
                size: entry && typeof entry.size !== "undefined" ? String(entry.size) : null
            });
        }
        return list;
    }

    function emitEntries(path, entries) {
        emitBridge("ENTRY_LIST", {path: path, entries: entryDetails(entries)});
    }

    function childRowId(index) {
        return index === 0 ? "FS-04" : "FS-" + (8 + index);
    }

    function readDirProbe(path) {
        var result;
        var shape;
        var entries;

        if (!state.fs || typeof state.fs.readDir !== "function") {
            return {ok: false, error: "FileSystem.readDir недоступен", shape: null};
        }
        result = safeCall(state.fs.readDir, state.fs, [path]);
        if (!result.ok) {
            return {ok: false, error: result.error, shape: null};
        }
        shape = listShape(result.value);
        entries = normalizeList(result.value);
        if (!entries.length && shape.length === null && shape.size === null) {
            return {
                ok: false,
                error: "возвращён объект без перечисляемых записей · " + shape.tag,
                shape: shape
            };
        }
        return {ok: true, entries: entries, count: entries.length, shape: shape};
    }

    function entryPreview(entries) {
        var parts = [];
        var index;
        var entry;

        for (index = 0; index < entries.length && parts.length < 6; index += 1) {
            entry = entries[index];
            if (isDotEntry(entry)) { continue; }
            parts.push(preview(entry && entry.name ? entry.name : entry, 40) +
                (isDirEntry(entry) ? "/" : ""));
        }
        return parts.join(" · ");
    }

    function joinPath(base, name) {
        var cleaned = String(base);

        while (cleaned.length > 1 &&
                cleaned.charAt(cleaned.length - 1) === "/") {
            cleaned = cleaned.substring(0, cleaned.length - 1);
        }
        return cleaned + "/" + String(name);
    }

    function findEntry(entries, test) {
        var index;

        if (!isList(entries)) {
            return null;
        }
        for (index = 0; index < entries.length; index += 1) {
            if (test(entries[index])) {
                return entries[index];
            }
        }
        return null;
    }

    function isText(name) {
        return /\.txt$/i.test(String(name || ""));
    }

    function isMp3(name) {
        return /\.mp3$/i.test(String(name || ""));
    }

    function hexPrefix(buffer, count) {
        var bytes;
        var output = [];
        var index;
        var value;

        if (!buffer || typeof buffer.byteLength !== "number") {
            return "";
        }
        if (typeof Uint8Array === "undefined") {
            return "";
        }
        bytes = new Uint8Array(buffer, 0, Math.min(count, buffer.byteLength));
        for (index = 0; index < bytes.length; index += 1) {
            value = bytes[index].toString(16);
            output.push(value.length === 1 ? "0" + value : value);
        }
        return output.join(" ");
    }

    function xhrProbe(url, responseType, range) {
        var xhr;
        var result;
        var response;
        var summary;
        var status;

        if (typeof XMLHttpRequest === "undefined") {
            return {ok: false, error: "XMLHttpRequest отсутствует"};
        }
        try {
            xhr = new XMLHttpRequest();
        } catch (error) {
            return {ok: false, error: "конструктор: " + describe(error)};
        }
        try {
            xhr.open("GET", url, false);
        } catch (error) {
            return {ok: false, error: "open: " + describe(error)};
        }
        if (responseType) {
            try {
                xhr.responseType = responseType;
            } catch (error) {
                return {ok: false, error: "responseType: " + describe(error)};
            }
        }
        if (range) {
            try {
                xhr.setRequestHeader("Range", "bytes=0-1023");
            } catch (error) {
                /* A range header is optional; the probe still reports bytes. */
            }
        }
        result = safeCall(xhr.send, xhr, [null]);
        if (!result.ok) {
            return {ok: false, error: "send: " + result.error};
        }
        status = "readyState " + xhr.readyState + " · HTTP " + xhr.status;
        response = responseType === "arraybuffer" ? xhr.response : xhr.responseText;
        if (responseType === "arraybuffer") {
            summary = response && typeof response.byteLength === "number" ?
                "ArrayBuffer " + response.byteLength + " B · " + hexPrefix(response, 16) :
                "response=" + typeof response;
        } else {
            summary = preview(response, 90);
        }
        return {ok: !!response, status: status, type: typeof response,
            responseType: xhr.responseType, summary: summary};
    }

    function setRow(id, status, value, detail) {
        var index;

        for (index = 0; index < state.rows.length; index += 1) {
            if (state.rows[index].id === id) {
                state.rows[index].status = status;
                state.rows[index].value = value || "";
                state.rows[index].detail = detail || "";
                state.rows[index].runnable = status === KINDS.GATE;
                return state.rows[index];
            }
        }
        return null;
    }

    function runUsbXhr(id) {
        var path = id === "USB-XHR-BYTES" ? state.usbMp3Path : state.usbTxtPath;
        var responseType = id === "USB-XHR-BYTES" ? "arraybuffer" : "text";
        var result;

        if (!path) {
            setRow(id, KINDS.NONE, "", "Кандидат не найден через readDir");
            return null;
        }
        result = xhrProbe(path, responseType, responseType === "arraybuffer");
        result.row = setRow(id, result.ok ? KINDS.OK : KINDS.ERROR,
            result.ok ? result.summary : result.error,
            path + " · " + (result.status || ""));
        emitBridge("USB_XHR_RESULT", {id: id, row: result.row},
            result.ok ? "INFO" : "ERROR");
        flushBridge();
        return result;
    }

    function run() {
        var rows = [];
        var buffer;
        var bytes;
        var fsResult;
        var dirPaths;
        var pathIndex;
        var dirProbe;
        var bestProbe = null;
        var base;
        var rootProbe;
        var dirEntries;
        var dirIndex;
        var dirEntry;
        var childPath;
        var childProbe;
        var childTextPath;
        var childMp3Path;
        var textEntry;
        var mp3Entry;
        var handle;
        var handleShape;
        var handleInfo;
        var text;
        var sf;
        var value;

        state.usbTxtPath = null;
        state.usbMp3Path = null;
        state.fs = null;
        state.fsMode = "НЕТ ОБЪЕКТА";
        state.methods = "";

        if (typeof ArrayBuffer !== "undefined") {
            try {
                buffer = new ArrayBuffer(3);
                bytes = typeof Uint8Array !== "undefined" ? new Uint8Array(buffer) : null;
                if (bytes) {
                    bytes[0] = 73; bytes[1] = 68; bytes[2] = 51;
                    rows.push(row("JS-01", "ArrayBuffer + Uint8Array", KINDS.OK,
                        "byteLength " + buffer.byteLength + " · " + bytes[0] + "," +
                        bytes[1] + "," + bytes[2],
                        "Проверка конструкторов, не чтение файла"));
                } else {
                    rows.push(row("JS-01", "ArrayBuffer + Uint8Array", KINDS.ERROR,
                        "Uint8Array отсутствует", "Тyped array недоступен"));
                }
            } catch (error) {
                rows.push(row("JS-01", "ArrayBuffer + Uint8Array", KINDS.ERROR,
                    describe(error), "Конструкторы есть, но создать buffer не удалось"));
            }
        } else {
            rows.push(row("JS-01", "ArrayBuffer + Uint8Array", KINDS.NO,
                "typeof ArrayBuffer = " + typeOfGlobal("ArrayBuffer"),
                "Бинарный ответ XHR нельзя превратить в байты"));
        }

        rows.push(row("JS-02", "Blob + FileReader", 
            typeOfGlobal("Blob") !== "undefined" &&
            typeOfGlobal("FileReader") !== "undefined" ? KINDS.OK : KINDS.NO,
            "Blob=" + typeOfGlobal("Blob") + " · FileReader=" + typeOfGlobal("FileReader"),
            "readAsArrayBuffer=" + (typeof window !== "undefined" && window.FileReader &&
                window.FileReader.prototype ?
                typeof window.FileReader.prototype.readAsArrayBuffer : "недоступно")));

        try {
            value = typeof XMLHttpRequest !== "undefined" ? new XMLHttpRequest() : null;
            if (value) {
                value.open("GET", "fixtures/file-read-probe.txt", true);
                value.responseType = "arraybuffer";
                rows.push(row("JS-03", "XMLHttpRequest.responseType", KINDS.OK,
                    "responseType=" + value.responseType,
                    "Свойство принимается; реальный ответ проверен ниже"));
            } else {
                rows.push(row("JS-03", "XMLHttpRequest.responseType", KINDS.NO,
                    "XMLHttpRequest отсутствует", ""));
            }
        } catch (error) {
            rows.push(row("JS-03", "XMLHttpRequest.responseType", KINDS.ERROR,
                describe(error), "Присвоение responseType выбросило ошибку"));
        }

        value = xhrProbe("fixtures/file-read-probe.txt", "text", false);
        rows.push(row("XHR-01", "XHR · widget-local TXT", value.ok ? KINDS.OK : KINDS.ERROR,
            value.ok ? value.status + " · " + value.summary : value.error,
            "Только ресурс внутри виджета; не USB"));
        value = xhrProbe("fixtures/file-read-probe.txt", "arraybuffer", false);
        rows.push(row("XHR-02", "XHR · widget-local bytes", value.ok ? KINDS.OK : KINDS.ERROR,
            value.ok ? value.status + " · " + value.summary : value.error,
            "Проверка бинарного ответа на локальном ресурсе"));

        fsResult = findFileSystem();
        rows.push(row("FS-01", "FileSystem object", fsResult.ok ? KINDS.OK : KINDS.NO,
            fsResult.mode, state.methods +
            "\nПрототипы: только имена/типы/короткий String(fn), до 4 уровней; неизвестные методы не вызываются. Отсутствие имён не доказывает отсутствия скрытого binding."));

        if (fsResult.ok) {
            dirPaths = [
                {id: "FS-02", path: "$USB_DIR"},
                {id: "FS-03", path: "/dtv/usb/"},
                {id: "FS-07", path: "/dtv/usb/sda"}
            ];
            for (pathIndex = 0; pathIndex < dirPaths.length; pathIndex += 1) {
                dirProbe = readDirProbe(dirPaths[pathIndex].path);
                emitBridge("READ_DIR_SHAPE", {
                    path: dirPaths[pathIndex].path,
                    shape: dirProbe.shape,
                    entries: dirProbe.ok ? dirProbe.count : 0,
                    error: dirProbe.ok ? null : dirProbe.error
                });
                rows.push(row(dirPaths[pathIndex].id,
                    "readDir(" + dirPaths[pathIndex].path + ")",
                    dirProbe.ok ? KINDS.OK : KINDS.ERROR,
                    dirProbe.ok ? dirProbe.count + " записей · " + entryPreview(dirProbe.entries) :
                        dirProbe.error + " · " + (dirProbe.shape ? dirProbe.shape.tag : "нет объекта"),
                    "Только метаданные каталога"));
                if (dirProbe.ok && dirProbe.count > 0 && !bestProbe) {
                    bestProbe = {path: dirPaths[pathIndex].path, probe: dirProbe};
                }
            }
            if (bestProbe) {
                base = bestProbe.path;
                rootProbe = bestProbe.probe;
                emitEntries(base, rootProbe.entries);
                textEntry = findEntry(rootProbe.entries, function (entry) {
                    return entry && !isDirEntry(entry) && isText(entry.name);
                });
                mp3Entry = findEntry(rootProbe.entries, function (entry) {
                    return entry && !isDirEntry(entry) && isMp3(entry.name);
                });
                dirEntries = [];
                for (dirIndex = 0; dirIndex < rootProbe.entries.length; dirIndex += 1) {
                    dirEntry = rootProbe.entries[dirIndex];
                    if (isDirEntry(dirEntry) && !isDotEntry(dirEntry) && !isSystemDir(dirEntry)) {
                        dirEntries.push(dirEntry);
                    }
                }
                for (dirIndex = 0; dirIndex < dirEntries.length && dirIndex < 12; dirIndex += 1) {
                    dirEntry = dirEntries[dirIndex];
                    childPath = joinPath(base, dirEntry.name);
                    childProbe = readDirProbe(childPath);
                    emitBridge("READ_DIR_SHAPE", {
                        path: childPath,
                        shape: childProbe.shape,
                        entries: childProbe.ok ? childProbe.count : 0,
                        error: childProbe.ok ? null : childProbe.error
                    });
                    if (childProbe.ok) { emitEntries(childPath, childProbe.entries); }
                    rows.push(row(childRowId(dirIndex), "readDir(" + dirEntry.name + ")",
                        childProbe.ok ? KINDS.OK : KINDS.ERROR,
                        childProbe.ok ? childPath + " · " + childProbe.count + " записей · " +
                            entryPreview(childProbe.entries) : childProbe.error,
                        'Каталог из корня USB; "." и ".." пропущены'));
                    if (!childProbe.ok) { continue; }
                    textEntry = findEntry(childProbe.entries, function (entry) {
                        return entry && !isDirEntry(entry) && isText(entry.name);
                    }) || textEntry;
                    mp3Entry = findEntry(childProbe.entries, function (entry) {
                        return entry && !isDirEntry(entry) && isMp3(entry.name);
                    }) || mp3Entry;
                    if (!childTextPath && textEntry) {
                        childTextPath = joinPath(childPath, textEntry.name);
                    }
                    if (!childMp3Path && mp3Entry) {
                        childMp3Path = joinPath(childPath, mp3Entry.name);
                    }
                }
                if (!dirEntries.length) {
                    rows.push(row("FS-04", "readDir(child)", KINDS.NONE,
                        "каталог не найден", "Кандидат на вложенный каталог отсутствует"));
                }
                state.usbTxtPath = childTextPath ||
                    (textEntry ? joinPath(base, textEntry.name) : null);
                state.usbMp3Path = childMp3Path ||
                    (mp3Entry ? joinPath(base, mp3Entry.name) : null);
                emitBridge("USB_CANDIDATES", {
                    txt: state.usbTxtPath,
                    mp3: state.usbMp3Path,
                    directoriesProbed: Math.min(dirEntries.length, 12)
                });
            }
            rows.push(row("USB-XHR-TEXT", "XHR · USB TXT", state.usbTxtPath ?
                KINDS.GATE : KINDS.NONE, state.usbTxtPath || "",
                "ENTER читает только найденный TXT"));
            rows.push(row("USB-XHR-BYTES", "XHR · USB MP3 bytes", state.usbMp3Path ?
                KINDS.GATE : KINDS.NONE, state.usbMp3Path || "",
                "ENTER запрашивает bytes=0-1023; без authorisation не запускать"));

            if (typeof state.fs.openFile === "function") {
                handle = safeCall(state.fs.openFile, state.fs, ["$WIDGET/config.xml", "r"]);
                handleShape = handle.ok && handle.value ? listShape(handle.value) : null;
                handleInfo = handleShape ?
                    "handle=" + handleShape.type + " · keys=" +
                    (handleShape.keys.length ? handleShape.keys.join(",") : "for-in пуст") +
                    " · readAll=" + (handle.ok && typeof handle.value.readAll === "function" ?
                        "function" : "none") :
                    "handle=" + typeof handle.value;
                if (handle.ok && handle.value) {
                    text = typeof handle.value.readAll === "function" ?
                        safeCall(handle.value.readAll, handle.value, []) : null;
                    rows.push(row("FS-05", "openFile($WIDGET/config.xml)",
                        text && text.ok ? KINDS.OK : KINDS.ERROR,
                        text && text.ok ? preview(text.value, 90) :
                            "readAll=" + (text ? (text.error || "пустая ошибка") : "нет") +
                            " · " + handleInfo,
                        "Только каталог установки виджета, не USB"));
                    if (typeof handle.value.close === "function") {
                        safeCall(handle.value.close, handle.value, []);
                    }
                } else {
                    rows.push(row("FS-05", "openFile($WIDGET/config.xml)", KINDS.ERROR,
                        (handle.error || "пустая ошибка") + " · " + handleInfo,
                        "Открыть свой config.xml не удалось"));
                }
            } else {
                rows.push(row("FS-05", "openFile($WIDGET/config.xml)", KINDS.NO,
                    "typeof openFile = " + typeof state.fs.openFile, "Метод отсутствует"));
            }
            rows.push(row("FS-06", "openCommonFile", typeof state.fs.openCommonFile === "function" ?
                KINDS.OK : KINDS.NO, "typeof = " + typeof state.fs.openCommonFile,
                "Только проверка наличия; общий каталог приложения, не USB"));
        }

        sf = typeof window !== "undefined" ? window.sf : null;
        if (sf && sf.core && typeof sf.core.readFile === "function") {
            value = safeCall(sf.core.readFile, sf.core, ["config.xml"]);
            rows.push(row("SF-01", "sf.core.readFile(config.xml)", value.ok ? KINDS.OK : KINDS.ERROR,
                value.ok ? preview(value.value, 90) : value.error,
                "Локальный ресурс приложения; USB не подтверждён"));
        } else {
            rows.push(row("SF-01", "sf.core.readFile(config.xml)", KINDS.NO,
                "sf.core.readFile недоступен", ""));
        }
        rows.push(row("API-01", "pluginObjectStorage", KINDS.NONE,
            typeof document !== "undefined" && document.getElementById &&
            document.getElementById("pluginObjectStorage") ? "элемент найден" : "элемент не найден",
            "Только присутствие; неизвестные методы не вызывались"));

        state.rows = rows;
        state.selected = 0;
        emitBridge("SCREEN_LOADED", {
            note: "all available/unavailable objects on page entry",
            bridge: bridgeState(),
            rows: rows
        });
        emitBridge("STATUS_COUNTS", {
            total: rows.length,
            available: rows.filter(function (row) { return row.status === KINDS.OK; }).length,
            unavailable: rows.filter(function (row) { return row.status === KINDS.NO; }).length,
            errors: rows.filter(function (row) { return row.status === KINDS.ERROR; }).length,
            gated: rows.filter(function (row) { return row.status === KINDS.GATE; }).length
        });
        flushBridge();
        return rows;
    }

    return {
        KINDS: KINDS,
        setBridge: function (bridge) {
            state.bridge = bridge || null;
            return !!state.bridge;
        },
        getBridgeState: bridgeState,
        endBridgeSession: function (status) {
            var result;

            if (!state.bridge || typeof state.bridge.endSession !== "function") {
                return false;
            }
            result = guard(function () {
                state.bridge.endSession({
                    status: status || "FILE_READ_SCREEN_CLOSED",
                    rows: state.rows.length,
                    bridge: bridgeState()
                });
                state.bridge.flush();
                return true;
            }, false);
            return result.ok && result.value === true;
        },
        run: run,
        getRows: function () { return state.rows.slice(0); },
        getRowCount: function () { return state.rows.length; },
        getSelected: function () { return state.selected; },
        setSelected: function (index) {
            var value = Number(index);

            if (!isFinite(value)) {
                state.selected = 0;
            } else if (value < 0) {
                state.selected = 0;
            } else if (value >= state.rows.length) {
                state.selected = Math.max(0, state.rows.length - 1);
            } else {
                state.selected = Math.floor(value);
            }
            return state.selected;
        },
        runSelected: function (index) {
            var target = state.rows[index];

            if (!target || !target.runnable) {
                return null;
            }
            return runUsbXhr(target.id);
        },
        getFileSystemMode: function () { return state.fsMode; }
    };
}());

var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};
Svyatogor.Runtime.FileReadDiagnostics = FileReadDiagnostics;

if (typeof module !== "undefined" && module.exports) {
    module.exports = FileReadDiagnostics;
}
