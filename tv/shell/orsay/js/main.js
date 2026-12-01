/*
 * Svyatogor TV OS - Home Screen controller.
 *
 * ES5 only. The Home Screen is a compact launcher for a television viewer:
 * one horizontal row of large, clearly named cards and a short description of
 * the focused card. There are no diagnostic tools and no technical status
 * values on this screen.
 *
 * Runtime owns the only remote-key pipeline: InputManager emits "input:key"
 * and Main.onRuntimeKey() reacts to that event. Mock Mode translates ordinary
 * browser keys into the same Runtime input records; it never touches Samsung
 * APIs. The confirmed Full Browser launch is performed only by a deliberate
 * ENTER on the Browser card, through ExternalAppsProvider.
 */
var Main = {
    selectedIndex: 0,
    cards: [],
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    deviceData: null,
    mockMode: false,
    previousDocumentHandler: null,
    clockTimer: null,
    scrollOffset: 0
};

/**
 * Initializes the Home Screen, Samsung API modules and Svyatogor Runtime.
 *
 * Runtime is optional: the shell keeps working without it. All TV control is
 * fail-closed. DeviceData collection is read-only and never substitutes demo
 * values for real TV data outside Mock Mode.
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
        try {
            Main.widgetAPI.sendReadyEvent();
        } catch (error) {
            /* Local QA has no Application Manager. */
        }
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        Main.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.1050",
            notifyWidgetReady: false,
            // On TV InputManager attaches to the hidden anchor. Mock Mode uses
            // document.onkeydown below, so no element handler is attached.
            inputTarget: Main.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: Main.mockMode
        });
        Main.runtime.on("input:key", Main.onRuntimeKey);
    }

    Main.collectDeviceData();

    window.onshow = function () {
        Main.focusRemote();
    };

    Main.buildCards();
    Main.renderAll();
    Main.restoreFocusFromQuery();
    Main.startClock();

    if (Main.mockMode) {
        Main.installMockKeys();
        Main.setStatus("ПРОВЕРКА ИНТЕРФЕЙСА");
    } else {
        Main.focusRemote();
        Main.setStatus("ГЛАВНЫЙ ЭКРАН");
    }
};

/**
 * Collects real device facts through DeviceData. If the module is absent,
 * every field degrades to an explicit unavailable state; no demo values are
 * ever mixed into real TV mode. Home uses the result only for a general
 * readiness indicator, never as a claim that a control API works.
 */
Main.collectDeviceData = function () {
    var unavailable = function (display, source) {
        return {value: null, display: display, available: false, source: source,
            confidence: "unavailable", freshness: "none", status: display};
    };

    if (Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.DeviceData &&
            typeof Svyatogor.Runtime.DeviceData.collect === "function") {
        Main.deviceData = Svyatogor.Runtime.DeviceData.collect(Main.runtime, Main.mockMode);
        return;
    }

    Main.deviceData = {
        mock: Main.mockMode,
        capturedAt: "none",
        model: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        productCode: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        firmware: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        currentSource: unavailable("НЕ ОПРЕДЕЛЁН", "DeviceData module unavailable"),
        sources: {value: [], display: "НЕДОСТУПНО",
            source: "DeviceData module unavailable", confidence: "unavailable",
            freshness: "none", status: "НЕДОСТУПНО"},
        apps: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        media: unavailable("НЕДОСТУПНО", "DeviceData module unavailable"),
        apiStatus: unavailable("НЕДОСТУПНО", "DeviceData module unavailable")
    };
};

/**
 * Mock Mode is explicit via ?mock=1 / #mock and is also the safe fallback
 * when Samsung Common API is absent (ordinary browser page).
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
        version.innerHTML = "ПРОВЕРКА";
    }
    if (hint) {
        hint.innerHTML = "◀ ▶ ВЫБОР · ENTER ОТКРЫТЬ · RETURN НАЗАД · EXIT ВЫХОД";
    }
};

/**
 * Translates ordinary browser keys into Runtime input:key records.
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
        "27": 46,  /* Escape     -> KEY_RETURN */
        "8": 8     /* Backspace  -> KEY_EXIT */
    };

    Main.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = Main.previousDocumentHandler;

        if (!tvCode || !self.runtime || !self.runtime.input) {
            return previous ? previous(eventObject) : true;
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
 * Left/Right move between the large Home cards. Up/Down are accepted as a
 * forgiving equivalent so focus is never lost on a single-row layout; the
 * detailed Up/Down item navigation lives inside the sections.
 *
 * @param {Object} record - input:key record emitted by InputManager.
 */
Main.onRuntimeKey = function (record) {
    var key = Main.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_LEFT") {
        Main.moveSelection(-1);
    } else if (key === "KEY_RIGHT") {
        Main.moveSelection(1);
    } else if (key === "KEY_UP") {
        Main.moveSelection(-1);
    } else if (key === "KEY_DOWN") {
        Main.moveSelection(1);
    } else if (key === "KEY_ENTER") {
        Main.activateSelection();
    } else if (key === "KEY_RETURN") {
        Main.setStatus("ВЫ НА ГЛАВНОМ ЭКРАНЕ");
    } else if (key === "KEY_EXIT") {
        Main.requestExit();
    } else if (key === "KEY_GREEN") {
        Main.renderAll();
        Main.setStatus("ЭКРАН ОБНОВЛЁН");
    }
};

