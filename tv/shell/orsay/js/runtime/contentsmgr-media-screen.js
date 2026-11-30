/*
 * Svyatogor TV OS - Orsay Runtime
 * contentsmgr-media-screen.js - single InputManager route for Stage 2 screen.
 *
 * ES5 only. This controller owns no SEF logic. It routes one runtime
 * input:key event to ContentsMgrMedia and renders the model. Mock Mode uses
 * the existing document bridge pattern, never a second TV keyboard handler.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var ContentsMgrMediaScreen = {

    runtime: null,
    mockMode: false,
    lastKeyText: "NONE",
    previousDocumentHandler: null,
    scrollStep: 16,
    pageScrollLines: 10,
    scrollOffset: 0,
    lastScrollKey: "",
    lastScrollTime: 0,

    onLoad: function () {
        var module = Svyatogor.Runtime && Svyatogor.Runtime.ContentsMgrMedia;
        var probe = Svyatogor.Runtime && Svyatogor.Runtime.ContentsMgrProbe;

        ContentsMgrMediaScreen.mockMode = ContentsMgrMediaScreen.detectMockMode();
        if (ContentsMgrMediaScreen.mockMode) {
            ContentsMgrMediaScreen.enableMockChrome();
        }
        if (module && typeof module.reset === "function") {
            module.reset(ContentsMgrMediaScreen.mockMode);
        }
        if (probe && typeof probe.reset === "function") {
            probe.reset(ContentsMgrMediaScreen.mockMode);
        }

        if (!window.Svyatogor || !Svyatogor.Runtime || !Svyatogor.Runtime.init || !module) {
            ContentsMgrMediaScreen.setElement("cmm-runtime", "RUNTIME UNAVAILABLE");
            return;
        }

        ContentsMgrMediaScreen.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.9.5.0-contentsmgr-stage2",
            notifyWidgetReady: !ContentsMgrMediaScreen.mockMode,
            inputTarget: ContentsMgrMediaScreen.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false
        });
        ContentsMgrMediaScreen.runtime.on("input:key", ContentsMgrMediaScreen.onKey);
        ContentsMgrMediaScreen.render();
        ContentsMgrMediaScreen.resetScroll();
        ContentsMgrMediaScreen.applyScroll();
        ContentsMgrMediaScreen.renderScrollStatus();
        ContentsMgrMediaScreen.focusInput();

        if (ContentsMgrMediaScreen.mockMode) {
            ContentsMgrMediaScreen.installMockKeys();
        }
    },

    detectMockMode: function () {
        var search = String(window.location.search || "");
        var hash = String(window.location.hash || "");
        var hasCommon = false;

        if (search.indexOf("mock=1") !== -1 || hash.indexOf("#mock") !== -1) {
            return true;
        }
        try {
            hasCommon = typeof Common !== "undefined" && !!Common.API;
        } catch (error) {
            hasCommon = false;
        }
        return !hasCommon;
    },

    enableMockChrome: function () {
        var body = document.body;
        var version = document.getElementById("version");
        var banner = document.getElementById("mock-banner");
        var hint = document.getElementById("cmm-keyhint");

        if (body && body.className.indexOf("mock-mode") === -1) {
            body.className = body.className ? body.className + " mock-mode" : "mock-mode";
        }
        if (version) {
            version.innerHTML = "MOCK MODE · TEST DATA ONLY";
        }
        if (banner) {
            banner.style.display = "block";
        }
        if (hint) {
            hint.innerHTML = "MOCK: UP/DOWN · SELECT &nbsp; YELLOW/BLUE · SCROLL &nbsp; LEFT/RIGHT · SYNTHETIC &nbsp; ENTER · NO SEF &nbsp; BACK · RETURN";
        }
    },

    focusInput: function () {
        var target = document.getElementById("remote-focus");

        if (target && typeof target.focus === "function") {
            try {
                target.focus();
            } catch (error) {
                /* Optional in Orsay WebKit. */
            }
        }
    },

    setElement: function (id, text) {
        var element = document.getElementById(id);

        if (element) {
            element.innerHTML = ContentsMgrMediaScreen.escape(text);
        }
    },

    setStatus: function (text) {
        ContentsMgrMediaScreen.setElement("status", text);
    },

    escape: function (text) {
        return String(typeof text === "undefined" || text === null ? "" : text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    },

    multiline: function (text) {
        return ContentsMgrMediaScreen.escape(text).replace(/\n/g, "<br>");
    },

    statusClass: function (text) {
        var value = String(text || "");

        if (value.indexOf("BLOCKED") !== -1 || value.indexOf("FAILED") !== -1 ||
                value.indexOf("HALTED") !== -1 || value.indexOf("UNAVAILABLE") !== -1 ||
                value.indexOf("UNBOUND") !== -1) {
            return "diag-no";
        }
        if (value.indexOf("RETURNED") !== -1 || value.indexOf("OPENED") !== -1 ||
                value.indexOf("SELECTED") !== -1 || value.indexOf("LISTED") !== -1 ||
                value.indexOf("WRITTEN") !== -1 || value.indexOf("MOCK") !== -1) {
            return "diag-yes";
        }
        return "";
    },

    installMockKeys: function () {
        var self = this;
        var map = {
            "38": 38,
            "40": 40,
            "37": 37,
            "39": 39,
            "27": 46,
            "8": 8,
            "13": 13,
            "33": 33,
            "34": 34
        };

        ContentsMgrMediaScreen.previousDocumentHandler = document.onkeydown || null;
        document.onkeydown = function (event) {
            var eventObject = event || window.event;
            var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
            var tvCode = map[String(code)] || 0;

            if (!tvCode || !self.runtime || !self.runtime.input) {
                return true;
            }
            self.runtime.input.handleKey(tvCode, eventObject);
            if (eventObject && typeof eventObject.preventDefault === "function") {
                eventObject.preventDefault();
            }
            return false;
        };
    },

    normalizeKeyName: function (name) {
        var text = String(name || "");
        var suffix;

        if (text.indexOf("GENERIC_") === 0) {
            suffix = text.substring(8);
            if (suffix === "DELETE") { return "KEY_RETURN"; }
            if (suffix === "BACKSPACE") { return "KEY_EXIT"; }
            return "KEY_" + suffix;
        }
        return text;
    },

    /* Selection stays at the edge; the next UP/DOWN then scrolls the content. */
    moveSelection: function (delta) {
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var count;
        var next;

        if (!module) {
            return -1;
        }
        count = module.getRowCount();
        next = module.getSelected() + delta;
        if (next < 0) { next = 0; }
        if (next > count - 1) { next = count - 1; }
        module.setSelected(next);
        return next;
    },

    onKey: function (record) {
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var key = ContentsMgrMediaScreen.normalizeKeyName(record ? record.name : "");
        var code = record && typeof record.code === "number" ? record.code : 0;
        var selected;
        var pageDown;
        var pageUp;
        var direction;
        var amount;
        var now;
        var returnTarget;

        ContentsMgrMediaScreen.lastKeyText = key + " (" + (record ? record.code : "?") + ") · " +
            (record ? record.source : "unknown") +
            (ContentsMgrMediaScreen.mockMode ? " · MOCK" : "");
        ContentsMgrMediaScreen.setStatus("KEY " + ContentsMgrMediaScreen.lastKeyText);

        if (!module) {
            return;
        }

        if (key === "KEY_UP" || key === "KEY_DOWN") {
            selected = ContentsMgrMediaScreen.moveSelection(key === "KEY_UP" ? -1 : 1);
            ContentsMgrMediaScreen.renderRows();
            ContentsMgrMediaScreen.ensureSelectedVisible();
            ContentsMgrMediaScreen.setStatus("ROW " + (selected + 1) + " / " +
                module.getRowCount() + " · " + ContentsMgrMediaScreen.scrollStatusText());
        } else if (key === "KEY_PAGE_DOWN" || key === "PAGE_DOWN" || code === 34 ||
                   key === "KEY_BLUE" || code === 22 ||
                   key === "KEY_PAGE_UP" || key === "PAGE_UP" || code === 33 ||
                   key === "KEY_YELLOW" || code === 21 || code === 406) {
            /* TV remote has no PAGE keys. YELLOW and BLUE give it a real page
               scroll; raw codes are accepted when TVKeyValue is incomplete. */
            pageDown = key === "KEY_PAGE_DOWN" || key === "PAGE_DOWN" || code === 34 ||
                key === "KEY_BLUE" || code === 22;
            pageUp = key === "KEY_PAGE_UP" || key === "PAGE_UP" || code === 33 ||
                key === "KEY_YELLOW" || code === 21 || code === 406;
            direction = pageDown ? 1 : -1;
            amount = ContentsMgrMediaScreen.scrollStep *
                ContentsMgrMediaScreen.pageScrollLines;
            now = new Date().getTime();
            if (key !== ContentsMgrMediaScreen.lastScrollKey ||
                    now - ContentsMgrMediaScreen.lastScrollTime > 70) {
                ContentsMgrMediaScreen.lastScrollKey = key;
                ContentsMgrMediaScreen.lastScrollTime = now;
                ContentsMgrMediaScreen.scrollBy(direction * amount);
            }
        } else if (key === "KEY_LEFT") {
            module.goParent(0);
            ContentsMgrMediaScreen.render();
            ContentsMgrMediaScreen.resetScroll();
            ContentsMgrMediaScreen.renderScrollStatus();
            ContentsMgrMediaScreen.setStatus("PARENT · " + module.getCurrentPath() +
                " · " + ContentsMgrMediaScreen.scrollStatusText());
        } else if (key === "KEY_RIGHT") {
            module.enterSelectedDirectory(0);
            ContentsMgrMediaScreen.render();
            ContentsMgrMediaScreen.resetScroll();
            ContentsMgrMediaScreen.renderScrollStatus();
            ContentsMgrMediaScreen.setStatus("RIGHT · " + module.getCurrentPath() +
                " · " + ContentsMgrMediaScreen.scrollStatusText());
        } else if (key === "KEY_ENTER") {
            ContentsMgrMediaScreen.runSelected();
        } else if (key === "KEY_GREEN") {
            ContentsMgrMediaScreen.render();
            ContentsMgrMediaScreen.resetScroll();
            ContentsMgrMediaScreen.setStatus("MEDIA SCREEN REFRESHED");
        } else if (key === "KEY_RETURN") {
            returnTarget = SvyatogorNavigation.returnUrl(
                ContentsMgrMediaScreen.mockMode ? "index.html?mock=1" : "index.html",
                ContentsMgrMediaScreen.mockMode);
            ContentsMgrMediaScreen.setStatus("RETURN → " + returnTarget);
            window.location.href = returnTarget;
        } else if (key === "KEY_EXIT") {
            var stop = ContentsMgrMediaScreen.runtime && ContentsMgrMediaScreen.runtime.system ?
                ContentsMgrMediaScreen.runtime.system.requestExit() : false;
            ContentsMgrMediaScreen.setStatus(stop ? "EXIT REQUESTED" :
                (ContentsMgrMediaScreen.mockMode ? "EXIT SIMULATED · NO TV OPERATION" :
                    "EXIT UNAVAILABLE"));
        }
    },

    runSelected: function () {
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var selected;
        var result;

        if (!module || !ContentsMgrMediaScreen.runtime) {
            ContentsMgrMediaScreen.setStatus("MEDIA BROWSER UNAVAILABLE");
            return;
        }
        selected = module.getSelected();
        result = module.runSelected(ContentsMgrMediaScreen.mockMode,
            ContentsMgrMediaScreen.runtime, ContentsMgrMediaScreen.render);
        if (!ContentsMgrMediaScreen.mockMode && result && ContentsMgrMediaScreen.runtime.log) {
            ContentsMgrMediaScreen.runtime.log("info",
                "ROW " + (selected + 1) + " · " + result.status + "\n" + result.details,
                "ContentsMgrMediaScreen");
        }
        ContentsMgrMediaScreen.ensureSelectedVisible();
        ContentsMgrMediaScreen.setStatus("ROW " + (selected + 1) + " · " +
            (result ? result.status : "NO RESULT") + " · " +
            ContentsMgrMediaScreen.scrollStatusText());
    },

    render: function () {
        ContentsMgrMediaScreen.renderSummary();
        ContentsMgrMediaScreen.renderRows();
        ContentsMgrMediaScreen.renderMetadata();
        ContentsMgrMediaScreen.renderPlayer();
        ContentsMgrMediaScreen.renderLog();
        ContentsMgrMediaScreen.renderScrollStatus();
    },

    renderSummary: function () {
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var summary = module ? module.getSummary() : null;

        ContentsMgrMediaScreen.setElement("cmm-runtime",
            ContentsMgrMediaScreen.runtime ? ContentsMgrMediaScreen.runtime.state :
            "UNAVAILABLE");
        ContentsMgrMediaScreen.setElement("cmm-current-path",
            summary ? summary.currentPath : "-");
        ContentsMgrMediaScreen.setElement("cmm-selected-path",
            summary && summary.selectedFile ? summary.selectedFile : "НЕТ ВЫБРАННОГО MP3");
        ContentsMgrMediaScreen.setElement("cmm-last-key",
            ContentsMgrMediaScreen.lastKeyText);
    },

    renderRows: function () {
        var target = document.getElementById("cmm-rows");
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var rows;
        var html;
        var index;
        var row;
        var selectedClass;

        if (!target || !module) {
            return;
        }
        rows = module.getRows();
        html = '<table class="diag-table"><thead><tr>' +
            '<th>СТРОКА</th><th>СТАТУС / РАЗМЕР</th><th>ПОЛНЫЙ ПУТЬ / ДЕТАЛИ</th>' +
            "</tr></thead><tbody>";
        for (index = 0; index < rows.length; index += 1) {
            row = rows[index];
            selectedClass = row.selected ? ' class="diag-test-row selected"' :
                ' class="diag-test-row"';
            html += "<tr" + selectedClass + "><td>" +
                ContentsMgrMediaScreen.escape(row.title) +
                '<div class="diag-note">' + ContentsMgrMediaScreen.escape(row.note) +
                "</div></td>" +
                '<td class="' + ContentsMgrMediaScreen.statusClass(row.status) + '">' +
                ContentsMgrMediaScreen.escape(row.status) + "</td>" +
                '<td><div class="diag-test-details">' +
                ContentsMgrMediaScreen.multiline(row.details) + "</div></td></tr>";
        }
        html += "</tbody></table>";
        target.innerHTML = html;
    },

    actionDetails: function (index) {
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var rows;

        if (!module) {
            return null;
        }
        rows = module.getRows();
        return rows[module.getSummary().entryCount + index] || null;
    },

    renderMetadata: function () {
        var target = document.getElementById("cmm-metadata");
        var row;

        if (!target) {
            return;
        }
        row = ContentsMgrMediaScreen.actionDetails(4);
        target.innerHTML = '<div class="diag-note">' +
            "ContentsMgr fields are enumerated by field ID only. No title/artist/album " +
            "label is asserted until a TV runtime maps the field ID." +
            "</div>" +
            '<div class="diag-test-details">' +
            ContentsMgrMediaScreen.multiline(row ? row.details : "NOT RUN") + "</div>";
    },

    renderPlayer: function () {
        var target = document.getElementById("cmm-player");
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var summary;
        var html;

        if (!target) {
            return;
        }
        summary = module ? module.getSummary() : null;
        html = '<div class="diag-test-details">' +
            "opened.player=" + (summary && summary.runtimeOpen.player ? "true" : "false") +
            "\ndurationRaw=" + (summary && summary.playerDuration !== null ?
                summary.playerDuration : "—") +
            "\nevents=" + (summary ? summary.events.length : 0) +
            "</div>";
        if (summary && summary.events.length) {
            html += '<div class="diag-note">EVENTS</div><div class="diag-test-details">' +
                ContentsMgrMediaScreen.multiline(summary.events.join("\n")) + "</div>";
        }
        target.innerHTML = html;
    },

    renderLog: function () {
        var target = document.getElementById("cmm-log");
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var lines;

        if (!target || !module) {
            return;
        }
        lines = module.getLogLines();
        target.innerHTML = '<div class="diag-test-details">' +
            ContentsMgrMediaScreen.multiline(lines.join("\n")) + "</div>";
    },

    maxScroll: function () {
        var viewport = document.getElementById("diag-scroll");
        var content = document.getElementById("diag-content");

        if (!viewport || !content) {
            return 0;
        }
        return Math.max(0, content.scrollHeight - viewport.clientHeight);
    },

    applyScroll: function () {
        var content = document.getElementById("diag-content");

        if (content) {
            content.style.top = (-ContentsMgrMediaScreen.scrollOffset) + "px";
        }
    },

    elementTopInContent: function (element, content) {
        var top = 0;
        var node = element;

        while (node && node !== content) {
            top += node.offsetTop || 0;
            node = node.offsetParent;
        }
        return top;
    },

    /* Keep the selected row on screen without CSS overflow or page keys. */
    ensureSelectedVisible: function () {
        var module = Svyatogor.Runtime.ContentsMgrMedia;
        var viewport = document.getElementById("diag-scroll");
        var content = document.getElementById("diag-content");
        var rows;
        var row;
        var top;
        var bottom;
        var visibleTop;
        var visibleBottom;

        if (!module || !viewport || !content) {
            return false;
        }
        rows = document.querySelectorAll("#cmm-rows .diag-test-row");
        row = rows[module.getSelected()];
        if (!row) {
            return false;
        }
        if (typeof row.getBoundingClientRect === "function" &&
                typeof content.getBoundingClientRect === "function" &&
                row.getBoundingClientRect().height > 0) {
            top = row.getBoundingClientRect().top - content.getBoundingClientRect().top;
            bottom = row.getBoundingClientRect().bottom - content.getBoundingClientRect().top;
        } else {
            top = ContentsMgrMediaScreen.elementTopInContent(row, content);
            bottom = top + (row.offsetHeight || ContentsMgrMediaScreen.scrollStep);
        }
        visibleTop = ContentsMgrMediaScreen.scrollOffset;
        visibleBottom = visibleTop + viewport.clientHeight;
        if (top < visibleTop) {
            ContentsMgrMediaScreen.scrollBy(top - visibleTop);
        } else if (bottom > visibleBottom) {
            ContentsMgrMediaScreen.scrollBy(bottom - visibleBottom);
        }
        return true;
    },

    scrollBy: function (delta) {
        var maximum = ContentsMgrMediaScreen.maxScroll();
        var next = ContentsMgrMediaScreen.scrollOffset + delta;

        if (next < 0) { next = 0; }
        if (next > maximum) { next = maximum; }
        ContentsMgrMediaScreen.scrollOffset = next;
        ContentsMgrMediaScreen.applyScroll();
        ContentsMgrMediaScreen.renderScrollStatus();
    },

    resetScroll: function () {
        ContentsMgrMediaScreen.scrollOffset = 0;
        ContentsMgrMediaScreen.applyScroll();
    },

    scrollStatusText: function () {
        var maximum = ContentsMgrMediaScreen.maxScroll();
        var text;

        if (maximum === 0) {
            text = "MEDIA BROWSER · ALL CONTENT VISIBLE";
        } else {
            text = "SCROLL " + Math.round(ContentsMgrMediaScreen.scrollOffset) +
                " / " + maximum;
        }
        if (ContentsMgrMediaScreen.mockMode) {
            text += " · MOCK";
        }
        return text;
    },

    renderScrollStatus: function () {
        ContentsMgrMediaScreen.setStatus(ContentsMgrMediaScreen.scrollStatusText());
    }

};
