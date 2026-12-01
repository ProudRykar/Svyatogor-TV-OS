/*
 * Svyatogor TV OS - read-only FileSystem and openFile comparison diagnostics.
 * ES5 only. Opens only existing files in mode r; never calls mutating, native or SEF APIs.
 */
var FileSystemReachability = (function () {
    var METHOD_NAMES = ["isValidPath", "isValidCommonPath", "readDir",
        "openFile", "openCommonFile", "closeFile", "closeCommonFile",
        "writeAll", "writeLine", "deleteCommonFile", "deleteCommonDir"];
    var STORAGE_NAMES = ["GetUSBListSize", "GetUSBDeviceID", "GetUSBMountPath",
        "GetUSBAvailSize", "GetUSBTotalSize"];
    var MAX_DIRS = 64;
    var SMALL_LIMIT = 1048576;
    var WRITE_PAYLOAD = '{"probe":"svyatogor","version":1,"write_test":true}';
    var state = {rows: [], fs: null, bridge: null, selected: 0,
        directories: 0, mounts: [], smallFiles: [], storage: null,
        usbRoot: null, writeResult: null};

    function stringify(value) {
        try { return value === null || typeof value === "undefined" ? "null" : String(value); }
        catch (error) { return "[unavailable]"; }
    }
    function errorText(error) {
        try { return error && error.name && error.message ? error.name + ": " + error.message : String(error); }
        catch (nested) { return "unreadable exception"; }
    }
    function safeValue(value) {
        var type = typeof value;
        return value === null || type === "undefined" || type === "string" ||
            type === "number" || type === "boolean" ? value : stringify(value);
    }
    function add(id, name, status, value, detail) {
        state.rows.push({id: id, name: name, status: status,
            value: value === null || typeof value === "undefined" ? "" : stringify(value),
            detail: detail || ""});
    }
    function emit(event, payload, level) {
        if (state.bridge && typeof state.bridge.log === "function") {
            try { state.bridge.log("FILESYSTEM_REACHABILITY", event, payload, level || "INFO"); }
            catch (error) {}
        }
    }
    function typeOf(object, name) {
        try { return typeof object[name]; } catch (error) { return "<error>"; }
    }
    function properties(object) {
        var names = [], name;
        try { for (name in object) { if (names.indexOf(name) < 0) { names.push(name); } } }
        catch (error) { names.push("[enumeration error]"); }
        return names;
    }
    function entry(value) {
        var item = {name: null, isDir: false, size: null, atime: null, mtime: null, ctime: null};
        try {
            item.name = value && value.name !== undefined ? stringify(value.name) : null;
            item.isDir = !!(value && value.isDir);
            item.size = value && value.size !== undefined ? safeValue(value.size) : null;
            item.atime = value && value.atime !== undefined ? safeValue(value.atime) : null;
            item.mtime = value && value.mtime !== undefined ? safeValue(value.mtime) : null;
            item.ctime = value && value.ctime !== undefined ? safeValue(value.ctime) : null;
        } catch (error) { item.error = errorText(error); }
        return item;
    }
    function entries(value) {
        var output = [], i, name;
        try {
            if (value && typeof value.length === "number") {
                for (i = 0; i < value.length; i += 1) { output.push(entry(value[i])); }
            } else if (value) {
                for (name in value) {
                    if (/^\d+$/.test(name)) { output.push(entry(value[name])); }
                }
            }
        } catch (error) { output.push({name: null, isDir: false, size: null, error: errorText(error)}); }
        return output;
    }
    function pathCheck(method, path, label) {
        var item = {method: method, path: path, label: label, invoked: false,
            returnType: null, value: null, error: null};
        try {
            if (!state.fs || typeof state.fs[method] !== "function") {
                item.skipped = true; item.reason = "method unavailable";
            } else {
                item.invoked = true;
                item.value = state.fs[method](path);
                item.returnType = typeof item.value;
                item.value = safeValue(item.value);
            }
        } catch (error) { item.error = errorText(error); }
        emit("PATH_CHECK", item, item.error ? "WARN" : "INFO");
        add("PATH-" + state.rows.length, method + "(" + path + ")", item.error ? "ОШИБКА" : "ВЫЗВАНО", item.value, item.error || "returnType=" + item.returnType);
    }
    function readDir(path, label) {
        var value, list, i, child, childPath, call;
        call = {path: path, label: label, invoked: false, returnType: null, entries: [], error: null};
        if (state.directories >= MAX_DIRS) { call.skipped = true; call.error = "directory limit"; emit("USB_DIRECTORY", call, "WARN"); return; }
        state.directories += 1;
        try {
            if (!state.fs || typeof state.fs.readDir !== "function") {
                call.skipped = true; call.error = "readDir unavailable";
            } else {
                call.invoked = true;
                value = state.fs.readDir(path);
                call.returnType = typeof value;
                list = entries(value);
                call.entries = list;
                add("USB-" + state.rows.length, "readDir(" + path + ")", "ВЫЗВАНО", list.length + " entries", "read-only directory metadata");
                    if (!state.usbRoot && list.length &&
                            (path === "/dtv/usb/sda" || label === "Storage-discovered mount")) {
                        state.usbRoot = path;
                    }
                    emit("USB_DIRECTORY", {path: path, label: label, returnType: call.returnType, entryCount: list.length}, "INFO");
                for (i = 0; i < list.length; i += 1) {
                    child = list[i];
                    emit("USB_ENTRY", {path: path, entry: child}, "INFO");
                    if (!child.name || child.name === "." || child.name === "..") { continue; }
                    childPath = path + "/" + child.name;
                    if (!child.isDir && child.size !== null && Number(child.size) <= SMALL_LIMIT) {
                        state.smallFiles.push({path: childPath, name: child.name,
                            size: child.size, directory: path});
                    }
                    if (child.isDir && state.directories < MAX_DIRS) { readDir(childPath, "USB child directory"); }
                }
            }
        } catch (error) { call.error = errorText(error); }
        if (call.error) { emit("USB_DIRECTORY", call, "WARN"); }
    }
    function storageCall(method, args, label) {
        var item = {method: method, label: label, args: args.slice(0), invoked: false,
            returnType: null, value: null, error: null};
        try {
            if (!state.storage || typeof state.storage[method] !== "function") {
                item.skipped = true; item.reason = "method unavailable";
            } else {
                item.invoked = true;
                item.value = state.storage[method].apply(state.storage, args);
                item.returnType = typeof item.value;
                item.value = safeValue(item.value);
            }
        } catch (error) { item.error = errorText(error); }
        emit("STORAGE_CALL", item, item.error ? "WARN" : "INFO");
        return item;
    }
    function findStorage() {
        var candidate = null, i, name, object;
        try { candidate = document.getElementById("pluginObjectStorage"); } catch (error) {}
        if (candidate) { return {object: candidate, source: "document#pluginObjectStorage"}; }
        try {
            for (i = 0; i < ["StoragePlugin", "storagePlugin"].length; i += 1) {
                name = i === 0 ? "StoragePlugin" : "storagePlugin";
                object = window[name];
                if (object) { return {object: object, source: "window." + name}; }
            }
            if (window.WMGlobal && window.WMGlobal.StoragePlugin) {
                return {object: window.WMGlobal.StoragePlugin, source: "window.WMGlobal.StoragePlugin"};
            }
        } catch (error2) {}
        return null;
    }
    function runStorage() {
        var found = findStorage(), methods = {}, i, countCall, count, deviceCall,
            mountCall, deviceId, mount, fullPath, availCall, totalCall;
        if (!found) {
            emit("STORAGE_UNAVAILABLE", {reason: "no existing Storage object exposed"}, "WARN");
            add("STORAGE-00", "Storage object", "НЕТ", "not exposed", "No object was created");
            return;
        }
        state.storage = found.object;
        for (i = 0; i < STORAGE_NAMES.length; i += 1) { methods[STORAGE_NAMES[i]] = typeOf(state.storage, STORAGE_NAMES[i]); }
        emit("STORAGE_SURFACE", {source: found.source, methods: methods}, "INFO");
        countCall = storageCall("GetUSBListSize", [], "USB device count");
        count = Number(countCall.value);
        add("STORAGE-01", "GetUSBListSize()", countCall.error ? "ОШИБКА" : "ВЫЗВАНО", countCall.value, countCall.error || "returnType=" + countCall.returnType);
        if (!countCall.invoked || !isFinite(count) || count < 0) { return; }
        count = Math.min(Math.floor(count), 32);
        for (i = 0; i < count; i += 1) {
            deviceCall = storageCall("GetUSBDeviceID", [i], "device ID " + i);
            deviceId = deviceCall.value;
            mountCall = storageCall("GetUSBMountPath", [deviceId, 0], "mount path " + i);
            availCall = storageCall("GetUSBAvailSize", [deviceId, 0], "available size " + i);
            totalCall = storageCall("GetUSBTotalSize", [deviceId, 0], "total size " + i);
            mount = mountCall.value === null ? null : stringify(mountCall.value).replace(/^\/+/, "");
            fullPath = mount ? (mount.indexOf("/dtv/usb/") === 0 ? mount : "/dtv/usb/" + mount) : null;
            emit("STORAGE_DEVICE", {index: i, deviceId: deviceId, mountPath: mount,
                mountFullPath: fullPath, available: availCall.value, total: totalCall.value}, "INFO");
            if (fullPath) { readDir(fullPath, "Storage-discovered mount"); }
        }
    }
    function exceptionDetails(error) {
        var detail = {text: errorText(error), name: null, message: null, stack: null};
        try { detail.name = error && error.name ? String(error.name) : null; } catch (nameError) {}
        try { detail.message = error && error.message ? String(error.message) : null; } catch (messageError) {}
        try { detail.stack = error && error.stack ? String(error.stack) : null; } catch (stackError) {}
        return detail;
    }
    function openReadProbe(path, label, expected) {
        var result = {label: label, path: path, mode: "r", expected: expected || null,
            invoked: false, resultIsNull: false, resultIsUndefined: false,
            returnType: null, truthy: false, returnValue: null, error: null,
            handleMethods: null, readAllInvoked: false, readAllReturnType: null,
            readAllValue: null, readAllMatches: null, closeInvoked: false, closeError: null};
        var handle = null, methodNames;
        if (!state.fs || typeof state.fs.openFile !== "function") {
            result.error = {text: "openFile unavailable"};
            emit("OPENFILE_PROBE", result, "WARN");
            return result;
        }
        result.invoked = true;
        try {
            handle = state.fs.openFile(path, "r");
            result.resultIsNull = handle === null;
            result.resultIsUndefined = typeof handle === "undefined";
            result.returnType = typeof handle;
            result.truthy = !!handle;
            result.returnValue = result.resultIsNull ? null :
                result.resultIsUndefined ? "undefined" : safeValue(handle);
            if (handle) {
                methodNames = {readAll: typeOf(handle, "readAll"), readLine: typeOf(handle, "readLine"), close: typeOf(handle, "close")};
                result.handleMethods = methodNames;
                if (typeof handle.readAll === "function") {
                    result.readAllInvoked = true;
                    result.readAllValue = handle.readAll();
                    result.readAllReturnType = typeof result.readAllValue;
                    if (expected !== null && typeof result.readAllValue === "string") {
                        result.readAllMatches = result.readAllValue === expected;
                    }
                }
            }
        } catch (error) {
            result.error = exceptionDetails(error);
        }
        if (handle) {
            result.closeInvoked = true;
            try { result.closeReturn = safeValue(state.fs.closeFile(handle)); }
            catch (closeError) { result.closeError = exceptionDetails(closeError); }
        }
        emit("OPENFILE_PROBE", result, result.error || result.closeError ? "WARN" : "INFO");
        return result;
    }
    function runOpenFileDiagnostics() {
        var widgetResult, usbPath = null, i, usbResult;
        for (i = 0; i < state.smallFiles.length; i += 1) {
            if (state.smallFiles[i].name === "WPSettings.dat" &&
                    String(state.smallFiles[i].size) === "12") {
                usbPath = state.smallFiles[i].path;
                break;
            }
        }
        widgetResult = openReadProbe("$WIDGET/config.xml", "Widget-local config.xml", null);
        add("OPEN-LOCAL", "openFile($WIDGET/config.xml, r)", widgetResult.error ? "ОШИБКА" :
            widgetResult.truthy ? "ОТКРЫТ" : "НЕТ HANDLE", widgetResult.returnValue,
            "null=" + widgetResult.resultIsNull + " · undefined=" + widgetResult.resultIsUndefined +
            " · typeof=" + widgetResult.returnType + " · Boolean=" + widgetResult.truthy);
        if (usbPath) {
            usbResult = openReadProbe(usbPath, "USB WPSettings.dat", null);
            add("OPEN-USB", "openFile(" + usbPath + ", r)", usbResult.error ? "ОШИБКА" :
                usbResult.truthy ? "ОТКРЫТ" : "НЕТ HANDLE", usbResult.returnValue,
                "null=" + usbResult.resultIsNull + " · undefined=" + usbResult.resultIsUndefined +
                " · typeof=" + usbResult.returnType + " · Boolean=" + usbResult.truthy);
        } else {
            usbResult = {status: "UNCONFIRMED", path: null, error: {text: "readDir did not confirm WPSettings.dat size 12"}};
            emit("OPENFILE_PROBE", usbResult, "WARN");
            add("OPEN-USB", "openFile(confirmed WPSettings.dat, r)", "НЕ ПОДТВЕРЖДЕНО", "", usbResult.error.text);
        }
        emit("OPENFILE_COMPARISON", {widget: widgetResult, usb: usbResult,
            usbListing: usbPath ? "WPSettings.dat size 12 confirmed" : "not confirmed"}, "INFO");
    }

    function reset() {
        var type, fs, prototype, i, props = {}, names = [], found;
        state.rows = []; state.fs = null; state.selected = 0; state.directories = 0;
        state.mounts = []; state.smallFiles = []; state.storage = null;
        type = typeof FileSystem;
        emit("SCREEN_LOADED", {constructorType: type}, "INFO");
        add("FS-01", "typeof FileSystem", type === "undefined" ? "НЕТ" : "ДОСТУПНО", type, "host object may be constructible");
        if (type === "undefined") { emit("PROBE_RESULT", {rows: state.rows}, "WARN"); return; }
        try { fs = new FileSystem(); state.fs = fs; }
        catch (error) { add("FS-02", "new FileSystem()", "ОШИБКА", errorText(error), "construction"); emit("PROBE_RESULT", {rows: state.rows}, "ERROR"); return; }
        add("FS-02", "new FileSystem()", fs ? "ДОСТУПНО" : "НЕТ", fs ? "instance truthy" : "instance falsy", "construction attempted");
        for (i = 0; i < METHOD_NAMES.length; i += 1) { props[METHOD_NAMES[i]] = typeOf(fs, METHOD_NAMES[i]); if (props[METHOD_NAMES[i]] !== "undefined") { names.push(METHOD_NAMES[i] + "=" + props[METHOD_NAMES[i]]); } }
        add("FS-03", "instance methods", "ДОСТУПНО", names.join(" · "), "method typeof values");
        found = properties(fs); add("FS-04", "instance properties", "ДОСТУПНО", found.join(" · "), "enumerable properties");
        try { prototype = fs.__proto__; } catch (prototypeError) { prototype = null; }
        if (prototype) { add("FS-05", "prototype properties", "ДОСТУПНО", properties(prototype).join(" · "), "enumerable prototype properties"); }
        emit("FS_SURFACE", {constructorType: type, instanceTruthy: !!fs,
            instanceMethods: props, instanceProperties: found}, "INFO");
        pathCheck("isValidPath", "$WIDGET", "Widget base");
        pathCheck("readDir", "$WIDGET", "Widget base");
        pathCheck("isValidCommonPath", "$COMMON", "common root token");
        pathCheck("readDir", "/dtv/usb/", "USB root token");
        readDir("/dtv/usb/sda", "historical mount /dtv/usb/sda");
        runStorage();
        emit("USB_CANDIDATES", {smallFiles: state.smallFiles, count: state.smallFiles.length}, "INFO");
        runOpenFileDiagnostics();
        emit("PROBE_RESULT", {historicalMount: "/dtv/usb/sda", directories: state.directories,
            smallFileCandidates: state.smallFiles, openFileDiagnostics: "read-only", rows: state.rows.length}, "INFO");
    }
    return {
        setBridge: function (bridge) { state.bridge = bridge; },
        run: function () { reset(); emit("SCREEN_SUMMARY", {rows: state.rows.length,
            usbDirectories: state.directories, smallFileCandidates: state.smallFiles.length}, "INFO"); },
        getRows: function () { return state.rows; },
        getSelected: function () { return state.selected; },
        setSelected: function (value) { state.selected = Math.max(0, Math.min(state.rows.length - 1, value)); return state.selected; },
        getBridgeState: function () { try { return state.bridge && state.bridge.getState ? state.bridge.getState() : null; } catch (error) { return null; } }
    };
}());
Svyatogor.Runtime.FileSystemReachability = FileSystemReachability;
