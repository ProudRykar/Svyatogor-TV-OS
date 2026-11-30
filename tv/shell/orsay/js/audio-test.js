/*
 * Svyatogor TV OS - VK Music Stage 0 audio transport probe.
 *
 * ES5 only. This page plays locally generated, rights-cleared sine tones. It
 * is not a VK Music player and never represents a tone as a VK track. Playback
 * starts only after a deliberate ENTER or remote PLAY key. No network request
 * and no audio source is created on page load.
 */
var AudioTest = {
    widgetAPI: null,
    runtime: null,
    mockMode: false,
    audio: null,
    rows: [],
    selectedIndex: 0,
    currentTrack: -1,
    suppressEvents: false,
    previousDocumentHandler: null
};

AudioTest.onLoad = function () {
    var files = VkMusicService.config.audioFiles || [];
    var i;

    try {
        AudioTest.widgetAPI = new Common.API.Widget();
    } catch (error) {
        AudioTest.widgetAPI = null;
    }

    AudioTest.mockMode = AudioTest.detectMockMode();
    if (AudioTest.mockMode) {
        AudioTest.enableMockChrome();
    }

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        AudioTest.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.11.0-vkmusic-audio-stage0",
            notifyWidgetReady: false,
            inputTarget: AudioTest.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: AudioTest.mockMode
        });
        AudioTest.runtime.on("input:key", AudioTest.onKey);
    }

    AudioTest.audio = document.getElementById("audio-player");
    if (AudioTest.audio) {
        AudioTest.audio.preload = "none";
        AudioTest.audio.onplaying = AudioTest.onPlaying;
        AudioTest.audio.onpause = AudioTest.onPause;
        AudioTest.audio.onended = AudioTest.onEnded;
        AudioTest.audio.onerror = AudioTest.onError;
        AudioTest.audio.ontimeupdate = AudioTest.onTimeUpdate;
    }

    AudioTest.rows = [];
    for (i = 0; i < files.length; i += 1) {
        AudioTest.rows.push({
            id: files[i].id,
            name: files[i].name,
            detail: "ENTER · воспроизвести локально созданный тон",
            status: "НЕ ПРОВЕРЕНО",
            action: "track",
            trackIndex: i,
            disabled: false
        });
    }
    AudioTest.rows.push({
        id: "range",
        name: "HTTP Range",
        detail: "ENTER · GET bytes=0-1023 к companion; без воспроизведения",
        status: VkMusicService.isConfigured() ? "ENTER" : "COMPANION НЕ НАСТРОЕН",
        action: "range",
        disabled: false
    });
    AudioTest.rows.push({
        id: "stop",
        name: "Стоп",
        detail: "ENTER · остановить тон и освободить источник",
        status: "ENTER",
        action: "stop",
        disabled: false
    });

    AudioTest.render();
    AudioTest.updateCodecs();
    AudioTest.updateProgress();
    AudioTest.focusInput();
    if (AudioTest.mockMode) {
        AudioTest.installMockKeys();
        AudioTest.setStatus("MOCK · ЛОКАЛЬНЫЙ АУДИО-ТЕСТ · НЕ VK");
    } else {
        AudioTest.setStatus("STAGE 0 · ВОСПРОИЗВЕДЕНИЕ ТОЛЬКО ПО ENTER");
    }
};

