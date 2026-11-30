/*
 * Svyatogor TV OS - Orsay Runtime
 * player-api-discovery-screen.js - single InputManager route for the isolated
 * Player API Discovery screen.
 *
 * ES5 only. This controller owns no SEF logic. It forwards one runtime
 * input:key event to PlayerApiDiscovery and renders the model. Mock Mode uses
 * the existing document bridge pattern, never a second TV keyboard handler.
 * Scrolling is manual: #diag-content is translated inside #diag-scroll because
 * legacy Orsay WebKit cannot be trusted with CSS overflow.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};

var PlayerApiDiscoveryScreen = {

    runtime: null,
    bridge: null,
    mockMode: false,
    lastKeyText: "NONE",
    previousDocumentHandler: null,
    scrollStep: 16,
    pageScrollLines: 10,
    scrollOffset: 0,
    lastScrollKey: "",
    lastScrollTime: 0,
    activePanel: "discovery",
    panels: {
        discovery: {
            label: "DISCOVERY",
            moduleKey: "PlayerApiDiscovery",
            rowsId: "pad-rows",
            logId: "pad-log"
        },
        probe: {
            label: "NATIVE PROBE",
            moduleKey: "PlayerNativeProbe",
            rowsId: "pad-native-rows",
            logId: "pad-native-log"
        }
    },

    onLoad: function () {
        var module = Svyatogor.Runtime && Svyatogor.Runtime.PlayerApiDiscovery;

        PlayerApiDiscoveryScreen.mockMode = PlayerApiDiscoveryScreen.detectMockMode();
        if (PlayerApiDiscoveryScreen.mockMode) {
            PlayerApiDiscoveryScreen.enableMockChrome();
        }

        /* The bridge is opt-in. A missing or broken transport never blocks
           this screen: the model simply keeps its local diagnostic log. */
        if (Svyatogor.Runtime && Svyatogor.Runtime.DebugBridge &&
                typeof Svyatogor.Runtime.DebugBridge.init === "function") {
            try {
                PlayerApiDiscoveryScreen.bridge = Svyatogor.Runtime.DebugBridge;
                PlayerApiDiscoveryScreen.bridge.init({
                    mockMode: PlayerApiDiscoveryScreen.mockMode,
                    scenario: "PLAYER_API_DISCOVERY"
                });
            } catch (bridgeError) {
                PlayerApiDiscoveryScreen.bridge = null;
            }
        }
        if (module && typeof module.reset === "function") {
            module.reset(PlayerApiDiscoveryScreen.mockMode,
                PlayerApiDiscoveryScreen.bridge &&
                typeof PlayerApiDiscoveryScreen.bridge.getSessionId === "function" ?
                    PlayerApiDiscoveryScreen.bridge.getSessionId() : null);
        }
        if (module && typeof module.setBridge === "function") {
            module.setBridge(PlayerApiDiscoveryScreen.bridge);
        }
        var probe = Svyatogor.Runtime && Svyatogor.Runtime.PlayerNativeProbe;
        if (probe && typeof probe.reset === "function") {
            probe.reset(PlayerApiDiscoveryScreen.mockMode,
                PlayerApiDiscoveryScreen.bridge &&
                typeof PlayerApiDiscoveryScreen.bridge.getSessionId === "function" ?
                    PlayerApiDiscoveryScreen.bridge.getSessionId() : null);
        }
        if (probe && typeof probe.setBridge === "function") {
            probe.setBridge(PlayerApiDiscoveryScreen.bridge);
        }
        if (!window.Svyatogor || !Svyatogor.Runtime || !Svyatogor.Runtime.init || !module) {
            PlayerApiDiscoveryScreen.setElement("pad-runtime", "RUNTIME UNAVAILABLE");
            return;
        }

        PlayerApiDiscoveryScreen.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.9.5.0-player-api-discovery",
            notifyWidgetReady: !PlayerApiDiscoveryScreen.mockMode,
            inputTarget: PlayerApiDiscoveryScreen.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false
        });
        PlayerApiDiscoveryScreen.runtime.on("input:key", PlayerApiDiscoveryScreen.onKey);
        PlayerApiDiscoveryScreen.render();
        PlayerApiDiscoveryScreen.resetScroll();
        PlayerApiDiscoveryScreen.applyScroll();
        PlayerApiDiscoveryScreen.renderScrollStatus();
        PlayerApiDiscoveryScreen.focusInput();

        if (PlayerApiDiscoveryScreen.mockMode) {
            PlayerApiDiscoveryScreen.installMockKeys();
        }
    },

    activePanelInfo: function () {
        return PlayerApiDiscoveryScreen.panels[PlayerApiDiscoveryScreen.activePanel] ||
            PlayerApiDiscoveryScreen.panels.discovery;
    },

    activeModule: function () {
        var info = PlayerApiDiscoveryScreen.activePanelInfo();

        return Svyatogor.Runtime && Svyatogor.Runtime[info.moduleKey] ?
            Svyatogor.Runtime[info.moduleKey] : null;
    },

    switchPanel: function () {
        PlayerApiDiscoveryScreen.activePanel =
            PlayerApiDiscoveryScreen.activePanel === "discovery" ? "probe" : "discovery";
        PlayerApiDiscoveryScreen.render();
        PlayerApiDiscoveryScreen.resetScroll();
        PlayerApiDiscoveryScreen.setStatus("PANEL " +
            PlayerApiDiscoveryScreen.activePanelInfo().label);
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
        var hint = document.getElementById("pad-keyhint");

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
            hint.innerHTML = "MOCK: UP/DOWN · SELECT &nbsp; YELLOW/BLUE · SCROLL &nbsp; RED · PANEL &nbsp; ENTER · INERT &nbsp; BACK · RETURN";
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
            element.innerHTML = PlayerApiDiscoveryScreen.escape(text);
        }
    },

    setStatus: function (text) {
        PlayerApiDiscoveryScreen.setElement("status", text);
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
        return PlayerApiDiscoveryScreen.escape(text).replace(/\n/g, "<br>");
    },

    statusClass: function (text) {
        var value = String(text || "");

        if (value.indexOf("BLOCKED") !== -1 || value.indexOf("FAILED") !== -1 ||
                value.indexOf("THREW") !== -1 || value.indexOf("GUARD") !== -1 ||
                value.indexOf("NO PRESENT") !== -1 ||
                value.indexOf("NO SEF") !== -1 || value.indexOf("NO CONTAINER") !== -1) {
            return "diag-no";
        }
        if (value.indexOf("CONFIRMED_ON_TV") !== -1 ||
                value.indexOf("ENUMERATED") !== -1 ||
                value.indexOf("CREATED") !== -1 ||
                value.indexOf("RETURNED") !== -1 ||
                value.indexOf("WRITTEN") !== -1 ||
                value.indexOf("SESSION") !== -1 ||
                value.indexOf("STUB_ONLY") !== -1) {
            return "diag-yes";
        }
        return "";
    },

    installMockKeys: function () {
        var self = this;
        var map = {
            "38": 38,
            "40": 40,
            "33": 33,
            "34": 34,
            "13": 13,
            "27": 46,
            "8": 8,
            "21": 21,
            "22": 22,
            "406": 406
        };

        PlayerApiDiscoveryScreen.previousDocumentHandler = document.onkeydown || null;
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

    moveSelection: function (delta) {
        var module = PlayerApiDiscoveryScreen.activeModule();

        if (!module) {
            return -1;
        }
        return module.setSelected(module.getSelected() + delta);
    },

    onKey: function (record) {
        var module = PlayerApiDiscoveryScreen.activeModule();
        var key = PlayerApiDiscoveryScreen.normalizeKeyName(record ? record.name : "");
        var code = record && typeof record.code === "number" ? record.code : 0;
        var selected;
        var pageDown;
        var pageUp;
        var direction;
        var amount;
        var now;
        var returnTarget;

        PlayerApiDiscoveryScreen.lastKeyText = key + " (" + (record ? record.code : "?") +
            ") · " + (record ? record.source : "unknown") +
            (PlayerApiDiscoveryScreen.mockMode ? " · MOCK" : "");
        PlayerApiDiscoveryScreen.setStatus("KEY " + PlayerApiDiscoveryScreen.lastKeyText);

        if (!module) {
            return;
        }

        if (key === "KEY_RED" || code === 18) {
            PlayerApiDiscoveryScreen.switchPanel();
            return;
        }

        if (key === "KEY_UP" || key === "KEY_DOWN") {
            selected = PlayerApiDiscoveryScreen.moveSelection(key === "KEY_UP" ? -1 : 1);
            PlayerApiDiscoveryScreen.renderRows();
            PlayerApiDiscoveryScreen.ensureSelectedVisible();
            PlayerApiDiscoveryScreen.setStatus("ROW " + (selected + 1) + " / " +
                module.getRowCount() + " · " + PlayerApiDiscoveryScreen.scrollStatusText());
        } else if (key === "KEY_PAGE_DOWN" || key === "PAGE_DOWN" || code === 34 ||
                   key === "KEY_BLUE" || code === 22 ||
                   key === "KEY_PAGE_UP" || key === "PAGE_UP" || code === 33 ||
                   key === "KEY_YELLOW" || code === 21 || code === 406) {
            /* The TV remote has no PAGE keys. YELLOW and BLUE give it a real
               page scroll; raw codes are accepted when TVKeyValue is incomplete. */
            pageDown = key === "KEY_PAGE_DOWN" || key === "PAGE_DOWN" || code === 34 ||
                key === "KEY_BLUE" || code === 22;
            pageUp = key === "KEY_PAGE_UP" || key === "PAGE_UP" || code === 33 ||
                key === "KEY_YELLOW" || code === 21 || code === 406;
            direction = pageDown ? 1 : -1;
            amount = PlayerApiDiscoveryScreen.scrollStep *
                PlayerApiDiscoveryScreen.pageScrollLines;
            now = new Date().getTime();
            if (pageDown === pageUp || key !== PlayerApiDiscoveryScreen.lastScrollKey ||
                    now - PlayerApiDiscoveryScreen.lastScrollTime > 70) {
                PlayerApiDiscoveryScreen.lastScrollKey = key;
                PlayerApiDiscoveryScreen.lastScrollTime = now;
                PlayerApiDiscoveryScreen.scrollBy(direction * amount);
            }
        } else if (key === "KEY_ENTER") {
            PlayerApiDiscoveryScreen.runSelected();
        } else if (key === "KEY_GREEN") {
            PlayerApiDiscoveryScreen.render();
            PlayerApiDiscoveryScreen.resetScroll();
            PlayerApiDiscoveryScreen.setStatus("DISCOVERY SCREEN REFRESHED");
        } else if (key === "KEY_RETURN") {
            returnTarget = SvyatogorNavigation.returnUrl(
                PlayerApiDiscoveryScreen.mockMode ? "index.html?mock=1" : "index.html",
                PlayerApiDiscoveryScreen.mockMode);
            PlayerApiDiscoveryScreen.setStatus("RETURN → " + returnTarget);
            window.location.href = returnTarget;
        } else if (key === "KEY_EXIT") {
            var stop = PlayerApiDiscoveryScreen.runtime && PlayerApiDiscoveryScreen.runtime.system ?
                PlayerApiDiscoveryScreen.runtime.system.requestExit() : false;
            PlayerApiDiscoveryScreen.setStatus(stop ? "EXIT REQUESTED" :
                (PlayerApiDiscoveryScreen.mockMode ? "EXIT SIMULATED · NO TV OPERATION" :
                    "EXIT UNAVAILABLE"));
        }
    },

    runSelected: function () {
        var module = PlayerApiDiscoveryScreen.activeModule();
        var selected;
        var result;

        if (!module || !PlayerApiDiscoveryScreen.runtime) {
            PlayerApiDiscoveryScreen.setStatus("DISCOVERY UNAVAILABLE");
            return;
        }
        selected = module.getSelected();
        result = module.runSelected(PlayerApiDiscoveryScreen.mockMode,
            PlayerApiDiscoveryScreen.runtime, PlayerApiDiscoveryScreen.render,
            PlayerApiDiscoveryScreen.bridge);
        PlayerApiDiscoveryScreen.ensureSelectedVisible();
        PlayerApiDiscoveryScreen.setStatus("ROW " + (selected + 1) + " · " +
            (result ? result.status : "NO RESULT") + " · " +
            PlayerApiDiscoveryScreen.scrollStatusText());
    },

    render: function () {
        PlayerApiDiscoveryScreen.renderSummary();
        PlayerApiDiscoveryScreen.renderRows();
        PlayerApiDiscoveryScreen.renderLog();
        PlayerApiDiscoveryScreen.renderScrollStatus();
    },

    renderSummary: function () {
        var module = PlayerApiDiscoveryScreen.activeModule();
        var summary = module ? module.getSummary() : null;

        PlayerApiDiscoveryScreen.setElement("pad-runtime",
            PlayerApiDiscoveryScreen.runtime ? PlayerApiDiscoveryScreen.runtime.state :
            "UNAVAILABLE");
        PlayerApiDiscoveryScreen.setElement("pad-session",
            summary ? summary.sessionId : "-");
        PlayerApiDiscoveryScreen.setElement("pad-mode",
            summary ? (summary.mockMode ? "PC MOCK · STUB ONLY" : "UE32ES6307 · TV") : "-");
        PlayerApiDiscoveryScreen.setElement("pad-bridge",
            summary && summary.bridgeSummary ? summary.bridgeSummary : "UNAVAILABLE");
        PlayerApiDiscoveryScreen.setElement("pad-last-key",
            PlayerApiDiscoveryScreen.lastKeyText);
        PlayerApiDiscoveryScreen.setElement("pad-panel",
            PlayerApiDiscoveryScreen.activePanelInfo().label);
    },

    renderRows: function () {
        var panel = PlayerApiDiscoveryScreen.activePanelInfo();
        var target = document.getElementById(panel.rowsId);
        var module = PlayerApiDiscoveryScreen.activeModule();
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
            '<th>ДЕЙСТВИЕ</th><th>СТАТУС</th><th>НАБЛЮДЕНИЕ</th>' +
            "</tr></thead><tbody>";
        for (index = 0; index < rows.length; index += 1) {
            row = rows[index];
            selectedClass = row.selected ? ' class="diag-test-row selected"' :
                ' class="diag-test-row"';
            html += "<tr" + selectedClass + "><td>" +
                PlayerApiDiscoveryScreen.escape(row.title) +
                '<div class="diag-note">' + PlayerApiDiscoveryScreen.escape(row.note) +
                "</div></td>" +
                '<td class="' + PlayerApiDiscoveryScreen.statusClass(row.status) + '">' +
                PlayerApiDiscoveryScreen.escape(row.status) + "</td>" +
                '<td><div class="diag-test-details">' +
                PlayerApiDiscoveryScreen.multiline(row.details) + "</div></td></tr>";
        }
        html += "</tbody></table>";
        target.innerHTML = html;
    },

    renderLog: function () {
        var panel = PlayerApiDiscoveryScreen.activePanelInfo();
        var target = document.getElementById(panel.logId);
        var module = PlayerApiDiscoveryScreen.activeModule();
        var lines;

        if (!target || !module) {
            return;
        }
        lines = module.getLogLines();
        target.innerHTML = '<div class="diag-test-details">' +
            PlayerApiDiscoveryScreen.multiline(lines.join("\n")) + "</div>";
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
            content.style.top = (-PlayerApiDiscoveryScreen.scrollOffset) + "px";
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
        var panel = PlayerApiDiscoveryScreen.activePanelInfo();
        var module = PlayerApiDiscoveryScreen.activeModule();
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
        rows = document.querySelectorAll("#" + panel.rowsId + " .diag-test-row");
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
            top = PlayerApiDiscoveryScreen.elementTopInContent(row, content);
            bottom = top + (row.offsetHeight || PlayerApiDiscoveryScreen.scrollStep);
        }
        visibleTop = PlayerApiDiscoveryScreen.scrollOffset;
        visibleBottom = visibleTop + viewport.clientHeight;
        if (top < visibleTop) {
            PlayerApiDiscoveryScreen.scrollBy(top - visibleTop);
        } else if (bottom > visibleBottom) {
            PlayerApiDiscoveryScreen.scrollBy(bottom - visibleBottom);
        }
        return true;
    },

    scrollBy: function (delta) {
        var maximum = PlayerApiDiscoveryScreen.maxScroll();
        var next = PlayerApiDiscoveryScreen.scrollOffset + delta;

        if (next < 0) { next = 0; }
        if (next > maximum) { next = maximum; }
        PlayerApiDiscoveryScreen.scrollOffset = next;
        PlayerApiDiscoveryScreen.applyScroll();
        PlayerApiDiscoveryScreen.renderScrollStatus();
    },

    resetScroll: function () {
        PlayerApiDiscoveryScreen.scrollOffset = 0;
        PlayerApiDiscoveryScreen.applyScroll();
    },

    scrollStatusText: function () {
        var maximum = PlayerApiDiscoveryScreen.maxScroll();
        var text;

        if (maximum === 0) {
            text = PlayerApiDiscoveryScreen.activePanelInfo().label + " · ALL CONTENT VISIBLE";
        } else {
            text = "SCROLL " + Math.round(PlayerApiDiscoveryScreen.scrollOffset) +
                " / " + maximum;
        }
        if (PlayerApiDiscoveryScreen.mockMode) {
            text += " · MOCK";
        }
        return text;
    },

    renderScrollStatus: function () {
        PlayerApiDiscoveryScreen.setStatus(PlayerApiDiscoveryScreen.scrollStatusText());
    }

};
