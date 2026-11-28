/*
 * Svyatogor TV OS - Orsay Runtime
 * media-manager.js - read-only media state abstraction.
 *
 * Playback control is intentionally not implemented. The UPnP AVTransport
 * Get* actions from stage 2 can be connected as a provider by the host app.
 *
 * ES5 only.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

(function (namespace) {

    function MediaManager(runtime) {
        this.runtime = runtime;
        this.providers = {
            avTransportState: null,
            protocolInfo: null,
            currentProgram: null
        };
    }

    MediaManager.prototype.registerProvider = function (name, provider) {
        if (!Object.prototype.hasOwnProperty.call(this.providers, name)) {
            this.runtime.log("error", "Unknown media provider", String(name));
            return false;
        }
        if (typeof provider !== "function") {
            this.runtime.log("error", "Media provider must be a function", String(name));
            return false;
        }
        this.providers[name] = provider;
        this.runtime.emit("media:provider-registered", {name: name});
        return true;
    };

    MediaManager.prototype._read = function (name) {
        var provider = this.providers[name];
        if (!provider) {
            return null;
        }
        try {
            return provider();
        } catch (error) {
            this.runtime.log("error", "Media provider failed: " + name, String(error));
            return null;
        }
    };

    MediaManager.prototype.getAVTransportState = function () {
        return this._read("avTransportState");
    };

    MediaManager.prototype.getProtocolInfo = function () {
        return this._read("protocolInfo");
    };

    MediaManager.prototype.getCurrentProgram = function () {
        return this._read("currentProgram");
    };

    MediaManager.prototype.getCapabilities = function () {
        return {
            avTransportProvider: !!this.providers.avTransportState,
            protocolInfoProvider: !!this.providers.protocolInfo,
            programProvider: !!this.providers.currentProgram,
            playbackControlExposed: false
        };
    };

    namespace.MediaManager = MediaManager;

}(Svyatogor.Runtime));
