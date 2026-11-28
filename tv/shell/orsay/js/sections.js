/*
 * Svyatogor TV OS - section hub controller.
 *
 * ES5 only. One controller serves all section pages. It only lists existing
 * tools and navigates to their existing pages; no tool implementation is
 * duplicated and no data is fabricated. Confirmed external launchables from
 * ExternalAppsProvider are shown as ordinary applications tools. Runtime is
 * initialized read-only with controlMock always true, so Mock Mode and section
 * hubs never reach TV APIs unless a device-confirmed external app is activated.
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
    selectedIndex: 0,
    previousDocumentHandler: null
};

Sections.CONFIG = {
    diagnostics: {
        title: "Диагностика",
        eyebrow: "READ-ONLY INSPECTION",
        description: "Инструменты просмотра состояния Runtime, доступных API и результатов ручных проверок.",
        tools: [
            {id: "runtime", name: "Diagnostics", description: "Состояние Runtime, API, события и ошибки",
             entry: "diagnostics.html", status: "READY"},
            {id: "soap", name: "SOAP Read", description: "Ручная read-only проверка GetVolume/GetMute",
             entry: "soap-read.html", status: "MANUAL"},
            {id: "native", name: "Native Read", description: "Документированные webapis.tv.info чтения",
             entry: "native-read.html", status: "READ-ONLY"},
            {id: "system", name: "System Diagnostics", description: "Идентичность устройства и состояние каналов",
             entry: "system.html", status: "LIVE / MOCK"}
        ]
    },
    system: {
        title: "Система",
        eyebrow: "DEVICE IDENTITY",
        description: "Подтверждённые системные данные, реестр API и параметры отображения.",
        tools: [
            {id: "identity", name: "System Information", description: "Model, Product, Firmware, Country и Time Zone",
             entry: "system.html", status: "LIVE / MOCK"},
            {id: "registry", name: "API Registry", description: "Доступность Samsung Common API и Runtime API",
             entry: "diagnostics.html", status: "RUNTIME"},
            {id: "viewport", name: "Viewport", description: "Разрешение виджета и диагностика отображения",
             entry: "diagnostics.html", status: "RUNTIME"}
        ]
    },
    control: {
        title: "Управление",
        eyebrow: "LOCAL CONTROL LAB",
        description: "Инструменты управления остаются локальными: реальные телевизионные команды заблокированы по умолчанию.",
        tools: [
            {id: "control", name: "Control", description: "Локальная лаборатория управления и журнал команд",
             entry: "control.html", status: "MOCK BY DEFAULT"},
            {id: "sources", name: "Sources", description: "Только чтение списка источников и текущего входа",
             entry: "sources.html", status: "READ-ONLY"}
        ]
    },
    applications: {
        title: "Приложения",
        eyebrow: "SVYATOGOR APP LAYER",
        description: "Каталог Orsay, внутренний реестр и жизненный цикл приложений Svyatogor.",
        tools: [
            {id: "catalog", name: "Apps Manager", description: "Честный каталог установленных Orsay-виджетов",
             entry: "apps.html", status: "UNSUPPORTED"},
            {id: "runtime", name: "Application Runtime", description: "Реестр, статусы и события жизненного цикла",
             entry: "runtime-apps.html", status: "RUNTIME"},
            {id: "registered", name: "Registered Apps", description: "Список зарегистрированных внутренних приложений",
             entry: "runtime-apps.html", status: "DYNAMIC"},
            {id: "active", name: "Active Application", description: "Текущее активное приложение и его состояние",
             entry: "runtime-apps.html", status: "DYNAMIC"},
            {id: "external", name: "External Apps Research", description: "Диагностика Orsay Widget API и подготовка ручного теста",
             entry: "external-apps.html", status: "RESEARCH"},
            {id: "system-apps", name: "System Apps & Media", description: "Поиск реальных appID и read-only проверка нативных медиа API",
             entry: "system-apps.html", status: "DISCOVERY"}
        ]
    },
    media: {
        title: "Мультимедиа",
        eyebrow: "RUNTIME API",
        description: "Media Manager доступен как Runtime API. Отдельного пользовательского интерфейса для него нет.",
        tools: [
            {id: "manager", name: "Media Manager", description: "Возможности медиа-модуля видны в Diagnostics",
             entry: "diagnostics.html", status: "RUNTIME API"}
        ]
    }
};

Sections.onLoad = function (key) {
    try {
        Sections.widgetAPI = new Common.API.Widget();
        Sections.tvKey = new Common.API.TVKeyValue();
    } catch (error) {
        Sections.widgetAPI = null;
        Sections.tvKey = null;
    }

    Sections.key = SvyatogorNavigation.isSection(key) ? key : "diagnostics";
    Sections.config = Sections.CONFIG[Sections.key];
    Sections.mockMode = Sections.detectMockMode();
    if (Sections.mockMode) {
        Sections.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        Sections.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.10.2-system-apps",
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

    Sections.tools = Sections.config.tools.slice(0);
    Sections.addExternalLaunchables();
    Sections.render();
    Sections.focusInput();

    if (Sections.mockMode) {
        Sections.installMockKeys();
        Sections.setStatus("SECTION MOCK · NO TV API");
    } else {
        Sections.setStatus(Sections.config.title.toUpperCase() + " READY");
    }
};

Sections.addExternalLaunchables = function () {
    var provider;
    var launchables;
    var additions;
    var i;

    if (Sections.key !== "applications") {
        return;
    }
    provider = Svyatogor.Runtime ? Svyatogor.Runtime.ExternalAppsProvider : null;
    Sections.externalProvider = provider && typeof provider.getLaunchables === "function" ?
        provider : null;
    if (!Sections.externalProvider) {
        return;
    }

    launchables = Sections.externalProvider.getLaunchables();
    additions = [];
    for (i = 0; i < launchables.length; i += 1) {
        additions.push({
            id: "external-" + launchables[i].id,
            name: launchables[i].name,
            description: launchables[i].description,
            externalId: launchables[i].id,
            status: "READY"
        });
    }
    Sections.tools = additions.concat(Sections.tools);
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
    if (version) { version.innerHTML = "MOCK MODE · NO TV API"; }
    if (banner) { banner.style.display = "block"; }
    if (hint) {
        hint.innerHTML = "MOCK: ↑↓ · ENTER · ESC · BACKSPACE";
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
        Sections.openRelativeSection(-1);
    } else if (key === "KEY_RIGHT") {
        Sections.openRelativeSection(1);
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
    Sections.setStatus(sent ? "EXIT REQUESTED" :
        (Sections.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
};

Sections.select = function (direction) {
    var count = Sections.tools.length;
    if (!count) { return; }
    Sections.selectedIndex += direction;
    while (Sections.selectedIndex < 0) { Sections.selectedIndex += count; }
    while (Sections.selectedIndex >= count) { Sections.selectedIndex -= count; }
    Sections.render();
};

Sections.openRelativeSection = function (direction) {
    var key = SvyatogorNavigation.relativeSection(Sections.key, direction);
    if (key) {
        window.location.href = SvyatogorNavigation.sectionUrl(key, Sections.mockMode);
    }
};

Sections.openSelected = function () {
    var tool = Sections.tools[Sections.selectedIndex];

    if (!tool) {
        Sections.setStatus("NO DEDICATED SCREEN");
        return;
    }
    if (tool.externalId) {
        Sections.launchExternal(tool);
        return;
    }
    if (!tool.entry) {
        Sections.setStatus("NO DEDICATED SCREEN");
        return;
    }
    window.location.href = SvyatogorNavigation.toolUrl(
        tool.entry, Sections.key, Sections.mockMode);
};

Sections.launchExternal = function (tool) {
    var result;

    if (Sections.mockMode || !Sections.externalProvider ||
            typeof Sections.externalProvider.launch !== "function") {
        Sections.setStatus("MOCK · EXTERNAL LAUNCH BLOCKED");
        return;
    }

    result = Sections.externalProvider.launch(tool.externalId, {
        confirmed: true,
        mockMode: Sections.mockMode
    });
    Sections.lastExternalLaunch = result;

    if (result.status === "CALL_ACCEPTED") {
        Sections.setStatus(tool.name.toUpperCase() + " · LAUNCH REQUESTED");
    } else if (result.status === "ERROR") {
        Sections.setStatus("ERROR · " + result.reason);
    } else {
        Sections.setStatus(result.status + " · " + result.reason);
    }
};

Sections.getStatus = function (tool) {
    var snapshot;
    var active;
    var availability;

    if (tool.externalId && Sections.externalProvider &&
            typeof Sections.externalProvider.getAvailability === "function") {
        availability = Sections.externalProvider.getAvailability(
            tool.externalId, Sections.mockMode);
        return availability.status;
    }
    if (tool.id === "registered" || tool.id === "active") {
        if (!Sections.runtime || !Sections.runtime.application) {
            return "UNAVAILABLE";
        }
        snapshot = Sections.runtime.application.getSnapshot();
        if (tool.id === "registered") {
            return snapshot.apps.length + " ЗАРЕГИСТРИРОВАНО";
        }
        active = snapshot.active;
        return active ? active.name + " · " + active.state : "НЕТ АКТИВНОГО";
    }
    return tool.status;
};

Sections.escape = function (value) {
    var text = String(typeof value === "undefined" || value === null ? "" : value);
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

Sections.render = function () {
    var list = document.getElementById("section-tools");
    var title = document.getElementById("section-title");
    var eyebrow = document.getElementById("section-eyebrow");
    var description = document.getElementById("section-description");
    var html = "";
    var i;
    var tool;

    if (title) { title.innerHTML = Sections.escape(Sections.config.title); }
    if (eyebrow) { eyebrow.innerHTML = Sections.escape(Sections.config.eyebrow); }
    if (description) { description.innerHTML = Sections.escape(Sections.config.description); }
    if (!list) { return; }

    for (i = 0; i < Sections.tools.length; i += 1) {
        tool = Sections.tools[i];
        html += '<div class="section-tool' +
            (i === Sections.selectedIndex ? ' focused' : '') + '">' +
            '<div class="section-tool-name">' + Sections.escape(tool.name) + '</div>' +
            '<div class="section-tool-description">' +
            Sections.escape(tool.description) + '</div>' +
            '<div class="section-tool-status">' +
            Sections.escape(Sections.getStatus(tool)) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

Sections.setStatus = function (text) {
    var element = document.getElementById("status");
    if (element) { element.innerHTML = Sections.escape(text); }
};
