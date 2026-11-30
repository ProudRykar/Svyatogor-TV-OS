/*
 * Svyatogor TV OS - native Samsung Player API diagnostic screen.
 *
 * ES5 only. This is an isolated experiment, not the USB Music player: it uses
 * the documented PLAYER_172 SEF plugin object and executes Player methods with
 * the raw path returned by sf.service.USB.show(). It never creates an <audio>
 * element, never rewrites the USB path and does not claim device playback.
 *
 * The screen also offers an in-app USB browser built on the documented
 * FileSystem.readDir(). It uses the documented $USB_DIR token only, never
 * invents a mount path and never adds file:// or other synthetic prefixes.
 * The AppsFramework picker is left intact, but its failure is reported as an
 * initialization problem instead of being faked with a local translation.
 *
 * Mock Mode replaces the plugin with a local stub and labels every result as a
 * stub. No Samsung API, network request or sound-producing action runs in Mock
 * Mode. All remote input still goes through the existing Runtime InputManager.
 */
var UsbNativePlayer = {
    widgetAPI: null,
    runtime: null,
    mockMode: false,
    api: {picker: false, fileSystem: false, plugin: false, player: false},
    plugin: null,
    player: null,
    opened: false,
    openResult: null,
    pickerResult: null,
    path: "",
    pathMeta: "РЕЗУЛЬТАТ USB: НЕ ПОЛУЧЕН",
    selectedIndex: 0,
    mode: "actions",
    browser: {root: "", current: "", stack: [], entries: [],
        selectedIndex: 0, source: ""},
    duration: "—",
    playTime: "—",
    log: [],
    previousDocumentHandler: null
};

UsbNativePlayer.ACTIONS = [
    {id: "pick", label: "ВЫБРАТЬ MP3", hint: "sf.service.USB.show"},
    {id: "browse", label: "USB FILES", hint: "FileSystem.readDir"},
    {id: "play", label: "PLAY(ПУТЬ)", hint: 'Execute("Play", path)'},
    {id: "initstart", label: "INIT + START", hint: "InitPlayer → StartPlayback"},
    {id: "pause", label: "PAUSE", hint: 'Execute("Pause")'},
    {id: "resume", label: "RESUME", hint: 'Execute("Resume")'},
    {id: "stop", label: "STOP", hint: 'Execute("Stop")'},
    {id: "duration", label: "DURATION", hint: 'Execute("GetDuration")'}
];

UsbNativePlayer.PLAYER_EVENTS = [
    "OnConnectionFailed", "OnAuthenticationFailed", "OnStreamNotFound",
    "OnNetworkDisconnected", "OnRenderError", "OnRenderingComplete",
    "OnStreamInfoReady", "OnBufferingStart", "OnBufferingComplete",
    "OnBufferingProgress", "OnCurrentPlayTime"
];

UsbNativePlayer.onLoad = function () {
    try {
        UsbNativePlayer.widgetAPI = new Common.API.Widget();
    } catch (error) {
        UsbNativePlayer.widgetAPI = null;
    }

    UsbNativePlayer.mockMode = UsbNativePlayer.detectMockMode();
    if (UsbNativePlayer.mockMode) {
        UsbNativePlayer.enableMockChrome();
    }
    UsbNativePlayer.detectApi();

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        UsbNativePlayer.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.1050",
            notifyWidgetReady: false,
            inputTarget: UsbNativePlayer.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: UsbNativePlayer.mockMode
        });
        UsbNativePlayer.runtime.on("input:key", UsbNativePlayer.onKey);
    }

    window.onshow = function () {
        UsbNativePlayer.focusRemote();
    };
    window.onbeforeunload = function () {
        if (!UsbNativePlayer.mockMode && UsbNativePlayer.opened) {
            try {
                UsbNativePlayer.execute("Stop", []);
            } catch (error) {
                /* Page teardown must not throw on Orsay WebKit. */
            }
        }
    };

    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ?
        "MOCK · СТУБ PLAYER · ВЫБЕРИТЕ MP3" : "ВЫБЕРИТЕ MP3");
    UsbNativePlayer.render();
    UsbNativePlayer.focusRemote();

    if (UsbNativePlayer.mockMode) {
        UsbNativePlayer.installMockKeys();
    }
};

