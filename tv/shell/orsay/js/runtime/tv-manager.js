/*
 * Svyatogor TV OS - Orsay Runtime
 * tv-manager.js - abstraction over TV/channel information providers.
 *
 * Read-only by design: there are no tune/setChannel/setSource methods.
 * State-changing WebAPI methods (tune, tuneUp, tuneDown) are deliberately
 * excluded and are listed in the API matrix as unsafe.
 *
 * ES5 only.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    function TVManager(runtime) {
        this.runtime = runtime;
        this.providers = {
            sources: null,
            currentChannel: null,
            currentSource: null,
            currentProgram: null
        };
    }

    TVManager.prototype.registerProvider = function (name, provider) {
        if (!Object.prototype.hasOwnProperty.call(this.providers, name)) {
            this.runtime.log("error", "Unknown TV provider", String(name));
            return false;
        }
        if (typeof provider !== "function") {
            this.runtime.log("error", "TV provider must be a function", String(name));
            return false;
        }
        this.providers[name] = provider;
        this.runtime.emit("tv:provider-registered", {name: name});
        return true;
    };

    TVManager.prototype._read = function (name, fallback) {
        var provider = this.providers[name];
        if (!provider) {
            return fallback;
        }
        try {
            var value = provider();
            return typeof value === "undefined" ? fallback : value;
        } catch (error) {
            this.runtime.log("error", "TV provider failed: " + name, String(error));
            return fallback;
        }
    };

    TVManager.prototype.getSources = function () {
        return this._read("sources", null);
    };

    TVManager.prototype.getCurrentChannel = function () {
        return this._read("currentChannel", null);
    };

    TVManager.prototype.getCurrentSource = function () {
        return this._read("currentSource", null);
    };

    TVManager.prototype.getCurrentProgram = function () {
        return this._read("currentProgram", null);
    };

    /*
     * Optional async read via webapis.tv.channel.getCurrentChannel().
     * Nothing is called unless allowSEFReads is explicitly enabled.
     */
    TVManager.prototype.getCurrentChannelAsync = function (success, error) {
        var self = this;
        var webapisObject = window.webapis;
        var channelApi = webapisObject && webapisObject.tv && webapisObject.tv.channel;

        if (!this.runtime.config.allowSEFReads || !channelApi ||
                typeof channelApi.getCurrentChannel !== "function") {
            if (typeof error === "function") {
                error({name: "NotAvailable", message: "webapis.tv.channel unavailable or disabled"});
            }
            return false;
        }
        try {
            channelApi.getCurrentChannel(function (channel) {
                self.runtime.emit("tv:channel", channel);
                if (typeof success === "function") {
                    success(channel);
                }
            }, function (failure) {
                self.runtime.log("error", "getCurrentChannel failed", String(failure));
                if (typeof error === "function") {
                    error(failure);
                }
            });
            return true;
        } catch (exception) {
            self.runtime.log("error", "getCurrentChannel threw", String(exception));
            if (typeof error === "function") {
                error(exception);
            }
            return false;
        }
    };

    /*
     * Generic read-only SEF Execute() wrapper. The plugin must be registered
     * and probed (config.probeSEF=true) before this is used.
     */
    TVManager.prototype.readSEF = function (pluginId, method, args) {
        var registry = this.runtime.registry;
        var sef = registry ? registry.getSEFObject() : null;
        var parameters = [method];

        if (!this.runtime.config.allowSEFReads) {
            return {available: false, reason: "SEF reads disabled by configuration"};
        }
        if (!registry || !registry.isAvailable(pluginId) || !sef) {
            return {available: false, reason: "plugin not probed: " + pluginId};
        }
        if (args && args.length) {
            parameters = parameters.concat(args);
        }
        try {
            return {available: true, value: sef.Execute.apply(sef, parameters)};
        } catch (error) {
            this.runtime.log("error", "SEF read failed: " + method, String(error));
            return {available: false, reason: String(error)};
        }
    };

    TVManager.prototype.getCapabilities = function () {
        return {
            sourcesProvider: !!this.providers.sources,
            currentChannelProvider: !!this.providers.currentChannel,
            currentSourceProvider: !!this.providers.currentSource,
            currentProgramProvider: !!this.providers.currentProgram,
            webapiChannel: !!(this.runtime.registry &&
                this.runtime.registry.isAvailable("tv.channel")),
            sefReadsEnabled: this.runtime.config.allowSEFReads === true,
            stateChangingMethodsExposed: false
        };
    };

    namespace.TVManager = TVManager;

}(Svyatogor.Runtime));
