/*
 * Svyatogor TV OS - Svyatogor Music Player screen controller.
 *
 * ES5 only. This file is a thin UI controller: it owns one Runtime input:key
 * route, renders a single two-column library/now-playing screen, and delegates
 * USB reading, queueing and native playback to isolated runtime modules. No
 * playback, USB read or network request starts outside a deliberate remote key
 * action. Diagnostics stay in hidden nodes for QA and never enter the user UI.
 */
var MusicPlayerApp = {

    runtime: null,
    library: null,
    queue: null,
    controller: null,
    keyHandler: null,
    previousDocumentHandler: null,
    mockMode: false,
    zone: "library",
    controlFocus: 1,
    controls: ["previous", "toggle", "next"],
    path: "",
    selected: 0,
    rows: [],
    message: "Подключите USB-устройство",
    lastKey: "NONE",
    scrollOffset: 0,
    /* Matches .mp-row height (37px) in music-player.css. */
    rowHeight: 37,
    visibleRows: 9,
    /* No synthetic scale exists. Without a trustworthy total the progress
       strip stays inactive and only the numeric elapsed time moves. */
    metaByPath: {},
    coverByPath: {},
    metadataPathOrder: [],
    metadataCacheLimit: 16,
    metadataRequest: 0,
    librarySyncedPath: null,
    emptyText: "Подключите USB-устройство",
    spinTimer: null,
    spinAngle: 0,

    onLoad: function () {
        var self = this;
        var mockData;
        var discovery;
        var listing;

        this.mockMode = this.detectMockMode();
        if (this.mockMode) {
            this.enableMockChrome();
        }
        mockData = (typeof window !== "undefined" && window.MusicPlayerMockData) || {};

        this.library = new MusicLibrary({
            mockMode: this.mockMode,
            mockRoots: mockData.roots || ["/dtv/usb/sda"],
            mockListings: mockData.listings || {}
        });
        this.queue = new MusicQueue([], "sequence");
        this.controller = new MusicPlayerController({
            mockMode: this.mockMode,
            stateModule: MusicPlayerState,
            queue: this.queue,
            onChange: function (reason, status) {
                var app = MusicPlayerApp;
                var active = status && status.track ? status.track : null;
                var path = active ? active.path : "";
                var isProgress = String(reason || "").indexOf("OnCurrentPlayTime") !== -1;

                app.message = app.friendlyReason(reason);
                /* Player state is the only source of truth for the current
                   track. Manual, automatic and transport changes all arrive
                   here and move library selection to the same stable path. */
                if (path !== app.librarySyncedPath) {
                    app.librarySyncedPath = path;
                    app.syncLibraryToCurrentTrack(active);
                }
                if (isProgress) {
                    app.renderCardOnly();
                } else {
                    app.render();
                }
            }
        });

        if (!window.Svyatogor || !Svyatogor.Runtime || !Svyatogor.Runtime.init) {
            this.setElement("mp-runtime", "RUNTIME UNAVAILABLE");
            return;
        }
        this.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.11.0.0-music-player-ui",
            notifyWidgetReady: !this.mockMode,
            inputTarget: this.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false
        });
        this.keyHandler = function (record) {
            MusicPlayerApp.onKey(record);
        };
        this.runtime.on("input:key", this.keyHandler);
        if (typeof window !== "undefined") {
            window.onbeforeunload = function () {
                self.shutdown();
            };
        }

        discovery = this.library.discoverRoots(false);
        this.path = discovery.roots.length ? discovery.roots[0] : "/dtv/usb/";
        listing = this.library.listDirectory(this.path, false);
        this.setEmptyState(listing);
        this.render();
        this.focusInput();
        if (this.mockMode) {
            this.installMockKeys();
        }
    },

    shutdown: function () {
        this.stopSpin();
        if (this.controller) {
            this.controller.destroy();
        }
        if (this.runtime && this.runtime.input && typeof this.runtime.input.detach === "function") {
            this.runtime.input.detach();
        }
        if (this.runtime && this.keyHandler) {
            this.runtime.off("input:key", this.keyHandler);
        }
        this.keyHandler = null;
    },

    isRootPath: function (path) {
        var roots = this.library ? this.library.roots || [] : [];
        var index;

        if (path === "/dtv/usb/") {
            return true;
        }
        for (index = 0; index < roots.length; index += 1) {
            if (roots[index] === path) {
                return true;
            }
        }
        return false;
    },

    parentPath: function (path) {
        var text = String(path || "");
        var position;

        if (text.charAt(text.length - 1) === "/") {
            text = text.substring(0, text.length - 1);
        }
        position = text.lastIndexOf("/");
        if (position <= 0) {
            return "/dtv/usb/";
        }
        return text.substring(0, position + 1);
    },

    displayFolderName: function (path) {
        var text = String(path || "/dtv/usb/");
        var position;

        if (text === "/dtv/usb/" || text === "/") {
            return "USB";
        }
        if (text.charAt(text.length - 1) === "/") {
            text = text.substring(0, text.length - 1);
        }
        position = text.lastIndexOf("/");
        return position === -1 ? text : text.substring(position + 1);
    },

    setEmptyState: function (listing) {
        var info = this.library ? this.library.getInfo() : null;
        var hasRoots = !!(info && info.roots.length);

        if (!hasRoots) {
            this.emptyText = "Подключите USB-устройство";
        } else if (!listing || !listing.ok) {
            this.emptyText = "Папка недоступна";
        } else if (!listing.entries.length) {
            this.emptyText = "В этой папке нет аудиофайлов";
        } else {
            this.emptyText = "";
        }
    },

    buildLibraryRows: function () {
        var listing;
        var rows = [];
        var index;
        var entry;

        if (!this.isRootPath(this.path)) {
            rows.push({
                label: ".. Родительская папка",
                action: "up",
                kind: "parent"
            });
        }
        listing = this.library.listDirectory(this.path, false);
        this.setEmptyState(listing);
        if (!listing.ok) {
            return rows;
        }
        for (index = 0; index < listing.entries.length; index += 1) {
            entry = listing.entries[index];
            rows.push({
                label: entry.name,
                action: entry.isDirectory ? "dir" : "track",
                kind: entry.isDirectory ? "directory" :
                    (entry.supported ? "music" : "unverified"),
                entry: entry
            });
        }
        return rows;
    },

    activeRows: function () {
        return this.buildLibraryRows();
    },

    getVisibleRows: function () {
        var container = document.getElementById("mp-library-viewport");
        var count;

        if (container && container.clientHeight && this.rowHeight > 0) {
            count = Math.floor(container.clientHeight / this.rowHeight);
            if (count > 0) {
                return count;
            }
        }
        return this.visibleRows;
    },

    renderRows: function () {
        var container = document.getElementById("mp-library-rows");
        var html = [];
        var index;
        var row;
        var icon;
        var kind;
        var focus;
        var currentPath;
        var playing;

        if (!container) {
            return;
        }
        this.rows = this.activeRows();
        if (this.selected < 0) {
            this.selected = 0;
        }
        if (this.selected >= this.rows.length && this.rows.length) {
            this.selected = this.rows.length - 1;
        }
        currentPath = this.controller && this.controller.state &&
            this.controller.state.track ? this.controller.state.track.path : "";
        for (index = 0; index < this.rows.length; index += 1) {
            row = this.rows[index];
            icon = row.action === "up" ? "↰" : (row.kind === "directory" ? "▸" : "♪");
            kind = row.kind === "directory" ? "mp-row-folder" : "mp-row-file";
            if (row.kind === "unverified") {
                kind += " mp-row-unverified";
            }
            focus = this.zone === "library" && index === this.selected ? " focus" : "";
            playing = row.action === "track" && row.entry &&
                (row.entry.fullPath || row.entry.path || "") === currentPath ?
                " mp-row-current" : "";
            html.push('<div class="mp-row ' + kind + playing + focus + '">' +
                '<span class="mp-row-icon">' + icon + '</span>' +
                '<span class="mp-row-label">' + this.escape(row.label) + '</span>' +
                (playing ? '<span class="mp-row-playing">▶</span>' : '') +
                '</div>');
        }
        container.innerHTML = html.join("");
        this.applyScroll();
    },

    playLibraryFile: function (entry) {
        var listing;
        var tracks = [];
        var index;
        var track;
        var selected = -1;
        var path;

        if (!entry) {
            return false;
        }
        listing = this.library.listDirectory(this.path, false);
        if (!listing.ok) {
            this.message = "Папка недоступна";
            this.render();
            return false;
        }
        path = entry.fullPath || entry.path || "";
        for (index = 0; index < listing.entries.length; index += 1) {
            if (listing.entries[index].isDirectory) {
                continue;
            }
            track = this.makeTrack(listing.entries[index]);
            tracks.push(track);
            if (track.path === path) {
                selected = tracks.length - 1;
            }
        }
        if (selected === -1) {
            this.message = "Файл не найден в текущей папке";
            this.render();
            return false;
        }
        /* Launching from the library replaces the queue with this folder. */
        this.queue.setItems(tracks, selected);
        this.message = "Воспроизведение из текущей папки";
        track = this.queue.current();
        if (track.supported === false) {
            this.message = "Формат не проверен на этом телевизоре";
            this.render();
            return false;
        }
        return this.startPlayback(track);
    },

    activateRow: function (index) {
        var row = this.rows[index];

        if (!row || row.action === "none") {
            return;
        }
        if (row.action === "up") {
            this.path = this.parentPath(this.path);
            this.selected = 0;
            this.scrollOffset = 0;
            this.message = "";
            this.render();
            return;
        }
        if (row.action === "dir") {
            this.path = row.entry.fullPath;
            this.selected = 0;
            this.scrollOffset = 0;
            this.message = "";
            this.render();
            return;
        }
        if (row.action === "track") {
            this.playLibraryFile(row.entry);
        }
    },

    togglePlayback: function () {
        var value = this.controller.state.value;

        if (value === "PLAYING" || value === "BUFFERING") {
            this.controller.pause();
        } else if (value === "PAUSED") {
            this.controller.resume();
        } else if (this.queue.current()) {
            this.playTrack(this.queue.current(), this.queue.currentIndex);
        }
    },

    refresh: function () {
        var result = this.library.refresh(this.path);

        this.selected = 0;
        this.scrollOffset = 0;
        this.message = result.ok ? "Каталог обновлён" : "Папка недоступна";
        this.render();
    },

    goBack: function () {
        if (this.zone === "controls") {
            this.setZone("library");
            return;
        }
        if (!this.isRootPath(this.path)) {
            this.path = this.parentPath(this.path);
            this.selected = 0;
            this.scrollOffset = 0;
            this.message = "";
            this.render();
        }
    },

    exit: function () {
        var target = SvyatogorNavigation.returnUrl(
            this.mockMode ? "index.html?mock=1" : "section-usbmusic.html",
            this.mockMode);

        this.shutdown();
        window.location.href = target;
    },

    renderDiagnostics: function (status, info, meta) {
        var callback = status && status.lastCallback ? status.lastCallback.callback : "—";
        var playTime = status && typeof status.lastPlayTime === "number" ? status.lastPlayTime : -1;

        this.setElement("status", this.lastKey + " · " + (status ? status.value : "IDLE"));
        this.setElement("mp-state", status ? status.value : "IDLE");
        this.setElement("mp-generation", status ? status.generation : 0);
        this.setElement("mp-callback", callback);
        this.setElement("mp-mode", this.queue ? this.queue.mode : "-");
        this.setElement("mp-mode-queue", this.queue ? this.queue.mode : "-");
        this.setElement("mp-fs", info && info.fsSource ? info.fsSource + " · " + info.fsMode : "UNKNOWN");
        this.setElement("mp-roots", info && info.roots.length ? info.roots.join("\n") : "НЕ НАЙДЕНО · проверьте USB");
        this.setElement("mp-path", this.path || "-");
        this.setElement("mp-file", status && status.track ? status.track.path : "-");
        this.setElement("mp-runtime", this.runtime ? "READY" : "UNAVAILABLE");
        this.setElement("mp-last-key", this.lastKey);
        this.setElement("mp-selection", this.rows && this.rows[this.selected] ?
            this.rows[this.selected].label : "-");
        this.setElement("mp-queue-count", this.queue ? this.queue.items.length : 0);
        this.setElement("mp-scroll-queue", this.scrollStatusText());
        this.setElement("mp-track", status && status.track ? status.track.name : "НЕТ ТРЕКА");
        this.setElement("mp-message", this.message);
        this.setElement("mp-sidebar-track-title", meta ? meta.title : "Выберите композицию");
        this.setElement("mp-sidebar-track-subtitle", meta ? meta.artist : "Неизвестный исполнитель");
        this.setElement("mp-meta-source", meta ? meta.titleSource : "—");
        this.setElement("mp-meta-track", status && status.track ? status.track.name : "—");
        this.setElement("mp-meta-title", meta ? meta.title : "Неизвестно");
        this.setElement("mp-meta-artist", meta ? "ИСПОЛНИТЕЛЬ: " + meta.artist : "ИСПОЛНИТЕЛЬ: —");
        this.setElement("mp-meta-album", meta ? "АЛЬБОМ: " + meta.album : "АЛЬБОМ: —");
        this.setElement("mp-meta-genre", meta ? "ЖАНР: " + meta.genreLine : "ЖАНР: —");
        this.setElement("mp-meta-albumartist", meta ? "АА: " + meta.albumArtist : "АА: —");
        this.setElement("mp-meta-composer", meta ? "КОМПОЗИТОР: " + meta.composer : "КОМПОЗИТОР: —");
        this.setElement("mp-meta-tags", meta ? "ТЕГИ: " + meta.tagsText : "ТЕГИ: —");
        this.setElement("mp-meta-duration", meta ? "ВРЕМЯ: " +
            MusicMetadata.formatTime(playTime) + " · ДЛИТЕЛЬНОСТЬ: " +
            MusicMetadata.formatTime(meta.durationMs) + " · " + meta.durationSource :
            "ВРЕМЯ: --:--");
        this.setElement("mp-meta-format", status && status.track ?
            "ФОРМАТ: " + String(status.track.path || "").split(".").pop().toUpperCase() :
            "ФОРМАТ: —");
    },

    render: function () {
        var status = this.controller ? this.controller.getStatus() : null;
        var info = this.library ? this.library.getInfo() : null;
        var track = status && status.track ? status.track : null;
        var meta = track ? (this.metaByPath[track.path] || MusicMetadata.create(track)) : null;
        var index;
        var controlClasses;
        var empty = document.getElementById("mp-empty");

        this.renderRows();
        this.renderCard(status);
        this.setElement("mp-empty", this.emptyText);
        if (empty) { empty.style.display = this.emptyText ? "block" : "none"; }
        this.setElement("mp-scroll-note", this.scrollStatusText());
        /* Keep the positional classes from the markup. Replacing className
         * with only "mp-control" used to stack all three buttons at left:0. */
        controlClasses = [
            "mp-control mp-control-prev",
            "mp-control mp-control-play mp-control-main",
            "mp-control mp-control-next"
        ];
        for (index = 0; index < this.controls.length; index += 1) {
            document.getElementById("mp-control-" + this.controls[index]).className =
                controlClasses[index] +
                (this.zone === "controls" && index === this.controlFocus ? " focus" : "");
        }
        this.renderDiagnostics(status, info, meta);
    },
    onKey: function (record) {
        var key = this.normalizeKeyName(record ? record.name : "");
        var code = record && typeof record.code === "number" ? record.code : 0;

        this.lastKey = key + " (" + code + ")";
        if (key === "KEY_UP") {
            /* Row selection uses the proven renderRows-only path from the
             * working 1.10.x player. A full render() here was recreating the
             * whole screen on every remote press and could swallow focus. */
            this.zone = "library";
            this.selected -= 1;
            if (this.selected < 0) { this.selected = 0; }
            this.renderRows();
            this.ensureSelectedVisible();
            this.setElement("mp-scroll-note", this.scrollStatusText());
            return;
        }
        if (key === "KEY_DOWN") {
            this.zone = "library";
            this.selected += 1;
            if (this.selected >= this.rows.length) {
                this.selected = Math.max(0, this.rows.length - 1);
            }
            this.renderRows();
            this.ensureSelectedVisible();
            this.setElement("mp-scroll-note", this.scrollStatusText());
            return;
        }
        if (key === "KEY_PAGE_UP" || key === "KEY_YELLOW" || code === 33 || code === 21) {
            this.zone = "library";
            this.scrollBy(-this.rowHeight * this.getVisibleRows());
            this.renderRows();
            this.setElement("mp-scroll-note", this.scrollStatusText());
            return;
        }
        if (key === "KEY_PAGE_DOWN" || key === "KEY_BLUE" || code === 34 || code === 22) {
            this.zone = "library";
            this.scrollBy(this.rowHeight * this.getVisibleRows());
            this.renderRows();
            this.setElement("mp-scroll-note", this.scrollStatusText());
            return;
        }
        if (key === "KEY_LEFT") {
            if (this.zone === "controls") {
                this.moveControlFocus(-1);
            }
            return;
        }
        if (key === "KEY_RIGHT") {
            if (this.zone === "library") {
                this.setZone("controls");
            } else {
                this.moveControlFocus(1);
            }
            return;
        }
        if (key === "KEY_GREEN" || code === 20) {
            this.refresh();
            return;
        }
        if (key === "KEY_ENTER") {
            if (this.zone === "library") {
                this.activateRow(this.selected);
            } else {
                this.activateControl(this.controlFocus);
            }
            return;
        }
        if (key === "KEY_PLAY") {
            if (this.controller.state.value === "PAUSED") {
                this.controller.resume();
            } else {
                this.playTrack(this.queue.current(), this.queue.currentIndex);
            }
            return;
        }
        if (key === "KEY_PAUSE") {
            this.controller.pause() || this.controller.playCurrent();
            return;
        }
        if (key === "KEY_STOP") {
            this.controller.stop("Stop с пульта");
            return;
        }
        if (key === "KEY_PREVIOUS" || key === "KEY_REWIND" || key === "KEY_PREV") {
            this.controller.previous();
            return;
        }
        if (key === "KEY_NEXT" || key === "KEY_FAST_FORWARD" || key === "KEY_FF") {
            this.controller.next();
            return;
        }
        if (key === "KEY_RETURN") {
            this.goBack();
            return;
        }
        if (key === "KEY_EXIT") {
            this.exit();
        }
    },

    detectMockMode: function () {
        var search = String(window.location.search || "");
        var hash = String(window.location.hash || "");
        var hasCommon = false;
        var hasNativeFileSystem = false;

        if (search.indexOf("mock=1") !== -1 || hash.indexOf("#mock") !== -1) {
            return true;
        }
        try {
            hasCommon = typeof Common !== "undefined" && !!Common.API;
        } catch (error) {
            hasCommon = false;
        }
        try {
            hasNativeFileSystem = typeof FileSystem !== "undefined";
        } catch (error) {
            hasNativeFileSystem = false;
        }
        /* Never downgrade a real device to mock mode just because one
         * Common API script was unavailable. Native FileSystem is enough to
         * keep the app in real USB mode with generic fallback key names. */
        return !hasCommon && !hasNativeFileSystem;
    },

    enableMockChrome: function () {
        var body = document.body;
        var banner = document.getElementById("mock-banner");
        var hint = document.getElementById("mp-keyhint");

        if (body && body.className.indexOf("mock-mode") === -1) {
            body.className = body.className ? body.className + " mock-mode" : "mock-mode";
        }
        if (banner) {
            banner.style.display = "block";
        }
        if (hint) {
            hint.innerHTML = "MOCK: UP/DOWN · ENTER · LEFT/RIGHT · TRANSPORT · RETURN · EXIT";
        }
    },

    installMockKeys: function () {
        var previous = document.onkeydown || null;

        document.onkeydown = function (event) {
            var eventObject = event || window.event;
            var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;

            if (MusicPlayerApp.runtime && MusicPlayerApp.runtime.input) {
                MusicPlayerApp.runtime.input.handleKey(code, eventObject);
            }
            if (eventObject && typeof eventObject.preventDefault === "function") {
                eventObject.preventDefault();
            }
            return false;
        };
        this.previousDocumentHandler = previous;
    },

    focusInput: function () {
        var target = document.getElementById("remote-focus");

        if (target && typeof target.focus === "function") {
            try {
                target.focus();
            } catch (error) {
                /* Optional in Orsay WebKit. */
            }
        }
    },

    setElement: function (id, text) {
        var element = document.getElementById(id);

        if (element) {
            element.innerHTML = this.escape(text);
        }
    },

    escape: function (text) {
        return String(typeof text === "undefined" || text === null ? "" : text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    },

    friendlyReason: function (reason) {
        var text = String(reason || "");

        if (text.indexOf("OnRenderingComplete") !== -1) {
            return "Композиция завершена";
        }
        if (text.indexOf("OnStreamInfoReady") !== -1) {
            return "Композиция готова к воспроизведению";
        }
        if (text.indexOf("OnCurrentPlayTime") !== -1) {
            return "";
        }
        if (text.indexOf("resume") !== -1 || text.indexOf("Resume") !== -1) {
            return "Продолжение воспроизведения";
        }
        if (text.indexOf("pause") !== -1 || text.indexOf("Pause") !== -1) {
            return "Пауза";
        }
        if (text.indexOf("Stop") !== -1 || text.indexOf("stop") !== -1) {
            return "Воспроизведение остановлено";
        }
        if (text.indexOf("ERROR") !== -1 || text.indexOf("Failed") !== -1 ||
                text.indexOf("failed") !== -1 || text.indexOf("null") !== -1) {
            return "Не удалось воспроизвести файл";
        }
        if (text.indexOf("InitPlayer") !== -1) {
            return "Подготовка воспроизведения";
        }
        if (text.indexOf("StartPlayback") !== -1) {
            return "Воспроизведение начато";
        }
        return text && text !== "not started" ? "" : text;
    },

    normalizeKeyName: function (name) {
        var text = String(name || "");
        var suffix;

        if (text.indexOf("GENERIC_") === 0) {
            suffix = text.substring(8);
            if (suffix === "DELETE") { return "KEY_DELETE"; }
            if (suffix === "BACKSPACE") { return "KEY_EXIT"; }
            return "KEY_" + suffix;
        }
        return text;
    },

    setZone: function (zone) {
        if (zone !== "library" && zone !== "controls") {
            return false;
        }
        this.zone = zone;
        if (zone === "library") {
            this.ensureSelectedVisible();
        }
        this.render();
        return true;
    },

    moveControlFocus: function (delta) {
        this.controlFocus += delta;
        if (this.controlFocus < 0) {
            this.setZone("library");
            return;
        }
        if (this.controlFocus >= this.controls.length) {
            this.controlFocus = this.controls.length - 1;
        }
        this.render();
    },

    activateControl: function (index) {
        var action = this.controls[index];

        if (action === "previous") {
            this.controller.previous();
        } else if (action === "next") {
            this.controller.next();
        } else {
            this.togglePlayback();
        }
    },

    ensureSelectedVisible: function () {
        var top = this.selected * this.rowHeight;
        var bottom = top + this.rowHeight;
        var viewTop = this.scrollOffset;
        var viewBottom = viewTop + this.getVisibleRows() * this.rowHeight;

        if (top < viewTop) {
            this.scrollOffset = top;
        } else if (bottom > viewBottom) {
            this.scrollOffset = bottom - this.getVisibleRows() * this.rowHeight;
        }
        if (this.scrollOffset < 0) {
            this.scrollOffset = 0;
        }
        this.applyScroll();
    },

    scrollBy: function (pixels) {
        var max = Math.max(0, this.rows.length * this.rowHeight -
            this.getVisibleRows() * this.rowHeight);

        this.scrollOffset += pixels;
        if (this.scrollOffset < 0) { this.scrollOffset = 0; }
        if (this.scrollOffset > max) { this.scrollOffset = max; }
        this.applyScroll();
    },

    applyScroll: function () {
        var container = document.getElementById("mp-library-rows");

        if (container) {
            container.style.top = (-this.scrollOffset) + "px";
        }
    },

    scrollStatusText: function () {
        var first = this.rows.length ? Math.min(this.selected + 1, this.rows.length) : 0;

        return first + " / " + (this.rows.length || 0);
    },

    folderOf: function (path) {
        var text = String(path || "");
        var position;

        if (text.charAt(text.length - 1) === "/") {
            text = text.substring(0, text.length - 1);
        }
        position = text.lastIndexOf("/");
        return position === -1 ? "" : text.substring(0, position);
    },

    makeTrack: function (item) {
        if (!item) {
            return null;
        }
        return {
            path: item.fullPath || item.path || "",
            name: item.name || "",
            supported: item.supported !== false,
            source: item.source || "usb",
            size: typeof item.size === "undefined" || item.size === null ?
                null : String(item.size),
            folder: item.folder || this.folderOf(item.fullPath || item.path || ""),
            durationMs: item.durationMs || "",
            durationKind: item.durationKind || "",
            durationDetail: item.durationDetail || "",
            durationSource: item.durationSource || "",
            tags: item.tags || null
        };
    },

    applyMetadata: function (track, meta) {
        var active;
        var queued;
        var path;
        var fresh = {};
        var keys;
        var key;
        var value;
        var index;
        var cachePath;
        var observedActive;

        if (!track || !meta) {
            return;
        }
        path = track.path;
        observedActive = !!(this.controller && this.controller.state &&
            this.controller.state.track && this.controller.state.track.path === path &&
            this.controller.state.track.durationKind === "OBSERVED_DURATION" &&
            Number(this.controller.state.track.durationMs) > 0);
        keys = ["title", "artist", "album", "albumArtist", "composer", "genre",
            "year", "track", "comment", "encoder", "copyright", "length",
            "durationSource", "durationKind", "durationDetail", "durationEstimated"];
        for (key in track.tags) {
            if (Object.prototype.hasOwnProperty.call(track.tags, key) &&
                    keys.indexOf(key) === -1 && key !== "cover") {
                fresh[key] = track.tags[key];
            }
        }
        for (index = 0; index < keys.length; index += 1) {
            key = keys[index];
            value = meta.tags && meta.tags[key];
            if (typeof value !== "undefined" && value !== null && value !== "") {
                fresh[key] = value;
            } else {
                delete fresh[key];
            }
        }
        if (meta.cover) {
            fresh.cover = meta.cover;
        } else {
            delete fresh.cover;
        }
        if (meta.durationMs > 0) {
            /* METADATA_DURATION wins over an older observed end time. */
            fresh.length = String(meta.durationMs);
            fresh.durationSource = meta.durationSource;
            fresh.durationKind = meta.durationKind || "METADATA_DURATION";
            fresh.durationDetail = meta.durationDetail || meta.durationSource;
            if (meta.tags && meta.tags.durationEstimated) {
                fresh.durationEstimated = true;
            } else {
                delete fresh.durationEstimated;
            }
        } else if (observedActive) {
            fresh.length = String(this.controller.state.track.durationMs);
            fresh.durationKind = "OBSERVED_DURATION";
            fresh.durationDetail = "ПРИБЛИЗИТЕЛЬНО";
            fresh.durationSource = "OBSERVED_DURATION · ПРИБЛИЗИТЕЛЬНО";
            delete fresh.durationEstimated;
            meta.durationMs = Number(fresh.length);
            meta.durationKind = fresh.durationKind;
            meta.durationDetail = fresh.durationDetail;
            meta.durationSource = fresh.durationSource;
        } else {
            delete fresh.length;
            delete fresh.durationSource;
            delete fresh.durationKind;
            delete fresh.durationDetail;
            delete fresh.durationEstimated;
        }
        track.tags = fresh;
        meta.tags = fresh;
        this.metaByPath[path] = meta;
        this.coverByPath[path] = typeof MusicMetadata !== "undefined" ?
            MusicMetadata.coverDataUrl(meta.cover) : "";
        this.metadataPathOrder.push(path);
        while (this.metadataPathOrder.length > this.metadataCacheLimit) {
            cachePath = this.metadataPathOrder.shift();
            if (cachePath !== (this.controller && this.controller.state &&
                    this.controller.state.track ? this.controller.state.track.path : "")) {
                delete this.metaByPath[cachePath];
                delete this.coverByPath[cachePath];
            }
        }
        active = this.controller && this.controller.state ?
            this.controller.state.track : null;
        if (active && active.path === path) {
            active.tags = fresh;
            active.durationMs = meta.durationMs > 0 ? String(meta.durationMs) : "";
            active.durationKind = fresh.durationKind || "";
            active.durationDetail = fresh.durationDetail || "";
            active.durationSource = fresh.durationSource || "";
        }
        queued = this.queue && this.queue.current();
        if (queued && queued.path === path) {
            queued.tags = fresh;
            queued.durationMs = meta.durationMs > 0 ? String(meta.durationMs) : "";
            queued.durationKind = fresh.durationKind || "";
            queued.durationDetail = fresh.durationDetail || "";
            queued.durationSource = fresh.durationSource || "";
        }
    },

    startPlayback: function (track) {
        var self = this;
        var result;
        var request;

        if (!track) {
            return false;
        }
        /* The request token prevents a late callback from updating another
           active track. Metadata itself stays cached by the file fingerprint,
           so replaying a track does not trigger another full USB XHR. */
        this.metadataRequest += 1;
        request = this.metadataRequest;
        this.metaByPath[track.path] = this.metaByPath[track.path] ||
            MusicMetadata.create(track);
        this.coverByPath[track.path] = this.coverByPath[track.path] || "";
        result = this.controller.play(track);
        this.render();
        if (result && typeof MusicMetadata !== "undefined") {
            MusicMetadata.read(track, function (meta, token) {
                if (token !== request || !self.isActiveTrack(track)) {
                    return;
                }
                self.applyMetadata(track, meta);
                self.render();
            }, request);
        }
        return result;
    },

    isActiveTrack: function (track) {
        var active = this.controller && this.controller.state ?
            this.controller.state.track : null;

        return !!(active && track && active.path === track.path);
    },

    syncLibraryToCurrentTrack: function (active) {
        var folder;
        var displayed;
        var index;
        var row;
        var path;

        if (!active || !active.path) {
            return false;
        }
        folder = this.folderOf(active.path);
        displayed = String(this.path || "");
        if (displayed.length > 1 && displayed.charAt(displayed.length - 1) === "/") {
            displayed = displayed.substring(0, displayed.length - 1);
        }
        if (displayed !== folder) {
            this.path = folder ? folder + "/" : "/dtv/usb/";
            this.scrollOffset = 0;
            this.message = "";
        }
        this.rows = this.activeRows();
        for (index = 0; index < this.rows.length; index += 1) {
            row = this.rows[index];
            path = row.entry ? (row.entry.fullPath || row.entry.path || "") : "";
            if (row.action === "track" && path === active.path) {
                this.selected = index;
                this.ensureSelectedVisible();
                this.setElement("mp-scroll-note", this.scrollStatusText());
                return true;
            }
        }
        return false;
    },

    playTrack: function (item, queueIndex) {
        var track = this.makeTrack(item);

        if (!track) {
            this.message = "Нет выбранного трека";
            this.render();
            return false;
        }
        if (!track.path) {
            this.message = "Нет пути к файлу";
            this.render();
            return false;
        }
        if (track.supported === false) {
            this.message = "Формат не проверен на этом телевизоре";
            this.render();
            return false;
        }
        if (queueIndex >= 0) {
            this.queue.select(queueIndex);
        } else if (!this.queue.hasPath(track.path)) {
            this.queue.add(track);
        } else {
            this.queue.select(this.queue.indexOfPath(track.path));
        }
        return this.startPlayback(this.queue.current() || track);
    },

    startSpin: function () {
        var self = this;

        if (this.spinTimer) {
            return;
        }
        this.spinTimer = window.setInterval(function () {
            self.spinAngle = (self.spinAngle + 6) % 360;
            self.applySpin();
        }, 120);
    },

    stopSpin: function () {
        if (this.spinTimer) {
            window.clearInterval(this.spinTimer);
            this.spinTimer = null;
        }
    },

    applySpin: function () {
        var vinyl = document.getElementById("mp-vinyl");

        if (!vinyl) {
            return;
        }
        if (typeof vinyl.style.webkitTransform !== "undefined") {
            vinyl.style.webkitTransform = "rotate(" + this.spinAngle + "deg)";
        } else {
            vinyl.style.transform = "rotate(" + this.spinAngle + "deg)";
        }
    },

    updateSpin: function (status) {
        var value = status ? status.value : "IDLE";
        var playing = value === "PLAYING" || value === "BUFFERING";

        if (playing) {
            this.startSpin();
        } else {
            this.stopSpin();
        }
        if (value === "IDLE" || value === "STOPPED" || value === "COMPLETED") {
            this.spinAngle = 0;
            this.applySpin();
        }
    },

    resolveDuration: function (track, meta) {
        var candidates = [];
        var kind;
        var source;

        if (meta && Number(meta.durationMs) > 0) {
            candidates.push({kind: meta.durationKind || "METADATA_DURATION",
                value: Number(meta.durationMs),
                detail: meta.durationDetail || meta.durationSource || "",
                estimated: !!meta.durationEstimated});
        }
        if (track && Number(track.durationMs) > 0) {
            source = String(track.durationSource || "");
            kind = track.durationKind;
            if (kind !== "METADATA_DURATION" && kind !== "PLAYER_DURATION" &&
                    kind !== "MPEG_ESTIMATED_DURATION" && kind !== "OBSERVED_DURATION") {
                kind = source.indexOf("OBSERVED") !== -1 ||
                    source.indexOf("НАБЛЮДЁНО") !== -1 ?
                    "OBSERVED_DURATION" : "METADATA_DURATION";
            }
            candidates.push({kind: kind, value: Number(track.durationMs),
                detail: track.durationDetail || source,
                estimated: !!track.durationEstimated});
        }
        return typeof MusicMetadata !== "undefined" && MusicMetadata &&
            typeof MusicMetadata.selectDuration === "function" ?
            MusicMetadata.selectDuration(candidates) :
            {kind: "UNKNOWN_DURATION", value: 0, detail: "", estimated: false};
    },

    durationStatusText: function (duration) {
        var text;

        if (!duration || duration.kind === "UNKNOWN_DURATION" || !(duration.value > 0)) {
            return "ИСТОЧНИК: UNKNOWN_DURATION · ТОЛЬКО ВРЕМЯ";
        }
        text = "ИСТОЧНИК: " + MusicMetadata.durationLabel(duration.kind, duration.detail);
        if (duration.estimated && duration.kind !== "OBSERVED_DURATION") {
            text += " · НЕ ТОЧНО";
        }
        return text;
    },

    renderCard: function (status) {
        var track = status && status.track ? status.track : null;
        var meta = track ? (this.metaByPath[track.path] || MusicMetadata.create(track)) : null;
        var coverUrl = track ? this.coverByPath[track.path] : "";
        var image = document.getElementById("mp-cover-image");
        var vinyl = document.getElementById("mp-vinyl");
        var duration = this.resolveDuration(track, meta);
        var durationMs = duration.value;
        var elapsedMs = status && typeof status.lastPlayTime === "number" &&
            status.lastPlayTime >= 0 ? status.lastPlayTime : -1;
        var percent = 0;
        var proportional = false;
        var sourceText;
        var value = status ? status.value : "IDLE";
        var info = this.library ? this.library.getInfo() : null;
        var fill = document.getElementById("mp-progress-fill");
        var knob = document.getElementById("mp-progress-knob");
        var strip = document.getElementById("mp-progress");

        if (image) {
            if (coverUrl) {
                image.src = coverUrl;
                image.style.display = "block";
                if (vinyl) { vinyl.style.display = "none"; }
            } else {
                image.src = "";
                image.style.display = "none";
                if (vinyl) { vinyl.style.display = "block"; }
            }
        }
        this.setElement("mp-track-title", meta ? meta.title : "Неизвестно");
        this.setElement("mp-title-source", meta ? meta.titleSource : "НЕИЗВЕСТНО");
        this.setElement("mp-track-artist", meta ? meta.artist : "Неизвестный исполнитель");
        this.setElement("mp-track-album", meta ? meta.album : "Неизвестный альбом");
        this.setElement("mp-genre", meta ? meta.genreLine : "—");
        this.setElement("mp-extra", meta ? meta.peopleLine : "—");
        this.setElement("mp-tags", meta ? meta.tagsText : "—");
        this.setElement("mp-elapsed", MusicMetadata.formatTime(elapsedMs));
        this.setElement("mp-duration", durationMs > 0 ?
            (duration.estimated || duration.kind === "OBSERVED_DURATION" ? "~" : "") +
            MusicMetadata.formatTime(durationMs) : "--:--");
        sourceText = this.durationStatusText(duration);
        if (value === "COMPLETED") {
            /* OnRenderingComplete is confirmed end-of-media evidence even when
               no numeric total was available. It is not a duration guess. */
            percent = 100;
            if (durationMs > 0) {
                sourceText = "КОНЕЦ · " + MusicMetadata.durationLabel(
                    duration.kind, duration.detail);
            } else {
                sourceText = "КОНЕЦ · " + this.durationStatusText(duration);
            }
        } else if ((duration.kind === "METADATA_DURATION" ||
                duration.kind === "PLAYER_DURATION") && durationMs > 0 && elapsedMs >= 0) {
            proportional = true;
            percent = Math.max(0, Math.min(100, (elapsedMs / durationMs) * 100));
        }
        this.setElement("mp-duration-source", sourceText);
        this.setElement("mp-duration-kind", duration.kind || "UNKNOWN_DURATION");
        if (strip) {
            strip.className = proportional ? "mp-progress" :
                "mp-progress mp-progress-elapsed-only";
        }
        if (fill) { fill.style.width = (proportional || value === "COMPLETED" ? percent : 0) + "%"; }
        if (knob) {
            knob.style.display = proportional || value === "COMPLETED" ? "block" : "none";
            knob.style.left = percent + "%";
        }
        this.setElement("mp-play-icon", value === "PLAYING" || value === "BUFFERING" ? "Ⅱ" : "▶");
        this.setElement("mp-usb-indicator", info && info.roots.length ? "USB ●" : "USB ·");
        this.setElement("mp-library-location", this.displayFolderName(this.path));
        this.setElement("mp-message-bar", this.message || "");
        this.updateSpin(status);
    },

    renderCardOnly: function () {
        var status = this.controller ? this.controller.getStatus() : null;

        this.renderCard(status);
    },
};