UsbNativePlayer.detectMockMode = function () {
    var search = String(window.location.search || "");
    var hash = String(window.location.hash || "");
    var hasCommon = false;

    if (search.indexOf("mock=1") !== -1 || hash.indexOf("#mock") !== -1) {
        return true;
    }
    try {
        hasCommon = typeof Common !== "undefined" && !!Common.API;
    } catch (error) {
        hasCommon = false;
    }
    return !hasCommon;
};

UsbNativePlayer.enableMockChrome = function () {
    var body = document.body;
    var banner = document.getElementById("mock-banner");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (banner) {
        banner.style.display = "block";
    }
};

UsbNativePlayer.detectApi = function () {
    var service = null;

    try {
        UsbNativePlayer.api.plugin = !!document.getElementById("plugin");
    } catch (error) {
        UsbNativePlayer.api.plugin = false;
    }
    if (UsbNativePlayer.mockMode) {
        UsbNativePlayer.api.picker = true;
        UsbNativePlayer.api.fileSystem = true;
        return;
    }
    try {
        service = window.sf && window.sf.service && window.sf.service.USB;
        UsbNativePlayer.api.picker = !!(service && typeof service.show === "function");
    } catch (error) {
        UsbNativePlayer.api.picker = false;
    }
    try {
        UsbNativePlayer.api.fileSystem = typeof window.FileSystem === "function";
    } catch (error) {
        UsbNativePlayer.api.fileSystem = false;
    }
};

UsbNativePlayer.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "13": 13, "27": 46, "8": 8,
        "79": 79, "80": 80, "83": 83
    };

    UsbNativePlayer.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = UsbNativePlayer.previousDocumentHandler;

        if (!tvCode || !UsbNativePlayer.runtime || !UsbNativePlayer.runtime.input) {
            return previous ? previous(eventObject) : true;
        }
        if (eventObject && typeof eventObject.preventDefault === "function") {
            eventObject.preventDefault();
        } else if (eventObject) {
            eventObject.returnValue = false;
        }
        self.runtime.input.handleKey(tvCode, eventObject);
        if (previous) { previous(eventObject); }
        return false;
    };
};

UsbNativePlayer.normalizeKeyName = function (name) {
    var text = String(name || "");
    var suffix;

    if (text.indexOf("GENERIC_") === 0) {
        suffix = text.substring(8);
        if (suffix === "DELETE") { return "KEY_RETURN"; }
        if (suffix === "BACKSPACE") { return "KEY_EXIT"; }
        return "KEY_" + suffix;
    }
    return text;
};

UsbNativePlayer.onKey = function (record) {
    var key = UsbNativePlayer.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_PLAY") {
        UsbNativePlayer.playUrl();
        return;
    }
    if (key === "KEY_PAUSE") {
        UsbNativePlayer.pause();
        return;
    }
    if (key === "KEY_STOP") {
        UsbNativePlayer.stop();
        return;
    }
    if (key === "KEY_RETURN") {
        UsbNativePlayer.goBack();
        return;
    }
    if (key === "KEY_EXIT") {
        UsbNativePlayer.requestExit();
        return;
    }
    if (UsbNativePlayer.mode === "browser") {
        if (key === "KEY_UP") {
            UsbNativePlayer.selectBrowser(-1);
        } else if (key === "KEY_DOWN") {
            UsbNativePlayer.selectBrowser(1);
        } else if (key === "KEY_ENTER") {
            UsbNativePlayer.activateBrowser();
        }
        return;
    }
    if (key === "KEY_UP") {
        UsbNativePlayer.select(-1);
    } else if (key === "KEY_DOWN") {
        UsbNativePlayer.select(1);
    } else if (key === "KEY_ENTER") {
        UsbNativePlayer.activate();
    }
};

UsbNativePlayer.focusRemote = function () {
    var focusElement = document.getElementById("remote-focus");

    if (focusElement && typeof focusElement.focus === "function") {
        try {
            focusElement.focus();
        } catch (error) {
            /* Hidden anchor focus is optional in Orsay WebKit. */
        }
    }
};

UsbNativePlayer.setStatus = function (text) {
    var element = document.getElementById("status");

    if (element) {
        element.innerHTML = UsbNativePlayer.escape(String(text || ""));
    }
};

