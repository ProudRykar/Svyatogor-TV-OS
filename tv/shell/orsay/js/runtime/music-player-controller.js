/*
 * Svyatogor TV OS - Orsay Runtime
 * music-player-controller.js - Direct Native Player controller.
 *
 * ES5 only. No HTML5 Audio, no window.Player and no generic SEF Execute.
 * The controller uses only the methods confirmed on UE32ES6307:
 *   InitPlayer(path), StartPlayback(), Stop(), Pause(), Resume().
 *
 * OBJECT creation is copied from the TV-proven diagnostic probe: innerHTML
 * insertion into a rendered zero-size container. Callback properties are
 * assigned firmware-style strings ("PlayerEvtListener.OnXxx") while the actual
 * functions live on the global listener. Return values are recorded as call
 * results; PLAYING is entered only from OnBufferingComplete or increasing
 * OnCurrentPlayTime. OnCurrentPlayTime is the only progress source and is
 * ignored while paused/stopped/completed. The final observed time before
 * OnRenderingComplete is kept only as OBSERVED_DURATION, never as an exact
 * total and never as PLAYER_DURATION. No call is made on page load.
 */
var MusicPlayerController = (function () {

    var CLASSID = "clsid:SAMSUNG-INFOLINK-PLAYER";
    var OBJECT_ID = "music-player-native";
    var CONTAINER_ID = "music-player-object-container";
    var LISTENER_GLOBAL = "PlayerEvtListener";
    var ALLOWED_METHODS = ["InitPlayer", "StartPlayback", "Stop", "Pause", "Resume"];
    var CALLBACK_NAMES = [
        "OnConnectionFailed",
        "OnAuthenticationFailed",
        "OnStreamNotFound",
        "OnNetworkDisconnected",
        "OnRenderError",
        "OnRenderingComplete",
        "OnStreamInfoReady",
        "OnBufferingStart",
        "OnBufferingComplete",
        "OnBufferingProgress",
        "OnCurrentPlayTime",
        "OnResolutionChanged"
    ];
    var ERROR_CALLBACKS = {
        OnConnectionFailed: true,
        OnAuthenticationFailed: true,
        OnStreamNotFound: true,
        OnNetworkDisconnected: true,
        OnRenderError: true
    };

    function describe(error) {
        try {
            if (error && typeof error === "object") {
                return String(error.name || "Error") + ": " + String(error.message || error);
            }
            return String(error);
        } catch (nested) {
            return "unknown error";
        }
    }

    var DURATION_KINDS = {
        METADATA: "METADATA_DURATION",
        PLAYER: "PLAYER_DURATION",
        MPEG: "MPEG_ESTIMATED_DURATION",
        OBSERVED: "OBSERVED_DURATION",
        UNKNOWN: "UNKNOWN_DURATION"
    };
    var DURATION_RANK = {
        METADATA_DURATION: 0,
        PLAYER_DURATION: 1,
        MPEG_ESTIMATED_DURATION: 2,
        OBSERVED_DURATION: 3,
        UNKNOWN_DURATION: 4
    };

    function pickDuration(candidates) {
        var index;
        var item;
        var rank;
        var value;
        var best = null;
        var bestRank = 99;

        if (typeof MusicMetadata !== "undefined" && MusicMetadata &&
                typeof MusicMetadata.selectDuration === "function") {
            return MusicMetadata.selectDuration(candidates);
        }
        for (index = 0; index < candidates.length; index += 1) {
            item = candidates[index];
            rank = DURATION_RANK[item.kind];
            value = Number(item.value);
            if (typeof rank !== "number" || !isFinite(value) || value <= 0) {
                continue;
            }
            if (rank < bestRank) {
                bestRank = rank;
                best = {kind: item.kind, value: Math.floor(value),
                    detail: item.detail || "", estimated: !!item.estimated};
            }
        }
        return best || {kind: DURATION_KINDS.UNKNOWN, value: 0,
            detail: "НЕТ ИСТОЧНИКА", estimated: false};
    }

    function sourceKind(source) {
        var text = String(source || "");

        if (text.indexOf("PLAYER") !== -1) {
            return DURATION_KINDS.PLAYER;
        }
        if (text.indexOf("MPEG") !== -1 || text.indexOf("ОЦЕНКА MP3") !== -1) {
            return DURATION_KINDS.MPEG;
        }
        if (text.indexOf("OBSERVED") !== -1 || text.indexOf("НАБЛЮДЁНО") !== -1) {
            return DURATION_KINDS.OBSERVED;
        }
        return DURATION_KINDS.METADATA;
    }

    function durationFromTrack(track) {
        var tags = track && track.tags && typeof track.tags === "object" ?
            track.tags : null;
        var candidates = [];
        var tagValue;
        var trackValue;
        var kind;

        if (tags) {
            tagValue = MusicPlayerController.durationMs(tags.length);
            if (tagValue > 0) {
                kind = tags.durationKind;
                if (kind !== DURATION_KINDS.METADATA && kind !== DURATION_KINDS.PLAYER &&
                        kind !== DURATION_KINDS.MPEG && kind !== DURATION_KINDS.OBSERVED) {
                    kind = DURATION_KINDS.METADATA;
                }
                candidates.push({kind: kind, value: tagValue,
                    detail: String(tags.durationSource || "ID3 TLEN"),
                    estimated: !!tags.durationEstimated});
            }
        }
        trackValue = MusicPlayerController.durationMs(track && track.durationMs);
        if (trackValue > 0) {
            kind = track.durationKind || sourceKind(track.durationSource);
            candidates.push({kind: kind, value: trackValue,
                detail: String(track.durationSource || ""),
                estimated: !!track.durationEstimated});
        }
        return pickDuration(candidates);
    }

    function trackSnapshot(track) {
        var duration;

        if (!track) {
            return null;
        }
        duration = durationFromTrack(track);
        return {
            path: String(track.path || ""),
            name: String(track.name || track.path || ""),
            supported: track.supported !== false,
            size: typeof track.size === "undefined" || track.size === null ?
                null : String(track.size),
            folder: String(track.folder || ""),
            durationMs: duration.value > 0 ? String(duration.value) : "",
            durationKind: duration.value > 0 ? duration.kind : "",
            durationDetail: duration.value > 0 ? duration.detail : "",
            durationSource: duration.value > 0 ? duration.detail : "",
            tags: track.tags && typeof track.tags === "object" ? track.tags : null
        };
    }

    MusicPlayerController.durationMs = function (value) {
        var number = Number(value);

        if (value === "" || value === null || typeof value === "undefined") {
            return 0;
        }
        return isFinite(number) && number > 0 ? Math.floor(number) : 0;
    };

    MusicPlayerController.DURATION_KINDS = DURATION_KINDS;

    function MusicPlayerController(options) {
        var settings = options || {};

        this.mockMode = !!settings.mockMode;
        this.stateModule = settings.stateModule || MusicPlayerState;
        this.state = this.stateModule.create();
        this.queue = settings.queue || null;
        this.onChange = typeof settings.onChange === "function" ? settings.onChange : null;
        this.object = null;
        this.listener = null;
        this.callbacksInstalled = [];
        this.callLog = [];
        this.callbackLog = [];
        this.advanceTimer = null;
        this.lastPlayTime = -1;
        /* End times learned from OnCurrentPlayTime just before
           OnRenderingComplete. They are OBSERVED_DURATION only: approximate
           evidence, never a confirmed total and never PLAYER_DURATION. */
        this.observedDurations = {};
        this.destroyed = false;
    }

    MusicPlayerController.CLASSID = CLASSID;
    MusicPlayerController.OBJECT_ID = OBJECT_ID;
    MusicPlayerController.CALLBACK_NAMES = CALLBACK_NAMES;

    MusicPlayerController.prototype.notify = function (reason) {
        if (this.onChange) {
            this.onChange(reason, this.getStatus());
        }
    };

    MusicPlayerController.prototype.setState = function (value, reason) {
        this.stateModule.set(this.state, value, reason);
        this.notify(reason);
        return this.state.value;
    };

    MusicPlayerController.prototype.fail = function (reason) {
        this.stateModule.fail(this.state, reason);
        this.notify(reason);
        return false;
    };

    MusicPlayerController.prototype.getStatus = function () {
        var snapshot = this.stateModule.snapshot(this.state);

        snapshot.objectCreated = !!this.object;
        snapshot.callbacksInstalled = this.callbacksInstalled.slice(0);
        snapshot.queue = this.queue ? this.queue.getSnapshot() : null;
        snapshot.calls = this.callLog.length;
        snapshot.lastCallback = this.state.lastCallback;
        snapshot.lastPlayTime = this.lastPlayTime;
        snapshot.mockMode = this.mockMode;
        return snapshot;
    };

    MusicPlayerController.prototype.getCallLog = function () {
        return this.callLog.slice(0);
    };

    MusicPlayerController.prototype.getCallbackLog = function () {
        return this.callbackLog.slice(0);
    };

    MusicPlayerController.prototype.getContainer = function () {
        var container;
        var body;

        if (!document || typeof document.getElementById !== "function") {
            return null;
        }
        container = document.getElementById(CONTAINER_ID);
        if (container) {
            return container;
        }
        if (typeof document.createElement !== "function") {
            return null;
        }
        container = document.createElement("div");
        container.id = CONTAINER_ID;
        /* Rendered but zero-sized: display:none prevented NPAPI scripting. */
        container.setAttribute("style", "width:0px;height:0px;overflow:hidden;");
        body = document.body || document.documentElement;
        if (!body || typeof body.appendChild !== "function") {
            return null;
        }
        body.appendChild(container);
        return document.getElementById(CONTAINER_ID) || container;
    };

    MusicPlayerController.prototype.createObject = function () {
        var container;
        var inserted;

        if (this.object) {
            return {ok: true, object: this.object};
        }
        if (this.mockMode) {
            return {ok: false, error: "MOCK MODE · no native OBJECT was created"};
        }
        if (!document || typeof document.createElement !== "function") {
            return {ok: false, error: "document.createElement unavailable"};
        }
        container = this.getContainer();
        if (!container) {
            return {ok: false, error: "hidden OBJECT container unavailable"};
        }
        try {
            /* Exact TV-proven markup. createElement + absolute positioning did
               not expose scriptable Player methods on UE32ES6307. */
            container.innerHTML = '<OBJECT id="' + OBJECT_ID + '" classid="' + CLASSID +
                '" style="width:0px;height:0px;display:block;"></OBJECT>';
            inserted = document.getElementById(OBJECT_ID);
        } catch (error) {
            return {ok: false, error: "OBJECT insertion threw " + describe(error)};
        }
        if (!inserted) {
            return {ok: false, error: "OBJECT not found after insertion"};
        }
        this.object = inserted;
        return {ok: true, object: inserted};
    };

    MusicPlayerController.prototype.getListener = function () {
        var globalObject;
        var index;
        var self = this;
        var name;

        if (typeof window === "undefined" || !window) {
            return null;
        }
        globalObject = window[LISTENER_GLOBAL];
        if (!globalObject || typeof globalObject !== "object") {
            globalObject = {};
            window[LISTENER_GLOBAL] = globalObject;
        }
        for (index = 0; index < CALLBACK_NAMES.length; index += 1) {
            name = CALLBACK_NAMES[index];
            globalObject[name] = (function (callbackName) {
                return function () {
                    self.handleCallback(callbackName, Array.prototype.slice.call(arguments));
                };
            }(name));
        }
        this.listener = globalObject;
        return globalObject;
    };

    MusicPlayerController.prototype.installCallbacks = function () {
        var names = [];
        var index;
        var name;
        var assigned;

        if (!this.object) {
            return {ok: false, installed: names, error: "no Player OBJECT"};
        }
        if (!this.getListener()) {
            return {ok: false, installed: names, error: "listener global unavailable"};
        }
        for (index = 0; index < CALLBACK_NAMES.length; index += 1) {
            name = CALLBACK_NAMES[index];
            try {
                /* Firmware contract: the OBJECT property receives a string
                   path; the handler function lives on PlayerEvtListener. */
                this.object[name] = LISTENER_GLOBAL + "." + name;
                assigned = this.object[name];
            } catch (error) {
                assigned = null;
            }
            if (assigned === LISTENER_GLOBAL + "." + name) {
                names.push(name);
            }
        }
        this.callbacksInstalled = names.slice(0);
        return {ok: names.length > 0, installed: names.slice(0)};
    };

    MusicPlayerController.prototype.call = function (method, args) {
        var record;
        var result;
        var fn;

        args = args || [];
        record = {
            method: method,
            args: args.slice(0),
            called: false,
            ok: false,
            returned: null,
            error: null,
            generation: this.state.generation,
            at: new Date().getTime()
        };
        if (ALLOWED_METHODS.indexOf(method) === -1) {
            record.error = "BLOCKED · method not allow-listed";
            this.callLog.push(record);
            return record;
        }
        if (this.mockMode) {
            record.error = "MOCK · native method not called";
            this.callLog.push(record);
            return record;
        }
        if (!this.object) {
            record.error = "no Player OBJECT";
            this.callLog.push(record);
            return record;
        }
        try {
            fn = this.object[method];
        } catch (error) {
            record.error = "property read threw " + describe(error);
            this.callLog.push(record);
            return record;
        }
        if (typeof fn !== "function") {
            record.error = "method is not a function";
            this.callLog.push(record);
            return record;
        }
        try {
            result = fn.apply(this.object, args.slice(0));
            record.called = true;
            record.returned = typeof result === "undefined" ? null : result;
            record.ok = result === 1 || result === true;
            if (!record.ok) {
                record.error = "unexpected return value";
            }
        } catch (error) {
            record.called = true;
            record.error = "call threw " + describe(error);
        }
        this.callLog.push(record);
        return record;
    };

    MusicPlayerController.prototype.prepare = function () {
        var created;
        var callbacks;

        created = this.createObject();
        if (!created.ok) {
            return {ok: false, error: created.error};
        }
        callbacks = this.installCallbacks();
        if (!callbacks.ok) {
            return {ok: false, error: "callback installation failed"};
        }
        return {ok: true};
    };

    MusicPlayerController.prototype.play = function (track) {
        var snapshot = trackSnapshot(track);
        var prepared;
        var initCall;
        var startCall;
        var observed;

        if (snapshot && snapshot.path &&
                !MusicPlayerController.durationMs(snapshot.durationMs)) {
            observed = this.observedDurations[snapshot.path];
            if (observed > 0) {
                snapshot.durationMs = String(observed);
                snapshot.durationKind = DURATION_KINDS.OBSERVED;
                snapshot.durationDetail = "ПРИБЛИЗИТЕЛЬНО";
                snapshot.durationSource = "OBSERVED_DURATION · ПРИБЛИЗИТЕЛЬНО";
            }
        }
        if (this.destroyed) {
            return this.fail("controller was destroyed");
        }
        if (this.stateModule.isBusy(this.state)) {
            return this.fail("BLOCKED · already initializing");
        }
        if (!snapshot || !snapshot.path) {
            return this.fail("BLOCKED · no track path");
        }
        if (snapshot.supported === false) {
            return this.fail("Формат файла не проверен на этом телевизоре");
        }

        if (this.advanceTimer !== null) {
            clearTimeout(this.advanceTimer);
            this.advanceTimer = null;
        }
        if (this.stateModule.canStop(this.state)) {
            this.call("Stop", []);
        }
        this.state.generation += 1;
        this.lastPlayTime = -1;
        this.state.track = snapshot;
        this.state.lastCallback = null;
        this.setState(this.stateModule.STATES.INITIALIZING,
            "generation " + this.state.generation + " · InitPlayer");

        if (this.mockMode) {
            this.fail("MOCK · native playback is not available");
            return false;
        }
        prepared = this.prepare();
        if (!prepared.ok) {
            return this.fail(prepared.error);
        }
        initCall = this.call("InitPlayer", [snapshot.path]);
        if (!initCall.ok) {
            return this.fail("InitPlayer failed: " + (initCall.error || "unknown"));
        }
        startCall = this.call("StartPlayback", []);
        if (!startCall.ok) {
            this.call("Stop", []);
            return this.fail("StartPlayback failed: " + (startCall.error || "unknown"));
        }
        this.setState(this.stateModule.STATES.BUFFERING, "StartPlayback returned; awaiting callback");
        return true;
    };

    MusicPlayerController.prototype.pause = function () {
        var result;

        if (!this.stateModule.canPause(this.state)) {
            return false;
        }
        result = this.call("Pause", []);
        if (!result.ok) {
            return this.fail("Pause failed: " + (result.error || "unknown"));
        }
        this.setState(this.stateModule.STATES.PAUSED, "Pause()");
        return true;
    };

    MusicPlayerController.prototype.resume = function () {
        var result;

        if (!this.stateModule.canResume(this.state)) {
            return false;
        }
        result = this.call("Resume", []);
        if (!result.ok) {
            return this.fail("Resume failed: " + (result.error || "unknown"));
        }
        this.setState(this.stateModule.STATES.BUFFERING, "Resume(); awaiting callback");
        return true;
    };

    MusicPlayerController.prototype.stop = function (reason) {
        var result;

        if (this.advanceTimer !== null) {
            clearTimeout(this.advanceTimer);
            this.advanceTimer = null;
        }
        if (!this.stateModule.canStop(this.state)) {
            this.setState(this.stateModule.STATES.STOPPED, reason || "already stopped");
            return true;
        }
        result = this.call("Stop", []);
        if (!result.ok && !this.mockMode) {
            return this.fail("Stop failed: " + (result.error || "unknown"));
        }
        this.state.generation += 1;
        this.lastPlayTime = -1;
        this.setState(this.stateModule.STATES.STOPPED, reason || "Stop()");
        return true;
    };

    MusicPlayerController.prototype.recordCallback = function (name, args) {
        var record = {
            callback: name,
            args: args.slice(0, 4),
            generation: this.state.generation,
            state: this.state.value,
            at: new Date().getTime()
        };

        this.state.lastCallback = record;
        this.callbackLog.push(record);
        if (this.callbackLog.length > 200) {
            this.callbackLog.shift();
        }
        return record;
    };

    MusicPlayerController.prototype.handleCallback = function (name, args) {
        var record;
        var value;
        var next;

        if (this.destroyed || CALLBACK_NAMES.indexOf(name) === -1) {
            return false;
        }
        record = this.recordCallback(name, args || []);
        if (this.state.value === this.stateModule.STATES.IDLE ||
                this.state.value === this.stateModule.STATES.STOPPED) {
            return false;
        }

        if (ERROR_CALLBACKS[name]) {
            return this.fail(name + ": " + String((args && args[0]) || "native error"));
        }
        if (name === "OnRenderingComplete") {
            if (this.lastPlayTime > 0 && this.state.track && this.state.track.path &&
                    this.state.track.durationKind !== DURATION_KINDS.METADATA &&
                    this.state.track.durationKind !== DURATION_KINDS.PLAYER &&
                    this.state.track.durationKind !== DURATION_KINDS.MPEG) {
                this.observedDurations[this.state.track.path] = this.lastPlayTime;
                this.state.track.durationMs = String(this.lastPlayTime);
                this.state.track.durationKind = DURATION_KINDS.OBSERVED;
                this.state.track.durationDetail = "ПРИБЛИЗИТЕЛЬНО";
                this.state.track.durationSource = "OBSERVED_DURATION · ПРИБЛИЗИТЕЛЬНО";
            }
            this.setState(this.stateModule.STATES.COMPLETED, "OnRenderingComplete");
            if (this.queue && this.queue.mode === "sequence" && this.queue.items.length > 1) {
                this.scheduleAdvance();
            }
            return true;
        }
        if (name === "OnResolutionChanged") {
            return true;
        }
        if (name === "OnBufferingStart" || name === "OnBufferingProgress") {
            if (this.state.value !== this.stateModule.STATES.PAUSED) {
                this.setState(this.stateModule.STATES.BUFFERING, name);
            }
            return true;
        }
        if (name === "OnBufferingComplete") {
            if (this.state.value !== this.stateModule.STATES.PAUSED &&
                    this.state.value !== this.stateModule.STATES.STOPPED) {
                this.setState(this.stateModule.STATES.PLAYING, "OnBufferingComplete");
            }
            return true;
        }
        if (name === "OnStreamInfoReady") {
            if (this.state.value === this.stateModule.STATES.INITIALIZING) {
                this.setState(this.stateModule.STATES.BUFFERING, "OnStreamInfoReady");
            }
            return true;
        }
        if (name === "OnCurrentPlayTime") {
            /* Progress has exactly one source. Frozen/stopped states must not
               absorb trailing native time callbacks, otherwise resume jumps. */
            if (this.state.value !== this.stateModule.STATES.INITIALIZING &&
                    this.state.value !== this.stateModule.STATES.BUFFERING &&
                    this.state.value !== this.stateModule.STATES.PLAYING) {
                return false;
            }
            value = Number(args && args[0]);
            if (!isFinite(value) || value < 0) {
                return false;
            }
            /* Native has no session identifier. A decreasing time is the
               only reliable sign of a stale callback from an earlier track. */
            if (value + 50 < this.lastPlayTime) {
                return false;
            }
            this.lastPlayTime = value;
            this.setState(this.stateModule.STATES.PLAYING, "OnCurrentPlayTime " + value);
            return true;
        }
        return false;
    };

    MusicPlayerController.prototype.scheduleAdvance = function () {
        var self = this;
        var generation = this.state.generation;

        if (this.advanceTimer !== null) {
            return;
        }
        this.advanceTimer = setTimeout(function () {
            self.advanceTimer = null;
            if (self.destroyed || self.state.generation !== generation) {
                return;
            }
            if (self.state.value !== self.stateModule.STATES.COMPLETED) {
                return;
            }
            var nextTrack = self.queue ? self.queue.next() : null;
            if (nextTrack) {
                self.play(nextTrack);
            }
        }, 500);
    };

    MusicPlayerController.prototype.next = function () {
        var track;

        if (!this.queue || !this.queue.items.length) {
            return false;
        }
        track = this.queue.mode === "repeat-one" ? this.queue.current() : this.queue.next();
        return this.play(track);
    };

    MusicPlayerController.prototype.previous = function () {
        var track;

        if (!this.queue || !this.queue.items.length) {
            return false;
        }
        track = this.queue.mode === "repeat-one" ? this.queue.current() : this.queue.previous();
        return this.play(track);
    };

    MusicPlayerController.prototype.playCurrent = function () {
        return this.play(this.queue ? this.queue.current() : null);
    };

    MusicPlayerController.prototype.destroy = function () {
        var index;
        var name;

        if (this.destroyed) {
            return;
        }
        this.destroyed = true;
        if (this.advanceTimer !== null) {
            clearTimeout(this.advanceTimer);
            this.advanceTimer = null;
        }
        if (this.stateModule.canStop(this.state) && !this.mockMode) {
            this.call("Stop", []);
        }
        if (this.listener) {
            for (index = 0; index < CALLBACK_NAMES.length; index += 1) {
                name = CALLBACK_NAMES[index];
                this.listener[name] = (function () { return function () { return false; }; }());
            }
        }
        try {
            if (document && typeof document.getElementById === "function") {
                var container = document.getElementById(CONTAINER_ID);
                if (container && document.getElementById(OBJECT_ID)) {
                    container.innerHTML = "";
                }
            }
        } catch (error) {
            /* Page unload may already have torn down the document. */
        }
        this.object = null;
        this.listener = null;
        this.callbacksInstalled = [];
        this.setState(this.stateModule.STATES.IDLE, "destroyed · handlers released");
    };

    return MusicPlayerController;
}());

var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};
Svyatogor.Runtime.MusicPlayerController = MusicPlayerController;
