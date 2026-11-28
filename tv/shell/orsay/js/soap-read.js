/*
 * Svyatogor TV OS - device-side SOAP read-only diagnostic controller.
 *
 * ES5 only. No XMLHttpRequest is created at load time. GetVolume/GetMute are
 * issued only from KEY_ENTER on the focused card, one request at a time.
 * The real provider is constructed on demand and is NEVER registered with
 * ControlManager. Mock Mode returns before any provider/XHR can exist.
 *
 * No Set* action, no SendKeyCode, no Legacy KEY_* command, no SEF and no DIAL.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var SoapRead = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    provider: null,
    mockMode: false,
    readOptIn: false,
    busy: false,
    selectedIndex: 0,
    cards: [],
    endpoint: "",
    previousDocumentHandler: null
};

SoapRead.onLoad = function () {
    var config;

    try {
        SoapRead.widgetAPI = new Common.API.Widget();
        SoapRead.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        SoapRead.widgetAPI = null;
        SoapRead.tvKey = null;
    }

    SoapRead.mockMode = SoapRead.detectMockMode();
    SoapRead.readOptIn = SoapRead.detectReadOptIn() && !SoapRead.mockMode;

    if (SoapRead.mockMode) {
        SoapRead.enableMockChrome();
    }

    /* Match Home Screen: ready event is sent before Runtime initialization. */
    if (SoapRead.widgetAPI && typeof SoapRead.widgetAPI.sendReadyEvent === "function") {
        try {
            SoapRead.widgetAPI.sendReadyEvent();
        } catch (error) {
            /* Widget lifecycle is best-effort in local QA. */
        }
    }

    config = {
        appName: "Svyatogor TV OS",
        appVersion: "1.9.4.0-application-runtime",
        notifyWidgetReady: false,
        inputTarget: SoapRead.mockMode ? null : "remote-focus",
        probeSEF: false,
        allowSEFReads: false,
        /* Read-only diagnostic opt-in. Control stays false in every mode. */
        allowTVRead: SoapRead.readOptIn,
        allowTVControl: false,
        controlMock: !SoapRead.readOptIn
    };

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        SoapRead.runtime = Svyatogor.Runtime.init(config);
        SoapRead.runtime.on("input:key", SoapRead.onKey);
        if (Svyatogor.Runtime.getDefaultRenderingControlEndpoint) {
            SoapRead.endpoint = Svyatogor.Runtime.getDefaultRenderingControlEndpoint();
        }
    }

    SoapRead.cards = [
        {action: "getVolume", label: "GET VOLUME", detail: "POST /smp_20_ · GetVolume"},
        {action: "getMute", label: "GET MUTE", detail: "POST /smp_20_ · GetMute"}
    ];

    SoapRead.buildCards();
    SoapRead.renderCards();
    SoapRead.renderIdle();

    if (SoapRead.mockMode) {
        SoapRead.installMockKeys();
        SoapRead.setStatus("SOAP READ MOCK · NO XHR");
        SoapRead.setFocus("MOCK MODE", "ENTER не создаёт XHR; реальные чтения заблокированы.");
    } else if (!SoapRead.readOptIn) {
        SoapRead.setStatus("READ OPT-IN REQUIRED · NO XHR");
        SoapRead.setFocus("READ BLOCKED", "Откройте карточку SOAP RD из Home, чтобы включить диагностику чтения.");
    } else {
        SoapRead.setStatus("SOAP READ READY · ENTER ONLY");
        SoapRead.setFocus("READY", "ENTER на карточке создаёт один SOAP-запрос; повторный ENTER во время запроса игнорируется.");
    }

    SoapRead.focusInput();
};