UsbNativePlayer.escape = function (value) {
    return String(value === null || typeof value === "undefined" ? "" : value)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};

UsbNativePlayer.select = function (direction) {
    var count = UsbNativePlayer.ACTIONS.length;

    UsbNativePlayer.selectedIndex += direction;
    while (UsbNativePlayer.selectedIndex < 0) { UsbNativePlayer.selectedIndex += count; }
    while (UsbNativePlayer.selectedIndex >= count) { UsbNativePlayer.selectedIndex -= count; }
    UsbNativePlayer.render();
};

UsbNativePlayer.activate = function () {
    var action = UsbNativePlayer.ACTIONS[UsbNativePlayer.selectedIndex];

    if (!action) { return; }
    if (action.id === "pick") {
        UsbNativePlayer.openUsbPicker();
    } else if (action.id === "browse") {
        UsbNativePlayer.openFileSystemBrowser();
    } else if (action.id === "play") {
        UsbNativePlayer.playUrl();
    } else if (action.id === "initstart") {
        UsbNativePlayer.initStart();
    } else if (action.id === "pause") {
        UsbNativePlayer.pause();
    } else if (action.id === "resume") {
        UsbNativePlayer.resume();
    } else if (action.id === "stop") {
        UsbNativePlayer.stop();
    } else if (action.id === "duration") {
        UsbNativePlayer.getDuration();
    }
};

UsbNativePlayer.openUsbPicker = function () {
    var service = null;

    if (UsbNativePlayer.mockMode) {
        UsbNativePlayer.onUsbResult(["/mock/Music/native-selection.mp3"]);
        return;
    }
    try {
        service = window.sf && window.sf.service && window.sf.service.USB;
    } catch (error) {
        service = null;
    }
    if (!service || typeof service.show !== "function") {
        UsbNativePlayer.logError("sf.service.USB.show недоступен");
        return;
    }
    UsbNativePlayer.setStatus("ВЫБЕРИТЕ MP3 В ОКНЕ USB");
    try {
        service.show({
            fileType: "music",
            callback: function (result) {
                UsbNativePlayer.onUsbResult(result);
            }
        });
    } catch (error) {
        UsbNativePlayer.logError("USB picker: " + String(error) +
            " · sf.service.USB требует полной инициализации Apps Framework " +
            "(app.json, lang, init.js)");
        UsbNativePlayer.setStatus("PICKER НЕДОСТУПЕН · ИСПОЛЬЗУЙТЕ USB FILES");
    }
};

UsbNativePlayer.onUsbResult = function (result) {
    var count = result && typeof result.length === "number" ? result.length : 0;
    var first = count ? result[0] : null;
    var type = typeof first;

    UsbNativePlayer.pickerResult = result;
    if (type === "string") {
        UsbNativePlayer.path = first;
    } else {
        UsbNativePlayer.path = "";
        UsbNativePlayer.logEvent("PICKER", "RESULT[0] is " + type + ", not a string");
    }
    UsbNativePlayer.pathMeta = "РЕЗУЛЬТАТ USB: " + count + " · TYPE[0]: " + type;
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ?
        "MOCK · ПУТЬ ПОЛУЧЕН (НЕ USB)" :
        (UsbNativePlayer.path ? "ПУТЬ ПОЛУЧЕН" : "ПУТЬ НЕ СТРОКА"));
    UsbNativePlayer.render();
};

UsbNativePlayer.joinPath = function (base, name) {
    var root = String(base || "");
    var part = String(name || "");

    if (!root) { return part; }
    return root.charAt(root.length - 1) === "/" ? root + part : root + "/" + part;
};

UsbNativePlayer.mockEntries = function (dirPath) {
    var tree = {
        "$USB_DIR": [
            {name: "Music", isDir: true},
            {name: "notes.txt", isDir: false}
        ],
        "$USB_DIR/Music": [
            {name: "Artist", isDir: true}
        ],
        "$USB_DIR/Music/Artist": [
            {name: "native-selection.mp3", isDir: false}
        ]
    };
    return tree[String(dirPath || "")] || [];
};

