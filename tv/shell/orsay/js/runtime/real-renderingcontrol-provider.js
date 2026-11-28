/*
 * Svyatogor TV OS - Orsay Runtime
 * real-renderingcontrol-provider.js - device-side read-only SOAP adapter.
 *
 * ES5 only. This module is NOT registered by the application and creates no
 * XMLHttpRequest at load time. GetVolume/GetMute are the only actions that can
 * reach xhr.open(). All write methods always return WRITE_BLOCKED.
 *
 * Transport status: remote host checks confirmed that 192.168.88.249:7676
 * serves the Samsung UPnP XML/SOAP stack, but a successful SOAP POST from a
 * computer is NOT proof that an Orsay widget can issue the same request. The
 * diagnostic page must be used on the device before this provider is enabled.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var SERVICE_TYPE = "urn:schemas-upnp-org:service:RenderingControl:1";
    var CONTROL_PATH = "/smp_20_";
    var DEFAULT_ENDPOINT = "http://192.168.88.249:7676" + CONTROL_PATH;
    var READ_ACTIONS = ["GetVolume", "GetMute"];
    var BLOCKED_WRITES = ["setVolume", "setMute"];
    var XHR_STATE_NAMES = ["UNSENT", "OPENED", "HEADERS_RECEIVED", "LOADING", "DONE"];

    function makeError(reason, detail) {
        var result = {reason: reason};
        if (typeof detail !== "undefined" && detail !== null && detail !== "") {
            result.detail = String(detail);
        }
        return result;
    }

    function Deferred() {
        this.deferred = true;
        this.pending = true;
        this.succeeded = false;
        this.value = null;
        this.error = null;
        this.handlers = null;
    }

    Deferred.prototype.then = function (onOk, onError) {
        if (!this.pending) {
            if (this.succeeded) {
                if (typeof onOk === "function") {
                    onOk(this.value);
                }
            } else if (typeof onError === "function") {
                onError(this.error);
            }
            return this;
        }
        this.handlers = {
            ok: typeof onOk === "function" ? onOk : null,
            error: typeof onError === "function" ? onError : null
        };
        return this;
    };

    Deferred.prototype.resolve = function (value) {
        if (!this.pending) {
            return;
        }
        this.pending = false;
        this.succeeded = true;
        this.value = value;
        if (this.handlers && this.handlers.ok) {
            this.handlers.ok(value);
        }
    };

    Deferred.prototype.reject = function (error) {
        if (!this.pending) {
            return;
        }
        this.pending = false;
        this.succeeded = false;
        this.error = error || makeError("UNKNOWN_ERROR");
        if (this.handlers && this.handlers.error) {
            this.handlers.error(this.error);
        }
    };

    function defaultXhrFactory() {
        if (typeof XMLHttpRequest !== "undefined") {
            return new XMLHttpRequest();
        }
        return null;
    }

    function copyFault(fault) {
        if (!fault) {
            return null;
        }
        return {code: fault.code || "", description: fault.description || ""};
    }

    function copyTrace(trace) {
        if (!trace) {
            return null;
        }
        return {
            action: trace.action || "",
            endpoint: trace.endpoint || "",
            state: trace.state || "NOT_CREATED",
            readyStates: trace.readyStates.slice(),
            httpStatus: trace.httpStatus,
            httpStatusText: trace.httpStatusText || "",
            result: trace.result,
            soapFault: copyFault(trace.soapFault),
            timeoutMs: trace.timeoutMs,
            timedOut: trace.timedOut === true,
            networkDetail: trace.networkDetail || "",
            reason: trace.reason || "",
            startedAt: trace.startedAt,
            finishedAt: trace.finishedAt,
            durationMs: trace.finishedAt ? trace.finishedAt - trace.startedAt : null
        };
    }

    function stateName(value) {
        var index = Number(value);
        if (index >= 0 && index < XHR_STATE_NAMES.length) {
            return XHR_STATE_NAMES[index];
        }
        return String(value || "UNKNOWN");
    }

    function eventDetail(event) {
        var parts = [];
        if (!event || typeof event !== "object") {
            return "";
        }
        if (event.type) {
            parts.push("event:" + String(event.type));
        }
        if (event.message) {
            parts.push("message:" + String(event.message));
        }
        return parts.join(" ");
    }

    function extractTag(text, tagName) {
        var expression = "<(?:[A-Za-z0-9_-]+:)?" + tagName +
            ">([^<]*)<\\/(?:[A-Za-z0-9_-]+:)?" + tagName + ">";
        var match = new RegExp(expression).exec(String(text || ""));
        return match ? match[1] : null;
    }

    function normalizeVolume(value) {
        var number;
        if (typeof value !== "number" && typeof value !== "string") {
            return null;
        }
        if (typeof value === "string" && value.replace(/^\s+|\s+$/g, "") === "") {
            return null;
        }
        number = Number(value);
        if (isNaN(number)) {
            return null;
        }
        number = Math.round(number);
        if (number < 0 || number > 100) {
            return null;
        }
        return number;
    }

    function RealRenderingControlProvider(config) {
        var provided = config || {};

        this.runtime = provided.runtime || null;
        this.config = provided;
        this.scope = provided.scope ||
            (typeof window !== "undefined" ? window : null);
        this.xhrFactory = provided.xhrFactory || defaultXhrFactory;
        this.endpoint = provided.endpoint || DEFAULT_ENDPOINT;
        this.timeoutMs = Number(provided.timeoutMs);
        if (isNaN(this.timeoutMs) || this.timeoutMs <= 0) {
            this.timeoutMs = 5000;
        }

        /* Opt-in read permission. Control permission is never consulted. */
        this.allowTVRead = provided.allowTVRead === true;
        this.controlMock = provided.controlMock !== false;
        this.requestInProgress = false;

        /* Only read actions are callable through ControlManager. */
        this.operations = {
            getVolume: true,
            getMute: true
        };

        this.blockedWriteActions = BLOCKED_WRITES.slice();
        this.lastRequest = null;
        this.writeAttemptCount = 0;
    }

    RealRenderingControlProvider.prototype.log = function (level, message) {
        if (this.runtime && typeof this.runtime.log === "function") {
            this.runtime.log(level, message, "RenderingControlProvider");
        }
    };

    RealRenderingControlProvider.prototype.blockedWrite = function (interfaceName,
            detail) {
        var deferred = new Deferred();
        this.writeAttemptCount += 1;
        this.log("warn", interfaceName + " blocked: WRITE_BLOCKED");
        deferred.reject(makeError("WRITE_BLOCKED", detail));
        return deferred;
    };

    RealRenderingControlProvider.prototype._soapRead = function (action, resultTag) {
        var self = this;
        var deferred = new Deferred();
        var xhr;
        var body;
        var timer = null;
        var finished = false;
        var trace;
        var runtimeConfig;

        if (this.requestInProgress) {
            deferred.reject(makeError("REQUEST_IN_PROGRESS"));
            return deferred;
        }
        if (!this.allowTVRead) {
            deferred.reject(makeError("READ_DISABLED"));
            return deferred;
        }
        if (this.controlMock) {
            deferred.reject(makeError("MOCK_MODE_READ_DISABLED"));
            return deferred;
        }
        runtimeConfig = (this.runtime && this.runtime.config) ? this.runtime.config : {};
        if (runtimeConfig.controlMock === true) {
            deferred.reject(makeError("MOCK_MODE_READ_DISABLED"));
            return deferred;
        }
        if (READ_ACTIONS.indexOf(action) === -1) {
            deferred.reject(makeError("ACTION_FORBIDDEN", action));
            return deferred;
        }

        this.requestInProgress = true;
        trace = {
            action: action,
            endpoint: this.endpoint,
            state: "CREATED",
            readyStates: [{state: "CREATED", time: new Date().getTime()}],
            httpStatus: 0,
            httpStatusText: "",
            result: null,
            soapFault: null,
            timeoutMs: this.timeoutMs,
            timedOut: false,
            networkDetail: "",
            reason: "PENDING",
            startedAt: new Date().getTime(),
            finishedAt: null
        };
        this.lastRequest = copyTrace(trace);

        function pushState(name) {
            var last = trace.readyStates[trace.readyStates.length - 1];
            if (!last || last.state !== name) {
                trace.readyStates.push({state: name, time: new Date().getTime()});
            }
            trace.state = name;
            self.lastRequest = copyTrace(trace);
        }

        function finish(reason, payload, status, networkDetail) {
            var text;
            var lower;
            var value;
            var errorCode;
            var description;
            var summary;

            if (finished) {
                return;
            }
            finished = true;
            self.requestInProgress = false;
            if (timer !== null && self.scope &&
                    typeof self.scope.clearTimeout === "function") {
                self.scope.clearTimeout(timer);
            }
            trace.httpStatus = Number(status) || 0;
            trace.reason = reason;
            trace.finishedAt = new Date().getTime();
            if (networkDetail) {
                trace.networkDetail = String(networkDetail);
            }

            if (reason === "TIMEOUT") {
                trace.timedOut = true;
                pushState("TIMEOUT");
                self.lastRequest = copyTrace(trace);
                self.log("warn", action + " TIMEOUT");
                deferred.reject(makeError("TIMEOUT"));
                return;
            }

            if (reason === "TV_UNAVAILABLE" || reason === "XHR_UNAVAILABLE") {
                if (!trace.networkDetail) {
                    trace.networkDetail = "NETWORK_ERROR: exact cause not exposed by browser";
                }
                pushState("NETWORK_ERROR");
                self.lastRequest = copyTrace(trace);
                self.log("warn", action + " " + reason);
                deferred.reject(makeError(reason));
                return;
            }

            text = String(payload || "");
            lower = text.toLowerCase();
            if (lower.indexOf("fault") !== -1 ||
                    lower.indexOf("upnperror") !== -1) {
                errorCode = extractTag(text, "errorCode");
                description = extractTag(text, "errorDescription");
                trace.soapFault = {
                    code: errorCode || "unknown",
                    description: description || ""
                };
                pushState("SOAP_FAULT");
                self.lastRequest = copyTrace(trace);
                self.log("warn", action + " SOAP_FAULT code=" +
                    (errorCode || "unknown"));
                deferred.reject(makeError("SOAP_FAULT",
                    errorCode ? errorCode : "unknown code"));
                return;
            }

            if (Number(status) !== 200) {
                pushState("HTTP_ERROR");
                self.lastRequest = copyTrace(trace);
                self.log("warn", action + " HTTP_ERROR status=" + status);
                deferred.reject(makeError("HTTP_ERROR", String(status)));
                return;
            }

            value = extractTag(text, resultTag);
            if (value === null) {
                pushState("PARSE_ERROR");
                self.lastRequest = copyTrace(trace);
                self.log("warn", action + " PARSE_ERROR");
                deferred.reject(makeError("PARSE_ERROR"));
                return;
            }

            trace.result = value;
            pushState("DONE");
            self.lastRequest = copyTrace(trace);
            summary = self.getDiagnostics().lastRequest;
            self.log("info", action + " SUCCESS http=" + summary.httpStatus);
            deferred.resolve({
                ok: true,
                action: action,
                value: value,
                simulated: false,
                transport: "upnp-soap",
                note: "read-only; device transport confirmed only by this diagnostic run"
            });
        }

        try {
            xhr = this.xhrFactory();
        } catch (error) {
            finish("XHR_UNAVAILABLE", "", 0, "XHR_UNAVAILABLE: " + String(error));
            return deferred;
        }
        if (!xhr || typeof xhr.open !== "function" ||
                typeof xhr.send !== "function" ||
                typeof xhr.setRequestHeader !== "function") {
            finish("XHR_UNAVAILABLE", "", 0, "XHR_UNAVAILABLE");
            return deferred;
        }

        body = '<?xml version="1.0" encoding="utf-8"?>' +
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ' +
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
            '<s:Body><u:' + action + ' xmlns:u="' + SERVICE_TYPE + '">' +
            '<InstanceID>0</InstanceID><Channel>Master</Channel>' +
            '</u:' + action + '></s:Body></s:Envelope>';

        try {
            xhr.open("POST", this.endpoint, true);
            pushState(stateName(xhr.readyState));
            xhr.setRequestHeader("Content-Type", 'text/xml; charset="utf-8"');
            xhr.setRequestHeader("SOAPAction",
                '"' + SERVICE_TYPE + "#" + action + '"');
        } catch (error) {
            finish("XHR_UNAVAILABLE", "", 0,
                "XHR_SETUP_FAILED: " + String(error));
            return deferred;
        }

        xhr.onreadystatechange = function () {
            if (!xhr || finished) {
                return;
            }
            pushState(stateName(xhr.readyState));
            if (xhr.readyState === 4) {
                if (xhr.statusText) {
                    trace.httpStatusText = String(xhr.statusText);
                }
                finish("OK", xhr.responseText, xhr.status);
            }
        };
        xhr.onerror = function (event) {
            finish("TV_UNAVAILABLE", "", 0, eventDetail(event));
        };

        if (this.scope && typeof this.scope.setTimeout === "function") {
            timer = this.scope.setTimeout(function () {
                finish("TIMEOUT", "", 0);
                try {
                    if (xhr && typeof xhr.abort === "function") {
                        xhr.abort();
                    }
                } catch (error) {
                    /* Abort failures never produce a command. */
                }
            }, this.timeoutMs);
        }

        try {
            xhr.send(body);
            pushState(stateName(xhr.readyState));
        } catch (error) {
            finish("TV_UNAVAILABLE", "", 0,
                "XHR_SEND_FAILED: " + String(error));
        }
        return deferred;
    };

    /* ControlManager-compatible read methods. */
    RealRenderingControlProvider.prototype.getVolume = function () {
        return this._soapRead("GetVolume", "CurrentVolume");
    };

    RealRenderingControlProvider.prototype.getMute = function () {
        return this._soapRead("GetMute", "CurrentMute");
    };

    /* Declared write interfaces. They never create an XHR object. */
    RealRenderingControlProvider.prototype.setVolume = function (value) {
        var normalized = normalizeVolume(value);
        var detail = normalized === null ? "INVALID_VOLUME" :
            ("requestedVolume=" + normalized);
        return this.blockedWrite("setVolume", detail);
    };

    RealRenderingControlProvider.prototype.setMute = function (muted) {
        return this.blockedWrite("setMute", "requestedMute=" +
            (muted ? "true" : "false"));
    };

    RealRenderingControlProvider.prototype.getLastRequest = function () {
        return copyTrace(this.lastRequest);
    };

    RealRenderingControlProvider.prototype.getDiagnostics = function () {
        return {
            serviceType: SERVICE_TYPE,
            controlPath: CONTROL_PATH,
            endpoint: this.endpoint,
            timeoutMs: this.timeoutMs,
            allowTVRead: this.allowTVRead,
            allowTVControl: this.allowTVControl,
            controlMock: this.controlMock,
            requestInProgress: this.requestInProgress,
            allowedReadActions: READ_ACTIONS.slice(),
            blockedWriteActions: BLOCKED_WRITES.slice(),
            writeAttemptCount: this.writeAttemptCount,
            lastRequest: copyTrace(this.lastRequest)
        };
    };

    namespace.RealRenderingControlProvider = RealRenderingControlProvider;

    namespace.getDefaultRenderingControlEndpoint = function () {
        return DEFAULT_ENDPOINT;
    };

    /*
     * Explicit opt-in helper for a future approved build. The diagnostic page
     * does not call it and never registers this provider with ControlManager.
     */
    namespace.registerRealRenderingControlProvider = function (manager, config) {
        var provider;

        if (!manager || typeof manager.registerProvider !== "function") {
            return null;
        }
        if (!config || config.allowTVRead !== true ||
                config.controlMock === true ||
                config.enableDeviceSoapReadTest !== true) {
            return null;
        }
        provider = new RealRenderingControlProvider(config);
        manager.registerProvider("renderingControl", {
            layer: "upnp-soap-readonly",
            description: "Prepared read-only RenderingControl provider",
            operations: provider.operations,
            impl: provider
        });
        return provider;
    };

}(Svyatogor.Runtime));
