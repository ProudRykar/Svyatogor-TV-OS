/*
 * Svyatogor TV OS - Orsay Runtime
 * music-player-state.js - single playback state source for Svyatogor Music Player.
 *
 * ES5 only. This module owns no native call, no DOM access and no timer. It
 * records the state a controller decided on and the reason for the change so
 * the UI never has to infer playback state from a single return value.
 *
 * Confirmed Native Player return values are useful as call results only;
 * OnBufferingComplete, OnCurrentPlayTime and OnRenderingComplete are the real
 * playback evidence on UE32ES6307.
 */
var MusicPlayerState = {

    STATES: {
        IDLE: "IDLE",
        INITIALIZING: "INITIALIZING",
        BUFFERING: "BUFFERING",
        PLAYING: "PLAYING",
        PAUSED: "PAUSED",
        STOPPED: "STOPPED",
        COMPLETED: "COMPLETED",
        ERROR: "ERROR"
    },

    create: function () {
        return {
            value: MusicPlayerState.STATES.IDLE,
            previous: "",
            reason: "not started",
            generation: 0,
            track: null,
            error: null,
            lastCallback: null,
            updatedAt: 0
        };
    },

    set: function (state, value, reason) {
        if (!state) {
            return null;
        }
        if (!MusicPlayerState.isValid(value)) {
            return state;
        }
        state.previous = state.value;
        state.value = value;
        state.reason = String(typeof reason === "undefined" || reason === null ? "" : reason);
        state.updatedAt = new Date().getTime();
        if (value !== MusicPlayerState.STATES.ERROR) {
            state.error = null;
        }
        return state;
    },

    fail: function (state, reason) {
        if (!state) {
            return null;
        }
        MusicPlayerState.set(state, MusicPlayerState.STATES.ERROR, reason);
        state.error = String(typeof reason === "undefined" || reason === null ? "" : reason);
        return state;
    },

    isValid: function (value) {
        var name;

        for (name in MusicPlayerState.STATES) {
            if (Object.prototype.hasOwnProperty.call(MusicPlayerState.STATES, name) &&
                    MusicPlayerState.STATES[name] === value) {
                return true;
            }
        }
        return false;
    },

    isBusy: function (state) {
        return !!state && state.value === MusicPlayerState.STATES.INITIALIZING;
    },

    isActive: function (state) {
        return !!state && (
            state.value === MusicPlayerState.STATES.BUFFERING ||
            state.value === MusicPlayerState.STATES.PLAYING ||
            state.value === MusicPlayerState.STATES.PAUSED
        );
    },

    canPause: function (state) {
        return !!state && (
            state.value === MusicPlayerState.STATES.PLAYING ||
            state.value === MusicPlayerState.STATES.BUFFERING
        );
    },

    canResume: function (state) {
        return !!state && state.value === MusicPlayerState.STATES.PAUSED;
    },

    canStop: function (state) {
        return !!state && state.value !== MusicPlayerState.STATES.IDLE &&
            state.value !== MusicPlayerState.STATES.STOPPED;
    },

    snapshot: function (state) {
        if (!state) {
            return null;
        }
        return {
            value: state.value,
            previous: state.previous,
            reason: state.reason,
            generation: state.generation,
            track: state.track,
            error: state.error,
            lastCallback: state.lastCallback,
            updatedAt: state.updatedAt
        };
    }
};

var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};
Svyatogor.Runtime.MusicPlayerState = MusicPlayerState;