UsbNativePlayer.tryReadDir = function (dirPath) {
    var fileSystem;
    var entries;

    if (UsbNativePlayer.mockMode) {
        return UsbNativePlayer.mockEntries(dirPath);
    }
    if (!UsbNativePlayer.api.fileSystem) { return null; }
    try {
        fileSystem = new window.FileSystem();
        entries = fileSystem.readDir(dirPath);
        if (entries && typeof entries.length === "number") { return entries; }
    } catch (error) {
        return null;
    }
    return null;
};

UsbNativePlayer.filterEntries = function (entries) {
    var result = [];
    var entry;
    var i;

    for (i = 0; entries && i < entries.length; i += 1) {
        entry = entries[i];
        if (!entry || typeof entry.name !== "string") { continue; }
        if (entry.isDir || /\.mp3$/i.test(entry.name)) {
            result.push({name: entry.name, isDir: !!entry.isDir});
        }
    }
    return result;
};

UsbNativePlayer.detectUsbRoot = function () {
    var candidates = [];
    var storage = null;
    var deviceId;
    var mountPath;
    var i;
    var entries;

    /* The Storage plugin object is only detected, never invented or created. */
    try {
        storage = document.getElementById("pluginObjectStorage");
    } catch (error) {
        storage = null;
    }
    if (storage && typeof storage.GetUSBDeviceID === "function" &&
            typeof storage.GetUSBMountPath === "function") {
        try {
            deviceId = storage.GetUSBDeviceID(0);
            mountPath = storage.GetUSBMountPath(deviceId, 0);
            if (mountPath) {
                candidates.push({
                    path: "$USB_DIR/" + String(mountPath).replace(/^\/+/, ""),
                    source: "Storage plugin"
                });
            }
        } catch (error) {
            /* Fall through to the documented $USB_DIR root token. */
        }
    }
    candidates.push({path: "$USB_DIR", source: "$USB_DIR"});
    candidates.push({path: "$USB_DIR/", source: "$USB_DIR/"});

    for (i = 0; i < candidates.length; i += 1) {
        entries = UsbNativePlayer.tryReadDir(candidates[i].path);
        if (entries) {
            return {
                ok: true,
                root: candidates[i].path,
                entries: entries,
                source: candidates[i].source
            };
        }
    }
    return {ok: false, candidates: candidates};
};

UsbNativePlayer.readBrowserEntries = function (dirPath) {
    var entries = UsbNativePlayer.tryReadDir(dirPath);

    if (!entries) {
        UsbNativePlayer.logError("FileSystem.readDir не вернул список: " + dirPath);
        return [];
    }
    return UsbNativePlayer.filterEntries(entries);
};

UsbNativePlayer.openFileSystemBrowser = function () {
    var probe;
    var i;
    var names = [];

    if (UsbNativePlayer.mockMode) {
        probe = {
            ok: true,
            root: "$USB_DIR",
            entries: UsbNativePlayer.mockEntries("$USB_DIR"),
            source: "MOCK"
        };
    } else {
        probe = UsbNativePlayer.detectUsbRoot();
    }
    if (!probe || !probe.ok) {
        for (i = 0; probe && i < probe.candidates.length; i += 1) {
            names.push(probe.candidates[i].path);
        }
        UsbNativePlayer.logError("USB root недоступен: " + names.join(" · "));
        UsbNativePlayer.setStatus("НЕТ ДОСТУПА К USB ЧЕРЕЗ FILESYSTEM");
        return;
    }

    UsbNativePlayer.browser.root = probe.root;
    UsbNativePlayer.browser.current = probe.root;
    UsbNativePlayer.browser.stack = [];
    UsbNativePlayer.browser.entries = UsbNativePlayer.filterEntries(probe.entries);
    UsbNativePlayer.browser.selectedIndex = 0;
    UsbNativePlayer.browser.source = probe.source;
    UsbNativePlayer.mode = "browser";
    UsbNativePlayer.pickerResult = null;
    UsbNativePlayer.logEvent("BROWSER", "ROOT " + probe.source + " · " + probe.root +
        " · ЗАПИСЕЙ " + UsbNativePlayer.browser.entries.length);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ?
        "MOCK · FILESYSTEM · КАТАЛОГ USB" : "FILESYSTEM · КАТАЛОГ USB");
    UsbNativePlayer.render();
};

