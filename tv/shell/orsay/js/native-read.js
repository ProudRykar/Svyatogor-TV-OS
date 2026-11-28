/*
 * Svyatogor TV OS - native read-only diagnostic controller.
 *
 * ES5 only. No method is called at load time. The provider is created and
 * registered only on ENTER, and every called method must be read-only.
 * Mock Mode returns before provider creation and never touches Samsung APIs.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var NativeRead = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    provider: null,
    providerName: "nativeRead",
    mockMode: false,
    readOptIn: false,
    busy: false,
    selectedIndex: 0,
    cards: [],
    previousDocumentHandler: null
};

NativeRead.onLoad = function () {
    var config;

    try {
        NativeRead.widgetAPI = new Common.API.Widget();
        NativeRead.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        NativeRead.widgetAPI = null;
        NativeRead.tvKey = null;
    }

    NativeRead.mockMode = NativeRead.detectMockMode();
    NativeRead.readOptIn = NativeRead.detectReadOptIn() && !NativeRead.mockMode;

    if (NativeRead.mockMode) {
        NativeRead.enableMockChrome();
    }

    if (NativeRead.widgetAPI && typeof NativeRead.widgetAPI.sendReadyEvent === "function") {
        try {
            NativeRead.widgetAPI.sendReadyEvent();
        } catch (error) {
            /* Widget lifecycle is best-effort in local QA. */
        }
    }

    config = {
        appName: "Svyatogor TV OS",
        appVersion: "1.9.4.0-application-runtime",
        notifyWidgetReady: false,
        inputTarget: NativeRead.mockMode ? null : "remote-focus",
        probeSEF: false,
        allowSEFReads: false,
        allowTVRead: NativeRead.readOptIn,
        allowTVControl: false,
        controlMock: !NativeRead.readOptIn
    };

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        NativeRead.runtime = Svyatogor.Runtime.init(config);
        NativeRead.runtime.on("input:key", NativeRead.onKey);
    }

    NativeRead.cards = [
        {action: "getVolume", label: "GET VOLUME", detail: "native volume read"},
        {action: "getMute", label: "GET MUTE", detail: "native mute read"},
        {action: "getCurrentSource", label: "GET SOURCE", detail: "current input"},
        {action: "getCurrentChannel", label: "GET CHANNEL", detail: "tv.channel async"},
        {action: "getModel", label: "GET MODEL", detail: "tv.info.getModel"},
        {action: "getFirmware", label: "GET FIRMWARE", detail: "tv.info.getFirmware"},
        {action: "getCountry", label: "GET COUNTRY", detail: "tv.info.getCountry"},
        {action: "getTimeZone", label: "GET TIME ZONE", detail: "tv.info.getTimeZone"}
    ];

    NativeRead.buildCards();
    NativeRead.renderCards();
    NativeRead.renderIdle();

    if (NativeRead.mockMode) {
        NativeRead.installMockKeys();
        NativeRead.setStatus("NATIVE READ MOCK · NO API CALLS");
        NativeRead.setFocus("MOCK MODE", "ENTER не вызывает Samsung API; все значения были бы демонстрационными.");
    } else if (!NativeRead.readOptIn) {
        NativeRead.setStatus("READ OPT-IN REQUIRED · NO API CALLS");
        NativeRead.setFocus("READ BLOCKED", "Откройте карточку NATIVE из Home, чтобы включить диагностику чтения.");
    } else {
        NativeRead.setStatus("NATIVE READ READY · ENTER ONLY");
        NativeRead.setFocus("READY", "ENTER вызывает выбранный read-only метод; состояние ТВ не меняется.");
    }

    NativeRead.focusInput();
};

NativeRead.detectMockMode = function () {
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

NativeRead.detectReadOptIn = function () {
    var search = String(window.location.search || "");
    var hash = String(window.location.hash || "");
    return search.indexOf("read=1") !== -1 || hash.indexOf("#read") !== -1 ||
        hash.indexOf("#native-read") !== -1;
};

NativeRead.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("native-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) { version.innerHTML = "MOCK MODE · NO API CALLS"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ENTER · NO API &nbsp; ESC · BACK &nbsp; BACKSPACE · EXIT";
    }
};

NativeRead.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

