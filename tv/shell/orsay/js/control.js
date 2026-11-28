/*
 * Svyatogor TV OS - Mock-only Control UI controller.
 *
 * ES5 only. This controller never builds SOAP requests, never opens sockets
 * and never sends Legacy Remote KEY_* commands. Every action goes through
 * Runtime ControlManager, where real providers are blocked by default.
 */
var Control = {
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    deviceData: null,
    mockMode: false,
    selectedSection: 0,
    selectedIndex: [0, 0],
    sections: [],
    previousDocumentHandler: null
};

Control.onLoad = function () {
    try {
        Control.widgetAPI = new Common.API.Widget();
        Control.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        Control.widgetAPI = null;
        Control.tvKey = null;
    }

    Control.mockMode = Control.detectMockMode();
    if (Control.mockMode) {
        Control.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        Control.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.9.4.0-application-runtime",
            notifyWidgetReady: false,
            inputTarget: Control.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVControl: false,
            controlMock: Control.mockMode
        });
        Control.runtime.on("input:key", Control.onRuntimeKey);
        Control.runtime.on("control:state", Control.onControlState);
    }

    Control.collectDeviceData();

    if (Control.mockMode && Control.runtime && Control.runtime.control &&
            typeof Control.runtime.control.enableMockProvider === "function") {
        Control.runtime.control.enableMockProvider();
    }

    Control.buildSections();
    Control.renderAll();
    Control.startClock();

    if (Control.mockMode) {
        Control.installMockKeys();
        Control.setStatus("CONTROL READY · MOCK COMMANDS ONLY");
    } else {
        Control.setStatus("CONTROL READY · REAL COMMANDS BLOCKED");
    }
    Control.focusRemote();
};

Control.detectMockMode = function () {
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

Control.enableMockChrome = function () {
    var banner = document.getElementById("mock-banner");
    var version = document.getElementById("version");
    var hint = document.getElementById("keyhint");

    if (document.body && document.body.className.indexOf("mock-mode") === -1) {
        document.body.className = document.body.className ?
            document.body.className + " mock-mode" : "mock-mode";
    }
    if (banner) {
        banner.style.display = "block";
    }
    if (version) {
        version.innerHTML = "MOCK MODE · DEMO COMMANDS";
    }
    if (hint) {
        hint.innerHTML = "MOCK ↑↓ РАЗДЕЛ · ←→ ЭЛЕМЕНТ · ENTER ВЫПОЛНИТЬ · ESC НАЗАД";
    }
};

Control.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "37": 37, "39": 39, "13": 13,
        "27": 46, "8": 8
    };

    Control.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = Control.previousDocumentHandler;

        if (!tvCode || !self.runtime || !self.runtime.input) {
            return previous ? previous(eventObject) : true;
        }
        if (eventObject && typeof eventObject.preventDefault === "function") {
            eventObject.preventDefault();
        } else if (eventObject) {
            eventObject.returnValue = false;
        }
        self.runtime.input.handleKey(tvCode, eventObject);
        return false;
    };
};

Control.normalizeKeyName = function (name) {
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

Control.onRuntimeKey = function (record) {
    var key = Control.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        Control.moveSection(-1);
    } else if (key === "KEY_DOWN") {
        Control.moveSection(1);
    } else if (key === "KEY_LEFT") {
        Control.moveItem(-1);
    } else if (key === "KEY_RIGHT") {
        Control.moveItem(1);
    } else if (key === "KEY_ENTER") {
        Control.activateSelection();
    } else if (key === "KEY_RETURN") {
        Control.goHome();
    } else if (key === "KEY_EXIT") {
        Control.requestExit();
    } else if (key === "KEY_GREEN") {
        Control.renderAll();
        Control.setStatus("CONTROL REFRESHED");
    }
};

Control.goHome = function () {
    window.location.href = SvyatogorNavigation.returnUrl(
        Control.mockMode ? "index.html?mock=1" : "index.html", Control.mockMode);
};