UsbNativePlayer.selectBrowser = function (direction) {
    var count = UsbNativePlayer.browser.entries.length;

    if (!count) { return; }
    UsbNativePlayer.browser.selectedIndex += direction;
    while (UsbNativePlayer.browser.selectedIndex < 0) {
        UsbNativePlayer.browser.selectedIndex += count;
    }
    while (UsbNativePlayer.browser.selectedIndex >= count) {
        UsbNativePlayer.browser.selectedIndex -= count;
    }
    UsbNativePlayer.render();
};

UsbNativePlayer.activateBrowser = function () {
    var entry = UsbNativePlayer.browser.entries[
        UsbNativePlayer.browser.selectedIndex];
    var fullPath;

    if (!entry) {
        UsbNativePlayer.setStatus("КАТАЛОГ ПУСТ");
        return;
    }
    fullPath = UsbNativePlayer.joinPath(
        UsbNativePlayer.browser.current, entry.name);
    if (entry.isDir) {
        UsbNativePlayer.browser.stack.push(UsbNativePlayer.browser.current);
        UsbNativePlayer.browser.current = fullPath;
        UsbNativePlayer.browser.entries = UsbNativePlayer.readBrowserEntries(fullPath);
        UsbNativePlayer.browser.selectedIndex = 0;
        UsbNativePlayer.setStatus("ПАПКА: " + fullPath);
        UsbNativePlayer.render();
        return;
    }
    if (!/\.mp3$/i.test(entry.name)) {
        UsbNativePlayer.setStatus("ВЫБЕРИТЕ MP3");
        return;
    }
    UsbNativePlayer.path = fullPath;
    UsbNativePlayer.pickerResult = null;
    UsbNativePlayer.pathMeta = "ВЫБРАНО ИЗ FILESYSTEM: " +
        UsbNativePlayer.browser.source;
    UsbNativePlayer.mode = "actions";
    UsbNativePlayer.selectedIndex = 2;
    UsbNativePlayer.logEvent("BROWSER", "SELECTED " + fullPath);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ?
        "MOCK · MP3 ВЫБРАН ИЗ FILESYSTEM (НЕ USB)" :
        "MP3 ВЫБРАН ИЗ FILESYSTEM");
    UsbNativePlayer.render();
};

UsbNativePlayer.makeMockPlugin = function () {
    return {
        Open: function () {
            if (!window.Player) { window.Player = {}; }
            return true;
        },
        Execute: function (method) {
            if (method === "GetDuration") { return 12; }
            if (method === "GetPlayerVersion") { return "UNIPLAYER-000000"; }
            return true;
        }
    };
};

UsbNativePlayer.ensurePlayer = function () {
    var i;
    var handler;

    if (UsbNativePlayer.opened && UsbNativePlayer.player) { return true; }
    if (!UsbNativePlayer.api.plugin) {
        UsbNativePlayer.logError("PLAYER OBJECT ABSENT");
        return false;
    }

    if (UsbNativePlayer.mockMode) {
        UsbNativePlayer.plugin = UsbNativePlayer.makeMockPlugin();
    } else {
        UsbNativePlayer.plugin = document.getElementById("plugin");
        if (!UsbNativePlayer.plugin ||
                typeof UsbNativePlayer.plugin.Open !== "function" ||
                typeof UsbNativePlayer.plugin.Execute !== "function") {
            UsbNativePlayer.logError("SEF Player plugin has no Open/Execute");
            return false;
        }
    }

    try {
        UsbNativePlayer.openResult = UsbNativePlayer.plugin.Open(
            "Player", "1.112", "Player");
        UsbNativePlayer.logCall("Open", UsbNativePlayer.openResult,
            ["Player", "1.112", "Player"]);
        UsbNativePlayer.opened = true;
        UsbNativePlayer.player = window.Player || null;
        UsbNativePlayer.api.player = !!UsbNativePlayer.player;
        if (!UsbNativePlayer.player) {
            UsbNativePlayer.logError("Global Player object absent after Open");
            return false;
        }
        for (i = 0; i < UsbNativePlayer.PLAYER_EVENTS.length; i += 1) {
            handler = UsbNativePlayer.PLAYER_EVENTS[i];
            (function (name) {
                UsbNativePlayer.player[name] = function () {
                    UsbNativePlayer.onPlayerEvent(name, arguments);
                };
            }(handler));
        }
        return true;
    } catch (error) {
        UsbNativePlayer.logError("Player Open failed: " + String(error));
        return false;
    }
};

