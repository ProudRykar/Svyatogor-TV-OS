/*
 * Svyatogor TV OS - Orsay Runtime
 * music-metadata.js - real metadata display model for Svyatogor Music Player.
 *
 * ES5 only. No native call, no DOM access and no timer. This module keeps the
 * difference between a confirmed tag value and a filename hint explicit. It
 * never presents a filename as Artist or Album and never invents metadata.
 *
 * Confirmed platform facts (UE32ES6307, firmware T-MST10PDEUC-2007.0):
 *   - FileSystem.readDir returns directory entries, not file bytes.
 *   - FileSystem.open* is not a documented MP3 byte reader.
 *   - CONFIRMED_ON_TV: XMLHttpRequest GET with responseType "arraybuffer" can
 *     read a USB MP3 through /dtv/usb/... . The Range header is ignored, so the
 *     TV returns the whole file; its first bytes are a real ID3v2 tag.
 *   - Native Player callbacks used by this app deliver no metadata fields.
 *   - Generic SEF Execute is UNCONFIRMED and is not used.
 * usb-metadata-provider.js supplies those bytes; parsed tag values are then
 * real ID3 data. If no bytes arrive the UI keeps an honest "unknown" state.
 * No network metadata service or fake data is used. Duration is shown
 * only from TLEN, an explicit provider value, an MP3 frame estimate over
 * supplied bytes, or a previously observed OnCurrentPlayTime end value; every
 * source is labelled. read() returns the caller token with the callback so a
 * late provider result cannot overwrite the next track.
 */
