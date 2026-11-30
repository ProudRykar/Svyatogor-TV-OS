/*
 * Svyatogor TV OS - Orsay Runtime
 * player-native-probe.js - isolated experimental Player probe.
 *
 * ES5 only. Legacy WebKit compatible. This module is separate from the
 * working USB Media Browser and from the registration-only Player API
 * Discovery model. It never runs automatically: every action is gated by an
 * explicit ENTER. State-changing calls are additionally locked behind a
 * signature registry; an unconfirmed signature produces BLOCKED, not a guess.
 *
 * The module only observes Direct NPAPI Player and Generic SEF. It does not
 * call Execute(), does not open external streams and does not modify USB.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var CATEGORY = "PLAYER_NATIVE_PROBE";
    var CONTAINER_ID = "pnp-native-container";
    var DIRECT_ID = "pnp-direct-player";
    var SEF_ID = "pnp-sef-player";
    var PAD_DIRECT_ID = "padDirectPlayer";
    var PAD_SEF_ID = "padPlayerSef112";
    /* Firmware assigns string callback paths to the direct NPAPI object, not
       JS function references; keep the same convention on UE32ES6307. */
    var LISTENER_GLOBAL = "PlayerEvtListener";

    var DIRECT_CLASSID = "clsid:SAMSUNG-INFOLINK-PLAYER";
    var SEF_CLASSID = "clsid:SAMSUNG-INFOLINK-SEF";

    var TEST_DIR = "/dtv/usb/sda/АнимациЯ";
    var TEST_NAME = "АнимациЯ - Ильич.mp3";
    var TEST_FILE = TEST_DIR + "/" + TEST_NAME;

    var MAX_STRING = 1600;
    var MAX_PROPS = 40;
    var MAX_LOG_LINES = 120;

    var ACTIONS = [
        {id: "inspect-direct", title: "01 · INSPECT DIRECT PLAYER",
            note: "Read-only typeof surface of an existing Direct NPAPI OBJECT · no call"},
        {id: "inspect-sef", title: "02 · INSPECT GENERIC SEF",
            note: "Read-only typeof surface of an existing SEF OBJECT · no Open/Execute"},
        {id: "create-direct", title: "03 · CREATE DIRECT PLAYER",
            note: DIRECT_CLASSID + " · create only, no Player method is called"},
        {id: "initialize", title: "04 · INITIALIZE PLAYER",
            note: "Locked until InitPlayer signature is confirmed · user-gated call"},
        {id: "playback", title: "05 · RUN PLAYBACK TEST",
            note: "Locked until Play signature and USB test file are confirmed · one short run"},
        {id: "stop", title: "06 · STOP PLAYBACK",
            note: "Locked until Stop signature and a started test are confirmed"},
        {id: "report", title: "07 · EXPORT DIAGNOSTIC REPORT",
            note: "On-screen log + Bridge event · no Player command"}
    ];

    var PROBE_SURFACE = [
        "Open", "Execute", "HasMethod", "SefClientHasMethod",
        "InitPlayer", "Play", "StartPlayback", "ResumePlay",
        "Pause", "Resume", "Stop", "GetDuration",
        "OnEvent", "OnConnectionFailed", "OnAuthenticationFailed",
        "OnStreamNotFound", "OnNetworkDisconnected", "OnRenderError",
        "OnRenderingComplete", "OnStreamInfoReady", "OnBufferingStart",
        "OnBufferingComplete", "OnBufferingProgress", "OnCurrentPlayTime",
        "OnResolutionChanged"
    ];

    /* Direct-object event properties from decoded service.videocore.js:817-828.
       Assigning handlers is part of the user-gated probe, not an automatic call. */
    var DIRECT_EVENTS = [
        "OnConnectionFailed", "OnAuthenticationFailed", "OnStreamNotFound",
        "OnNetworkDisconnected", "OnRenderError", "OnRenderingComplete",
        "OnStreamInfoReady", "OnBufferingStart", "OnBufferingComplete",
        "OnBufferingProgress", "OnCurrentPlayTime", "OnResolutionChanged"
    ];

    /*
     * A plan is the only way this module may change Player state. Each entry
     * has a concrete source and exact arguments. Raw local-path acceptance on
     * UE32ES6307 remains UNCONFIRMED even though the signatures are verified.
     */
    var SIGNATURE_PLANS = {
        initPlayer: {
            confirmed: true,
            source: "PLAYER_172 PDF:252-259 · decoded service.videocore.js:163,172 · " +
                "REA native InitPlayer@0x14ef8 wrapper",
            note: "InitPlayer(url) initializes only; the documented return is always true. " +
                "The exact test file is verified before this call. Local-path acceptance is UNCONFIRMED.",
            callbacks: DIRECT_EVENTS,
            calls: [{method: "InitPlayer", args: [TEST_FILE]}]
        },
        play: {
            confirmed: true,
            source: "PLAYER_172 PDF:297,313 · decoded service.videocore.js:185,194 · " +
                "REA native StartPlayback@0x153e4 with zero-argument dispatcher default",
            note: "StartPlayback() starts initialized content; zero arguments are documented. " +
                "GetDuration() is read-only and its failure convention is conflicting, so it is optional.",
            calls: [
                {method: "StartPlayback", args: []},
                {method: "GetDuration", args: [], optional: true}
            ]
        },
        stop: {
            confirmed: true,
            source: "decoded service.videocore.js:237,246 · PLAYER_172 PDF:317 · " +
                "REA native Stop@0x15d18 wrapper",
            note: "Stop() takes no arguments and is required before exit.",
            calls: [{method: "Stop", args: []}]
        },
        getDuration: {
            confirmed: true,
            source: "PLAYER_172 PDF:436-444 · decoded service.videocore.js:360,364 · " +
                "REA native GetDuration@0x17d18",
            note: "Observation only. Documented return is seconds/-1; native wrapper is " +
                "boolean with output parameter. Called only as an optional read-only step after StartPlayback.",
            calls: [{method: "GetDuration", args: []}]
        },
        sefExecute: {
            confirmed: false,
            source: "UNCONFIRMED",
            note: "Generic SEF Execute command acceptance on UE32ES6307 is not established. " +
                "This module never calls Execute.",
            calls: []
        }
    };

    var SIGNATURE_ORDER = [
        "initPlayer", "play", "stop", "getDuration", "sefExecute"
    ];

    var state = {
        selected: 0,
        mockMode: false,
        sessionId: null,
        results: [],
        callLog: [],
        callbackLog: [],
        callbacksInstalled: [],
        logLines: [],
        directObject: null,
        sefObject: null,
        directSurface: null,
        sefSurface: null,
        directCreated: false,
        fileVerification: null,
        initResult: null,
        playbackResult: null,
        stopResult: null,
        lastAction: null,
        bridgeSummary: "DISABLED · LOCAL ONLY"
    };

    function freshResult(mockMode) {
        return {
            status: mockMode ? "STUB_ONLY · NOT EXECUTED" : "UNCONFIRMED · NOT RUN",
            details: mockMode ?
                "Synthetic row. PC Mock creates no OBJECT and calls no Player method." :
                "UP/DOWN selects this action; ENTER runs it."
        };
    }

    function reset(mockMode, sessionId) {
        var index;

        state.mockMode = !!mockMode;
        state.sessionId = sessionId || null;
        state.selected = 0;
        state.results = [];
        state.callLog = [];
        state.callbackLog = [];
        state.callbacksInstalled = [];
        state.logLines = [];
        state.directObject = null;
        state.sefObject = null;
        state.directSurface = null;
        state.sefSurface = null;
        state.directCreated = false;
        state.fileVerification = null;
        state.initResult = null;
        state.playbackResult = null;
        state.stopResult = null;
        state.lastAction = null;
        state.bridgeSummary = "DISABLED · LOCAL ONLY";
        for (index = 0; index < ACTIONS.length; index += 1) {
            state.results.push(freshResult(state.mockMode));
        }
    }

    function describeError(error) {
        if (!error) { return "unknown error"; }
        if (error.name && error.message) { return error.name + ": " + error.message; }
        return String(error);
    }

    function shortText(value) {
        var text;

        try {
            text = typeof value === "string" ? value : String(value);
        } catch (error) {
            return "<unreadable>";
        }
        if (text.length > MAX_STRING) {
            return text.substring(0, MAX_STRING) + "…";
        }
        return text;
    }

    function timestamp() {
        var result = {ok: false, value: "unknown"};

        try {
            if (typeof Date.prototype.toISOString === "function") {
                result.value = new Date().toISOString();
            } else {
                result.value = new Date().toUTCString();
            }
            result.ok = true;
        } catch (error) {
            result.value = "unknown (" + describeError(error) + ")";
        }
        return result.value;
    }

    function guard(fn, fallback) {
        try {
            return {ok: true, value: fn(), error: null};
        } catch (error) {
            return {ok: false, value: fallback, error: describeError(error)};
        }
    }

    function propertyNames(object) {
        var names = [];
        var name;
        var hasOwn;

        if (object === null || typeof object === "undefined") { return names; }
        hasOwn = guard(function () {
            return Object.prototype.hasOwnProperty;
        }, null);
        for (name in object) {
            if (!hasOwn.ok || !hasOwn.value || hasOwn.value.call(object, name)) {
                if (names.length < MAX_PROPS) { names.push(name); }
            }
        }
        return names;
    }

    function typeOfProperty(object, name) {
        var result = guard(function () {
            var value = object[name];

            if (typeof value === "function") {
                return "function" + (value.name ? " · name=" + value.name : "");
            }
            if (value === null) { return "object · value=null"; }
            if (typeof value === "object") {
                return "object · value=" + shortText(String(value));
            }
            return typeof value + " · value=" + shortText(String(value));
        }, "unreadable");

        return result.ok ? result.value : "unreadable · " + result.error;
    }

    function inspectSurface(object) {
        var summary = {own: [], surface: [], ownCount: 0};
        var names;
        var index;
        var result;

        if (object === null || typeof object === "undefined") {
            summary.own.push("OBJECT ABSENT");
            return summary;
        }
        names = propertyNames(object);
        summary.ownCount = names.length;
        for (index = 0; index < names.length; index += 1) {
            summary.own.push({
                name: names[index],
                type: typeOfProperty(object, names[index])
            });
        }
        for (index = 0; index < PROBE_SURFACE.length; index += 1) {
            summary.surface.push({
                name: PROBE_SURFACE[index],
                type: typeOfProperty(object, PROBE_SURFACE[index])
            });
        }
        result = guard(function () {
            summary.typeof = typeof object;
            summary.string = String(object);
            return true;
        }, false);
        if (!result.ok) { summary.typeof = "unreadable"; }
        return summary;
    }

    function formatSurface(summary) {
        var lines = [];
        var index;
        var item;

        if (!summary) { return "NO SURFACE CAPTURED"; }
        lines.push("OBJECT typeof=" + summary.typeof + " · string=" + summary.string);
        lines.push("ownPropertyCount=" + summary.ownCount);
        for (index = 0; index < summary.own.length; index += 1) {
            item = summary.own[index];
            if (typeof item === "string") {
                lines.push(item);
            } else {
                lines.push("  own[" + item.name + "]=" + item.type);
            }
        }
        lines.push("PLAYER SURFACE (typed only, never called by inspection):");
        for (index = 0; index < summary.surface.length; index += 1) {
            item = summary.surface[index];
            lines.push("  " + item.name + "=" + item.type);
        }
        return lines.join("\n");
    }

    function emit(bridge, event, payload, level) {
        var name = level || "INFO";

        if (!bridge) { return false; }
        try {
            if (name === "ERROR" && typeof bridge.error === "function") {
                bridge.error(CATEGORY, event, payload);
            } else if (name === "WARN" && typeof bridge.warn === "function") {
                bridge.warn(CATEGORY, event, payload);
            } else if (typeof bridge.log === "function") {
                bridge.log(CATEGORY, event, payload);
            } else {
                return false;
            }
            return true;
        } catch (error) {
            return false;
        }
    }

    function updateBridgeSummary(bridge) {
        var result;
        var snapshot;

        if (!bridge || typeof bridge.getState !== "function") {
            state.bridgeSummary = "DISABLED · LOCAL ONLY";
            return;
        }
        result = guard(function () { return bridge.getState(); }, null);
        snapshot = result.ok ? result.value : null;
        if (snapshot && snapshot.enabled) {
            state.bridgeSummary = "ENABLED · " + snapshot.reason +
                " · queued=" + snapshot.queued + " · sent=" + snapshot.accepted;
        } else {
            state.bridgeSummary = "DISABLED · " +
                (snapshot && snapshot.reason ? snapshot.reason : "LOCAL ONLY");
        }
    }

    function setResult(index, status, details) {
        var full;
        var call;

        if (state.mockMode) {
            full = "STUB_ONLY · " + status;
        } else if (status.indexOf("BLOCKED") === 0 || status.indexOf("UNCONFIRMED") === 0) {
            full = status;
        } else {
            full = "CONFIRMED_ON_TV · " + status;
        }
        call = {
            sessionId: state.sessionId,
            action: ACTIONS[index] ? ACTIONS[index].id : "unknown",
            status: full,
            details: details
        };
        state.lastAction = index;
        state.results[index] = {
            status: full,
            details: "sessionId=" + state.sessionId + "\n" + details
        };
        state.callLog.push(call);
        if (state.callLog.length > MAX_LOG_LINES) {
            state.callLog.shift();
        }
    }

    function mockAction(index) {
        setResult(index, "NOT EXECUTED",
            "PC Mock Mode is inert. No OBJECT was created, no Player method was " +
            "called and no USB file was read. Verify this on UE32ES6307.");
    }

    function getContainer() {
        var container;
        var body;

        container = document.getElementById(CONTAINER_ID);
        if (container) { return container; }
        if (!document.createElement) { return null; }
        container = document.createElement("div");
        container.id = CONTAINER_ID;
        /* Same zero-sized but rendered container style as the working
           Player API Discovery screen; display:none prevented NPAPI scripting. */
        container.setAttribute("style", "width:0px;height:0px;overflow:hidden;");
        body = document.body || document.documentElement;
        if (!body || typeof body.appendChild !== "function") { return null; }
        body.appendChild(container);
        return document.getElementById(CONTAINER_ID) || container;
    }

    function createObject(id, classid) {
        var container;
        var inserted;

        if (typeof document.createElement !== "function") {
            return {ok: false, value: null, error: "document.createElement unavailable"};
        }
        container = getContainer();
        if (!container) {
            return {ok: false, value: null, error: "hidden container unavailable"};
        }
        /* Insert markup exactly like the already-confirmed PAD action 06;
           createElement + position:absolute produced a bare HTMLObjectElement
           without scriptable Player methods on UE32ES6307. */
        inserted = guard(function () {
            container.innerHTML = '<OBJECT id="' + id + '" classid="' + classid +
                '" style="width:0px;height:0px;display:block;"></OBJECT>';
            return document.getElementById(id);
        }, null);
        if (!inserted.ok || !inserted.value) {
            return {ok: false, value: null,
                error: inserted.ok ? "OBJECT NOT FOUND AFTER INSERT" : inserted.error};
        }
        return {ok: true, value: inserted.value, error: null};
    }

    function findObject(id) {
        var result = guard(function () {
            return document.getElementById(id);
        }, null);
        return result.ok ? result.value : null;
    }

    function refreshSignatures() {
        var summary = {};
        var index;
        var name;
        var plan;

        for (index = 0; index < SIGNATURE_ORDER.length; index += 1) {
            name = SIGNATURE_ORDER[index];
            plan = SIGNATURE_PLANS[name];
            summary[name] = {
                confirmed: !!(plan && plan.confirmed === true && plan.calls &&
                    plan.calls.length > 0),
                source: plan && plan.source ? plan.source : "UNCONFIRMED",
                note: plan && plan.note ? plan.note : "No verified signature; call is locked.",
                calls: plan && plan.calls ? plan.calls.length : 0
            };
        }
        return summary;
    }

    function planFor(name) {
        var plan = SIGNATURE_PLANS[name];

        if (!plan || plan.confirmed !== true || !plan.calls || !plan.calls.length) {
            return null;
        }
        return plan;
    }

    function lockedDetails(name) {
        var signature = refreshSignatures()[name];

        return "BLOCKED · SIGNATURE NOT CONFIRMED\n" +
            "method=" + name + "\n" +
            "source=" + (signature ? signature.source : "UNCONFIRMED") + "\n" +
            (signature && signature.note ? signature.note :
                "No call was sent. Add a verified signature before enabling this action.");
    }

    function flushBridge() {
        return guard(function () {
            if (bridgeRef && typeof bridgeRef.flush === "function") {
                bridgeRef.flush();
                return true;
            }
            return false;
        }, false).value === true;
    }

    function recordCallback(callbackName, suppliedArguments) {
        var args = [];
        var argIndex;
        var record;

        for (argIndex = 0; argIndex < suppliedArguments.length; argIndex += 1) {
            args.push(shortText(suppliedArguments[argIndex]));
        }
        record = {
            callback: callbackName,
            args: args,
            at: timestamp(),
            source: CATEGORY
        };
        state.callbackLog.push(record);
        if (state.callbackLog.length > MAX_LOG_LINES) {
            state.callbackLog.shift();
        }
        emit(bridgeRef, "PLAYER_EVENT", record);
        flushBridge();
        return record;
    }

    function callbackHandler(callbackName) {
        return function () {
            return recordCallback(callbackName, arguments);
        };
    }

    function ensureListener() {
        var existing;
        var listener;
        var index;

        existing = guard(function () {
            if (window && window[LISTENER_GLOBAL]) { return window[LISTENER_GLOBAL]; }
            if (typeof PlayerEvtListener !== "undefined" && PlayerEvtListener) {
                return PlayerEvtListener;
            }
            return null;
        }, null);
        listener = existing.ok && existing.value ? existing.value : guard(function () {
            if (!window) { return null; }
            window[LISTENER_GLOBAL] = window[LISTENER_GLOBAL] || {};
            return window[LISTENER_GLOBAL];
        }, null).value;
        if (!listener) { return null; }

        for (index = 0; index < DIRECT_EVENTS.length; index += 1) {
            if (typeof listener[DIRECT_EVENTS[index]] !== "function") {
                guard(function (name) {
                    listener[name] = callbackHandler(name);
                    return true;
                }(DIRECT_EVENTS[index]), false);
            }
        }
        return listener;
    }

    function installCallbacks(object, names) {
        var installed = [];
        var index;
        var name;
        var setResult;
        var listener = ensureListener();

        if (!object || !names || !names.length) { return installed; }
        if (!listener) {
            emit(bridgeRef, "CALLBACK_INSTALL_FAILED", {
                name: LISTENER_GLOBAL,
                error: "listener global unavailable"
            }, "ERROR");
            return installed;
        }
        emit(bridgeRef, "CALLBACKS_INSTALL_START", {
            listener: LISTENER_GLOBAL,
            names: names.slice(0)
        });
        flushBridge();
        for (index = 0; index < names.length; index += 1) {
            name = names[index];
            if (state.callbacksInstalled.indexOf(name) !== -1) { continue; }
            setResult = guard(function () {
                /* Firmware contract: the direct object receives a string path,
                   e.g. "PlayerEvtListener.OnStreamInfoReady", not a function. */
                object[name] = LISTENER_GLOBAL + "." + name;
                return {assigned: object[name], type: typeof object[name]};
            }, null);
            if (setResult.ok && setResult.value.type === "string") {
                installed.push({
                    name: name,
                    typeof: setResult.value.type,
                    assigned: setResult.value.assigned,
                    at: timestamp()
                });
            } else {
                emit(bridgeRef, "CALLBACK_INSTALL_FAILED", {
                    name: name,
                    error: setResult.ok ? "assigned value is not a string" : setResult.error
                }, "ERROR");
            }
        }
        for (index = 0; index < installed.length; index += 1) {
            state.callbacksInstalled.push(installed[index].name);
        }
        if (installed.length) {
            emit(bridgeRef, "CALLBACKS_INSTALLED", {installed: installed});
            flushBridge();
            state.callLog.push({
                sessionId: state.sessionId,
                action: "callbacks",
                status: "HANDLERS INSTALLED",
                details: installed
            });
        }
        return installed;
    }

    function invokeCall(object, entry, actionId) {
        var method = entry.method;
        var args = entry.args || [];
        var before = inspectSurface(object);
        var result;
        var after;
        var call;

        /* Emit the intent before entering NPAPI: a hard plugin crash cannot be
           caught in JS, so the Collector must still see what was about to run. */
        emit(bridgeRef, "METHOD_CALL_START", {
            action: actionId,
            method: method,
            args: args.slice(0),
            at: timestamp()
        });
        flushBridge();
        result = guard(function () {
            if (typeof object[method] !== "function") {
                return {called: false, ok: false, error: "typeof " + method + " is not function"};
            }
            var returned = object[method].apply(object, args);
            return {
                called: true,
                ok: true,
                returned: returned,
                type: typeof returned
            };
        }, {called: false, ok: false, error: "unknown"});

        after = inspectSurface(object);
        call = {
            sessionId: state.sessionId,
            action: actionId,
            method: method,
            args: args.slice(0),
            at: timestamp(),
            called: !!(result.value && result.value.called),
            ok: !!(result.ok && result.value && result.value.ok),
            returned: result.value && result.value.returned !== undefined ?
                shortText(result.value.returned) : null,
            returnedType: result.value && result.value.type ? result.value.type : "undefined",
            error: !result.ok ? result.error :
                (result.value && result.value.error ? result.value.error : null),
            surfaceChanged: formatSurface(before) !== formatSurface(after)
        };
        state.callLog.push(call);
        if (state.callLog.length > MAX_LOG_LINES) {
            state.callLog.shift();
        }
        emit(bridgeRef, "METHOD_CALL", {
            action: actionId,
            method: method,
            args: args,
            called: call.called,
            ok: call.ok,
            returned: call.returned,
            returnedType: call.returnedType,
            error: call.error,
            at: call.at
        }, call.ok ? "INFO" : "ERROR");
        return call;
    }

    function runPlan(object, name, actionId) {
        var plan = planFor(name);
        var results = [];
        var callbacks = [];
        var index;
        var call;

        if (!object) {
            return {ok: false, results: results, callbacks: callbacks, error: "NO OBJECT"};
        }
        if (!plan) {
            return {ok: false, results: results, callbacks: callbacks, error: lockedDetails(name)};
        }
        callbacks = installCallbacks(object, plan.callbacks);
        for (index = 0; index < plan.calls.length; index += 1) {
            call = invokeCall(object, plan.calls[index], actionId);
            call.optional = !!plan.calls[index].optional;
            results.push(call);
            if (!call.ok && !call.optional) {
                return {ok: false, results: results, callbacks: callbacks, error: call.error};
            }
        }
        return {ok: true, results: results, callbacks: callbacks, error: null};
    }

    function formatCalls(outcome, planName) {
        var lines = [];
        var index;
        var call;

        if (!outcome) { return "NO CALL RECORDED"; }
        lines.push("plan=" + planName + " · ok=" + outcome.ok);
        if (outcome.callbacks && outcome.callbacks.length) {
            lines.push("callbacks=" + outcome.callbacks.map(function (item) {
                return item.name + ":" + item.typeof;
            }).join(", "));
        }
        if (outcome.error) { lines.push("error=" + outcome.error); }
        for (index = 0; index < outcome.results.length; index += 1) {
            call = outcome.results[index];
            lines.push("call=" + call.method + "(" + shortText(call.args.join(", ")) + ")" +
                " · called=" + call.called + " · returned=" + call.returned +
                " (" + call.returnedType + ") · optional=" + !!call.optional +
                " · at=" + call.at +
                (call.error ? " · error=" + call.error : ""));
        }
        return lines.join("\n");
    }

    /* Same candidate/acquisition algorithm as the working USB Media Browser:
       bare global first, then window/self/top mirrors; direct readDir before a
       guarded construction, including JSC host objects reported as "object". */
    function readDirType(value) {
        var result = guard(function () { return typeof value.readDir; }, null);

        return result.ok ? result.value : "throw";
    }

    function fileSystemCandidates() {
        var candidates = [];
        var names = ["FileSystem", "window.FileSystem", "self.FileSystem", "top.FileSystem"];
        var index;
        var source;
        var value;

        for (index = 0; index < names.length; index += 1) {
            source = names[index];
            value = guard(function () {
                if (source === "FileSystem") {
                    return typeof FileSystem === "undefined" ? null : FileSystem;
                }
                if (source === "window.FileSystem") {
                    return window && typeof window.FileSystem !== "undefined" ?
                        window.FileSystem : null;
                }
                if (source === "self.FileSystem") {
                    return typeof self !== "undefined" && self &&
                        typeof self.FileSystem !== "undefined" ? self.FileSystem : null;
                }
                return typeof top !== "undefined" && top &&
                    typeof top.FileSystem !== "undefined" ? top.FileSystem : null;
            }, null);
            if (value.ok && value.value) {
                candidates.push({name: source, value: value.value});
            }
        }
        return candidates;
    }

    function acquireFileSystem() {
        var candidates = fileSystemCandidates();
        var attempts = [];
        var outcome = {source: null, mode: null, object: null, attempts: attempts};
        var index;
        var candidate;
        var value;
        var readType;
        var construction;
        var instance;

        for (index = 0; index < candidates.length; index += 1) {
            candidate = candidates[index];
            value = candidate.value;
            readType = readDirType(value);
            attempts.push(candidate.name + ": typeof=" + typeof value +
                " readDir=" + readType);
            if (readType === "function") {
                outcome.source = candidate.name;
                outcome.mode = "direct object";
                outcome.object = value;
                return outcome;
            }
            if (typeof value !== "function" && typeof value !== "object") {
                attempts.push(candidate.name + ": not constructible type");
                continue;
            }
            construction = guard(function () { return new value(); }, null);
            if (!construction.ok) {
                attempts.push(candidate.name + ": construction threw " + construction.error);
                continue;
            }
            instance = construction.value;
            if (!instance) {
                attempts.push(candidate.name + ": construction returned nothing");
                continue;
            }
            readType = readDirType(instance);
            attempts.push(candidate.name + ": constructed readDir=" + readType);
            if (readType === "function") {
                outcome.source = candidate.name;
                outcome.mode = "constructed";
                outcome.object = instance;
                return outcome;
            }
        }
        return outcome;
    }

    function verifyTestFile() {
        var media;
        var summaryResult;
        var summary;
        var acquired;
        var native;
        var entries;
        var index;
        var name;
        var attempts;

        media = namespace.ContentsMgrMedia;
        if (media && typeof media.getSummary === "function") {
            summaryResult = guard(function () { return media.getSummary(); }, null);
            summary = summaryResult.ok ? summaryResult.value : null;
            if (summary && summary.fsReady && summary.selectedFile === TEST_FILE) {
                return {
                    ok: true,
                    via: "ContentsMgrMedia.getSummary",
                    path: TEST_FILE,
                    attempts: [],
                    note: "Existing USB Media Browser reported this exact selected MP3."
                };
            }
        }

        acquired = acquireFileSystem();
        attempts = acquired.attempts.slice(0);
        if (!acquired.object || readDirType(acquired.object) !== "function") {
            return {
                ok: false,
                via: acquired.source || "none",
                path: TEST_FILE,
                attempts: attempts,
                note: "No FileSystem candidate yielded a usable readDir; no file list was read."
            };
        }
        native = guard(function () { return acquired.object.readDir(TEST_DIR); }, null);
        entries = native.ok ? native.value : null;
        if (!entries || typeof entries.length !== "number") {
            return {
                ok: false,
                via: acquired.source + ".readDir",
                path: TEST_FILE,
                attempts: attempts,
                note: "readDir(" + TEST_DIR + ") returned no list" +
                    (native.ok ? "" : " · threw " + native.error) + "."
            };
        }
        for (index = 0; index < entries.length && index < MAX_PROPS; index += 1) {
            name = guard(function () {
                return entries[index] ? entries[index].name : null;
            }, null).value;
            if (name === TEST_NAME) {
                return {
                    ok: true,
                    via: acquired.source + ".readDir (" + acquired.mode +
                        ", same native root as USB Media Browser)",
                    path: TEST_FILE,
                    attempts: attempts,
                    note: "Exact file name found in the one expected directory. " +
                        "USB Media Browser module was not modified."
                };
            }
        }
        return {
            ok: false,
            via: acquired.source + ".readDir",
            path: TEST_FILE,
            attempts: attempts,
            note: "Exact file name was not present in " + TEST_DIR +
                ". No other directory was scanned."
        };
    }

    function fileAttemptLines(verification) {
        if (!verification || !verification.attempts || !verification.attempts.length) {
            return "";
        }
        return "\n" + verification.attempts.join("\n");
    }

    function actionInspectDirect(index, runtime, bridge) {
        var object = state.directObject || findObject(DIRECT_ID) || findObject(PAD_DIRECT_ID);

        state.directObject = object;
        state.directSurface = inspectSurface(object);
        emit(bridge, "DIRECT_INSPECT", {
            objectId: object ? object.id : null,
            surface: state.directSurface
        });
        if (object) {
            setResult(index, "SURFACE ENUMERATED",
                formatSurface(state.directSurface) +
                "\n\nNo Player method was called by this action.");
        } else {
            setResult(index, "UNCONFIRMED · NO DIRECT OBJECT",
                "No existing Direct NPAPI OBJECT was found. Run action 03 first.");
        }
    }

    function actionInspectSef(index, runtime, bridge) {
        var object = state.sefObject || findObject(SEF_ID) || findObject(PAD_SEF_ID);

        state.sefObject = object;
        state.sefSurface = inspectSurface(object);
        emit(bridge, "SEF_INSPECT", {
            objectId: object ? object.id : null,
            surface: state.sefSurface
        });
        setResult(index, "SURFACE ENUMERATED",
            formatSurface(state.sefSurface) +
            "\n\nOpen and Execute were typed only; neither was called by this action.");
    }

    function actionCreateDirect(index, runtime, bridge) {
        var result;

        if (state.directObject && findObject(DIRECT_ID)) {
            setResult(index, "REUSED EXISTING OBJECT",
                "Direct Player OBJECT " + DIRECT_ID + " already exists in this session. " +
                "No second OBJECT was created and no method was called.");
            return;
        }
        result = createObject(DIRECT_ID, DIRECT_CLASSID);
        if (!result.ok) {
            setResult(index, "BLOCKED · OBJECT NOT CREATED", result.error);
            emit(bridge, "DIRECT_CREATE_FAILED", {error: result.error}, "ERROR");
            return;
        }
        state.directObject = result.value;
        state.directCreated = true;
        state.directSurface = inspectSurface(state.directObject);
        emit(bridge, "DIRECT_CREATED", {
            objectId: state.directObject.id,
            classid: DIRECT_CLASSID,
            surface: state.directSurface
        });
        setResult(index, "OBJECT CREATED · NOTHING CALLED",
            "classid=" + DIRECT_CLASSID + "\n" +
            formatSurface(state.directSurface) +
            "\n\nCreation is not proof of working methods. No method was called.");
    }

    function actionInitialize(index, runtime, bridge) {
        var object = state.directObject || findObject(DIRECT_ID) || findObject(PAD_DIRECT_ID);
        var plan = planFor("initPlayer");
        var verification;
        var outcome;

        if (!object) {
            setResult(index, "BLOCKED · NO DIRECT OBJECT",
                "Run action 03 before initialization. No method was called.");
            return;
        }
        if (!plan) {
            setResult(index, "BLOCKED · SIGNATURE NOT CONFIRMED", lockedDetails("initPlayer"));
            emit(bridge, "CALL_BLOCKED", {method: "InitPlayer", reason: lockedDetails("initPlayer")}, "WARN");
            return;
        }
        emit(bridge, "FILE_VERIFICATION_START", {
            path: TEST_FILE,
            dir: TEST_DIR,
            note: "About to enumerate exactly one known USB directory; no write."
        });
        flushBridge();
        verification = verifyTestFile();
        state.fileVerification = verification;
        emit(bridge, "FILE_VERIFICATION", verification);
        if (!verification.ok) {
            setResult(index, "BLOCKED · TEST FILE UNAVAILABLE",
                "path=" + verification.path + "\nvia=" + verification.via + "\n" +
                verification.note + fileAttemptLines(verification) +
                "\n\nInitPlayer was not called.");
            return;
        }
        outcome = runPlan(object, "initPlayer", ACTIONS[index].id);
        state.initResult = outcome;
        emit(bridge, "INIT_RESULT", {outcome: outcome});
        setResult(index, outcome.ok ? "INITIALIZED" : "INIT FAILED",
            "object=" + DIRECT_ID + "\nverifiedVia=" + verification.via + "\n" +
            formatCalls(outcome, "initPlayer") +
            "\n\nAll arguments came from a verified signature plan; no arbitrary value was used.",
            outcome.ok ? "INFO" : "ERROR");
    }

    function actionPlayback(index, runtime, bridge) {
        var object = state.directObject || findObject(DIRECT_ID) || findObject(PAD_DIRECT_ID);
        var plan = planFor("play");
        var verification;
        var outcome;

        if (!object) {
            setResult(index, "BLOCKED · NO DIRECT OBJECT",
                "Run action 03 before playback. No method was called.");
            return;
        }
        if (!state.initResult || !state.initResult.ok) {
            setResult(index, "BLOCKED · NOT INITIALIZED",
                "Run action 04 successfully before playback. No method was called.");
            return;
        }
        if (!plan) {
            setResult(index, "BLOCKED · SIGNATURE NOT CONFIRMED", lockedDetails("play"));
            emit(bridge, "CALL_BLOCKED", {method: "Play", reason: lockedDetails("play")}, "WARN");
            return;
        }
        verification = verifyTestFile();
        state.fileVerification = verification;
        emit(bridge, "FILE_VERIFICATION", verification);
        if (!verification.ok) {
            setResult(index, "BLOCKED · TEST FILE UNAVAILABLE",
                "path=" + verification.path + "\nvia=" + verification.via + "\n" +
                verification.note + fileAttemptLines(verification) +
                "\n\nNo playback method was called.");
            return;
        }
        outcome = runPlan(object, "play", ACTIONS[index].id);
        state.playbackResult = outcome;
        emit(bridge, "PLAYBACK_RESULT", {outcome: outcome});
        setResult(index, outcome.ok ? "PLAYBACK TEST STARTED" : "PLAYBACK TEST FAILED",
            "file=" + TEST_FILE + "\nverifiedVia=" + verification.via + "\n" +
            formatCalls(outcome, "play") +
            "\n\nOne short run only; no loop, no external stream, no USB write.",
            outcome.ok ? "INFO" : "ERROR");
    }

    function actionStop(index, runtime, bridge) {
        var object = state.directObject || findObject(DIRECT_ID) || findObject(PAD_DIRECT_ID);
        var plan = planFor("stop");
        var outcome;

        if (!object) {
            setResult(index, "BLOCKED · NO DIRECT OBJECT",
                "No Player OBJECT is available. No method was called.");
            return;
        }
        if (!state.playbackResult || !state.playbackResult.ok) {
            setResult(index, "BLOCKED · NO STARTED TEST",
                "A successful playback test is required. No method was called.");
            return;
        }
        if (!plan) {
            setResult(index, "BLOCKED · SIGNATURE NOT CONFIRMED", lockedDetails("stop"));
            emit(bridge, "CALL_BLOCKED", {method: "Stop", reason: lockedDetails("stop")}, "WARN");
            return;
        }
        outcome = runPlan(object, "stop", ACTIONS[index].id);
        state.stopResult = outcome;
        emit(bridge, "STOP_RESULT", {outcome: outcome});
        setResult(index, outcome.ok ? "PLAYBACK STOPPED" : "STOP FAILED",
            formatCalls(outcome, "stop"), outcome.ok ? "INFO" : "ERROR");
    }

    function buildLogLines() {
        var lines = [];
        var index;
        var result;
        var signature;

        lines.push("SESSION " + (state.sessionId || "none"));
        lines.push("PANEL PLAYER NATIVE PROBE");
        lines.push("MODE " + (state.mockMode ? "PC MOCK · STUB ONLY" : "UE32ES6307 TV"));
        lines.push("BRIDGE " + state.bridgeSummary);
        lines.push("SAFETY no arbitrary Player call · no Execute · no USB write · no external stream");
        signature = refreshSignatures();
        lines.push("SIGNATURES " + SIGNATURE_ORDER.join(",") + "=" +
            SIGNATURE_ORDER.map(function (name) {
                return signature[name].confirmed ? "locked-open" : "locked";
            }).join(","));
        lines.push("CLASSIFICATION TV observations=CONFIRMED_ON_TV; static=REA_VERIFIED; " +
            "source=CONFIRMED_IN_CODE; mock=STUB_ONLY; hypotheses=UNCONFIRMED");
        lines.push("CALLBACK HANDLERS INSTALLED " + state.callbacksInstalled.join(","));
        lines.push("CALLBACK EVENTS RECEIVED " + state.callbackLog.length);
        for (index = 0; index < state.callbackLog.length && index < 40; index += 1) {
            lines.push("  " + state.callbackLog[index].callback + "(" +
                state.callbackLog[index].args.join(", ") + ") @" +
                state.callbackLog[index].at);
        }
        lines.push("");
        for (index = 0; index < ACTIONS.length; index += 1) {
            result = state.results[index];
            lines.push("[" + ACTIONS[index].id + "] " + result.status);
            lines.push(result.details);
            lines.push("");
        }
        return lines;
    }

    function actionReport(index, runtime, bridge) {
        var lines = buildLogLines();
        var report;
        var logResult;
        var actions = [];
        var probeIndex;
        var callIndex;
        var executed = false;

        for (callIndex = 0; callIndex < state.callLog.length; callIndex += 1) {
            if (state.callLog[callIndex].called === true) { executed = true; }
        }
        for (probeIndex = 0; probeIndex < ACTIONS.length; probeIndex += 1) {
            actions.push({
                action: ACTIONS[probeIndex].id,
                status: state.results[probeIndex].status
            });
        }
        report = {
            sessionId: state.sessionId,
            scenario: "PLAYER_NATIVE_PROBE",
            status: state.mockMode ? "STUB_ONLY" :
                (executed ? "CONFIRMED_ON_TV" : "CONFIRMED_ON_TV · OBSERVATION ONLY"),
            actions: actions,
            callMethods: state.callLog.map(function (item) {
                return item.method || item.action;
            }),
            calls: state.callLog.slice(0),
            callbackNames: state.callbacksInstalled.slice(0),
            callbacks: {
                handlersInstalled: state.callbacksInstalled.slice(0),
                eventsReceived: state.callbackLog.slice(0)
            },
            signatures: refreshSignatures(),
            safety: "no arbitrary Player call · no Execute · no USB write · no external stream",
            classification: "TV observations=CONFIRMED_ON_TV; static=REA_VERIFIED; " +
                "source=CONFIRMED_IN_CODE; mock=STUB_ONLY; hypotheses=UNCONFIRMED",
            log: lines
        };
        state.logLines = lines;
        logResult = guard(function () {
            if (runtime && typeof runtime.log === "function") {
                runtime.log("info", lines.join("\n"), "PlayerNativeProbe");
                return true;
            }
            return false;
        }, false);
        emit(bridge, "PROBE_REPORT", report);
        setResult(index, logResult.value ? "REPORT WRITTEN" : "REPORT BUILT · RUNTIME LOG UNAVAILABLE",
            "lines=" + lines.length + " · calls=" + state.callLog.length +
            " · scenario=PLAYER_NATIVE_PROBE\n" +
            "Bridge received PROBE_REPORT; this module does not end the shared session.");
    }

    function handlers() {
        return [
            actionInspectDirect,
            actionInspectSef,
            actionCreateDirect,
            actionInitialize,
            actionPlayback,
            actionStop,
            actionReport
        ];
    }

    function runAction(index, runtime, bridge) {
        var list = handlers();
        var guardResult;
        var result;

        if (index < 0 || index >= ACTIONS.length) { return; }
        emit(bridge, "ACTION_START", {action: ACTIONS[index].id, index: index});
        /* Flush before entering any native code: Orsay can hard-kill the widget
           before the Bridge timer gets a chance to send the queued events. */
        flushBridge();
        guardResult = guard(function () {
            list[index](index, runtime, bridge);
            return true;
        });
        if (!guardResult.ok) {
            setResult(index, "ACTION GUARD TRIGGERED",
                "The action threw and was caught independently:\n" + guardResult.error);
            emit(bridge, "ACTION_ERROR", {
                action: ACTIONS[index].id,
                error: guardResult.error
            }, "ERROR");
        }
        result = state.results[index];
        updateBridgeSummary(bridge);
        emit(bridge, "ACTION_RESULT", {
            action: ACTIONS[index].id,
            status: result.status,
            details: result.details
        }, result.status.indexOf("BLOCKED") !== -1 ||
            result.status.indexOf("FAILED") !== -1 ||
            result.status.indexOf("GUARD") !== -1 ? "ERROR" : "INFO");
    }

    var bridgeRef = null;

    /* Deterministic empty rows before the screen calls reset(). */
    reset(false, null);

    namespace.PlayerNativeProbe = {

        reset: function (mockMode, sessionId) {
            reset(!!mockMode, sessionId);
        },

        getRowCount: function () {
            return ACTIONS.length;
        },

        getSelected: function () {
            return state.selected;
        },

        setSelected: function (index) {
            var value = Number(index);

            if (!isFinite(value)) { value = 0; }
            state.selected = Math.max(0, Math.min(ACTIONS.length - 1, value));
            return state.selected;
        },

        select: function (delta) {
            return this.setSelected(state.selected + (Number(delta) || 0));
        },

        getRows: function () {
            var rows = [];
            var index;
            var result;

            for (index = 0; index < ACTIONS.length; index += 1) {
                result = state.results[index];
                rows.push({
                    kind: "action",
                    index: index,
                    title: ACTIONS[index].title,
                    note: ACTIONS[index].note,
                    status: result.status,
                    details: result.details,
                    selected: index === state.selected
                });
            }
            return rows;
        },

        getSummary: function () {
            return {
                mockMode: state.mockMode,
                sessionId: state.sessionId,
                selected: state.selected,
                actionCount: ACTIONS.length,
                directObjectCreated: state.directCreated,
                hasDirectSurface: !!state.directSurface,
                hasSefSurface: !!state.sefSurface,
                fileVerification: state.fileVerification,
                initialized: !!(state.initResult && state.initResult.ok),
                playbackStarted: !!(state.playbackResult && state.playbackResult.ok),
                stopped: !!(state.stopResult && state.stopResult.ok),
                callCount: state.callLog.length,
                callbackHandlers: state.callbacksInstalled.length,
                callbackEvents: state.callbackLog.length,
                signatures: refreshSignatures(),
                bridgeSummary: state.bridgeSummary
            };
        },

        runSelected: function (mockMode, runtime, onUpdate, bridge) {
            var index = state.selected;
            var result;

            bridgeRef = bridge || null;
            if (mockMode) {
                mockAction(index);
                updateBridgeSummary(bridgeRef);
            } else {
                runAction(index, runtime, bridgeRef);
            }
            result = state.results[index];
            if (onUpdate) { onUpdate(); }
            return result;
        },

        getLogLines: function () {
            return buildLogLines();
        },

        getCallLog: function () {
            return state.callLog.slice(0);
        },

        getSessionId: function () {
            return state.sessionId;
        },

        setBridge: function (bridge) {
            bridgeRef = bridge || null;
            updateBridgeSummary(bridgeRef);
            return state.bridgeSummary;
        },

        getSignatures: function () {
            return refreshSignatures();
        },

        /* Test/evidence hook. Production plans are declared in SIGNATURE_PLANS. */
        configureSignatures: function (plans) {
            var name;

            if (!plans || typeof plans !== "object") { return false; }
            for (name in plans) {
                if (SIGNATURE_ORDER.indexOf(name) !== -1) {
                    SIGNATURE_PLANS[name] = plans[name];
                }
            }
            return refreshSignatures();
        },

        DIRECT_CLASSID: DIRECT_CLASSID,
        SEF_CLASSID: SEF_CLASSID,
        TEST_FILE: TEST_FILE,
        TEST_DIR: TEST_DIR,
        TEST_NAME: TEST_NAME
    };

}(Svyatogor.Runtime));
