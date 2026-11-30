/*
 * Svyatogor TV OS - USB Music application.
 *
 * ES5 only. This controller deliberately uses the documented 2012 Orsay USB
 * file picker (sf.service.USB.show) instead of assuming browser File API
 * access to a USB filesystem. The picker returns paths; the controller builds
 * a folder tree from those paths and hands a selected path to HTML5 Audio.
 *
 * The documented File API can list USB directory entries but cannot return
 * MP3 bytes on this platform. Therefore ID3 tags and APIC are parsed only in
 * Mock Mode, where a local QA harness supplies real fixture bytes. In TV mode
 * the UI reports the limitation explicitly and never invents metadata.
 *
 * No USB browser, network request, metadata load or playback starts on page
 * load. All of those actions require a deliberate remote ENTER or transport
 * key through the existing Runtime/InputManager pipeline.
 */
var UsbMusic = {
    widgetAPI: null,
    runtime: null,
    audio: null,
    mockMode: false,
    api: {picker: false, readDir: false},
    mode: "intro",
    tree: null,
    folder: null,
    items: [],
    queue: [],
    queueIndex: -1,
    metadata: {},
    coverUrls: {},
    sourceMap: {},
    selectedIndex: 0,
    statusText: "",
    previousDocumentHandler: null
};

UsbMusic.MOCK_TRACKS = [
    {path: "/mock/Music/Rock/Artist A/Album 1/01 - Русский трек v2.3.mp3",
        src: "/tests/fixtures/usb-music/id3v23.mp3"},
    {path: "/mock/Music/Electronic/Album 2/02 - Юникод v2.4.mp3",
        src: "/tests/fixtures/usb-music/id3v24.mp3"},
    {path: "/mock/Music/Oldies/03 - Только v1.mp3",
        src: "/tests/fixtures/usb-music/id3v1.mp3"},
    {path: "/mock/Music/Rock/Artist A/Album 1/04 - No tags.mp3",
        src: "/tests/fixtures/usb-music/no-tags.mp3"}
];

UsbMusic.onLoad = function () {
    var i;

    try {
        UsbMusic.widgetAPI = new Common.API.Widget();
    } catch (error) {
        UsbMusic.widgetAPI = null;
    }

    UsbMusic.mockMode = UsbMusic.detectMockMode();
    if (UsbMusic.mockMode) {
        UsbMusic.enableMockChrome();
    }
    UsbMusic.detectUsbApi();

    if (window.Svyatogor && Svyatogor.Runtime && Svyatogor.Runtime.init) {
        UsbMusic.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.1050",
            notifyWidgetReady: false,
            inputTarget: UsbMusic.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false,
            allowTVRead: false,
            allowTVControl: false,
            controlMock: UsbMusic.mockMode
        });
        UsbMusic.runtime.on("input:key", UsbMusic.onKey);
    }

    UsbMusic.audio = document.getElementById("usb-audio");
    if (UsbMusic.audio) {
        UsbMusic.audio.addEventListener("play", UsbMusic.onAudioPlay);
        UsbMusic.audio.addEventListener("pause", UsbMusic.onAudioPause);
        UsbMusic.audio.addEventListener("timeupdate", UsbMusic.onAudioTime);
        UsbMusic.audio.addEventListener("ended", UsbMusic.onAudioEnded);
    }

    for (i = 0; i < UsbMusic.MOCK_TRACKS.length; i += 1) {
        UsbMusic.sourceMap[UsbMusic.MOCK_TRACKS[i].path] =
            UsbMusic.MOCK_TRACKS[i].src;
    }

    window.onshow = function () {
        UsbMusic.focusRemote();
    };

    UsbMusic.setStatus(UsbMusic.mockMode ? "MOCK · ВЫБЕРИТЕ ДЕЙСТВИЕ" :
        "ВЫБЕРИТЕ ДЕЙСТВИЕ");
    UsbMusic.render();
    UsbMusic.focusRemote();

    if (UsbMusic.mockMode) {
        UsbMusic.installMockKeys();
    }
};

