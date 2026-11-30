/*
 * Svyatogor TV OS - External Apps research screen controller.
 *
 * ES5 only. All detection on this page is read-only. runSearchWidget() is
 * prepared first and then executed only after a second deliberate ENTER on the
 * Execute row. Mock Mode uses the same Runtime input pipeline and never touches
 * Samsung APIs. Existing docstrings and comments in shared modules are kept.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var ExternalApps = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    provider: null,
    mockMode: false,
    rows: [],
    selectedIndex: 0,
    prepared: null,
    confirmingLaunch: false,
    previousDocumentHandler: null
};

ExternalApps.onLoad = function () {
    try {
        ExternalApps.widgetAPI = new Common.API.Widget();
        ExternalApps.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        ExternalApps.widgetAPI = null;
        ExternalApps.tvKey = null;
    }

    ExternalApps.mockMode = ExternalApps.detectMockMode();
    if (ExternalApps.mockMode) {
        ExternalApps.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        ExternalApps.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.10.4-media-source",
            notifyWidgetReady: false,
            inputTarget: ExternalApps.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: true
        });
        ExternalApps.runtime.on("input:key", ExternalApps.onKey);
    }

    ExternalApps.provider = Svyatogor.Runtime.ExternalAppsProvider;
    ExternalApps.inspect();
    ExternalApps.buildRows();
    ExternalApps.render();
    ExternalApps.focusInput();

    if (ExternalApps.mockMode) {
        ExternalApps.installMockKeys();
        ExternalApps.setStatus("MOCK · NO SAMSUNG API CALLS");
    } else {
        ExternalApps.setStatus("READ-ONLY INSPECTION · NO LAUNCH");
    }
};

ExternalApps.inspect = function () {
    if (!ExternalApps.provider || typeof ExternalApps.provider.inspect !== "function") {
        ExternalApps.provider = {inspect: function () {
            return {mockMode: ExternalApps.mockMode, methods: {}, paths: {},
                scenarios: [], evidence: [], widgetObjectAvailable: false,
                note: "ExternalAppsProvider unavailable"};
        }};
    }
    ExternalApps.inspection = ExternalApps.provider.inspect(ExternalApps.mockMode);
};

ExternalApps.detectMockMode = function () {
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

ExternalApps.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("external-apps-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · NO LAUNCH"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ↑↓ · ENTER ПРЕПАРИТЬ · ESC НАЗАД · BACKSPACE EXIT";
    }
};

ExternalApps.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

ExternalApps.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "13": 13, "27": 46, "8": 8
    };

    ExternalApps.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = ExternalApps.previousDocumentHandler;

        if (!tvCode || !ExternalApps.runtime || !ExternalApps.runtime.input) {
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

ExternalApps.normalizeKeyName = function (name) {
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

ExternalApps.onKey = function (record) {
    var key = ExternalApps.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        ExternalApps.select(-1);
    } else if (key === "KEY_DOWN") {
        ExternalApps.select(1);
    } else if (key === "KEY_ENTER") {
        ExternalApps.activate();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            ExternalApps.mockMode ? "index.html?mock=1" : "index.html",
            ExternalApps.mockMode);
    } else if (key === "KEY_EXIT") {
        ExternalApps.requestExit();
    }
};

ExternalApps.requestExit = function () {
    var sent = false;
    if (ExternalApps.widgetAPI && typeof ExternalApps.widgetAPI.sendExitEvent === "function") {
        try {
            ExternalApps.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    ExternalApps.setStatus(sent ? "EXIT REQUESTED" :
        (ExternalApps.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

ExternalApps.select = function (direction) {
    var count = ExternalApps.rows.length;
    if (!count) { return; }
    ExternalApps.selectedIndex += direction;
    while (ExternalApps.selectedIndex < 0) { ExternalApps.selectedIndex += count; }
    while (ExternalApps.selectedIndex >= count) { ExternalApps.selectedIndex -= count; }
    ExternalApps.confirmingLaunch = false;
    ExternalApps.render();
};

ExternalApps.activate = function () {
    var row = ExternalApps.rows[ExternalApps.selectedIndex];

    if (!row) { return; }
    if (row.action === "prepare") {
        ExternalApps.prepare();
        return;
    }
    if (row.action === "launch") {
        if (!ExternalApps.confirmingLaunch) {
            if (!ExternalApps.prepared) {
                ExternalApps.prepare();
            }
            ExternalApps.confirmingLaunch = true;
            ExternalApps.setStatus("CONFIRM REQUIRED · PRESS ENTER AGAIN");
            ExternalApps.setFocus("Подтвердите ручной запуск",
                (ExternalApps.prepared ? ExternalApps.prepared.call : "NO SCENARIO") +
                " · повторный ENTER выполнит вызов только на реальном устройстве");
            return;
        }
        ExternalApps.confirmingLaunch = false;
        ExternalApps.launch();
        return;
    }
    ExternalApps.setFocus(row.label, row.note || row.value || row.status);
};

ExternalApps.prepare = function () {
    var first = ExternalApps.inspection && ExternalApps.inspection.scenarios &&
        ExternalApps.inspection.scenarios.length ?
        ExternalApps.inspection.scenarios[0] : null;

    if (!first || !ExternalApps.provider || typeof ExternalApps.provider.prepareLaunch !== "function") {
        ExternalApps.setStatus("ERROR · НЕТ ПОДТВЕРЖДЁННОГО СЦЕНАРИЯ");
        return;
    }

    ExternalApps.prepared = ExternalApps.provider.prepareLaunch(first.id);
    ExternalApps.setStatus("PREPARED · " + ExternalApps.prepared.status);
    ExternalApps.setFocus("Подготовленный вызов", ExternalApps.prepared.call +
        " · " + ExternalApps.prepared.scenario.confidence +
        " · приложение НЕ запущено");
    ExternalApps.confirmingLaunch = false;
};

ExternalApps.launch = function () {
    var result;

    if (!ExternalApps.prepared || !ExternalApps.provider ||
            typeof ExternalApps.provider.launch !== "function") {
        ExternalApps.setStatus("ERROR · LAUNCH PROVIDER UNAVAILABLE");
        return;
    }
    result = ExternalApps.provider.launch(ExternalApps.prepared.scenario.id, {
        confirmed: true,
        mockMode: ExternalApps.mockMode
    });
    ExternalApps.lastLaunchResult = result;
    ExternalApps.setStatus(result.status + " · " + result.reason);
    ExternalApps.setFocus("Результат запуска", result.note +
        (result.called ? " · вызов выполнен" : " · вызов не выполнялся"));
};

ExternalApps.buildRows = function () {
    var inspection = ExternalApps.inspection || {};
    var methods = inspection.methods || {};
    var paths = inspection.paths || {};
    var runMethod = methods.runSearchWidget || {status: "UNSUPPORTED", note: ""};
    var channelMethod = methods.getChannelWidgetListPath || {status: "UNSUPPORTED", note: ""};
    var searchMethod = methods.getSearchWidgetListPath || {status: "UNSUPPORTED", note: ""};
    var channelPath = paths.getChannelWidgetListPath || {status: "UNSUPPORTED", value: ""};
    var searchPath = paths.getSearchWidgetListPath || {status: "UNSUPPORTED", value: ""};

    ExternalApps.rows = [
        {
            label: "Common.API.Widget",
            value: inspection.widgetObjectAvailable ? "OBJECT AVAILABLE" : "OBJECT UNAVAILABLE",
            status: inspection.widgetObjectAvailable ? "SUCCESS" : "UNSUPPORTED",
            note: inspection.note || "Read-only constructor check"
        },
        {
            label: "runSearchWidget(appID, extraInfo)",
            value: runMethod.status,
            status: runMethod.status,
            note: runMethod.note || "State-changing method; never called automatically"
        },
        {
            label: "getChannelWidgetListPath()",
            value: channelPath.value || channelMethod.status,
            status: channelMethod.status + " / " + channelPath.status,
            note: channelPath.note || "Category list path only; file content not fetched"
        },
        {
            label: "getSearchWidgetListPath()",
            value: searchPath.value || searchMethod.status,
            status: searchMethod.status + " / " + searchPath.status,
            note: searchPath.note || "Category list path only; file content not fetched"
        },
        {
            label: "Installed app metadata",
            value: "NO CONFIRMED INVENTORY",
            status: "UNSUPPORTED",
            note: "widgetlist.xml is a deployment manifest, not an installed-app catalog"
        },
        {
            label: "Prepare manual launch",
            value: "СФОРМУЛИРОВАТЬ ВЫЗОВ",
            status: "READ-ONLY",
            action: "prepare",
            note: "ENTER shows the exact candidate call; no application is launched"
        },
        {
            label: "Execute launch",
            value: "2x ENTER · ТОЛЬКО ВРУЧНУЮ",
            status: "BLOCKED",
            action: "launch",
            note: "First ENTER shows the exact call; second ENTER executes it only after manual approval"
        }
    ];
};

ExternalApps.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

ExternalApps.render = function () {
    var list = document.getElementById("external-apps-list");
    var html = "";
    var i;
    var row;

    if (!list) { return; }
    for (i = 0; i < ExternalApps.rows.length; i += 1) {
        row = ExternalApps.rows[i];
        html += '<div class="external-row' +
            (i === ExternalApps.selectedIndex ? ' focused' : '') + '\">' +
            '<div class="external-label">' + ExternalApps.escape(row.label) + '</div>' +
            '<div class="external-value">' + ExternalApps.escape(row.value) + '</div>' +
            '<div class="external-status">' + ExternalApps.escape(row.status) + '</div>' +
            '</div>';
    }
    if (ExternalApps.runtime && typeof ExternalApps.runtime.putHTML === "function") {
        ExternalApps.runtime.putHTML(list, html);
    } else {
        list.innerHTML = html;
    }
    if (ExternalApps.rows[ExternalApps.selectedIndex]) {
        ExternalApps.setFocus(ExternalApps.rows[ExternalApps.selectedIndex].label,
            ExternalApps.rows[ExternalApps.selectedIndex].note);
    }
};

ExternalApps.setElement = function (id, text) {
    var element = document.getElementById(id);
    if (element) { element.innerHTML = ExternalApps.escape(text); }
};

ExternalApps.setStatus = function (text) {
    ExternalApps.setElement("status", text);
};

ExternalApps.setFocus = function (title, detail) {
    ExternalApps.setElement("external-focus-title", title);
    ExternalApps.setElement("external-focus-detail", detail);
};
