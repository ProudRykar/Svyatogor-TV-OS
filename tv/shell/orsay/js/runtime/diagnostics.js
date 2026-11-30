/*
 * Svyatogor TV OS - Orsay Runtime
 * diagnostics.js - read-only diagnostics screen controller.
 *
 * All checks are local/UI observations. No SEF plugin is opened, no KEY_*
 * command is sent, no SOAP Set* action and no DIAL launch is performed.
 * Diagnostics uses the single runtime input:key event. It never attaches a
 * second remote handler. In local Mock Mode ordinary keyboard keys are
 * translated into input:key records through the same InputManager.
 *
 * ES5 only.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};
var Diagnostics = {

    runtime: null,
    lastKeyText: "NONE",
    lastEventText: "NONE",
    mockMode: false,
    scrollStep: 46,
    lastScrollKey: "",
    lastScrollTime: 0,
    previousDocumentHandler: null,
    probeGroup: "widget-manager",
    mockErrors: [],
    mockEvents: [],

    onLoad: function () {
        var config;
        var scroll;

        Diagnostics.mockMode = Diagnostics.detectMockMode();
        Diagnostics.buildMockData();

        if (Diagnostics.mockMode) {
            Diagnostics.enableMockChrome();
        }
        Diagnostics.resetWidgetManagerTests();
        Diagnostics.resetContentsMgrTests();
        Diagnostics.setKeyHint();

        if (!window.Svyatogor || !Svyatogor.Runtime || !Svyatogor.Runtime.init) {
            Diagnostics.setStatus("RUNTIME UNAVAILABLE");
            Diagnostics.setElement("diag-status", "RUNTIME UNAVAILABLE");
            return;
        }

        config = {
            appName: "Svyatogor TV OS",
            appVersion: "1.9.4.0-application-runtime",
            notifyWidgetReady: !Diagnostics.mockMode,
            /* On TV the hidden input anchor receives keys. Mock Mode uses
               document.onkeydown below, so no element handler is attached. */
            inputTarget: Diagnostics.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false
        };

        Diagnostics.runtime = Svyatogor.Runtime.init(config);
        Diagnostics.runtime.on("input:key", Diagnostics.onKey);
        Diagnostics.runtime.on("runtime:error", Diagnostics.onRuntimeError);

        Diagnostics.render();
        scroll = document.getElementById("diag-scroll");
        if (scroll) {
            scroll.scrollTop = 0;
        }
        Diagnostics.renderScrollStatus();

        if (Diagnostics.mockMode) {
            Diagnostics.installMockKeys();
        }
        Diagnostics.focusInput();
    },

    detectMockMode: function () {
        var search = String(window.location.search || "");
        var hash = String(window.location.hash || "");
        var hasCommon = false;

        if (search.indexOf("mock=1") !== -1 || hash.indexOf("#mock") !== -1) {
            return true;
        }
        /* A real Orsay widget provides Common.API. Its absence in a desktop
           browser is the safe local fallback; no TV operation is possible. */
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
        var hint = document.getElementById("diag-keyhint");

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
            hint.innerHTML = "MOCK: UP/DOWN · SCROLL &nbsp; ESC · BACK &nbsp; BACKSPACE · EXIT";
        }
    },

    focusInput: function () {
        var target = document.getElementById("remote-focus");
        if (target && typeof target.focus === "function") {
            try {
                target.focus();
            } catch (error) {
                /* Hidden anchor focus is optional in Orsay WebKit. */
            }
        }
    },

    setElement: function (id, text) {
        var element = document.getElementById(id);
        if (element) {
            element.innerHTML = Diagnostics.escape(text);
        }
    },

    setStatus: function (text) {
        var status = document.getElementById("status");
        if (status) {
            status.innerHTML = Diagnostics.escape(text);
        }
    },

    setKeyHint: function () {
        var hint = document.getElementById("diag-keyhint");
        if (!hint) {
            return;
        }
        hint.innerHTML = Diagnostics.mockMode ?
            "MOCK: LEFT/RIGHT · SELECT &nbsp; YELLOW · GROUP &nbsp; ENTER · SYNTHETIC ONLY &nbsp; UP/DOWN · SCROLL" :
            "LEFT/RIGHT · SELECT PROBE &nbsp; YELLOW · GROUP &nbsp; ENTER · RUN &nbsp; UP/DOWN · SCROLL &nbsp; RETURN · BACK";
    },

    resetWidgetManagerTests: function () {
        var module = Svyatogor.Runtime.WidgetManagerDiagnostics;
        if (module && typeof module.reset === "function") {
            module.reset(Diagnostics.mockMode);
        }
    },

    resetContentsMgrTests: function () {
        var module = Svyatogor.Runtime.ContentsMgrProbe;
        if (module && typeof module.reset === "function") {
            module.reset(Diagnostics.mockMode);
        }
    },

    statusClass: function (text) {
        var value = String(text || "");
        if (value.indexOf("FAILED") !== -1 || value.indexOf("UNAVAILABLE") !== -1 ||
            value.indexOf("BLOCKED") !== -1 || value.indexOf("HTTP ") === 0) {
            return "diag-no";
        }
        if (value.indexOf("RECEIVED") !== -1 || value.indexOf("REPORTED") !== -1 ||
            value.indexOf("READ") !== -1 || value.indexOf("RETURNED") !== -1) {
            return "diag-yes";
        }
        return "";
    },

    multiline: function (text) {
        return Diagnostics.escape(text).replace(/\n/g, "<br>");
    },

    renderWidgetManagerTests: function () {
        var target = document.getElementById("diag-widget-manager-tests");
        var module = Svyatogor.Runtime.WidgetManagerDiagnostics;
        var rows;
        var html;
        var i;
        var row;
        var selectedClass;

        if (!target || !Diagnostics.runtime) {
            return;
        }
        if (!module || typeof module.getTests !== "function") {
            Diagnostics.runtime.putHTML(target,
                "<div class=\"diag-empty\">Widget Manager diagnostic module unavailable.</div>");
            return;
        }

        rows = module.getTests();
        html = "<table class=\"diag-table\"><tr><th>Probe</th><th>Status</th>" +
               "<th>Result / limitation</th></tr>";
        for (i = 0; i < rows.length; i += 1) {
            row = rows[i];
            selectedClass = row.selected ? " selected" : "";
            html += "<tr id=\"diag-wm-row-" + i + "\" class=\"diag-test-row" +
                selectedClass + "\">" +
                "<td>" + Diagnostics.escape(row.title) +
                "<br><span class=\"diag-note\">" + Diagnostics.escape(row.note) + "</span></td>" +
                "<td class=\"" + Diagnostics.statusClass(row.status) + "\">" +
                Diagnostics.escape(row.status) + "</td>" +
                "<td class=\"diag-test-details\">" + Diagnostics.multiline(row.details) +
                "</td></tr>";
        }
        html += "</table>";
        Diagnostics.runtime.putHTML(target, html);
    },

    refreshAfterWidgetManagerTest: function () {
        var module = Svyatogor.Runtime.WidgetManagerDiagnostics;
        var index = module && typeof module.getSelected === "function" ? module.getSelected() : -1;
        var status = index >= 0 && module ?
            (module.getTests()[index] ? module.getTests()[index].status : "PROBE FINISHED") :
            "PROBE FINISHED";

        Diagnostics.renderWidgetManagerTests();
        Diagnostics.setStatus(Diagnostics.mockMode ?
            "MOCK PROBE · NO TV CALL · " + status : "PROBE " + (index + 1) + " · " + status);
    },

    runWidgetManagerTest: function () {
        var module = Svyatogor.Runtime.WidgetManagerDiagnostics;

        if (!module || typeof module.run !== "function") {
            Diagnostics.setStatus("PROBE MODULE UNAVAILABLE");
            return;
        }
        module.run(module.getSelected(), Diagnostics.mockMode,
            Diagnostics.refreshAfterWidgetManagerTest);
        Diagnostics.refreshAfterWidgetManagerTest();
    },

    scrollToWidgetManagerTest: function (index) {
        var row = document.getElementById("diag-wm-row-" + index);
        var scroll = document.getElementById("diag-scroll");
        if (row && scroll && typeof row.offsetTop === "number") {
            scroll.scrollTop = Math.max(0, row.offsetTop - 90);
        }
        Diagnostics.renderScrollStatus();
    },

    renderContentsMgrFocus: function () {
        var badge = document.getElementById("diag-contentsmgr-focus");
        if (!badge) {
            return;
        }
        badge.innerHTML = Diagnostics.probeGroup === "contentsmgr" ?
            "<span class=\"diag-yes\">GROUP FOCUSED · LEFT/RIGHT · ENTER</span>" :
            "GROUP NOT FOCUSED · PRESS YELLOW";
    },

    renderContentsMgrTests: function () {
        var target = document.getElementById("diag-contentsmgr-tests");
        var module = Svyatogor.Runtime.ContentsMgrProbe;
        var rows;
        var html;
        var i;
        var row;
        var selectedClass;

        if (!target || !Diagnostics.runtime) {
            return;
        }
        if (!module || typeof module.getTests !== "function") {
            Diagnostics.runtime.putHTML(target,
                "<div class=\"diag-empty\">ContentsMgr probe module unavailable.</div>");
            return;
        }

        rows = module.getTests();
        html = "<table class=\"diag-table\"><tr><th>Probe</th><th>Status</th>" +
               "<th>Result / limitation</th></tr>";
        for (i = 0; i < rows.length; i += 1) {
            row = rows[i];
            selectedClass = row.selected ? " selected" : "";
            html += "<tr id=\"diag-cm-row-" + i + "\" class=\"diag-test-row" +
                selectedClass + "\">" +
                "<td>" + Diagnostics.escape(row.title) +
                "<br><span class=\"diag-note\">" + Diagnostics.escape(row.note) + "</span></td>" +
                "<td class=\"" + Diagnostics.statusClass(row.status) + "\">" +
                Diagnostics.escape(row.status) + "</td>" +
                "<td class=\"diag-test-details\">" + Diagnostics.multiline(row.details) +
                "</td></tr>";
        }
        html += "</table>";
        Diagnostics.runtime.putHTML(target, html);
    },

    refreshAfterContentsMgrTest: function () {
        var module = Svyatogor.Runtime.ContentsMgrProbe;
        var index = module && typeof module.getSelected === "function" ? module.getSelected() : -1;
        var status = index >= 0 && module ?
            (module.getTests()[index] ? module.getTests()[index].status : "PROBE FINISHED") :
            "PROBE FINISHED";

        Diagnostics.renderContentsMgrTests();
        Diagnostics.setStatus(Diagnostics.mockMode ?
            "MOCK CONTENTSMGR PROBE · NO TV CALL · " + status :
            "CONTENTSMGR PROBE " + (index + 1) + " · " + status);
    },

    runContentsMgrTest: function () {
        var module = Svyatogor.Runtime.ContentsMgrProbe;

        if (!module || typeof module.run !== "function") {
            Diagnostics.setStatus("PROBE MODULE UNAVAILABLE");
            return;
        }
        module.run(module.getSelected(), Diagnostics.mockMode,
            Diagnostics.refreshAfterContentsMgrTest, Diagnostics.runtime);
        Diagnostics.refreshAfterContentsMgrTest();
    },

    scrollToContentsMgrTest: function (index) {
        var row = document.getElementById("diag-cm-row-" + index);
        var scroll = document.getElementById("diag-scroll");
        if (row && scroll && typeof row.offsetTop === "number") {
            scroll.scrollTop = Math.max(0, row.offsetTop - 90);
        }
        Diagnostics.renderScrollStatus();
    },

    activeProbeModule: function () {
        return Diagnostics.probeGroup === "contentsmgr" ?
            Svyatogor.Runtime.ContentsMgrProbe : Svyatogor.Runtime.WidgetManagerDiagnostics;
    },

    switchProbeGroup: function () {
        var module;
        var index;

        Diagnostics.probeGroup = Diagnostics.probeGroup === "contentsmgr" ?
            "widget-manager" : "contentsmgr";
        Diagnostics.renderContentsMgrFocus();
        Diagnostics.render();
        module = Diagnostics.activeProbeModule();
        index = module && typeof module.getSelected === "function" ? module.getSelected() : -1;
        if (Diagnostics.probeGroup === "contentsmgr") {
            Diagnostics.scrollToContentsMgrTest(index);
        } else {
            Diagnostics.scrollToWidgetManagerTest(index);
        }
        Diagnostics.setStatus((Diagnostics.probeGroup === "contentsmgr" ?
            "CONTENTSMGR PROBE FOCUSED" : "WIDGET MANAGER PROBES FOCUSED") +
            " · ENTER RUNS SELECTED ROW");
    },

    /*
     * TVKeyValue emits names such as KEY_DOWN / KEY_UP. InputManager's generic
     * fallback emits GENERIC_DOWN / GENERIC_UP when Samsung scripts are absent.
     * Normalizing here avoids a second key listener and keeps TV behavior
     * unchanged.
     */
    normalizeKeyName: function (name) {
        var text = String(name || "");
        var suffix;

        if (text.indexOf("GENERIC_") === 0) {
            suffix = text.substring(8);
            if (suffix === "DELETE") {
                return "KEY_RETURN";
            }
            if (suffix === "BACKSPACE") {
                return "KEY_EXIT";
            }
            return "KEY_" + suffix;
        }
        return text;
    },

    installMockKeys: function () {
        var self = this;
        var map = {
            "38": 38,  /* ArrowUp    -> KEY_UP */
            "40": 40,  /* ArrowDown  -> KEY_DOWN */
            "27": 46,  /* Escape     -> KEY_RETURN (generic DELETE) */
            "8": 8,    /* Backspace  -> KEY_EXIT   (generic BACKSPACE) */
            "13": 13,  /* Enter      -> KEY_ENTER */
            "37": 37,  /* ArrowLeft  -> KEY_LEFT  */
            "39": 39,  /* ArrowRight -> KEY_RIGHT */
            "33": 38,  /* PageUp     -> KEY_UP */
            "34": 40   /* PageDown   -> KEY_DOWN */
        };

        Diagnostics.previousDocumentHandler = document.onkeydown || null;
        document.onkeydown = function (event) {
            var eventObject = event || window.event;
            var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
            var tvCode = map[String(code)] || 0;
            var previous = Diagnostics.previousDocumentHandler;

            if (!tvCode || !self.runtime || !self.runtime.input) {
                if (previous) {
                    return previous(eventObject);
                }
                return true;
            }

            if (eventObject && typeof eventObject.preventDefault === "function") {
                eventObject.preventDefault();
            } else if (eventObject) {
                eventObject.returnValue = false;
            }

            /* Exactly one emit: InputManager -> runtime input:key -> onKey. */
            self.runtime.input.handleKey(tvCode, eventObject);
            if (previous) {
                previous(eventObject);
            }
            return false;
        };
    },

    escape: function (value) {
        var text = String(typeof value === "undefined" || value === null ? "" : value);
        return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    },

    formatTime: function (time) {
        var date = new Date(typeof time === "number" ? time : new Date().getTime());
        var hours = String(date.getHours());
        var minutes = String(date.getMinutes());
        var seconds = String(date.getSeconds());

        if (hours.length < 2) {
            hours = "0" + hours;
        }
        if (minutes.length < 2) {
            minutes = "0" + minutes;
        }
        if (seconds.length < 2) {
            seconds = "0" + seconds;
        }
        return hours + ":" + minutes + ":" + seconds;
    },

    describeData: function (value) {
        var name;
        if (typeof value === "undefined" || value === null) {
            return "";
        }
        if (typeof value === "string") {
            return value;
        }
        if (value.name === "input:key" && value.data && value.data.name) {
            return value.data.name + " (" + value.data.code + ") · " +
                   (value.data.source || "unknown source");
        }
        if (typeof JSON !== "undefined" && JSON && typeof JSON.stringify === "function") {
            try {
                return JSON.stringify(value);
            } catch (error) {
                return String(value);
            }
        }
        name = String(value);
        return name;
    },

    selectActiveProbe: function (delta) {
        var module = Diagnostics.activeProbeModule();
        var index;

        if (!module || typeof module.select !== "function") {
            Diagnostics.setStatus("PROBE MODULE UNAVAILABLE");
            return -1;
        }
        index = module.select(delta);
        if (Diagnostics.probeGroup === "contentsmgr") {
            Diagnostics.renderContentsMgrTests();
            Diagnostics.scrollToContentsMgrTest(index);
        } else {
            Diagnostics.renderWidgetManagerTests();
            Diagnostics.scrollToWidgetManagerTest(index);
        }
        return index;
    },

    onKey: function (record) {
        var key = Diagnostics.normalizeKeyName(record ? record.name : "");
        var code = record && typeof record.code === "number" ? record.code : 0;
        var exitResult;
        var probeIndex;
        var now;

        Diagnostics.lastKeyText = key + " (" + (record ? record.code : "?") + ") · " +
                                  (record ? record.source : "unknown") +
                                  (Diagnostics.mockMode ? " · MOCK" : "");
        Diagnostics.renderSummary();

        if (key === "KEY_GREEN") {
            Diagnostics.render();
            Diagnostics.resetScroll();
            Diagnostics.setStatus("DIAGNOSTICS REFRESHED");
        } else if (key === "KEY_YELLOW" || code === 21 || code === 406) {
            /* T-MST10PDEUC TVKeyValue.js: KEY_YELLOW=21. Some SDK stubs use
               406. Accept both the name and the raw code so a missing or
               incomplete TVKeyValue map cannot silently swallow the key. */
            Diagnostics.switchProbeGroup();
        } else if (key === "KEY_DOWN") {
            now = new Date().getTime();
            if (key !== Diagnostics.lastScrollKey || now - Diagnostics.lastScrollTime > 70) {
                Diagnostics.lastScrollKey = key;
                Diagnostics.lastScrollTime = now;
                Diagnostics.scrollBy(Diagnostics.scrollStep);
            }
        } else if (key === "KEY_UP") {
            now = new Date().getTime();
            if (key !== Diagnostics.lastScrollKey || now - Diagnostics.lastScrollTime > 70) {
                Diagnostics.lastScrollKey = key;
                Diagnostics.lastScrollTime = now;
                Diagnostics.scrollBy(-Diagnostics.scrollStep);
            }
        } else if (key === "KEY_LEFT" || key === "KEY_RIGHT") {
            probeIndex = Diagnostics.selectActiveProbe(key === "KEY_LEFT" ? -1 : 1);
            if (probeIndex >= 0) {
                Diagnostics.setStatus("PROBE " + (probeIndex + 1) + " SELECTED · ENTER TO RUN");
            }
        } else if (key === "KEY_ENTER") {
            if (Diagnostics.probeGroup === "contentsmgr") {
                Diagnostics.runContentsMgrTest();
            } else {
                Diagnostics.runWidgetManagerTest();
            }
        } else if (key === "KEY_RETURN") {
            var returnTarget = SvyatogorNavigation.returnUrl(
                Diagnostics.mockMode ? "index.html?mock=1" : "index.html",
                Diagnostics.mockMode);
            Diagnostics.setStatus("RETURN → " + returnTarget);
            window.location.href = returnTarget;
        } else if (key === "KEY_EXIT") {
            exitResult = Diagnostics.runtime && Diagnostics.runtime.system ?
                Diagnostics.runtime.system.requestExit() : false;
            Diagnostics.setStatus(exitResult ? "EXIT REQUESTED" :
                (Diagnostics.mockMode ? "EXIT SIMULATED · NO TV OPERATION" :
                                        "EXIT UNAVAILABLE"));
        }
    },

    onRuntimeError: function (entry) {
        Diagnostics.renderErrors();
        if (entry && Diagnostics.mockMode) {
            Diagnostics.setStatus("MOCK RUNTIME ERROR · TEST DATA");
        }
    },

    maxScroll: function () {
        var scroll = document.getElementById("diag-scroll");
        if (!scroll) {
            return 0;
        }
        return Math.max(0, scroll.scrollHeight - scroll.clientHeight);
    },

    scrollBy: function (delta) {
        var scroll = document.getElementById("diag-scroll");
        var maximum;
        var next;

        if (!scroll) {
            return;
        }
        maximum = Diagnostics.maxScroll();
        next = scroll.scrollTop + delta;
        if (next < 0) {
            next = 0;
        }
        if (next > maximum) {
            next = maximum;
        }
        scroll.scrollTop = next;
        Diagnostics.renderScrollStatus();
    },

    resetScroll: function () {
        var scroll = document.getElementById("diag-scroll");
        if (scroll) {
            scroll.scrollTop = 0;
        }
        Diagnostics.renderScrollStatus();
    },

    renderScrollStatus: function () {
        var scroll = document.getElementById("diag-scroll");
        var position = scroll ? Math.round(scroll.scrollTop) : 0;
        var maximum = Diagnostics.maxScroll();
        var text;

        if (maximum === 0) {
            text = "DIAGNOSTICS · ALL CONTENT VISIBLE";
        } else {
            text = "SCROLL " + position + " / " + maximum;
        }
        if (Diagnostics.mockMode) {
            text += " · MOCK";
        }
        Diagnostics.setStatus(text);
    },

    renderSummary: function () {
        var runtime = Diagnostics.runtime;
        var versionText;

        if (!runtime) {
            return;
        }
        versionText = runtime.config.appVersion;
        if (Diagnostics.mockMode) {
            versionText += " · MOCK";
        }
        Diagnostics.setElement("diag-status", runtime.state.toUpperCase());
        Diagnostics.setElement("diag-version", versionText);
        Diagnostics.setElement("diag-last-key", Diagnostics.lastKeyText);
        Diagnostics.lastEventText = runtime.lastEvent ? runtime.lastEvent.name : "NONE";
        Diagnostics.setElement("diag-last-event", Diagnostics.lastEventText);
    },

    renderDisplay: function () {
        var target = document.getElementById("diag-display-info");
        var data;
        var html;
        var i;
        var row;

        if (!target) {
            return;
        }
        data = Diagnostics.mockMode ? Diagnostics.mockDisplayData() :
            (Svyatogor.Runtime.DisplayDiagnostics ?
                Svyatogor.Runtime.DisplayDiagnostics.collect(Diagnostics.runtime) : null);
        if (!data) {
            Diagnostics.runtime.putHTML(target, "<div class=\"diag-empty\">Display diagnostics unavailable.</div>");
            return;
        }

        html = "<table class=\"diag-table\"><tr><th>Parameter</th><th>Value</th>" +
               "<th>Source</th></tr>";
        for (i = 0; i < data.rows.length; i++) {
            row = data.rows[i];
            html += "<tr><td>" + Diagnostics.escape(row.name) + "</td>" +
                    "<td>" + Diagnostics.escape(row.value) + "</td>" +
                    "<td>" + Diagnostics.escape(row.source) + "</td></tr>";
        }
        html += "</table>" +
                "<div class=\"diag-display-summary\">" +
                "<div>VIEWPORT " + Diagnostics.escape(data.conclusions.viewport) +
                " · CSS " + Diagnostics.escape(data.conclusions.css) +
                " · RENDERED " + Diagnostics.escape(data.conclusions.rendered) + "</div>" +
                "<div>VIDEO OUT (assumed): " + Diagnostics.escape(data.conclusions.videoOutput) + "</div>" +
                "<div class=\"diag-panel-warning\">PANEL: " +
                Diagnostics.escape(data.conclusions.panel) + "</div>" +
                "</div>";
        Diagnostics.runtime.putHTML(target, html);
    },

    renderApis: function () {
        var runtime = Diagnostics.runtime;
        var table = document.getElementById("diag-api-table");
        var summary;
        var html;
        var i;
        var entry;
        var methodText;

        if (!runtime || !table) {
            return;
        }
        summary = Diagnostics.mockMode ? Diagnostics.mockApiSummary() :
            (runtime.registry ? runtime.registry.getSummary() : null);
        if (!summary) {
            runtime.putHTML(table, "<div class=\"diag-empty\">API registry unavailable.</div>");
            return;
        }

        html = "<table class=\"diag-table\"><tr><th>API</th><th>Layer</th>" +
               "<th>Available</th><th>Verified by</th><th>Methods / notes</th></tr>";

        for (i = 0; i < summary.entries.length; i++) {
            entry = summary.entries[i];
            methodText = entry.methods.join(", ");
            if (methodText.length > 180) {
                methodText = methodText.substring(0, 177) + "...";
            }
            html += "<tr><td>" + Diagnostics.escape(entry.name) + "</td>" +
                    "<td>" + Diagnostics.escape(entry.layer) + "</td>" +
                    "<td class=\"" + (entry.available ? "diag-yes" : "diag-no") + "\">" +
                    (entry.available ? "YES" : "NO") + "</td>" +
                    "<td>" + Diagnostics.escape(entry.verifiedBy) + "</td>" +
                    "<td>" + Diagnostics.escape(methodText) +
                    "<br><span class=\"diag-note\">" + Diagnostics.escape(entry.note) +
                    "</span></td></tr>";
        }
        html += "</table>";
        runtime.putHTML(table, html);
    },

    renderCapabilities: function () {
        var runtime = Diagnostics.runtime;
        var target = document.getElementById("diag-capabilities-info");
        var caps;
        var rows;
        var html;
        var i;
        var row;
        var inputCaps;
        var knownCount;
        var name;

        if (!runtime || !target) {
            return;
        }
        caps = runtime.getCapabilities();
        inputCaps = caps.input || {};
        knownCount = 0;
        for (name in inputCaps.knownKeyCodes) {
            if (Object.prototype.hasOwnProperty.call(inputCaps.knownKeyCodes, name)) {
                knownCount++;
            }
        }

        rows = [
            {name: "Runtime state", value: runtime.state, source: "runtime.getStatus()"},
            {name: "Application", value: runtime.config.appName + " " + runtime.config.appVersion,
             source: "runtime config"},
            {name: "Mock Mode", value: Diagnostics.mockMode ? "ON · TEST DATA ONLY" : "OFF",
             source: "Diagnostics.detectMockMode()"},
            {name: "API entries", value: caps.apis ? caps.apis.entries.length : 0,
             source: "registry.getSummary()"},
            {name: "Available APIs", value: caps.apis && caps.apis.available.length ?
                caps.apis.available.join(", ") : "none", source: "registry.getSummary()"},
            {name: "Input source", value: inputCaps.tvKeyValue ? "TVKeyValue" : "generic fallback",
             source: "input.getCapabilities()"},
            {name: "Input attached", value: inputCaps.attached ? "yes" : "no",
             source: "input.getCapabilities()"},
            {name: "Known key codes", value: knownCount, source: "input.getCapabilities()"},
            {name: "TV manager", value: Diagnostics.flagSummary(caps.tv), source: "tv.getCapabilities()"},
            {name: "System manager", value: Diagnostics.flagSummary(caps.system),
             source: "system.getCapabilities()"},
            {name: "Media manager", value: Diagnostics.flagSummary(caps.media),
             source: "media.getCapabilities()"},
            {name: "SEF reads", value: "disabled (probeSEF=false, allowSEFReads=false)",
             source: "diagnostics init config"}
        ];

        html = "<table class=\"diag-table\"><tr><th>Parameter</th><th>Value</th>" +
               "<th>Source</th></tr>";
        for (i = 0; i < rows.length; i++) {
            row = rows[i];
            html += "<tr><td>" + Diagnostics.escape(row.name) + "</td>" +
                    "<td>" + Diagnostics.escape(row.value) + "</td>" +
                    "<td>" + Diagnostics.escape(row.source) + "</td></tr>";
        }
        html += "</table>";
        runtime.putHTML(target, html);
    },

    flagSummary: function (object) {
        var parts = [];
        var key;

        if (!object) {
            return "unavailable";
        }
        for (key in object) {
            if (Object.prototype.hasOwnProperty.call(object, key)) {
                parts.push(key + "=" + (object[key] ? "yes" : "no"));
            }
        }
        return parts.length ? parts.join(" · ") : "no flags";
    },

    renderEvents: function () {
        var runtime = Diagnostics.runtime;
        var target = document.getElementById("diag-event-list");
        var history;
        var html;
        var i;
        var record;
        var start;
        var limit;

        if (!runtime || !target) {
            return;
        }
        history = Diagnostics.mockMode ? Diagnostics.mockEvents : runtime.eventHistory;
        limit = Math.min(12, history.length);
        start = history.length - limit;

        if (limit === 0) {
            runtime.putHTML(target, "<div class=\"diag-empty\">No runtime events recorded.</div>");
            return;
        }

        html = "<table class=\"diag-table\"><tr><th>Time</th><th>Event</th>" +
               "<th>Data</th></tr>";
        for (i = history.length - 1; i >= start; i--) {
            record = history[i];
            html += "<tr><td>" + Diagnostics.escape(Diagnostics.formatTime(record.time)) + "</td>" +
                    "<td>" + Diagnostics.escape(record.name) + "</td>" +
                    "<td>" + Diagnostics.escape(Diagnostics.describeData(record.data)) +
                    "</td></tr>";
        }
        html += "</table>";
        runtime.putHTML(target, html);
    },

    renderErrors: function () {
        var runtime = Diagnostics.runtime;
        var list = document.getElementById("diag-error-list");
        var errors;
        var html;
        var i;

        if (!runtime || !list) {
            return;
        }
        errors = Diagnostics.mockMode ? Diagnostics.mockErrors : runtime.getLog("error");
        if (!errors.length) {
            runtime.putHTML(list, "<div class=\"diag-empty\">No runtime errors recorded.</div>");
            return;
        }
        html = "";
        for (i = 0; i < errors.length; i++) {
            html += "<div class=\"diag-error\">[" +
                    Diagnostics.escape(Diagnostics.formatTime(errors[i].time)) + "] " +
                    Diagnostics.escape(errors[i].message) +
                    (errors[i].context ? " · " + Diagnostics.escape(errors[i].context) : "") +
                    "</div>";
        }
        runtime.putHTML(list, html);
    },

    render: function () {
        Diagnostics.renderSummary();
        Diagnostics.renderDisplay();
        Diagnostics.renderApis();
        Diagnostics.renderCapabilities();
        Diagnostics.renderWidgetManagerTests();
        Diagnostics.renderContentsMgrTests();
        Diagnostics.renderContentsMgrFocus();
        Diagnostics.renderEvents();
        Diagnostics.renderErrors();
        Diagnostics.renderScrollStatus();
    },

    buildMockData: function () {
        var now = new Date().getTime();

        Diagnostics.mockErrors = [
            {time: now - 4000, message: "[MOCK] Example provider failure",
             context: "TEST DATA ONLY"},
            {time: now - 2000, message: "[MOCK] Example API detection gap",
             context: "not a real TV error"}
        ];
        Diagnostics.mockEvents = [
            {time: now - 5000, name: "runtime:ready",
             data: {state: "ready", appVersion: "1.0.0-diagnostics [MOCK]"}},
            {time: now - 3000, name: "input:key",
             data: {code: 40, name: "KEY_DOWN", source: "mock-keyboard"}},
            {time: now - 1000, name: "runtime:error",
             data: {message: "[MOCK] Example runtime error"}}
        ];
    },

    mockDisplayData: function () {
        return {
            rows: [
                {name: "screen.width x screen.height", value: "[MOCK] 960 x 540",
                 source: "MOCK TEST DATA"},
                {name: "window.innerWidth x window.innerHeight", value: "[MOCK] 960 x 540",
                 source: "MOCK TEST DATA"},
                {name: "documentElement.clientWidth x clientHeight", value: "[MOCK] 960 x 540",
                 source: "MOCK TEST DATA"},
                {name: "devicePixelRatio", value: "[MOCK] 1",
                 source: "MOCK TEST DATA"},
                {name: "Root CSS size (#app)", value: "[MOCK] 960px x 540px",
                 source: "MOCK TEST DATA"},
                {name: "Root rendered size (#app)", value: "[MOCK] 960 x 540",
                 source: "MOCK TEST DATA"},
                {name: "Interface transform", value: "NONE (native 1:1)",
                 source: "MOCK TEST DATA"},
                {name: "Interface scale", value: "1.0000", source: "MOCK TEST DATA"},
                {name: "VIEWPORT RESOLUTION", value: "[MOCK] 960 x 540",
                 source: "MOCK TEST DATA"},
                {name: "PRESUMED VIDEO OUTPUT", value: "[MOCK] 960 x 540",
                 source: "MOCK TEST DATA · NOT panel proof"},
                {name: "TV model", value: "[MOCK] UE32ES6307", source: "MOCK TEST DATA"},
                {name: "Product Code", value: "[MOCK] TEST-PRODUCT", source: "MOCK TEST DATA"},
                {name: "Panel type", value: "UNAVAILABLE", source: "MOCK TEST DATA · no SEF"},
                {name: "PHYSICAL LCD PANEL RESOLUTION", value: "NOT CONFIRMED",
                 source: "MOCK TEST DATA · never inferred"}
            ],
            conclusions: {
                viewport: "[MOCK] 960 x 540",
                css: "[MOCK] 960px x 540px",
                rendered: "[MOCK] 960 x 540",
                videoOutput: "[MOCK] 960 x 540 (тестовые данные)",
                panelConfirmed: false,
                panel: "[MOCK] Физическое разрешение LCD-матрицы НЕ ПОДТВЕРЖДЕНО."
            }
        };
    },

    mockApiSummary: function () {
        return {
            entries: [
                {name: "Common.API.Widget", layer: "mock-common", available: true,
                 verifiedBy: "MOCK TEST DATA",
                 methods: ["sendReadyEvent", "sendExitEvent", "putInnerHTML"],
                 note: "Демонстрационная строка. Реальный ТВ не опрашивался."},
                {name: "Common.API.TVKeyValue", layer: "mock-common", available: true,
                 verifiedBy: "MOCK TEST DATA",
                 methods: ["KEY_UP", "KEY_DOWN", "KEY_RETURN", "KEY_EXIT"],
                 note: "Клавиши имитируются обычной клавиатурой браузера."},
                {name: "Common.API.Plugin", layer: "mock-common", available: false,
                 verifiedBy: "MOCK TEST DATA",
                 methods: ["registAllKey", "unregistAllKey"],
                 note: "Показано как недоступное для демонстрации статуса NO."},
                {name: "webapis.tv.info", layer: "mock-webapi", available: false,
                 verifiedBy: "MOCK TEST DATA",
                 methods: ["getModel", "getProduct", "getFirmware"],
                 note: "В Mock Mode реальные webapis не вызываются."},
                {name: "NNavi (SEF)", layer: "mock-sef", available: false,
                 verifiedBy: "MOCK TEST DATA",
                 methods: ["GetFirmware", "GetModel"],
                 note: "SEF Open()/Execute() в Mock Mode запрещены."}
            ]
        };
    }
};
