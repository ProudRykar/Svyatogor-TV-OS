/*
 * Svyatogor TV OS - Orsay Runtime
 * player-api-discovery.js - isolated, read-only Player API registration probe.
 *
 * ES5 only. Nothing runs on page load. Every action is triggered by an explicit
 * ENTER press on player-api-discovery.html; this module is a separate screen and
 * does not import, modify or reconfigure the working USB Media Browser.
 *
 * Static reverse engineering (see docs/research/PLAYER_API_DISCOVERY.md) shows
 * two registration routes in this firmware:
 *   1. a direct NPAPI OBJECT: <OBJECT classid="clsid:SAMSUNG-INFOLINK-PLAYER">;
 *   2. a generic SEF OBJECT created by decoded Apps Framework core.js
 *      plugin2(): <OBJECT classid="clsid:SAMSUNG-INFOLINK-SEF"> followed by
 *      Open(name, "1.000", name). For 2012 models the decoded firmware uses
 *      ePlayer.Execute("InitPlayer", url) on that same SEF object and binds
 *      events to the object; it never creates window.Player.
 * WidgetEngine jxInitializeJSExtensions registers EXWindow, Widget,
 * ManagerWidget, WidgetEvent, WidgetWindow, FileSystem and File globals. It
 * does not register a global Player object.
 *
 * SAFETY POLICY FOR THIS STAGE
 * - No Play, InitPlayer, StartPlayback, Pause, Resume or Stop is called.
 * - No Execute() call is made at all: Execute is only typed/inspected.
 * - No media stream or file is opened. The only Open() permitted here is the
 *   SEF registration call Open("Player", version, "Player") on an inert hidden
 *   OBJECT, and only when the user explicitly runs that action.
 * - No USB file is read, written or changed. No Player state is changed.
 * - PC Mock Mode inserts no OBJECT, performs no Open and reports no TV data.
 * - Every probing operation is independently guarded by try/catch.
 * - Debug Bridge is optional and off by default. When it is explicitly
 *   configured, each action emits a full event sequence and the final status
 *   is sent to a PC collector. Otherwise results stay in this module and are
 *   emitted through runtime.log plus the on-screen diagnostic log. A session
 *   ID is present on every line in both modes.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var SEF_CONTAINER_ID = "pad-sef-container";
    var PLAYER_SEF_ID = "padPlayerSef112";
    var PLAYER_SEF_100_ID = "padPlayerSef100";
    var DIRECT_PLAYER_ID = "padDirectPlayer";

    var SEF_CLASSID = "clsid:SAMSUNG-INFOLINK-SEF";
    var PLAYER_CLASSID = "clsid:SAMSUNG-INFOLINK-PLAYER";
    var TARGET = "Player";
    var VERSION_DOC = "1.112";
    var VERSION_FIRMWARE = "1.000";

    var MAX_NAMES = 32;
    var MAX_VALUE_LENGTH = 180;

    var ACTIONS = [
        {id: "session", title: "01 · NEW SESSION ID",
            note: "Create a diagnostic session ID · no API call"},
        {id: "globals", title: "02 · GLOBAL PLAYER CANDIDATES",
            note: "typeof window/self/top/Player, sf.service.VideoPlayer, webapis.avplay"},
        {id: "own-props", title: "03 · OWN PROPERTIES",
            note: "Read own property names of present candidates · no method called"},
        {id: "prototype", title: "04 · PROTOTYPE SHAPE",
            note: "prototype / __proto__ shape · guarded for legacy WebKit"},
        {id: "factories", title: "05 · SEF FACTORY SHAPE",
            note: "Common.API.Plugin, $.sf.plugin, $.sf.plugin2 · typeof only"},
        {id: "create-sef", title: "06 · CREATE GENERIC SEF OBJECT",
            note: SEF_CLASSID + " · no Open, no Execute"},
        {id: "open-doc", title: "07 · OPEN PLAYER SEF " + VERSION_DOC,
            note: 'Open("Player","' + VERSION_DOC + '","Player") · registration only'},
        {id: "open-fw", title: "08 · OPEN PLAYER SEF " + VERSION_FIRMWARE,
            note: 'Open("Player","' + VERSION_FIRMWARE + '","Player") · firmware variant'},
        {id: "post-open", title: "09 · POST-OPEN SURFACE",
            note: "Inspect opened SEF object · Execute/Play/InitPlayer typed, never called"},
        {id: "direct-object", title: "10 · DIRECT PLAYER OBJECT",
            note: PLAYER_CLASSID + " · no Open, no Execute"},
        {id: "log", title: "11 · WRITE DIAGNOSTIC LOG",
            note: "runtime.log + on-screen log · session ID · no SEF call"}
    ];

    /* Names that firmware and Samsung SDK documents actually use. This is not
       a guess list of global objects; absent names are reported as absent. */
    var GLOBAL_SOURCES = [
        {name: "Player", get: function () { return window.Player; }},
        {name: "window.Player", get: function () { return window.Player; }},
        {name: "self.Player", get: function () {
            return typeof self !== "undefined" ? self.Player : undefined;
        }},
        {name: "top.Player", get: function () {
            return typeof top !== "undefined" ? top.Player : undefined;
        }},
        {name: "sf.service.VideoPlayer", get: function () {
            return typeof sf !== "undefined" && sf && sf.service ?
                sf.service.VideoPlayer : undefined;
        }},
        {name: "window.sf.service.VideoPlayer", get: function () {
            return window.sf && window.sf.service ?
                window.sf.service.VideoPlayer : undefined;
        }},
        {name: "webapis.avplay", get: function () {
            return typeof webapis !== "undefined" ? webapis.avplay : undefined;
        }},
        {name: "window.webapis.avplay", get: function () {
            return window.webapis ? window.webapis.avplay : undefined;
        }},
        {name: "Common.API.Plugin", get: function () {
            return typeof Common !== "undefined" && Common && Common.API ?
                Common.API.Plugin : undefined;
        }},
        {name: "$.sf.plugin", get: function () {
            return typeof $ !== "undefined" && $ && $.sf ? $.sf.plugin : undefined;
        }},
        {name: "$.sf.plugin2", get: function () {
            return typeof $ !== "undefined" && $ && $.sf ? $.sf.plugin2 : undefined;
        }}
    ];

    var PLAYER_SURFACE = [
        "Open", "Execute", "HasMethod", "SefClientHasMethod",
        "Play", "InitPlayer", "StartPlayback", "ResumePlay",
        "Pause", "Resume", "Stop", "GetDuration", "OnEvent",
        "OnConnectionFailed", "OnAuthenticationFailed", "OnStreamNotFound",
        "OnNetworkDisconnected", "OnRenderError", "OnRenderingComplete",
        "OnStreamInfoReady", "OnBufferingStart", "OnBufferingComplete",
        "OnBufferingProgress", "OnCurrentPlayTime"
    ];

    var state = {
        selected: 0,
        mockMode: false,
        sessionId: null,
        results: [],
        callLog: [],
        logLines: [],
        candidates: [],
        factories: [],
        sef: null,
        sef2: null,
        direct: null,
        opened: {doc: false, firmware: false, directObject: false},
        lastAction: null,
        bridgeSummary: "DISABLED · LOCAL ONLY"
    };

    function freshResult(mockMode) {
        return {
            status: mockMode ? "STUB_ONLY · NOT EXECUTED" : "UNCONFIRMED · NOT RUN",
            details: mockMode ?
                "Synthetic row. PC Mock inserts no OBJECT, opens no target and reads no API." :
                "UP/DOWN selects this action; ENTER runs it."
        };
    }

    function reset(mockMode, sessionId) {
        var index;

        state.selected = 0;
        state.mockMode = !!mockMode;
        state.sessionId = typeof sessionId === "string" && sessionId ?
            sessionId : newSessionId();
        state.bridgeSummary = "DISABLED · LOCAL ONLY";
        state.candidates = [];
        state.factories = [];
        state.sef = null;
        state.sef2 = null;
        state.direct = null;
        state.opened = {doc: false, firmware: false, directObject: false};
        state.callLog = [];
        state.logLines = [];
        state.lastAction = null;
        state.results = [];
        for (index = 0; index < ACTIONS.length; index += 1) {
            state.results.push(freshResult(state.mockMode));
        }
        state.results[0] = {
            status: state.mockMode ? "STUB_ONLY · SESSION" : "CONFIRMED_ON_TV · SESSION",
            details: "sessionId=" + state.sessionId +
                "\nGenerated locally. No collector or network transport is used."
        };
        return state.sessionId;
    }

    function pad(value) {
        return String(value).length < 2 ? "0" + String(value) : String(value);
    }

    function newSessionId() {
        var date = new Date();
        var random = 0;

        try {
            random = Math.floor(Math.random() * 1000000);
        } catch (error) {
            random = 0;
        }
        return "PAD-" + date.getFullYear() + pad(date.getMonth() + 1) +
            pad(date.getDate()) + "-" + pad(date.getHours()) +
            pad(date.getMinutes()) + pad(date.getSeconds()) + "-" +
            ("000000" + random).slice(-6);
    }

    function describeError(error) {
        var name = "Error";
        var message = "";

        try {
            if (error && typeof error.name === "string") { name = error.name; }
            if (error && typeof error.message === "string") { message = error.message; }
            if (!message) { message = String(error); }
        } catch (inner) {
            message = "error description unavailable";
        }
        return name + ": " + message;
    }

    function describeValue(value) {
        var type = typeof value;
        var safeText;
        var text;

        if (value === null) { return "typeof=object · value=null"; }
        if (type === "undefined") { return "typeof=undefined"; }
        if (type === "function") {
            return "typeof=function · name=" + (value.name || "anonymous");
        }
        safeText = guard(function () { return String(value); });
        if (!safeText.ok) {
            return "typeof=" + type + " · value=<unreadable>";
        }
        text = safeText.value;
        if (text.length > MAX_VALUE_LENGTH) {
            text = text.substring(0, MAX_VALUE_LENGTH) + "...";
        }
        return "typeof=" + type + ' · value="' + text + '"';
    }

    /* Every probe below goes through this guard. One failing property cannot
       abort the rest of the action on the old JavaScript engine. */
    function guard(fn, fallback) {
        try {
            return {ok: true, value: fn(), error: null};
        } catch (error) {
            return {ok: false, value: fallback, error: describeError(error)};
        }
    }

    /* The bridge is optional. A broken collector can never abort an action. */
    function emitBridge(bridge, event, payload, level) {
        var result;

        if (!bridge || typeof bridge.log !== "function") { return false; }
        result = guard(function () {
            bridge.log("PLAYER_API_DISCOVERY", event, payload, level);
            return true;
        }, false);
        return result.ok && result.value === true;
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

    /* Structured, read-only mirror of inspectSurface(): typeof values only. */
    function surfaceSummary(object, includePrototype) {
        var summary = {own: [], surface: []};
        var names;
        var index;
        var guardResult;

        if (object === null || typeof object === "undefined") { return summary; }
        names = propertyNames(object);
        for (index = 0; index < names.length; index += 1) {
            summary.own.push({name: names[index], type: typeOfProperty(object, names[index])});
        }
        for (index = 0; index < PLAYER_SURFACE.length; index += 1) {
            summary.surface.push({
                name: PLAYER_SURFACE[index],
                type: typeOfProperty(object, PLAYER_SURFACE[index])
            });
        }
        if (includePrototype) {
            guardResult = guard(function () {
                summary.prototype = describeValue(object.prototype);
                summary.proto = describeValue(object.__proto__);
                return true;
            }, false);
            if (!guardResult.ok) { summary.prototype = "unreadable"; }
        }
        return summary;
    }

    function setResult(index, status, details) {
        var prefix = state.mockMode ? "STUB_ONLY" : "CONFIRMED_ON_TV";
        var call = {
            sessionId: state.sessionId,
            action: ACTIONS[index] ? ACTIONS[index].id : "unknown",
            status: status,
            details: details
        };

        state.lastAction = index;
        state.results[index] = {
            status: prefix + " · " + status,
            details: "sessionId=" + state.sessionId + "\n" + details
        };
        state.callLog.push(call);
    }

    function mockAction(index) {
        setResult(index, "NOT EXECUTED",
            "PC Mock Mode is inert. No OBJECT was inserted, Open() was not " +
            "called and no Player command was sent. Verify this on UE32ES6307.");
    }

    function propertyNames(object) {
        var names = [];
        var keys;
        var key;
        var guardResult;

        guardResult = guard(function () {
            return typeof Object.keys === "function" ? Object.keys(object) : null;
        });
        if (guardResult.ok && guardResult.value && guardResult.value.length !== undefined) {
            keys = guardResult.value;
            for (key = 0; key < keys.length && names.length < MAX_NAMES; key += 1) {
                names.push(String(keys[key]));
            }
        }
        guardResult = guard(function () {
            var name;
            for (name in object) {
                if (names.length >= MAX_NAMES) { break; }
                if (Object.prototype.hasOwnProperty.call(object, name) &&
                        names.indexOf(name) === -1) {
                    names.push(String(name));
                }
            }
            return names;
        });
        if (!guardResult.ok && !names.length) {
            names.push("<enumeration failed: " + guardResult.error + ">");
        }
        return names;
    }

    function typeOfProperty(object, name) {
        var guardResult = guard(function () { return typeof object[name]; });
        return guardResult.ok ? guardResult.value : "error:" + guardResult.error;
    }

    function inspectSurface(label, object, includePrototype) {
        var lines = [];
        var names;
        var index;

        lines.push(label + " " + describeValue(object));
        if (object === null || typeof object === "undefined") {
            return lines.join("\n");
        }
        names = propertyNames(object);
        lines.push("ownPropertyCount=" + names.length);
        for (index = 0; index < names.length; index += 1) {
            lines.push("  own[" + names[index] + "]=" + typeOfProperty(object, names[index]));
        }
        lines.push("KNOWN PLAYER SURFACE (typed only, never called):");
        for (index = 0; index < PLAYER_SURFACE.length; index += 1) {
            lines.push("  " + PLAYER_SURFACE[index] + "=" +
                typeOfProperty(object, PLAYER_SURFACE[index]));
        }
        if (includePrototype) {
            guard(function () {
                lines.push("prototype=" + describeValue(object.prototype));
                lines.push("__proto__=" + describeValue(object.__proto__));
                return true;
            });
        }
        return lines.join("\n");
    }

    function actionSession(index, runtime, bridge) {
        var result;
        var sessionId = newSessionId();

        if (bridge && typeof bridge.getSessionId === "function") {
            result = guard(function () { return bridge.getSessionId(); }, null);
            if (result.ok && result.value) { sessionId = result.value; }
        }
        state.sessionId = sessionId;
        updateBridgeSummary(bridge);
        state.results[index] = {
            status: state.mockMode ? "STUB_ONLY · SESSION" : "CONFIRMED_ON_TV · SESSION",
            details: "sessionId=" + state.sessionId +
                "\nNew session started. No API was called." +
                "\nBridge: " + state.bridgeSummary
        };
    }

    function actionGlobals(index, runtime, bridge) {
        var lines = [];
        var observations = [];
        var itemIndex;
        var guardResult;
        var value;

        state.candidates = [];
        for (itemIndex = 0; itemIndex < GLOBAL_SOURCES.length; itemIndex += 1) {
            guardResult = guard(GLOBAL_SOURCES[itemIndex].get);
            if (!guardResult.ok) {
                lines.push(GLOBAL_SOURCES[itemIndex].name + "=<lookup threw: " +
                    guardResult.error + ">");
                observations.push({
                    name: GLOBAL_SOURCES[itemIndex].name,
                    type: "error",
                    detail: guardResult.error
                });
                continue;
            }
            value = guardResult.value;
            lines.push(GLOBAL_SOURCES[itemIndex].name + "=" + describeValue(value));
            observations.push({
                name: GLOBAL_SOURCES[itemIndex].name,
                type: typeof value,
                detail: describeValue(value)
            });
            if (typeof value !== "undefined" && value !== null) {
                state.candidates.push({name: GLOBAL_SOURCES[itemIndex].name, value: value});
            }
        }
        lines.push("presentCandidates=" + state.candidates.length +
            " · no method was called");
        setResult(index, "GLOBALS ENUMERATED", lines.join("\n"));
        emitBridge(bridge, "GLOBAL_TYPES", {candidates: observations});
    }

    function actionOwnProperties(index, runtime, bridge) {
        var lines = [];
        var surfaces = [];
        var itemIndex;
        var candidate;

        if (!state.candidates.length) {
            setResult(index, "NO PRESENT CANDIDATES",
                "Run action 02 first. No property was read.");
            emitBridge(bridge, "NO_CANDIDATES", {action: "own-props"}, "WARN");
            return;
        }
        for (itemIndex = 0; itemIndex < state.candidates.length; itemIndex += 1) {
            candidate = state.candidates[itemIndex];
            lines.push(inspectSurface("[" + candidate.name + "]", candidate.value, false));
            lines.push("");
            surfaces.push({
                name: candidate.name,
                own: surfaceSummary(candidate.value, false).own
            });
        }
        setResult(index, "OWN PROPERTIES ENUMERATED", lines.join("\n"));
        emitBridge(bridge, "OWN_PROPERTIES", {candidates: surfaces});
    }

    function actionPrototype(index, runtime, bridge) {
        var lines = [];
        var surfaces = [];
        var itemIndex;
        var candidate;
        var summary;

        if (!state.candidates.length) {
            setResult(index, "NO PRESENT CANDIDATES",
                "Run action 02 first. No prototype was read.");
            emitBridge(bridge, "NO_CANDIDATES", {action: "prototype"}, "WARN");
            return;
        }
        for (itemIndex = 0; itemIndex < state.candidates.length; itemIndex += 1) {
            candidate = state.candidates[itemIndex];
            lines.push(inspectSurface("[" + candidate.name + "]", candidate.value, true));
            lines.push("");
            summary = surfaceSummary(candidate.value, true);
            surfaces.push({
                name: candidate.name,
                prototype: summary.prototype,
                proto: summary.proto
            });
        }
        lines.push("__proto__ may be unavailable in legacy WebKit; absence is " +
            "recorded as undefined, not as a missing native API.");
        setResult(index, "PROTOTYPE SHAPE ENUMERATED", lines.join("\n"));
        emitBridge(bridge, "PROTOTYPE_SHAPE", {candidates: surfaces});
    }

    function actionFactories(index) {
        var lines = [];
        var itemIndex;
        var guardResult;

        state.factories = [];
        for (itemIndex = 0; itemIndex < GLOBAL_SOURCES.length; itemIndex += 1) {
            if (GLOBAL_SOURCES[itemIndex].name !== "Common.API.Plugin" &&
                    GLOBAL_SOURCES[itemIndex].name !== "$.sf.plugin" &&
                    GLOBAL_SOURCES[itemIndex].name !== "$.sf.plugin2") {
                continue;
            }
            guardResult = guard(GLOBAL_SOURCES[itemIndex].get);
            lines.push(GLOBAL_SOURCES[itemIndex].name + "=" +
                (guardResult.ok ? describeValue(guardResult.value) :
                    "<lookup threw: " + guardResult.error + ">"));
            if (guardResult.ok && typeof guardResult.value !== "undefined" &&
                    guardResult.value !== null) {
                state.factories.push({
                    name: GLOBAL_SOURCES[itemIndex].name,
                    value: guardResult.value
                });
            }
        }
        lines.push("Factories were typed only. plugin(), plugin2() and " +
            "Common.API.Plugin were NOT called.");
        setResult(index, "FACTORY SHAPE ENUMERATED", lines.join("\n"));
    }

    function insertObject(index, objectId, classid, targetState, kind) {
        var container;
        var guardResult;
        var object;

        guardResult = guard(function () {
            container = document.getElementById(SEF_CONTAINER_ID);
            return container;
        });
        if (!guardResult.ok) {
            setResult(index, "CONTAINER LOOKUP FAILED",
                "getElementById(" + SEF_CONTAINER_ID + ") threw: " + guardResult.error);
            return null;
        }
        if (!container) {
            setResult(index, "BLOCKED · NO CONTAINER",
                "Missing #" + SEF_CONTAINER_ID + ". No OBJECT was inserted.");
            return null;
        }
        guardResult = guard(function () {
            container.innerHTML = '<OBJECT id="' + objectId +
                '" classid="' + classid +
                '" style="width:0px;height:0px;display:block;"></OBJECT>';
            return document.getElementById(objectId);
        });
        if (!guardResult.ok) {
            setResult(index, "OBJECT INSERT FAILED",
                classid + " insertion threw: " + guardResult.error);
            return null;
        }
        object = guardResult.value;
        if (!object) {
            setResult(index, "OBJECT NOT CREATED",
                "Markup inserted but getElementById(" + objectId +
                ") returned nothing for " + classid + ".");
            return null;
        }
        targetState(object);
        setResult(index, "OBJECT CREATED · NOTHING OPENED",
            "id=" + objectId + "\nclassid=" + classid +
            "\nkind=" + kind + "\n" + inspectSurface("OBJECT", object, false) +
            "\n\nOpen() and Execute() were NOT called by this action.");
        return object;
    }

    function actionCreateSef(index) {
        insertObject(index, PLAYER_SEF_ID, SEF_CLASSID, function (object) {
            state.sef = object;
        }, "generic SEF");
    }

    function openRegistration(index, object, version, slot) {
        var guardResult;

        if (!object) {
            setResult(index, "BLOCKED · NO SEF OBJECT",
                "Run action 06 first. No Open() call was made.");
            return;
        }
        guardResult = guard(function () { return typeof object.Open; });
        if (!guardResult.ok || guardResult.value !== "function") {
            setResult(index, "BLOCKED · OPEN ABSENT",
                "typeof Open=" + (guardResult.ok ? guardResult.value :
                    "error:" + guardResult.error) + ". No Open() call was made.");
            return;
        }
        guardResult = guard(function () {
            return object.Open(TARGET, version, TARGET);
        });
        if (!guardResult.ok) {
            setResult(index, "OPEN THREW",
                "Open(" + TARGET + ',"' + version + '",' + TARGET + ") threw:\n" +
                guardResult.error);
            return;
        }
        state.opened[slot] = true;
        setResult(index, "OPEN RETURNED · NO PLAYBACK COMMAND",
            "call: Open(" + TARGET + ',"' + version + '",' + TARGET + ")\n" +
            describeValue(guardResult.value) +
            "\n\nA non-throwing Open() records plugin registration only. " +
            "It does not prove Play/InitPlayer support or media access. " +
            "Execute() was NOT called.");
    }

    function actionOpenDoc(index) {
        openRegistration(index, state.sef, VERSION_DOC, "doc");
    }

    function actionOpenFirmware(index) {
        var object;

        if (!state.sef2) {
            insertObject(index, PLAYER_SEF_100_ID, SEF_CLASSID, function (value) {
                state.sef2 = value;
            }, "generic SEF · firmware version variant");
            if (!state.sef2) {
                return;
            }
        }
        object = state.sef2;
        openRegistration(index, object, VERSION_FIRMWARE, "firmware");
    }

    function actionPostOpen(index, runtime, bridge) {
        var lines = [];
        var target;

        target = state.sef2 || state.sef;
        if (!target) {
            setResult(index, "BLOCKED · NO OPENED OBJECT",
                "Run action 07 or 08 first. No property was read.");
            return;
        }
        lines.push(inspectSurface("OPENED SEF", target, false));
        lines.push("");
        lines.push("opened.doc=" + state.opened.doc +
            " · opened.firmware=" + state.opened.firmware);
        lines.push("Execute, Play, InitPlayer and StartPlayback were typed only; " +
            "none was invoked.");
        setResult(index, "POST-OPEN SURFACE ENUMERATED", lines.join("\n"));
        emitBridge(bridge, "PLAYER_SURFACE", {
            opened: {doc: state.opened.doc, firmware: state.opened.firmware},
            surface: surfaceSummary(target, false).surface
        });
    }

    function actionDirectObject(index) {
        var object = insertObject(index, DIRECT_PLAYER_ID, PLAYER_CLASSID,
            function (value) {
                state.direct = value;
                state.opened.directObject = true;
            }, "direct NPAPI Player OBJECT");
        var lines;

        if (!object) {
            return;
        }
        lines = state.results[index].details.split("\n");
        lines.push("Direct OBJECT was inspected only. No method was called and " +
            "no media stream was opened.");
        state.results[index].details = lines.join("\n");
    }

    function buildLogLines() {
        var lines = [];
        var index;
        var result;

        lines.push("SESSION " + state.sessionId);
        lines.push("MODE " + (state.mockMode ? "PC MOCK · STUB ONLY" : "UE32ES6307 TV"));
        lines.push("BRIDGE " + state.bridgeSummary);
        lines.push("SAFETY no Play / InitPlayer / StartPlayback / Pause / Resume / " +
            "Stop / Execute call was sent");
        lines.push("CLASSIFICATION TV observations=CONFIRMED_ON_TV; " +
            "static findings=REA_VERIFIED; source checks=CONFIRMED_IN_CODE; " +
            "PC harness=STUB_ONLY; hypotheses=UNCONFIRMED");
        lines.push("");
        for (index = 0; index < ACTIONS.length; index += 1) {
            result = state.results[index];
            lines.push("[" + ACTIONS[index].id + "] " + result.status);
            lines.push(result.details);
            lines.push("");
        }
        return lines;
    }

    function actionLog(index, runtime, bridge) {
        var lines = buildLogLines();

        state.logLines = lines.slice(0);
        updateBridgeSummary(bridge);
        if (runtime && runtime.log && typeof runtime.log === "function") {
            guard(function () {
                runtime.log("info", lines.join("\n"), "PlayerApiDiscovery");
                return true;
            });
        }
        setResult(index, "DIAGNOSTIC LOG WRITTEN",
            "sessionId=" + state.sessionId +
            "\nLines=" + lines.length +
            "\nLog destination: runtime.log (when available) and this screen. " +
            (state.bridgeSummary.indexOf("DISABLED") === 0 ?
                "Debug Bridge is disabled; events stayed local." :
                "Debug Bridge streamed the full action sequence to the collector."));
    }

    /* Runs after the final ACTION_RESULT, so SESSION_END stays the last event. */
    function finalizeSession(bridge) {
        var statuses = [];
        var itemIndex;
        var result;

        if (!bridge || typeof bridge.endSession !== "function") { return; }
        for (itemIndex = 0; itemIndex < ACTIONS.length; itemIndex += 1) {
            statuses.push({
                action: ACTIONS[itemIndex].id,
                status: state.results[itemIndex].status
            });
        }
        result = guard(function () {
            return bridge.endSession({
                status: state.mockMode ? "STUB_ONLY" : "CONFIRMED_ON_TV",
                mode: state.mockMode ? "PC_MOCK" : "UE32ES6307_TV",
                actions: statuses,
                safety: "no playback or state-changing Player command was sent",
                classification: "TV observations=CONFIRMED_ON_TV; " +
                    "static findings=REA_VERIFIED; source checks=CONFIRMED_IN_CODE; " +
                    "PC harness=STUB_ONLY; hypotheses=UNCONFIRMED",
                log: state.logLines
            });
            return true;
        }, false);
        if (!result.ok) {
            emitBridge(bridge, "END_SESSION_FAILED", {error: result.error}, "ERROR");
        }
    }

    function runAction(index, runtime, bridge) {
        var handlers = [
            actionSession,
            actionGlobals,
            actionOwnProperties,
            actionPrototype,
            actionFactories,
            actionCreateSef,
            actionOpenDoc,
            actionOpenFirmware,
            actionPostOpen,
            actionDirectObject,
            actionLog
        ];
        var guardResult;
        var result;

        if (index < 0 || index >= ACTIONS.length) {
            return;
        }
        if (index === 0 && bridge && typeof bridge.newSession === "function") {
            /* Rotate first: SESSION_START and all later events share the ID. */
            result = guard(function () { return bridge.newSession(); }, null);
            if (result.ok && result.value) { state.sessionId = result.value; }
            updateBridgeSummary(bridge);
            emitBridge(bridge, "SESSION_START", {session_id: state.sessionId});
        }
        emitBridge(bridge, "ACTION_START", {
            action: ACTIONS[index].id,
            index: index
        });
        guardResult = guard(function () {
            handlers[index](index, runtime, bridge);
            return true;
        });
        if (!guardResult.ok) {
            setResult(index, "ACTION GUARD TRIGGERED",
                "The action threw and was caught independently:\n" + guardResult.error);
            emitBridge(bridge, "ACTION_ERROR", {
                action: ACTIONS[index].id,
                error: guardResult.error
            }, "ERROR");
        }
        result = state.results[index];
        updateBridgeSummary(bridge);
        emitBridge(bridge, "ACTION_RESULT", {
            action: ACTIONS[index].id,
            status: result.status,
            details: result.details
        }, result.status.indexOf("BLOCKED") !== -1 ||
            result.status.indexOf("THREW") !== -1 ||
            result.status.indexOf("FAILED") !== -1 ? "ERROR" : "INFO");
        if (index === ACTIONS.length - 1) {
            finalizeSession(bridge);
        }
    }

    namespace.PlayerApiDiscovery = {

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
                candidates: state.candidates.length,
                factories: state.factories.length,
                sefCreated: !!state.sef,
                sef100Created: !!state.sef2,
                directObjectCreated: !!state.direct,
                opened: {
                    doc: state.opened.doc,
                    firmware: state.opened.firmware,
                    directObject: state.opened.directObject
                },
                lastAction: state.lastAction,
                callCount: state.callLog.length,
                logLineCount: state.logLines.length,
                bridgeSummary: state.bridgeSummary
            };
        },

        runSelected: function (mockMode, runtime, onUpdate, bridge) {
            var index = state.selected;
            var result;

            if (mockMode) {
                mockAction(index);
                updateBridgeSummary(bridge);
            } else {
                runAction(index, runtime, bridge);
            }
            result = state.results[index];
            if (onUpdate) {
                onUpdate();
            }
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
            updateBridgeSummary(bridge);
            return state.bridgeSummary;
        },

        TARGET: TARGET,
        VERSION_DOC: VERSION_DOC,
        VERSION_FIRMWARE: VERSION_FIRMWARE,
        SEF_CLASSID: SEF_CLASSID,
        PLAYER_CLASSID: PLAYER_CLASSID
    };

}(Svyatogor.Runtime));