SoapRead.detectMockMode = function () {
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

SoapRead.detectReadOptIn = function () {
    var search = String(window.location.search || "");
    var hash = String(window.location.hash || "");

    /* Home Screen opens soap-read.html?read=1. No toggle exists in this UI. */
    return search.indexOf("read=1") !== -1 || hash.indexOf("#read") !== -1 ||
        hash.indexOf("#soap-read") !== -1;
};

SoapRead.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("soap-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) {
        version.innerHTML = "MOCK MODE · NO XHR";
    }
    if (banner) {
        banner.style.display = "block";
    }
    if (hint) {
        hint.innerHTML = "MOCK: ENTER · NO XHR &nbsp; ESC · BACK &nbsp; BACKSPACE · EXIT";
    }
};

SoapRead.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try {
            target.focus();
        } catch (error) {
            /* Hidden anchor focus is optional in Orsay WebKit. */
        }
    }
};

SoapRead.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38,  /* ArrowUp    -> KEY_UP */
        "40": 40,  /* ArrowDown  -> KEY_DOWN */
        "13": 13,  /* Enter      -> KEY_ENTER */
        "27": 46,  /* Escape     -> KEY_RETURN */
        "8": 8     /* Backspace  -> KEY_EXIT */
    };

    SoapRead.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = SoapRead.previousDocumentHandler;

        if (!tvCode || !self.runtime || !self.runtime.input) {
            if (previous) {
                return previous(eventObject);
            }
            return true;
        }
        if (eventObject && typeof eventObject.preventDefault === "function") {
            eventObject.preventDefault();
        } else if (eventObject) {
            eventObject.returnValue = false;
        }
        /* Exactly one emit: InputManager -> runtime input:key -> onKey. */
        self.runtime.input.handleKey(tvCode, eventObject);
        if (previous) {
            previous(eventObject);
        }
        return false;
    };
};

SoapRead.normalizeKeyName = function (name) {
    var text = String(name || "");
    var suffix;

    if (text.indexOf("GENERIC_") === 0) {
        suffix = text.substring(8);
        if (suffix === "DELETE") {
            return "KEY_RETURN";
        }
        if (suffix === "BACKSPACE") {
            return "KEY_EXIT";
        }
        return "KEY_" + suffix;
    }
    return text;
};

SoapRead.onKey = function (record) {
    var key = SoapRead.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        SoapRead.select(-1);
    } else if (key === "KEY_DOWN") {
        SoapRead.select(1);
    } else if (key === "KEY_ENTER") {
        SoapRead.runRead();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.returnUrl(
            SoapRead.mockMode ? "index.html?mock=1" : "index.html", SoapRead.mockMode);
    } else if (key === "KEY_EXIT") {
        SoapRead.requestExit();
    }
};

