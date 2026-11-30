/*
 * Svyatogor TV OS - Orsay Runtime
 * input-manager.js - centralized, read-only handling of remote key events.
 *
 * The manager only observes DOM key events. It never sends KEY_* commands
 * to the TV and never changes TV state.
 *
 * ES5 only.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    /* Fallback names are used only when TVKeyValue is unavailable. */
    var GENERIC_FALLBACK = {
        "8": "BACKSPACE",
        "13": "ENTER",
        "37": "LEFT",
        "38": "UP",
        "39": "RIGHT",
        "40": "DOWN",
        "46": "DELETE",
        /* PC-only transport keys for the Stage 0 audio probe. */
        "79": "PAUSE",
        "80": "PLAY",
        "83": "STOP",
        /* PC-only Q/W aliases for documented TV KEY_RW / KEY_FF. */
        "81": "PREVIOUS",
        "87": "NEXT"
    };

    function InputManager(runtime) {
        this.runtime = runtime;
        this.lastKey = null;
        this.keyHistory = [];
        this.attachedElement = null;
        this.previousHandler = null;
        this.tvKey = null;
        this.keyNames = {};
        this.nameByCode = {};
        this._buildKeyMap();
    }

    InputManager.prototype._buildKeyMap = function () {
        var registry = this.runtime.registry;
        var tvKey = null;
        var name;
        var value;
        var code;

        if (registry && registry.isAvailable("TVKeyValue") &&
                typeof Common !== "undefined" && Common.API) {
            try {
                tvKey = new Common.API.TVKeyValue();
            } catch (error) {
                this.runtime.log("error", "TVKeyValue construction failed", String(error));
            }
        }
        this.tvKey = tvKey;

        if (tvKey) {
            for (name in tvKey) {
                if (Object.prototype.hasOwnProperty.call(tvKey, name)) {
                    value = tvKey[name];
                    if (typeof value === "number") {
                        this.keyNames[name] = value;
                        code = String(value);
                        if (typeof this.nameByCode[code] === "undefined") {
                            this.nameByCode[code] = name;
                        }
                    }
                }
            }
        }
    };

    InputManager.prototype.getName = function (code) {
        var key = String(code);
        if (this.nameByCode[key]) {
            return this.nameByCode[key];
        }
        if (GENERIC_FALLBACK[key]) {
            return "GENERIC_" + GENERIC_FALLBACK[key];
        }
        return "UNKNOWN";
    };

    InputManager.prototype.attach = function (target) {
        var element = target;
        var self = this;

        if (typeof target === "string") {
            element = document.getElementById(target);
        }
        if (!element) {
            this.runtime.log("error", "Input target not found", String(target));
            return false;
        }

        this.detach();
        this.attachedElement = element;
        this.previousHandler = element.onkeydown || null;
        element.onkeydown = function (event) {
            var eventObject = event || window.event;
            self.handle(eventObject);
            if (self.previousHandler) {
                self.previousHandler(eventObject);
            }
            return true;
        };
        return true;
    };

    InputManager.prototype.detach = function () {
        if (this.attachedElement) {
            this.attachedElement.onkeydown = this.previousHandler;
            this.attachedElement = null;
            this.previousHandler = null;
        }
    };

    InputManager.prototype.handle = function (event) {
        var eventObject = event || window.event;
        var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
        return this.handleKey(code, eventObject);
    };

    InputManager.prototype.handleKey = function (code, rawEvent) {
        var name = this.getName(code);
        var record = {
            code: code,
            name: name,
            source: this.tvKey ? "tvkeyvalue" : "generic-fallback",
            time: new Date().getTime()
        };

        this.lastKey = record;
        this.keyHistory.push(record);
        if (this.keyHistory.length > this.runtime.config.keyHistoryLimit) {
            this.keyHistory.shift();
        }

        this.runtime.emit("input:key", record);
        this.runtime.emit("input:key:" + name, record);
        return record;
    };

    InputManager.prototype.getLastKey = function () {
        return this.lastKey;
    };

    InputManager.prototype.getCapabilities = function () {
        return {
            tvKeyValue: !!this.tvKey,
            knownKeyCodes: this.keyNames,
            attached: !!this.attachedElement
        };
    };

    namespace.InputManager = InputManager;

}(Svyatogor.Runtime));
