/*
 * Svyatogor TV OS - Orsay Runtime
 * music-queue.js - playback queue for Svyatogor Music Player.
 *
 * ES5 only. This module owns no native call and no DOM access. It keeps one
 * current index and two explicit modes: "sequence" and "repeat-one". Removing
 * the current track never leaves the queue pointing past the end.
 */
var MusicQueue = (function () {

    function copyTrack(track) {
        if (!track) {
            return null;
        }
        return {
            path: String(track.path || ""),
            name: String(track.name || track.path || ""),
            supported: track.supported !== false,
            source: String(track.source || "library"),
            size: typeof track.size === "undefined" || track.size === null ?
                null : String(track.size),
            folder: String(track.folder || ""),
            durationMs: typeof track.durationMs === "undefined" ||
                track.durationMs === null ? "" : String(track.durationMs),
            tags: track.tags && typeof track.tags === "object" ? track.tags : null
        };
    }

    function MusicQueue(items, mode) {
        this.items = [];
        this.currentIndex = -1;
        this.mode = mode === "repeat-one" ? "repeat-one" : "sequence";
        if (items && items.length) {
            this.setItems(items, 0);
        }
    }

    MusicQueue.MODES = ["sequence", "repeat-one"];

    MusicQueue.prototype.setItems = function (items, startIndex) {
        var index;
        var track;

        this.items = [];
        for (index = 0; index < items.length; index += 1) {
            track = copyTrack(items[index]);
            if (track && track.path) {
                this.items.push(track);
            }
        }
        this.currentIndex = this.items.length ?
            Math.max(0, Math.min(Number(startIndex) || 0, this.items.length - 1)) : -1;
        return this.getSnapshot();
    };

    MusicQueue.prototype.add = function (track) {
        var copy = copyTrack(track);
        var index;

        if (!copy || !copy.path) {
            return {ok: false, index: -1, reason: "empty path"};
        }
        for (index = 0; index < this.items.length; index += 1) {
            if (this.items[index].path === copy.path) {
                return {ok: true, index: index, duplicate: true};
            }
        }
        this.items.push(copy);
        if (this.currentIndex === -1) {
            this.currentIndex = 0;
        }
        return {ok: true, index: this.items.length - 1, duplicate: false};
    };

    MusicQueue.prototype.addMany = function (tracks) {
        var index;
        var added = 0;
        var result;

        if (!tracks || !tracks.length) {
            return added;
        }
        for (index = 0; index < tracks.length; index += 1) {
            result = this.add(tracks[index]);
            if (result.ok && !result.duplicate) {
                added += 1;
            }
        }
        return added;
    };

    MusicQueue.prototype.hasPath = function (path) {
        var index;

        for (index = 0; index < this.items.length; index += 1) {
            if (this.items[index].path === path) {
                return true;
            }
        }
        return false;
    };

    MusicQueue.prototype.indexOfPath = function (path) {
        var index;

        for (index = 0; index < this.items.length; index += 1) {
            if (this.items[index].path === path) {
                return index;
            }
        }
        return -1;
    };

    MusicQueue.prototype.select = function (index) {
        if (index < 0 || index >= this.items.length) {
            return null;
        }
        this.currentIndex = index;
        return this.current();
    };

    MusicQueue.prototype.current = function () {
        if (this.currentIndex < 0 || this.currentIndex >= this.items.length) {
            return null;
        }
        return this.items[this.currentIndex];
    };

    MusicQueue.prototype.next = function () {
        if (!this.items.length) {
            return null;
        }
        if (this.mode === "repeat-one" && this.currentIndex >= 0) {
            return this.current();
        }
        this.currentIndex = (this.currentIndex + 1) % this.items.length;
        return this.current();
    };

    MusicQueue.prototype.previous = function () {
        if (!this.items.length) {
            return null;
        }
        if (this.mode === "repeat-one" && this.currentIndex >= 0) {
            return this.current();
        }
        this.currentIndex = this.currentIndex <= 0 ?
            this.items.length - 1 : this.currentIndex - 1;
        return this.current();
    };

    MusicQueue.prototype.remove = function (index) {
        var current = this.current();
        var wasCurrent = index === this.currentIndex;
        var removed;

        if (index < 0 || index >= this.items.length) {
            return {ok: false, currentChanged: false, current: current};
        }
        removed = this.items.splice(index, 1)[0];
        if (!this.items.length) {
            this.currentIndex = -1;
        } else if (index < this.currentIndex) {
            this.currentIndex -= 1;
        } else if (wasCurrent && this.currentIndex >= this.items.length) {
            this.currentIndex = this.items.length - 1;
        }
        return {
            ok: true,
            removed: removed,
            currentChanged: wasCurrent,
            current: this.current()
        };
    };

    MusicQueue.prototype.clear = function () {
        this.items = [];
        this.currentIndex = -1;
        return this.getSnapshot();
    };

    MusicQueue.prototype.setMode = function (mode) {
        if (MusicQueue.MODES.indexOf(mode) === -1) {
            return this.mode;
        }
        this.mode = mode;
        return this.mode;
    };

    MusicQueue.prototype.toggleMode = function () {
        this.mode = this.mode === "sequence" ? "repeat-one" : "sequence";
        return this.mode;
    };

    MusicQueue.prototype.getItems = function () {
        return this.items.slice(0);
    };

    MusicQueue.prototype.getSnapshot = function () {
        return {
            items: this.items.slice(0),
            currentIndex: this.currentIndex,
            current: this.current(),
            count: this.items.length,
            mode: this.mode
        };
    };

    return MusicQueue;
}());

var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};
Svyatogor.Runtime.MusicQueue = MusicQueue;