/**
 * Requests application exit using the existing Widget lifecycle path.
 */
Main.requestExit = function () {
    var sent = false;

    if (Main.widgetAPI && typeof Main.widgetAPI.sendExitEvent === "function") {
        try {
            Main.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    Main.setStatus(sent ? "ВЫХОД" :
        (Main.mockMode ? "ВЫХОД В РЕЖИМЕ ПРОВЕРКИ" : "ВЫХОД НЕДОСТУПЕН"));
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
 * Restores focus to the card that opened the current section page.
 */
Main.restoreFocusFromQuery = function () {
    var requested = SvyatogorNavigation.getQuery("section");
    var i;

    if (!SvyatogorNavigation.isSection(requested)) {
        return;
    }
    for (i = 0; i < Main.cards.length; i += 1) {
        if (Main.cards[i].sectionId === requested) {
            Main.selectedIndex = i;
            Main.updateSelection();
            return;
        }
    }
};

/**
 * Moves between the large Home cards.
 *
 * @param {Number} direction - -1 for previous, 1 for next.
 */
Main.moveSelection = function (direction) {
    var count = Main.cards.length;

    if (!count) {
        return;
    }
    Main.selectedIndex += direction;
    while (Main.selectedIndex < 0) {
        Main.selectedIndex += count;
    }
    while (Main.selectedIndex >= count) {
        Main.selectedIndex -= count;
    }
    Main.updateSelection();
};

/**
 * Returns the currently focused card object.
 */
Main.getSelectedCard = function () {
    if (!Main.cards.length) {
        return null;
    }
    if (Main.selectedIndex < 0 || Main.selectedIndex >= Main.cards.length) {
        Main.selectedIndex = 0;
    }
    return Main.cards[Main.selectedIndex];
};

/**
 * Updates focus styling and the short description strip below the cards.
 */
Main.updateSelection = function () {
    var selected = Main.getSelectedCard();
    var title = document.getElementById("focus-title");
    var detail = document.getElementById("focus-detail");
    var viewport = document.getElementById("sections-list");
    var cardElement = selected ? selected.element : null;
    var cardLeft;
    var cardRight;
    var maxOffset;
    var content = document.getElementById("sections-content");
    var i;

    for (i = 0; i < Main.cards.length; i += 1) {
        if (!Main.cards[i].element) {
            continue;
        }
        Main.cards[i].element.className = "home-card" +
            (Main.cards[i].disabled ? " unavailable" : "") +
            (i === Main.selectedIndex ? " focused" : "");
    }

    if (selected) {
        if (viewport && cardElement && content) {
            cardLeft = cardElement.offsetLeft + Main.scrollOffset;
            cardRight = cardLeft + cardElement.offsetWidth;
            maxOffset = Math.max(0, content.offsetWidth - viewport.clientWidth);
            if (cardLeft < Main.scrollOffset) { Main.scrollOffset = cardLeft; }
            else if (cardRight > Main.scrollOffset + viewport.clientWidth) {
                Main.scrollOffset = cardRight - viewport.clientWidth;
            }
            if (Main.scrollOffset < 0) { Main.scrollOffset = 0; }
            if (Main.scrollOffset > maxOffset) { Main.scrollOffset = maxOffset; }
            content.style.left = (-Main.scrollOffset) + "px";
        }
        if (title) {
            title.innerHTML = Main.escape(selected.label);
        }
        if (detail) {
            detail.innerHTML = Main.escape(selected.fullDetail || selected.detail);
        }
    }
};

/**
 * Activates the focused card. Only confirmed actions are performed: section
 * navigation and the device-confirmed Full Browser launch. Unavailable cards
 * stay visibly unavailable and never claim to control the TV.
 */
Main.activateSelection = function () {
    var card = Main.getSelectedCard();

    if (!card) {
        return;
    }
    if (card.disabled) {
        Main.setStatus("ЭТА ВОЗМОЖНОСТЬ ПОКА НЕДОСТУПНА");
        return;
    }
    if (card.action === "section" && SvyatogorNavigation.isSection(card.sectionId)) {
        Main.setStatus("ОТКРЫВАЕМ: " + card.label.toUpperCase());
        window.location.href = SvyatogorNavigation.sectionUrl(card.sectionId, Main.mockMode);
        return;
    }
    if (card.action === "external") {
        Main.launchBrowser();
        return;
    }
    Main.setStatus(card.label.toUpperCase() + " · " + card.detail);
};

/**
 * Launches only the device-confirmed Samsung Full Browser scenario. A
 * CALL_ACCEPTED result is reported as a request, never as verified playback
 * or a confirmed browser state.
 */
Main.launchBrowser = function () {
    var provider = Svyatogor.Runtime ? Svyatogor.Runtime.ExternalAppsProvider : null;
    var result;

    if (Main.mockMode) {
        Main.setStatus("В РЕЖИМЕ ПРОВЕРКИ БРАУЗЕР НЕ ЗАПУСКАЕТСЯ");
        return;
    }
    if (!provider || typeof provider.launch !== "function") {
        Main.setStatus("БРАУЗЕР НЕДОСТУПЕН");
        return;
    }

    result = provider.launch("browser-example", {
        confirmed: true,
        mockMode: Main.mockMode
    });
    Main.lastBrowserLaunch = result;

    if (result.status === "CALL_ACCEPTED") {
        Main.setStatus("БРАУЗЕР ОТКРЫВАЕТСЯ");
    } else if (result.status === "ERROR") {
        Main.setStatus("НЕ УДАЛОСЬ ОТКРЫТЬ БРАУЗЕР");
    } else {
        Main.setStatus("БРАУЗЕР НЕДОСТУПЕН");
    }
};

/**
 * Builds the six large Home cards. Low-level tools are intentionally absent
 * here: they are gathered in the single System section.
 */
Main.buildCards = function () {
    Main.cards = [
        {
            id: "vkmusic",
            label: "VK Music",
            icon: "VK",
            detail: "Stage 0 · звук и ограничения",
            fullDetail: "Проверка доступности каталога и воспроизведения на Orsay",
            action: "section",
            sectionId: "vkmusic"
        },
        {
            id: "usbmusic",
            label: "Музыка",
            icon: "MP3",
            detail: "Файлы с USB",
            fullDetail: "Папки и композиции с флешки через динамики телевизора",
            action: "section",
            sectionId: "usbmusic"
        },
        {
            id: "applications",
            label: "Приложения",
            icon: "ПР",
            detail: "Открыть приложения",
            fullDetail: "Приложения телевизора и приложения Svyatogor",
            action: "section",
            sectionId: "applications"
        },
        {
            id: "media",
            label: "Медиа",
            icon: "МД",
            detail: "Фото и видео",
            fullDetail: "Просмотр медиа пока не доступен",
            action: "section",
            sectionId: "media"
        },
        {
            id: "browser",
            label: "Браузер",
            icon: "WWW",
            detail: "Открыть интернет",
            fullDetail: "Запуск Samsung Full Browser",
            action: "external"
        },
        {
            id: "system",
            label: "Система",
            icon: "СИС",
            detail: "Информация и проверки",
            fullDetail: "Информация о телевизоре и все проверки в одном месте",
            action: "section",
            sectionId: "system"
        }
    ];
};

/**
 * Renders the top readiness indicator and all Home cards.
 */
Main.renderAll = function () {
    var version = document.getElementById("version");
    var systemStatus = document.getElementById("system-status");

    if (systemStatus) {
        systemStatus.innerHTML = Main.escape(
            Main.mockMode ? "ПРОВЕРКА" :
                (Main.runtime ? "ТЕЛЕВИЗОР ГОТОВ" : "НЕТ ДАННЫХ"));
    }
    if (version && !Main.mockMode) {
        version.innerHTML = "SVYATOGOR TV OS";
    }

    Main.renderSection("sections-list", Main.cards);
    Main.renderClock();
    Main.updateSelection();
};

/**
 * Renders one card row into its target element.
 */
Main.renderSection = function (targetId, cards) {
    var target = document.getElementById(targetId);
    var content = targetId === "sections-list" ?
        document.getElementById("sections-content") : target;
    var html = "";
    var i;
    var card;

    if (!target) {
        return;
    }
    for (i = 0; i < cards.length; i += 1) {
        card = cards[i];
        html += "<div class=\"home-card" + (card.disabled ? " unavailable" : "") + "\">" +
            "<div class=\"card-icon\">" + Main.escape(card.icon) + "</div>" +
            "<div class=\"card-label\">" + Main.escape(card.label) + "</div>" +
            "<div class=\"card-detail\">" + Main.escape(card.detail) + "</div>" +
            "</div>";
    }
    if (Main.runtime && typeof Main.runtime.putHTML === "function") {
        Main.runtime.putHTML(content, html);
    } else {
        content.innerHTML = html;
    }
    if (targetId === "sections-list") {
        content.style.position = "relative";
        content.style.width = (cards.length * 175) + "px";
        content.style.left = (-Main.scrollOffset) + "px";
    }

    // Re-read elements after putHTML() so focus styling can be applied.
    for (i = 0; i < cards.length; i += 1) {
        cards[i].element = content.getElementsByClassName("home-card")[i] || null;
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
 * Updates the bottom status text. Messages stay in plain viewer language.
 */
Main.setStatus = function (message) {
    var status = document.getElementById("status");

    if (status) {
        status.innerHTML = Main.escape(message);
    }
};