SoapRead.requestExit = function () {
    var sent = false;
    if (SoapRead.widgetAPI && typeof SoapRead.widgetAPI.sendExitEvent === "function") {
        try {
            SoapRead.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    SoapRead.setStatus(sent ? "EXIT REQUESTED" :
        (SoapRead.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

SoapRead.select = function (direction) {
    var count = SoapRead.cards.length;
    if (!count) {
        return;
    }
    SoapRead.selectedIndex += direction;
    if (SoapRead.selectedIndex < 0) {
        SoapRead.selectedIndex = count - 1;
    }
    if (SoapRead.selectedIndex >= count) {
        SoapRead.selectedIndex = 0;
    }
    SoapRead.renderCards();
    SoapRead.setFocus("SELECTED: " + SoapRead.cards[SoapRead.selectedIndex].label,
        "ENTER создаст только этот read-запрос; состояние ТВ не изменяется.");
};

SoapRead.buildCards = function () {
    var list = document.getElementById("read-list");
    var html = "";
    var i;
    var card;

    if (!list) {
        return;
    }
    for (i = 0; i < SoapRead.cards.length; i += 1) {
        card = SoapRead.cards[i];
        html += '<div class="soap-card" data-index="' + i + '">' +
            '<div class="soap-card-label">' + SoapRead.escape(card.label) + '</div>' +
            '<div class="soap-card-detail">' + SoapRead.escape(card.detail) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

SoapRead.renderCards = function () {
    var nodes = document.querySelectorAll("#read-list .soap-card");
    var i;

    for (i = 0; i < nodes.length; i += 1) {
        nodes[i].className = "soap-card" +
            (i === SoapRead.selectedIndex ? " focused" : "") +
            (SoapRead.busy ? " busy" : "");
    }
};

SoapRead.runRead = function () {
    var card = SoapRead.cards[SoapRead.selectedIndex];
    var provider;
    var pending;
    var state;

    if (!card) {
        return;
    }
    if (SoapRead.busy) {
        SoapRead.setStatus("REQUEST IN PROGRESS · NO NEW XHR");
        SoapRead.setFocus("BUSY", "Повторный ENTER проигнорирован: одновременно выполняется только один запрос.");
        return;
    }
    if (SoapRead.mockMode) {
        SoapRead.renderMessage("MOCK MODE · READ BLOCKED · NO XHR", "blocked");
        SoapRead.setStatus("MOCK MODE · NO XHR");
        SoapRead.setFocus("MOCK MODE", "ENTER не создаёт XHR; реальные чтения заблокированы.");
        return;
    }
    if (!SoapRead.readOptIn || !SoapRead.runtime ||
            !SoapRead.runtime.control ||
            typeof SoapRead.runtime.control.isRealReadAllowed !== "function" ||
            SoapRead.runtime.control.isRealReadAllowed() !== true) {
        SoapRead.renderMessage("READ NOT ALLOWED · NO XHR", "blocked");
        SoapRead.setStatus("READ BLOCKED · NO XHR");
        SoapRead.setFocus("READ BLOCKED", "Требуется явный read-оптин диагностической страницы; allowTVControl не используется.");
        return;
    }

    try {
        if (!SoapRead.provider) {
            SoapRead.provider = new Svyatogor.Runtime.RealRenderingControlProvider({
                runtime: SoapRead.runtime,
                scope: window,
                endpoint: SoapRead.endpoint,
                timeoutMs: 5000,
                allowTVRead: true,
                allowTVControl: false,
                controlMock: false
            });
        }
    } catch (error) {
        SoapRead.renderMessage("PROVIDER UNAVAILABLE · NO XHR", "blocked");
        SoapRead.setStatus("PROVIDER UNAVAILABLE");
        return;
    }

    if (SoapRead.provider.requestInProgress) {
        SoapRead.setStatus("REQUEST IN PROGRESS · NO NEW XHR");
        return;
    }

    SoapRead.busy = true;
    SoapRead.renderCards();
    SoapRead.setStatus(card.label + " · PENDING");
    SoapRead.setFocus(card.label + " · PENDING",
        "Создан один read-запрос; ожидание ответа, таймаута или сетевой ошибки.");

    if (card.action === "getMute") {
        pending = SoapRead.provider.getMute();
    } else {
        pending = SoapRead.provider.getVolume();
    }
    state = SoapRead.provider.getLastRequest();
    SoapRead.renderTrace(card.action, state || {
        action: card.action,
        endpoint: SoapRead.endpoint,
        state: "CREATED",
        readyStates: [],
        httpStatus: 0,
        result: null,
        soapFault: null,
        timeoutMs: 5000,
        timedOut: false,
        networkDetail: "",
        reason: "PENDING"
    });

    pending.then(function (data) {
        SoapRead.finish(card, data, null);
    }, function (error) {
        SoapRead.finish(card, null, error);
    });
};

SoapRead.finish = function (card, data, error) {
    var trace = SoapRead.provider ? SoapRead.provider.getLastRequest() : null;

    SoapRead.busy = false;
    SoapRead.renderCards();
    SoapRead.renderTrace(card.action, trace);
    if (error) {
        SoapRead.setStatus(card.label + " · " + (error.reason || "ERROR"));
        SoapRead.setFocus(card.label + " · " + (error.reason || "ERROR"),
            error.detail ? String(error.detail) :
            "Браузер сообщил об ошибке; причина CORS/сети указана в таблице, если она доступна.");
    } else {
        SoapRead.setStatus(card.label + " · READ RESULT");
        SoapRead.setFocus(card.label + " · READ RESULT",
            "Получено значение " + (data && data.value !== undefined ? data.value : "?") +
            "; состояние ТВ не изменялось.");
    }
};

SoapRead.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

SoapRead.setElement = function (id, text) {
    var element = document.getElementById(id);
    if (element) {
        element.innerHTML = SoapRead.escape(text);
    }
};

SoapRead.setStatus = function (text) {
    SoapRead.setElement("status", text);
};

SoapRead.setFocus = function (title, detail) {
    SoapRead.setElement("soap-focus-title", title);
    SoapRead.setElement("soap-focus-detail", detail);
};

SoapRead.renderIdle = function () {
    var table = document.getElementById("soap-result-table");
    if (table) {
        table.innerHTML = '<div class="soap-empty">REQUEST NOT STARTED · ENTER НА КАРТОЧКЕ</div>';
    }
};

SoapRead.renderMessage = function (message, className) {
    var table = document.getElementById("soap-result-table");
    if (table) {
        table.innerHTML = '<div class="soap-message ' + SoapRead.escape(className || "") +
            '">' + SoapRead.escape(message) + '</div>';
    }
};

SoapRead.renderTrace = function (action, trace) {
    var table = document.getElementById("soap-result-table");
    var fault = "";
    var network = "";
    var result = "";
    var statusText = "";
    var readyStates = "";
    var timedOut = "";
    var reasonClass = "";
    var rows;

    if (!table) {
        return;
    }
    if (!trace) {
        SoapRead.renderMessage("NO REQUEST DIAGNOSTICS", "blocked");
        return;
    }

    if (trace.soapFault) {
        fault = (trace.soapFault.code || "?") +
            (trace.soapFault.description ? " · " + trace.soapFault.description : "");
    }
    if (trace.networkDetail) {
        network = trace.networkDetail;
    } else if (trace.reason === "TV_UNAVAILABLE") {
        network = "NETWORK ERROR · точная причина браузером не раскрыта";
    } else {
        network = "NONE REPORTED";
    }
    if (trace.result !== null && typeof trace.result !== "undefined") {
        result = String(trace.result);
    }
    if (trace.httpStatus) {
        statusText = String(trace.httpStatus) +
            (trace.httpStatusText ? " · " + trace.httpStatusText : "");
    }
    if (trace.readyStates && trace.readyStates.length) {
        readyStates = trace.readyStates.map(function (item) {
            return item.state;
        }).join(" → ");
    }
    timedOut = trace.timedOut ? "YES · " + trace.timeoutMs + " ms" :
        "NO · " + trace.timeoutMs + " ms limit";
    if (trace.reason === "OK" || trace.reason === "PENDING") {
        reasonClass = "good";
    } else if (trace.reason) {
        reasonClass = "bad";
    }

    rows = [
        ["ACTION", trace.action || action, ""],
        ["ENDPOINT", trace.endpoint || SoapRead.endpoint, ""],
        ["XHR STATE", trace.state || "NOT_CREATED", ""],
        ["READY STATES", readyStates || "NONE", ""],
        ["HTTP STATUS", statusText || "NONE", ""],
        ["RESULT", result || "NONE", result ? "good" : ""],
        ["SOAP FAULT", fault || "NONE", fault ? "bad" : ""],
        ["TIMEOUT", timedOut, trace.timedOut ? "bad" : ""],
        ["CORS / NETWORK", network, trace.networkDetail ? "bad" : ""],
        ["REASON", trace.reason || "NONE", reasonClass]
    ];

    table.innerHTML = rows.map(function (row) {
        return '<div class="soap-row"><div class="soap-row-key">' +
            SoapRead.escape(row[0]) + '</div><div class="soap-row-value ' +
            SoapRead.escape(row[2]) + '">' + SoapRead.escape(row[1]) +
            '</div></div>';
    }).join("");
};
