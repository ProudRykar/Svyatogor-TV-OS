/*
 * Svyatogor TV OS - Orsay Runtime
 * api-registry.js - safe detection and registration of Samsung Legacy APIs.
 *
 * ES5 only. Detection never changes TV state. SEF plugin probing is opt-in
 * and disabled by default (runtime config.probeSEF).
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var COMMON_MODULES = [
        {
            id: "Widget",
            name: "Common.API.Widget",
            script: "$MANAGER_WIDGET/Common/API/Widget.js",
            methods: ["sendReadyEvent", "sendExitEvent", "sendReturnEvent",
                      "blockNavigation", "putInnerHTML"],
            source: "Samsung Legacy API: Widget Object (SDK 2.5-5.1, 2011-2014)",
            confidence: "documented"
        },
        {
            id: "TVKeyValue",
            name: "Common.API.TVKeyValue",
            script: "$MANAGER_WIDGET/Common/API/TVKeyValue.js",
            methods: ["KEY_TOOLS", "KEY_MUTE", "KEY_RETURN", "KEY_UP", "KEY_DOWN",
                      "KEY_LEFT", "KEY_RIGHT", "KEY_WHEELDOWN", "KEY_WHEELUP",
                      "KEY_ENTER", "KEY_INFO", "KEY_EXIT", "KEY_RED", "KEY_GREEN",
                      "KEY_YELLOW", "KEY_BLUE", "KEY_INFOLINK", "KEY_RW",
                      "KEY_PAUSE", "KEY_FF", "KEY_PLAY", "KEY_STOP", "KEY_0-KEY_9",
                      "KEY_EMPTY", "KEY_PRECH", "KEY_SOURCE", "KEY_CHLIST",
                      "KEY_MENU", "KEY_WLINK", "KEY_CC", "KEY_CONTENT",
                      "KEY_FAVCH", "KEY_REC", "KEY_EMODE", "KEY_DMA",
                      "KEY_PANEL_CH_UP", "KEY_PANEL_CH_DOWN", "KEY_PANEL_VOL_UP",
                      "KEY_PANEL_VOL_DOWN", "KEY_PANEL_ENTER", "KEY_PANEL_SOURCE",
                      "KEY_PANEL_MENU", "KEY_PANEL_POWER"],
            source: "Samsung Legacy API: TVKeyValue Object (SDK 2.5-5.1, 2011-2014)",
            confidence: "documented"
        },
        {
            id: "Plugin",
            name: "Common.API.Plugin",
            script: "$MANAGER_WIDGET/Common/API/Plugin.js",
            methods: ["registKey", "unregistKey", "registAllKey", "unregistAllKey",
                      "registIMEKey", "unregistIMEKey", "registFullWidgetKey",
                      "registPartWidgetKey", "SetBannerState", "ShowTools",
                      "setOnWatchDog", "setOffWatchDog", "setOnOSDState",
                      "setOffOSDState", "setOnIdleEvent", "setOffIdleEvent",
                      "setOnScreenSaver", "setOffScreenSaver", "isViewerKey",
                      "setOnFullScreen", "setOffFullScreen"],
            source: "Samsung Legacy API: Plugin Objects (SDK 2.5-5.1, 2011-2014)",
            confidence: "documented"
        },
        {
            id: "CImageViewer",
            name: "Common.API.CImageViewer",
            script: "$MANAGER_WIDGET/Common/API/CImageViewer.js",
            methods: ["documented image viewer methods"],
            source: "Samsung Legacy API: CImageViewer Module",
            confidence: "documented"
        }
    ];

    var SEF_PLUGINS = [
        {
            id: "NNavi",
            name: "NNavi (SEF)",
            open: ["NNavi", "1.016", "NNavi"],
            methods: ["GetServerType", "GetFirmware", "GetAppKey", "GetDUID",
                      "GetModel", "GetSystemVersion", "GetModelCode"],
            readOnlyMethods: ["GetServerType", "GetFirmware", "GetAppKey", "GetDUID",
                              "GetModel", "GetSystemVersion", "GetModelCode"],
            stateChangingMethods: ["SetBannerState"],
            source: "Samsung Legacy API: NNAVI.pdf"
        },
        {
            id: "AppCommon",
            name: "AppCommon (SEF)",
            open: ["AppCommon", "1.001", "AppCommon"],
            methods: ["SubscribeEvent", "UnsubscribeEvent"],
            readOnlyMethods: [],
            stateChangingMethods: [],
            source: "Samsung Legacy API: APPCOMMON.pdf (app event subscription only)"
        },
        {
            id: "TV",
            name: "TV (SEF)",
            open: ["TV", "1.001", "TV"],
            methods: ["FlagStreamDST", "GetDST", "GetTimeZone",
                      "GetTimeZone_Offset", "GetDisplayPanelType",
                      "GetProductType", "GetProductCode"],
            readOnlyMethods: ["FlagStreamDST", "GetDST", "GetTimeZone",
                              "GetTimeZone_Offset", "GetDisplayPanelType",
                              "GetProductType", "GetProductCode"],
            stateChangingMethods: [],
            source: "Samsung Legacy API: TV.pdf"
        }
    ];

    var WEB_APIS = [
        {
            id: "tv.channel",
            name: "webapis.tv.channel",
            script: "$MANAGER_WIDGET/Common/webapi/1.0/webapis.js",
            methods: ["getCurrentChannel", "getCurrentProgram", "getChannelList",
                      "findChannel", "getNumOfAvailableTuner", "getProgramList"],
            readOnlyMethods: ["getCurrentChannel", "getCurrentProgram", "getChannelList",
                              "findChannel", "getNumOfAvailableTuner", "getProgramList"],
            stateChangingMethods: ["tune", "tuneUp", "tuneDown"],
            source: "Samsung Legacy API: TV.CHANNEL.pdf"
        },
        {
            id: "tv.info",
            name: "webapis.tv.info",
            script: "$MANAGER_WIDGET/Common/webapi/1.0/webapis.js",
            methods: ["getCountry", "getLanguage", "getDeviceID", "getFirmware",
                      "getModel", "getProduct", "getVersion", "getEpochTime",
                      "getTimeZone"],
            readOnlyMethods: ["getCountry", "getLanguage", "getDeviceID", "getFirmware",
                              "getModel", "getProduct", "getVersion", "getEpochTime",
                              "getTimeZone"],
            stateChangingMethods: [],
            source: "Samsung Legacy API: TV.INFO.pdf"
        }
    ];

    function copyArray(source) {
        var result = [];
        var i;
        for (i = 0; i < source.length; i++) {
            result.push(source[i]);
        }
        return result;
    }

    function newEntry(def, layer) {
        return {
            id: def.id,
            name: def.name,
            layer: layer,
            script: def.script || "",
            methods: copyArray(def.methods || []),
            readOnlyMethods: copyArray(def.readOnlyMethods || []),
            stateChangingMethods: copyArray(def.stateChangingMethods || []),
            available: false,
            verifiedBy: "not-probed",
            note: "",
            source: def.source || ""
        };
    }

    function APIRegistry(runtime) {
        this.runtime = runtime;
        this.entries = [];
        this.sefObject = null;
        this.detectedAt = null;
        this.byId = {};
    }

    APIRegistry.prototype._add = function (entry) {
        this.entries.push(entry);
        this.byId[entry.id] = entry;
    };

    APIRegistry.prototype._findSEFObject = function () {
        var id = this.runtime.config.sefObjectId || "pluginSef";
        var object = null;
        try {
            object = document.getElementById(id);
        } catch (error) {
            this.runtime.log("error", "SEF object lookup failed", String(error));
            return null;
        }
        if (!object) {
            return null;
        }
        if (typeof object.Execute !== "function" || typeof object.Open !== "function") {
            return null;
        }
        return object;
    };

    APIRegistry.prototype._detectCommon = function (def) {
        var entry = newEntry(def, "common-module");
        try {
            if (typeof Common !== "undefined" && Common.API &&
                    typeof Common.API[def.id] === "function") {
                entry.available = true;
                entry.verifiedBy = "runtime-detected";
                entry.note = "Constructor found in Common.API";
            } else {
                entry.note = "Constructor not found; script may be missing on this TV";
            }
        } catch (error) {
            entry.note = "Detection error: " + String(error);
            this.runtime.log("error", "API detection failed for " + def.id, String(error));
        }
        this._add(entry);
    };

    APIRegistry.prototype._detectSEFObject = function () {
        var entry = {
            id: "sef",
            name: "SAMSUNG-INFOLINK-SEF",
            layer: "sef-plugin-host",
            script: "<object id=\"pluginSef\" classid=\"clsid:SAMSUNG-INFOLINK-SEF\">",
            methods: ["Open", "Execute", "OnEvent"],
            readOnlyMethods: ["Open", "Execute"],
            stateChangingMethods: [],
            available: false,
            verifiedBy: "not-probed",
            note: "",
            source: "Samsung Legacy API: Application API (SEF plugin host)"
        };
        this.sefObject = this._findSEFObject();
        if (this.sefObject) {
            entry.available = true;
            entry.verifiedBy = "runtime-detected";
            entry.note = "SEF host object with Open()/Execute() is present";
        } else {
            entry.note = "SEF host object not declared or not accessible";
        }
        this._add(entry);
    };

    APIRegistry.prototype._detectSEFPlugin = function (def) {
        var entry = newEntry(def, "sef-plugin");
        entry.note = "SEF host detected; plugin Open() not called (probeSEF=false)";
        if (!this.sefObject) {
            entry.note = "SEF host unavailable; plugin cannot be used";
        } else if (this.runtime.config.probeSEF === true) {
            try {
                var result = this.sefObject.Open(def.open[0], def.open[1], def.open[2]);
                entry.available = true;
                entry.verifiedBy = "runtime-probed";
                entry.note = "Open() returned " + String(result) +
                    "; method availability still requires device-side calls";
            } catch (error) {
                entry.note = "Open() failed: " + String(error);
                this.runtime.log("error", "SEF Open failed for " + def.id, String(error));
            }
        }
        this._add(entry);
    };

    APIRegistry.prototype._detectWebApi = function (def) {
        var entry = newEntry(def, "webapi");
        var parts = def.id.split(".");
        var object = window.webapis;
        var i;
        try {
            for (i = 0; i < parts.length && object; i++) {
                object = object[parts[i]];
            }
            if (object) {
                entry.available = true;
                entry.verifiedBy = "runtime-detected";
                entry.note = "window.webapis." + def.id + " is present";
            } else {
                entry.note = "webapis.js not loaded or API absent on this TV";
            }
        } catch (error) {
            entry.note = "Detection error: " + String(error);
        }
        this._add(entry);
    };

    APIRegistry.prototype.detect = function () {
        var i;
        this.entries = [];
        this.byId = {};
        this.detectedAt = new Date().getTime();

        for (i = 0; i < COMMON_MODULES.length; i++) {
            this._detectCommon(COMMON_MODULES[i]);
        }
        this._detectSEFObject();
        for (i = 0; i < SEF_PLUGINS.length; i++) {
            this._detectSEFPlugin(SEF_PLUGINS[i]);
        }
        for (i = 0; i < WEB_APIS.length; i++) {
            this._detectWebApi(WEB_APIS[i]);
        }
        this.runtime.emit("apis:detected", this.getSummary());
        return this.getSummary();
    };

    APIRegistry.prototype.get = function (id) {
        return this.byId[id] || null;
    };

    APIRegistry.prototype.isAvailable = function (id) {
        var entry = this.get(id);
        return !!(entry && entry.available);
    };

    APIRegistry.prototype.getSEFObject = function () {
        return this.sefObject;
    };

    APIRegistry.prototype.getSummary = function () {
        var available = [];
        var i;
        for (i = 0; i < this.entries.length; i++) {
            if (this.entries[i].available) {
                available.push(this.entries[i].id);
            }
        }
        return {
            detectedAt: this.detectedAt,
            available: available,
            entries: this.entries
        };
    };

    namespace.APIRegistry = APIRegistry;

}(Svyatogor.Runtime));