UsbNativePlayer.onPlayerEvent = function (name, args) {
    var parts = [];
    var i;

    for (i = 0; i < args.length; i += 1) {
        parts.push(UsbNativePlayer.formatArg(args[i]));
    }
    UsbNativePlayer.logEvent(name, parts.join(" · "));

    if (name === "OnStreamInfoReady") {
        UsbNativePlayer.setDuration(UsbNativePlayer.execute("GetDuration", []));
        UsbNativePlayer.setStatus("STREAM INFO READY");
    } else if (name === "OnCurrentPlayTime") {
        UsbNativePlayer.playTime = parts.length ? parts[0] : "—";
        UsbNativePlayer.render();
    } else if (name === "OnRenderingComplete") {
        UsbNativePlayer.setStatus("ВОСПРОИЗВЕДЕНИЕ ЗАВЕРШЕНО");
    } else if (name === "OnRenderError") {
        UsbNativePlayer.logError("RenderError: " + parts.join(" · "));
    }
};

UsbNativePlayer.execute = function (method, args) {
    var values = args || [];
    var result;

    if (!UsbNativePlayer.ensurePlayer()) { return undefined; }
    try {
        result = UsbNativePlayer.plugin.Execute.apply(
            UsbNativePlayer.plugin, [method].concat(values));
        UsbNativePlayer.logCall(method, result, values);
        if (UsbNativePlayer.mockMode &&
                (method === "Play" || method === "StartPlayback")) {
            UsbNativePlayer.fireMockEvent("OnStreamInfoReady", []);
            UsbNativePlayer.fireMockEvent("OnCurrentPlayTime", [1000]);
        }
        return result;
    } catch (error) {
        UsbNativePlayer.logError("Execute(" + method + "): " + String(error));
        return undefined;
    }
};

UsbNativePlayer.fireMockEvent = function (name, args) {
    var handler = UsbNativePlayer.player ? UsbNativePlayer.player[name] : null;

    if (typeof handler === "function") {
        handler.apply(UsbNativePlayer.player, args || []);
    }
};

UsbNativePlayer.playUrl = function () {
    if (!UsbNativePlayer.path) {
        UsbNativePlayer.setStatus("СНАЧАЛА ВЫБЕРИТЕ MP3");
        return;
    }
    UsbNativePlayer.execute("Play", [UsbNativePlayer.path]);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ?
        "MOCK · Play() ВЫЗВАН · РЕАЛЬНОГО ЗВУКА НЕТ" :
        "Play() ВЫЗВАН · ПРОВЕРЬТЕ СОБЫТИЯ И ЗВУК");
};

UsbNativePlayer.initStart = function () {
    var initResult;

    if (!UsbNativePlayer.path) {
        UsbNativePlayer.setStatus("СНАЧАЛА ВЫБЕРИТЕ MP3");
        return;
    }
    initResult = UsbNativePlayer.execute("InitPlayer", [UsbNativePlayer.path]);
    if (initResult === false) {
        UsbNativePlayer.setStatus("InitPlayer ВЕРНУЛ FALSE");
        return;
    }
    UsbNativePlayer.execute("StartPlayback", []);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ?
        "MOCK · INIT+START ВЫЗВАНЫ · РЕАЛЬНОГО ЗВУКА НЕТ" :
        "INIT+START ВЫЗВАНЫ · ПРОВЕРЬТЕ СОБЫТИЯ И ЗВУК");
};

UsbNativePlayer.pause = function () {
    UsbNativePlayer.execute("Pause", []);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ? "MOCK · PAUSE ВЫЗВАН" :
        "PAUSE ВЫЗВАН");
};

UsbNativePlayer.resume = function () {
    UsbNativePlayer.execute("Resume", []);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ? "MOCK · RESUME ВЫЗВАН" :
        "RESUME ВЫЗВАН");
};

UsbNativePlayer.stop = function () {
    UsbNativePlayer.execute("Stop", []);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ? "MOCK · STOP ВЫЗВАН" :
        "STOP ВЫЗВАН");
};

