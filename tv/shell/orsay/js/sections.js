/*
 * Svyatogor TV OS - section screen controller.
 *
 * ES5 only. One controller serves all user-facing section pages. It only lists
 * existing screens and navigates to their existing pages; no tool
 * implementation is duplicated and no data is fabricated. Confirmed external
 * launchables from ExternalAppsProvider are shown as ordinary applications.
 * Runtime is initialized read-only with TV reads and TV control fail-closed;
 * Mock Mode and section screens never reach TV APIs unless a device-confirmed
 * external app is activated by ENTER.
 *
 * The System section is the single place for device information, diagnostics,
 * network checks, sources, channels, applications, media tools and the Runtime
 * log. There is no separate Diagnostics user section.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var Sections = {
    key: "",
    config: null,
    widgetAPI: null,
    tvKey: null,
    runtime: null,
    externalProvider: null,
    mockMode: false,
    tools: [],
    groupIndex: 0,
    selectedIndex: 0,
    scrollOffset: 0,
    previousDocumentHandler: null
};

Sections.CONFIG = {
    applications: {
        title: "Приложения",
        eyebrow: "ПРИЛОЖЕНИЯ",
        description: "Приложения телевизора с подтверждённым запуском и разделы Svyatogor.",
        tools: []
    },
    usbmusic: {
        title: "Музыка с USB",
        eyebrow: "МУЗЫКА · USB",
        description: "Папки и MP3 с флешки через штатный выбор USB.",
        tools: [
            {id: "usbmusic-player", name: "Моя музыка",
             description: "Папки, композиции и воспроизведение через динамики телевизора",
             entry: "usb-music.html", status: "ОТКРЫТЬ"},
            {id: "usbmusic-native-probe", name: "Нативный Player API",
             description: "Проверка пути из USB picker и вызовов Player без HTML5 Audio",
             entry: "usb-native-player.html", status: "ЭКСПЕРИМЕНТ"},
            {id: "music-player", name: "Svyatogor Music Player",
             description: "Библиотека USB, очередь и воспроизведение через Native Player",
             entry: "music-player.html", status: "ОТКРЫТЬ"},
        ]
    },
    vkmusic: {
        title: "VK Music",
        eyebrow: "VK MUSIC · STAGE 0",
        description: "Проверка официальных ограничений и совместимости аудио.",
        tools: [
            {id: "vkmusic-status", name: "Stage 0 статус",
             description: "Официальный каталог ВКонтакте недоступен стороннему приложению",
             entry: "vk-music.html", status: "ОТКРЫТЬ"},
            {id: "vkmusic-audio", name: "Тест аудио",
             description: "WAV / MP3 / AAC: локальные тоны, не музыка ВКонтакте",
             entry: "audio-test.html", status: "ПРОВЕРКА"}
        ]
    },
    media: {
        title: "Медиа",
        eyebrow: "МЕДИА",
        description: "Здесь появятся фото и видео, когда просмотр будет доступен.",
        tools: [
            {id: "media-unavailable", name: "Фото и видео",
             description: "Просмотр медиа пока не доступен на этом телевизоре",
             status: "ПОКА НЕДОСТУПНО", disabled: true, action: "disabled"}
        ]
    },
    system: {
        title: "Система",
        eyebrow: "СИСТЕМА",
        description: "Вся информация о телевизоре и все проверки собраны здесь.",
        groups: [
            {
                name: "О телевизоре",
                items: [
                    {id: "identity", name: "Информация о телевизоре",
                     description: "Модель, прошивка и основные сведения",
                     entry: "system.html", status: "ОТКРЫТЬ"},
                    {id: "identity-model", name: "Модель и прошивка",
                     description: "Данные устройства из системного экрана",
                     entry: "system.html", status: "ОТКРЫТЬ"},
                    {id: "identity-region", name: "Регион, язык и время",
                     description: "Настройки языка, региона и часового пояса",
                     entry: "system.html", status: "ОТКРЫТЬ"}
                ]
            },
            {
                name: "Состояние",
                items: [
                    {id: "state", name: "Состояние системы",
                     description: "Работа приложений и общая готовность",
                     entry: "diagnostics.html", status: "ОТКРЫТЬ"},
                    {id: "capabilities", name: "Доступные возможности",
                     description: "Список доступных системных API",
                     entry: "diagnostics.html", status: "ОТКРЫТЬ"},
                    {id: "contentsmgr-devices", name: "Перечисление USB-устройств",
                     description: "ContentsMgr: устройства, разделы и точки монтирования",
                     entry: "contentsmgr-devices.html", status: "ОТКРЫТЬ"},
                    {id: "contentsmgr-media", name: "USB Media Browser",
                     description: "ContentsMgr: каталог /dtv/usb/sda, метаданные и Native Player",
                     entry: "contentsmgr-media.html", status: "ОТКРЫТЬ"},
                    {id: "file-read-diagnostics", name: "Диагностика чтения файлов",
                     description: "Изолированные проверки WebKit, XHR и FileSystem",
                     entry: "file-read-diagnostics.html", status: "ДИАГНОСТИКА"},
                    {id: "filesystem-reachability", name: "FileSystem Widget Probe",
                     description: "Read-only доступ обычного Widget к FileSystem и USB",
                     entry: "filesystem-reachability.html", status: "READ-ONLY"},
                    {id: "player-api-discovery", name: "Player API Discovery",
                     description: "Безопасная инспекция регистрации Player API без воспроизведения",
                     entry: "player-api-discovery.html", status: "ОТКРЫТЬ"},
                    {id: "native", name: "Данные телевизора",
                     description: "Документированные системные чтения",
                     entry: "native-read.html", status: "ПРОВЕРКА"}
                ]
            },
            {
                name: "Сеть и каналы",
                items: [
                    {id: "network", name: "Проверка сети",
                     description: "Доступные телевизионные сервисы",
                     entry: "soap-read.html", status: "ПРОВЕРКА"},
                    {id: "channels", name: "Сведения о каналах",
                     description: "Информация о каналах, если она доступна",
                     entry: "system.html", status: "ОТКРЫТЬ"}
                ]
            },
            {
                name: "Источники и управление",
                items: [
                    {id: "sources", name: "Источник сигнала",
                     description: "Текущий вход и список источников",
                     entry: "sources.html", status: "ОТКРЫТЬ"},
                    {id: "control", name: "Локальное управление",
                     description: "Проверка команд без воздействия на телевизор",
                     entry: "control.html", status: "ПРОВЕРКА"}
                ]
            },
            {
                name: "Приложения и медиа",
                items: [
                    {id: "apps", name: "Список приложений",
                     description: "Приложения и возможности телевизора",
                     entry: "apps.html", status: "ОТКРЫТЬ"},
                    {id: "runtime-apps", name: "Внутренние приложения",
                     description: "Приложения Svyatogor и их состояние",
                     entry: "runtime-apps.html", status: "ОТКРЫТЬ"},
                    {id: "system-apps", name: "Возможности телевизора",
                     description: "Поиск доступных приложений и медиа API",
                     entry: "system-apps.html", status: "ПРОВЕРКА"},
                    {id: "photo", name: "Просмотр фото",
                     description: "Ручная проверка просмотра изображений",
                     entry: "system-imageviewer.html", status: "ПРОВЕРКА"}
                ]
            },
            {
                name: "Журнал",
                items: [
                    {id: "log", name: "Ошибки и журнал",
                     description: "Технические сведения Runtime и ошибки",
                     entry: "diagnostics.html", status: "ОТКРЫТЬ"}
                ]
            }
        ]
    }
};

Sections.onLoad = function (key) {
    var requestedKey;

    try {
        Sections.widgetAPI = new Common.API.Widget();
        Sections.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        Sections.widgetAPI = null;
        Sections.tvKey = null;
    }

    Sections.mockMode = Sections.detectMockMode();
    requestedKey = SvyatogorNavigation.isSection(key) ? key : "applications";
    if (!Sections.CONFIG[requestedKey]) {
        // Legacy section-diagnostics.html / section-control.html bookmarks are
        // folded into the single System section instead of showing old tools.
        window.location.replace(SvyatogorNavigation.sectionUrl("system", Sections.mockMode));
        return;
    }
    Sections.key = requestedKey;
    Sections.config = Sections.CONFIG[Sections.key];
    Sections.groupIndex = Number(SvyatogorNavigation.getQuery("group")) || 0;
    Sections.selectedIndex = Number(SvyatogorNavigation.getQuery("item")) || 0;
    if (Sections.key !== "system") {
        Sections.groupIndex = 0;
    }
    if (Sections.mockMode) {
        Sections.enableMockChrome();
    }
    if (Sections.key === "applications" && document.body &&
            document.body.className.indexOf("applications-section") === -1) {
        document.body.className = document.body.className ?
            document.body.className + " applications-section" : "applications-section";
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        Sections.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.1050",
            notifyWidgetReady: false,
            inputTarget: Sections.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: true
        });
        Sections.runtime.on("input:key", Sections.onKey);
    }

    Sections.tools = Sections.config.tools ? Sections.config.tools.slice(0) : [];
    if (Sections.key === "applications") {
        Sections.addExternalLaunchables();
        Sections.addRuntimeApps();
    }
    Sections.render();
    Sections.ensureSelectedVisible();
    Sections.focusInput();

    if (Sections.mockMode) {
        Sections.installMockKeys();
        Sections.setStatus("ПРОВЕРКА ИНТЕРФЕЙСА");
    } else {
        Sections.setStatus("ВЫБЕРИТЕ ДЕЙСТВИЕ");
    }
};

/**
 * Adds only applications confirmed by a physical device test. The provider
 * filters its own scenarios by confirmedOnDevice, so no untested app id is
 * ever shown as available. Full metadata is kept on the card for status and
 * diagnostic rendering; no field here claims that an inventory was found.
 */
