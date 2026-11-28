var Main = {
    selectedSection: 0,
    selectedIndex: [0, 0, 0],
    sections: [],
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    deviceData: null,
    mockMode: false,
    previousDocumentHandler: null,
    clockTimer: null,
    currentSourceText: "НЕ ДОСТУПНО"
};

/**
 * Initializes the Home Screen, Samsung API modules and Svyatogor Runtime.
 *
 * Runtime owns the only remote-key pipeline: InputManager emits "input:key"
 * and Main.onRuntimeKey() reacts to that event. There is no second DOM key
 * handler and no duplicate Main.keyDown() path.
 */
Main.onLoad = function () {
    try {
        Main.widgetAPI = new Common.API.Widget();
        Main.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        Main.widgetAPI = null;
        Main.tvKey = null;
    }

    Main.mockMode = Main.detectMockMode();
    if (Main.mockMode) {
        Main.enableMockChrome();
    }

    if (Main.widgetAPI && typeof Main.widgetAPI.sendReadyEvent === "function") {
        Main.widgetAPI.sendReadyEvent();
    }

    // Runtime is optional: the shell keeps working without it.
    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        Main.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.10.2-system-apps",
            notifyWidgetReady: false,
            // On TV InputManager attaches to the hidden anchor. Mock Mode uses
            // document.onkeydown below, so no element handler is attached.
            inputTarget: Main.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVControl: false,
            controlMock: Main.mockMode
        });
        Main.runtime.on("input:key", Main.onRuntimeKey);
    }

    Main.collectDeviceData();

    window.onshow = function () {
        Main.focusRemote();
    };

    Main.buildSections();
    Main.renderAll();
    Main.focusRequestedSection();
    Main.startClock();

    if (Main.mockMode) {
        Main.installMockKeys();
        Main.setStatus("HOME READY · 960x540 · MOCK");
    } else {
        Main.focusRemote();
        Main.setStatus("HOME READY · 960x540");
    }
};

/**
 * Collects real device facts through DeviceData. If the module is absent,
 * every field degrades to an explicit unavailable state; no demo values are
 * ever mixed into real TV mode.
 */
Main.collectDeviceData = function () {
    var unavailable = function (display, source) {
        return {value: null, display: display, available: false, source: source,
            confidence: "unavailable", freshness: "none", status: display};
    };
    var labels = ["TV", "SCART", "HDMI 1 / DVI", "HDMI 2", "HDMI 3", "AV", "COMPONENT"];
    var sources = [];
    var i;

    if (Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.DeviceData &&
            typeof Svyatogor.Runtime.DeviceData.collect === "function") {
        Main.deviceData = Svyatogor.Runtime.DeviceData.collect(Main.runtime, Main.mockMode);
        return;
    }

    for (i = 0; i < labels.length; i++) {
        sources.push({label: labels[i], sourceType: labels[i], id: "", connected: false});
    }
    Main.deviceData = {
        mock: Main.mockMode,
        capturedAt: "none",
        model: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        productCode: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        firmware: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        currentSource: unavailable("НЕ ДОСТУПНО", "DeviceData module unavailable"),
        sources: {value: sources, display: "НЕДОСТУПНО", available: false,
            source: "DeviceData module unavailable", confidence: "unavailable",
            freshness: "none", status: "НЕДОСТУПНО"},
        apps: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        media: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        apiStatus: unavailable("НЕДОСТУПНО", "DeviceData module unavailable")
    };
};

/**
 * Mock Mode is explicit via ?mock=1 / #mock and is also the safe fallback
 * when Samsung Common API is absent (ordinary Chromium page).
 */