AudioTest.detectMockMode = function () {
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

AudioTest.enableMockChrome = function () {
    var body = document.body;
    var banner = document.getElementById("mock-banner");
    var version = document.getElementById("version");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (banner) { banner.style.display = "block"; }
    if (version) { version.innerHTML = "MOCK · AUDIO STAGE 0"; }
};

AudioTest.focusInput = function () {
    var target = document.getElementById("remote-focus");
    if (target && typeof target.focus === "function") {
        try { target.focus(); } catch (error) { /* Optional in Orsay WebKit. */ }
    }
};

AudioTest.installMockKeys = function () {
    var self = this;
    var map = {
        "37": 37, "38": 38, "39": 39, "40": 40, "13": 13,
        "27": 46, "8": 8, "79": 79, "80": 80, "83": 83
    };

    AudioTest.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = AudioTest.previousDocumentHandler;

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

AudioTest.normalizeKeyName = function (name) {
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

AudioTest.onKey = function (record) {
    var key = AudioTest.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        AudioTest.select(-1);
    } else if (key === "KEY_DOWN") {
        AudioTest.select(1);
    } else if (key === "KEY_ENTER") {
        AudioTest.activate();
    } else if (key === "KEY_PLAY") {
        AudioTest.play();
    } else if (key === "KEY_PAUSE") {
        AudioTest.pause();
    } else if (key === "KEY_STOP") {
        AudioTest.stop();
    } else if (key === "KEY_LEFT") {
        AudioTest.seek(-5);
    } else if (key === "KEY_RIGHT") {
        AudioTest.seek(5);
    } else if (key === "KEY_RETURN") {
        AudioTest.stop();
        window.location.href = SvyatogorNavigation.sectionUrl("vkmusic", AudioTest.mockMode);
    } else if (key === "KEY_EXIT") {
        AudioTest.requestExit();
    }
};

AudioTest.requestExit = function () {
    var sent = false;
    AudioTest.stop();
    if (AudioTest.widgetAPI && typeof AudioTest.widgetAPI.sendExitEvent === "function") {
        try {
            AudioTest.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    AudioTest.setStatus(sent ? "ВЫХОД" :
        (AudioTest.mockMode ? "ВЫХОД В РЕЖИМЕ ПРОВЕРКИ" : "ВЫХОД НЕДОСТУПЕН"));
};

AudioTest.select = function (direction) {
    var count = AudioTest.rows.length;
    if (!count) { return; }
    AudioTest.selectedIndex += direction;
    while (AudioTest.selectedIndex < 0) { AudioTest.selectedIndex += count; }
    while (AudioTest.selectedIndex >= count) { AudioTest.selectedIndex -= count; }
    AudioTest.render();
};

AudioTest.activate = function () {
    var row = AudioTest.rows[AudioTest.selectedIndex];

    if (!row || row.disabled) { return; }
    if (row.action === "track") {
        AudioTest.playTrack(row.trackIndex);
    } else if (row.action === "range") {
        AudioTest.probeRange();
    } else if (row.action === "stop") {
        AudioTest.stop();
    }
};

AudioTest.playTrack = function (index) {
    var files = VkMusicService.config.audioFiles || [];
    var track = files[index];
    var row;

    if (!track || !AudioTest.audio) { return; }
    AudioTest.stop(false);
    AudioTest.currentTrack = index;
    row = AudioTest.rows[index];
    if (row) { row.status = "ЗАГРУЗКА"; }
    AudioTest.render();
    AudioTest.setStatus("ЗАГРУЗКА · " + track.name + " · НЕ VK");

    AudioTest.suppressEvents = false;
    AudioTest.audio.src = VkMusicService.audioUrl(track.file);
    try {
        AudioTest.audio.load();
        AudioTest.audio.play();
    } catch (error) {
        AudioTest.setStatus("ОШИБКА ВОСПРОИЗВЕДЕНИЯ · " + String(error));
        if (row) { row.status = "ОШИБКА"; }
        AudioTest.render();
    }
};

AudioTest.play = function () {
    if (!AudioTest.audio) { return; }
    if (!AudioTest.audio.src) {
        AudioTest.setStatus("НЕ ВЫБРАН ТЕСТОВЫЙ ТОН · ENTER НА СТРОКЕ ФОРМАТА");
        return;
    }
    try {
        AudioTest.audio.play();
        AudioTest.setStatus("PLAY ЗАПРОШЕН");
    } catch (error) {
        AudioTest.setStatus("ОШИБКА PLAY · " + String(error));
    }
};

AudioTest.pause = function () {
    if (!AudioTest.audio || !AudioTest.audio.src) {
        AudioTest.setStatus("НЕЧЕГО ПРИОСТАНАВЛИВАТЬ");
        return;
    }
    try {
        AudioTest.audio.pause();
        AudioTest.setStatus("ПАУЗА ЗАПРОШЕНА");
    } catch (error) {
        AudioTest.setStatus("ОШИБКА PAUSE · " + String(error));
    }
};

AudioTest.stop = function (announce) {
    var i;

    if (!AudioTest.audio) { return; }
    AudioTest.suppressEvents = true;
    try {
        AudioTest.audio.pause();
        AudioTest.audio.src = "";
        AudioTest.audio.load();
    } catch (error) {
        /* Orsay WebKit may reject load() after clearing src; state is still stopped. */
    }
    AudioTest.currentTrack = -1;
    for (i = 0; i < AudioTest.rows.length; i += 1) {
        if (AudioTest.rows[i].action === "track") {
            AudioTest.rows[i].status = "НЕ ПРОВЕРЕНО";
        }
    }
    AudioTest.render();
    AudioTest.updateProgress();
    if (announce !== false) {
        AudioTest.setStatus("СТОП · ИСТОЧНИК ОСВОБОЖДЁН");
    }
};

AudioTest.seek = function (delta) {
    var duration;

    if (!AudioTest.audio || !AudioTest.audio.src) {
        AudioTest.setStatus("ПЕРЕМОТКА НЕДОСТУПНА · ТОН НЕ ВЫБРАН");
        return;
    }
    duration = AudioTest.audio.duration;
    if (!duration || !isFinite(duration)) {
        AudioTest.setStatus("ПЕРЕМОТКА НЕДОСТУПНА · ДЛИТЕЛЬНОСТЬ НЕИЗВЕСТНА");
        return;
    }
    try {
        AudioTest.audio.currentTime = Math.max(0, Math.min(duration,
            AudioTest.audio.currentTime + delta));
        AudioTest.setStatus("ПЕРЕМОТКА · " + AudioTest.formatTime(
            AudioTest.audio.currentTime));
    } catch (error) {
        AudioTest.setStatus("ПЕРЕМОТКА НЕ ПОДДЕРЖАНА · " + String(error));
    }
};

AudioTest.probeRange = function () {
    var files = VkMusicService.config.audioFiles || [];
    var track = files[0];

    if (!track) { return; }
    if (!VkMusicService.isConfigured()) {
        AudioTest.setStatus("RANGE НЕ ПРОВЕРЕН · COMPANION НЕ НАСТРОЕН");
        return;
    }
    AudioTest.setStatus("RANGE · GET bytes=0-1023");
    VkMusicService.get("/audio/" + track.file, {"Range": "bytes=0-1023"},
        function (result) {
            if (result.status === 206 && result.contentRange) {
                AudioTest.setStatus("RANGE 206 · " + result.contentRange +
                    " · БЕЗ ВОСПРОИЗВЕДЕНИЯ");
            } else if (result.status === 200) {
                AudioTest.setStatus("RANGE ИГНОРИРОВАН · HTTP 200 · БЕЗ ВОСПРОИЗВЕДЕНИЯ");
            } else if (result.error) {
                AudioTest.setStatus("RANGE ОШИБКА · " + result.error);
            } else {
                AudioTest.setStatus("RANGE ОШИБКА · HTTP " + result.status);
            }
        });
};

AudioTest.onPlaying = function () {
    var row = AudioTest.rows[AudioTest.currentTrack];

    if (AudioTest.suppressEvents) { return; }
    if (row) { row.status = "ЗВУК ИДЁТ"; }
    AudioTest.render();
    AudioTest.setStatus("ВОСПРОИЗВЕДЕНИЕ ПОДТВЕРЖДЕНО · НЕ VK");
};

AudioTest.onPause = function () {
    var row = AudioTest.rows[AudioTest.currentTrack];

    if (AudioTest.suppressEvents || AudioTest.currentTrack < 0) { return; }
    if (row) {
        row.status = "ПАУЗА";
        AudioTest.render();
    }
};

AudioTest.onEnded = function () {
    var row = AudioTest.rows[AudioTest.currentTrack];

    if (AudioTest.suppressEvents) { return; }
    if (row) { row.status = "ЗАВЕРШЁН"; }
    AudioTest.render();
    AudioTest.setStatus("ТОН ЗАВЕРШЁН · ЗВУК НЕ ПРОВЕРЯЛСЯ НА ТЕЛЕВИЗОРЕ");
};

AudioTest.onError = function () {
    var row = AudioTest.rows[AudioTest.currentTrack];
    var code = AudioTest.audio && AudioTest.audio.error ?
        AudioTest.audio.error.code : 0;

    if (AudioTest.suppressEvents) { return; }
    if (row) { row.status = "ОШИБКА"; }
    AudioTest.render();
    AudioTest.setStatus("ОШИБКА МЕДИА · КОД " + code);
};

AudioTest.onTimeUpdate = function () {
    AudioTest.updateProgress();
};

AudioTest.updateCodecs = function () {
    var target = document.getElementById("audio-codecs");
    var files = VkMusicService.config.audioFiles || [];
    var text = [];
    var i;
    var support = "";

    if (!target || !AudioTest.audio || typeof AudioTest.audio.canPlayType !== "function") {
        return;
    }
    for (i = 0; i < files.length; i += 1) {
        support = AudioTest.audio.canPlayType(files[i].mime);
        text.push(files[i].id.toUpperCase() + "=" + (support || "НЕТ"));
    }
    target.innerHTML = AudioTest.escape(text.join(" · "));
};

AudioTest.updateProgress = function () {
    var target = document.getElementById("audio-progress");
    var current = 0;
    var duration = 0;

    if (!target) { return; }
    if (AudioTest.audio) {
        current = AudioTest.audio.currentTime || 0;
        duration = AudioTest.audio.duration || 0;
    }
    target.innerHTML = AudioTest.escape(AudioTest.formatTime(current) + " / " +
        (duration ? AudioTest.formatTime(duration) : "--:--"));
};

AudioTest.formatTime = function (seconds) {
    var total = Math.floor(Number(seconds) || 0);
    var minutes = Math.floor(total / 60);
    var rest = total % 60;

    if (minutes < 10) { minutes = "0" + minutes; }
    if (rest < 10) { rest = "0" + rest; }
    return minutes + ":" + rest;
};

AudioTest.escape = function (value) {
    return String(typeof value === "undefined" || value === null ? "" : value)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

AudioTest.render = function () {
    var target = document.getElementById("audio-rows");
    var html = "";
    var i;
    var row;

    if (!target) { return; }
    for (i = 0; i < AudioTest.rows.length; i += 1) {
        row = AudioTest.rows[i];
        html += '<div class="vk-row' + (i === AudioTest.selectedIndex ? ' focused' : '') +
            (row.disabled ? ' unavailable' : '') + '">' +
            '<div class="vk-row-name">' + AudioTest.escape(row.name) + '</div>' +
            '<div class="vk-row-detail">' + AudioTest.escape(row.detail) + '</div>' +
            '<div class="vk-row-status">' + AudioTest.escape(row.status) + '</div>' +
            '</div>';
    }
    target.innerHTML = html;
};

AudioTest.setStatus = function (text) {
    var status = document.getElementById("status");
    if (status) { status.innerHTML = AudioTest.escape(text); }
};

window.onbeforeunload = function () {
    if (AudioTest.audio) {
        try {
            AudioTest.suppressEvents = true;
            AudioTest.audio.pause();
            AudioTest.audio.src = "";
            AudioTest.audio.load();
        } catch (error) {
            /* Page teardown is best-effort on Orsay WebKit. */
        }
    }
};
