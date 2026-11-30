/*
 * Svyatogor TV OS - VK Music Stage 0 status screen.
 *
 * ES5 only. This is NOT a VK Music client. It reports the Stage 0 result and
 * exposes two explicit ENTER actions: companion health and the local audio
 * transport probe. It never calls a Samsung API in Mock Mode, never contacts
 * VK, never reads a token and never starts playback.
 */
var VkMusic = {
    widgetAPI: null,
    runtime: null,
    mockMode: false,
    rows: [],
    selectedIndex: 0,
    previousDocumentHandler: null
};

VkMusic.onLoad = function () {
    try {
        VkMusic.widgetAPI = new Common.API.Widget();
    } catch (error) {
        VkMusic.widgetAPI = null;
    }

    VkMusic.mockMode = VkMusic.detectMockMode();
    if (VkMusic.mockMode) {
        VkMusic.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        VkMusic.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.11.0-vkmusic-stage0",
            notifyWidgetReady: false,
            inputTarget: VkMusic.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: VkMusic.mockMode
        });
        VkMusic.runtime.on("input:key", VkMusic.onKey);
    }

    VkMusic.rows = [
        {id: "health", name: "Проверка Companion",
         detail: "ENTER · GET /api/health только для чтения; запрос к VK не отправляется",
         status: "ENTER", action: "health", disabled: false},
        {id: "audio", name: "Тест аудио",
         detail: "ENTER · локальные тоны WAV / MP3 / AAC",
         status: "ENTER", action: "audio", disabled: false},
        {id: "catalog", name: "Каталог ВКонтакте",
         detail: "Официальные audio.* методы недоступны стороннему приложению",
         status: "UNSUPPORTED", action: "disabled", disabled: true}
    ];

    VkMusic.render();
    VkMusic.focusInput();
    if (VkMusic.mockMode) {
        VkMusic.installMockKeys();
        VkMusic.setStatus("MOCK · VK И СЕТЕВЫЕ ВЫЗОВЫ ОТКЛЮЧЕНЫ");
    } else {
        VkMusic.focusInput();
        VkMusic.setStatus("STAGE 0 · КАТАЛОГ НЕДОСТУПЕН");
    }
};

VkMusic.detectMockMode = function () {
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

VkMusic.enableMockChrome = function () {
    var body = document.body;
    var banner = document.getElementById("mock-banner");
    var version = document.getElementById("version");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (banner) { banner.style.display = "block"; }
    if (version) { version.innerHTML = "MOCK · STAGE 0"; }
};

VkMusic.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

VkMusic.installMockKeys = function () {
    var self = this;
    var map = {
        "37": 37, "38": 38, "39": 39, "40": 40,
        "13": 13, "27": 46, "8": 8
    };

    VkMusic.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = VkMusic.previousDocumentHandler;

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

VkMusic.normalizeKeyName = function (name) {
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

VkMusic.onKey = function (record) {
    var key = VkMusic.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        VkMusic.select(-1);
    } else if (key === "KEY_DOWN") {
        VkMusic.select(1);
    } else if (key === "KEY_ENTER") {
        VkMusic.activate();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.sectionUrl("vkmusic", VkMusic.mockMode);
    } else if (key === "KEY_EXIT") {
        VkMusic.requestExit();
    }
};

VkMusic.requestExit = function () {
    var sent = false;
    if (VkMusic.widgetAPI && typeof VkMusic.widgetAPI.sendExitEvent === "function") {
        try {
            VkMusic.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    VkMusic.setStatus(sent ? "ВЫХОД" :
        (VkMusic.mockMode ? "ВЫХОД В РЕЖИМЕ ПРОВЕРКИ" : "ВЫХОД НЕДОСТУПЕН"));
};

VkMusic.select = function (direction) {
    var count = VkMusic.rows.length;
    if (!count) { return; }
    VkMusic.selectedIndex += direction;
    while (VkMusic.selectedIndex < 0) { VkMusic.selectedIndex += count; }
    while (VkMusic.selectedIndex >= count) { VkMusic.selectedIndex -= count; }
    VkMusic.render();
};

VkMusic.activate = function () {
    var row = VkMusic.rows[VkMusic.selectedIndex];
    var url;

    if (!row || row.disabled) { return; }
    if (row.action === "health") {
        if (!VkMusicService.isConfigured()) {
            VkMusic.setStatus("COMPANION НЕ НАСТРОЕН");
            return;
        }
        VkMusic.setStatus((VkMusic.mockMode ? "MOCK · " : "") +
            "ЗАПРОС К COMPANION · GET /api/health");
        VkMusicService.get("/api/health", null, function (result) {
            var prefix = VkMusic.mockMode ? "MOCK · " : "";
            if (result.ok && result.text.indexOf('"stage":"0"') !== -1) {
                VkMusic.setStatus(prefix + "COMPANION OK · STAGE 0 · VK НЕ ВЫЗЫВАЛСЯ");
            } else if (result.ok) {
                VkMusic.setStatus(prefix + "COMPANION OK · STAGE НЕ ПОДТВЕРЖДЁН");
            } else if (result.error === "COMPANION_NOT_CONFIGURED") {
                VkMusic.setStatus("COMPANION НЕ НАСТРОЕН");
            } else {
                VkMusic.setStatus(prefix + "ОШИБКА COMPANION · HTTP " + result.status);
            }
        });
        return;
    }
    if (row.action === "audio") {
        url = SvyatogorNavigation.toolUrl("audio-test.html", "vkmusic", VkMusic.mockMode);
        if (VkMusicService.isConfigured()) {
            url += "&companion=" + encodeURIComponent(VkMusicService.baseUrl());
        }
        window.location.href = url;
    }
};

VkMusic.escape = function (value) {
    return String(typeof value === "undefined" || value === null ? "" : value)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

VkMusic.render = function () {
    var target = document.getElementById("vk-music-rows");
    var html = "";
    var i;
    var row;

    if (!target) { return; }
    for (i = 0; i < VkMusic.rows.length; i += 1) {
        row = VkMusic.rows[i];
        html += '<div class="vk-row' + (i === VkMusic.selectedIndex ? ' focused' : '') +
            (row.disabled ? ' unavailable' : '') + '">' +
            '<div class="vk-row-name">' + VkMusic.escape(row.name) + '</div>' +
            '<div class="vk-row-detail">' + VkMusic.escape(row.detail) + '</div>' +
            '<div class="vk-row-status">' + VkMusic.escape(row.status) + '</div>' +
            '</div>';
    }
    target.innerHTML = html;
};

VkMusic.setStatus = function (text) {
    var status = document.getElementById("status");
    if (status) { status.innerHTML = VkMusic.escape(text); }
};
