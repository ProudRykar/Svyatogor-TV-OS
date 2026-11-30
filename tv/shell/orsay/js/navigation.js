/*
 * Svyatogor TV OS - shared URL navigation helpers.
 *
 * ES5 only. This file builds local widget URLs only; it performs no network
 * request and no TV operation. It keeps the hierarchy "Home -> section ->
 * tool" reversible without duplicating a second Input Manager.
 */
var SvyatogorNavigation = {

    /*
     * Five user sections exist. The legacy diagnostics/control keys stay
     * recognized so old bookmarked tool URLs can still return safely; they are
     * not part of the visible left/right section order.
     */
    SECTIONS: {
        diagnostics: true,
        system: true,
        control: true,
        applications: true,
        usbmusic: true,
        vkmusic: true,
        media: true
    },

    SECTION_ORDER: ["applications", "usbmusic", "vkmusic", "media", "system"],

    getQuery: function (name) {
        var search = String(window.location.search || "");
        var parts = search.replace(/^\?/, "").split("&");
        var pair;
        var i;

        for (i = 0; i < parts.length; i += 1) {
            pair = parts[i].split("=");
            if (pair[0] === name) {
                try {
                    return decodeURIComponent(pair[1] || "");
                } catch (error) {
                    return pair[1] || "";
                }
            }
        }
        return "";
    },

    isSection: function (key) {
        return typeof key === "string" &&
            Object.prototype.hasOwnProperty.call(SvyatogorNavigation.SECTIONS, key);
    },

    sectionUrl: function (key, mockMode) {
        return SvyatogorNavigation.isSection(key) ?
            "section-" + key + ".html" + (mockMode ? "?mock=1" : "") :
            (mockMode ? "index.html?mock=1" : "index.html");
    },

    homeUrl: function (mockMode, highlightSection) {
        var query = mockMode ? "?mock=1" : "";
        if (SvyatogorNavigation.isSection(highlightSection)) {
            query += (query ? "&" : "?") + "section=" +
                encodeURIComponent(highlightSection);
        }
        return "index.html" + query;
    },

    toolUrl: function (url, fromSection, mockMode) {
        var separator = String(url).indexOf("?") === -1 ? "?" : "&";
        var suffix = "";
        if (SvyatogorNavigation.isSection(fromSection)) {
            suffix = separator + "from=" + encodeURIComponent(fromSection) +
                (mockMode ? "&mock=1" : "");
        } else if (mockMode) {
            suffix = separator + "mock=1";
        }
        return url + suffix;
    },

    returnUrl: function (defaultUrl, mockMode) {
        var from = SvyatogorNavigation.getQuery("from");
        var group = SvyatogorNavigation.getQuery("group");
        var item = SvyatogorNavigation.getQuery("item");
        var url;
        var suffix = "";

        if (!SvyatogorNavigation.isSection(from)) {
            return defaultUrl;
        }
        url = SvyatogorNavigation.sectionUrl(from, mockMode);
        if (group) {
            suffix += "&group=" + encodeURIComponent(group);
        }
        if (item) {
            suffix += "&item=" + encodeURIComponent(item);
        }
        return suffix ? url + suffix : url;
    },

    relativeSection: function (key, direction) {
        var current = SvyatogorNavigation.SECTION_ORDER.indexOf(key);
        var count = SvyatogorNavigation.SECTION_ORDER.length;
        if (current === -1 || !count) {
            return "";
        }
        current += direction;
        while (current < 0) { current += count; }
        while (current >= count) { current -= count; }
        return SvyatogorNavigation.SECTION_ORDER[current];
    }
};