var MusicMetadata = {

    UNKNOWN: "Неизвестно",
    UNKNOWN_ARTIST: "Неизвестный исполнитель",
    UNKNOWN_ALBUM: "Неизвестный альбом",
    EMPTY: "—",

    MAX_CACHE_ENTRIES: 64,
    MAX_COVER_BYTES: 524288,
    tagCache: {},
    tagCacheOrder: [],
    inFlight: {},

    DURATION_KINDS: {
        METADATA: "METADATA_DURATION",
        PLAYER: "PLAYER_DURATION",
        MPEG: "MPEG_ESTIMATED_DURATION",
        OBSERVED: "OBSERVED_DURATION",
        UNKNOWN: "UNKNOWN_DURATION"
    },

    DURATION_RANK: {
        METADATA_DURATION: 0,
        PLAYER_DURATION: 1,
        MPEG_ESTIMATED_DURATION: 2,
        OBSERVED_DURATION: 3,
        UNKNOWN_DURATION: 4
    },

    SUPPORTED_FIELDS: ["title", "artist", "album", "albumArtist", "composer",
        "genre", "year", "track", "length", "durationSource", "durationKind",
        "durationEstimated", "comment", "encoder", "copyright", "cover"],

    create: function (track) {
        var name = this.fileName(track);
        var tags = track && track.tags ? track.tags : null;
        var title = this.firstText(tags, "title");
        var artist = this.firstText(tags, "artist");
        var album = this.firstText(tags, "album");
        var albumArtist = this.firstText(tags, "albumArtist");
        var composer = this.firstText(tags, "composer");
        var genre = this.firstText(tags, "genre");
        var year = this.firstText(tags, "year");
        var number = this.firstText(tags, "track");
        var comment = this.firstText(tags, "comment");
        var encoder = this.firstText(tags, "encoder");
        var copyright = this.firstText(tags, "copyright");
        var duration = this.durationInfo(tags);

        return {
            path: track && track.path ? String(track.path) : "",
            fileName: name,
            title: title || name || this.UNKNOWN,
            titleSource: title ? "ID3" : (name ? "ИМЯ ФАЙЛА" : this.UNKNOWN),
            artist: artist || this.UNKNOWN_ARTIST,
            album: album || this.UNKNOWN_ALBUM,
            albumArtist: albumArtist || this.EMPTY,
            composer: composer || this.EMPTY,
            genre: genre || this.EMPTY,
            year: year || this.EMPTY,
            trackNumber: number || this.EMPTY,
            genreLine: this.joinParts([genre, year, number ? "№" + number : ""]),
            peopleLine: this.joinParts([albumArtist, composer]),
            otherLine: this.joinParts([comment, encoder, copyright]),
            tagsText: this.tagsSummary(tags),
            durationMs: duration.value,
            durationKind: duration.kind,
            durationDetail: duration.detail,
            durationEstimated: duration.estimated,
            durationSource: duration.detail,
            durationLabel: this.durationLabel(duration.kind, duration.detail),
            cover: tags && tags.cover ? tags.cover : null,
            tags: this.copyTags(tags),
            fromTags: !!title || !!artist || !!album || !!albumArtist || !!composer ||
                !!genre || !!year || !!number || !!comment || duration.value > 0 ||
                !!(tags && tags.cover)
        };
    },

    fileName: function (track) {
        var path;
        var index;

        if (!track || typeof track.name !== "string" || !track.name) {
            return "";
        }
        path = String(track.name);
        index = path.lastIndexOf("/");
        return index === -1 ? path : path.substring(index + 1);
    },

    firstText: function (tags, key) {
        var value;

        if (!tags || typeof tags !== "object") {
            return "";
        }
        value = tags[key];
        if (value === null || typeof value === "undefined") {
            return "";
        }
        return String(value).replace(/^\s+|\s+$/g, "").replace(/\u0000/g, "");
    },

    joinParts: function (parts) {
        var output = [];
        var index;
        var value;

        for (index = 0; index < parts.length; index += 1) {
            value = this.firstText({value: parts[index]}, "value");
            if (value) {
                output.push(value);
            }
        }
        return output.length ? output.join(" · ") : this.EMPTY;
    },

    tagsSummary: function (tags) {
        var parts = [];
        var year;
        var number;
        var albumArtist;
        var composer;
        var comment;

        if (!tags || typeof tags !== "object") {
            return this.EMPTY;
        }
        year = this.firstText(tags, "year");
        number = this.firstText(tags, "track");
        albumArtist = this.firstText(tags, "albumArtist");
        composer = this.firstText(tags, "composer");
        comment = this.firstText(tags, "comment");
        if (year) { parts.push(year); }
        if (number) { parts.push("№" + number); }
        if (albumArtist) { parts.push("АА: " + albumArtist); }
        if (composer) { parts.push("Комп.: " + composer); }
        if (comment) { parts.push(comment); }
        return parts.length ? parts.join(" · ") : this.EMPTY;
    },

    durationMs: function (tags) {
        var value;
        var number;

        if (!tags || typeof tags !== "object") {
            return 0;
        }
        value = tags.length;
        if (typeof value !== "number" && typeof value !== "string") {
            return 0;
        }
        number = Number(value);
        if (!isFinite(number) || number <= 0) {
            return 0;
        }
        return Math.floor(number);
    },

    durationLabel: function (kind, detail) {
        var source = kind || this.DURATION_KINDS.UNKNOWN;
        var note = detail ? detail : "";

        if (source === this.DURATION_KINDS.UNKNOWN) {
            return this.DURATION_KINDS.UNKNOWN + " · ТОЛЬКО ВРЕМЯ";
        }
        if (source === this.DURATION_KINDS.OBSERVED ||
                source === this.DURATION_KINDS.MPEG) {
            return source + " · ПРИБЛИЗИТЕЛЬНО";
        }
        return source + (note ? " · " + note : "");
    },

    durationInfo: function (tags) {
        var value = this.durationMs(tags);
        var source;
        var kind;

        if (!value) {
            return {value: 0, kind: this.DURATION_KINDS.UNKNOWN,
                detail: "НЕТ ИСТОЧНИКА", estimated: false};
        }
        source = this.firstText(tags, "durationSource");
        kind = this.firstText(tags, "durationKind");
        if (kind !== this.DURATION_KINDS.PLAYER &&
                kind !== this.DURATION_KINDS.METADATA &&
                kind !== this.DURATION_KINDS.MPEG &&
                kind !== this.DURATION_KINDS.OBSERVED) {
            kind = this.DURATION_KINDS.METADATA;
        }
        if (!source) {
            source = tags && tags.durationEstimated ? "ОЦЕНКА MP3" : "ID3 TLEN";
        }
        if (tags && tags.durationEstimated && kind === this.DURATION_KINDS.METADATA) {
            kind = this.DURATION_KINDS.MPEG;
        }
        return {value: value, kind: kind, detail: source,
            estimated: !!(tags && tags.durationEstimated)};
    },

    /* Priority is explicit: metadata, player, observed, unknown. An observed
       end time never replaces a real tag or a confirmed Player value. */
    selectDuration: function (candidates) {
        var index;
        var item;
        var rank;
        var value;
        var best = null;
        var bestRank = 99;

        for (index = 0; index < (candidates ? candidates.length : 0); index += 1) {
            item = candidates[index];
            if (!item || typeof item !== "object") {
                continue;
            }
            rank = this.DURATION_RANK[item.kind];
            value = Number(item.value);
            if (typeof rank !== "number" || !isFinite(value) || value <= 0) {
                continue;
            }
            if (rank < bestRank) {
                bestRank = rank;
                best = {
                    value: Math.floor(value),
                    kind: item.kind,
                    detail: item.detail || "",
                    estimated: !!item.estimated
                };
            }
        }
        if (!best) {
            return {value: 0, kind: this.DURATION_KINDS.UNKNOWN,
                detail: "НЕТ ИСТОЧНИКА", estimated: false};
        }
        return best;
    },

    parseTags: function (bytes) {
        var tags;
        var estimated;

        if (!bytes || bytes.length < 3 || typeof SvyatogorID3 === "undefined" ||
                typeof SvyatogorID3.parse !== "function") {
            return null;
        }
        try {
            tags = SvyatogorID3.parse(bytes);
            if (tags && tags.cover && tags.cover.data &&
                    tags.cover.data.length > this.MAX_COVER_BYTES) {
                tags.cover = null;
            }
            if (tags && !tags.length &&
                    typeof SvyatogorID3.estimateDuration === "function") {
                estimated = SvyatogorID3.estimateDuration(bytes);
                if (estimated) {
                    tags.length = estimated;
                    tags.durationEstimated = true;
                    tags.durationKind = this.DURATION_KINDS.MPEG;
                    tags.durationSource = "ОЦЕНКА MP3";
                }
            }
        } catch (error) {
            return null;
        }
        return tags && typeof tags === "object" ? tags : null;
    },

    applyProviderResult: function (track, result) {
        var tags;
        var duration;
        var cover;

        if (!track || !result || typeof result !== "object") {
            return null;
        }
        if (result.tags && typeof result.tags === "object") {
            tags = this.copyTags(result.tags);
        } else if (result.bytes) {
            tags = this.parseTags(result.bytes);
        } else {
            return null;
        }
        if (!tags) {
            return null;
        }
        cover = tags.cover;
        if (cover && cover.data && cover.data.length > this.MAX_COVER_BYTES) {
            tags.cover = null;
        }
        duration = this.durationMs(result) || this.durationMs(tags);
        if (duration && !this.durationMs(tags)) {
            tags.length = String(duration);
            tags.durationEstimated = false;
            tags.durationKind = this.DURATION_KINDS.METADATA;
        }
        if (result.durationKind) {
            tags.durationKind = String(result.durationKind);
        }
        if (result.durationEstimated) {
            tags.durationEstimated = true;
        }
        if (result.durationSource) {
            tags.durationSource = String(result.durationSource);
            if (String(result.durationSource) === "ОЦЕНКА MP3") {
                tags.durationEstimated = true;
                tags.durationKind = this.DURATION_KINDS.MPEG;
            }
        }
        track.tags = this.mergeTags(track.tags, tags);
        return track.tags;
    },

    copyTags: function (tags) {
        var copy = {};
        var key;

        for (key in tags) {
            if (Object.prototype.hasOwnProperty.call(tags, key)) {
                copy[key] = tags[key];
            }
        }
        return copy;
    },

    mergeTags: function (base, incoming) {
        var merged = {};
        var key;

        for (key in base) {
            if (Object.prototype.hasOwnProperty.call(base, key)) {
                merged[key] = base[key];
            }
        }
        for (key in incoming) {
            if (Object.prototype.hasOwnProperty.call(incoming, key) &&
                    typeof incoming[key] !== "undefined" && incoming[key] !== null &&
                    incoming[key] !== "") {
                merged[key] = incoming[key];
            }
        }
        return merged;
    },

    cacheKey: function (track) {
        if (!track || !track.path) { return ""; }
        return String(track.path) + "|" +
            String(typeof track.size === "undefined" ? "" : track.size) + "|" +
            String(typeof track.mtime === "undefined" ? "" : track.mtime);
    },

    cacheGet: function (key) {
        var value;
        var index;

        if (!key || !this.tagCache[key]) { return null; }
        value = this.tagCache[key];
        for (index = this.tagCacheOrder.length - 1; index >= 0; index -= 1) {
            if (this.tagCacheOrder[index] === key) {
                this.tagCacheOrder.splice(index, 1);
                break;
            }
        }
        this.tagCacheOrder.push(key);
        return this.copyTags(value);
    },

    cachePut: function (key, tags) {
        var index;

        if (!key || !tags || typeof tags !== "object") { return; }
        this.tagCache[key] = this.copyTags(tags);
        for (index = this.tagCacheOrder.length - 1; index >= 0; index -= 1) {
            if (this.tagCacheOrder[index] === key) {
                this.tagCacheOrder.splice(index, 1);
                break;
            }
        }
        this.tagCacheOrder.push(key);
        while (this.tagCacheOrder.length > this.MAX_CACHE_ENTRIES) {
            delete this.tagCache[this.tagCacheOrder.shift()];
        }
    },

    read: function (track, done, token) {
        var self = this;
        var provider;
        var key;
        var cached;
        var trackTags;

        if (typeof done !== "function") {
            return null;
        }
        function finish() {
            done(self.create(track), token);
        }
        if (!track || !track.path) {
            finish();
            return null;
        }
        if (track.tags && self.hasUsefulTags(track.tags)) {
            key = self.cacheKey(track);
            self.cachePut(key, track.tags);
            finish();
            return track.tags;
        }
        key = self.cacheKey(track);
        cached = self.cacheGet(key);
        if (cached) {
            trackTags = self.mergeTags(track.tags, cached);
            track.tags = trackTags;
            finish();
            return cached;
        }
        provider = typeof window !== "undefined" ? window.MusicMetadataProvider : null;
        if (!provider || typeof provider.read !== "function") {
            finish();
            return null;
        }
        if (self.inFlight[key]) {
            self.inFlight[key].push({track: track, done: done, token: token});
            return null;
        }
        self.inFlight[key] = [{track: track, done: done, token: token}];

        try {
            return provider.read(String(track.path), function (result) {
                var requests = self.inFlight[key] || [];
                var index;
                var request;
                var tags;
                var cover;
                var resultBytes;

                delete self.inFlight[key];
                resultBytes = result && result.bytes ? result.bytes : null;
                tags = result && result.tags ? result.tags :
                    (resultBytes ? self.parseTags(resultBytes) : null);
                if (tags) { self.cachePut(key, tags); }
                if (result && result.bytes === resultBytes) {
                    result.bytes = null;
                }
                resultBytes = null;
                result = null;
                for (index = 0; index < requests.length; index += 1) {
                    request = requests[index];
                    if (tags) {
                        cover = tags.cover;
                        request.track.tags = self.mergeTags(request.track.tags, tags);
                        request.track.tags.cover = cover;
                    }
                    request.done(self.create(request.track), request.token);
                }
                tags = null;
            });
        } catch (error) {
            delete self.inFlight[key];
            finish();
            return null;
        }
    },

    hasUsefulTags: function (tags) {
        var key;
        var index;

        if (!tags || typeof tags !== "object") {
            return false;
        }
        for (index = 0; index < this.SUPPORTED_FIELDS.length; index += 1) {
            key = this.SUPPORTED_FIELDS[index];
            if (typeof tags[key] !== "undefined" && tags[key] !== null && tags[key] !== "") {
                return true;
            }
        }
        return false;
    },

    coverDataUrl: function (tags) {
        var cover;
        var bytes;
        var mime;

        if (!tags || typeof tags !== "object") {
            return "";
        }
        cover = tags.cover && typeof tags.cover === "object" ? tags.cover : tags;
        bytes = cover.data || cover.bytes || null;
        if (!bytes || typeof bytes.length !== "number" || bytes.length === 0) {
            return cover.url ? String(cover.url) : "";
        }
        mime = cover.mime || "image/jpeg";
        return "data:" + mime + ";base64," + this.base64(bytes);
    },

    base64: function (bytes) {
        var table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var output = "";
        var i;
        var a;
        var b;
        var c;

        for (i = 0; i < bytes.length; i += 3) {
            a = bytes[i];
            b = i + 1 < bytes.length ? bytes[i + 1] : 0;
            c = i + 2 < bytes.length ? bytes[i + 2] : 0;
            output += table.charAt(a >> 2);
            output += table.charAt(((a & 3) << 4) | (b >> 4));
            output += i + 1 < bytes.length ?
                table.charAt(((b & 15) << 2) | (c >> 6)) : "=";
            output += i + 2 < bytes.length ? table.charAt(c & 63) : "=";
        }
        return output;
    },

    formatTime: function (value) {
        var seconds;
        var minutes;

        if (typeof value !== "number" || !isFinite(value) || value < 0) {
            return "--:--";
        }
        seconds = Math.floor(value / 1000);
        minutes = Math.floor(seconds / 60);
        seconds = seconds % 60;
        return (minutes < 10 ? "0" : "") + minutes + ":" +
            (seconds < 10 ? "0" : "") + seconds;
    },

    snapshot: function (meta) {
        return {
            path: meta.path,
            fileName: meta.fileName,
            title: meta.title,
            titleSource: meta.titleSource,
            artist: meta.artist,
            album: meta.album,
            albumArtist: meta.albumArtist,
            composer: meta.composer,
            genre: meta.genre,
            year: meta.year,
            trackNumber: meta.trackNumber,
            genreLine: meta.genreLine,
            peopleLine: meta.peopleLine,
            otherLine: meta.otherLine,
            tagsText: meta.tagsText,
            durationMs: meta.durationMs,
            durationKind: meta.durationKind,
            durationDetail: meta.durationDetail,
            durationEstimated: !!meta.durationEstimated,
            durationSource: meta.durationSource,
            durationLabel: this.durationLabel(meta.durationKind, meta.durationDetail),
            durationTimeLabel: this.formatTime(meta.durationMs),
            hasCover: !!this.coverDataUrl(meta.cover),
            fromTags: !!meta.fromTags
        };
    }
};

if (typeof module !== "undefined" && module.exports) {
    module.exports = MusicMetadata;
}
