/*
 * Svyatogor TV OS - Sources screen controller.
 *
 * ES5 only. This page moves the read-only source list out of Home into its own
 * screen. It reuses DeviceData and never switches input or changes TV state.
 * Mock Mode and this screen always keep controlMock true.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var Sources = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    deviceData: null,
    mockMode: false,
    selectedIndex: 0,
    previousDocumentHandler: null
};

Sources.onLoad = function () {
    try {
        Sources.widgetAPI = new Common.API.Widget();
        Sources.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        Sources.widgetAPI = null;
        Sources.tvKey = null;
    }

    Sources.mockMode = Sources.detectMockMode();
    if (Sources.mockMode) {
        Sources.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        Sources.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.10.4-media-source",
            notifyWidgetReady: false,
            inputTarget: Sources.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: true
        });
        Sources.runtime.on("input:key", Sources.onKey);
    }

    Sources.collect();
    Sources.render();
    Sources.focusInput();

    if (Sources.mockMode) {
        Sources.installMockKeys();
        Sources.setStatus("SOURCES MOCK · NO API CALLS");
    } else {
        Sources.setStatus("SOURCES · READ-ONLY");
    }
};

Sources.collect = function () {
    if (Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.DeviceData &&
            typeof Svyatogor.Runtime.DeviceData.collect === "function") {
        Sources.deviceData = Svyatogor.Runtime.DeviceData.collect(
            Sources.runtime, Sources.mockMode);
        return;
    }
    Sources.deviceData = null;
};

Sources.detectMockMode = function () {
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

Sources.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("sources-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · NO API CALLS"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ENTER · NO SOURCE CHANGE &nbsp; ESC · BACK &nbsp; BACKSPACE · EXIT";
    }
};

Sources.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

Sources.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "13": 13, "27": 46, "8": 8
    };

    Sources.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = Sources.previousDocumentHandler;

        if (!tvCode || !Sources.runtime || !Sources.runtime.input) {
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

Sources.normalizeKeyName = function (name) {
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

Sources.onKey = function (record) {
    var key = Sources.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        Sources.select(-1);
    } else if (key === "KEY_DOWN") {
        Sources.select(1);
    } else if (key === "KEY_ENTER") {
        Sources.showDetail();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            Sources.mockMode ? "index.html?mock=1" : "index.html",
            Sources.mockMode);
    } else if (key === "KEY_EXIT") {
        Sources.requestExit();
    }
};

Sources.requestExit = function () {
    var sent = false;
    if (Sources.widgetAPI && typeof Sources.widgetAPI.sendExitEvent === "function") {
        try {
            Sources.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    Sources.setStatus(sent ? "EXIT REQUESTED" :
        (Sources.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

Sources.getRows = function () {
    if (!Sources.deviceData || !Sources.deviceData.sources ||
            !Sources.deviceData.sources.value) {
        return [];
    }
    return Sources.deviceData.sources.value;
};

Sources.select = function (direction) {
    var count = Sources.getRows().length;
    if (!count) { return; }
    Sources.selectedIndex += direction;
    while (Sources.selectedIndex < 0) { Sources.selectedIndex += count; }
    while (Sources.selectedIndex >= count) { Sources.selectedIndex -= count; }
    Sources.render();
};

Sources.showDetail = function () {
    var rows = Sources.getRows();
    var row = rows[Sources.selectedIndex];
    if (!row) { return; }
    Sources.setFocus(row.label, "ID " + row.id + " · " + row.sourceType +
        " · " + (row.connected ? "CONNECTED" : "NOT CONNECTED") +
        " · ПЕРЕКЛЮЧЕНИЕ НЕ ВЫПОЛНЕНО");
};

Sources.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

Sources.render = function () {
    var list = document.getElementById("sources-list");
    var rows = Sources.getRows();
    var html = "";
    var current = Sources.deviceData && Sources.deviceData.currentSource ?
        Sources.deviceData.currentSource.value : null;
    var i;
    var row;
    var isCurrent;

    if (!list) { return; }
    for (i = 0; i < rows.length; i += 1) {
        row = rows[i];
        isCurrent = !!current && (current.type === row.sourceType ||
            current.label === row.label);
        html += '<div class="source-row' +
            (i === Sources.selectedIndex ? ' focused' : '') +
            (isCurrent ? ' current' : '') + '">' +
            '<div class="source-name">' + Sources.escape(row.label) + '</div>' +
            '<div class="source-id">ID ' + Sources.escape(row.id) + ' · ' +
            Sources.escape(row.sourceType) + '</div>' +
            '<div class="source-status">' +
            (isCurrent ? "CURRENT" : (row.connected ? "CONNECTED" : "—")) +
            '</div></div>';
    }
    list.innerHTML = html;
};

Sources.setElement = function (id, text) {
    var element = document.getElementById(id);
    if (element) { element.innerHTML = Sources.escape(text); }
};

Sources.setStatus = function (text) {
    Sources.setElement("status", text);
};

Sources.setFocus = function (title, detail) {
    Sources.setElement("sources-focus-title", title);
    Sources.setElement("sources-focus-detail", detail);
};
