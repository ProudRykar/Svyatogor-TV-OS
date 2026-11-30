/*
 * Svyatogor TV OS - Orsay Runtime
 * contentsmgr-media.js - read-only ContentsMgr/FileSystem browser + native
 * Player diagnostic model for Stage 2.
 *
 * ES5 only. Nothing runs on page load. Every SEF action is triggered by an
 * explicit ENTER action from contentsmgr-media.html. The ContentsMgr object
 * and Open() are reused from the Stage 0 probe module; this file never
 * repeats device enumeration.
 *
 * Directory listing uses the ordinary WidgetEngine global FileSystem object:
 *   var fs = new FileSystem();       // or the already-instantiated global
 *   var entries = fs.readDir("/dtv/usb/sda");
 * jxInitFileSystemPrototype registers "FileSystem" on JSContextGetGlobalObject,
 * not necessarily as a mirrored window.FileSystem property. A JSC host object
 * with [[Construct]] but no [[Call]] reports typeof "object", so Action 02
 * accepts object candidates too: it first checks for a direct readDir method,
 * then tries construction in a guarded way and reports every attempt.
 * REA-VERIFIED in WidgetEngine 0x4cbc8: readDir expands native "$USB_DIR",
 * allows /dtv/usb/, /mtd_down/common and /mtd_rwcommon/common, calls
 * opendir/readdir_r and returns File objects with name/isDir/size. No
 * SAMSUNG-INFOLINK-SEF Open/Execute is used for FileSystem: that generic SEF
 * wrapper leaves CEmpTaskFileSystem mode 0 and GetListFiles returns raw -4.
 *
 * Safety:
 * - only confirmed, allow-listed commands are sent to ContentsMgr/Player;
 * - GetThumbnailPath/ThumbnailRequest are NOT called: static REA shows
 *   directory creation, file removal and image save side effects;
 * - no HTML5 audio and no file:// rewrite; the selected raw path is passed
 *   to Player unchanged;
 * - PC Mock Mode inserts no OBJECT, opens no target and reports no real data.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var CONTENTS_SEF_ID = "probeContentsMgrSef";
    var CONTENTS_CONTAINER_ID = "diag-contentsmgr-sef-container";
    var PLAYER_SEF_ID = "cmmPlayerSef";
    var PLAYER_CONTAINER_ID = "cmm-player-sef-container";

    /* User-confirmed on UE32ES6307 during Stage 1. Not re-enumerated here. */
    var ROOT_PATH = "/dtv/usb/sda";
    /* Native WidgetEngine prefix, mirrored only for diagnostics/tests. */
    var USB_DIR_PREFIX = "$USB_DIR";
    var MAX_ENTRIES = 256;
    var MAX_FIELDS = 32;

    var ACTIONS = [
        {id: "reuse", title: "01 · REUSE CONTENTS MGR OBJECT",
            note: "Stage 0 create + Open only; no device enumeration"},
        {id: "open-fs", title: "02 · OPEN FILESYSTEM GLOBAL",
            note: "FileSystem object/constructor · WidgetEngine global · no SEF Open"},
        {id: "list-dir", title: "03 · LIST CURRENT DIRECTORY",
            note: "FileSystem.readDir(currentPath) · native name/isDir/size"},
        {id: "read-props", title: "04 · READ NATIVE ENTRY FIELDS",
            note: "name / isDir / size returned by readDir objects"},
        {id: "metadata", title: "05 · METADATA PROBE",
            note: "GetMetadataFieldCount → GetMetadataField → GetValue"},
        {id: "thumbnail", title: "06 · THUMBNAIL · BLOCKED",
            note: "write side effects documented; command not called"},
        {id: "open-player", title: "07 · OPEN PLAYER SEF",
            note: 'Open("Player","1.112","Player")'},
        {id: "play", title: "08 · PLAY(RAW PATH)",
            note: 'Execute("Play", selectedFullPath)'},
        {id: "init-start", title: "09 · INIT + START",
            note: "InitPlayer(raw path) then StartPlayback()"},
        {id: "pause", title: "10 · PAUSE",
            note: 'Execute("Pause")'},
        {id: "resume", title: "11 · RESUME",
            note: 'Execute("Resume")'},
        {id: "stop", title: "12 · STOP",
            note: 'Execute("Stop")'},
        {id: "duration", title: "13 · GET DURATION",
            note: 'Execute("GetDuration")'},
        {id: "diagnostic-log", title: "14 · WRITE DIAGNOSTIC LOG",
            note: "runtime.log + on-screen log · no SEF call"}
    ];

    var CONTENTS_COMMANDS = {
        "GetMetadataFieldCount": true,
        "GetMetadataField": true,
        "GetValue": true
    };
    var PLAYER_COMMANDS = {
        "Play": true,
        "InitPlayer": true,
        "StartPlayback": true,
        "Pause": true,
        "Resume": true,
        "Stop": true,
        "GetDuration": true
    };

    var PLAYER_EVENTS = [
        "OnConnectionFailed", "OnAuthenticationFailed", "OnStreamNotFound",
        "OnNetworkDisconnected", "OnRenderError", "OnRenderingComplete",
        "OnStreamInfoReady", "OnBufferingStart", "OnBufferingComplete",
        "OnBufferingProgress", "OnCurrentPlayTime"
    ];

    var state = {
        selected: 0,
        mockMode: false,
        currentPath: ROOT_PATH,
        stack: [],
        entries: [],
        selectedFile: null,
        fileResult: null,
        results: [],
        callLog: [],
        logLines: [],
        events: [],
        fs: null,
        fsSource: null,
        fsMode: null,
        sef: {contents: null, player: null},
        opened: {contents: false, fs: false, player: false},
        player: null,
        playerDuration: null,
        halted: ""
    };

    function freshResult(mockMode) {
        return {
            status: mockMode ? "MOCK · NOT EXECUTED" : "NOT RUN",
            details: mockMode ?
                "Synthetic row. PC Mock inserts no OBJECT, opens no target and reads no USB data." :
                "UP/DOWN selects this action; ENTER runs it."
        };
    }

    function reset(mockMode) {
        var index;

        state.selected = 0;
        state.mockMode = !!mockMode;
        state.currentPath = ROOT_PATH;
        state.stack = [];
        state.entries = [];
        state.selectedFile = null;
        state.fileResult = null;
        state.results = [];
        state.callLog = [];
        state.logLines = [];
        state.events = [];
        state.fs = null;
        state.fsSource = null;
        state.fsMode = null;
        state.sef = {contents: null, player: null};
        state.opened = {contents: false, fs: false, player: false};
        state.player = null;
        state.playerDuration = null;
        state.halted = "";
        for (index = 0; index < ACTIONS.length; index += 1) {
            state.results[index] = freshResult(state.mockMode);
        }
        if (state.mockMode) {
            state.logLines.push("MOCK MODE · NO SEF OBJECT / OPEN / EXECUTE / PLAYBACK");
        }
    }

    function setResult(index, status, details) {
        if (index < 0 || index >= state.results.length) {
            return;
        }
        state.results[index] = {
            status: String(typeof status === "undefined" || status === null ? "" : status),
            details: String(typeof details === "undefined" || details === null ? "" : details)
        };
    }

    function setFileResult(status, details) {
        state.fileResult = {
            status: String(typeof status === "undefined" || status === null ? "" : status),
            details: String(typeof details === "undefined" || details === null ? "" : details)
        };
    }

    function fullText(value) {
        var kind = typeof value;

        if (value === null) { return "null"; }
        if (typeof value === "undefined") { return "undefined"; }
        if (kind === "string" || kind === "number" || kind === "boolean") {
            return String(value);
        }
        try {
            return Object.prototype.toString.call(value) + " · " + String(value);
        } catch (error) {
            return Object.prototype.toString.call(value);
        }
    }

    function describe(error) {
        var text;

        try {
            if (error && typeof error === "object") {
                text = (error.name ? String(error.name) : "Error") + ": " +
                    (error.message ? String(error.message) : String(error));
                if (error.stack) {
                    text += "\nstack: " + String(error.stack);
                }
                return text;
            }
            return String(error);
        } catch (nested) {
            return "unknown error";
        }
    }

    function describeCall(command, args) {
        var parts = [command];
        var index;

        for (index = 0; index < args.length; index += 1) {
            parts.push('"' + String(args[index]) + '"');
        }
        return "Execute(" + parts.join(",") + ")";
    }

    function pushLog(text) {
        state.logLines.push(String(text));
    }

    function halt(index, status, details) {
        state.halted = status;
        setResult(index, status, details);
        pushLog("HALT · " + status + "\n" + details);
    }

    function requireReady(index) {
        if (state.halted) {
            setResult(index, "BLOCKED · HALTED", "Previous action halted: " + state.halted);
            return false;
        }
        return true;
    }

    function requireOpen(index, target) {
        if (!requireReady(index)) {
            return false;
        }
        if (target === "fs") {
            if (!state.opened.fs || !state.fs ||
                    typeof state.fs.readDir !== "function") {
                setResult(index, "BLOCKED · FILESYSTEM GLOBAL NOT READY",
                    "Run action 02 first. No readDir call was made.");
                return false;
            }
            return true;
        }
        if (!state.opened[target] || !state.sef[target]) {
            setResult(index, "BLOCKED · " + target.toUpperCase() + " NOT OPENED",
                "Run the matching Open action first. No Execute call was made.");
            return false;
        }
        return true;
    }

    function execute(index, target, command, args, allowed) {
        var call = describeCall(command, args);
        var response;

        if (!Object.prototype.hasOwnProperty.call(allowed, command)) {
            halt(index, "UNKNOWN COMMAND", "Read-only allow-list rejected: " + call);
            return null;
        }
        if (!state.sef[target] || typeof state.sef[target].Execute !== "function") {
            halt(index, "EXECUTE UNAVAILABLE", target + " SEF object/Execute missing. " + call);
            return null;
        }

        state.callLog.push(target + " · " + call);
        try {
            response = state.sef[target].Execute.apply(
                state.sef[target], [command].concat(args));
        } catch (error) {
            halt(index, "EXECUTE FAILED", call + " threw:\n" + describe(error));
            return null;
        }
        pushLog("CALL · " + target + " · " + call + "\nresult typeof=" +
            typeof response + "\nraw=" + fullText(response));
        return {command: command, call: call, value: response};
    }

    function toInteger(value) {
        var text;

        if (typeof value === "number") {
            return isFinite(value) && Math.floor(value) === value ? value : null;
        }
        if (typeof value === "string") {
            text = String(value);
            if (/^-?\d+$/.test(text)) {
                return parseInt(text, 10);
            }
        }
        return null;
    }

    function joinPath(base, name) {
        var root = String(base || "");
        var part = String(name || "");

        if (!root) { return part; }
        return root.charAt(root.length - 1) === "/" ? root + part : root + "/" + part;
    }

    /* Mirrors WidgetEngine jxFileSystemReadDir: "$USB_DIR" → "/dtv/usb/".
       Diagnostic only; the confirmed mount path is passed through unchanged. */
    function expandUsbDir(path) {
        var text = String(typeof path === "undefined" || path === null ? "" : path);
        var prefix = USB_DIR_PREFIX;

        if (text.substring(0, prefix.length).toLowerCase() !== prefix.toLowerCase()) {
            return text;
        }
        return "/dtv/usb/" + (text.length > prefix.length ?
            text.substring(prefix.length + 1) : "");
    }

    function isNativeArray(value) {
        return Object.prototype.toString.call(value) === "[object Array]";
    }

    function nativeSizeText(value) {
        if (typeof value === "number" && isFinite(value)) {
            return String(value);
        }
        if (value === null || typeof value === "undefined") {
            return null;
        }
        return fullText(value);
    }

    function isMp3(name) {
        return /\.mp3$/i.test(String(name || ""));
    }

    function entryFromNative(raw, base) {
        var name;
        var isDir;
        var size;

        if (!raw || typeof raw !== "object") {
            return null;
        }
        name = raw.name;
        if (typeof name !== "string" || !name || name === "." || name === "..") {
            return null;
        }
        isDir = raw.isDir === true;
        size = nativeSizeText(raw.size);
        return {
            name: name,
            fullPath: joinPath(base, name),
            isFile: !isDir,
            isDirectory: isDir,
            sizeRaw: size,
            lengthRaw: null,
            typeRaw: null,
            propertyRaw: "name=" + name +
                "\nisDir=" + isDir +
                "\nsize=" + (size === null ? "UNCONFIRMED" : size) +
                "\n\nisFile is derived from native isDir; no extra SEF call was made."
        };
    }

    function createSef(index, id, containerId, target, version, key) {
        var container;
        var object;
        var response;

        if (!requireReady(index)) {
            return false;
        }
        try {
            container = document.getElementById(containerId);
        } catch (lookupError) {
            halt(index, "SEF CONTAINER LOOKUP FAILED", describe(lookupError));
            return false;
        }
        if (!container) {
            halt(index, "BLOCKED · NO SEF CONTAINER", "Missing #" + containerId);
            return false;
        }

        object = document.getElementById(id);
        if (!object) {
            try {
                container.innerHTML = '<OBJECT id="' + id +
                    '" classid="clsid:SAMSUNG-INFOLINK-SEF" ' +
                    'style="width:0px;height:0px;display:block;"></OBJECT>';
            } catch (insertError) {
                halt(index, "SEF OBJECT CREATE FAILED", describe(insertError));
                return false;
            }
            object = document.getElementById(id);
        }
        if (!object || typeof object.Open !== "function" ||
                typeof object.Execute !== "function") {
            halt(index, "SEF OBJECT UNAVAILABLE",
                "id=" + id + "\nOpen typeof=" + (object ? typeof object.Open : "n/a") +
                "\nExecute typeof=" + (object ? typeof object.Execute : "n/a"));
            return false;
        }

        try {
            response = object.Open(target, version, target);
        } catch (openError) {
            halt(index, "OPEN FAILED",
                "Open(" + target + ',"' + version + '",' + target + ") threw:\n" +
                describe(openError));
            return false;
        }

        state.sef[key] = object;
        state.opened[key] = true;
        pushLog("CALL · " + target + " · Open(" + target + ',"' + version + '",' +
            target + ")\nresult typeof=" + typeof response + "\nraw=" + fullText(response));
        setResult(index, target.toUpperCase() + " OPENED · NO EXCEPTION",
            "id=" + id + "\nOpen(" + target + ',"' + version + '",' + target + ")\n" +
            "typeof=" + typeof response + "\nraw=" + fullText(response) +
            "\n\nA non-throwing Open is recorded as attempted access only.");
        return true;
    }

    function reuseContents(index, runtime) {
        var module = namespace.ContentsMgrProbe;
        var rows;
        var objectRow;
        var openRow;

        if (!requireReady(index)) {
            return;
        }
        if (!module || typeof module.run !== "function" ||
                typeof module.getTests !== "function") {
            halt(index, "STAGE 0 MODULE ABSENT",
                "ContentsMgrProbe is required; no parallel SEF path was created.");
            return;
        }

        try {
            module.run(1, false, null, runtime);
            module.run(2, false, null, runtime);
        } catch (error) {
            halt(index, "STAGE 0 REUSE FAILED", "Stage 0 create/Open threw:\n" + describe(error));
            return;
        }

        rows = module.getTests();
        objectRow = rows[1] || {};
        openRow = rows[2] || {};
        state.sef.contents = document.getElementById(CONTENTS_SEF_ID);
        if (!state.sef.contents || typeof state.sef.contents.Execute !== "function") {
            halt(index, "SEF OBJECT UNAVAILABLE",
                "id=" + CONTENTS_SEF_ID + "\ncreate status=" + objectRow.status +
                "\nExecute typeof is not function.");
            return;
        }
        if (String(openRow.status || "").indexOf("OPEN RETURNED") === -1) {
            halt(index, "TARGET NOT OPENED",
                "open status=" + openRow.status + "\n" + String(openRow.details || "") +
                "\nNo metadata command was sent.");
            return;
        }

        state.opened.contents = true;
        setResult(index, "STAGE 0 OBJECT REUSED · CONTENTS MGR OPENED",
            "id=" + CONTENTS_SEF_ID + "\n" + objectRow.status + "\n" + openRow.status +
            "\n\nNo device enumeration was repeated by this screen.");
        pushLog("CALL · ContentsMgr · Stage 0 create/Open reused (no new SEF path)");
    }

    function addFileSystemCandidate(candidates, name, value) {
        candidates.push({name: name, value: value});
    }

    function fileSystemCandidates() {
        var candidates = [];

        /* jxInitFileSystemPrototype sets the bare global on the JS global
           object; some Orsay contexts do not mirror it onto window. */
        if (typeof FileSystem !== "undefined") {
            addFileSystemCandidate(candidates, "FileSystem", FileSystem);
        }
        if (typeof window !== "undefined" && window &&
                typeof window.FileSystem !== "undefined") {
            addFileSystemCandidate(candidates, "window.FileSystem", window.FileSystem);
        }
        if (typeof self !== "undefined" && self && self !== window &&
                typeof self.FileSystem !== "undefined") {
            addFileSystemCandidate(candidates, "self.FileSystem", self.FileSystem);
        }
        if (typeof top !== "undefined" && top && top !== window && top !== self &&
                typeof top.FileSystem !== "undefined") {
            addFileSystemCandidate(candidates, "top.FileSystem", top.FileSystem);
        }
        return candidates;
    }

    function readDirType(value) {
        var type;

        if (!value) {
            return "n/a";
        }
        try {
            type = typeof value.readDir;
        } catch (error) {
            return "throw";
        }
        return type;
    }

    function candidateSummary(candidates) {
        var lines = [];
        var index;

        lines.push("typeof FileSystem=" + (typeof FileSystem));
        lines.push("typeof window.FileSystem=" +
            (typeof window !== "undefined" && window ? typeof window.FileSystem : "n/a"));
        lines.push("typeof self.FileSystem=" +
            (typeof self !== "undefined" && self ? typeof self.FileSystem : "n/a"));
        lines.push("typeof top.FileSystem=" +
            (typeof top !== "undefined" && top ? typeof top.FileSystem : "n/a"));
        for (index = 0; index < candidates.length; index += 1) {
            lines.push(candidates[index].name + " typeof=" +
                typeof candidates[index].value + " readDir=" +
                readDirType(candidates[index].value));
        }
        if (!candidates.length) {
            lines.push("NO FILESYSTEM CANDIDATE FOUND");
        }
        return lines.join("\n");
    }

    function acquireFileSystem(candidates) {
        var attempts = [];
        var index;
        var candidate;
        var value;
        var readType;
        var instance;
        var outcome = {source: null, mode: null, object: null, attempts: attempts};

        for (index = 0; index < candidates.length; index += 1) {
            candidate = candidates[index];
            value = candidate.value;
            if (!value) {
                attempts.push(candidate.name + ": null/undefined");
                continue;
            }
            readType = readDirType(value);
            attempts.push(candidate.name + ": typeof=" + typeof value +
                " readDir=" + readType);
            if (readType === "function") {
                outcome.source = candidate.name;
                outcome.mode = "direct object";
                outcome.object = value;
                return outcome;
            }
            if (typeof value !== "function" && typeof value !== "object") {
                attempts.push(candidate.name + ": not constructible type");
                continue;
            }
            try {
                instance = new value();
            } catch (error) {
                attempts.push(candidate.name + ": construction threw " + describe(error));
                continue;
            }
            if (!instance) {
                attempts.push(candidate.name + ": construction returned nothing");
                continue;
            }
            readType = readDirType(instance);
            attempts.push(candidate.name + ": constructed readDir=" + readType);
            if (readType === "function") {
                outcome.source = candidate.name;
                outcome.mode = "constructed";
                outcome.object = instance;
                return outcome;
            }
        }
        return outcome;
    }

    function openFileSystem(index) {
        var candidates;
        var details;
        var acquired;

        if (!requireReady(index)) {
            return;
        }
        candidates = fileSystemCandidates();
        acquired = acquireFileSystem(candidates);
        details = candidateSummary(candidates) + "\n" + acquired.attempts.join("\n");
        if (!acquired.object) {
            halt(index, "FILESYSTEM READIR UNAVAILABLE",
                "No FileSystem candidate yielded a usable readDir method. No SEF Object " +
                "was created and no path was listed.\n" + details);
            return;
        }
        state.fs = acquired.object;
        state.fsSource = acquired.source;
        state.fsMode = acquired.mode;
        state.opened.fs = true;
        state.callLog.push("FileSystem · " + acquired.mode + " via " + acquired.source);
        pushLog("CALL · FileSystem · " + acquired.mode + " via " + acquired.source +
            " → readDir available");
        setResult(index, "FILESYSTEM GLOBAL READY · NO SEF OPEN",
            "source=" + acquired.source + "\nmode=" + acquired.mode + "\n" + details + "\n" +
            "typeof readDir=function\n\n" +
            "No clsid:SAMSUNG-INFOLINK-SEF Object and no Open/Execute were used. " +
            "The generic SEF FileSystem task mode remains uninitialised and is not called.");
    }

    function listDirectory(index) {
        var native;
        var target;
        var entry;
        var attempted;

        if (!requireOpen(index, "fs")) {
            return;
        }
        attempted = expandUsbDir(state.currentPath);
        state.callLog.push("FileSystem · readDir(" + attempted + ")");
        try {
            native = state.fs.readDir(attempted);
        } catch (error) {
            halt(index, "READIR THREW",
                "readDir(" + attempted + ") threw:\n" + describe(error));
            return;
        }
        if (native === null || typeof native === "undefined") {
            setResult(index, "LIST FAILED · NULL RESULT",
                "path=" + attempted + "\nreadDir returned " + fullText(native) +
                "\n\nNo entry was guessed. The path may be absent, unmounted or " +
                "outside the widget-visible roots.");
            pushLog("LIST FAILED · " + attempted + " · readDir returned " + fullText(native));
            state.entries = [];
            state.selected = 0;
            return;
        }
        if (!isNativeArray(native)) {
            halt(index, "UNEXPECTED READIR RESULT",
                "path=" + attempted + "\ntypeof=" + typeof native +
                "\nraw=" + fullText(native) +
                "\n\nExpected a JavaScript array of File objects; no entry was guessed.");
            return;
        }

        state.entries = [];
        for (target = 0; target < native.length && target < MAX_ENTRIES; target += 1) {
            entry = entryFromNative(native[target], state.currentPath);
            if (entry) {
                state.entries.push(entry);
            }
        }
        state.selected = 0;
        setResult(index, native.length ? "DIRECTORY LISTED" : "DIRECTORY EMPTY",
            "path=" + attempted + "\nnativeEntries=" + native.length +
            "\nentries=" + state.entries.length +
            "\nfields=name,isDir,size (native File objects)" +
            (native.length > MAX_ENTRIES ?
                "\n\nCAP " + MAX_ENTRIES + " reached; no further entry was guessed." : ""));
        pushLog("LIST · " + attempted + " · " + state.entries.length +
            " entries via FileSystem.readDir");
    }

    function readProperties(index) {
        var count;
        var position;
        var entry;
        var details = [];

        if (!requireReady(index)) {
            return;
        }
        count = state.entries.length;
        if (!count) {
            setResult(index, "BLOCKED · NO LISTED ENTRIES", "Run action 03 first.");
            return;
        }
        for (position = 0; position < count; position += 1) {
            entry = state.entries[position];
            details.push(entry.fullPath +
                "\n  name=" + entry.name +
                "\n  isDir=" + (entry.isDirectory === null ? "UNCONFIRMED" : entry.isDirectory) +
                "\n  size=" + (entry.sizeRaw === null ? "UNCONFIRMED" : entry.sizeRaw) +
                "\n  isFile=" + (entry.isFile === null ? "UNCONFIRMED" : entry.isFile) +
                "\n  source=FileSystem.readDir native File field");
        }
        setResult(index, "NATIVE ENTRY FIELDS AVAILABLE · " + count,
            details.join("\n\n") +
            "\n\nNo GetProperty/GetItemType/GetFileSize SEF commands were used; " +
            "readDir already returned these fields.");
        pushLog("FIELDS · " + count + " entries in " + state.currentPath);
    }

    function selectFile(index, entryIndex) {
        var entry = state.entries[entryIndex];

        if (!entry) {
            setFileResult("BLOCKED · NO ENTRY", "UP/DOWN did not select a listed entry.");
            return;
        }
        if (entry.isDirectory === true) {
            enterDirectory(index);
            return;
        }
        if (!isMp3(entry.name)) {
            setFileResult("BLOCKED · NOT MP3",
                "name=" + entry.name + "\nfullPath=" + entry.fullPath +
                "\n\nOnly names ending in .mp3 (case-insensitive) can be sent to Player. " +
                "No non-MP3 path was passed.");
            pushLog("BLOCKED NON-MP3 · " + entry.fullPath);
            return;
        }
        state.selectedFile = {
            name: entry.name,
            fullPath: entry.fullPath,
            isFile: entry.isFile,
            isDirectory: entry.isDirectory,
            sizeRaw: entry.sizeRaw,
            typeRaw: entry.typeRaw
        };
        setFileResult("MP3 PATH SELECTED",
            "name=" + entry.name + "\nfullPath=" + entry.fullPath +
            "\nsizeRaw=" + (entry.sizeRaw === null ? "UNCONFIRMED" : entry.sizeRaw) +
            "\nisDir=" + entry.isDirectory +
            "\n\nThe path is passed to Player unchanged. No metadata/playback ran.");
        pushLog("SELECT · " + entry.fullPath);
    }

    function enterDirectory(index) {
        var entry = state.entries[state.selected];

        if (!entry || entry.isDirectory === null) {
            setResult(index, "BLOCKED · TYPE UNCONFIRMED",
                "Run action 03 again to read the native isDir field. No path was guessed.");
            return;
        }
        if (entry.isDirectory !== true) {
            setResult(index, "NOT A DIRECTORY", "Selected entry is a file: " + entry.fullPath);
            return;
        }

        state.stack.push(state.currentPath);
        state.currentPath = entry.fullPath;
        state.entries = [];
        state.selected = 0;
        pushLog("ENTER DIR · " + state.currentPath);
        if (state.opened.fs) {
            listDirectory(index);
        } else {
            setResult(index, "DIRECTORY CHANGED · FILESYSTEM NOT READY",
                "path=" + state.currentPath + "\nRun action 02 before listing.");
        }
    }

    function goParent(index) {
        var cut;
        var parent;

        if (state.halted) {
            setResult(index, "BLOCKED · HALTED", "Previous action halted: " + state.halted);
            return;
        }
        if (state.stack.length) {
            parent = state.stack.pop();
        } else {
            if (state.currentPath === ROOT_PATH) {
                setResult(index, "ALREADY AT CONFIRMED ROOT", "root=" + ROOT_PATH);
                return;
            }
            cut = state.currentPath.lastIndexOf("/");
            if (cut <= 0) {
                parent = ROOT_PATH;
            } else {
                parent = state.currentPath.substring(0, cut);
            }
            if (parent.length < ROOT_PATH.length || parent.indexOf(ROOT_PATH) !== 0) {
                parent = ROOT_PATH;
            }
        }

        state.currentPath = parent;
        state.entries = [];
        state.selected = 0;
        pushLog("PARENT DIR · " + state.currentPath);
        if (state.opened.fs) {
            listDirectory(index);
        } else {
            setResult(index, "DIRECTORY CHANGED · FILESYSTEM NOT READY",
                "path=" + state.currentPath + "\nRun action 02 before listing.");
        }
    }

    function metadataProbe(index) {
        var countResponse;
        var count;
        var total;
        var fieldIndex;
        var fieldResponse;
        var fieldId;
        var valueResponse;
        var rows;
        var details;

        if (!requireOpen(index, "contents")) {
            return;
        }
        if (!state.selectedFile) {
            setResult(index, "BLOCKED · NO MP3 SELECTED",
                "Select an MP3 from the listed directory first.");
            return;
        }

        countResponse = execute(index, "contents", "GetMetadataFieldCount", [],
            CONTENTS_COMMANDS);
        if (!countResponse) {
            return;
        }
        count = toInteger(countResponse.value);
        if (count === null || count < 0) {
            setResult(index, "METADATA COUNT UNAVAILABLE",
                "selectedFile=" + state.selectedFile.fullPath +
                "\nGetMetadataFieldCount raw=" + fullText(countResponse.value) +
                "\n\nNo field is claimed. CreateBrowser takes three integers and no path, so no " +
                "confirmed command binds this MP3 to the ContentsMgr browser.");
            return;
        }

        total = count < MAX_FIELDS ? count : MAX_FIELDS;
        rows = [];
        for (fieldIndex = 0; fieldIndex < total; fieldIndex += 1) {
            fieldResponse = execute(index, "contents", "GetMetadataField",
                [String(fieldIndex)], CONTENTS_COMMANDS);
            if (!fieldResponse) {
                return;
            }
            fieldId = toInteger(fieldResponse.value);
            if (fieldId === null) {
                rows.push("index=" + fieldIndex + " → fieldId raw=" +
                    fullText(fieldResponse.value) + " · NOT USABLE");
                continue;
            }
            valueResponse = execute(index, "contents", "GetValue",
                [String(fieldId)], CONTENTS_COMMANDS);
            if (!valueResponse) {
                return;
            }
            rows.push("index=" + fieldIndex + " · fieldId=" + fieldId +
                " · value typeof=" + typeof valueResponse.value +
                "\nraw=" + fullText(valueResponse.value));
        }

        details = "selectedFile=" + state.selectedFile.fullPath +
            "\nfieldCount=" + count +
            "\n\nUNBOUND BROWSER WARNING: CreateBrowser(int,int,int) has no path argument. " +
            "No confirmed ContentsMgr command binds the selected MP3 path to the browser " +
            "state. Values below are raw browser fields and MUST NOT be attributed to " +
            "title/artist/album/genre or to this file without a TV runtime correlation." +
            "\n\n" + (rows.length ? rows.join("\n\n") : "NO FIELDS RETURNED");
        setResult(index, "RAW FIELDS RETURNED · UNBOUND", details);
        pushLog("METADATA · count=" + count + " · raw fields only, unbound to " +
            state.selectedFile.fullPath);
    }

    function thumbnailBlocked(index) {
        setResult(index, "BLOCKED · WRITE SIDE EFFECTS",
            'Static REA: "GetThumbnailPath"(path) creates a thumbnail directory, ' +
            "removes an existing file and saves a JPEG; \"ThumbnailRequest\"(path,-1,100,100) " +
            "also drives thumbnail decode/cache. Both would write outside the read-only " +
            "Stage 2 boundary, so neither command is called.\n\n" +
            "Dispatcher: GetThumbnailPath native 0x76d18 (Ghidra 0x86d18), " +
            "ThumbnailRequest native 0x7b270 (Ghidra 0x8b270).");
        pushLog("BLOCKED · thumbnail commands have write side effects; not called");
    }

    function openPlayer(index) {
        if (!createSef(index, PLAYER_SEF_ID, PLAYER_CONTAINER_ID,
                "Player", "1.112", "player")) {
            return;
        }
        try {
            state.player = window.Player || null;
        } catch (playerLookupError) {
            state.player = null;
            pushLog("PLAYER GLOBAL LOOKUP FAILED · " + describe(playerLookupError));
        }
        if (!state.player) {
            setResult(index, "PLAYER GLOBAL ABSENT",
                "Open() did not throw, but window.Player is unavailable. " +
                "No Play/InitPlayer command was sent.");
            return;
        }

        for (var eventIndex = 0; eventIndex < PLAYER_EVENTS.length; eventIndex += 1) {
            (function (name) {
                state.player[name] = function () {
                    var parts = [];
                    var argumentIndex;

                    for (argumentIndex = 0; argumentIndex < arguments.length; argumentIndex += 1) {
                        parts.push(fullText(arguments[argumentIndex]));
                    }
                    state.events.push(name + " · " + parts.join(" | "));
                    pushLog("EVENT · " + name + " · " + parts.join(" | "));
                };
            }(PLAYER_EVENTS[eventIndex]));
        }
        setResult(index, "PLAYER OPENED · EVENTS BOUND",
            "id=" + PLAYER_SEF_ID + "\nwindow.Player=" +
            fullText(state.player) + "\nEvents bound: " + PLAYER_EVENTS.join(", "));
    }

    function requirePlayer(index) {
        if (!requireOpen(index, "player")) {
            return false;
        }
        if (!state.player) {
            setResult(index, "BLOCKED · NO PLAYER GLOBAL",
                "Run action 07 and confirm window.Player is present.");
            return false;
        }
        if (!state.selectedFile) {
            setResult(index, "BLOCKED · NO MP3 SELECTED",
                "Select an MP3 from the browser first. No path is invented.");
            return false;
        }
        return true;
    }

    function playerCommand(index, command, args) {
        var response;

        if (!requirePlayer(index)) {
            return null;
        }
        response = execute(index, "player", command, args, PLAYER_COMMANDS);
        if (!response) {
            return null;
        }
        setResult(index, "PLAYER " + command + " RETURNED",
            describeCall(command, args) + "\ntypeof=" + typeof response.value +
            "\nraw=" + fullText(response.value) +
            "\n\nSelected path (unchanged)=" + state.selectedFile.fullPath);
        return response;
    }

    function playerPlay(index) {
        if (!requirePlayer(index)) {
            return;
        }
        playerCommand(index, "Play", [state.selectedFile.fullPath]);
    }

    function playerInitStart(index) {
        var initResponse;

        if (!requirePlayer(index)) {
            return;
        }
        initResponse = execute(index, "player", "InitPlayer",
            [state.selectedFile.fullPath], PLAYER_COMMANDS);
        if (!initResponse) {
            return;
        }
        if (toInteger(initResponse.value) === 0) {
            setResult(index, "INITPLAYER RETURNED 0 · START SKIPPED",
                "raw=" + fullText(initResponse.value) + "\npath=" + state.selectedFile.fullPath);
            return;
        }
        playerCommand(index, "StartPlayback", []);
    }

    function playerSimple(index, command) {
        playerCommand(index, command, []);
    }

    function playerDuration(index) {
        var response = playerCommand(index, "GetDuration", []);

        if (response) {
            state.playerDuration = fullText(response.value);
        }
    }

    function writeDiagnosticLog(index, runtime) {
        var lines = buildLogLines();
        var message = lines.join("\n");

        if (runtime && typeof runtime.log === "function") {
            runtime.log("info", message, "ContentsMgrMedia");
        }
        setResult(index, "DIAGNOSTIC LOG WRITTEN",
            "lines=" + lines.length +
            "\ncurrentPath=" + state.currentPath +
            "\nselectedFile=" + (state.selectedFile ? state.selectedFile.fullPath : "NONE") +
            "\nplayerEvents=" + state.events.length);
        pushLog("DIAGNOSTIC LOG WRITTEN · " + lines.length + " lines");
    }

    function runAction(index, runtime) {
        var id = ACTIONS[index].id;

        if (id === "reuse") { reuseContents(index, runtime); }
        else if (id === "open-fs") { openFileSystem(index); }
        else if (id === "list-dir") { listDirectory(index); }
        else if (id === "read-props") { readProperties(index); }
        else if (id === "metadata") { metadataProbe(index); }
        else if (id === "thumbnail") { thumbnailBlocked(index); }
        else if (id === "open-player") { openPlayer(index); }
        else if (id === "play") { playerPlay(index); }
        else if (id === "init-start") { playerInitStart(index); }
        else if (id === "pause") { playerSimple(index, "Pause"); }
        else if (id === "resume") { playerSimple(index, "Resume"); }
        else if (id === "stop") { playerSimple(index, "Stop"); }
        else if (id === "duration") { playerDuration(index); }
        else if (id === "diagnostic-log") { writeDiagnosticLog(index, runtime); }
    }

    function mockAction(index) {
        setResult(index, "MOCK · NOT EXECUTED",
            ACTIONS[index].title +
            "\n\nPC Mock does not create a SEF OBJECT, does not construct FileSystem, " +
            "does not call readDir/Open/Execute, does not read USB and does not play audio.");
    }

    function actionIndexFor(rowIndex) {
        return rowIndex - state.entries.length;
    }

    function buildLogLines() {
        var lines = [];
        var index;
        var row;

        lines.push("SVYATOGOR STAGE 2 · USB MEDIA BROWSER");
        lines.push("mockMode=" + state.mockMode + " · halted=" +
            (state.halted || "NO"));
        lines.push("currentPath=" + state.currentPath);
        lines.push("selectedFile=" + (state.selectedFile ? state.selectedFile.fullPath : "NONE"));
        lines.push("opened.contents=" + state.opened.contents +
            " · opened.fs=" + state.opened.fs +
            " · opened.player=" + state.opened.player);
        lines.push("fsSource=" + (state.fsSource || "NONE") +
            " · fsMode=" + (state.fsMode || "NONE"));
        lines.push("");
        lines.push("SEF + NATIVE FILESYSTEM CALLS (" + state.callLog.length + ")");
        for (index = 0; index < state.callLog.length; index += 1) {
            lines.push(state.callLog[index]);
        }
        lines.push("");
        lines.push("ACTION RESULTS");
        for (index = 0; index < ACTIONS.length; index += 1) {
            row = state.results[index] || {};
            lines.push(ACTIONS[index].title + " · " + row.status);
            lines.push(row.details || "");
        }
        lines.push("");
        lines.push("LISTED ENTRIES (" + state.entries.length + ")");
        for (index = 0; index < state.entries.length; index += 1) {
            lines.push(state.entries[index].fullPath +
                " · isFile=" + (state.entries[index].isFile === null ?
                    "UNCONFIRMED" : state.entries[index].isFile) +
                " · isDirectory=" + (state.entries[index].isDirectory === null ?
                    "UNCONFIRMED" : state.entries[index].isDirectory) +
                " · sizeRaw=" + (state.entries[index].sizeRaw === null ?
                    "UNCONFIRMED" : state.entries[index].sizeRaw));
        }
        lines.push("");
        lines.push("PLAYER EVENTS (" + state.events.length + ")");
        for (index = 0; index < state.events.length; index += 1) {
            lines.push(state.events[index]);
        }
        return lines;
    }

    namespace.ContentsMgrMedia = {
        reset: function (mockMode) {
            reset(!!mockMode);
        },

        getRowCount: function () {
            return state.entries.length + ACTIONS.length;
        },

        getSelected: function () {
            return state.selected;
        },

        select: function (delta) {
            var count = state.entries.length + ACTIONS.length;

            state.selected = (state.selected + delta + count) % count;
            return state.selected;
        },

        setSelected: function (index) {
            var count = state.entries.length + ACTIONS.length;

            state.selected = ((index % count) + count) % count;
            return state.selected;
        },

        getRows: function () {
            var rows = [];
            var index;
            var entry;

            for (index = 0; index < state.entries.length; index += 1) {
                entry = state.entries[index];
                rows.push({
                    kind: "entry",
                    index: index,
                    title: (entry.isDirectory === true ? "[DIR] " : "[FILE] ") + entry.name,
                    note: entry.fullPath,
                    status: "isDir=" + (entry.isDirectory === null ? "?" : entry.isDirectory) +
                        " · isFile=" + (entry.isFile === null ? "?" : entry.isFile) +
                        " · size=" + (entry.sizeRaw === null ? "?" : entry.sizeRaw),
                    details: entry.propertyRaw || "Property not read yet.",
                    selected: index === state.selected
                });
            }
            for (index = 0; index < ACTIONS.length; index += 1) {
                rows.push({
                    kind: "action",
                    index: index,
                    title: ACTIONS[index].title,
                    note: ACTIONS[index].note,
                    status: state.results[index] ? state.results[index].status : "NOT RUN",
                    details: state.results[index] ? state.results[index].details : "",
                    selected: (state.entries.length + index) === state.selected
                });
            }
            return rows;
        },

        getSelectedEntryIndex: function () {
            return state.selected < state.entries.length ? state.selected : -1;
        },

        getSelectedFile: function () {
            return state.selectedFile;
        },

        getCurrentPath: function () {
            return state.currentPath;
        },

        getSummary: function () {
            return {
                mockMode: state.mockMode,
                runtimeOpen: state.opened,
                fsReady: state.opened.fs && !!state.fs &&
                    typeof state.fs.readDir === "function",
                fsSource: state.fsSource,
                fsMode: state.fsMode,
                halted: state.halted,
                currentPath: state.currentPath,
                entryCount: state.entries.length,
                selectedFile: state.selectedFile ?
                    state.selectedFile.fullPath : null,
                playerDuration: state.playerDuration,
                events: state.events.slice(0),
                callCount: state.callLog.length
            };
        },

        enterSelectedDirectory: function (index) {
            if (state.mockMode) {
                setResult(index, "MOCK · NOT EXECUTED",
                    "Directory navigation is synthetic only in PC Mock Mode.");
                return false;
            }
            if (state.selected >= state.entries.length) {
                setResult(index, "BLOCKED · NOT A FILE ROW",
                    "UP/DOWN must select a listed entry before RIGHT.");
                return false;
            }
            enterDirectory(index);
            return true;
        },

        goParent: function (index) {
            if (state.mockMode) {
                setResult(index, "MOCK · NOT EXECUTED",
                    "Directory navigation is synthetic only in PC Mock Mode.");
                return false;
            }
            goParent(index);
            return true;
        },

        runSelected: function (mockMode, runtime, onUpdate) {
            var rowIndex = state.selected;
            var result;

            if (rowIndex < state.entries.length) {
                if (mockMode) {
                    setFileResult("MOCK · NOT EXECUTED",
                        "File selection is synthetic only in PC Mock Mode.");
                } else {
                    selectFile(actionIndexFor(rowIndex), rowIndex);
                }
                result = state.fileResult;
                if (onUpdate) {
                    onUpdate();
                }
                return result;
            } else if (mockMode) {
                mockAction(actionIndexFor(rowIndex));
            } else {
                runAction(actionIndexFor(rowIndex), runtime);
            }

            result = state.results[actionIndexFor(rowIndex)] || null;
            if (onUpdate) {
                onUpdate();
            }
            return result;
        },

        getLogLines: function () {
            return buildLogLines();
        },

        getCallLog: function () {
            return state.callLog.slice(0);
        },

        getPlayerEvents: function () {
            return state.events.slice(0);
        },

        /* Diagnostic mirror of the native $USB_DIR expansion. Never applied to
           the raw path that is passed to Player. */
        resolvePath: function (path) {
            return expandUsbDir(path);
        },

        ROOT_PATH: ROOT_PATH,
        ACTION_COUNT: ACTIONS.length
    };

}(Svyatogor.Runtime));