NativeRead.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "37": 37, "39": 39, "13": 13, "27": 46, "8": 8
    };

    NativeRead.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = NativeRead.previousDocumentHandler;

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

NativeRead.normalizeKeyName = function (name) {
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

NativeRead.onKey = function (record) {
    var key = NativeRead.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        NativeRead.select(-4);
    } else if (key === "KEY_DOWN") {
        NativeRead.select(4);
    } else if (key === "KEY_LEFT") {
        NativeRead.select(-1);
    } else if (key === "KEY_RIGHT") {
        NativeRead.select(1);
    } else if (key === "KEY_ENTER") {
        NativeRead.runRead();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            NativeRead.mockMode ? "index.html?mock=1" : "index.html", NativeRead.mockMode);
    } else if (key === "KEY_EXIT") {
        NativeRead.requestExit();
    }
};

NativeRead.requestExit = function () {
    var sent = false;
    if (NativeRead.widgetAPI && typeof NativeRead.widgetAPI.sendExitEvent === "function") {
        try {
            NativeRead.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    NativeRead.setStatus(sent ? "EXIT REQUESTED" :
        (NativeRead.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

NativeRead.select = function (direction) {
    var count = NativeRead.cards.length;
    if (!count) { return; }
    NativeRead.selectedIndex += direction;
    while (NativeRead.selectedIndex < 0) { NativeRead.selectedIndex += count; }
    while (NativeRead.selectedIndex >= count) { NativeRead.selectedIndex -= count; }
    NativeRead.renderCards();
    NativeRead.setFocus("SELECTED: " + NativeRead.cards[NativeRead.selectedIndex].label,
        NativeRead.cards[NativeRead.selectedIndex].detail + " · ENTER вызовет только этот метод.");
};

NativeRead.buildCards = function () {
    var list = document.getElementById("native-list");
    var html = "";
    var i;
    var card;

    if (!list) { return; }
    for (i = 0; i < NativeRead.cards.length; i += 1) {
        card = NativeRead.cards[i];
        html += '<div class="native-card" data-index="' + i + '">' +
            '<div class="native-card-label">' + NativeRead.escape(card.label) + '</div>' +
            '<div class="native-card-detail">' + NativeRead.escape(card.detail) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

NativeRead.renderCards = function () {
    var nodes = document.querySelectorAll("#native-list .native-card");
    var i;
    for (i = 0; i < nodes.length; i += 1) {
        nodes[i].className = "native-card" +
            (i === NativeRead.selectedIndex ? " focused" : "") +
            (NativeRead.busy ? " busy" : "");
    }
};

NativeRead.ensureProvider = function () {
    var manager = NativeRead.runtime && NativeRead.runtime.control;
    var enabled;

    if (!manager || typeof manager.registerProvider !== "function") {
        return false;
    }
    if (!NativeRead.provider) {
        if (typeof Svyatogor.Runtime.NativeReadProvider !== "function") {
            return false;
        }
        NativeRead.provider = new Svyatogor.Runtime.NativeReadProvider({
            runtime: NativeRead.runtime,
            scope: window,
            allowTVRead: true,
            allowTVControl: false,
            controlMock: false,
            timeoutMs: 4000
        });
        manager.registerProvider(NativeRead.providerName, {
            layer: "samsung-native-readonly",
            description: "Explicitly registered read-only Samsung Legacy WebAPI provider",
            operations: NativeRead.provider.operations,
            impl: NativeRead.provider
        });
    }
    manager.activeProvider = NativeRead.providerName;
    if (manager.providers[NativeRead.providerName] &&
            manager.providers[NativeRead.providerName].enabled) {
        return true;
    }
    enabled = manager.enableProvider(NativeRead.providerName);
    return enabled === true && manager.isRealReadAllowed() === true;
};

NativeRead.runRead = function () {
    var card = NativeRead.cards[NativeRead.selectedIndex];
    var manager;

    if (!card) { return; }
    if (NativeRead.busy) {
        NativeRead.setStatus("REQUEST IN PROGRESS · NO NEW CALL");
        return;
    }
    if (NativeRead.mockMode || !NativeRead.readOptIn || !NativeRead.runtime ||
            !NativeRead.runtime.control ||
            NativeRead.runtime.control.isRealReadAllowed() !== true) {
        NativeRead.renderMessage(NativeRead.mockMode ?
            "MOCK MODE · NO NATIVE API CALLS" : "READ NOT ALLOWED · NO API CALLS", "blocked");
        NativeRead.setStatus(NativeRead.mockMode ? "MOCK MODE · NO API CALLS" :
            "READ BLOCKED · NO API CALLS");
        return;
    }
    if (!NativeRead.ensureProvider()) {
        NativeRead.renderMessage("PROVIDER UNAVAILABLE · NO API CALLS", "error");
        NativeRead.setStatus("PROVIDER UNAVAILABLE");
        return;
    }

    manager = NativeRead.runtime.control;
    NativeRead.busy = true;
    NativeRead.renderCards();
    NativeRead.setStatus(card.label + " · PENDING");
    NativeRead.setFocus(card.label + " · PENDING", "Выполняется один read-only вызов.");

    manager.invokeAsync(card.action, [], function (result) {
        NativeRead.finish(card, result);
    });
};

NativeRead.finish = function (card, result) {
    var read = NativeRead.provider ? NativeRead.provider.getLastRead() : null;
    var status = read ? read.status : "ERROR";
    var value = read ? read.result : null;
    var detail = read ? read.detail : "";
    var reason = result ? result.reason : "";

    NativeRead.busy = false;
    NativeRead.renderCards();
    NativeRead.renderResult(card, status, value, detail, reason);
    NativeRead.setStatus(card.label + " · " + status);
    NativeRead.setFocus(card.label + " · " + status,
        status === "SUCCESS" ? "Метод вернул значение; состояние ТВ не изменялось." :
        (detail || reason || "Подробность ошибки браузер/API не предоставил."));
};

NativeRead.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

NativeRead.describe = function (value) {
    if (typeof value === "undefined" || value === null) { return ""; }
    if (typeof value === "string" || typeof value === "number" ||
            typeof value === "boolean") {
        return String(value);
    }
    if (typeof JSON !== "undefined" && JSON && typeof JSON.stringify === "function") {
        try { return JSON.stringify(value); } catch (error) { return String(value); }
    }
    return String(value);
};

NativeRead.setElement = function (id, text) {
    var element = document.getElementById(id);
    if (element) { element.innerHTML = NativeRead.escape(text); }
};

NativeRead.setStatus = function (text) {
    NativeRead.setElement("status", text);
};

NativeRead.setFocus = function (title, detail) {
    NativeRead.setElement("native-focus-title", title);
    NativeRead.setElement("native-focus-detail", detail);
};

NativeRead.renderIdle = function () {
    var table = document.getElementById("native-result-table");
    if (table) {
        table.innerHTML = '<div class="native-empty">NO METHOD CALLED · ENTER НА КАРТОЧКЕ</div>';
    }
};

NativeRead.renderMessage = function (message, className) {
    var table = document.getElementById("native-result-table");
    if (table) {
        table.innerHTML = '<div class="native-message ' + NativeRead.escape(className || "") +
            '">' + NativeRead.escape(message) + '</div>';
    }
};

NativeRead.renderResult = function (card, status, value, detail, reason) {
    var table = document.getElementById("native-result-table");
    var read = NativeRead.provider ? NativeRead.provider.getLastRead() : null;
    var api = read ? read.api : "native";
    var method = read ? read.method : card.action;
    var statusClass = status === "SUCCESS" ? "good" :
        (status === "UNSUPPORTED" ? "warn" : "bad");
    var rows;

    if (!table) { return; }
    rows = [
        ["API", api, ""],
        ["METHOD", method, ""],
        ["STATUS", status, statusClass],
        ["RESULT", NativeRead.describe(value), status === "SUCCESS" ? "good" : ""],
        ["DETAIL", detail || reason || "NONE", statusClass],
        ["PROVIDER", NativeRead.providerName, ""]
    ];
    table.innerHTML = rows.map(function (row) {
        return '<div class="native-row"><div class="native-row-key">' +
            NativeRead.escape(row[0]) + '</div><div class="native-row-value ' +
            NativeRead.escape(row[2]) + '">' + NativeRead.escape(row[1]) +
            '</div></div>';
    }).join("");
};
