/*
 * Svyatogor TV OS - System screen controller.
 *
 * ES5 only. Reads device identity once through Runtime/SystemManager. The
 * channel check from stage 8.2.2 is not repeated here. Mock Mode never calls
 * Samsung APIs and never substitutes demo values for real TV data.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var System = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    mockMode: false,
    rows: [],
    selectedIndex: 0,
    previousDocumentHandler: null
};

System.onLoad = function () {
    try {
        System.widgetAPI = new Common.API.Widget();
        System.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        System.widgetAPI = null;
        System.tvKey = null;
    }

    System.mockMode = System.detectMockMode();
    if (System.mockMode) {
        System.enableMockChrome();
    }

    if (System.widgetAPI && typeof System.widgetAPI.sendReadyEvent === "function") {
        try {
            System.widgetAPI.sendReadyEvent();
        } catch (error) {
            /* Local QA has no Application Manager. */
        }
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        System.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.9.4.0-application-runtime",
            notifyWidgetReady: false,
            inputTarget: System.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: System.mockMode
        });
        System.runtime.on("input:key", System.onKey);
    }

    System.buildRows();
    System.renderRows();
    System.focusInput();

    if (System.mockMode) {
        System.installMockKeys();
        System.setStatus("SYSTEM MOCK · NO API CALLS");
        System.setFocus("MOCK MODE", "Реальные значения не запрашиваются и не подменяются демо-данными.");
    } else {
        System.setStatus("SYSTEM · NATIVE READ INTEGRATION");
        System.setFocus("READY", "Данные прочитаны через Runtime и NativeReadProvider; канал не опрашивается повторно.");
    }
};

System.detectMockMode = function () {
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

System.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("system-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · NO API CALLS"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ENTER · NO API &nbsp; ESC · BACK &nbsp; BACKSPACE · EXIT";
    }
};

System.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

System.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "13": 13, "27": 46, "8": 8
    };

    System.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = System.previousDocumentHandler;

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

System.normalizeKeyName = function (name) {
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

System.onKey = function (record) {
    var key = System.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        System.select(-1);
    } else if (key === "KEY_DOWN") {
        System.select(1);
    } else if (key === "KEY_ENTER") {
        System.showDetail();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            System.mockMode ? "index.html?mock=1" : "index.html", System.mockMode);
    } else if (key === "KEY_EXIT") {
        System.requestExit();
    }
};

System.requestExit = function () {
    var sent = false;
    if (System.widgetAPI && typeof System.widgetAPI.sendExitEvent === "function") {
        try {
            System.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    System.setStatus(sent ? "EXIT REQUESTED" :
        (System.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

System.select = function (direction) {
    var count = System.rows.length;
    if (!count) { return; }
    System.selectedIndex += direction;
    while (System.selectedIndex < 0) { System.selectedIndex += count; }
    while (System.selectedIndex >= count) { System.selectedIndex -= count; }
    System.renderRows();
    System.setFocus(System.rows[System.selectedIndex].name,
        System.rows[System.selectedIndex].detail || System.rows[System.selectedIndex].source);
};

System.showDetail = function () {
    var row = System.rows[System.selectedIndex];
    if (!row) { return; }
    System.setFocus(row.name + " · " + row.status, row.detail || row.source);
};

System.nativeRow = function (info, key, label) {
    var value = info && info.values ? info.values[key] : null;
    return {
        name: label,
        value: value && value.available ? String(value.value) : "НЕДОСТУПНО",
        status: value && value.status ? value.status : "ERROR",
        source: value && value.source ? value.source : "Runtime native read unavailable",
        detail: value && value.detail ? value.detail :
            (value && value.status ? "Status: " + value.status : "No native read result")
    };
};

System.mockRow = function (label, status, detail) {
    return {
        name: label,
        value: "—",
        status: "MOCK",
        source: "Mock Mode · no TV API calls",
        detail: detail || "Реальное значение не запрашивалось."
    };
};

System.buildRows = function () {
    var info = null;
    var channel;
    var diagnostics;

    if (System.mockMode) {
        System.rows = [
            System.mockRow("Model"),
            System.mockRow("Firmware"),
            System.mockRow("Region"),
            System.mockRow("Time Zone"),
            System.mockRow("Language"),
            System.mockRow("Platform"),
            System.mockRow("System Time")
        ];
        System.rows.push({
            name: "Get Channel",
            value: "—",
            status: "MOCK",
            source: "Mock Mode · no TV API calls",
            detail: "Канал не опрашивается; статус ERROR относится к physical device test 8.2.2."
        });
        System.rows.push({
            name: "Volume / Mute / Source",
            value: "—",
            status: "UNSUPPORTED",
            source: "Stage 8.2.2 device result",
            detail: "Подтверждено на телевизоре как UNSUPPORTED; повторно не проверяется."
        });
        return;
    }

    if (System.runtime && System.runtime.system &&
            typeof System.runtime.system.getNativeInfo === "function") {
        info = System.runtime.system.getNativeInfo();
    }
    channel = System.runtime && System.runtime.system &&
        typeof System.runtime.system.getChannelDiagnostics === "function" ?
        System.runtime.system.getChannelDiagnostics() : null;
    diagnostics = info ? info.diagnostics : null;

    System.rows = [
        System.nativeRow(info, "model", "Model"),
        System.nativeRow(info, "firmware", "Firmware"),
        System.nativeRow(info, "country", "Region"),
        System.nativeRow(info, "timeZone", "Time Zone"),
        System.nativeRow(info, "language", "Language"),
        System.nativeRow(info, "version", "Platform"),
        System.nativeRow(info, "epochTime", "System Time"),
        {
            name: "Get Channel",
            value: "—",
            status: "ERROR",
            source: "Stage 8.2.2 device test · not retried",
            detail: channel ? (channel.detail + " · " + channel.signature + " · " +
                channel.callbackContract + " · API=" +
                (channel.apiPresent ? "present" : "absent")) :
                "Device test 8.2.2 returned ERROR; diagnostics unavailable."
        },
        {
            name: "Volume / Mute / Source",
            value: "—",
            status: "UNSUPPORTED",
            source: diagnostics ? "NativeReadProvider.getDiagnostics()" :
                "Stage 8.2.2 device result",
            detail: diagnostics ? ("volume=" + diagnostics.volume + ", mute=" +
                diagnostics.mute + ", source=" + diagnostics.source +
                "; not retried by System UI.") :
                "Подтверждено на телевизоре как UNSUPPORTED."
        }
    ];
};

System.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

System.renderRows = function () {
    var list = document.getElementById("system-list");
    var html = "";
    var i;
    var row;

    if (!list) { return; }
    for (i = 0; i < System.rows.length; i += 1) {
        row = System.rows[i];
        html += '<div class="system-row' + (i === System.selectedIndex ?
            ' focused' : '') + '">' +
            '<div class="system-cell system-name">' + System.escape(row.name) + '</div>' +
            '<div class="system-cell system-value">' + System.escape(row.value) + '</div>' +
            '<div class="system-cell system-status ' + System.escape(row.status) + '">' +
            System.escape(row.status) + '</div>' +
            '<div class="system-cell system-source">' + System.escape(row.source) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

System.setElement = function (id, text) {
    var element = document.getElementById(id);
    if (element) { element.innerHTML = System.escape(text); }
};

System.setStatus = function (text) {
    System.setElement("status", text);
};

System.setFocus = function (title, detail) {
    System.setElement("system-focus-title", title);
    System.setElement("system-focus-detail", detail);
};