Control.requestExit = function () {
    var result = false;

    if (Control.widgetAPI && typeof Control.widgetAPI.sendExitEvent === "function") {
        try {
            Control.widgetAPI.sendExitEvent();
            result = true;
        } catch (error) {
            result = false;
        }
    }
    Control.setStatus(result ? "EXIT REQUESTED" :
        (Control.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

Control.focusRemote = function () {
    var element = document.getElementById("remote-focus");

    if (element && typeof element.focus === "function") {
        try {
            element.focus();
        } catch (error) {
            /* Optional in Orsay WebKit. */
        }
    }
};

Control.collectDeviceData = function () {
    if (Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.DeviceData &&
            typeof Svyatogor.Runtime.DeviceData.collect === "function") {
        Control.deviceData = Svyatogor.Runtime.DeviceData.collect(
            Control.runtime, Control.mockMode);
        return;
    }
    Control.deviceData = {
        sources: {value: []},
        currentSource: {value: {type: ""}},
        apps: {status: "N/A"}
    };
};

Control.getControlState = function () {
    if (Control.runtime && Control.runtime.control &&
            typeof Control.runtime.control.getState === "function") {
        return Control.runtime.control.getState();
    }
    return {
        mockMode: Control.mockMode,
        sourceId: "",
        sourceLabel: "",
        volume: 0,
        muted: false,
        activeProvider: "none",
        realInvocationCount: 0,
        blockedInvocationCount: 0,
        policy: {realCommands: "BLOCKED_BY_DEFAULT"}
    };
};

Control.buildSections = function () {
    var data = Control.deviceData;
    var sources = data && data.sources && data.sources.value ? data.sources.value : [];
    var current = data && data.currentSource && data.currentSource.value ?
        data.currentSource.value.type : "";
    var state = Control.getControlState();
    var sourceItems = [];
    var i;
    var source;

    for (i = 0; i < sources.length; i++) {
        source = sources[i];
        sourceItems.push({
            label: source.label,
            shortDetail: "ID " + source.id + " · MOCK",
            detail: "MOCK selectSource(" + source.id + ") · " +
                (source.connected ? "CONNECTED" : "NOT CONNECTED") +
                " · TV НЕ ПЕРЕКЛЮЧАЕТСЯ",
            action: "source",
            sourceId: source.id,
            sourceLabel: source.label,
            active: source.sourceType === current || source.label === current
        });
    }

    Control.sections = [
        {name: "ИСТОЧНИКИ", items: sourceItems},
        {
            name: "ЗВУК",
            items: [
                {
                    label: "VOLUME −",
                    shortDetail: "STEP 1 · MOCK",
                    detail: "Mock provider volumeDown() · реальная громкость не меняется",
                    action: "volumeDown"
                },
                {
                    label: "VOLUME +",
                    shortDetail: "STEP 1 · MOCK",
                    detail: "Mock provider volumeUp() · реальная громкость не меняется",
                    action: "volumeUp"
                },
                {
                    label: state.muted ? "UNMUTE" : "MUTE",
                    shortDetail: state.muted ? "STATE ON" : "STATE OFF",
                    detail: "Mock provider setMute() · реальный mute не меняется",
                    action: "mute"
                },
                {
                    label: "LEVEL",
                    shortDetail: state.volume + " / 100",
                    detail: "Локальное демо-значение громкости, не readout телевизора",
                    action: "volumeInfo",
                    levelCard: true
                }
            ]
        }
    ];
};

Control.renderAll = function () {
    Control.renderSection("control-sources", Control.sections[0]);
    Control.renderSection("control-sound", Control.sections[1]);
    Control.renderPolicy();
    Control.renderClock();
    Control.updateSelection();
};

Control.renderSection = function (targetId, section) {
    var target = document.getElementById(targetId);
    var html = "";
    var i;
    var item;
    var className;

    if (!target || !section) {
        return;
    }
    for (i = 0; i < section.items.length; i++) {
        item = section.items[i];
        className = "home-card" + (item.active ? " active" : "") +
            (item.levelCard ? " level-card" : "");
        html += "<div class=\"" + className + "\">" +
            "<div class=\"card-label\">" + Control.escape(item.label) + "</div>" +
            "<div class=\"card-detail\">" +
            Control.escape(item.shortDetail || item.detail) + "</div>" +
            "</div>";
    }
    if (Control.runtime && typeof Control.runtime.putHTML === "function") {
        Control.runtime.putHTML(target, html);
    } else {
        target.innerHTML = html;
    }
    for (i = 0; i < section.items.length; i++) {
        section.items[i].element = target.getElementsByClassName("home-card")[i] || null;
    }
};

Control.renderPolicy = function () {
    var state = Control.getControlState();
    var value = document.getElementById("control-policy-value");
    var note = document.getElementById("control-policy-note");
    var header = document.getElementById("control-policy");
    var summary = document.getElementById("control-summary");
    var text;

    if (state.mockMode) {
        text = "MOCK ONLY";
    } else {
        text = "BLOCKED";
    }
    if (value) {
        value.innerHTML = Control.escape(text);
    }
    if (note) {
        note.innerHTML = Control.mockMode ?
            "allowTVControl = false · local demo only" :
            "allowTVControl = false · controlMock = false";
    }
    if (header) {
        header.innerHTML = "POLICY · REALInvocation=" + state.realInvocationCount +
            " · BLOCKED=" + state.blockedInvocationCount;
    }
    if (summary) {
        summary.innerHTML = Control.mockMode ?
            "Все команды локальные и помечены MOCK · телевизор не управляется" :
            "Реальные команды заблокированы · для работы включите Mock Mode в браузере";
    }
};

Control.moveSection = function (direction) {
    var count = Control.sections.length;

    if (!count) {
        return;
    }
    Control.selectedSection += direction;
    if (Control.selectedSection < 0) {
        Control.selectedSection = count - 1;
    }
    if (Control.selectedSection >= count) {
        Control.selectedSection = 0;
    }
    Control.updateSelection();
};

Control.moveItem = function (direction) {
    var section = Control.sections[Control.selectedSection];
    var count;

    if (!section || !section.items.length) {
        return;
    }
    count = section.items.length;
    Control.selectedIndex[Control.selectedSection] += direction;
    if (Control.selectedIndex[Control.selectedSection] < 0) {
        Control.selectedIndex[Control.selectedSection] = count - 1;
    }
    if (Control.selectedIndex[Control.selectedSection] >= count) {
        Control.selectedIndex[Control.selectedSection] = 0;
    }
    Control.updateSelection();
};

Control.getSelectedItem = function () {
    var section = Control.sections[Control.selectedSection];
    var index;

    if (!section || !section.items.length) {
        return null;
    }
    index = Control.selectedIndex[Control.selectedSection];
    if (index < 0 || index >= section.items.length) {
        index = 0;
    }
    return section.items[index];
};

Control.updateSelection = function () {
    var i;
    var j;
    var section;
    var item;
    var selected = Control.getSelectedItem();
    var title = document.getElementById("control-focus-title");
    var detail = document.getElementById("control-focus-detail");

    for (i = 0; i < Control.sections.length; i++) {
        section = Control.sections[i];
        for (j = 0; j < section.items.length; j++) {
            item = section.items[j];
            if (!item.element) {
                continue;
            }
            item.element.className = "home-card" + (item.active ? " active" : "") +
                (item.levelCard ? " level-card" : "") +
                (i === Control.selectedSection &&
                 j === Control.selectedIndex[i] ? " focused" : "");
        }
    }
    if (selected) {
        if (title) {
            title.innerHTML = Control.escape(selected.label);
        }
        if (detail) {
            detail.innerHTML = Control.escape(selected.detail);
        }
        Control.setStatus("SELECTED: " + selected.label);
    }
};

Control.activateSelection = function () {
    var item = Control.getSelectedItem();
    var manager = Control.runtime ? Control.runtime.control : null;
    var result;
    var muted;

    if (!item || !manager || typeof manager.getState !== "function") {
        Control.setStatus("CONTROL MANAGER UNAVAILABLE");
        return;
    }
    if (item.action === "source") {
        result = manager.selectSource(item.sourceId, item.sourceLabel);
    } else if (item.action === "volumeUp") {
        result = manager.volumeUp();
    } else if (item.action === "volumeDown") {
        result = manager.volumeDown();
    } else if (item.action === "mute") {
        muted = manager.getState().muted;
        result = manager.setMute(!muted);
    } else {
        Control.setStatus(item.label + " · INFO ONLY");
        return;
    }
    Control.setStatus(Control.formatResult(result));
};

Control.formatResult = function (result) {
    if (!result) {
        return "NO RESULT";
    }
    return (result.ok ? "OK" : "BLOCKED") + " · " + result.operation +
        " · provider=" + result.provider + " · reason=" + result.reason +
        (result.simulated ? " · SIMULATED" : "");
};

Control.onControlState = function () {
    Control.buildSections();
    Control.renderAll();
};

Control.setStatus = function (text) {
    var element = document.getElementById("status");

    if (element) {
        element.innerHTML = Control.escape(text);
    }
};

Control.escape = function (text) {
    return String(text === null || typeof text === "undefined" ? "" : text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
};

Control.startClock = function () {
    Control.renderClock();
    Control.clockTimer = window.setInterval(Control.renderClock, 30000);
};

Control.renderClock = function () {
    var element = document.getElementById("clock");
    var date = new Date();
    var months = ["ЯНВ", "ФЕВ", "МАР", "АПР", "МАЙ", "ИЮН",
                  "ИЮЛ", "АВГ", "СЕН", "ОКТ", "НОЯ", "ДЕК"];
    var day = String(date.getDate());
    var hours = String(date.getHours());
    var minutes = String(date.getMinutes());

    if (day.length < 2) {
        day = "0" + day;
    }
    if (hours.length < 2) {
        hours = "0" + hours;
    }
    if (minutes.length < 2) {
        minutes = "0" + minutes;
    }
    if (element) {
        element.innerHTML = day + " " + months[date.getMonth()] + " " +
            hours + ":" + minutes;
    }
};
