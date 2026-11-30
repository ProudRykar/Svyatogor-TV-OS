/*
 * Svyatogor TV OS - Orsay Runtime
 * contentsmgr-devices.js - screen controller for ContentsMgr enumeration.
 *
 * ES5 only. This controller owns no SEF logic; it only routes the single
 * runtime input:key event to ContentsMgrDeviceEnum and renders its state.
 * It never opens a plugin or calls Execute by itself, and Mock Mode stays
 * fully synthetic.
 */
var Svyatogor = window.Svyatogor || {};
Svyatogor.Runtime = Svyatogor.Runtime || {};
var ContentsMgrDevices = {

    runtime: null,
    mockMode: false,
    lastKeyText: "NONE",
    previousDocumentHandler: null,
    /* One diagnostic table row is 12px line-height + 2px vertical padding. */
    scrollStep: 16,
    pageScrollLines: 10,
    scrollOffset: 0,
    lastScrollKey: "",
    lastScrollTime: 0,

    onLoad: function () {
        var config;
        var module = Svyatogor.Runtime && Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var probe = Svyatogor.Runtime && Svyatogor.Runtime.ContentsMgrProbe;

        ContentsMgrDevices.mockMode = ContentsMgrDevices.detectMockMode();
        if (ContentsMgrDevices.mockMode) {
            ContentsMgrDevices.enableMockChrome();
        }

        if (module && typeof module.reset === "function") {
            module.reset(ContentsMgrDevices.mockMode);
        }
        if (probe && typeof probe.reset === "function") {
            probe.reset(ContentsMgrDevices.mockMode);
        }

        if (!window.Svyatogor || !Svyatogor.Runtime || !Svyatogor.Runtime.init || !module) {
            ContentsMgrDevices.setElement("cmde-runtime-state", "RUNTIME UNAVAILABLE");
            return;
        }

        config = {
            appName: "Svyatogor TV OS",
            appVersion: "1.9.4.0-contentsmgr-stage1",
            notifyWidgetReady: !ContentsMgrDevices.mockMode,
            /* The hidden input anchor receives TV keys. Mock Mode uses the
               document keydown bridge below, so no element handler is added. */
            inputTarget: ContentsMgrDevices.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false
        };

        ContentsMgrDevices.runtime = Svyatogor.Runtime.init(config);
        ContentsMgrDevices.runtime.on("input:key", ContentsMgrDevices.onKey);
        ContentsMgrDevices.render();
        ContentsMgrDevices.resetScroll();
        ContentsMgrDevices.applyScroll();
        ContentsMgrDevices.renderScrollStatus();
        ContentsMgrDevices.focusInput();

        if (ContentsMgrDevices.mockMode) {
            ContentsMgrDevices.installMockKeys();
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
        var hint = document.getElementById("cmde-keyhint");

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
            hint.innerHTML = "MOCK: LEFT/RIGHT · SELECT &nbsp; ENTER · SYNTHETIC ONLY &nbsp; UP/DOWN · 1 LINE &nbsp; PAGE UP/DOWN · MULTI-LINE";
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
            element.innerHTML = ContentsMgrDevices.escape(text);
        }
    },

    setStatus: function (text) {
        ContentsMgrDevices.setElement("status", text);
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
        return ContentsMgrDevices.escape(text).replace(/\n/g, "<br>");
    },

    statusClass: function (text) {
        var value = String(text || "");

        if (value.indexOf("STOP") === 0 || value.indexOf("FAILED") !== -1 ||
            value.indexOf("BLOCKED") !== -1 || value.indexOf("UNAVAILABLE") !== -1) {
            return "diag-no";
        }
        if (value.indexOf("RETURNED") !== -1 || value.indexOf("WRITTEN") !== -1 ||
            value.indexOf("OPENED") !== -1 || value.indexOf("MOCK") !== -1) {
            return "diag-yes";
        }
        return "";
    },

    installMockKeys: function () {
        var self = this;
        var map = {
            "38": 38,
            "40": 40,
            "27": 46,
            "8": 8,
            "13": 13,
            "37": 37,
            "39": 39,
            /* Keep PageUp/PageDown raw so InputManager can report them and the
               controller can apply the multi-line page step. */
            "33": 33,
            "34": 34
        };

        ContentsMgrDevices.previousDocumentHandler = document.onkeydown || null;
        document.onkeydown = function (event) {
            var eventObject = event || window.event;
            var code = eventObject ? (eventObject.keyCode || eventObject.which || 0) : 0;
            var tvCode = map[String(code)] || 0;
            var previous = ContentsMgrDevices.previousDocumentHandler;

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

    onKey: function (record) {
        var module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var key = ContentsMgrDevices.normalizeKeyName(record ? record.name : "");
        var code = record && typeof record.code === "number" ? record.code : 0;
        var selected;
        var stop;
        var now;
        var pageDown;
        var pageUp;
        var direction;
        var amount;

        ContentsMgrDevices.lastKeyText = key + " (" + (record ? record.code : "?") + ") · " +
            (record ? record.source : "unknown") + (ContentsMgrDevices.mockMode ? " · MOCK" : "");
        ContentsMgrDevices.setStatus("KEY " + ContentsMgrDevices.lastKeyText);

        if (key === "KEY_GREEN") {
            ContentsMgrDevices.render();
            ContentsMgrDevices.resetScroll();
            ContentsMgrDevices.setStatus("ENUMERATION SCREEN REFRESHED");
        } else if (key === "KEY_LEFT" || key === "KEY_RIGHT") {
            if (!module) {
                return;
            }
            selected = module.select(key === "KEY_LEFT" ? -1 : 1);
            ContentsMgrDevices.renderStages();
            ContentsMgrDevices.setStatus("STAGE " + (selected + 1) + " SELECTED · ENTER TO RUN");
        } else if (key === "KEY_ENTER") {
            ContentsMgrDevices.runSelected();
        } else if (key === "KEY_DOWN" || key === "KEY_UP" ||
                   key === "KEY_PAGE_DOWN" || key === "PAGE_DOWN" || code === 34 ||
                   key === "KEY_PAGE_UP" || key === "PAGE_UP" || code === 33) {
            /* One line for UP/DOWN; several lines for PAGE UP/PAGE DOWN when the
               input layer supplies those names or raw PC key codes 33/34. */
            pageDown = key === "KEY_PAGE_DOWN" || key === "PAGE_DOWN" || code === 34;
            pageUp = key === "KEY_PAGE_UP" || key === "PAGE_UP" || code === 33;
            direction = (key === "KEY_DOWN" || pageDown) ? 1 : -1;
            amount = (pageDown || pageUp) ?
                ContentsMgrDevices.scrollStep * ContentsMgrDevices.pageScrollLines :
                ContentsMgrDevices.scrollStep;
            now = new Date().getTime();
            if (key !== ContentsMgrDevices.lastScrollKey ||
                now - ContentsMgrDevices.lastScrollTime > 70) {
                ContentsMgrDevices.lastScrollKey = key;
                ContentsMgrDevices.lastScrollTime = now;
                ContentsMgrDevices.scrollBy(direction * amount);
            }
        } else if (key === "KEY_RETURN") {
            var returnTarget = SvyatogorNavigation.returnUrl(
                ContentsMgrDevices.mockMode ? "index.html?mock=1" : "index.html",
                ContentsMgrDevices.mockMode);
            ContentsMgrDevices.setStatus("RETURN → " + returnTarget);
            window.location.href = returnTarget;
        } else if (key === "KEY_EXIT") {
            stop = ContentsMgrDevices.runtime && ContentsMgrDevices.runtime.system ?
                ContentsMgrDevices.runtime.system.requestExit() : false;
            ContentsMgrDevices.setStatus(stop ? "EXIT REQUESTED" :
                (ContentsMgrDevices.mockMode ? "EXIT SIMULATED · NO TV OPERATION" : "EXIT UNAVAILABLE"));
        }
    },

    runSelected: function () {
        var module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var selected;
        var result;

        if (!module || !ContentsMgrDevices.runtime) {
            ContentsMgrDevices.setStatus("ENUMERATION UNAVAILABLE");
            return;
        }
        selected = module.getSelected();
        result = module.run(selected, ContentsMgrDevices.mockMode, ContentsMgrDevices.render,
            ContentsMgrDevices.runtime);
        if (!ContentsMgrDevices.mockMode && result && ContentsMgrDevices.runtime.log) {
            ContentsMgrDevices.runtime.log("info",
                "STAGE " + (selected + 1) + " · " + result.status + "\n" + result.details,
                "ContentsMgrDeviceEnum");
        }
        ContentsMgrDevices.setStatus("STAGE " + (selected + 1) + " · " +
            (result ? result.status : "NO RESULT"));
    },

    render: function () {
        ContentsMgrDevices.renderSummary();
        ContentsMgrDevices.renderStages();
        ContentsMgrDevices.renderDevices();
        ContentsMgrDevices.renderPartitions();
        ContentsMgrDevices.renderLog();
    },

    renderSummary: function () {
        var module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var runtime = ContentsMgrDevices.runtime;
        var stateText = runtime ? runtime.state : "UNAVAILABLE";
        var count = module && typeof module.getDeviceCount === "function" ?
            module.getDeviceCount() : null;

        ContentsMgrDevices.setElement("cmde-runtime-state", stateText);
        ContentsMgrDevices.setElement("cmde-device-count",
            count === null ? "-" : String(count));
        ContentsMgrDevices.setElement("cmde-last-key", ContentsMgrDevices.lastKeyText);
        ContentsMgrDevices.setElement("cmde-halted", module && module.isHalted ?
            (module.isHalted() || "NO") : "NO");
    },

    renderStages: function () {
        var target = document.getElementById("cmde-stages");
        var module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var rows;
        var html;
        var index;
        var row;
        var selectedClass;

        if (!target || !module) {
            return;
        }
        rows = module.getStages();
        html = '<table class="diag-table"><thead><tr>' +
            '<th>СТАДИЯ</th><th>СТАТУС</th><th>ДЕТАЛИ</th></tr></thead><tbody>';
        for (index = 0; index < rows.length; index += 1) {
            row = rows[index];
            selectedClass = row.selected ? ' class="diag-test-row selected"' :
                ' class="diag-test-row"';
            html += "<tr" + selectedClass + "><td>" + ContentsMgrDevices.escape(row.title) +
                '<div class="diag-note">' + ContentsMgrDevices.escape(row.note) + "</div></td>" +
                '<td class="' + ContentsMgrDevices.statusClass(row.status) + '">' +
                ContentsMgrDevices.escape(row.status) + "</td>" +
                '<td><div class="diag-test-details">' +
                ContentsMgrDevices.multiline(row.details) + "</div></td></tr>";
        }
        html += "</tbody></table>";
        target.innerHTML = html;
    },

    renderDevices: function () {
        var target = document.getElementById("cmde-devices");
        var module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var devices;
        var html;
        var index;
        var device;

        if (!target || !module) {
            return;
        }
        devices = module.getDevices();
        if (!devices.length) {
            target.innerHTML = '<div class="diag-empty">NO DEVICE ROWS · RUN STAGES 02-05 TO COLLECT DATA</div>';
            return;
        }
        html = '<table class="diag-table"><thead><tr>' +
            "<th>INDEX</th><th>DEVICE KEY</th><th>NAME</th><th>PARTITIONS</th></tr></thead><tbody>";
        for (index = 0; index < devices.length; index += 1) {
            device = devices[index];
            html += "<tr><td>" + device.index + "</td><td>" + device.key + "</td><td>" +
                ContentsMgrDevices.escape(device.name) + "</td><td>" +
                (device.partitionCount === null ? "-" : device.partitionCount) + "</td></tr>";
        }
        html += "</tbody></table>";
        target.innerHTML = html;
    },

    renderPartitions: function () {
        var target = document.getElementById("cmde-partitions");
        var module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var devices;
        var html;
        var deviceIndex;
        var partitionIndex;
        var device;
        var part;

        if (!target || !module) {
            return;
        }
        devices = module.getDevices();
        target.innerHTML = "";
        for (deviceIndex = 0; deviceIndex < devices.length; deviceIndex += 1) {
            if (devices[deviceIndex].partitions.length) {
                html = '<table class="diag-table"><thead><tr>' +
                    "<th>DEV IDX</th><th>PART IDX</th><th>PART KEY</th><th>VENDOR</th>" +
                    "<th>TYPE</th><th>FS</th><th>TOTAL RAW</th><th>AVAIL RAW</th><th>MOUNT</th>" +
                    "</tr></thead><tbody>";
                for (partitionIndex = 0;
                     partitionIndex < devices[deviceIndex].partitions.length;
                     partitionIndex += 1) {
                    part = devices[deviceIndex].partitions[partitionIndex];
                    html += "<tr><td>" + devices[deviceIndex].index + "</td><td>" + part.index +
                        "</td><td>" + part.key + "</td><td>" +
                        ContentsMgrDevices.escape(part.vendor === null ? "-" : part.vendor) +
                        "</td><td>" + (part.type === null ? "-" : part.type) + "</td><td>" +
                        (part.fileSystem === null ? "-" : part.fileSystem) + "</td><td>" +
                        ContentsMgrDevices.escape(part.totalRaw === null ? "-" : part.totalRaw) +
                        "</td><td>" +
                        ContentsMgrDevices.escape(part.availRaw === null ? "-" : part.availRaw) +
                        "</td><td>" +
                        ContentsMgrDevices.escape(part.mountPath === null ? "-" : part.mountPath) +
                        "</td></tr>";
                }
                html += "</tbody></table>";
                target.innerHTML += '<div class="diag-note">DEVICE INDEX ' +
                    devices[deviceIndex].index + "</div>" + html;
            }
        }
        if (!target.innerHTML) {
            target.innerHTML = '<div class="diag-empty">NO PARTITION ROWS · RUN STAGES 06-08 TO COLLECT DATA</div>';
        }
    },

    renderLog: function () {
        var target = document.getElementById("cmde-log");
        var module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
        var lines;

        if (!target || !module) {
            return;
        }
        lines = module.getLogLines();
        target.innerHTML = '<div class="diag-test-details">' +
            ContentsMgrDevices.multiline(lines.join("\n")) + "</div>";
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

        /* Relative top is used instead of scrollTop: old Orsay WebKit does not
           reliably implement overflow scrolling on this widget canvas. */
        if (content) {
            content.style.top = (-ContentsMgrDevices.scrollOffset) + "px";
        }
    },

    scrollBy: function (delta) {
        var maximum = ContentsMgrDevices.maxScroll();
        var next = ContentsMgrDevices.scrollOffset + delta;

        if (next < 0) {
            next = 0;
        }
        if (next > maximum) {
            next = maximum;
        }
        ContentsMgrDevices.scrollOffset = next;
        ContentsMgrDevices.applyScroll();
        ContentsMgrDevices.renderScrollStatus();
    },

    resetScroll: function () {
        ContentsMgrDevices.scrollOffset = 0;
        ContentsMgrDevices.applyScroll();
    },

    renderScrollStatus: function () {
        var maximum = ContentsMgrDevices.maxScroll();
        var text;

        if (maximum === 0) {
            text = "ENUMERATION · ALL CONTENT VISIBLE";
        } else {
            text = "SCROLL " + Math.round(ContentsMgrDevices.scrollOffset) + " / " + maximum;
        }
        if (ContentsMgrDevices.mockMode) {
            text += " · MOCK";
        }
        ContentsMgrDevices.setStatus(text);
    }

};