Sections.addExternalLaunchables = function () {
    var provider;
    var applications;
    var additions;
    var app;
    var i;

    provider = Svyatogor.Runtime ? Svyatogor.Runtime.ExternalAppsProvider : null;
    Sections.externalProvider = provider && typeof provider.getApplications === "function" ?
        provider : null;
    if (!Sections.externalProvider) {
        return;
    }

    applications = Sections.externalProvider.getApplications();
    additions = [];
    for (i = 0; i < applications.length; i += 1) {
        app = applications[i];
        additions.push({
            id: "external-" + app.id,
            name: app.name,
            description: app.description,
            externalId: app.id,
            appId: app.appId,
            launchable: app.launchable,
            confirmedOnDevice: app.confirmedOnDevice,
            launchMethod: app.launchMethod,
            status: app.status,
            source: app.source,
            kind: "external",
            action: "external"
        });
    }
    Sections.tools = additions.concat(Sections.tools);
};

/**
 * Adds the viewer-facing applications registered in the existing Application
 * Runtime. The internal Diagnostics descriptor is deliberately filtered out:
 * it remains reachable from the System section, not as a user application.
 */
Sections.addRuntimeApps = function () {
    var application = Sections.runtime && Sections.runtime.application;
    var snapshot;
    var labelMap = {home: "Svyatogor", system: "Система", "vk-music": "VK Music",
        "usb-music": "USB Музыка", "music-player": "Svyatogor Music Player"};
    var descriptionMap = {
        home: "Главный экран Svyatogor",
        system: "Информация и проверки телевизора",
        "vk-music": "Stage 0: ограничения каталога и тест звука",
        "usb-music": "Папки и MP3 с флешки через штатный выбор USB",
        "music-player": "USB-библиотека, очередь и Native Player без HTML5 Audio"
    };
    var additions = [];
    var app;
    var i;

    if (!application || typeof application.getSnapshot !== "function") {
        return;
    }
    snapshot = application.getSnapshot();
    for (i = 0; i < snapshot.apps.length; i += 1) {
        app = snapshot.apps[i];
        if (app.id === "diagnostics") {
            continue;
        }
        additions.push({
            id: "runtime-" + app.id,
            name: labelMap[app.id] || app.name,
            description: descriptionMap[app.id] || app.description,
            entry: app.entry,
            appId: app.id,
            launchable: true,
            confirmedOnDevice: false,
            launchMethod: "SvyatogorNavigation.toolUrl(entry, fromSection, mockMode)",
            status: "INTERNAL_SVYATOGOR_APP",
            source: "js/runtime/svyatogor-apps.js",
            kind: "internal",
            action: "runtimeApp",
            runtimeStatus: "ДОСТУПНО"
        });
    }
    Sections.tools = Sections.tools.concat(additions);
};