UsbMusic.detectMockMode = function () {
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

UsbMusic.enableMockChrome = function () {
    var body = document.body;
    var banner = document.getElementById("mock-banner");

    if (body && body.className.indexOf("mock-mode") === -1) {
        body.className = body.className ? body.className + " mock-mode" : "mock-mode";
    }
    if (banner) {
        banner.style.display = "block";
    }
};

UsbMusic.detectUsbApi = function () {
    var fileSystem = null;
    var service = null;

    if (UsbMusic.mockMode) {
        UsbMusic.api.picker = true;
        UsbMusic.api.readDir = typeof FileSystem !== "undefined";
        return;
    }
    try {
        service = window.sf && window.sf.service && window.sf.service.USB;
        UsbMusic.api.picker = !!(service && typeof service.show === "function");
    } catch (error) {
        UsbMusic.api.picker = false;
    }
    try {
        if (typeof FileSystem !== "undefined") {
            fileSystem = new FileSystem();
            UsbMusic.api.readDir = !!(fileSystem &&
                typeof fileSystem.readDir === "function");
        }
    } catch (error) {
        UsbMusic.api.readDir = false;
    }
};

UsbMusic.installMockKeys = function () {
    var self = this;
    var map = {
        "38": 38, "40": 40, "37": 37, "39": 39, "13": 13,
        "27": 46, "8": 8, "79": 79, "80": 80, "83": 83,
        "81": 81, "87": 87
    };

    UsbMusic.previousDocumentHandler = document.onkeydown || null;
    document.onkeydown = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        var tvCode = map[String(code)] || 0;
        var previous = UsbMusic.previousDocumentHandler;

        if (!tvCode || !UsbMusic.runtime || !UsbMusic.runtime.input) {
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

UsbMusic.normalizeKeyName = function (name) {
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

UsbMusic.onKey = function (record) {
    var key = UsbMusic.normalizeKeyName(record ? record.name : "");

    if (key === "KEY_UP") {
        UsbMusic.select(-1);
    } else if (key === "KEY_DOWN") {
        UsbMusic.select(1);
    } else if (key === "KEY_ENTER") {
        UsbMusic.activate();
    } else if (key === "KEY_RETURN") {
        UsbMusic.goBack();
    } else if (key === "KEY_PLAY") {
        UsbMusic.play();
    } else if (key === "KEY_PAUSE") {
        UsbMusic.pause();
    } else if (key === "KEY_STOP") {
        UsbMusic.stop();
    } else if (key === "KEY_LEFT") {
        UsbMusic.seek(-5);
    } else if (key === "KEY_RIGHT") {
        UsbMusic.seek(5);
    } else if (key === "KEY_PREVIOUS" || key === "KEY_RW") {
        UsbMusic.changeTrack(-1);
    } else if (key === "KEY_NEXT" || key === "KEY_FF") {
        UsbMusic.changeTrack(1);
    } else if (key === "KEY_EXIT") {
        UsbMusic.requestExit();
    }
};

UsbMusic.focusRemote = function () {
    var focusElement = document.getElementById("remote-focus");

    if (focusElement && typeof focusElement.focus === "function") {
        try {
            focusElement.focus();
        } catch (error) {
            /* Hidden anchor focus is optional in Orsay WebKit. */
        }
    }
};

UsbMusic.setStatus = function (text) {
    var element = document.getElementById("status");

    UsbMusic.statusText = String(text || "");
    if (element) {
        element.innerHTML = UsbMusic.escape(UsbMusic.statusText);
    }
};

UsbMusic.escape = function (value) {
    return String(value === null || typeof value === "undefined" ? "" : value)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};

UsbMusic.fileName = function (path) {
    var parts = String(path || "").split(/[\\/]+/);
    return parts[parts.length - 1] || String(path || "");
};

UsbMusic.makeFolder = function (name, path, parent) {
    return {type: "folder", name: name, path: path, parent: parent,
        children: [], folder: null};
};

UsbMusic.findChildFolder = function (folder, name) {
    var i;

    for (i = 0; i < folder.children.length; i += 1) {
        if (folder.children[i].type === "folder" &&
                folder.children[i].name === name) {
            return folder.children[i];
        }
    }
    return null;
};

UsbMusic.sortChildren = function (folder) {
    var children = folder.children;
    var i;

    children.sort(function (a, b) {
        if (a.type !== b.type) {
            return a.type === "folder" ? -1 : 1;
        }
        return a.name.toLowerCase() < b.name.toLowerCase() ? -1 :
            (a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0);
    });
    for (i = 0; i < children.length; i += 1) {
        if (children[i].type === "folder") {
            UsbMusic.sortChildren(children[i]);
        }
    }
};

UsbMusic.buildTree = function (paths) {
    var root = UsbMusic.makeFolder("USB", "", null);
    var i;
    var parts;
    var name;
    var folderPath;
    var cursor;
    var j;
    var child;
    var track;

    for (i = 0; i < paths.length; i += 1) {
        parts = String(paths[i] || "").split(/[\\/]+/);
        while (parts.length && !parts[0]) { parts.shift(); }
        if (!parts.length) { continue; }
        name = parts.pop();
        folderPath = "";
        cursor = root;
        for (j = 0; j < parts.length; j += 1) {
            folderPath += (folderPath ? "/" : "") + parts[j];
            child = UsbMusic.findChildFolder(cursor, parts[j]);
            if (!child) {
                child = UsbMusic.makeFolder(parts[j], folderPath, cursor);
                cursor.children.push(child);
            }
            cursor = child;
        }
        track = {type: "track", name: name, path: String(paths[i]),
            folder: cursor};
        cursor.children.push(track);
    }
    UsbMusic.sortChildren(root);
    return root;
};

UsbMusic.flattenTracks = function (folder, result) {
    var i;

    result = result || [];
    for (i = 0; i < folder.children.length; i += 1) {
        if (folder.children[i].type === "folder") {
            UsbMusic.flattenTracks(folder.children[i], result);
        } else {
            result.push(folder.children[i]);
        }
    }
    return result;
};

UsbMusic.loadMockLibrary = function () {
    var paths = [];
    var i;

    for (i = 0; i < UsbMusic.MOCK_TRACKS.length; i += 1) {
        paths.push(UsbMusic.MOCK_TRACKS[i].path);
    }
    UsbMusic.tree = UsbMusic.buildTree(paths);
    UsbMusic.queue = UsbMusic.flattenTracks(UsbMusic.tree, []);
    UsbMusic.folder = UsbMusic.tree;
    UsbMusic.selectedIndex = 0;
    UsbMusic.queueIndex = -1;
    UsbMusic.mode = "browser";
    UsbMusic.setStatus("MOCK · ВЫБРАНА ПАПКА USB");
    UsbMusic.render();
};

UsbMusic.openUsbPicker = function () {
    var service;

    if (UsbMusic.mockMode) {
        UsbMusic.loadMockLibrary();
        return;
    }
    try {
        service = window.sf && window.sf.service && window.sf.service.USB;
    } catch (error) {
        service = null;
    }
    if (!service || typeof service.show !== "function") {
        UsbMusic.setStatus("ВЫБОР USB НЕДОСТУПЕН");
        return;
    }
    UsbMusic.setStatus("ВЫБЕРИТЕ MP3 В ОКНЕ USB");
    service.show({
        fileType: "music",
        callback: function (result) {
            UsbMusic.onUsbResult(result);
        }
    });
};

UsbMusic.onUsbResult = function (result) {
    var paths = [];
    var i;
    var value;

    if (result && typeof result.length === "number") {
        for (i = 0; i < result.length; i += 1) {
            value = typeof result[i] === "string" ? result[i] :
                (result[i] && typeof result[i].path === "string" ?
                    result[i].path : "");
            if (/\.mp3$/i.test(value)) {
                paths.push(value);
            }
        }
    }
    if (!paths.length) {
        UsbMusic.mode = "intro";
        UsbMusic.setStatus("ФАЙЛЫ НЕ ВЫБРАНЫ");
        UsbMusic.render();
        return;
    }
    UsbMusic.tree = UsbMusic.buildTree(paths);
    UsbMusic.queue = UsbMusic.flattenTracks(UsbMusic.tree, []);
    UsbMusic.folder = UsbMusic.tree;
    UsbMusic.selectedIndex = 0;
    UsbMusic.queueIndex = -1;
    UsbMusic.mode = "browser";
    UsbMusic.setStatus("ВЫБРАНО MP3: " + paths.length);
    UsbMusic.render();
};

UsbMusic.select = function (direction) {
    var count;

    if (UsbMusic.mode !== "browser" || !UsbMusic.items.length) {
        return;
    }
    count = UsbMusic.items.length;
    UsbMusic.selectedIndex += direction;
    while (UsbMusic.selectedIndex < 0) {
        UsbMusic.selectedIndex += count;
    }
    while (UsbMusic.selectedIndex >= count) {
        UsbMusic.selectedIndex -= count;
    }
    UsbMusic.setStatus(UsbMusic.mockMode ? "MOCK · ВЫБОР" : "ВЫБОР");
    UsbMusic.render();
};

UsbMusic.activate = function () {
    var item;
    var index;

    if (UsbMusic.mode === "intro") {
        UsbMusic.openUsbPicker();
        return;
    }
    if (UsbMusic.mode === "playing") {
        UsbMusic.play();
        return;
    }
    item = UsbMusic.items[UsbMusic.selectedIndex];
    if (!item) { return; }
    if (item.type === "folder") {
        UsbMusic.folder = item;
        UsbMusic.selectedIndex = 0;
        UsbMusic.setStatus("ПАПКА: " + item.name);
        UsbMusic.render();
        return;
    }
    index = UsbMusic.queueIndexFor(item);
    if (index >= 0) {
        UsbMusic.playTrackAt(index);
    }
};

UsbMusic.queueIndexFor = function (track) {
    var i;

    for (i = 0; i < UsbMusic.queue.length; i += 1) {
        if (UsbMusic.queue[i].path === track.path) { return i; }
    }
    return -1;
};

UsbMusic.goBack = function () {
    var parent;
    var index;

    if (UsbMusic.mode === "intro") {
        window.location.href = SvyatogorNavigation.sectionUrl("usbmusic",
            UsbMusic.mockMode);
        return;
    }
    if (UsbMusic.mode === "playing") {
        UsbMusic.stop();
        if (UsbMusic.queueIndex >= 0) {
            parent = UsbMusic.queue[UsbMusic.queueIndex].folder;
            UsbMusic.folder = parent;
            UsbMusic.items = parent ? parent.children : [];
            index = UsbMusic.queueIndexFor(UsbMusic.queue[UsbMusic.queueIndex]);
            UsbMusic.selectedIndex = index >= 0 && UsbMusic.items[index] &&
                UsbMusic.items[index].type === "track" ? index : 0;
        }
        UsbMusic.mode = "browser";
        UsbMusic.render();
        return;
    }
    if (UsbMusic.folder && UsbMusic.folder.parent) {
        parent = UsbMusic.folder.parent;
        UsbMusic.selectedIndex = 0;
        for (index = 0; index < parent.children.length; index += 1) {
            if (parent.children[index] === UsbMusic.folder) {
                UsbMusic.selectedIndex = index;
                break;
            }
        }
        UsbMusic.folder = parent;
        UsbMusic.setStatus("НА УРОВЕНЬ ВЫШЕ");
        UsbMusic.render();
        return;
    }
    window.location.href = SvyatogorNavigation.sectionUrl("usbmusic",
        UsbMusic.mockMode);
};

UsbMusic.prepareMetadata = function (track, done) {
    var meta = UsbMusic.metadata[track.path];
    var request;
    var bytes;

    if (meta || !UsbMusic.mockMode) {
        done();
        return;
    }
    if (!window.SvyatogorID3 || !window.XMLHttpRequest) {
        done();
        return;
    }
    UsbMusic.setStatus("MOCK · ЧТЕНИЕ ID3");
    request = new XMLHttpRequest();
    request.open("GET", UsbMusic.sourceMap[track.path], true);
    request.responseType = "arraybuffer";
    request.onreadystatechange = function () {
        if (request.readyState !== 4) { return; }
        if (request.status === 200 || request.status === 206) {
            try {
                bytes = new Uint8Array(request.response);
                UsbMusic.metadata[track.path] = SvyatogorID3.parse(bytes);
                if (UsbMusic.metadata[track.path].cover) {
                    UsbMusic.coverUrls[track.path] = UsbMusic.bytesToDataUrl(
                        UsbMusic.metadata[track.path].cover.data,
                        UsbMusic.metadata[track.path].cover.mime);
                }
            } catch (error) {
                UsbMusic.metadata[track.path] = {title: "", artist: "",
                    album: "", genre: "", year: "", track: ""};
            }
        } else {
            UsbMusic.metadata[track.path] = {title: "", artist: "",
                album: "", genre: "", year: "", track: ""};
        }
        done();
    };
    request.send();
};

UsbMusic.playTrackAt = function (index) {
    var track;

    if (index < 0 || index >= UsbMusic.queue.length || !UsbMusic.audio) {
        return;
    }
    UsbMusic.queueIndex = index;
    track = UsbMusic.queue[index];
    UsbMusic.mode = "playing";
    UsbMusic.prepareMetadata(track, function () {
        try {
            UsbMusic.audio.pause();
        } catch (error) {
            /* No active source on the first selection. */
        }
        UsbMusic.audio.src = UsbMusic.mockMode ?
            UsbMusic.sourceMap[track.path] : track.path;
        try {
            UsbMusic.audio.load();
        } catch (error) {
            /* Some WebKit versions load implicitly when src is assigned. */
        }
        try {
            UsbMusic.playPromise(UsbMusic.audio.play());
        } catch (error) {
            UsbMusic.setStatus("АУДИО НЕ ЗАПУЩЕНО");
        }
        UsbMusic.setStatus(UsbMusic.mockMode ? "MOCK · ЗАПУСК ТРЕКА" :
            "ЗАПУСК ТРЕКА · ПРОВЕРЬТЕ ЗВУК НА ТВ");
        UsbMusic.render();
    });
};

UsbMusic.playPromise = function (promise) {
    if (promise && typeof promise.then === "function") {
        promise.then(null, function () {
            /* Interrupted playback is expected on track change, pause and stop. */
        });
    }
};

UsbMusic.play = function () {
    if (UsbMusic.mode !== "playing" || !UsbMusic.audio) { return; }
    try {
        UsbMusic.playPromise(UsbMusic.audio.play());
        UsbMusic.setStatus(UsbMusic.mockMode ? "MOCK · ВОСПРОИЗВЕДЕНИЕ" :
            "ВОСПРОИЗВЕДЕНИЕ");
    } catch (error) {
        UsbMusic.setStatus("ВОСПРОИЗВЕДЕНИЕ НЕДОСТУПНО");
    }
};

UsbMusic.pause = function () {
    if (UsbMusic.mode !== "playing" || !UsbMusic.audio) { return; }
    try {
        UsbMusic.audio.pause();
        UsbMusic.setStatus("ПАУЗА");
    } catch (error) {
        UsbMusic.setStatus("ПАУЗА НЕДОСТУПНА");
    }
};

UsbMusic.stop = function () {
    if (!UsbMusic.audio) { return; }
    try {
        UsbMusic.audio.pause();
        UsbMusic.audio.currentTime = 0;
    } catch (error) {
        /* A stopped media element may reject currentTime on old WebKit. */
    }
    if (UsbMusic.mode === "playing") {
        UsbMusic.setStatus("СТОП");
    }
};

UsbMusic.seek = function (seconds) {
    var target;

    if (UsbMusic.mode !== "playing" || !UsbMusic.audio) { return; }
    if (!isFinite(UsbMusic.audio.duration) || UsbMusic.audio.duration <= 0) {
        UsbMusic.setStatus("ДЛИТЕЛЬНОСТЬ НЕ ИЗВЕСТНА");
        return;
    }
    target = UsbMusic.audio.currentTime + seconds;
    if (target < 0) { target = 0; }
    if (target > UsbMusic.audio.duration) { target = UsbMusic.audio.duration; }
    try {
        UsbMusic.audio.currentTime = target;
        UsbMusic.setStatus("ПЕРЕМОТКА " + UsbMusic.formatTime(target));
    } catch (error) {
        UsbMusic.setStatus("ПЕРЕМОТКА НЕДОСТУПНА");
    }
};

UsbMusic.changeTrack = function (direction) {
    var next;

    if (!UsbMusic.queue.length) { return; }
    if (UsbMusic.mode !== "playing") {
        UsbMusic.setStatus("СНАЧАЛА ВЫБЕРИТЕ ТРЕК");
        return;
    }
    next = UsbMusic.queueIndex + direction;
    while (next < 0) { next += UsbMusic.queue.length; }
    while (next >= UsbMusic.queue.length) { next -= UsbMusic.queue.length; }
    UsbMusic.playTrackAt(next);
};

UsbMusic.onAudioPlay = function () {
    UsbMusic.setStatus(UsbMusic.mockMode ?
        "MOCK · ЗВУК ПОДТВЕРЖДЁН" : "ВОСПРОИЗВЕДЕНИЕ · ЗВУК НЕ ПОДТВЕРЖДЁН");
    UsbMusic.renderNow();
};

UsbMusic.onAudioPause = function () {
    if (UsbMusic.mode === "playing") {
        UsbMusic.setStatus("ПАУЗА");
    }
    UsbMusic.renderNow();
};

UsbMusic.onAudioTime = function () {
    UsbMusic.renderNow();
};

UsbMusic.onAudioEnded = function () {
    UsbMusic.changeTrack(1);
};

UsbMusic.requestExit = function () {
    var sent = false;

    if (UsbMusic.widgetAPI && typeof UsbMusic.widgetAPI.sendExitEvent === "function") {
        try {
            UsbMusic.widgetAPI.sendExitEvent();
            sent = true;
        } catch (error) {
            sent = false;
        }
    }
    UsbMusic.setStatus(sent ? "ВЫХОД" :
        (UsbMusic.mockMode ? "ВЫХОД В РЕЖИМЕ ПРОВЕРКИ" : "ВЫХОД НЕДОСТУПЕН"));
};

UsbMusic.currentTrack = function () {
    if (UsbMusic.queueIndex < 0 || UsbMusic.queueIndex >= UsbMusic.queue.length) {
        return null;
    }
    return UsbMusic.queue[UsbMusic.queueIndex];
};

UsbMusic.metadataFor = function (track) {
    if (!track) { return null; }
    if (!UsbMusic.metadata[track.path]) {
        return {title: UsbMusic.fileName(track.path), artist: "", album: "",
            genre: "", year: "", track: "", version: ""};
    }
    return UsbMusic.metadata[track.path];
};

UsbMusic.displayTitle = function (track) {
    var meta = UsbMusic.metadataFor(track);

    return meta && meta.title ? meta.title : UsbMusic.fileName(track.path);
};

UsbMusic.displayDetail = function (track) {
    var meta = UsbMusic.metadataFor(track);
    var parts = [];

    if (meta && meta.artist) { parts.push(meta.artist); }
    if (meta && meta.album) { parts.push(meta.album); }
    if (meta && meta.genre) { parts.push(meta.genre); }
    if (!parts.length) { parts.push(UsbMusic.fileName(track.path)); }
    return parts.join(" · ");
};

UsbMusic.formatTime = function (seconds) {
    var value = Number(seconds);
    var minutes;
    var remainder;

    if (!isFinite(value) || value < 0) { value = 0; }
    minutes = Math.floor(value / 60);
    remainder = Math.floor(value % 60);
    return (minutes < 10 ? "0" : "") + minutes + ":" +
        (remainder < 10 ? "0" : "") + remainder;
};

UsbMusic.bytesToDataUrl = function (bytes, mime) {
    var table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var output = "";
    var i;
    var a;
    var b;
    var c;

    for (i = 0; i < bytes.length; i += 3) {
        a = bytes[i];
        b = i + 1 < bytes.length ? bytes[i + 1] : 0;
        c = i + 2 < bytes.length ? bytes[i + 2] : 0;
        output += table.charAt(a >> 2);
        output += table.charAt(((a & 3) << 4) | (b >> 4));
        output += i + 1 < bytes.length ?
            table.charAt(((b & 15) << 2) | (c >> 6)) : "=";
        output += i + 2 < bytes.length ? table.charAt(c & 63) : "=";
    }
    return "data:" + (mime || "image/jpeg") + ";base64," + output;
};

UsbMusic.render = function () {
    var hint = document.getElementById("usb-keyhint");
    var now = document.getElementById("usb-now");
    var summary = document.getElementById("usb-summary");
    var version = document.getElementById("version");

    if (hint) {
        hint.innerHTML = "▲ ▼ ВЫБОР · ENTER ДЕЙСТВИЕ · ◀ ▶ ПЕРЕМОТКА · " +
            "PLAY/PAUSE/STOP · RETURN НАЗАД · EXIT ВЫХОД";
    }
    if (version && !UsbMusic.mockMode) {
        version.innerHTML = "USB MUSIC";
    }
    if (summary) {
        if (UsbMusic.mockMode) {
            summary.innerHTML = "Локальная проверка библиотеки, ID3 и обложек на " +
                "синтетических MP3. Файлы и метаданные не имитируют реальную флешку.";
        } else {
            summary.innerHTML = "Выбор MP3 делается штатным окном USB. " +
                "Путь передаётся HTML5 Audio. Байтовый доступ к USB на этом " +
                "телевизоре не подтверждён, поэтому ID3 и обложки недоступны.";
        }
    }
    if (now) {
        now.style.display = UsbMusic.mode === "intro" ? "none" : "block";
    }
    if (UsbMusic.mode === "intro") {
        UsbMusic.items = [{type: "action", name: UsbMusic.mockMode ?
            "Открыть локальную тестовую библиотеку" : "Выбрать музыку с USB",
            path: ""}];
    } else if (UsbMusic.folder) {
        UsbMusic.items = UsbMusic.folder.children;
    }
    if (UsbMusic.selectedIndex >= UsbMusic.items.length) {
        UsbMusic.selectedIndex = 0;
    }
    UsbMusic.renderList();
    UsbMusic.renderNow();
};

UsbMusic.renderList = function () {
    var list = document.getElementById("usb-list");
    var html = "";
    var i;
    var item;
    var coverUrl;
    var status;
    var detail;

    if (!list) { return; }
    for (i = 0; i < UsbMusic.items.length; i += 1) {
        item = UsbMusic.items[i];
        coverUrl = item.type === "track" ? UsbMusic.coverUrls[item.path] : "";
        status = item.type === "folder" ? "ОТКРЫТЬ" :
            (item.type === "action" ? "ENTER" : "ИГРАТЬ");
        detail = item.type === "track" ? UsbMusic.displayDetail(item) :
            (item.type === "folder" ?
                UsbMusic.flattenTracks(item, []).length + " MP3" :
                "Только локальная проверка");
        if (item.type === "track" && UsbMusic.queueIndexFor(item) ===
                UsbMusic.queueIndex && UsbMusic.queueIndex >= 0) {
            status = "ИГРАЕТ";
        }
        html += '<div class="usb-row' +
            (i === UsbMusic.selectedIndex ? ' focused' : '') + '">' +
            '<div class="usb-cover">' +
            (coverUrl ? '<img src="' + UsbMusic.escape(coverUrl) +
                '" alt="">' : '<span>♪</span>') + '</div>' +
            '<div class="usb-row-name">' +
            UsbMusic.escape(item.type === "track" ?
                UsbMusic.displayTitle(item) : item.name) + '</div>' +
            '<div class="usb-row-detail">' + UsbMusic.escape(detail) + '</div>' +
            '<div class="usb-row-status">' + UsbMusic.escape(status) + '</div>' +
            '</div>';
    }
    list.innerHTML = html;
};

UsbMusic.renderNow = function () {
    var cover = document.getElementById("usb-now-cover");
    var title = document.getElementById("usb-now-title");
    var detail = document.getElementById("usb-now-detail");
    var progress = document.getElementById("usb-now-progress");
    var state = document.getElementById("usb-now-state");
    var track = UsbMusic.currentTrack();
    var meta;
    var coverUrl;
    var duration;
    var position;
    var bar;
    var i;

    if (!track) {
        if (cover) { cover.innerHTML = '<span>♪</span>'; }
        if (title) { title.innerHTML = "НЕТ ВЫБРАННОГО ТРЕКА"; }
        if (detail) { detail.innerHTML = ""; }
        if (progress) { progress.innerHTML = "00:00 / 00:00"; }
        if (state) { state.innerHTML = "ОЖИДАНИЕ"; }
        return;
    }
    meta = UsbMusic.metadataFor(track);
    coverUrl = UsbMusic.coverUrls[track.path];
    if (cover) {
        cover.innerHTML = coverUrl ? '<img src="' +
            UsbMusic.escape(coverUrl) + '" alt="">' : '<span>♪</span>';
    }
    if (title) { title.innerHTML = UsbMusic.escape(UsbMusic.displayTitle(track)); }
    if (detail) { detail.innerHTML = UsbMusic.escape(UsbMusic.displayDetail(track)); }
    duration = UsbMusic.audio && isFinite(UsbMusic.audio.duration) ?
        UsbMusic.audio.duration : 0;
    position = UsbMusic.audio ? UsbMusic.audio.currentTime : 0;
    bar = "----------------------------------------";
    if (duration > 0) {
        i = Math.round(36 * position / duration);
        if (i > 36) { i = 36; }
        bar = new Array(i + 1).join("#") + bar.substring(i);
    }
    if (progress) {
        progress.innerHTML = UsbMusic.escape(UsbMusic.formatTime(position) +
            " " + bar + " " + UsbMusic.formatTime(duration));
    }
    if (state) {
        state.innerHTML = UsbMusic.audio && UsbMusic.audio.paused ?
            "ПАУЗА" : (UsbMusic.mockMode ? "MOCK · ИГРАЕТ" : "ЗАПУЩЕНО");
    }
};
