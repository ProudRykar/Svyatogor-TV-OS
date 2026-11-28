/*
 * Svyatogor TV OS - Application Runtime
 * application-registry.js - protected registry for internal applications.
 *
 * ES5 only. The registry is a local in-memory structure. It performs no
 * network request, never starts an external widget and never touches Samsung
 * firmware, Smart Hub or installed applications.
 *
 * Reserved property names and non-identifier IDs are rejected so untrusted
 * metadata cannot reach Object.prototype through an assignment.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    function makeMap() {
        return typeof Object.create === "function" ?
            Object.create(null) : {};
    }

    /*
     * A null-prototype map is required here: an object literal with a
     * "__proto__" key would not create a reliable own property in all WebKit
     * versions, and that would defeat the reserved-key check.
     */
    var RESERVED = makeMap();
    RESERVED["__proto__"] = true;
    RESERVED["prototype"] = true;
    RESERVED["constructor"] = true;
    RESERVED["hasOwnProperty"] = true;
    RESERVED["toString"] = true;
    RESERVED["valueOf"] = true;
    RESERVED["isPrototypeOf"] = true;
    RESERVED["propertyIsEnumerable"] = true;
    RESERVED["toLocaleString"] = true;

    var ID_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;

    function isSafeKey(key) {
        return typeof key === "string" &&
            key.length > 0 &&
            !Object.prototype.hasOwnProperty.call(RESERVED, key);
    }

    function isValidId(id) {
        return typeof id === "string" && ID_PATTERN.test(id) &&
            !Object.prototype.hasOwnProperty.call(RESERVED, id);
    }

    /**
     * Defensive value copy. Functions are dropped, plain objects and arrays
     * are rebuilt with a null prototype where ES5 Object.create is available.
     * Depth is limited because Orsay WebKit has no structured clone helper.
     */
    function copyValue(value, depth) {
        var level = typeof depth === "number" ? depth : 0;
        var result;
        var key;
        var i;

        if (value === null || typeof value !== "object") {
            return typeof value === "undefined" ? null : value;
        }
        if (level > 4) {
            return null;
        }
        if (Object.prototype.toString.call(value) === "[object Array]") {
            result = [];
            for (i = 0; i < value.length; i += 1) {
                result.push(copyValue(value[i], level + 1));
            }
            return result;
        }
        if (Object.prototype.toString.call(value) === "[object Object]") {
            result = makeMap();
            for (key in value) {
                if (Object.prototype.hasOwnProperty.call(value, key) &&
                        isSafeKey(key)) {
                    result[key] = copyValue(value[key], level + 1);
                }
            }
            return result;
        }
        return String(value);
    }

    function copyDescriptor(source) {
        var result = makeMap();
        var key;
        if (!source || typeof source !== "object") {
            return result;
        }
        for (key in source) {
            if (Object.prototype.hasOwnProperty.call(source, key) &&
                    isSafeKey(key)) {
                result[key] = copyValue(source[key], 0);
            }
        }
        return result;
    }

    function stringValue(value, fallback) {
        return typeof value === "string" && value.length ?
            value : fallback;
    }

    function normalize(descriptor) {
        var lifecycleSource = descriptor.lifecycle || descriptor;
        var app = makeMap();
        var lifecycle = makeMap();

        app.id = descriptor.id;
        app.name = stringValue(descriptor.name, descriptor.id);
        app.description = stringValue(descriptor.description, "");
        app.icon = stringValue(descriptor.icon, "icon-default");
        app.version = stringValue(descriptor.version, "0.0.0");
        app.entry = stringValue(descriptor.entry, "");
        app.metadata = copyDescriptor(descriptor.metadata);

        lifecycle.onLaunch = typeof lifecycleSource.onLaunch === "function" ?
            lifecycleSource.onLaunch : null;
        lifecycle.onActivate = typeof lifecycleSource.onActivate === "function" ?
            lifecycleSource.onActivate : null;
        lifecycle.onDeactivate =
            typeof lifecycleSource.onDeactivate === "function" ?
            lifecycleSource.onDeactivate : null;
        lifecycle.onClose = typeof lifecycleSource.onClose === "function" ?
            lifecycleSource.onClose : null;

        return {app: app, lifecycle: lifecycle};
    }

    function ApplicationRegistry(runtime) {
        this.runtime = runtime || null;
        this._apps = makeMap();
        this._order = [];
        this.lastError = "";
    }

    ApplicationRegistry.prototype.emit = function (name, data) {
        if (this.runtime && typeof this.runtime.emit === "function") {
            this.runtime.emit("app:" + name, data || null);
        }
    };

    ApplicationRegistry.prototype.register = function (descriptor) {
        var record;
        var result;

        this.lastError = "";
        if (!descriptor || typeof descriptor !== "object") {
            this.lastError = "Application descriptor must be an object";
            return {ok: false, status: "INVALID_DESCRIPTOR", error: this.lastError};
        }
        if (!isValidId(descriptor.id)) {
            this.lastError = "Invalid or reserved application id";
            return {ok: false, status: "INVALID_ID", error: this.lastError};
        }
        if (Object.prototype.hasOwnProperty.call(this._apps, descriptor.id)) {
            this.lastError = "Duplicate application id: " + descriptor.id;
            return {ok: false, status: "DUPLICATE_ID", error: this.lastError};
        }

        record = normalize(descriptor);
        this._apps[descriptor.id] = record;
        this._order.push(descriptor.id);
        result = {
            ok: true,
            status: "REGISTERED",
            id: descriptor.id,
            app: this.get(descriptor.id)
        };
        this.emit("register", {id: descriptor.id, app: result.app});
        return result;
    };

    ApplicationRegistry.prototype.unregister = function (id) {
        var index;

        this.lastError = "";
        if (!isValidId(id) ||
                !Object.prototype.hasOwnProperty.call(this._apps, id)) {
            this.lastError = "Application not found: " + String(id);
            return {ok: false, status: "NOT_FOUND", error: this.lastError};
        }
        delete this._apps[id];
        index = this._order.indexOf(id);
        if (index !== -1) {
            this._order.splice(index, 1);
        }
        this.emit("unregister", {id: id});
        return {ok: true, status: "UNREGISTERED", id: id};
    };

    ApplicationRegistry.prototype.has = function (id) {
        return isValidId(id) &&
            Object.prototype.hasOwnProperty.call(this._apps, id);
    };

    ApplicationRegistry.prototype.get = function (id) {
        var record = this.getRecord(id);
        return record ? record.app : null;
    };

    /** Internal lifecycle access for ApplicationRuntime. */
    ApplicationRegistry.prototype.getRecord = function (id) {
        if (!this.has(id)) {
            return null;
        }
        return this._apps[id];
    };

    ApplicationRegistry.prototype.list = function () {
        var result = [];
        var i;
        for (i = 0; i < this._order.length; i += 1) {
            if (this.has(this._order[i])) {
                result.push(this.get(this._order[i]));
            }
        }
        return result;
    };

    ApplicationRegistry.prototype.count = function () {
        return this._order.length;
    };

    ApplicationRegistry.prototype.getDiagnostics = function () {
        return {
            count: this.count(),
            ids: this._order.slice(0),
            lastError: this.lastError,
            protectedKeys: Object.keys ? Object.keys(RESERVED) : []
        };
    };

    /** Test and shutdown helper; no application code is invoked. */
    ApplicationRegistry.prototype.clear = function () {
        this._apps = makeMap();
        this._order = [];
        this.lastError = "";
        return true;
    };

    namespace.ApplicationRegistry = ApplicationRegistry;
    namespace.copyApplicationValue = copyValue;

}(Svyatogor.Runtime));
