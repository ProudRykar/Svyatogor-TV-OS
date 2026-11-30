/*
 * Svyatogor TV OS - Orsay Runtime
 * debug-bridge.js - one-way TV -> PC diagnostic transport.
 *
 * ES5 only. Nothing is sent unless the developer explicitly enables the bridge
 * in js/debug-bridge-config.js or opens the diagnostic screen with ?collector=
 * pointing at a PC collector. PC Mock Mode is always inert.
 *
 * The transport is XMLHttpRequest with asynchronous POST and a guarded
 * fallback path: if XMLHttpRequest or setTimeout is missing, the queue stays
 * in memory and the diagnostic screen keeps working. There are no Promises,
 * fetch, WebSocket, workers, persistent storage or remote commands. The bridge
 * never reads USB files and never calls a Player/SEF method.
 *
 * Only a session ID, event counters and diagnostic payloads are transmitted.
 * The optional access token is sent in the X-Svyatogor-Token header only and
 * is never placed in an event, URL or error description.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var EVENT_PATH = "/api/events";
    var REPORT_PATH = "/api/report";
    var TOKEN_HEADER = "X-Svyatogor-Token";
    var CATEGORY = "DEBUG_BRIDGE";
    var REPORT_CATEGORY = "PLAYER_API_DISCOVERY";

    var DEFAULTS = {
        enabled: false,
        endpoint: "",
        token: "",
        scenario: "",
        appVersion: "1.9.5.0-player-api-discovery",
        firmwareVersion: "",
        sessionId: "",
        batchSize: 1,
        queueLimit: 200,
        maxRetries: 3,
        retryDelayMs: 800,
        mockMode: false,
        onStateChange: null
    };

    var state = {
        ready: false,
        enabled: false,
        reason: "NOT_INITIALIZED",
        config: null,
        sessionId: "",
        sequence: 0,
        queue: [],
        inFlight: false,
        transportKind: "",
        capabilities: "",
        accepted: 0,
        dropped: 0,
        failed: 0,
        localEvents: 0,
        startedAt: "",
        ended: false,
        lastStatus: null,
        lastError: null,
        errors: []
    };

    function pad(value) {
        return String(value).length < 2 ? "0" + String(value) : String(value);
    }

    function guard(fn, fallback) {
        try {
            return {ok: true, value: fn()};
        } catch (error) {
            return {ok: false, value: fallback, error: error};
        }
    }

    function describeError(error) {
        var result = guard(function () {
            if (error && typeof error.name === "string" &&
                    typeof error.message === "string") {
                return error.name + ": " + error.message;
            }
            return String(error);
        }, "error description unavailable");
        return result.ok ? result.value : "error description unavailable";
    }

    function safeString(value, limit) {
        var result = guard(function () {
            var text = typeof value === "undefined" || value === null ?
                "" : String(value);
            return text.length > limit ? text.substring(0, limit) + "..." : text;
        }, "");
        return result.ok ? result.value : "";
    }

    function newSessionId() {
        var date = new Date();
        var random = 0;
        var randomResult = guard(function () {
            return Math.floor(Math.random() * 1000000);
        }, 0);

        if (randomResult.ok) { random = randomResult.value; }
        return "PAD-" + date.getFullYear() + pad(date.getMonth() + 1) +
            pad(date.getDate()) + "-" + pad(date.getHours()) +
            pad(date.getMinutes()) + pad(date.getSeconds()) + "-" +
            ("000000" + random).slice(-6);
    }

    function tvNow() {
        var iso = guard(function () {
            return typeof dateToISOString === "function" ?
                dateToISOString(new Date()) : null;
        }, null);
        var date = new Date();

        if (iso.ok && iso.value) { return iso.value; }
        return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" +
            pad(date.getDate()) + "T" + pad(date.getHours()) + ":" +
            pad(date.getMinutes()) + ":" + pad(date.getSeconds());
    }

    function dateToISOString(date) {
        return date.toISOString();
    }

    function safePayload(value, depth, seen) {
        var result;
        var index;
        var keys;
        var key;
        var nested;
        var type;

        if (value === null) { return null; }
        type = typeof value;
        if (type === "string") { return safeString(value, 2000); }
        if (type === "number" || type === "boolean") {
            return isFinite(value) ? value : null;
        }
        if (type !== "object") { return "<" + type + ">"; }
        if (!depth) { return "<depth-limit>"; }
        if (seen.indexOf(value) !== -1) { return "<circular>"; }
        seen.push(value);

        if (Object.prototype.toString.call(value) === "[object Array]") {
            result = [];
            for (index = 0; index < value.length && result.length < 24; index += 1) {
                result.push(safePayload(value[index], depth - 1, seen));
            }
            return result;
        }
        result = {};
        keys = guard(function () {
            return typeof Object.keys === "function" ? Object.keys(value) : null;
        }, null);
        if (keys.ok && keys.value) {
            for (index = 0; index < keys.value.length &&
                    index < 24; index += 1) {
                key = String(keys.value[index]);
                nested = guard(function () { return value[key]; }, undefined);
                if (!nested.ok || typeof nested.value === "function" ||
                        typeof nested.value === "undefined") {
                    continue;
                }
                result[key] = safePayload(nested.value, depth - 1, seen);
            }
        }
        return result;
    }

    function queryParams() {
        var result = {};
        var search = window.location && window.location.search ?
            String(window.location.search) : "";
        var parts;
        var index;
        var position;
        var key;
        var value;

        if (search.charAt(0) === "?") { search = search.substring(1); }
        parts = search.split("&");
        for (index = 0; index < parts.length; index += 1) {
            position = parts[index].indexOf("=");
            key = position < 0 ? parts[index] : parts[index].substring(0, position);
            value = position < 0 ? "" : parts[index].substring(position + 1);
            guard(function () {
                result[decodeURIComponent(key)] =
                    decodeURIComponent(value.replace(/\+/g, " "));
                return true;
            }, false);
        }
        return result;
    }

    function merge(target, source) {
        var name;
        if (!source || typeof source !== "object") { return target; }
        for (name in source) {
            if (Object.prototype.hasOwnProperty.call(source, name)) {
                target[name] = source[name];
            }
        }
        return target;
    }

    function normalizeEndpoint(value) {
        var text = guard(function () { return String(value || ""); }, "");
        var endpoint;

        if (!text.ok) { return ""; }
        endpoint = text.value.replace(/\/+$/, "");
        if (endpoint.indexOf("http://") !== 0 &&
                endpoint.indexOf("https://") !== 0) {
            /* Accept a bare host:port from widget config, never a free-form URL. */
            if (!/^[A-Za-z0-9._:-]+$/.test(endpoint) ||
                    endpoint.indexOf(":") === -1) {
                return "";
            }
            endpoint = "http://" + endpoint;
        }
        if (/\s/.test(endpoint)) { return ""; }
        return endpoint;
    }

    function schedule(fn, delay) {
        var timer = guard(function () {
            return typeof setTimeout === "function" ?
                setTimeout(fn, delay || 0) : null;
        }, null);
        if (timer.ok && (timer.value !== null || typeof setTimeout === "function")) {
            return true;
        }
        return false;
    }

    function noteError(code) {
        state.lastError = code;
        state.errors.push({code: code, at: tvNow()});
        if (state.errors.length > 10) { state.errors.shift(); }
        if (typeof state.config.onStateChange === "function") {
            guard(function () {
                state.config.onStateChange(getState());
                return true;
            }, false);
        }
    }

    function buildEvent(category, event, level, payload) {
        state.sequence += 1;
        return {
            session_id: state.sessionId,
            sequence: state.sequence,
            timestamp_tv: tvNow(),
            category: safeString(category || CATEGORY, 80),
            event: safeString(event, 80),
            level: safeString(level || "INFO", 16),
            payload: safePayload(payload || {}, 3, [])
        };
    }

    function enqueue(path, body) {
        var item = {path: path, body: body, attempts: 0};
        var scheduled;

        state.queue.push(item);
        while (state.queue.length > state.config.queueLimit) {
            state.queue.shift();
            state.dropped += 1;
        }
        if (!state.inFlight) {
            scheduled = schedule(function () { flush(); }, 0);
            if (!scheduled) {
                guard(function () { flush(); return true; }, false);
            }
        }
        return true;
    }

    function laneSucceeded(item) {
        state.queue.shift();
        state.accepted += 1;
        state.lastStatus = 200;
        state.inFlight = false;
        schedule(function () { flush(); }, 0);
        return item;
    }

    function laneFailed(item, code) {
        var scheduled;

        state.inFlight = false;
        noteError(code);
        item.attempts += 1;
        if (item.attempts >= state.config.maxRetries) {
            state.queue.shift();
            state.failed += 1;
            schedule(function () { flush(); }, 0);
            return false;
        }
        scheduled = schedule(function () { flush(); },
            state.config.retryDelayMs * item.attempts);
        if (!scheduled) {
            guard(function () { flush(); return true; }, false);
        }
        return false;
    }

    /* UE32ES6307 reported NO_TRANSPORT. Probe every legacy constructor path so
       the screen can show exactly which host objects exist, and use ActiveXObject
       when an IE-compatible WebKit exposes it instead of XMLHttpRequest. */
    function transportCapabilities() {
        var probes = [
            {name: "XHR", get: function () { return window.XMLHttpRequest; }},
            {name: "GLOBAL", get: function () {
                return typeof XMLHttpRequest === "undefined" ? null : XMLHttpRequest;
            }},
            {name: "ACTIVEX", get: function () { return window.ActiveXObject; }},
            {name: "COMMON", get: function () {
                return window.Common && window.Common.API ?
                    window.Common.API.XMLHttpRequest : null;
            }}
        ];
        var parts = [];
        var index;
        var result;

        for (index = 0; index < probes.length; index += 1) {
            result = guard(probes[index].get, null);
            parts.push(probes[index].name + "=" +
                (!result.ok || !result.value ? "none" : typeof result.value));
        }
        return parts.join(",");
    }

    function createRequest() {
        var candidates = [];
        var index;
        var value;
        var result;
        var request;

        candidates.push({name: "XMLHttpRequest", construct: function (ctor) {
            return new ctor();
        }, get: function () { return window.XMLHttpRequest; }});
        candidates.push({name: "global-XMLHttpRequest", construct: function (ctor) {
            return new ctor();
        }, get: function () {
            return typeof XMLHttpRequest === "undefined" ? null : XMLHttpRequest;
        }});
        candidates.push({name: "ActiveXObject", construct: function (ctor) {
            return new ctor("Microsoft.XMLHTTP");
        }, get: function () { return window.ActiveXObject; }});
        candidates.push({name: "Common.API.XMLHttpRequest", construct: function (ctor) {
            return new ctor();
        }, get: function () {
            return window.Common && window.Common.API ?
                window.Common.API.XMLHttpRequest : null;
        }});

        for (index = 0; index < candidates.length; index += 1) {
            value = guard(candidates[index].get, null);
            if (!value.ok || !value.value) { continue; }
            result = guard(function () {
                return candidates[index].construct(value.value);
            }, null);
            if (!result.ok || !result.value) { continue; }
            request = result.value;
            if (typeof request.open === "function" &&
                    typeof request.send === "function" &&
                    typeof request.setRequestHeader === "function") {
                return {request: request, kind: candidates[index].name};
            }
        }
        return null;
    }

    function flush() {
        var item;
        var endpoint;
        var xhr;
        var transport;
        var result;
        var body;

        if (!state.enabled || state.inFlight || !state.queue.length) {
            return false;
        }
        item = state.queue[0];
        endpoint = normalizeEndpoint(state.config.endpoint);
        if (!endpoint) {
            state.enabled = false;
            state.reason = "INVALID_ENDPOINT";
            noteError("INVALID_ENDPOINT");
            return false;
        }
        transport = createRequest();
        if (!transport) {
            noteError("XHR_UNAVAILABLE:" + transportCapabilities());
            return false;
        }
        xhr = transport.request;
        state.transportKind = transport.kind;
        result = guard(function () { return JSON.stringify(item.body); }, null);
        if (!result.ok || typeof result.value !== "string") {
            state.queue.shift();
            state.failed += 1;
            noteError("SERIALIZE_FAILED");
            return false;
        }
        body = result.value;

        state.inFlight = true;
        result = guard(function () {
            xhr.onreadystatechange = function () {
                var status;

                if (!xhr || xhr.readyState !== 4 || !state.inFlight) {
                    return;
                }
                status = guard(function () { return xhr.status; }, 0);
                if (status.ok && status.value >= 200 && status.value < 300) {
                    laneSucceeded(item);
                } else {
                    laneFailed(item, "HTTP_" + (status.ok ? status.value : "UNKNOWN"));
                }
            };
            xhr.open("POST", endpoint + item.path, true);
            xhr.setRequestHeader("Content-Type", "application/json; charset=utf-8");
            if (state.config.token) {
                xhr.setRequestHeader(TOKEN_HEADER, state.config.token);
            }
            xhr.send(body);
            return true;
        }, false);
        if (!result.ok || result.value !== true) {
            laneFailed(item, "SEND_FAILED");
        }
        return true;
    }

    function log(category, event, payload, level) {
        var item;

        state.localEvents += 1;
        if (!state.enabled) { return false; }
        item = buildEvent(category, event, level || "INFO", payload);
        return enqueue(EVENT_PATH, item);
    }

    function endSession(report) {
        var source = report && typeof report === "object" ? report : {};
        var status = safeString(source.status || "UNKNOWN", 40);
        var payload = {
            session_id: state.sessionId,
            scenario: state.config.scenario,
            status: status,
            events_queued: state.sequence,
            events_accepted: state.accepted,
            dropped: state.dropped,
            failed: state.failed
        };
        /* SESSION_END is itself part of the emitted sequence. */
        log(REPORT_CATEGORY, "SESSION_END", payload, "INFO");
        var finalReport = {
            session_id: state.sessionId,
            schema_version: 1,
            scenario: state.config.scenario,
            app_version: state.config.appVersion,
            firmware_version: state.config.firmwareVersion,
            started_at_tv: state.startedAt,
            finished_at_tv: tvNow(),
            status: status,
            event_count: state.sequence,
            events_accepted: state.accepted,
            events_dropped: state.dropped,
            events_failed: state.failed,
            last_error: state.lastError,
            details: safePayload(source, 3, [])
        };

        state.ended = true;
        if (!state.enabled) { return false; }
        return enqueue(REPORT_PATH, {session_id: state.sessionId, report: finalReport});
    }

    function newSession() {
        state.sessionId = newSessionId();
        state.sequence = 0;
        state.queue = [];
        state.accepted = 0;
        state.dropped = 0;
        state.failed = 0;
        state.startedAt = tvNow();
        state.ended = false;
        state.lastError = null;
        return state.sessionId;
    }

    function getState() {
        return {
            ready: state.ready,
            enabled: state.enabled,
            reason: state.reason,
            sessionId: state.sessionId,
            sequence: state.sequence,
            queued: state.queue.length,
            inFlight: state.inFlight,
            transportKind: state.transportKind,
            capabilities: state.capabilities,
            accepted: state.accepted,
            dropped: state.dropped,
            failed: state.failed,
            localEvents: state.localEvents,
            ended: state.ended,
            lastStatus: state.lastStatus,
            lastError: state.lastError,
            endpointSet: !!state.config.endpoint,
            errors: state.errors.slice(0)
        };
    }

    namespace.DebugBridge = {

        init: function (config) {
            var merged = {};
            var query;
            var endpointResult;
            var transportResult;

            merge(merged, DEFAULTS);
            merge(merged, window.SvyatogorDebugBridgeConfig);
            merge(merged, config);
            state.config = merged;
            query = queryParams();

            /* Token is deliberately never read from the URL. */
            if (query.collector) {
                merged.endpoint = query.collector;
                merged.enabled = true;
            }
            if (query.bridge === "0") { merged.enabled = false; }
            if (query.bridge === "1" && merged.endpoint) { merged.enabled = true; }
            if (query.scenario) { merged.scenario = query.scenario; }

            endpointResult = normalizeEndpoint(merged.endpoint);
            merged.endpoint = endpointResult;
            state.capabilities = transportCapabilities();
            transportResult = guard(createRequest, null);

            newSession();
            state.ready = true;
            state.localEvents = 0;
            state.lastStatus = null;
            state.errors = [];

            if (merged.mockMode) {
                state.enabled = false;
                state.reason = "PC_MOCK_INERT";
            } else if (!merged.enabled || !merged.endpoint) {
                state.enabled = false;
                state.reason = "DISABLED_BY_CONFIG";
            } else if (transportResult.ok && transportResult.value) {
                state.enabled = true;
                state.transportKind = transportResult.value.kind;
                state.reason = "READY · " + state.transportKind;
            } else {
                state.enabled = false;
                state.reason = "NO_TRANSPORT · " + state.capabilities;
            }
            return getState();
        },

        log: function (category, event, payload) {
            return log(category, event, payload, "INFO");
        },

        info: function (category, event, payload) {
            return log(category, event, payload, "INFO");
        },

        warn: function (category, event, payload) {
            return log(category, event, payload, "WARN");
        },

        error: function (category, event, payload) {
            return log(category, event, payload, "ERROR");
        },

        flush: function () {
            if (!state.enabled || !state.queue.length) { return false; }
            if (state.inFlight) { return true; }
            return flush();
        },

        endSession: function (report) {
            return endSession(report);
        },

        newSession: function () {
            return newSession();
        },

        isEnabled: function () {
            return state.enabled;
        },

        getSessionId: function () {
            return state.sessionId;
        },

        getState: function () {
            return getState();
        },

        EVENT_PATH: EVENT_PATH,
        REPORT_PATH: REPORT_PATH,
        TOKEN_HEADER: TOKEN_HEADER
    };

}(Svyatogor.Runtime));
