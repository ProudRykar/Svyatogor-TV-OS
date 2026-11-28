/*
 * Svyatogor TV OS - Application Runtime
 * application-runtime.js - centralized lifecycle manager for internal apps.
 *
 * ES5 only. This manager uses the existing Runtime event bus (on/emit) and
 * Input Manager integration belongs to the screen controllers. It does not
 * open external widgets, perform network requests or change TV state.
 *
 * Lifecycle hooks are optional and isolated: a failing hook puts only its own
 * application into ERROR and publishes app:error through Runtime.emit().
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    var STATES = {
        REGISTERED: "REGISTERED",
        STARTING: "STARTING",
        RUNNING: "RUNNING",
        STOPPING: "STOPPING",
        STOPPED: "STOPPED",
        ERROR: "ERROR"
    };
    var EVENT_LIMIT = 40;

    function makeMap() {
        return typeof Object.create === "function" ?
            Object.create(null) : {};
    }

    function ApplicationRuntime(runtime) {
        this.runtime = runtime || null;
        this.registry = (runtime && runtime.applicationRegistry) ||
            new namespace.ApplicationRegistry(runtime);
        this.states = makeMap();
        this.activeId = null;
        this.events = [];
        this.lastError = "";
        this._syncStates();
    }

    ApplicationRuntime.prototype._syncStates = function () {
        var apps = this.registry.list();
        var i;
        for (i = 0; i < apps.length; i += 1) {
            if (!Object.prototype.hasOwnProperty.call(this.states, apps[i].id)) {
                this.states[apps[i].id] = STATES.REGISTERED;
            }
        }
    };

    ApplicationRuntime.prototype.emit = function (name, data) {
        var record = {
            name: "app:" + name,
            data: data || null,
            time: new Date().getTime()
        };
        this.events.push(record);
        if (this.events.length > EVENT_LIMIT) {
            this.events.shift();
        }
        if (this.runtime && typeof this.runtime.emit === "function") {
            this.runtime.emit(record.name, record.data);
        }
        return record;
    };

    ApplicationRuntime.prototype.log = function (level, message, context) {
        if (this.runtime && typeof this.runtime.log === "function") {
            return this.runtime.log(level, message, context || "ApplicationRuntime");
        }
        return null;
    };

    ApplicationRuntime.prototype._setState = function (id, state) {
        var previous = this.states[id] || STATES.REGISTERED;
        this.states[id] = state;
        this.emit("state", {
            id: id,
            state: state,
            previous: previous
        });
        return state;
    };

    ApplicationRuntime.prototype.makeContext = function (id, extras, reason) {
        var context = {
            runtime: this.runtime,
            appId: id,
            app: this.registry.get(id),
            activeId: this.activeId,
            reason: typeof reason === "string" && reason ? reason : "manual",
            time: new Date().getTime()
        };
        var key;
        if (extras && typeof extras === "object") {
            for (key in extras) {
                if (Object.prototype.hasOwnProperty.call(extras, key) &&
                        key !== "runtime" && key !== "app" &&
                        key !== "appId" && key !== "activeId") {
                    context[key] = namespace.copyApplicationValue(extras[key], 0);
                }
            }
        }
        return context;
    };

    ApplicationRuntime.prototype._fail = function (id, phase, detail, context) {
        var message = "Lifecycle hook failed: " + phase + " · " + id +
            " · " + detail;
        this.lastError = message;
        this._setState(id, STATES.ERROR);
        this.log("error", message, "ApplicationRuntime");
        this.emit("error", {
            id: id,
            phase: phase,
            error: detail,
            reason: context && context.reason ? context.reason : "manual"
        });
        return message;
    };

    ApplicationRuntime.prototype._callHook = function (id, hook, context) {
        var record = this.registry.getRecord(id);
        var fn = record && record.lifecycle ? record.lifecycle[hook] : null;
        var result;
        var detail;

        if (typeof fn !== "function") {
            return {ok: true, skipped: true, result: null};
        }
        try {
            result = fn(context);
        } catch (error) {
            detail = String(error && error.message ? error.message : error);
            return {ok: false, error: this._fail(id, hook, detail, context)};
        }
        if (result === false) {
            detail = "hook returned false";
            return {ok: false, error: this._fail(id, hook, detail, context)};
        }
        if (result && typeof result === "object" && result.ok === false) {
            detail = String(result.error || result.reason || "hook rejected");
            return {ok: false, error: this._fail(id, hook, detail, context)};
        }
        return {ok: true, skipped: false, result: result};
    };

    ApplicationRuntime.prototype.register = function (descriptor) {
        var result = this.registry.register(descriptor);
        if (result.ok) {
            this.states[result.id] = STATES.REGISTERED;
        }
        return result;
    };

    ApplicationRuntime.prototype.unregister = function (id) {
        var state = this.getState(id);
        if (state === STATES.RUNNING || state === STATES.STARTING ||
                state === STATES.STOPPING) {
            return {
                ok: false,
                status: "APP_ACTIVE",
                id: id,
                state: state,
                error: "Close the application before unregistering"
            };
        }
        var result = this.registry.unregister(id);
        if (result.ok) {
            delete this.states[id];
            if (this.activeId === id) {
                this.activeId = null;
            }
        }
        return result;
    };

    ApplicationRuntime.prototype._deactivate = function (id, extras) {
        var context;
        var hook;
        if (!id) {
            return {ok: true, skipped: true};
        }
        context = this.makeContext(id, extras, extras && extras.reason || "switch");
        hook = this._callHook(id, "onDeactivate", context);
        this.emit("deactivate", {
            id: id,
            nextAppId: context.nextAppId || "",
            reason: context.reason,
            ok: hook.ok
        });
        return hook;
    };

    ApplicationRuntime.prototype._activate = function (id, extras) {
        var context = this.makeContext(id, extras,
            extras && extras.reason || "launch");
        var hook = this._callHook(id, "onActivate", context);
        this.emit("activate", {
            id: id,
            previousAppId: context.previousAppId || "",
            reason: context.reason,
            ok: hook.ok
        });
        return hook;
    };

    ApplicationRuntime.prototype._start = function (id, context, reason) {
        var hook;
        this._setState(id, STATES.STARTING);
        hook = this._callHook(id, "onLaunch", context);
        if (!hook.ok) {
            this.emit("launch", {
                id: id,
                ok: false,
                status: "ERROR",
                reason: reason
            });
            return {ok: false, status: "ERROR", id: id, error: hook.error};
        }
        this._setState(id, STATES.RUNNING);
        this.emit("launch", {
            id: id,
            ok: true,
            status: STATES.RUNNING,
            reason: reason
        });
        return {ok: true, status: STATES.RUNNING, id: id};
    };

    ApplicationRuntime.prototype.launch = function (id, extras) {
        var result = {ok: false, status: "ERROR", id: String(id || "")};
        var state;
        var previous;
        var context;
        var started;
        var activated;

        if (!this.registry.has(id)) {
            result.status = "NOT_FOUND";
            result.error = "Application not registered: " + String(id);
            this.emit("launch-rejected", {id: result.id, reason: result.status});
            return result;
        }
        state = this.getState(id);
        if (state === STATES.RUNNING || state === STATES.STARTING) {
            result.status = "ALREADY_RUNNING";
            result.state = state;
            result.error = "Application is already running; use switchTo()";
            this.emit("launch-rejected", {id: id, reason: result.status, state: state});
            return result;
        }

        previous = this.activeId;
        context = this.makeContext(id, extras, "launch");
        started = this._start(id, context, "launch");
        if (!started.ok) {
            result.status = "ERROR";
            result.error = started.error;
            result.state = STATES.ERROR;
            return result;
        }
        if (previous && previous !== id) {
            this._deactivate(previous, {
                nextAppId: id,
                reason: "launch",
                previousAppId: previous
            });
        }
        this.activeId = id;
        activated = this._activate(id, {previousAppId: previous || "",
            reason: "launch"});
        if (!activated.ok) {
            this.activeId = previous || null;
            this._setState(id, STATES.ERROR);
            result.status = "ERROR";
            result.error = activated.error;
            result.state = STATES.ERROR;
            return result;
        }
        result.ok = true;
        result.status = STATES.RUNNING;
        result.state = STATES.RUNNING;
        result.previousAppId = previous || "";
        return result;
    };

    ApplicationRuntime.prototype.close = function (id, extras) {
        var result = {ok: false, status: "ERROR", id: String(id || "")};
        var state;
        var context;
        var hook;

        if (!this.registry.has(id)) {
            result.status = "NOT_FOUND";
            result.error = "Application not registered: " + String(id);
            this.emit("close-rejected", {id: result.id, reason: result.status});
            return result;
        }
        state = this.getState(id);
        if (state === STATES.REGISTERED || state === STATES.STOPPED ||
                state === STATES.ERROR) {
            result.status = "NOT_RUNNING";
            result.state = state;
            result.error = "Application is not running";
            this.emit("close-rejected", {id: id, reason: result.status, state: state});
            return result;
        }

        this._setState(id, STATES.STOPPING);
        context = this.makeContext(id, extras, "close");
        hook = this._callHook(id, "onClose", context);
        if (!hook.ok) {
            result.status = "ERROR";
            result.error = hook.error;
            result.state = STATES.ERROR;
            return result;
        }
        this._setState(id, STATES.STOPPED);
        if (this.activeId === id) {
            this.activeId = null;
        }
        this.emit("close", {id: id, ok: true, reason: context.reason});
        result.ok = true;
        result.status = STATES.STOPPED;
        result.state = STATES.STOPPED;
        return result;
    };

    ApplicationRuntime.prototype.switchTo = function (id, extras) {
        var result = {ok: false, status: "ERROR", id: String(id || "")};
        var previous = this.activeId;
        var state;
        var context;
        var started;
        var deactivated;
        var activated;

        if (!this.registry.has(id)) {
            result.status = "NOT_FOUND";
            result.error = "Application not registered: " + String(id);
            this.emit("switch-rejected", {id: result.id, reason: result.status});
            return result;
        }
        if (id === previous) {
            result.status = "ALREADY_ACTIVE";
            result.state = this.getState(id);
            result.error = "Application is already active";
            this.emit("switch-rejected", {id: id, reason: result.status});
            return result;
        }

        state = this.getState(id);
        if (state === STATES.STARTING) {
            result.status = "STARTING";
            result.error = "Application is starting";
            this.emit("switch-rejected", {id: id, reason: result.status});
            return result;
        }
        if (state !== STATES.RUNNING) {
            context = this.makeContext(id, extras, "switch");
            started = this._start(id, context, "switch");
            if (!started.ok) {
                result.status = "ERROR";
                result.error = started.error;
                result.state = STATES.ERROR;
                return result;
            }
        }

        deactivated = this._deactivate(previous, {
            nextAppId: id,
            previousAppId: previous || "",
            reason: "switch"
        });
        if (!deactivated.ok) {
            result.status = "ERROR";
            result.error = deactivated.error;
            result.state = STATES.ERROR;
            return result;
        }

        this.activeId = id;
        activated = this._activate(id, {
            previousAppId: previous || "",
            reason: "switch"
        });
        if (!activated.ok) {
            this.activeId = previous || null;
            this._setState(id, STATES.ERROR);
            result.status = "ERROR";
            result.error = activated.error;
            result.state = STATES.ERROR;
            return result;
        }
        this.emit("switch", {
            id: id,
            previousAppId: previous || "",
            ok: true
        });
        result.ok = true;
        result.status = "SWITCHED";
        result.state = STATES.RUNNING;
        result.previousAppId = previous || "";
        return result;
    };

    ApplicationRuntime.prototype.getActive = function () {
        var app = this.registry.get(this.activeId);
        if (!app) {
            return null;
        }
        app.state = this.getState(app.id);
        return app;
    };

    ApplicationRuntime.prototype.getState = function (id) {
        if (!this.registry.has(id)) {
            return "UNKNOWN";
        }
        return this.states[id] || STATES.REGISTERED;
    };

    ApplicationRuntime.prototype.getEvents = function (limit) {
        var max = typeof limit === "number" && limit > 0 ? limit : EVENT_LIMIT;
        return this.events.slice(-max);
    };

    ApplicationRuntime.prototype.getSnapshot = function () {
        var apps = this.registry.list();
        var states = makeMap();
        var i;
        for (i = 0; i < apps.length; i += 1) {
            states[apps[i].id] = this.getState(apps[i].id);
        }
        return {
            activeId: this.activeId,
            active: this.getActive(),
            apps: apps,
            states: states,
            events: this.getEvents(12),
            lastError: this.lastError
        };
    };

    ApplicationRuntime.prototype.getCapabilities = function () {
        return {
            registered: this.registry.count(),
            activeId: this.activeId,
            states: this.getSnapshot().states,
            eventCount: this.events.length,
            eventBus: this.runtime ? "runtime.emit" : "detached"
        };
    };

    namespace.ApplicationRuntime = ApplicationRuntime;

}(Svyatogor.Runtime));
