/*
 * Svyatogor TV OS - Orsay Runtime
 * music-library.js - read-only USB music library for Svyatogor Music Player.
 *
 * ES5 only. This module does not modify, delete or upload a file and it never
 * starts playback. It reuses the candidate/acquisition algorithm already
 * confirmed by USB Media Browser on UE32ES6307: bare FileSystem, then window,
 * self and top mirrors; direct readDir first, then a guarded construction that
 * also accepts JSC host objects reported as "object".
 *
 * Root discovery is bounded. "/dtv/usb/" is read once to discover real mount
 * names; only if that fails is a small fixed set of mount names probed, and a
 * name becomes a root only when readDir confirms it. No fixed drive letter is
 * assumed, no recursive scan is performed, and each directory is cached until
 * the user explicitly refreshes it.
 */
var MusicLibrary = (function () {

    var SUPPORTED_EXTENSIONS = ["mp3", "aac", "m4a", "wav", "wma", "ogg", "flac"];
    var USB_ROOT = "/dtv/usb/";
    var MAX_ENTRIES = 500;
    var MAX_ROOT_PROBES = 8;

    function describe(error) {
        try {
            if (error && typeof error === "object") {
                return String(error.name || "Error") + ": " + String(error.message || error);
            }
            return String(error);
        } catch (nested) {
            return "unknown error";
        }
    }

    function addCandidate(candidates, name, value) {
        candidates.push({name: name, value: value});
    }

    function candidates() {
        var list = [];

        if (typeof FileSystem !== "undefined") {
            addCandidate(list, "FileSystem", FileSystem);
        }
        if (typeof window !== "undefined" && window && typeof window.FileSystem !== "undefined") {
            addCandidate(list, "window.FileSystem", window.FileSystem);
        }
        if (typeof self !== "undefined" && self && self !== window &&
                typeof self.FileSystem !== "undefined") {
            addCandidate(list, "self.FileSystem", self.FileSystem);
        }
        if (typeof top !== "undefined" && top && top !== window && top !== self &&
                typeof top.FileSystem !== "undefined") {
            addCandidate(list, "top.FileSystem", top.FileSystem);
        }
        return list;
    }

    function readDirType(value) {
        try {
            return typeof value.readDir;
        } catch (error) {
            return "throw";
        }
    }

    function acquire(list) {
        var attempts = [];
        var outcome = {object: null, source: null, mode: null, attempts: attempts};
        var index;
        var candidate;
        var value;
        var type;
        var instance;

        for (index = 0; index < list.length; index += 1) {
            candidate = list[index];
            value = candidate.value;
            if (!value) {
                attempts.push(candidate.name + ": null/undefined");
                continue;
            }
            type = readDirType(value);
            attempts.push(candidate.name + ": typeof=" + typeof value + " readDir=" + type);
            if (type === "function") {
                outcome.object = value;
                outcome.source = candidate.name;
                outcome.mode = "direct object";
                return outcome;
            }
            if (typeof value !== "function" && typeof value !== "object") {
                attempts.push(candidate.name + ": not constructible");
                continue;
            }
            try {
                instance = new value();
            } catch (error) {
                attempts.push(candidate.name + ": construction threw " + describe(error));
                continue;
            }
            if (!instance) {
                attempts.push(candidate.name + ": construction returned nothing");
                continue;
            }
            type = readDirType(instance);
            attempts.push(candidate.name + ": constructed readDir=" + type);
            if (type === "function") {
                outcome.object = instance;
                outcome.source = candidate.name;
                outcome.mode = "constructed";
                return outcome;
            }
        }
        return outcome;
    }

    function expandUsbDir(path) {
        var text = String(typeof path === "undefined" || path === null ? "" : path);

        if (text.substring(0, 9).toLowerCase() === "$usb_dir/") {
            return USB_ROOT + text.substring(9);
        }
        if (text === "$USB_DIR") {
            return USB_ROOT;
        }
        return text;
    }

    function joinPath(base, name) {
        var root = String(base || "");
        var part = String(name || "");

        if (!root) { return part; }
        return root.charAt(root.length - 1) === "/" ? root + part : root + "/" + part;
    }

    function safeName(name) {
        var value = String(typeof name === "undefined" || name === null ? "" : name);

        if (!value || value === "." || value === ".." ||
                value.indexOf("/") !== -1 || value.indexOf("\\") !== -1) {
            return "";
        }
        return value;
    }

    function extension(name) {
        var value = String(name || "");
        var position = value.lastIndexOf(".");

        if (position === -1 || position === value.length - 1) {
            return "";
        }
        return value.substring(position + 1).toLowerCase();
    }

    function isSupported(name) {
        var ext = extension(name);
        var index;

        for (index = 0; index < SUPPORTED_EXTENSIONS.length; index += 1) {
            if (ext === SUPPORTED_EXTENSIONS[index]) {
                return true;
            }
        }
        return false;
    }

    function isNativeArray(value) {
        return Object.prototype.toString.call(value) === "[object Array]";
    }

    function nativeListLength(value) {
        var result;

        if (typeof value.length === "number") {
            return Math.min(value.length, MAX_ENTRIES);
        }
        if (typeof value.size === "function") {
            try {
                result = value.size();
                if (typeof result === "number") {
                    return Math.min(result, MAX_ENTRIES);
                }
            } catch (error) {
                /* Shape probes must never abort library discovery. */
            }
        }
        return 0;
    }

    function nativeListItem(value, index) {
        var entry;

        if (typeof value.item === "function") {
            try {
                entry = value.item(index);
                if (entry) { return entry; }
            } catch (error) {
                /* Fall through to get()/index access. */
            }
        }
        if (typeof value.get === "function") {
            try {
                entry = value.get(index);
                if (entry) { return entry; }
            } catch (error) {
                /* Fall through to index access. */
            }
        }
        entry = value[index];
        if (!entry && index === 0) { entry = value[1]; }
        return entry;
    }

    function nativeListToArray(value) {
        var output = [];
        var count;
        var index;
        var entry;
        var key;

        if (isNativeArray(value)) {
            for (index = 0; index < Math.min(value.length, MAX_ENTRIES); index += 1) {
                output.push(value[index]);
            }
            return output;
        }
        if (!value || typeof value !== "object") {
            return output;
        }
        count = nativeListLength(value);
        for (index = 0; index < count; index += 1) {
            entry = nativeListItem(value, index);
            if (entry && typeof entry === "object") {
                output.push(entry);
            }
        }
        if (!output.length) {
            try {
                for (key in value) {
                    if (Object.prototype.hasOwnProperty.call(value, key) &&
                            /^\d+$/.test(key)) {
                        entry = value[key];
                        if (entry && typeof entry === "object") {
                            output.push(entry);
                        }
                        if (output.length >= MAX_ENTRIES) { break; }
                    }
                }
            } catch (error) {
                /* Host object enumeration is optional; no entry is guessed. */
            }
        }
        if (!output.length && value.name) {
            output.push(value);
        }
        return output;
    }

    function toEntry(raw, base) {
        var name;
        var isDirectory;
        var size = null;

        if (!raw || typeof raw !== "object") {
            return null;
        }
        name = safeName(raw.name);
        if (!name || name === "." || name === "..") {
            return null;
        }
        isDirectory = raw.isDir === true || raw.isDirectory === true;
        if (raw.size !== null && typeof raw.size !== "undefined" &&
                (typeof raw.size === "number" || typeof raw.size === "string")) {
            size = String(raw.size);
        }
        return {
            name: name,
            fullPath: joinPath(base, name),
            isDirectory: isDirectory,
            isFile: !isDirectory,
            size: size,
            supported: !isDirectory && isSupported(name),
            kind: isDirectory ? "directory" : (isSupported(name) ? "music" : "file")
        };
    }

    function sortEntries(entries) {
        entries.sort(function (a, b) {
            if (a.isDirectory !== b.isDirectory) {
                return a.isDirectory ? -1 : 1;
            }
            if (a.name < b.name) { return -1; }
            if (a.name > b.name) { return 1; }
            return 0;
        });
        return entries;
    }

    function MusicLibrary(options) {
        var settings = options || {};

        this.mockMode = !!settings.mockMode;
        this.mockRoots = settings.mockRoots || ["/dtv/usb/sda"];
        this.mockListings = settings.mockListings || {};
        this.fs = null;
        this.fsSource = null;
        this.fsMode = null;
        this.fsAttempts = [];
        this.roots = null;
        this.rootAttempts = [];
        this.cache = {};
        this.lastError = null;
    }

    MusicLibrary.SUPPORTED_EXTENSIONS = SUPPORTED_EXTENSIONS;
    MusicLibrary.USB_ROOT = USB_ROOT;

    MusicLibrary.prototype.isSupportedName = function (name) {
        return isSupported(name);
    };

    MusicLibrary.prototype.getFileSystem = function () {
        var acquired;

        if (this.fs) {
            return {
                ok: true,
                object: this.fs,
                source: this.fsSource,
                mode: this.fsMode,
                attempts: this.fsAttempts.slice(0)
            };
        }
        if (this.mockMode) {
            return {
                ok: false,
                object: null,
                source: "MOCK",
                mode: "MOCK",
                attempts: ["MOCK MODE · no native FileSystem was touched"]
            };
        }
        acquired = acquire(candidates());
        this.fsAttempts = acquired.attempts.slice(0);
        if (!acquired.object) {
            this.lastError = "FileSystem.readDir unavailable";
            return {
                ok: false,
                object: null,
                source: null,
                mode: null,
                attempts: this.fsAttempts.slice(0),
                error: this.lastError
            };
        }
        this.fs = acquired.object;
        this.fsSource = acquired.source;
        this.fsMode = acquired.mode;
        return {
            ok: true,
            object: this.fs,
            source: this.fsSource,
            mode: this.fsMode,
            attempts: this.fsAttempts.slice(0)
        };
    };

    MusicLibrary.prototype.readDirRaw = function (path) {
        var target = expandUsbDir(path);
        var native;
        var fsResult;
        var entries;

        if (this.mockMode) {
            if (Object.prototype.hasOwnProperty.call(this.mockListings, target)) {
                return {ok: true, path: target, entries: this.mockListings[target]};
            }
            return {ok: false, path: target, error: "MOCK · no listing for " + target};
        }
        fsResult = this.getFileSystem();
        if (!fsResult.ok) {
            return {ok: false, path: target, error: fsResult.error};
        }
        try {
            native = this.fs.readDir(target);
        } catch (error) {
            return {ok: false, path: target, error: "readDir threw " + describe(error)};
        }
        if (native === null || typeof native === "undefined") {
            return {ok: false, path: target, error: "readDir returned no result"};
        }
        entries = nativeListToArray(native);
        if (!entries.length && !(typeof native.length === "number" && native.length === 0)) {
            return {ok: false, path: target, error: "readDir returned no enumerable entries"};
        }
        return {ok: true, path: target, entries: entries};
    };

    MusicLibrary.prototype.discoverRoots = function (force) {
        var result;
        var entries = [];
        var roots = [];
        var seen = {};
        var index;
        var raw;
        var name;
        var path;
        var letters = ["a", "b", "c", "d", "e", "f", "g", "h"];
        var attempts = [];

        if (this.roots && !force) {
            return {ok: true, roots: this.roots.slice(0), attempts: this.rootAttempts.slice(0)};
        }
        this.rootAttempts = [];
        if (this.mockMode) {
            this.roots = this.mockRoots.slice(0);
            this.rootAttempts = ["MOCK · roots supplied by QA harness"];
            return {ok: true, roots: this.roots.slice(0), attempts: this.rootAttempts.slice(0)};
        }

        result = this.readDirRaw(USB_ROOT);
        this.rootAttempts.push("readDir(" + USB_ROOT + ") · " +
            (result.ok ? "ok, " + result.entries.length + " entries" : "failed: " + result.error));
        if (result.ok) {
            for (index = 0; index < result.entries.length && index < MAX_ENTRIES; index += 1) {
                raw = result.entries[index];
                if (!raw || typeof raw !== "object") { continue; }
                name = safeName(raw.name);
                if (!name || name.indexOf(":") !== -1) { continue; }
                if (raw.isDir !== true && raw.isDirectory !== true &&
                        !/^(sd|hd|usb)[a-z][0-9]*$/i.test(name)) {
                    continue;
                }
                path = joinPath(USB_ROOT, name);
                if (!seen[path]) {
                    seen[path] = true;
                    roots.push(path);
                }
            }
        }

        if (!roots.length) {
            for (index = 0; index < MAX_ROOT_PROBES; index += 1) {
                path = USB_ROOT + "sd" + letters[index];
                result = this.readDirRaw(path);
                this.rootAttempts.push("probe " + path + " · " +
                    (result.ok ? "mounted" : "absent"));
                if (result.ok) {
                    if (!seen[path]) {
                        seen[path] = true;
                        roots.push(path);
                    }
                }
            }
        }

        this.roots = roots;
        if (!roots.length) {
            this.lastError = "no readable USB mount found";
        }
        return {
            ok: roots.length > 0,
            roots: roots.slice(0),
            attempts: this.rootAttempts.slice(0),
            error: this.lastError
        };
    };

    MusicLibrary.prototype.listDirectory = function (path, force) {
        var target;
        var discovery;
        var result;
        var entries = [];
        var index;
        var raw;
        var entry;

        target = expandUsbDir(path || "");
        if (!target && this.roots && this.roots.length) {
            target = this.roots[0];
        }
        if (!target) {
            discovery = this.discoverRoots(false);
            target = discovery.roots.length ? discovery.roots[0] : USB_ROOT;
        }
        if (!force && Object.prototype.hasOwnProperty.call(this.cache, target)) {
            return {
                ok: true,
                path: target,
                entries: this.cache[target].slice(0),
                cached: true
            };
        }

        result = this.readDirRaw(target);
        if (!result.ok) {
            this.lastError = result.error;
            return {
                ok: false,
                path: target,
                entries: [],
                cached: false,
                error: result.error
            };
        }
        for (index = 0; index < result.entries.length && index < MAX_ENTRIES; index += 1) {
            raw = result.entries[index];
            entry = toEntry(raw, target);
            if (entry) {
                entries.push(entry);
            }
        }
        sortEntries(entries);
        this.cache[target] = entries.slice(0);
        this.lastError = null;
        return {
            ok: true,
            path: target,
            entries: entries.slice(0),
            cached: false,
            truncated: result.entries.length > MAX_ENTRIES
        };
    };

    MusicLibrary.prototype.refresh = function (path) {
        return this.listDirectory(path, true);
    };

    MusicLibrary.prototype.getInfo = function () {
        return {
            mockMode: this.mockMode,
            fsSource: this.fsSource,
            fsMode: this.fsMode,
            fsAttempts: this.fsAttempts.slice(0),
            roots: this.roots ? this.roots.slice(0) : [],
            rootAttempts: this.rootAttempts.slice(0),
            cachedPaths: (function (cache) {
                var list = [];
                var name;
                for (name in cache) {
                    if (Object.prototype.hasOwnProperty.call(cache, name)) {
                        list.push(name);
                    }
                }
                return list;
            }(this.cache)),
            lastError: this.lastError
        };
    };

    return MusicLibrary;
}());

var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};
Svyatogor.Runtime.MusicLibrary = MusicLibrary;
