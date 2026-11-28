/*
 * Svyatogor TV OS - Orsay Runtime
 * native-read-provider.js - documented read-only Samsung Legacy WebAPI adapter.
 *
 * ES5 only. No SOAP, no network relay, no SEF Open()/Execute(), no key
 * injection and no state-changing method is present. Methods that are not
 * confirmed for the Orsay 2012 API are explicitly reported as UNSUPPORTED.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var INFO_METHODS = [
        "getCountry", "getLanguage", "getDeviceID", "getFirmware",
        "getModel", "getProduct", "getVersion", "getEpochTime", "getTimeZone"
    ];
    var CHANNEL_METHODS = ["getCurrentChannel", "getCurrentProgram"];
    var OPERATIONS = INFO_METHODS.concat(CHANNEL_METHODS,
        ["getVolume", "getMute", "getCurrentSource"]);
    var TIMEOUT_MS = 4000;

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
                if (typeof onOk === "function") { onOk(this.value); }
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
        if (!this.pending) { return; }
        this.pending = false;
        this.succeeded = true;
        this.value = value;
        if (this.handlers && this.handlers.ok) { this.handlers.ok(value); }
    };

    Deferred.prototype.reject = function (error) {
        if (!this.pending) { return; }
        this.pending = false;
        this.succeeded = false;
        this.error = error || {reason: "UNKNOWN_ERROR", status: "ERROR"};
        if (this.handlers && this.handlers.error) { this.handlers.error(this.error); }
    };

    function errorText(error) {
        if (!error) { return "UNKNOWN"; }
        if (error.name && error.message) {
            return String(error.name) + ": " + String(error.message);
        }
        if (error.message) { return String(error.message); }
        return String(error);
    }

    function copy(record) {
        if (!record) { return null; }
        return {
            api: record.api || "",
            method: record.method || "",
            status: record.status || "ERROR",
            result: record.result,
            detail: record.detail || "",
            reason: record.reason || "",
            extra: record.extra || null,
            simulated: false,
            stateChanging: false
        };
    }

    function NativeReadProvider(config) {
        var provided = config || {};
        var i;

        this.runtime = provided.runtime || null;
        this.scope = provided.scope ||
            (typeof window !== "undefined" ? window : null);
        this.timeoutMs = Number(provided.timeoutMs);
        if (isNaN(this.timeoutMs) || this.timeoutMs <= 0) {
            this.timeoutMs = TIMEOUT_MS;
        }
        this.allowTVRead = provided.allowTVRead === true;
        this.controlMock = provided.controlMock !== false;
        this.lastRead = null;
        this.operations = {};
        for (i = 0; i < OPERATIONS.length; i += 1) {
            this.operations[OPERATIONS[i]] = true;
        }
    }

    NativeReadProvider.prototype.log = function (level, message) {
        if (this.runtime && typeof this.runtime.log === "function") {
            this.runtime.log(level, message, "NativeReadProvider");
        }
    };

    NativeReadProvider.prototype._record = function (api, method, status,
            result, detail, reason, extra) {
        this.lastRead = {
            api: api || "",
            method: method || "",
            status: status || "ERROR",
            result: typeof result === "undefined" ? null : result,
            detail: detail || "",
            reason: reason || "",
            extra: extra || null,
            simulated: false,
            stateChanging: false
        };
        return copy(this.lastRead);
    };

    NativeReadProvider.prototype._guard = function () {
        if (this.controlMock ||
                (this.runtime && this.runtime.config &&
                 this.runtime.config.controlMock === true)) {
            return "MOCK_MODE_READ_DISABLED";
        }
        if (!this.allowTVRead) {
            return "READ_DISABLED";
        }
        return "";
    };

    NativeReadProvider.prototype._infoApi = function () {
        var w = this.scope;
        if (!w || !w.webapis || !w.webapis.tv || !w.webapis.tv.info) {
            return null;
        }
        return w.webapis.tv.info;
    };

    NativeReadProvider.prototype._channelApi = function () {
        var w = this.scope;
        if (!w || !w.webapis || !w.webapis.tv || !w.webapis.tv.channel) {
            return null;
        }
        return w.webapis.tv.channel;
    };

    NativeReadProvider.prototype._unsupported = function (api, method, detail) {
        var deferred = new Deferred();
        var record = this._record(api, method, "UNSUPPORTED", null,
            detail || "Method not available on this device", "UNSUPPORTED");
        this.log("warn", method + " UNSUPPORTED");
        deferred.reject({
            reason: "UNSUPPORTED",
            status: "UNSUPPORTED",
            detail: record.detail
        });
        return deferred;
    };

    NativeReadProvider.prototype._denied = function (method, reason) {
        var deferred = new Deferred();
        this._record("native", method, "ERROR", null, reason, reason);
        deferred.reject({reason: reason, status: "ERROR", detail: reason});
        return deferred;
    };

    NativeReadProvider.prototype._info = function (method) {
        var deferred = new Deferred();
        var api;
        var value;

        if (this._guard()) {
            return this._denied(method, this._guard());
        }
        api = this._infoApi();
        if (!api || typeof api[method] !== "function") {
            return this._unsupported("webapis.tv.info", method,
                "webapis.tv.info." + method + "() not present on this device");
        }
        try {
            value = api[method]();
        } catch (error) {
            this._record("webapis.tv.info", method, "ERROR", null,
                errorText(error), "API_ERROR");
            this.log("warn", method + " ERROR");
            deferred.reject({reason: "API_ERROR", status: "ERROR",
                detail: errorText(error)});
            return deferred;
        }
        if (typeof value === "undefined" || value === null || value === "") {
            this._record("webapis.tv.info", method, "ERROR", null,
                "Method returned no value", "EMPTY_RESULT");
            deferred.reject({reason: "EMPTY_RESULT", status: "ERROR",
                detail: "Method returned no value"});
            return deferred;
        }
        this._record("webapis.tv.info", method, "SUCCESS", value, "", "OK");
        this.log("info", method + " SUCCESS");
        deferred.resolve({
            ok: true,
            api: "webapis.tv.info",
            method: method,
            value: value,
            status: "SUCCESS",
            simulated: false,
            stateChanging: false
        });
        return deferred;
    };

    NativeReadProvider.prototype._channel = function (method) {
        var deferred = new Deferred();
        var api;
        var self = this;
        var finished = false;
        var timer = null;

        if (this._guard()) {
            return this._denied(method, this._guard());
        }
        api = this._channelApi();
        if (!api || typeof api[method] !== "function") {
            return this._unsupported("webapis.tv.channel", method,
                "webapis.tv.channel." + method + "() not present on this device");
        }

        function signature() {
            return {
                apiPresent: !!self._channelApi(),
                methodType: typeof api[method],
                methodArity: Number(api[method].length || 0),
                documentedSignature: method + "(success, error)",
                callbackContract: "success(value), error(error)",
                timeoutMs: self.timeoutMs
            };
        }

        function finish(status, value, detail, reason, extra) {
            if (finished) { return; }
            finished = true;
            if (timer !== null && self.scope &&
                    typeof self.scope.clearTimeout === "function") {
                self.scope.clearTimeout(timer);
            }
            var trace = signature();
            if (extra) {
                for (var key in extra) {
                    if (Object.prototype.hasOwnProperty.call(extra, key)) {
                        trace[key] = extra[key];
                    }
                }
            }
            self._record("webapis.tv.channel", method, status, value,
                detail || "", reason || "", trace);
            if (status === "SUCCESS") {
                self.log("info", method + " SUCCESS");
                deferred.resolve({
                    ok: true,
                    api: "webapis.tv.channel",
                    method: method,
                    value: value,
                    status: "SUCCESS",
                    simulated: false,
                    stateChanging: false
                });
                return;
            }
            self.log("warn", method + " " + status);
            deferred.reject({reason: reason || "API_ERROR", status: status,
                detail: detail || "", extra: trace});
        }

        try {
            api[method](function (value) {
                finish("SUCCESS", value, "", "OK",
                    {origin: "success-callback"});
            }, function (error) {
                finish("ERROR", null, errorText(error), "API_ERROR",
                    {origin: "error-callback"});
            });
        } catch (error) {
            finish("ERROR", null, errorText(error), "API_ERROR",
                {origin: "throw"});
            return deferred;
        }
        if (this.scope && typeof this.scope.setTimeout === "function") {
            timer = this.scope.setTimeout(function () {
                finish("ERROR", null, "No callback within " + self.timeoutMs +
                    " ms", "TIMEOUT", {origin: "timeout"});
            }, this.timeoutMs);
        }
        return deferred;
    };

    NativeReadProvider.prototype.getCountry = function () {
        return this._info("getCountry");
    };
    NativeReadProvider.prototype.getLanguage = function () {
        return this._info("getLanguage");
    };
    NativeReadProvider.prototype.getDeviceID = function () {
        return this._info("getDeviceID");
    };
    NativeReadProvider.prototype.getFirmware = function () {
        return this._info("getFirmware");
    };
    NativeReadProvider.prototype.getModel = function () {
        return this._info("getModel");
    };
    NativeReadProvider.prototype.getProduct = function () {
        return this._info("getProduct");
    };
    NativeReadProvider.prototype.getVersion = function () {
        return this._info("getVersion");
    };
    NativeReadProvider.prototype.getEpochTime = function () {
        return this._info("getEpochTime");
    };
    NativeReadProvider.prototype.getTimeZone = function () {
        return this._info("getTimeZone");
    };

    /* Generic entry point used by Runtime/SystemManager. Info methods only. */
    NativeReadProvider.prototype.readInfo = function (method) {
        if (INFO_METHODS.indexOf(method) === -1) {
            return this._unsupported("webapis.tv.info", String(method),
                "Method is not in the confirmed webapis.tv.info whitelist");
        }
        return this._info(method);
    };

    NativeReadProvider.prototype.getCurrentChannel = function () {
        return this._channel("getCurrentChannel");
    };
    NativeReadProvider.prototype.getCurrentProgram = function () {
        return this._channel("getCurrentProgram");
    };

    /* Not present in the documented 2012 Orsay read-only API surface. */
    NativeReadProvider.prototype.getVolume = function () {
        return this._unsupported("none", "getVolume",
            "No documented native Orsay volume read method; SOAP is not used");
    };
    NativeReadProvider.prototype.getMute = function () {
        return this._unsupported("none", "getMute",
            "No documented native Orsay mute read method; SOAP is not used");
    };
    NativeReadProvider.prototype.getCurrentSource = function () {
        return this._unsupported("none", "getCurrentSource",
            "tv.channel returns a channel, not an input source; source read is unsupported");
    };

    NativeReadProvider.prototype.getLastRead = function () {
        return copy(this.lastRead);
    };

    NativeReadProvider.prototype.getDiagnostics = function () {
        var channelApi = this._channelApi();
        return {
            layer: "samsung-native-readonly",
            allowTVRead: this.allowTVRead,
            controlMock: this.controlMock,
            infoApiPresent: !!this._infoApi(),
            infoMethods: INFO_METHODS.slice(),
            channelApiPresent: !!channelApi,
            channelMethods: {
                getCurrentChannel: channelApi ?
                    typeof channelApi.getCurrentChannel : "missing",
                getCurrentProgram: channelApi ?
                    typeof channelApi.getCurrentProgram : "missing"
            },
            channelSignature: "getCurrentChannel(success, error)",
            channelCallbackContract: "success(value), error(error)",
            channelStatus: "ERROR (device test 8.2.2; not retried by System UI)",
            supportedOperations: OPERATIONS.slice(),
            volume: "UNSUPPORTED",
            mute: "UNSUPPORTED",
            source: "UNSUPPORTED",
            lastRead: copy(this.lastRead)
        };
    };

    namespace.NativeReadProvider = NativeReadProvider;

}(Svyatogor.Runtime));
