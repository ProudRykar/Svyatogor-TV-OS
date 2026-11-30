/*
 * Svyatogor TV OS - CImageViewer functional test controller.
 *
 * ES5 only. This page never changes the TV source and never sends Legacy KEY_*,
 * SEF Open()/Execute(), DIAL POST or SOAP Set*. CImageViewer.js is loaded by the
 * page, but no constructor or method is called until the user selects the
 * corresponding action with ENTER. A call result is never presented as visual
 * confirmation: the user must check the TV screen manually.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var SystemImageViewer = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    mockMode: false,
    instance: null,
    constructorAvailable: false,
    methods: {},
    sourceApi: null,
    currentSource: null,
    currentSourceKnown: false,
    savedSource: null,
    sourceMethods: {},
    sourceSwitchedToMedia: false,
    exitWarningShown: false,
    results: {},
    lastError: "",
    selectedIndex: 0,
    previousDocumentHandler: null
};

SystemImageViewer.MEDIA_SOURCE_NUMBER = 43;
SystemImageViewer.WINDOW_ID = 0;

SystemImageViewer.ACTIONS = [
    {id: "source-read", group: "MEDIA SOURCE", label: "Read Current Source",
     call: "webapis.tv.window.getSource(0)"},
    {id: "source-save", group: "MEDIA SOURCE", label: "Save Current Source",
     call: "save previously read source once"},
    {id: "source-media", group: "MEDIA SOURCE", label: "Switch to Media",
     call: "webapis.tv.window.setSource(0, 43) · PL_WINDOW_SOURCE_MEDIA"},
    {id: "source-restore", group: "MEDIA SOURCE", label: "Restore Previous Source",
     call: "webapis.tv.window.setSource(0, savedSource)"},
    {id: "constructor", group: "IMAGEVIEWER", label: "CImageViewer constructor", call: "typeof CImageViewer"},
    {id: "initialize", group: "IMAGEVIEWER", label: "Initialize", call: "new CImageViewer('SvyatogorTest')"},
    {id: "setFrameArea", group: "IMAGEVIEWER", label: "Set Frame", call: "setFrameArea(0, 0, 960, 540)"},
    {id: "play", group: "IMAGEVIEWER", label: "Play Image", call: "play('$WIDGET/assets/imageviewer-test.jpg', 960, 540)"},
    {id: "show", group: "IMAGEVIEWER", label: "Show", call: "show()"},
    {id: "stop", group: "IMAGEVIEWER", label: "Stop", call: "stop()"},
    {id: "clearScreen", group: "IMAGEVIEWER", label: "Clear Screen", call: "clearScreen()"},
    {id: "hide", group: "IMAGEVIEWER", label: "Hide", call: "hide()"},
    {id: "destroy", group: "IMAGEVIEWER", label: "Destroy", call: "destroy()"}
];

SystemImageViewer.WARNING = "ПЕРЕД ТЕСТОМ САМОСТОЯТЕЛЬНО ВЫБЕРИТЕ ИСТОЧНИК MEDIA ПУЛЬТОМ. " +
    "ЗАПОМНИТЕ ТЕКУЩИЙ ИСТОЧНИК. ПОСЛЕ ТЕСТА ВЕРНИТЕСЬ КНОПКОЙ SOURCE. АВТОВОЗВРАТА НЕТ.";

SystemImageViewer.SOURCE_WARNING = "ПЕРЕКЛЮЧЕНИЕ ИСТОЧНИКА ТОЛЬКО ПО ENTER. ПЕРЕД Switch to Media " +
    "НУЖНО ВЫПОЛНИТЬ Read Current Source И Save Current Source. ВОЗВРАТ ТОЛЬКО ОТДЕЛЬНЫМ " +
    "Restore Previous Source. ПРИ ВЫХОДЕ СО СТРАНИЦЫ ИСТОЧНИК МОЖЕТ ОСТАТЬСЯ MEDIA.";

SystemImageViewer.onLoad = function () {
    try {
        SystemImageViewer.widgetAPI = new Common.API.Widget();
        SystemImageViewer.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        SystemImageViewer.widgetAPI = null;
        SystemImageViewer.tvKey = null;
    }

    SystemImageViewer.mockMode = SystemImageViewer.detectMockMode();
    if (SystemImageViewer.mockMode) {
        SystemImageViewer.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        SystemImageViewer.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.10.4-media-source",
            notifyWidgetReady: false,
            inputTarget: SystemImageViewer.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: true
        });
        SystemImageViewer.runtime.on("input:key", SystemImageViewer.onKey);
    }

    SystemImageViewer.inspectSourceApi();
    SystemImageViewer.inspect();
    SystemImageViewer.resetResults();
    SystemImageViewer.render();
    SystemImageViewer.renderSourceDiagnostics();
    SystemImageViewer.focusInput();
    SystemImageViewer.showFocus();

    if (SystemImageViewer.mockMode) {
        SystemImageViewer.installMockKeys();
        SystemImageViewer.setStatus("MOCK · NO SOURCE OR IMAGEVIEWER CALLS");
    } else {
        SystemImageViewer.setStatus(SystemImageViewer.canRestore() ?
            "MANUAL ACTIONS ONLY · RESTORE POSSIBLE" :
            "RESTORE IMPOSSIBLE · SOURCE API/METHOD ABSENT");
    }
};

SystemImageViewer.detectMockMode = function () {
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

SystemImageViewer.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("iv-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · NO LAUNCH"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) { hint.innerHTML = "MOCK: ↑↓ · ENTER · ESC НАЗАД · BACKSPACE EXIT"; }
};

SystemImageViewer.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

SystemImageViewer.installMockKeys = function () {
    var self = this;
    var map = {"38": 38, "40": 40, "13": 13, "27": 46, "8": 8};

    SystemImageViewer.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = SystemImageViewer.previousDocumentHandler;

        if (!tvCode || !SystemImageViewer.runtime || !SystemImageViewer.runtime.input) {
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

SystemImageViewer.normalizeKeyName = function (name) {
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

SystemImageViewer.onKey = function (record) {
    var key = SystemImageViewer.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        SystemImageViewer.select(-1);
    } else if (key === "KEY_DOWN") {
        SystemImageViewer.select(1);
    } else if (key === "KEY_ENTER") {
        SystemImageViewer.activate();
    } else if (key === "KEY_RETURN") {
        if (SystemImageViewer.warnIfSourceLeftOnMedia()) { return; }
        window.location.href = SvyatogorNavigation.returnUrl(
            SystemImageViewer.mockMode ? "index.html?mock=1" : "index.html",
            SystemImageViewer.mockMode);
    } else if (key === "KEY_EXIT") {
        if (SystemImageViewer.warnIfSourceLeftOnMedia()) { return; }
        SystemImageViewer.requestExit();
    }
};

SystemImageViewer.warnIfSourceLeftOnMedia = function () {
    if (!SystemImageViewer.sourceSwitchedToMedia || SystemImageViewer.exitWarningShown) {
        return false;
    }
    SystemImageViewer.exitWarningShown = true;
    SystemImageViewer.setStatus("WARNING · TV MAY REMAIN ON MEDIA · USE Restore Previous Source");
    var detail = document.getElementById("iv-focus-detail");
    if (detail) {
        detail.innerHTML = SystemImageViewer.escape(SystemImageViewer.SOURCE_WARNING);
    }
    return true;
};

SystemImageViewer.requestExit = function () {
    var sent = false;
    if (SystemImageViewer.widgetAPI && typeof SystemImageViewer.widgetAPI.sendExitEvent === "function") {
        try {
            SystemImageViewer.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    SystemImageViewer.setStatus(sent ? "EXIT REQUESTED" :
        (SystemImageViewer.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

SystemImageViewer.inspect = function () {
    var i;
    var id;

    SystemImageViewer.methods = {};
    for (i = 0; i < SystemImageViewer.ACTIONS.length; i += 1) {
        id = SystemImageViewer.ACTIONS[i].id;
        if (id === "constructor" || id === "initialize" || id.indexOf("source-") === 0) {
            continue;
        }
        if (SystemImageViewer.mockMode) {
            SystemImageViewer.methods[id] = false;
        } else {
            SystemImageViewer.methods[id] = !!(typeof window.CImageViewer === "function" &&
                window.CImageViewer.prototype &&
                typeof window.CImageViewer.prototype[id] === "function");
        }
    }

    if (SystemImageViewer.mockMode) {
        SystemImageViewer.constructorAvailable = false;
        return;
    }
    SystemImageViewer.constructorAvailable = typeof window.CImageViewer === "function";
};

SystemImageViewer.inspectSourceApi = function () {
    SystemImageViewer.sourceApi = null;
    SystemImageViewer.sourceMethods = {read: false, write: false};
    if (SystemImageViewer.mockMode) { return; }

    try {
        if (window.webapis && window.webapis.tv && window.webapis.tv.window) {
            SystemImageViewer.sourceApi = window.webapis.tv.window;
        }
    } catch (error) {
        SystemImageViewer.sourceApi = null;
    }
    SystemImageViewer.sourceMethods.read = !!(SystemImageViewer.sourceApi &&
        typeof SystemImageViewer.sourceApi.getSource === "function");
    SystemImageViewer.sourceMethods.write = !!(SystemImageViewer.sourceApi &&
        typeof SystemImageViewer.sourceApi.setSource === "function");
};

SystemImageViewer.sourceInfoText = function (value) {
    if (typeof value === "undefined" || value === null) { return "UNKNOWN"; }
    if (typeof value === "object") {
        try { return JSON.stringify(value); } catch (error) { return "OBJECT"; }
    }
    return String(value);
};

SystemImageViewer.cloneSource = function (value) {
    var copy;
    var key;
    if (value === null || typeof value !== "object") { return value; }
    copy = {};
    for (key in value) {
        if (Object.prototype.hasOwnProperty.call(value, key)) { copy[key] = value[key]; }
    }
    return copy;
};

SystemImageViewer.canRestore = function () {
    return SystemImageViewer.sourceMethods.read === true &&
        SystemImageViewer.sourceMethods.write === true;
};

SystemImageViewer.renderSourceDiagnostics = function () {
    var api = document.getElementById("iv-source-api");
    var methods = document.getElementById("iv-source-methods");
    var current = document.getElementById("iv-source-current");
    var list = document.getElementById("iv-source-list");
    var restore = document.getElementById("iv-source-restore");

    if (!api || !methods || !current || !list || !restore) { return; }
    if (SystemImageViewer.mockMode) {
        api.innerHTML = "NOT_PROBED";
        methods.innerHTML = "NOT_PROBED";
        current.innerHTML = "NOT_PROBED";
        list.innerHTML = "NOT_PROBED";
        restore.innerHTML = "NOT_PROBED";
        return;
    }
    api.innerHTML = SystemImageViewer.sourceApi ? "SUCCESS · PRESENT" :
        "UNSUPPORTED · API_ABSENT";
    methods.innerHTML = "getSource: " +
        (SystemImageViewer.sourceMethods.read ? "PRESENT" : "ABSENT") +
        " · setSource: " +
        (SystemImageViewer.sourceMethods.write ? "PRESENT" : "ABSENT");
    current.innerHTML = SystemImageViewer.currentSourceKnown ?
        SystemImageViewer.sourceInfoText(SystemImageViewer.currentSource) :
        "NOT_READ · NO CALL ON LOAD";
    list.innerHTML = "UNSUPPORTED · NO_ENUMERATION_API";
    restore.innerHTML = SystemImageViewer.canRestore() ?
        "SUCCESS · RESTORE POSSIBLE" :
        "UNSUPPORTED · RESTORE IMPOSSIBLE";
};

SystemImageViewer.readCurrentSource = function () {
    var value;
    var text;
    if (!SystemImageViewer.sourceMethods.read) {
        SystemImageViewer.currentSourceKnown = false;
        SystemImageViewer.setResult("source-read", "UNSUPPORTED · METHOD_ABSENT");
        SystemImageViewer.setStatus("UNSUPPORTED · GETSOURCE_ABSENT");
        return;
    }
    try {
        value = SystemImageViewer.sourceApi.getSource(SystemImageViewer.WINDOW_ID);
        if (typeof value === "undefined" || value === null ||
                (typeof value === "number" && value < 0)) {
            text = SystemImageViewer.sourceInfoText(value);
            SystemImageViewer.currentSourceKnown = false;
            SystemImageViewer.setResult("source-read", "ERROR · INVALID_SOURCE " + text);
            SystemImageViewer.setStatus("ERROR · INVALID_SOURCE " + text);
            return;
        }
        SystemImageViewer.currentSource = value;
        SystemImageViewer.currentSourceKnown = true;
        text = SystemImageViewer.sourceInfoText(value);
        SystemImageViewer.setResult("source-read", "SUCCESS · " + text);
        SystemImageViewer.setStatus("SUCCESS · CURRENT SOURCE " + text);
    } catch (error) {
        text = SystemImageViewer.errorText(error);
        SystemImageViewer.lastError = text;
        SystemImageViewer.currentSourceKnown = false;
        SystemImageViewer.setResult("source-read", "ERROR · " + text);
        SystemImageViewer.setStatus("ERROR · " + text);
    }
};

SystemImageViewer.saveCurrentSource = function () {
    if (!SystemImageViewer.currentSourceKnown) {
        SystemImageViewer.setResult("source-save", "ERROR · CURRENT_SOURCE_UNKNOWN");
        SystemImageViewer.setStatus("ERROR · READ CURRENT SOURCE FIRST");
        return;
    }
    if (SystemImageViewer.savedSource !== null) {
        SystemImageViewer.setResult("source-save", "SUCCESS · ALREADY_SAVED");
        SystemImageViewer.setStatus("SUCCESS · PREVIOUS SOURCE WAS NOT OVERWRITTEN");
        return;
    }
    SystemImageViewer.savedSource = SystemImageViewer.cloneSource(
        SystemImageViewer.currentSource);
    SystemImageViewer.setResult("source-save", "SUCCESS · SAVED");
    SystemImageViewer.setStatus("SUCCESS · PREVIOUS SOURCE SAVED");
};

SystemImageViewer.switchToMedia = function () {
    var result;
    if (!SystemImageViewer.sourceMethods.write) {
        SystemImageViewer.setResult("source-media", "UNSUPPORTED · METHOD_ABSENT");
        SystemImageViewer.setStatus("UNSUPPORTED · SETSOURCE_ABSENT");
        return;
    }
    if (!SystemImageViewer.currentSourceKnown) {
        SystemImageViewer.setResult("source-media", "ERROR · CURRENT_SOURCE_UNKNOWN");
        SystemImageViewer.setStatus("ERROR · READ CURRENT SOURCE FIRST");
        return;
    }
    if (SystemImageViewer.savedSource === null) {
        SystemImageViewer.setResult("source-media", "ERROR · SAVE_SOURCE_FIRST");
        SystemImageViewer.setStatus("ERROR · SAVE CURRENT SOURCE FIRST");
        return;
    }
    try {
        result = SystemImageViewer.sourceApi.setSource(SystemImageViewer.WINDOW_ID,
            SystemImageViewer.MEDIA_SOURCE_NUMBER);
        if (result === true || (typeof result === "number" && result > 0)) {
            SystemImageViewer.sourceSwitchedToMedia = true;
            SystemImageViewer.exitWarningShown = false;
            SystemImageViewer.setResult("source-media", "SUCCESS · VERIFY ON TV");
            SystemImageViewer.setStatus("SUCCESS · MEDIA SOURCE REQUESTED · VERIFY ON TV");
        } else {
            SystemImageViewer.setResult("source-media", "ERROR · SETSOURCE_FAILED " +
                SystemImageViewer.sourceInfoText(result));
            SystemImageViewer.setStatus("ERROR · SETSOURCE_FAILED");
        }
    } catch (error) {
        result = SystemImageViewer.errorText(error);
        SystemImageViewer.lastError = result;
        SystemImageViewer.setResult("source-media", "ERROR · " + result);
        SystemImageViewer.setStatus("ERROR · " + result);
    }
};

SystemImageViewer.restorePreviousSource = function () {
    var result;
    if (!SystemImageViewer.sourceMethods.write) {
        SystemImageViewer.setResult("source-restore", "UNSUPPORTED · METHOD_ABSENT");
        SystemImageViewer.setStatus("UNSUPPORTED · SETSOURCE_ABSENT");
        return;
    }
    if (SystemImageViewer.savedSource === null) {
        SystemImageViewer.setResult("source-restore", "ERROR · NO_SAVED_SOURCE");
        SystemImageViewer.setStatus("ERROR · NO SAVED SOURCE TO RESTORE");
        return;
    }
    try {
        result = SystemImageViewer.sourceApi.setSource(SystemImageViewer.WINDOW_ID,
            SystemImageViewer.cloneSource(SystemImageViewer.savedSource));
        if (result === true || (typeof result === "number" && result > 0)) {
            SystemImageViewer.sourceSwitchedToMedia = false;
            SystemImageViewer.exitWarningShown = false;
            SystemImageViewer.setResult("source-restore", "SUCCESS · VERIFY ON TV");
            SystemImageViewer.setStatus("SUCCESS · PREVIOUS SOURCE RESTORE REQUESTED");
        } else {
            SystemImageViewer.setResult("source-restore", "ERROR · SETSOURCE_FAILED " +
                SystemImageViewer.sourceInfoText(result));
            SystemImageViewer.setStatus("ERROR · SETSOURCE_FAILED");
        }
    } catch (error) {
        result = SystemImageViewer.errorText(error);
        SystemImageViewer.lastError = result;
        SystemImageViewer.setResult("source-restore", "ERROR · " + result);
        SystemImageViewer.setStatus("ERROR · " + result);
    }
};

SystemImageViewer.executeSourceAction = function (id) {
    if (id === "source-read") {
        SystemImageViewer.readCurrentSource();
    } else if (id === "source-save") {
        SystemImageViewer.saveCurrentSource();
    } else if (id === "source-media") {
        SystemImageViewer.switchToMedia();
    } else if (id === "source-restore") {
        SystemImageViewer.restorePreviousSource();
    }
    SystemImageViewer.render();
    SystemImageViewer.renderSourceDiagnostics();
    SystemImageViewer.showFocus();
};

SystemImageViewer.resetResults = function () {
    var i;
    var id;
    var base;

    SystemImageViewer.results = {};
    SystemImageViewer.lastError = "";
    for (i = 0; i < SystemImageViewer.ACTIONS.length; i += 1) {
        id = SystemImageViewer.ACTIONS[i].id;
        if (id.indexOf("source-") === 0) {
            if (SystemImageViewer.mockMode) {
                SystemImageViewer.results[id] = "NOT_TESTED";
            } else if (id === "source-read" && !SystemImageViewer.sourceMethods.read) {
                SystemImageViewer.results[id] = "UNSUPPORTED · METHOD_ABSENT";
            } else if (id === "source-save") {
                SystemImageViewer.results[id] = "NOT_TESTED";
            } else if ((id === "source-media" || id === "source-restore") &&
                    !SystemImageViewer.sourceMethods.write) {
                SystemImageViewer.results[id] = "UNSUPPORTED · METHOD_ABSENT";
            } else {
                SystemImageViewer.results[id] = "NOT_TESTED";
            }
        } else if (SystemImageViewer.mockMode) {
            SystemImageViewer.results[id] = "NOT_TESTED";
        } else if (id === "constructor") {
            base = SystemImageViewer.constructorAvailable ?
                "SUCCESS · PRESENT" : "UNSUPPORTED · CONSTRUCTOR_ABSENT";
            SystemImageViewer.results[id] = base;
        } else if (id === "initialize") {
            SystemImageViewer.results[id] = "NOT_TESTED";
        } else if (!SystemImageViewer.constructorAvailable) {
            SystemImageViewer.results[id] = "UNSUPPORTED · CONSTRUCTOR_ABSENT";
        } else if (!SystemImageViewer.methods[id]) {
            SystemImageViewer.results[id] = "UNSUPPORTED · METHOD_ABSENT";
        } else {
            SystemImageViewer.results[id] = "NOT_TESTED";
        }
    }
};

SystemImageViewer.select = function (direction) {
    var count = SystemImageViewer.ACTIONS.length;

    SystemImageViewer.selectedIndex += direction;
    while (SystemImageViewer.selectedIndex < 0) { SystemImageViewer.selectedIndex += count; }
    while (SystemImageViewer.selectedIndex >= count) { SystemImageViewer.selectedIndex -= count; }
    SystemImageViewer.render();
    SystemImageViewer.showFocus();
};

SystemImageViewer.activate = function () {
    var action = SystemImageViewer.ACTIONS[SystemImageViewer.selectedIndex];
    if (action) {
        SystemImageViewer.execute(action.id);
    }
};

SystemImageViewer.execute = function (id) {
    var args;
    var result;

    SystemImageViewer.lastError = "";
    if (SystemImageViewer.mockMode) {
        SystemImageViewer.setResult(id, "ERROR · MOCK_MODE");
        SystemImageViewer.setStatus("MOCK · CIMAGEVIEWER WAS NOT CALLED");
        SystemImageViewer.showFocus();
        return;
    }

    if (id.indexOf("source-") === 0) {
        SystemImageViewer.executeSourceAction(id);
        return;
    }

    if (id === "constructor") {
        SystemImageViewer.inspect();
        SystemImageViewer.resetResults();
        SystemImageViewer.setStatus(SystemImageViewer.results.constructor);
        SystemImageViewer.showFocus();
        return;
    }

    if (id === "initialize") {
        if (!SystemImageViewer.constructorAvailable) {
            SystemImageViewer.setResult(id, "UNSUPPORTED · CONSTRUCTOR_ABSENT");
            SystemImageViewer.setStatus("UNSUPPORTED · CONSTRUCTOR_ABSENT");
        } else if (SystemImageViewer.instance) {
            SystemImageViewer.setResult(id, "SUCCESS · ALREADY_INITIALIZED");
            SystemImageViewer.setStatus("SUCCESS · ALREADY_INITIALIZED");
        } else {
            try {
                SystemImageViewer.instance = new window.CImageViewer("SvyatogorTest");
                SystemImageViewer.setResult(id, "SUCCESS");
                SystemImageViewer.setStatus("SUCCESS · INSTANCE CREATED");
            } catch (error) {
                result = SystemImageViewer.errorText(error);
                SystemImageViewer.lastError = result;
                SystemImageViewer.setResult(id, "ERROR · " + result);
                SystemImageViewer.setStatus("ERROR · " + result);
            }
        }
        SystemImageViewer.render();
        SystemImageViewer.showFocus();
        return;
    }

    if (!SystemImageViewer.methods[id]) {
        SystemImageViewer.setResult(id, "UNSUPPORTED · METHOD_ABSENT");
        SystemImageViewer.setStatus("UNSUPPORTED · METHOD_ABSENT");
        SystemImageViewer.showFocus();
        return;
    }
    if (!SystemImageViewer.instance) {
        SystemImageViewer.setResult(id, "NOT_INITIALIZED");
        SystemImageViewer.setStatus("NOT_INITIALIZED · SELECT INITIALIZE FIRST");
        SystemImageViewer.showFocus();
        return;
    }

    args = {
        setFrameArea: [0, 0, 960, 540],
        play: ["$WIDGET/assets/imageviewer-test.jpg", 960, 540],
        show: [],
        stop: [],
        clearScreen: [],
        hide: [],
        destroy: []
    };

    try {
        SystemImageViewer.instance[id].apply(SystemImageViewer.instance, args[id]);
        result = (id === "play" || id === "show") ?
            "SUCCESS · VISUAL CHECK REQUIRED" : "SUCCESS";
        SystemImageViewer.setResult(id, result);

        if (id === "destroy") {
            SystemImageViewer.instance = null;
            SystemImageViewer.resetDependentResults();
        }
        SystemImageViewer.setStatus(id === "play" ?
            "PLAY REQUESTED · VISUAL CHECK REQUIRED · MEDIA SOURCE" : result);
    } catch (error) {
        result = SystemImageViewer.errorText(error);
        SystemImageViewer.lastError = result;
        SystemImageViewer.setResult(id, "ERROR · " + result);
        SystemImageViewer.setStatus("ERROR · " + result);
    }
    SystemImageViewer.render();
    SystemImageViewer.showFocus();
};

SystemImageViewer.errorText = function (error) {
    return error && error.message ? String(error.message) : String(error || "UNKNOWN");
};

SystemImageViewer.resetDependentResults = function () {
    var i;
    var id;

    for (i = 0; i < SystemImageViewer.ACTIONS.length; i += 1) {
        id = SystemImageViewer.ACTIONS[i].id;
        if (Object.prototype.hasOwnProperty.call(SystemImageViewer.methods, id) &&
                id !== "destroy") {
            SystemImageViewer.results[id] = "NOT_INITIALIZED";
        }
    }
};

SystemImageViewer.setResult = function (id, value) {
    SystemImageViewer.results[id] = value;
};

SystemImageViewer.setStatus = function (text) {
    var element = document.getElementById("status");
    if (element) { element.innerHTML = SystemImageViewer.escape(text); }
};

SystemImageViewer.showFocus = function () {
    var action = SystemImageViewer.ACTIONS[SystemImageViewer.selectedIndex];
    var title = document.getElementById("iv-focus-title");
    var detail = document.getElementById("iv-focus-detail");
    var presence = "";

    if (!action || !title || !detail) { return; }
    if (Object.prototype.hasOwnProperty.call(SystemImageViewer.methods, action.id)) {
        presence = SystemImageViewer.methods[action.id] ? " · METHOD PRESENT" :
            " · METHOD ABSENT";
    }
    title.innerHTML = SystemImageViewer.escape(action.label + " · " +
        (SystemImageViewer.results[action.id] || "NOT_TESTED"));
    detail.innerHTML = SystemImageViewer.escape(action.call + presence +
        (action.id === "play" ? " · " + SystemImageViewer.WARNING :
            (action.id === "source-media" || action.id === "source-restore" ?
                " · " + SystemImageViewer.SOURCE_WARNING :
                (SystemImageViewer.lastError ? " · " + SystemImageViewer.lastError : ""))));
    SystemImageViewer.ensureFocusVisible();
};

SystemImageViewer.ensureFocusVisible = function () {
    var row = document.getElementById("iv-actions");
    var focused;
    var bounds;
    if (!row || typeof row.getElementsByClassName !== "function") { return; }
    focused = row.getElementsByClassName("focused")[0];
    if (!focused || typeof focused.getBoundingClientRect !== "function") { return; }
    bounds = focused.getBoundingClientRect();
    if (bounds.bottom > window.innerHeight && document.body) {
        document.body.scrollTop += bounds.bottom - window.innerHeight + 8;
    } else if (bounds.top < 0 && document.body) {
        document.body.scrollTop += bounds.top - 8;
    }
};

SystemImageViewer.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

SystemImageViewer.render = function () {
    var list = document.getElementById("iv-actions");
    var html = "";
    var i;
    var action;
    var group = "";

    if (!list) { return; }
    for (i = 0; i < SystemImageViewer.ACTIONS.length; i += 1) {
        action = SystemImageViewer.ACTIONS[i];
        if (action.group && action.group !== group) {
            group = action.group;
            html += '<div class="iv-group">' + SystemImageViewer.escape(group) + '</div>';
        }
        html += '<div class="iv-row' + (i === SystemImageViewer.selectedIndex ? ' focused' : '') + '">' +
            '<div class="iv-label">' + SystemImageViewer.escape(action.label) + '</div>' +
            '<div class="iv-call">' + SystemImageViewer.escape(action.call) + '</div>' +
            '<div class="iv-status">' +
            SystemImageViewer.escape(SystemImageViewer.results[action.id] || "NOT_TESTED") +
            '</div></div>';
    }
    list.innerHTML = html;
};
