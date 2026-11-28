/*
 * Svyatogor TV OS - Application Runtime demo screen controller.
 *
 * ES5 only. This screen is a thin view over ApplicationRuntime. It never
 * starts an external widget, sends a network request or changes TV state.
 * Applications are launched only by ENTER or by LEFT/RIGHT switch actions.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var RuntimeApps = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    mockMode: false,
    selectedIndex: 0,
    lastResult: null,
    receivedEvents: [],
    previousDocumentHandler: null,
    eventNames: [
        "app:register", "app:unregister", "app:state", "app:launch",
        "app:launch-rejected", "app:activate", "app:deactivate",
        "app:close", "app:close-rejected", "app:switch",
        "app:switch-rejected", "app:error"
    ]
};

RuntimeApps.onLoad = function () {
    try {
        RuntimeApps.widgetAPI = new Common.API.Widget();
        RuntimeApps.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        RuntimeApps.widgetAPI = null;
        RuntimeApps.tvKey = null;
    }

    RuntimeApps.mockMode = RuntimeApps.detectMockMode();
    if (RuntimeApps.mockMode) {
        RuntimeApps.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        RuntimeApps.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.9.4.0-application-runtime",
            notifyWidgetReady: false,
            inputTarget: RuntimeApps.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: true
        });
        RuntimeApps.subscribeEvents();
        RuntimeApps.runtime.on("input:key", RuntimeApps.onKey);
    }

    RuntimeApps.refresh("READY");
    RuntimeApps.focusInput();

    if (RuntimeApps.mockMode) {
        RuntimeApps.installMockKeys();
        RuntimeApps.setStatus("RUNTIME MOCK · NO SAMSUNG API");
    } else {
        RuntimeApps.setStatus("RUNTIME READY · 3 INTERNAL APPS");
    }
};

RuntimeApps.detectMockMode = function () {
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

RuntimeApps.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("runtime-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · LOCAL RUNTIME"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ↑↓ · ←/→ SWITCH · ENTER · ESC · BACKSPACE";
    }
};

RuntimeApps.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

RuntimeApps.installMockKeys = function () {
    var self = this;
    var map = {
        "37": 37, "38": 38, "39": 39, "40": 40,
        "13": 13, "27": 46, "8": 8
    };

    RuntimeApps.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = RuntimeApps.previousDocumentHandler;

        if (!tvCode || !self.runtime || !self.runtime.input) {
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

RuntimeApps.subscribeEvents = function () {
    var i;
    var self = this;
    if (!this.runtime || typeof this.runtime.on !== "function") {
        return;
    }
    for (i = 0; i < this.eventNames.length; i += 1) {
        this.runtime.on(this.eventNames[i], function (data, record) {
            var name = record && record.name ? record.name : "app:event";
            self.receivedEvents.push(name);
            if (self.receivedEvents.length > 40) {
                self.receivedEvents.shift();
            }
            if (name === "app:error") {
                self.setFocus("APP ERROR", data && data.error ? String(data.error) : "");
            }
            self.refresh(null);
        });
    }
};

RuntimeApps.normalizeKeyName = function (name) {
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

RuntimeApps.onKey = function (record) {
    var key = RuntimeApps.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        RuntimeApps.select(-1);
    } else if (key === "KEY_DOWN") {
        RuntimeApps.select(1);
    } else if (key === "KEY_LEFT") {
        RuntimeApps.switchRelative(-1);
    } else if (key === "KEY_RIGHT") {
        RuntimeApps.switchRelative(1);
    } else if (key === "KEY_ENTER") {
        RuntimeApps.startSelected();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            RuntimeApps.mockMode ? "index.html?mock=1" : "index.html",
            RuntimeApps.mockMode);
    } else if (key === "KEY_EXIT") {
        RuntimeApps.requestExit();
    }
};

RuntimeApps.requestExit = function () {
    var sent = false;
    if (RuntimeApps.widgetAPI && typeof RuntimeApps.widgetAPI.sendExitEvent === "function") {
        try {
            RuntimeApps.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    RuntimeApps.setStatus(sent ? "EXIT REQUESTED" :
        (RuntimeApps.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

RuntimeApps.getApps = function () {
    return RuntimeApps.runtime && RuntimeApps.runtime.application ?
        RuntimeApps.runtime.application.getSnapshot().apps : [];
};

RuntimeApps.select = function (direction) {
    var apps = RuntimeApps.getApps();
    var count = apps.length;
    if (!count) { return; }
    RuntimeApps.selectedIndex += direction;
    while (RuntimeApps.selectedIndex < 0) { RuntimeApps.selectedIndex += count; }
    while (RuntimeApps.selectedIndex >= count) { RuntimeApps.selectedIndex -= count; }
    RuntimeApps.refresh(null);
    RuntimeApps.setFocus(apps[RuntimeApps.selectedIndex].name,
        apps[RuntimeApps.selectedIndex].description);
};

RuntimeApps.startSelected = function () {
    var apps = RuntimeApps.getApps();
    var app = apps[RuntimeApps.selectedIndex];
    var state;
    var result;

    if (!app || !RuntimeApps.runtime || !RuntimeApps.runtime.application) {
        RuntimeApps.setFocus("APP ERROR", "Application Runtime unavailable");
        return;
    }
    state = RuntimeApps.runtime.application.getState(app.id);
    result = state === "RUNNING" || state === "STARTING" ?
        RuntimeApps.runtime.application.switchTo(app.id, {source: "runtime-screen"}) :
        RuntimeApps.runtime.application.launch(app.id, {source: "runtime-screen"});
    RuntimeApps.lastResult = result;
    RuntimeApps.setFocus(app.name + " · " + result.status,
        result.error || ("state=" + result.state + " · entry=" + app.entry));
    RuntimeApps.setStatus("APP ACTION · " + result.status);
    RuntimeApps.refresh(null);
};

RuntimeApps.switchRelative = function (direction) {
    var apps = RuntimeApps.getApps();
    var count = apps.length;
    var index;
    var result;

    if (!count || !RuntimeApps.runtime || !RuntimeApps.runtime.application) {
        return;
    }
    index = RuntimeApps.selectedIndex + direction;
    while (index < 0) { index += count; }
    while (index >= count) { index -= count; }
    RuntimeApps.selectedIndex = index;
    result = RuntimeApps.runtime.application.switchTo(apps[index].id,
        {source: "runtime-screen-switch"});
    RuntimeApps.lastResult = result;
    RuntimeApps.setFocus(apps[index].name + " · " + result.status,
        result.error || "Switch requested through Runtime API");
    RuntimeApps.setStatus("APP SWITCH · " + result.status);
    RuntimeApps.refresh(null);
};

RuntimeApps.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

RuntimeApps.refresh = function (lastAction) {
    var snapshot = RuntimeApps.runtime && RuntimeApps.runtime.application ?
        RuntimeApps.runtime.application.getSnapshot() :
        {apps: [], states: {}, activeId: null, active: null, events: []};
    var list = document.getElementById("runtime-apps-list");
    var log = document.getElementById("runtime-events");
    var html = "";
    var eventHtml = "";
    var i;
    var app;
    var state;

    if (list) {
        for (i = 0; i < snapshot.apps.length; i += 1) {
            app = snapshot.apps[i];
            state = snapshot.states[app.id] || "REGISTERED";
            html += '<div class="runtime-app-row' +
                (i === RuntimeApps.selectedIndex ? ' focused' : '') + '">' +
                '<div class="runtime-cell runtime-name">' + RuntimeApps.escape(app.name) +
                '</div>' +
                '<div class="runtime-cell runtime-id">' + RuntimeApps.escape(app.id) +
                ' · v' + RuntimeApps.escape(app.version) + '</div>' +
                '<div class="runtime-cell runtime-state ' + RuntimeApps.escape(state) +
                '">' + RuntimeApps.escape(state) + '</div>' +
                '<div class="runtime-cell runtime-marker">' +
                (snapshot.activeId === app.id ? 'ACTIVE' : 'REGISTERED') + '</div>' +
                '</div>';
        }
        list.innerHTML = html;
    }

    if (log) {
        for (i = 0; i < snapshot.events.length; i += 1) {
            eventHtml += '<div class="runtime-event' +
                (snapshot.events[i].name === "app:error" ? ' error' : '') + '">' +
                RuntimeApps.escape(snapshot.events[i].name) + ' · ' +
                RuntimeApps.escape(JSON.stringify(snapshot.events[i].data)) + '</div>';
        }
        log.innerHTML = eventHtml;
    }

    RuntimeApps.setElement("runtime-active-id", snapshot.activeId || "—");
    RuntimeApps.setElement("runtime-active-state", snapshot.active ?
        snapshot.active.state : "—");
    RuntimeApps.setElement("runtime-active-entry", snapshot.active ?
        snapshot.active.entry : "—");
    RuntimeApps.setElement("runtime-last-action", lastAction ||
        (RuntimeApps.lastResult ? RuntimeApps.lastResult.status : "READY"));
};

RuntimeApps.setElement = function (id, text) {
    var element = document.getElementById(id);
    if (element) { element.innerHTML = RuntimeApps.escape(text); }
};

RuntimeApps.setStatus = function (text) {
    RuntimeApps.setElement("status", text);
};

RuntimeApps.setFocus = function (title, detail) {
    RuntimeApps.setElement("runtime-focus-detail", title + " · " + detail);
};