UsbNativePlayer.getDuration = function () {
    var value = UsbNativePlayer.execute("GetDuration", []);

    UsbNativePlayer.setDuration(value);
    UsbNativePlayer.setStatus(UsbNativePlayer.mockMode ?
        "MOCK · ДЛИТЕЛЬНОСТЬ ИЗ СТУБА" : "ДЛИТЕЛЬНОСТЬ ЗАПРОШЕНА");
};

UsbNativePlayer.setDuration = function (value) {
    if (value === -1 || value === null || typeof value === "undefined" ||
            value === "") {
        UsbNativePlayer.duration = "—";
    } else {
        UsbNativePlayer.duration = UsbNativePlayer.formatArg(value) + " s";
    }
    UsbNativePlayer.render();
};

UsbNativePlayer.formatArg = function (value) {
    var text;

    if (typeof value === "string") { return value; }
    try {
        text = String(value);
    } catch (error) {
        text = "[unprintable]";
    }
    return text.length > 96 ? text.substring(0, 93) + "..." : text;
};

UsbNativePlayer.logCall = function (method, result, args) {
    UsbNativePlayer.pushLog("CALL", method + "(" +
        UsbNativePlayer.formatArgs(args) + ") → " +
        UsbNativePlayer.formatArg(result));
};

UsbNativePlayer.logEvent = function (name, detail) {
    UsbNativePlayer.pushLog("EVENT", name + (detail ? " · " + detail : ""));
};

UsbNativePlayer.logError = function (message) {
    UsbNativePlayer.pushLog("ERROR", message);
    UsbNativePlayer.setStatus("ОШИБКА · СМОТРИТЕ ЖУРНАЛ");
};

UsbNativePlayer.formatArgs = function (args) {
    var parts = [];
    var i;

    for (i = 0; i < args.length; i += 1) {
        parts.push(UsbNativePlayer.formatArg(args[i]));
    }
    return parts.join(", ");
};

UsbNativePlayer.pushLog = function (kind, text) {
    UsbNativePlayer.log.push({kind: kind, text: text});
    if (UsbNativePlayer.log.length > 24) { UsbNativePlayer.log.shift(); }
    UsbNativePlayer.render();
};

UsbNativePlayer.goBack = function () {
    var parent;

    if (UsbNativePlayer.mode === "browser") {
        if (UsbNativePlayer.browser.stack.length) {
            parent = UsbNativePlayer.browser.stack.pop();
            UsbNativePlayer.browser.current = parent;
            UsbNativePlayer.browser.entries = UsbNativePlayer.readBrowserEntries(parent);
            UsbNativePlayer.browser.selectedIndex = 0;
            UsbNativePlayer.setStatus("НАЗАД: " + parent);
            UsbNativePlayer.render();
            return;
        }
        UsbNativePlayer.mode = "actions";
        UsbNativePlayer.setStatus("ВЫХОД ИЗ ПРОСМОТРА USB");
        UsbNativePlayer.render();
        return;
    }
    window.location.href = SvyatogorNavigation.sectionUrl("usbmusic",
        UsbNativePlayer.mockMode);
};