Sections.detectMockMode = function () {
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

Sections.enableMockChrome = function () {
    var body = document.body;
    var version = document.getElementById("version");
    var banner = document.getElementById("mock-banner");
    var hint = document.getElementById("section-keyhint");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (version) {
        version.innerHTML = "ПРОВЕРКА";
    }
    if (banner) {
        banner.style.display = "block";
    }
    if (hint) {
        hint.innerHTML = "◀ ▶ РАЗДЕЛ · ▲ ▼ ВЫБОР · ENTER · RETURN · EXIT";
    }
};

Sections.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

Sections.installMockKeys = function () {
    var self = this;
    var map = {
        "37": 37, "38": 38, "39": 39, "40": 40,
        "13": 13, "27": 46, "8": 8
    };

    Sections.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = Sections.previousDocumentHandler;

        if (!tvCode || !Sections.runtime || !Sections.runtime.input) {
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

Sections.normalizeKeyName = function (name) {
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

Sections.onKey = function (record) {
    var key = Sections.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        Sections.select(-1);
    } else if (key === "KEY_DOWN") {
        Sections.select(1);
    } else if (key === "KEY_LEFT") {
        if (Sections.key === "system") {
            Sections.switchGroup(-1);
        } else {
            Sections.openRelativeSection(-1);
        }
    } else if (key === "KEY_RIGHT") {
        if (Sections.key === "system") {
            Sections.switchGroup(1);
        } else {
            Sections.openRelativeSection(1);
        }
    } else if (key === "KEY_ENTER") {
        Sections.openSelected();
    } else if (key === "KEY_RETURN") {
        window.location.href = SvyatogorNavigation.homeUrl(
            Sections.mockMode, Sections.key);
    } else if (key === "KEY_EXIT") {
        Sections.requestExit();
    }
};

Sections.requestExit = function () {
    var sent = false;
    if (Sections.widgetAPI && typeof Sections.widgetAPI.sendExitEvent === "function") {
        try {
            Sections.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    Sections.setStatus(sent ? "ВЫХОД" :
        (Sections.mockMode ? "ВЫХОД В РЕЖИМЕ ПРОВЕРКИ" : "ВЫХОД НЕДОСТУПЕН"));
};

Sections.select = function (direction) {
    var count = Sections.currentTools().length;

    if (!count) { return; }
    Sections.selectedIndex += direction;
    while (Sections.selectedIndex < 0) { Sections.selectedIndex += count; }
    while (Sections.selectedIndex >= count) { Sections.selectedIndex -= count; }
    Sections.render();
    Sections.ensureSelectedVisible();
};

Sections.switchGroup = function (direction) {
    var groups = Sections.config.groups || [];
    var count = groups.length;

    if (!count) { return; }
    Sections.groupIndex += direction;
    while (Sections.groupIndex < 0) { Sections.groupIndex += count; }
    while (Sections.groupIndex >= count) { Sections.groupIndex -= count; }
    Sections.selectedIndex = 0;
    Sections.scrollOffset = 0;
    Sections.render();
    Sections.ensureSelectedVisible();
};

Sections.currentTools = function () {
    var groups;

    if (Sections.key !== "system") {
        return Sections.tools;
    }
    groups = Sections.config.groups || [];
    if (!groups[Sections.groupIndex]) {
        Sections.groupIndex = 0;
        Sections.selectedIndex = 0;
    }
    if (!groups[Sections.groupIndex]) {
        return [];
    }
    if (Sections.selectedIndex >= (groups[Sections.groupIndex].items || []).length) {
        Sections.selectedIndex = 0;
    }
    return groups[Sections.groupIndex].items || [];
};

Sections.openRelativeSection = function (direction) {
    var key = SvyatogorNavigation.relativeSection(Sections.key, direction);
    if (key) {
        window.location.href = SvyatogorNavigation.sectionUrl(key, Sections.mockMode);
    }
};

Sections.openSelected = function () {
    var tool = Sections.currentTools()[Sections.selectedIndex];

    if (!tool) {
        Sections.setStatus("ДЕЙСТВИЕ НЕДОСТУПНО");
        return;
    }
    if (tool.disabled || tool.action === "disabled") {
        Sections.setStatus("ЭТА ВОЗМОЖНОСТЬ ПОКА НЕДОСТУПНА");
        return;
    }
    if (tool.externalId) {
        if (tool.launchable !== true || tool.confirmedOnDevice !== true) {
            Sections.setStatus("НЕПОДТВЕРЖДЁННОЕ ПРИЛОЖЕНИЕ НЕ ЗАПУСКАЕТСЯ");
            return;
        }
        Sections.launchExternal(tool);
        return;
    }
    if (tool.action === "runtimeApp") {
        Sections.openRuntimeApp(tool);
        return;
    }
    if (!tool.entry) {
        Sections.setStatus("ДЕЙСТВИЕ НЕДОСТУПНО");
        return;
    }
    Sections.lastFocus = {
        group: Sections.groupIndex,
        item: Sections.selectedIndex
    };
    window.location.href = SvyatogorNavigation.toolUrl(
        tool.entry, Sections.key, Sections.mockMode) +
        (Sections.key === "system" ?
            "&group=" + Sections.groupIndex + "&item=" + Sections.selectedIndex : "");
};

Sections.openRuntimeApp = function (tool) {
    var application = Sections.runtime && Sections.runtime.application;
    var result;
    var url;

    if (application && typeof application.launch === "function") {
        result = application.launch(tool.appId, {source: "applications"});
        if (result && result.status === "ALREADY_RUNNING" &&
                typeof application.switchTo === "function") {
            result = application.switchTo(tool.appId, {source: "applications"});
        }
    }
    url = String(tool.entry || "index.html");
    if (url.indexOf("index.html") === 0) {
        url = SvyatogorNavigation.homeUrl(Sections.mockMode, "applications");
    } else {
        url = SvyatogorNavigation.toolUrl(url, "applications", Sections.mockMode);
    }
    Sections.setStatus("ОТКРЫВАЕМ: " + tool.name.toUpperCase());
    window.location.href = url;
};

Sections.launchExternal = function (tool) {
    var result;

    if (tool.launchable !== true || tool.confirmedOnDevice !== true) {
        Sections.setStatus("НЕПОДТВЕРЖДЁННОЕ ПРИЛОЖЕНИЕ НЕ ЗАПУСКАЕТСЯ");
        return;
    }
    if (Sections.mockMode || !Sections.externalProvider ||
            typeof Sections.externalProvider.launch !== "function") {
        Sections.setStatus("В РЕЖИМЕ ПРОВЕРКИ ПРИЛОЖЕНИЕ НЕ ЗАПУСКАЕТСЯ");
        return;
    }

    result = Sections.externalProvider.launch(tool.externalId, {
        confirmed: true,
        mockMode: Sections.mockMode
    });
    Sections.lastExternalLaunch = result;

    if (result.status === "CALL_ACCEPTED") {
        Sections.setStatus("ЗАПУСК ЗАПРОШЕН · ВЕРНИТЕСЬ К SVYATOGOR ПОСЛЕ ЗАКРЫТИЯ");
    } else if (result.reason === "METHOD_ABSENT" ||
            result.reason === "COMMON_API_WIDGET_UNAVAILABLE") {
        Sections.setStatus("МЕТОД ЗАПУСКА НЕДОСТУПЕН");
    } else if (result.status === "ERROR") {
        Sections.setStatus("НЕ УДАЛОСЬ ОТКРЫТЬ ПРИЛОЖЕНИЕ");
    } else {
        Sections.setStatus("ПРИЛОЖЕНИЕ НЕДОСТУПНО");
    }
};

Sections.getStatus = function (tool) {
    var availability;
    var statusMap = {
        READY: "ДОСТУПНО · ENTER",
        "MOCK · NO CALL": "ПРОВЕРКА · ЗАПУСК ЗАБЛОКИРОВАН",
        "API UNAVAILABLE": "НЕДОСТУПНО · НЕТ API",
        "METHOD UNAVAILABLE": "НЕДОСТУПНО · МЕТОДА НЕТ",
        UNKNOWN_APPLICATION: "НЕДОСТУПНО · НЕИЗВЕСТНО",
        UNCONFIRMED_APPLICATION: "НЕ ПОДТВЕРЖДЕНО",
        ERROR: "ОШИБКА ПРОВЕРКИ"
    };

    if (tool.externalId && Sections.externalProvider &&
            typeof Sections.externalProvider.getAvailability === "function") {
        availability = Sections.externalProvider.getAvailability(
            tool.externalId, Sections.mockMode);
        if (statusMap[availability.status]) {
            return statusMap[availability.status];
        }
        return availability.available ? "ДОСТУПНО · ENTER" : "НЕДОСТУПНО";
    }
    if (tool.kind === "internal") {
        return "ВНУТРЕННЕЕ · ОТКРЫТЬ";
    }
    return tool.status || "";
};

Sections.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

Sections.render = function () {
    var title = document.getElementById("section-title");
    var eyebrow = document.getElementById("section-eyebrow");
    var description = document.getElementById("section-description");

    if (title) { title.innerHTML = Sections.escape(Sections.config.title); }
    if (eyebrow) { eyebrow.innerHTML = Sections.escape(Sections.config.eyebrow); }
    if (description) { description.innerHTML = Sections.escape(Sections.config.description); }

    if (Sections.key === "system") {
        Sections.renderSystem();
    } else {
        Sections.renderTools();
    }
    if (Sections.key === "applications") {
        Sections.renderDiscoveryNote();
    }
};

/**
 * Explains the honest discovery boundary below the application cards. It is a
 * status note, not an application card: no unverified app is presented as
 * installed or launchable.
 */
Sections.renderDiscoveryNote = function () {
    var note = document.getElementById("applications-note");
    var apps = Sections.runtime && Sections.runtime.apps;
    var discovery = apps && typeof apps.getDiscoveryStatus === "function" ?
        apps.getDiscoveryStatus() : null;
    var text;

    if (!note) {
        return;
    }
    text = Sections.mockMode ?
        "ПРОВЕРКА ИНТЕРФЕЙСА · РЕАЛЬНЫЕ API НЕ ВЫЗЫВАЮТСЯ · ЗАПУСК ЗАБЛОКИРОВАН" :
        "ПОЛНЫЙ СПИСОК УСТАНОВЛЕННЫХ ПРИЛОЖЕНИЙ НЕДОСТУПЕН · " +
        "ПОКАЗАНЫ ТОЛЬКО ПОДТВЕРЖДЁННЫЕ ПРИЛОЖЕНИЯ";
    if (discovery && discovery.confirmedCount === 0) {
        text = "ПОДТВЕРЖДЁННЫХ ПРИЛОЖЕНИЙ НЕ НАЙДЕНО · Список установленных " +
            "приложений прошивка не предоставляет";
    }
    note.innerHTML = Sections.escape(text);
};

Sections.renderTools = function () {
    var list = document.getElementById("section-tools");
    var html = "";
    var tools = Sections.currentTools();
    var i;
    var tool;

    if (!list) { return; }
    if (Sections.key === "applications") {
        Sections.renderApplicationCards(list, tools);
        return;
    }
    for (i = 0; i < tools.length; i += 1) {
        tool = tools[i];
        html += '<div class="section-tool' +
            (i === Sections.selectedIndex ? ' focused' : '') +
            (tool.disabled ? ' unavailable' : '') + '">' +
            '<div class="section-tool-name">' + Sections.escape(tool.name) + '</div>' +
            '<div class="section-tool-description">' +
            Sections.escape(tool.description) + '</div>' +
            '<div class="section-tool-status">' +
            Sections.escape(Sections.getStatus(tool)) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

/**
 * Renders Applications as remote-controlled cards. External TV apps are shown
 * only when confirmedOnDevice is true; internal Svyatogor screens use a
 * separate visual class and are never presented as installed TV widgets.
 */
Sections.renderApplicationCards = function (list, tools) {
    var html = "";
    var i;
    var tool;
    var kindLabel;
    var launchLabel;
    var stateClass;

    for (i = 0; i < tools.length; i += 1) {
        tool = tools[i];
        if (tool.kind === "internal") {
            kindLabel = "SVYATOGOR";
            launchLabel = "ENTER · ОТКРЫТЬ";
            stateClass = "app-internal";
        } else if (tool.launchable === true && tool.confirmedOnDevice === true) {
            kindLabel = "ПРИЛОЖЕНИЕ ТЕЛЕВИЗОРА";
            launchLabel = "ENTER · ЗАПУСК";
            stateClass = "app-launchable";
        } else {
            kindLabel = "НЕ ПОДТВЕРЖДЕНО";
            launchLabel = "ЗАПУСК НЕДОСТУПЕН";
            stateClass = "app-unconfirmed";
        }

        html += '<div class="section-tool app-card ' + stateClass +
            (i === Sections.selectedIndex ? ' focused' : '') + '">' +
            '<div class="app-card-type">' + Sections.escape(kindLabel) + '</div>' +
            '<div class="section-tool-name">' + Sections.escape(tool.name) + '</div>' +
            '<div class="section-tool-description">' +
            Sections.escape(tool.description) + '</div>' +
            '<div class="app-card-launch">' + Sections.escape(launchLabel) + '</div>' +
            '<div class="section-tool-status">' +
            Sections.escape(Sections.getStatus(tool)) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

Sections.ensureSelectedVisible = function () {
    var viewport = document.getElementById("section-tools");
    var item = viewport && viewport.getElementsByClassName("section-tool")[Sections.selectedIndex];
    var maxOffset;
    var itemTop;
    var itemBottom;

    if (!viewport || !item || Sections.key !== "system") { return; }
    itemTop = item.offsetTop;
    itemBottom = itemTop + item.offsetHeight;
    maxOffset = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    if (itemTop < Sections.scrollOffset) { Sections.scrollOffset = itemTop; }
    else if (itemBottom > Sections.scrollOffset + viewport.clientHeight) {
        Sections.scrollOffset = itemBottom - viewport.clientHeight;
    }
    if (Sections.scrollOffset < 0) { Sections.scrollOffset = 0; }
    if (Sections.scrollOffset > maxOffset) { Sections.scrollOffset = maxOffset; }
    viewport.style.top = (-Sections.scrollOffset) + "px";
};

Sections.renderSystem = function () {
    var groupList = document.getElementById("system-groups");
    var itemList = document.getElementById("section-tools");
    var groups = Sections.config.groups || [];
    var tools = Sections.currentTools();
    var html = "";
    var i;

    if (groupList) {
        for (i = 0; i < groups.length; i += 1) {
            html += '<div class="system-group' +
                (i === Sections.groupIndex ? ' focused' : '') + '">' +
                Sections.escape(groups[i].name) + '</div>';
        }
        groupList.innerHTML = html;
    }

    html = "";
    if (!itemList) { return; }
    for (i = 0; i < tools.length; i += 1) {
        html += '<div class="section-tool' +
            (i === Sections.selectedIndex ? ' focused' : '') + '">' +
            '<div class="section-tool-name">' + Sections.escape(tools[i].name) + '</div>' +
            '<div class="section-tool-description">' +
            Sections.escape(tools[i].description) + '</div>' +
            '<div class="section-tool-status">' +
            Sections.escape(Sections.getStatus(tools[i])) + '</div>' +
            '</div>';
    }
    itemList.innerHTML = html;
};

Sections.setStatus = function (text) {
    var element = document.getElementById("status");
    if (element) { element.innerHTML = Sections.escape(text); }
};