Main.detectMockMode = function () {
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

/**
 * Adds visible test-mode markers without touching any real TV operation.
 */
Main.enableMockChrome = function () {
    var body = document.body;
    var banner = document.getElementById("mock-banner");
    var version = document.getElementById("version");
    var hint = document.getElementById("keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (banner) {
        banner.style.display = "block";
    }
    if (version) {
        version.innerHTML = "MOCK MODE · DEMO DATA";
    }
    if (hint) {
        hint.innerHTML = "MOCK ↑↓ РАЗДЕЛ · ←→ ЭЛЕМЕНТ · ENTER/ESC/BACKSPACE";
    }
};

/**
 * Translates ordinary Chromium keys into Runtime input:key records.
 * This is the only key path in Mock Mode; InputManager is not attached to
 * any DOM element there.
 */
Main.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38,  /* ArrowUp    -> KEY_UP */
        "40": 40,  /* ArrowDown  -> KEY_DOWN */
        "37": 37,  /* ArrowLeft  -> KEY_LEFT */
        "39": 39,  /* ArrowRight -> KEY_RIGHT */
        "13": 13,  /* Enter      -> KEY_ENTER */
        "27": 46,  /* Escape     -> KEY_RETURN (generic DELETE) */
        "8": 8     /* Backspace  -> KEY_EXIT   (generic BACKSPACE) */
    };

    Main.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = Main.previousDocumentHandler;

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
        self.runtime.input.handleKey(tvCode, eventObject);
        if (previous) {
            previous(eventObject);
        }
        return false;
    };
};

/**
 * Normalizes TVKeyValue names and InputManager generic fallback names to the
 * KEY_* names used by the Home Screen navigation.
 */
Main.normalizeKeyName = function (name) {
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

/**
 * Handles remote control key events received from Runtime.
 *
 * @param {Object} record - input:key record emitted by InputManager.
 */
Main.onRuntimeKey = function (record) {
    var key = Main.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        Main.moveSection(-1);
    } else if (key === "KEY_DOWN") {
        Main.moveSection(1);
    } else if (key === "KEY_LEFT") {
        Main.moveItem(-1);
    } else if (key === "KEY_RIGHT") {
        Main.moveItem(1);
    } else if (key === "KEY_ENTER") {
        Main.activateSelection();
    } else if (key === "KEY_RETURN") {
        Main.setStatus("RETURN PRESSED · HOME");
    } else if (key === "KEY_EXIT") {
        Main.requestExit();
    } else if (key === "KEY_GREEN") {
        Main.renderAll();
        Main.setStatus("HOME REFRESHED");
    }
};

/**
 * Requests application exit using the existing Widget lifecycle path.
 */