UsbNativePlayer.requestExit = function () {
    var sent = false;

    if (UsbNativePlayer.widgetAPI &&
            typeof UsbNativePlayer.widgetAPI.sendExitEvent === "function") {
        try {
            UsbNativePlayer.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    UsbNativePlayer.setStatus(sent ? "ВЫХОД" :
        (UsbNativePlayer.mockMode ? "ВЫХОД В РЕЖИМЕ ПРОВЕРКИ" :
            "ВЫХОД НЕДОСТУПЕН"));
};

UsbNativePlayer.render = function () {
    var list = document.getElementById("native-action-list");
    var actions = document.getElementById("native-actions");
    var browser = document.getElementById("native-browser");
    var browserTitle = document.getElementById("native-browser-title");
    var browserList = document.getElementById("native-browser-list");
    var keyhint = document.getElementById("native-keyhint");
    var pathValue = document.getElementById("native-path-value");
    var pathMeta = document.getElementById("native-path-meta");
    var pluginState = document.getElementById("native-plugin-state");
    var duration = document.getElementById("native-duration");
    var log = document.getElementById("native-log");
    var html = "";
    var i;
    var item;
    var entry;
    var isBrowser = UsbNativePlayer.mode === "browser";

    if (actions) { actions.style.display = isBrowser ? "none" : "block"; }
    if (browser) { browser.style.display = isBrowser ? "block" : "none"; }
    if (keyhint) {
        keyhint.innerHTML = UsbNativePlayer.escape(isBrowser ?
            "▲ ▼ ВЫБОР · ENTER ОТКРЫТЬ · RETURN НАЗАД · P/O/S ТРАНСПОРТ" :
            "▲ ▼ ВЫБОР · ENTER ДЕЙСТВИЕ · RETURN НАЗАД · P/O/S ТРАНСПОРТ");
    }
    if (list && !isBrowser) {
        for (i = 0; i < UsbNativePlayer.ACTIONS.length; i += 1) {
            item = UsbNativePlayer.ACTIONS[i];
            html += '<div class="native-action' +
                (i === UsbNativePlayer.selectedIndex ? ' focused' : '') + '">' +
                '<span class="native-action-label">' +
                UsbNativePlayer.escape(item.label) + '</span>' +
                '<span class="native-action-hint">' +
                UsbNativePlayer.escape(item.hint) + '</span></div>';
        }
        list.innerHTML = html;
    }
    if (browserTitle && isBrowser) {
        browserTitle.innerHTML = UsbNativePlayer.escape(
            "USB · КАТАЛОГ · " + (UsbNativePlayer.browser.current || "—"));
    }
    if (browserList && isBrowser) {
        html = "";
        for (i = 0; i < UsbNativePlayer.browser.entries.length; i += 1) {
            entry = UsbNativePlayer.browser.entries[i];
            html += '<div class="native-entry' +
                (i === UsbNativePlayer.browser.selectedIndex ? ' focused' : '') +
                '">' +
                '<span class="native-entry-label">' +
                UsbNativePlayer.escape((entry.isDir ? "[ПАПКА] " : "[MP3] ") +
                    entry.name) + '</span>' +
                '<span class="native-entry-hint">' +
                UsbNativePlayer.escape(entry.isDir ? "ENTER ОТКРЫТЬ" :
                    UsbNativePlayer.joinPath(
                        UsbNativePlayer.browser.current, entry.name)) +
                '</span></div>';
        }
        browserList.innerHTML = html ||
            '<div class="native-entry-empty">КАТАЛОГ ПУСТ · RETURN НАЗАД</div>';
    }
    if (pathValue) {
        pathValue.innerHTML = UsbNativePlayer.escape(
            UsbNativePlayer.path || "НЕТ ВЫБРАННОГО ФАЙЛА");
    }
    if (pathMeta) {
        pathMeta.innerHTML = UsbNativePlayer.escape(UsbNativePlayer.pathMeta);
    }
    if (pluginState) {
        pluginState.innerHTML = UsbNativePlayer.escape(
            "ОБЪЕКТ: " + (UsbNativePlayer.api.plugin ? "ЕСТЬ" : "НЕТ") +
            " · PLAYER: " + (UsbNativePlayer.api.player ? "ЕСТЬ" : "НЕТ") +
            " · OPEN: " + (UsbNativePlayer.opened ?
                UsbNativePlayer.formatArg(UsbNativePlayer.openResult) : "НЕ ВЫЗЫВАЛСЯ") +
            " · ВРЕМЯ: " + UsbNativePlayer.playTime);
    }
    if (duration) {
        duration.innerHTML = UsbNativePlayer.escape(
            "ДЛИТЕЛЬНОСТЬ: " + UsbNativePlayer.duration);
    }
    if (log) {
        html = "";
        for (i = UsbNativePlayer.log.length - 1; i >= 0; i -= 1) {
            html += '<div class="native-log-row native-' +
                UsbNativePlayer.log[i].kind.toLowerCase() + '">' +
                UsbNativePlayer.escape(UsbNativePlayer.log[i].kind + " · " +
                    UsbNativePlayer.log[i].text) + '</div>';
        }
        log.innerHTML = html || '<div class="native-log-empty">ЖУРНАЛ ПУСТ</div>';
    }
};
