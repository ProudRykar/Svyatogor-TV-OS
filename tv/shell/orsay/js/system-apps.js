/*
 * Svyatogor TV OS - System Apps & Native Media discovery controller.
 *
 * ES5 only. This diagnostic page shows only appIDs with a real published source
 * and only native API presence checks. The single device-confirmed browser is
 * launched through the existing ExternalAppsProvider after a two-step manual
 * confirmation. Mock Mode uses the existing Runtime input pipeline and never
 * touches Samsung APIs. No application is launched automatically.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var SystemApps = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    provider: null,
    externalProvider: null,
    mockMode: false,
    rows: [],
    selectedIndex: 0,
    inspection: null,
    nativeInspection: null,
    prepared: null,
    confirmingLaunch: false,
    previousDocumentHandler: null
};

SystemApps.onLoad = function () {
    try {
        SystemApps.widgetAPI = new Common.API.Widget();
        SystemApps.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        SystemApps.widgetAPI = null;
        SystemApps.tvKey = null;
    }

    SystemApps.mockMode = SystemApps.detectMockMode();
    if (SystemApps.mockMode) {
        SystemApps.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        SystemApps.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.10.4-media-source",
            notifyWidgetReady: false,
            inputTarget: SystemApps.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: true
        });
        SystemApps.runtime.on("input:key", SystemApps.onKey);
    }

    SystemApps.provider = Svyatogor.Runtime ? Svyatogor.Runtime.SystemAppsProvider : null;
    SystemApps.externalProvider = Svyatogor.Runtime ? Svyatogor.Runtime.ExternalAppsProvider : null;
    SystemApps.inspection = SystemApps.externalProvider && SystemApps.externalProvider.inspect ?
        SystemApps.externalProvider.inspect(SystemApps.mockMode) :
        {methods: {}, paths: {}, note: "ExternalAppsProvider unavailable"};
    SystemApps.nativeInspection = SystemApps.provider && SystemApps.provider.inspect ?
        SystemApps.provider.inspect(SystemApps.mockMode) :
        {features: [], note: "SystemAppsProvider unavailable"};

    SystemApps.buildRows();
    SystemApps.render();
    SystemApps.focusInput();
    SystemApps.readWidgetLists();

    if (SystemApps.mockMode) {
        SystemApps.installMockKeys();
        SystemApps.setStatus("MOCK · NO SAMSUNG API CALLS");
    } else {
        SystemApps.setStatus("READ-ONLY DISCOVERY · TWO-STEP MANUAL LAUNCH");
    }
};

SystemApps.detectMockMode = function () {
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

SystemApps.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("sys-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · NO LAUNCH"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ↑↓ · ENTER ДЕТАЛИ · ESC НАЗАД · BACKSPACE EXIT";
    }
};

SystemApps.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

SystemApps.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "13": 13, "27": 46, "8": 8
    };

    SystemApps.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = SystemApps.previousDocumentHandler;

        if (!tvCode || !SystemApps.runtime || !SystemApps.runtime.input) {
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

SystemApps.normalizeKeyName = function (name) {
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

SystemApps.onKey = function (record) {
    var key = SystemApps.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        SystemApps.select(-1);
    } else if (key === "KEY_DOWN") {
        SystemApps.select(1);
    } else if (key === "KEY_ENTER") {
        SystemApps.activate();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            SystemApps.mockMode ? "index.html?mock=1" : "index.html",
            SystemApps.mockMode);
    } else if (key === "KEY_EXIT") {
        SystemApps.requestExit();
    }
};

SystemApps.requestExit = function () {
    var sent = false;
    if (SystemApps.widgetAPI && typeof SystemApps.widgetAPI.sendExitEvent === "function") {
        try {
            SystemApps.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    SystemApps.setStatus(sent ? "EXIT REQUESTED" :
        (SystemApps.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

SystemApps.select = function (direction) {
    var count = SystemApps.rows.length;
    if (!count) { return; }
    SystemApps.selectedIndex += direction;
    while (SystemApps.selectedIndex < 0) { SystemApps.selectedIndex += count; }
    while (SystemApps.selectedIndex >= count) { SystemApps.selectedIndex -= count; }
    SystemApps.confirmingLaunch = false;
    SystemApps.render();
};

SystemApps.buildRows = function () {
    var rows = [];
    var candidates = SystemApps.provider && SystemApps.provider.getCandidates ?
        SystemApps.provider.getCandidates() : [];
    var features = SystemApps.nativeInspection && SystemApps.nativeInspection.features ?
        SystemApps.nativeInspection.features : [];
    var methods = SystemApps.inspection && SystemApps.inspection.methods ?
        SystemApps.inspection.methods : {};
    var paths = SystemApps.inspection && SystemApps.inspection.paths ?
        SystemApps.inspection.paths : {};
    var scene = SystemApps.provider && SystemApps.provider.getManualScenario ?
        SystemApps.provider.getManualScenario() : null;
    var i;
    var item;
    var name;

    for (i = 0; i < candidates.length; i += 1) {
        item = candidates[i];
        rows.push({
            id: "candidate-" + item.id,
            label: item.name,
            value: item.appId,
            status: item.category + (item.launchable ? " · LAUNCHABLE" : " · NO LAUNCH"),
            source: item.source,
            detail: item.purpose + " · " + item.compatibility + " · " + item.likelihood +
                " · " + item.constraints
        });
    }

    name = "runSearchWidget";
    rows.push({
        id: "method-run",
        label: "Widget.runSearchWidget()",
        value: "appID, extraInfo",
        status: methods[name] ? methods[name].status : "UNKNOWN",
        source: "Community example; физически подтверждено на UE32ES6307",
        detail: "Единственный подтверждённый способ запуска. Проверка наличия метода " +
            "не означает, что произвольный appID существует на этом ТВ."
    });

    name = "getSearchWidgetListPath";
    rows.push({
        id: "path-search",
        label: "getSearchWidgetListPath()",
        value: paths[name] && paths[name].value ? paths[name].value : "",
        status: paths[name] ? paths[name].status : "UNKNOWN",
        source: "Community report; read-only return value",
        detail: "Путь к searchWidgetList.xml. Не является каталогом всех установленных приложений."
    });

    name = "getChannelWidgetListPath";
    rows.push({
        id: "path-channel",
        label: "getChannelWidgetListPath()",
        value: paths[name] && paths[name].value ? paths[name].value : "",
        status: paths[name] ? paths[name].status : "UNKNOWN",
        source: "Community report; read-only return value",
        detail: "Путь к channelWidgetList.xml. Присутствие метода на этой прошивке не подтверждено."
    });

    rows.push({
        id: "xml-search",
        label: "searchWidgetList.xml",
        value: "",
        status: SystemApps.mockMode ? "NOT_PROBED" : "WAITING",
        source: "Read-only GET по пути, возвращённому Widget API",
        detail: "Содержимое файла читается только если API вернул непустой путь."
    });

    rows.push({
        id: "xml-channel",
        label: "channelWidgetList.xml",
        value: "",
        status: SystemApps.mockMode ? "NOT_PROBED" : "WAITING",
        source: "Read-only GET по пути, возвращённому Widget API",
        detail: "Содержимое файла читается только если API вернул непустой путь."
    });

    for (i = 0; i < features.length; i += 1) {
        item = features[i];
        rows.push({
            id: "native-" + item.id,
            label: item.label,
            value: item.value,
            status: item.status + (item.count ? " · " + item.count : ""),
            source: item.source,
            detail: item.note
        });
    }

    if (scene) {
        rows.push({
            id: "native-scenario",
            label: "ImageViewer manual scenario",
            value: scene.call,
            status: "DOCUMENTED · MANUAL ONLY",
            source: scene.source,
            detail: scene.api + " · " + scene.setup + " · " + scene.cleanup + " · " +
                scene.constraint
        });
    }

    rows.push({
        id: "prepare",
        action: "prepare",
        label: "Prepare manual launch",
        value: "Samsung Full Browser · 29_fullbrowser",
        status: "ACTION",
        source: "Existing ExternalAppsProvider.prepareLaunch()",
        detail: "Показывает точный вызов. Приложение не запускается."
    });

    rows.push({
        id: "launch",
        action: "launch",
        label: "Execute launch",
        value: "Только после подготовленного вызова",
        status: "ACTION",
        source: "Existing ExternalAppsProvider.launch()",
        detail: "Первый ENTER запрашивает подтверждение, второй выполняет вызов."
    });

    SystemApps.rows = rows;
};

SystemApps.readWidgetLists = function () {
    var paths = SystemApps.inspection && SystemApps.inspection.paths ?
        SystemApps.inspection.paths : {};
    var provider = SystemApps.externalProvider;

    if (!provider || typeof provider.readWidgetList !== "function") {
        SystemApps.updateRow("xml-search", "ERROR", "READER UNAVAILABLE",
            "ExternalAppsProvider.readWidgetList() недоступен.");
        SystemApps.updateRow("xml-channel", "ERROR", "READER UNAVAILABLE",
            "ExternalAppsProvider.readWidgetList() недоступен.");
        return;
    }

    provider.readWidgetList(paths.getSearchWidgetListPath ?
        paths.getSearchWidgetListPath.value : "", SystemApps.mockMode,
        function (result) {
            SystemApps.applyXmlResult("xml-search", result);
        });
    provider.readWidgetList(paths.getChannelWidgetListPath ?
        paths.getChannelWidgetListPath.value : "", SystemApps.mockMode,
        function (result) {
            SystemApps.applyXmlResult("xml-channel", result);
        });
};

SystemApps.applyXmlResult = function (rowId, result) {
    var detail = result && result.note ? result.note : "";
    if (result && result.ids && result.ids.length) {
        detail += " · appID: " + result.ids.join(", ");
    }
    SystemApps.updateRow(rowId, result ? result.status : "ERROR",
        result && result.value ? result.value : "",
        detail);
};

SystemApps.updateRow = function (rowId, status, value, detail) {
    var i;

    for (i = 0; i < SystemApps.rows.length; i += 1) {
        if (SystemApps.rows[i].id === rowId) {
            SystemApps.rows[i].status = status;
            SystemApps.rows[i].value = value || "";
            if (detail) {
                SystemApps.rows[i].detail = detail;
            }
            SystemApps.render();
            return;
        }
    }
};

SystemApps.activate = function () {
    var row = SystemApps.rows[SystemApps.selectedIndex];

    if (!row) { return; }
    if (row.action === "prepare") {
        SystemApps.prepare();
        return;
    }
    if (row.action === "launch") {
        SystemApps.confirmLaunch();
        return;
    }
    SystemApps.setFocus(row.label + " · " + row.status, row.detail, row.source);
};

SystemApps.prepare = function () {
    var first = SystemApps.provider && SystemApps.provider.getCandidates ?
        SystemApps.provider.getCandidates()[0] : null;

    if (!first || !first.launchable || !SystemApps.externalProvider ||
            typeof SystemApps.externalProvider.prepareLaunch !== "function") {
        SystemApps.setStatus("ERROR · НЕТ ПОДТВЕРЖДЁННОГО СЦЕНАРИЯ");
        return;
    }

    SystemApps.prepared = SystemApps.externalProvider.prepareLaunch(first.id);
    SystemApps.confirmingLaunch = false;
    SystemApps.setStatus("PREPARED · " + SystemApps.prepared.status);
    SystemApps.setFocus("Подготовленный вызов", SystemApps.prepared.call +
        " · " + SystemApps.prepared.scenario.confidence + " · приложение НЕ запущено",
        SystemApps.prepared.scenario.source);
};

SystemApps.confirmLaunch = function () {
    if (!SystemApps.confirmingLaunch) {
        if (!SystemApps.prepared) {
            SystemApps.prepare();
        }
        SystemApps.confirmingLaunch = true;
        SystemApps.setStatus("CONFIRM REQUIRED · PRESS ENTER AGAIN");
        SystemApps.setFocus("Подтвердите ручной запуск",
            (SystemApps.prepared ? SystemApps.prepared.call : "NO SCENARIO") +
            " · повторный ENTER выполнит вызов только на реальном устройстве",
            "Только диагностическая страница; обычный запуск браузера — в разделе Приложения");
        return;
    }
    SystemApps.confirmingLaunch = false;
    SystemApps.launch();
};

SystemApps.launch = function () {
    var result;

    if (SystemApps.mockMode || !SystemApps.prepared || !SystemApps.externalProvider ||
            typeof SystemApps.externalProvider.launch !== "function") {
        SystemApps.setStatus(SystemApps.mockMode ?
            "BLOCKED · MOCK_MODE" : "ERROR · LAUNCH PROVIDER UNAVAILABLE");
        return;
    }

    result = SystemApps.externalProvider.launch(SystemApps.prepared.scenario.id, {
        confirmed: true,
        mockMode: SystemApps.mockMode
    });
    SystemApps.lastLaunchResult = result;
    SystemApps.setStatus(result.status + " · " + result.reason);
    SystemApps.setFocus("Результат запуска", result.note +
        (result.called ? " · вызов выполнен" : " · вызов не выполнялся"),
        "CALL_ACCEPTED означает принятие вызова, а не подтверждение запуска приложения");
};

SystemApps.setStatus = function (text) {
    var element = document.getElementById("status");
    if (element) { element.innerHTML = SystemApps.escape(text); }
};

SystemApps.setFocus = function (title, detail, source) {
    var titleElement = document.getElementById("sys-detail-title");
    var detailElement = document.getElementById("sys-detail-text");
    var sourceElement = document.getElementById("sys-detail-source");

    if (titleElement) { titleElement.innerHTML = SystemApps.escape(title || ""); }
    if (detailElement) { detailElement.innerHTML = SystemApps.escape(detail || ""); }
    if (sourceElement) { sourceElement.innerHTML = SystemApps.escape(source || ""); }
};

SystemApps.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

SystemApps.render = function () {
    var list = document.getElementById("sys-rows");
    var html = "";
    var i;
    var row;

    if (!list) { return; }
    for (i = 0; i < SystemApps.rows.length; i += 1) {
        row = SystemApps.rows[i];
        html += '<div class="sys-row' + (i === SystemApps.selectedIndex ? ' focused' : '') + '">' +
            '<div class="sys-label">' + SystemApps.escape(row.label) + '</div>' +
            '<div class="sys-value">' + SystemApps.escape(row.value) + '</div>' +
            '<div class="sys-status">' + SystemApps.escape(row.status) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};
