/*
 * Svyatogor TV OS - Orsay Runtime
 * runtime.js - initialization and coordination of Orsay abstraction modules.
 *
 * ES5 only. No TypeScript, no frameworks, no Node APIs, no async/await.
 * The runtime never sends KEY_* commands and never changes TV state.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var DEFAULTS = {
        appName: "Svyatogor TV OS",
        appVersion: "1.0.0",
        sefObjectId: "pluginSef",
        probeSEF: false,
        allowSEFReads: false,
        // Reads and control are separate opt-ins. Both stay false by default.
        // controlMock defaults to true so a missing flag can never reach a real
        // provider even if allowTVRead/allowTVControl are set later.
        allowTVRead: false,
        allowTVControl: false,
        controlMock: true,
        notifyWidgetReady: false,
        inputTarget: null,
        logLimit: 50,
        eventHistoryLimit: 30,
        keyHistoryLimit: 20
    };

    function copyConfig(source) {
        var config = {};
        var name;
        for (name in DEFAULTS) {
            if (Object.prototype.hasOwnProperty.call(DEFAULTS, name)) {
                config[name] = DEFAULTS[name];
            }
        }
        if (source) {
            for (name in source) {
                if (Object.prototype.hasOwnProperty.call(source, name)) {
                    config[name] = source[name];
                }
            }
        }
        return config;
    }

    function Runtime(config) {
        this.config = copyConfig(config);
        this.state = "created";
        this.startedAt = new Date().getTime();
        this.registry = null;
        this.input = null;
        this.tv = null;
        this.system = null;
        this.media = null;
        this.nativeRead = null;
        this.widgetAPI = null;
        this.listeners = {};
        this.eventHistory = [];
        this.logs = [];
        this.lastEvent = null;
        this._emittingError = false;
    }

    Runtime.prototype.log = function (level, message, context) {
        var entry = {
            level: level,
            message: message,
            context: typeof context === "undefined" ? "" : String(context),
            time: new Date().getTime()
        };
        this.logs.push(entry);
        if (this.logs.length > this.config.logLimit) {
            this.logs.shift();
        }
        if (level === "error" && !this._emittingError) {
            this._emittingError = true;
            this.emit("runtime:error", entry);
            this._emittingError = false;
        }
        return entry;
    };

    Runtime.prototype.getLog = function (level) {
        var result = [];
        var i;
        for (i = 0; i < this.logs.length; i++) {
            if (!level || this.logs[i].level === level) {
                result.push(this.logs[i]);
            }
        }
        return result;
    };

    Runtime.prototype.on = function (eventName, handler) {
        if (typeof handler !== "function") {
            this.log("error", "Event handler must be a function", String(eventName));
            return false;
        }
        if (!this.listeners[eventName]) {
            this.listeners[eventName] = [];
        }
        this.listeners[eventName].push(handler);
        return true;
    };

    Runtime.prototype.off = function (eventName, handler) {
        var list = this.listeners[eventName];
        var i;
        if (!list) {
            return false;
        }
        for (i = 0; i < list.length; i++) {
            if (list[i] === handler) {
                list.splice(i, 1);
                return true;
            }
        }
        return false;
    };

    Runtime.prototype.emit = function (eventName, data) {
        var record = {
            name: eventName,
            data: data || null,
            time: new Date().getTime()
        };
        var list = this.listeners[eventName] || [];
        var i;

        this.lastEvent = record;
        this.eventHistory.push(record);
        if (this.eventHistory.length > this.config.eventHistoryLimit) {
            this.eventHistory.shift();
        }

        for (i = 0; i < list.length; i++) {
            try {
                list[i](record.data, record);
            } catch (error) {
                this.log("error", "Event handler failed: " + eventName, String(error));
            }
        }
        return record;
    };

    Runtime.prototype._createModule = function (name, Constructor) {
        try {
            this[name] = new Constructor(this);
            return true;
        } catch (error) {
            this[name] = null;
            this.log("error", "Module initialization failed: " + name, String(error));
            return false;
        }
    };

    Runtime.prototype.start = function () {
        this.state = "initializing";
        try {
            this.registry = new namespace.APIRegistry(this);
            this.registry.detect();
        } catch (error) {
            this.registry = null;
            this.log("error", "APIRegistry initialization failed", String(error));
        }

        try {
            if (this.registry && this.registry.isAvailable("Widget") &&
                    typeof Common !== "undefined" && Common.API) {
                this.widgetAPI = new Common.API.Widget();
            }
        } catch (error) {
            this.widgetAPI = null;
            this.log("error", "Widget API construction failed", String(error));
        }

        this._createModule("input", namespace.InputManager);
        this._createModule("tv", namespace.TVManager);
        this._createModule("system", namespace.SystemManager);
        this._createModule("media", namespace.MediaManager);
        this._createModule("control", namespace.ControlManager);
        this._createModule("apps", namespace.AppsManager);
        this._createModule("applicationRegistry", namespace.ApplicationRegistry);
        this._createModule("application", namespace.ApplicationRuntime);

        /*
         * Internal applications are registered in the same Runtime instance.
         * They describe the existing Home, System and Diagnostics screens; no
         * external widget, network request or TV state change is involved.
         */
        if (this.application && namespace.registerBuiltInApplications) {
            try {
                namespace.registerBuiltInApplications(this.application, this.config);
            } catch (error) {
                this.log("error", "Built-in application registration failed", String(error));
            }
        }

        /*
         * Runtime-level device identity reads use the same NativeReadProvider
         * as the explicit diagnostics page. This instance is NOT registered in
         * ControlManager and never exposes control operations. Global
         * allowTVRead / allowTVControl defaults remain false; Mock Mode keeps
         * the provider absent so no Samsung API call can occur.
         */
        if (namespace.NativeReadProvider && !this.config.controlMock &&
                this.registry && this.registry.isAvailable("tv.info")) {
            try {
                this.nativeRead = new namespace.NativeReadProvider({
                    runtime: this,
                    scope: window,
                    allowTVRead: true,
                    controlMock: false,
                    timeoutMs: 4000
                });
                this.log("info", "Native read provider attached to Runtime");
            } catch (error) {
                this.nativeRead = null;
                this.log("error", "Native read provider init failed", String(error));
            }
        }

        if (this.config.inputTarget && this.input) {
            this.input.attach(this.config.inputTarget);
        }
        if (this.config.notifyWidgetReady && this.widgetAPI &&
                typeof this.widgetAPI.sendReadyEvent === "function") {
            try {
                this.widgetAPI.sendReadyEvent();
            } catch (error) {
                this.log("error", "sendReadyEvent failed", String(error));
            }
        }

        this.state = "ready";
        this.log("info", "Runtime initialized");
        this.emit("runtime:ready", {
            state: this.state,
            appVersion: this.config.appVersion,
            availableApis: this.registry ? this.registry.getSummary().available : []
        });
        return this;
    };

    Runtime.prototype.getStatus = function () {
        var registrySummary = this.registry ? this.registry.getSummary() : null;
        return {
            state: this.state,
            appName: this.config.appName,
            appVersion: this.config.appVersion,
            uptimeMs: new Date().getTime() - this.startedAt,
            availableApis: registrySummary ? registrySummary.available : [],
            apiCount: registrySummary ? registrySummary.entries.length : 0,
            lastEvent: this.lastEvent,
            errors: this.getLog("error")
        };
    };

    Runtime.prototype.getCapabilities = function () {
        var result = {
            apis: this.registry ? this.registry.getSummary() : null,
            input: this.input ? this.input.getCapabilities() : null,
            tv: this.tv ? this.tv.getCapabilities() : null,
            system: this.system ? this.system.getCapabilities() : null,
            media: this.media ? this.media.getCapabilities() : null,
            control: this.control ? this.control.getState() : null,
            apps: this.apps ? this.apps.getCapabilities() : null,
            application: this.application ? this.application.getCapabilities() : null,
            nativeRead: {
                available: !!this.nativeRead,
                infoMethods: this.nativeRead ?
                    this.nativeRead.getDiagnostics().infoMethods : []
            }
        };
        return result;
    };

    /**
     * Synchronous read-only entry point for device identity values. The
     * underlying webapis.tv.info methods are synchronous; async channel reads
     * are deliberately not used here.
     */
    Runtime.prototype.readNativeInfo = function (method) {
        var result = {
            value: null,
            available: false,
            status: "UNSUPPORTED",
            detail: "Native read provider unavailable",
            source: "NativeReadProvider unavailable",
            simulated: false
        };
        var deferred;
        var settled = null;

        if (!this.nativeRead || typeof this.nativeRead.readInfo !== "function") {
            return result;
        }
        deferred = this.nativeRead.readInfo(method);
        deferred.then(function (data) {
            settled = data;
        }, function (error) {
            settled = error;
        });
        if (!settled) {
            result.status = "ERROR";
            result.detail = "No synchronous result from webapis.tv.info";
            return result;
        }
        result.status = settled.status || (settled.ok ? "SUCCESS" : "ERROR");
        result.available = result.status === "SUCCESS";
        result.value = typeof settled.value === "undefined" ? null : settled.value;
        result.source = settled.api ?
            settled.api + "." + (settled.method || method) + "() [read-only]" :
            "webapis.tv.info";
        result.detail = settled.detail || "";
        return result;
    };

    Runtime.prototype.getNativeDiagnostics = function () {
        if (!this.nativeRead || typeof this.nativeRead.getDiagnostics !== "function") {
            return {available: false, reason: "Native read provider unavailable"};
        }
        return this.nativeRead.getDiagnostics();
    };

    Runtime.prototype.putHTML = function (element, contents) {
        if (!element) {
            return false;
        }
        if (this.widgetAPI && typeof this.widgetAPI.putInnerHTML === "function") {
            try {
                this.widgetAPI.putInnerHTML(element, String(contents));
                return true;
            } catch (error) {
                this.log("error", "putInnerHTML failed", String(error));
            }
        }
        element.innerHTML = String(contents);
        return true;
    };

    Runtime.prototype.destroy = function () {
        if (this.input) {
            this.input.detach();
        }
        this.listeners = {};
        this.state = "destroyed";
        return true;
    };

    namespace.Runtime = Runtime;

    namespace.init = function (config) {
        var instance = new Runtime(config);
        try {
            instance.start();
        } catch (error) {
            instance.state = "error";
            instance.log("error", "Runtime start failed", String(error));
        }
        namespace.current = instance;
        return instance;
    };

}(Svyatogor.Runtime));
