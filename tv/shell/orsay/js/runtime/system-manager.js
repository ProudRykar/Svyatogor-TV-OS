/*
 * Svyatogor TV OS - Orsay Runtime
 * system-manager.js - application state and read-only system information.
 *
 * Device information is returned only when both probeSEF and allowSEFReads
 * are explicitly enabled. By default nothing is read from SEF plugins.
 *
 * ES5 only.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    function SystemManager(runtime) {
        this.runtime = runtime;
    }

    SystemManager.prototype.getAppInfo = function () {
        var runtime = this.runtime;
        return {
            name: runtime.config.appName,
            version: runtime.config.appVersion,
            state: runtime.state,
            uptimeMs: new Date().getTime() - runtime.startedAt
        };
    };

    SystemManager.prototype.getVisibility = function () {
        var state = null;
        try {
            if (typeof document.visibilityState !== "undefined") {
                state = document.visibilityState;
            } else if (typeof document.hidden === "boolean") {
                state = document.hidden ? "hidden" : "visible";
            }
        } catch (error) {
            state = null;
        }
        return {
            available: state !== null,
            state: state,
            note: "Orsay WebKit may not expose Page Visibility API"
        };
    };

    SystemManager.prototype._readPlugin = function (pluginId, method, args) {
        if (!this.runtime.tv) {
            return {available: false, reason: "TVManager unavailable"};
        }
        return this.runtime.tv.readSEF(pluginId, method, args);
    };

    SystemManager.prototype.getTVInfo = function () {
        var result = {
            available: false,
            reason: "SEF reads disabled (probeSEF=false, allowSEFReads=false)",
            values: {}
        };
        var firmware;
        var model;
        var modelCode;
        var productCode;

        if (this.runtime.config.allowSEFReads !== true ||
                this.runtime.config.probeSEF !== true) {
            return result;
        }

        firmware = this._readPlugin("NNavi", "GetFirmware", []);
        model = this._readPlugin("NNavi", "GetModel", []);
        modelCode = this._readPlugin("NNavi", "GetModelCode", []);
        productCode = this._readPlugin("TV", "GetProductCode", [0]);

        result.available = true;
        result.reason = "";
        result.values = {
            firmware: firmware.available ? firmware.value : null,
            model: model.available ? model.value : null,
            modelCode: modelCode.available ? modelCode.value : null,
            productCode: productCode.available ? productCode.value : null
        };
        return result;
    };

    /**
     * Device identity values confirmed on UE32ES6307. Reads go through
     * Runtime -> NativeReadProvider -> webapis.tv.info. No SEF and no channel
     * call is made here.
     */
    SystemManager.prototype.getNativeInfo = function () {
        var runtime = this.runtime;
        var fields = [
            {name: "model", method: "getModel"},
            {name: "firmware", method: "getFirmware"},
            {name: "country", method: "getCountry"},
            {name: "timeZone", method: "getTimeZone"},
            {name: "language", method: "getLanguage"},
            {name: "version", method: "getVersion"},
            {name: "epochTime", method: "getEpochTime"}
        ];
        var values = {};
        var available = true;
        var i;

        for (i = 0; i < fields.length; i += 1) {
            values[fields[i].name] = runtime && typeof runtime.readNativeInfo === "function" ?
                runtime.readNativeInfo(fields[i].method) :
                {value: null, available: false, status: "UNSUPPORTED",
                 detail: "Runtime readNativeInfo unavailable",
                 source: "Runtime", simulated: false};
            if (values[fields[i].name].status !== "SUCCESS") {
                available = false;
            }
        }
        return {
            available: available,
            reason: available ? "" : "Some webapis.tv.info methods are unavailable",
            values: values,
            diagnostics: runtime && typeof runtime.getNativeDiagnostics === "function" ?
                runtime.getNativeDiagnostics() : null
        };
    };

    /**
     * Static diagnostics for the device-side ERROR observed in stage 8.2.2.
     * The System UI must not re-run the channel call; only the signature and
     * presence facts are reported here.
     */
    SystemManager.prototype.getChannelDiagnostics = function () {
        var diagnostic = this.runtime &&
            typeof this.runtime.getNativeDiagnostics === "function" ?
            this.runtime.getNativeDiagnostics() : null;

        return {
            status: "ERROR",
            detail: "Device test 8.2.2 returned ERROR; not retried by System UI",
            apiPresent: diagnostic ? !!diagnostic.channelApiPresent : false,
            methods: diagnostic ? diagnostic.channelMethods : null,
            signature: diagnostic ? diagnostic.channelSignature :
                "getCurrentChannel(success, error)",
            callbackContract: diagnostic ? diagnostic.channelCallbackContract :
                "success(value), error(error)",
            lastRead: diagnostic ? diagnostic.lastRead : null
        };
    };

    SystemManager.prototype.getCapabilities = function () {
        return {
            appInfo: true,
            visibility: this.getVisibility().available,
            tvInfoReadEnabled: this.runtime.config.allowSEFReads === true &&
                this.runtime.config.probeSEF === true,
            nativeInfoAvailable: !!(this.runtime && this.runtime.nativeRead),
            widgetReady: !!(this.runtime.registry &&
                this.runtime.registry.isAvailable("Widget")),
            widgetExit: !!(this.runtime.registry &&
                this.runtime.registry.isAvailable("Widget"))
        };
    };

    /* Application lifecycle only. Not invoked by the diagnostics screen. */
    SystemManager.prototype.notifyWidgetReady = function () {
        if (!this.runtime.widgetAPI || typeof this.runtime.widgetAPI.sendReadyEvent !== "function") {
            return false;
        }
        this.runtime.widgetAPI.sendReadyEvent();
        return true;
    };

    SystemManager.prototype.requestExit = function () {
        if (!this.runtime.widgetAPI || typeof this.runtime.widgetAPI.sendExitEvent !== "function") {
            return false;
        }
        this.runtime.widgetAPI.sendExitEvent();
        return true;
    };

    namespace.SystemManager = SystemManager;

}(Svyatogor.Runtime));
