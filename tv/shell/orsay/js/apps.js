/*
 * Svyatogor TV OS - Apps screen controller.
 *
 * ES5 only. The catalog is read-only. AppsManager.launch() is called only by
 * ENTER on the explicit launch row and currently returns UNSUPPORTED. Mock
 * Mode never performs an application operation.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var Apps = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    mockMode: false,
    catalog: null,
    rows: [],
    selectedIndex: 0,
    launchCalls: 0,
    previousDocumentHandler: null
};

Apps.onLoad = function () {
    try {
        Apps.widgetAPI = new Common.API.Widget();
        Apps.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        Apps.widgetAPI = null;
        Apps.tvKey = null;
    }

    Apps.mockMode = Apps.detectMockMode();
    if (Apps.mockMode) {
        Apps.enableMockChrome();
    }

    if (Apps.widgetAPI && typeof Apps.widgetAPI.sendReadyEvent === "function") {
        try {
            Apps.widgetAPI.sendReadyEvent();
        } catch (error) {
            /* Local QA has no Application Manager. */
        }
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        Apps.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.9.4.0-application-runtime",
            notifyWidgetReady: false,
            inputTarget: Apps.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: Apps.mockMode
        });
        Apps.runtime.on("input:key", Apps.onKey);
    }

    Apps.readCatalog();
    Apps.buildRows();
    Apps.renderRows();
    Apps.focusInput();

    if (Apps.mockMode) {
        Apps.installMockKeys();
        Apps.setStatus("APPS MOCK · NO APP OPERATIONS");
        Apps.setFocus("MOCK MODE", "Запуск приложений не выполняется; данные каталога не моделируются.");
    } else {
        Apps.setStatus("APPS · CATALOG UNSUPPORTED");
        Apps.setFocus("NO NATIVE INVENTORY", "Orsay 2012 не предоставляет документированный read-only список виджетов.");
    }
};

Apps.readCatalog = function () {
    try {
        Apps.catalog = Apps.runtime && Apps.runtime.apps &&
            typeof Apps.runtime.apps.getCatalog === "function" ?
            Apps.runtime.apps.getCatalog() :
            {status: "ERROR", apps: [], error: "AppsManager unavailable",
             metadata: {}, launch: {status: "UNSUPPORTED"}};
    } catch (error) {
        Apps.catalog = {status: "ERROR", apps: [], error: String(error),
            metadata: {}, launch: {status: "UNSUPPORTED"}};
    }
};

Apps.detectMockMode = function () {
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

Apps.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("apps-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · NO APP OPERATIONS"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ENTER · NO LAUNCH &nbsp; ESC · BACK &nbsp; BACKSPACE · EXIT";
    }
};

Apps.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

Apps.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "13": 13, "27": 46, "8": 8
    };

    Apps.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = Apps.previousDocumentHandler;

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

Apps.normalizeKeyName = function (name) {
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

Apps.onKey = function (record) {
    var key = Apps.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        Apps.select(-1);
    } else if (key === "KEY_DOWN") {
        Apps.select(1);
    } else if (key === "KEY_ENTER") {
        Apps.activate();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            Apps.mockMode ? "index.html?mock=1" : "index.html", Apps.mockMode);
    } else if (key === "KEY_EXIT") {
        Apps.requestExit();
    }
};

