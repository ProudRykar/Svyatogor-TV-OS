/*
 * Svyatogor TV OS - VK Music Stage 0 companion client.
 *
 * ES5 only. No Promise, no fetch, no modern DOM API. The client has no state,
 * performs no request on load and never contacts VK. Every network operation
 * is started by an explicit controller action after ENTER.
 */
var VkMusicService = {
    config: typeof SvyatogorVkMusicConfig === "object" ? SvyatogorVkMusicConfig :
        {baseUrl: "", audioFiles: []},

    readOverride: function () {
        var search = String(window.location.search || "");
        var parts = search.replace(/^\?/, "").split("&");
        var pair;
        var i;

        for (i = 0; i < parts.length; i += 1) {
            pair = parts[i].split("=");
            if (pair[0] === "companion") {
                try {
                    return decodeURIComponent(pair[1] || "");
                } catch (error) {
                    return pair[1] || "";
                }
            }
        }
        return "";
    },

    baseUrl: function () {
        var override = VkMusicService.readOverride();
        if (override) {
            return override.replace(/\/+$/, "");
        }
        return String(VkMusicService.config.baseUrl || "").replace(/\/+$/, "");
    },

    isConfigured: function () {
        return !!VkMusicService.baseUrl();
    },

    audioUrl: function (file) {
        var base = VkMusicService.baseUrl();
        var name = String(file || "").replace(/[^A-Za-z0-9._-]/g, "");
        return base ? base + "/audio/" + name : "assets/audio/" + name;
    },

    get: function (path, headers, callback) {
        var base = VkMusicService.baseUrl();
        var xhr;
        var key;

        if (!base) {
            callback({ok: false, status: 0,
                error: "COMPANION_NOT_CONFIGURED", text: ""});
            return false;
        }
        if (typeof XMLHttpRequest === "undefined") {
            callback({ok: false, status: 0,
                error: "XHR_UNAVAILABLE", text: ""});
            return false;
        }

        xhr = new XMLHttpRequest();
        xhr.open("GET", base + path, true);
        if (headers && typeof headers === "object") {
            for (key in headers) {
                if (Object.prototype.hasOwnProperty.call(headers, key)) {
                    try {
                        xhr.setRequestHeader(key, headers[key]);
                    } catch (error) {
                        callback({ok: false, status: 0,
                            error: "HEADER_REJECTED", text: String(error)});
                        return false;
                    }
                }
            }
        }
        xhr.onreadystatechange = function () {
            var result;
            if (xhr.readyState !== 4) {
                return;
            }
            result = {
                ok: xhr.status >= 200 && xhr.status < 300,
                status: xhr.status,
                error: "",
                text: String(xhr.responseText || ""),
                contentRange: xhr.getResponseHeader ?
                    String(xhr.getResponseHeader("Content-Range") || "") : ""
            };
            callback(result);
        };
        try {
            xhr.send();
        } catch (error) {
            callback({ok: false, status: 0,
                error: "NETWORK_ERROR", text: String(error)});
        }
        return true;
    }
};