Main.requestExit = function () {
    var result = false;

    if (Main.widgetAPI && typeof Main.widgetAPI.sendExitEvent === "function") {
        try {
            Main.widgetAPI.sendExitEvent();
            result = true;
        } catch (error) {
            result = false;
        }
    }
    Main.setStatus(result ? "EXIT REQUESTED" :
        (Main.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

/**
 * Sets focus to the element responsible for receiving remote control events.
 */
Main.focusRemote = function () {
    var focusElement = document.getElementById("remote-focus");

    if (focusElement && typeof focusElement.focus === "function") {
        try {
            focusElement.focus();
        } catch (error) {
            /* Hidden anchor focus is optional in Orsay WebKit. */
        }
    }
};

/**
 * Restores focus to the section card that opened the current page.
 */
Main.focusRequestedSection = function () {
    var requested = SvyatogorNavigation.getQuery("section");
    var section = Main.sections[0];
    var i;

    if (!SvyatogorNavigation.isSection(requested) || !section) {
        return;
    }
    for (i = 0; i < section.items.length; i += 1) {
        if (section.items[i].sectionId === requested) {
            Main.selectedSection = 0;
            Main.selectedIndex[0] = i;
            Main.updateSelection();
            return;
        }
    }
};

/**
 * Moves between the three horizontal sections of the Home Screen.
 *
 * @param {Number} direction - -1 for up, 1 for down.
 */
Main.moveSection = function (direction) {
    var count = Main.sections.length;

    if (!count) {
        return;
    }
    Main.selectedSection += direction;
    if (Main.selectedSection < 0) {
        Main.selectedSection = count - 1;
    }
    if (Main.selectedSection >= count) {
        Main.selectedSection = 0;
    }
    Main.updateSelection();
};

/**
 * Moves inside the currently selected horizontal section.
 *
 * @param {Number} direction - -1 for left, 1 for right.
 */
Main.moveItem = function (direction) {
    var section = Main.sections[Main.selectedSection];
    var count;

    if (!section || !section.items.length) {
        return;
    }
    count = section.items.length;
    Main.selectedIndex[Main.selectedSection] += direction;
    if (Main.selectedIndex[Main.selectedSection] < 0) {
        Main.selectedIndex[Main.selectedSection] = count - 1;
    }
    if (Main.selectedIndex[Main.selectedSection] >= count) {
        Main.selectedIndex[Main.selectedSection] = 0;
    }
    Main.updateSelection();
};

/**
 * Returns the currently focused item object.
 */
Main.getSelectedItem = function () {
    var section = Main.sections[Main.selectedSection];
    var index;

    if (!section || !section.items.length) {
        return null;
    }
    index = Main.selectedIndex[Main.selectedSection];
    if (index < 0 || index >= section.items.length) {
        index = 0;
    }
    return section.items[index];
};

/**
 * Updates focus styling and the detail strip below the sections.
 */
Main.updateSelection = function () {
    var i;
    var j;
    var section;
    var item;
    var selected = Main.getSelectedItem();
    var title = document.getElementById("focus-title");
    var detail = document.getElementById("focus-detail");

    for (i = 0; i < Main.sections.length; i++) {
        section = Main.sections[i];
        for (j = 0; j < section.items.length; j++) {
            item = section.items[j];
            if (!item.element) {
                continue;
            }
            item.element.className = "home-card" +
                (item.active ? " active" : "") +
                (i === Main.selectedSection && j === Main.selectedIndex[i] ?
                    " focused" : "");
        }
    }

    if (selected) {
        if (title) {
            title.innerHTML = Main.escape(selected.label);
        }
        if (detail) {
            detail.innerHTML = Main.escape(selected.fullDetail || selected.detail);
        }
        Main.setStatus("SELECTED: " + selected.label);
    }
};

/**
 * Activates the focused card. Source switching and app launching remain
 * interface-only until the corresponding control operations are researched.
 */
Main.activateSelection = function () {
    var item = Main.getSelectedItem();
    var suffix = Main.mockMode ? " · MOCK" : "";

    if (!item) {
        return;
    }
    if (item.action === "section") {
        Main.setStatus("OPENING: " + item.label.toUpperCase());
        window.location.href = SvyatogorNavigation.sectionUrl(
            item.sectionId, Main.mockMode);
        return;
    }
    if (item.action === "control") {
        Main.setStatus("OPENING: CONTROL");
        window.location.href = Main.mockMode ?
            "control.html?mock=1" : "control.html";
        return;
    }
    if (item.action === "diagnostics") {
        Main.setStatus("OPENING: DIAGNOSTICS");
        window.location.href = "diagnostics.html";
        return;
    }
    if (item.action === "soapRead") {
        Main.setStatus("OPENING: SOAP READ TEST");
        window.location.href = Main.mockMode ?
            "soap-read.html?read=1&mock=1" : "soap-read.html?read=1";
        return;
    }
    if (item.action === "nativeRead") {
        Main.setStatus("OPENING: NATIVE READ TEST");
        window.location.href = Main.mockMode ?
            "native-read.html?read=1&mock=1" : "native-read.html?read=1";
        return;
    }
    if (item.action === "system") {
        Main.setStatus("OPENING: SYSTEM");
        window.location.href = Main.mockMode ? "system.html?mock=1" : "system.html";
        return;
    }
    if (item.action === "apps") {
        Main.setStatus("OPENING: APPS");
        window.location.href = Main.mockMode ? "apps.html?mock=1" : "apps.html";
        return;
    }
    if (item.action === "runtimeApps") {
        Main.setStatus("OPENING: APPLICATION RUNTIME");
        window.location.href = Main.mockMode ?
            "runtime-apps.html?mock=1" : "runtime-apps.html";
        return;
    }
    if (item.action === "appRuntime") {
        var launchResult = Main.runtime && Main.runtime.application ?
            Main.runtime.application.launch(item.appId, {source: "home"}) :
            {status: "ERROR", error: "Application Runtime unavailable"};
        Main.setStatus("APP RUNTIME · " + item.label + " · " +
            launchResult.status + suffix);
        Main.buildSections();
        Main.renderAll();
        return;
    }
    if (item.action === "source") {
        Main.setStatus("SOURCE READ-ONLY · " + item.label +
            " · ПЕРЕКЛЮЧЕНИЕ НЕ ВЫПОЛНЕНО" + suffix);
        return;
    }
    if (item.action === "app") {
        Main.setStatus("APP LAUNCH НЕ РЕАЛИЗОВАНО · " + item.label + suffix);
        return;
    }
    Main.setStatus(item.label + " · " + item.detail + suffix);
};

/**
 * Builds all Home Screen sections from confirmed or safely mocked data.
 */
Main.buildSections = function () {
    var data = Main.deviceData;
    var runtimeText = Main.runtime ? Main.runtime.config.appVersion : "UNAVAILABLE";
    var viewportText = Main.getViewportText();

    Main.currentSourceText = data ? data.currentSource.display : "НЕ ДОСТУПНО";

    function shortSystem(text) {
        var value = String(text || "");
        if (value.indexOf("[MOCK]") === 0 || value === "MOCK") {
            return "MOCK";
        }
        if (value === "НЕ ПОДТВЕРЖДЕНО" || value === "НЕДОСТУПНО" ||
                value === "НЕ ДОСТУПНО") {
            return "N/A";
        }
        return value.replace(" ДОСТУПНО", "");
    }

    function systemItem(label, value, itemData) {
        return {
            label: label,
            detail: value.display,
            shortDetail: shortSystem(value.display),
            fullDetail: value.display + " · " + itemData.confidence + " · " +
                itemData.freshness + " · " + itemData.source,
            action: "info"
        };
    }

    Main.sections = [
        {
            name: "РАЗДЕЛЫ",
            items: Main.buildSectionItems(runtimeText, viewportText)
        },
        {
            name: "ПРИЛОЖЕНИЯ",
            items: Main.buildAppItems()
        }
    ];
};

/**
 * Builds the large section cards. Low-level tools stay available inside their
 * section pages and are no longer mixed into the Home Screen.
 */
Main.buildSectionItems = function (runtimeText, viewportText) {
    var definitions = [
        {sectionId: "diagnostics", label: "Диагностика",
         detail: "READ-ONLY", fullDetail: "Diagnostics · SOAP Read · Native Read · System Diagnostics",
         action: "section"},
        {sectionId: "system", label: "Система",
         detail: "DEVICE INFO", fullDetail: "Model · Product · Firmware · API Registry · " + viewportText,
         action: "section"},
        {sectionId: "control", label: "Управление",
         detail: "LOCAL", fullDetail: "Control laboratory and read-only Sources · " + runtimeText,
         action: "section"},
        {sectionId: "applications", label: "Приложения",
         detail: "RUNTIME", fullDetail: "Apps Manager · Application Runtime · External Apps research",
         action: "section"},
        {sectionId: "media", label: "Мультимедиа",
         detail: "RUNTIME API", fullDetail: "Media Manager API · dedicated screen not implemented",
         action: "section"}
    ];
    return definitions;
};

/**
 * Builds the source row from the device-confirmed SOAP list. No switching API
 * is called; the reported current source is only highlighted.
 */
Main.buildSourceItems = function () {
    var data = Main.deviceData;
    var sources = data && data.sources && data.sources.value ? data.sources.value : [];
    var currentValue = data && data.currentSource ? data.currentSource.value : null;
    var currentType = currentValue && currentValue.type ? currentValue.type : "";
    var items = [];
    var i;
    var source;
    var current;

    for (i = 0; i < sources.length; i++) {
        source = sources[i];
        current = source.sourceType === currentType || source.label === currentType;
        items.push({
            label: source.label,
            shortDetail: "ID " + source.id + " · " + (source.connected ? "YES" : "NO"),
            detail: source.label + " · ID " + source.id + " · " +
                (source.connected ? "CONNECTED" : "NOT CONNECTED") + " · " +
                (current ? "CURRENT" : "READ-ONLY") + " · " + data.sources.source,
            action: "source",
            active: current
        });
    }
    return items;
};

/**
 * Returns only applications that are really detected. There is no confirmed
 * read-only app inventory API for this device, so the TV list stays empty.
 */
Main.getInstalledApps = function () {
    if (!Main.mockMode || !Main.deviceData.apps ||
            !Main.deviceData.apps.value) {
        return [];
    }
    return [
        {label: "[MOCK] Media Center", detail: "DEMO DATA · НЕ УСТАНОВЛЕНО"},
        {label: "[MOCK] DLNA Browser", detail: "DEMO DATA · НЕ УСТАНОВЛЕНО"},
        {label: "[MOCK] Screen Mirroring", detail: "DEMO DATA · НЕ УСТАНОВЛЕНО"}
    ];
};

/**
 * Returns internal applications registered in the current Runtime instance.
 * These descriptors are local; no external widget inventory is implied.
 */
Main.getRuntimeApps = function () {
    if (!Main.runtime || !Main.runtime.application ||
            typeof Main.runtime.application.getSnapshot !== "function") {
        return {apps: [], states: {}};
    }
    return Main.runtime.application.getSnapshot();
};

/**
 * Builds the Applications row, including a calm empty state.
 */
Main.buildAppItems = function () {
    /* Mock Mode keeps the old demo list out of this row; the internal runtime
     * descriptors below are real local registrations, not fabricated TV apps. */
    var apps = Main.mockMode ? [] : Main.getInstalledApps();
    var internal = Main.getRuntimeApps();
    var items = [];
    var i;
    var app;

    if (!apps.length) {
        items.push({
            label: "Нет доступных приложений",
            detail: "Нет read-only инвентаря · " + Main.deviceData.apps.status,
            action: "none",
            active: false,
            emptyState: true
        });
    }
    for (i = 0; i < apps.length; i++) {
        items.push({
            label: apps[i].label,
            detail: apps[i].detail,
            action: "app",
            active: false
        });
    }
    for (i = 0; i < internal.apps.length; i++) {
        app = internal.apps[i];
        items.push({
            label: app.name,
            shortDetail: app.id + " · v" + app.version,
            detail: "INTERNAL · " + app.id + " · " +
                (internal.states[app.id] || "REGISTERED"),
            fullDetail: app.description + " · " + app.entry + " · " +
                (internal.states[app.id] || "REGISTERED"),
            action: "appRuntime",
            appId: app.id,
            active: internal.states[app.id] === "RUNNING"
        });
    }
    return items;
};

/**
 * Returns the current source with explicit provenance from DeviceData.
 */
Main.getCurrentSourceText = function () {
    return Main.deviceData ? Main.deviceData.currentSource.display : "НЕ ДОСТУПНО";
};

/**
 * Returns the TV model from DeviceData: live webapis.tv.info when detected,
 * otherwise the device-confirmed UPnP snapshot. No SEF call is used.
 */
Main.getModelText = function () {
    return Main.deviceData ? Main.deviceData.model.display : "НЕ ПОДТВЕРЖДЕНО";
};

/**
 * Reports the locally measured viewport. This is not a claim about the
 * physical LCD panel matrix.
 */
Main.getViewportText = function () {
    var width = window.innerWidth ||
        (document.documentElement ? document.documentElement.clientWidth : 0) || 960;
    var height = window.innerHeight ||
        (document.documentElement ? document.documentElement.clientHeight : 0) || 540;
    var text = width + " x " + height;

    if (Main.mockMode) {
        text = "[MOCK] " + text;
    }
    return text;
};

/**
 * Summarizes API detection from the shared DeviceData result.
 */
Main.getApiText = function () {
    return Main.deviceData ? Main.deviceData.apiStatus.display : "Реестр недоступен";
};

/**
 * Renders the top source indicators and all three card rows.
 */
Main.renderAll = function () {
    var sourceValue = document.getElementById("source-indicator-value");
    var heroValue = document.getElementById("hero-source-value");
    var version = document.getElementById("version");

    if (sourceValue) {
        sourceValue.innerHTML = Main.escape(Main.currentSourceText);
    }
    if (heroValue) {
        heroValue.innerHTML = Main.escape(Main.currentSourceText);
    }
    if (version && !Main.mockMode) {
        version.innerHTML = Main.escape(Main.runtime ? Main.runtime.config.appVersion : "RUNTIME");
    }

    var systemStatus = document.getElementById("system-status");
    if (systemStatus) {
        systemStatus.innerHTML = Main.escape(
            "SYS · " + (Main.runtime ? "READY" : "N/A"));
    }

    Main.renderSection("sections-list", Main.sections[0]);
    Main.renderSection("apps-list", Main.sections[1]);
    Main.renderClock();
    Main.updateSelection();
};

/**
 * Renders one horizontal section into its target element.
 */
Main.renderSection = function (targetId, section) {
    var target = document.getElementById(targetId);
    var html;
    var i;
    var item;
    var className;

    if (!target || !section) {
        return;
    }
    html = "";
    for (i = 0; i < section.items.length; i++) {
        item = section.items[i];
        className = "home-card" + (item.active ? " active" : "") +
            (item.emptyState ? " empty-state" : "");
        html += "<div class=\"" + className + "\">" +
                "<div class=\"card-label\">" + Main.escape(item.label) + "</div>" +
                "<div class=\"card-detail\">" +
                Main.escape(item.shortDetail || item.detail) + "</div>" +
                "</div>";
    }
    if (Main.runtime && typeof Main.runtime.putHTML === "function") {
        Main.runtime.putHTML(target, html);
    } else {
        target.innerHTML = html;
    }

    // Re-read elements after putHTML() so focus styling can be applied.
    for (i = 0; i < section.items.length; i++) {
        section.items[i].element = target.getElementsByClassName("home-card")[i] || null;
    }
};

/**
 * Formats local date and time without Intl or modern APIs.
 */
Main.formatClock = function (date) {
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
    return day + " " + months[date.getMonth()] + " " + date.getFullYear() +
           "  " + hours + ":" + minutes;
};

/**
 * Updates the header clock.
 */
Main.renderClock = function () {
    var clock = document.getElementById("clock");
    if (clock) {
        clock.innerHTML = Main.escape(Main.formatClock(new Date()));
    }
};

/**
 * Starts a conservative 15-second clock refresh when timers are available.
 */
Main.startClock = function () {
    if (window.setInterval) {
        Main.clockTimer = window.setInterval(function () {
            Main.renderClock();
        }, 15000);
    }
};

/**
 * Escapes user-visible strings before they are inserted as HTML.
 */
Main.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

/**
 * Updates the system status text in the bottom bar.
 */
Main.setStatus = function (message) {
    var status = document.getElementById("status");

    if (status) {
        status.innerHTML = Main.escape(message);
    }
};