Apps.requestExit = function () {
    var sent = false;
    if (Apps.widgetAPI && typeof Apps.widgetAPI.sendExitEvent === "function") {
        try {
            Apps.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    Apps.setStatus(sent ? "EXIT REQUESTED" :
        (Apps.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

Apps.select = function (direction) {
    var count = Apps.rows.length;
    if (!count) { return; }
    Apps.selectedIndex += direction;
    while (Apps.selectedIndex < 0) { Apps.selectedIndex += count; }
    while (Apps.selectedIndex >= count) { Apps.selectedIndex -= count; }
    Apps.renderRows();
    Apps.setFocus(Apps.rows[Apps.selectedIndex].name,
        Apps.rows[Apps.selectedIndex].detail || Apps.rows[Apps.selectedIndex].source);
};

Apps.activate = function () {
    var row = Apps.rows[Apps.selectedIndex];
    var launchResult;

    if (!row) { return; }
    if (row.action === "launch") {
        Apps.launchCalls += 1;
        if (Apps.runtime && Apps.runtime.apps &&
                typeof Apps.runtime.apps.launch === "function") {
            launchResult = Apps.runtime.apps.launch(row.appId || "");
            Apps.setFocus("LAUNCH · " + launchResult.status,
                launchResult.reason + " · состояние телевизора не изменено.");
            Apps.setStatus("LAUNCH BLOCKED · " + launchResult.status);
            return;
        }
        Apps.setFocus("LAUNCH · ERROR", "AppsManager.launch unavailable.");
        return;
    }
    Apps.setFocus(row.name + " · " + row.status, row.detail || row.source);
};

Apps.buildRows = function () {
    var catalog = Apps.catalog || {};
    var candidates = catalog.candidates || [];
    var metadata = catalog.metadata || {};
    var metadataText = [];
    var i;

    if (catalog.error) {
        Apps.rows.push({name: "Catalog Error", value: catalog.error,
            status: "ERROR", source: "AppsManager", detail: catalog.error});
    }

    Apps.rows.push({
        name: "Catalog Status",
        value: catalog.status || "ERROR",
        status: catalog.status || "ERROR",
        source: "AppsManager.getCatalog()",
        detail: catalog.reason || "No inventory reason provided"
    });
    Apps.rows.push({
        name: "Installed Apps",
        value: "0 · пустой каталог",
        status: "EMPTY",
        source: "No read-only inventory API",
        detail: "Список установленных виджетов штатным API не предоставляется; демо-записи не добавляются."
    });
    Apps.rows.push({
        name: "Launch API",
        value: catalog.launch && catalog.launch.status ?
            catalog.launch.status : "UNSUPPORTED",
        status: catalog.launch && catalog.launch.status || "UNSUPPORTED",
        source: "ENTER-only launch probe",
        detail: catalog.launch && catalog.launch.reason ?
            catalog.launch.reason : "No launch API",
        action: "launch",
        appId: ""
    });
    metadataText.push("name=" + (metadata.name ? "YES" : "НЕДОСТУПНО"));
    metadataText.push("description=" + (metadata.description ? "YES" : "НЕДОСТУПНО"));
    metadataText.push("icon=" + (metadata.icon ? "YES" : "НЕДОСТУПНО"));
    metadataText.push("widgetId=" + (metadata.widgetId ? "YES" : "НЕДОСТУПНО"));
    Apps.rows.push({
        name: "Metadata",
        value: "НЕДОСТУПНО",
        status: "UNSUPPORTED",
        source: "No inventory metadata",
        detail: metadataText.join(" · ")
    });

    for (i = 0; i < candidates.length; i += 1) {
        Apps.rows.push({
            name: candidates[i].api,
            value: candidates[i].methods.length ?
                candidates[i].methods.join(", ") : "—",
            status: candidates[i].deviceStatus,
            source: candidates[i].launch ? "LAUNCH AVAILABLE" : "NO LAUNCH",
            detail: candidates[i].note + " · inventory=" +
                (candidates[i].inventory ? "yes" : "no") + " · stateChanging=" +
                (candidates[i].stateChanging ? "yes" : "no")
        });
    }
};

Apps.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

Apps.renderRows = function () {
    var list = document.getElementById("apps-list");
    var html = "";
    var i;
    var row;

    if (!list) { return; }
    for (i = 0; i < Apps.rows.length; i += 1) {
        row = Apps.rows[i];
        html += '<div class="apps-row' + (i === Apps.selectedIndex ?
            ' focused' : '') + '">' +
            '<div class="apps-cell apps-name">' + Apps.escape(row.name) + '</div>' +
            '<div class="apps-cell apps-value">' + Apps.escape(row.value) + '</div>' +
            '<div class="apps-cell apps-status ' + Apps.escape(row.status) + '">' +
            Apps.escape(row.status) + '</div>' +
            '<div class="apps-cell apps-source">' + Apps.escape(row.source) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

Apps.setElement = function (id, text) {
    var element = document.getElementById(id);
    if (element) { element.innerHTML = Apps.escape(text); }
};

Apps.setStatus = function (text) {
    Apps.setElement("status", text);
};

Apps.setFocus = function (title, detail) {
    Apps.setElement("apps-focus-title", title);
    Apps.setElement("apps-focus-detail", detail);
};
