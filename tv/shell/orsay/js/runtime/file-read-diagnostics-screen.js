/*
 * Svyatogor TV OS - Orsay Runtime
 * file-read-diagnostics-screen.js - single InputManager route for the isolated
 * local-file diagnostics screen.
 *
 * ES5 only. No Player object, no playback call, no USB write and no SEF call.
 * Scrolling is manual because legacy Orsay WebKit cannot be trusted with
 * CSS overflow. Mock Mode uses the existing document bridge pattern.
 */
var FileReadDiagnosticsScreen = {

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

    onLoad: function () {
        var module = Svyatogor.Runtime && Svyatogor.Runtime.FileReadDiagnostics;

        FileReadDiagnosticsScreen.mockMode = FileReadDiagnosticsScreen.detectMockMode();
        if (FileReadDiagnosticsScreen.mockMode) {
            FileReadDiagnosticsScreen.enableMockChrome();
        }

        /* Bridge is opt-in and guarded. A missing collector never blocks the
           read-only probes, but a configured collector receives the complete
           available/unavailable object report immediately after this load. */
        if (Svyatogor.Runtime && Svyatogor.Runtime.DebugBridge &&
                typeof Svyatogor.Runtime.DebugBridge.init === "function") {
            try {
                FileReadDiagnosticsScreen.bridge = Svyatogor.Runtime.DebugBridge;
                FileReadDiagnosticsScreen.bridge.init({
                    mockMode: FileReadDiagnosticsScreen.mockMode,
                    scenario: "FILE_READ_DIAGNOSTICS",
                    appVersion: "1.11.3.0-file-read-diagnostics"
                });
            } catch (bridgeError) {
                FileReadDiagnosticsScreen.bridge = null;
            }
        }
        if (module && typeof module.setBridge === "function") {
            module.setBridge(FileReadDiagnosticsScreen.bridge);
        }
        if (!module || !window.Svyatogor || !Svyatogor.Runtime ||
                !Svyatogor.Runtime.init) {
            FileReadDiagnosticsScreen.setElement("frd-runtime", "RUNTIME UNAVAILABLE");
            return;
        }
        FileReadDiagnosticsScreen.runtime = Svyatogor.Runtime.init({
            appName: "Svyatogor TV OS",
            appVersion: "1.11.3.0-file-read-diagnostics",
            notifyWidgetReady: !FileReadDiagnosticsScreen.mockMode,
            inputTarget: FileReadDiagnosticsScreen.mockMode ? null : "remote-focus",
            probeSEF: false,
            allowSEFReads: false
        });
        FileReadDiagnosticsScreen.runtime.on("input:key", FileReadDiagnosticsScreen.onKey);
        module.run();
        FileReadDiagnosticsScreen.render();
        FileReadDiagnosticsScreen.resetScroll();
        FileReadDiagnosticsScreen.focusInput();
        if (FileReadDiagnosticsScreen.mockMode) {
            FileReadDiagnosticsScreen.installMockKeys();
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

        if (body && body.className.indexOf("mock-mode") === -1) {
            body.className = body.className ? body.className + " mock-mode" : "mock-mode";
        }
        if (version) {
            version.innerHTML = "MOCK MODE · LOCAL BROWSER ONLY";
        }
        if (banner) {
            banner.style.display = "block";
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
            element.innerHTML = FileReadDiagnosticsScreen.escape(text);
        }
    },

    setStatus: function (text) {
        FileReadDiagnosticsScreen.setElement("status", text);
    },

    escape: function (text) {
        return String(typeof text === "undefined" || text === null ? "" : text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    },

    statusClass: function (text) {
        var value = String(text || "");

        if (value.indexOf("НЕТ") !== -1 || value.indexOf("ОШИБКА") !== -1 ||
                value.indexOf("НЕТ КАНДИДАТА") !== -1) {
            return "frd-no";
        }
        if (value.indexOf("ДОСТУПНО") !== -1) {
            return "frd-yes";
        }
        if (value.indexOf("ENTER") !== -1) {
            return "frd-gate";
        }
        return "";
    },

    renderSummary: function () {
        var module = Svyatogor.Runtime.FileReadDiagnostics;
        var bridge = module && typeof module.getBridgeState === "function" ?
            module.getBridgeState() : null;

        FileReadDiagnosticsScreen.setElement("frd-runtime", FileReadDiagnosticsScreen.runtime ?
            "READY · RUNTIME INPUT" : "UNAVAILABLE");
        FileReadDiagnosticsScreen.setElement("frd-bridge", bridge && bridge.enabled ?
            "ENABLED · " + (bridge.reason || "READY") + " · SESSION " +
            (bridge.sessionId || "—") :
            "DISABLED · " + ((bridge && bridge.reason) || "LOCAL ONLY"));
        FileReadDiagnosticsScreen.setElement("frd-mode",
            FileReadDiagnosticsScreen.mockMode ? "MOCK · PC" : "TV WIDGET");
        FileReadDiagnosticsScreen.setElement("frd-count",
            String(module ? module.getRowCount() : 0));
        FileReadDiagnosticsScreen.setElement("frd-last-key",
            FileReadDiagnosticsScreen.lastKeyText);
    },

    renderRows: function () {
        var module = Svyatogor.Runtime.FileReadDiagnostics;
        var container = document.getElementById("frd-rows");
        var rows = module ? module.getRows() : [];
        var html = [];
        var selected = module ? module.getSelected() : 0;
        var index;
        var row;

        if (!container) {
            return;
        }
        html.push('<table class="diag-table frd-table"><thead><tr>' +
            '<th>ID</th><th>СТАТУС</th><th>ПРОВЕРКА</th><th>РЕЗУЛЬТАТ</th>' +
            '</tr></thead><tbody>');
        for (index = 0; index < rows.length; index += 1) {
            row = rows[index];
            html.push('<tr' + (index === selected ? ' class="focus"' : '') + '>' +
                '<td>' + FileReadDiagnosticsScreen.escape(row.id) + '</td>' +
                '<td class="' + FileReadDiagnosticsScreen.statusClass(row.status) + '">' +
                    FileReadDiagnosticsScreen.escape(row.status) + '</td>' +
                '<td>' + FileReadDiagnosticsScreen.escape(row.name) + '</td>' +
                '<td>' + FileReadDiagnosticsScreen.escape(row.value) +
                    (row.detail ? '<div class="diag-test-details">' +
                        FileReadDiagnosticsScreen.escape(row.detail) + '</div>' : '') +
                '</td></tr>');
        }
        html.push('</tbody></table>');
        container.innerHTML = html.join("");
    },

    render: function () {
        FileReadDiagnosticsScreen.renderSummary();
        FileReadDiagnosticsScreen.renderRows();
        FileReadDiagnosticsScreen.renderScrollStatus();
    },

    moveSelection: function (delta) {
        var module = Svyatogor.Runtime.FileReadDiagnostics;

        return module ? module.setSelected(module.getSelected() + delta) : -1;
    },

    runSelected: function () {
        var module = Svyatogor.Runtime.FileReadDiagnostics;
        var selected;
        var result;

        if (!module) {
            return null;
        }
        selected = module.getSelected();
        result = module.runSelected(selected);
        FileReadDiagnosticsScreen.renderRows();
        FileReadDiagnosticsScreen.ensureSelectedVisible();
        FileReadDiagnosticsScreen.setStatus(result ?
            "ROW " + (selected + 1) + " · ENTER · LOCAL XHR PROBE" :
            "ROW " + (selected + 1) + " · НЕТ ДЕЙСТВИЯ · " +
            FileReadDiagnosticsScreen.scrollStatusText());
        return result;
    },

    refresh: function () {
        var module = Svyatogor.Runtime.FileReadDiagnostics;

        if (!module) {
            return;
        }
        module.run();
        FileReadDiagnosticsScreen.render();
        FileReadDiagnosticsScreen.resetScroll();
        FileReadDiagnosticsScreen.setStatus("ПРОБЫ ПОВТОРЕНЫ · STUB_OR_LOCAL_ONLY");
    },

    onKey: function (record) {
        var key = FileReadDiagnosticsScreen.normalizeKeyName(record ? record.name : "");
        var code = record && typeof record.code === "number" ? record.code : 0;
        var returnTarget;

        FileReadDiagnosticsScreen.lastKeyText = key + " (" + (record ? record.code : "?") +
            ") · " + (record ? record.source : "unknown") +
            (FileReadDiagnosticsScreen.mockMode ? " · MOCK" : "");
        FileReadDiagnosticsScreen.renderSummary();
        if (!Svyatogor.Runtime.FileReadDiagnostics) {
            return;
        }
        if (key === "KEY_UP" || key === "KEY_DOWN") {
            FileReadDiagnosticsScreen.moveSelection(key === "KEY_UP" ? -1 : 1);
            FileReadDiagnosticsScreen.renderRows();
            FileReadDiagnosticsScreen.ensureSelectedVisible();
            FileReadDiagnosticsScreen.setStatus("ROW " +
                (Svyatogor.Runtime.FileReadDiagnostics.getSelected() + 1) + " / " +
                Svyatogor.Runtime.FileReadDiagnostics.getRowCount() + " · " +
                FileReadDiagnosticsScreen.scrollStatusText());
        } else if (key === "KEY_PAGE_DOWN" || key === "PAGE_DOWN" || code === 34 ||
                key === "KEY_BLUE" || code === 22) {
            FileReadDiagnosticsScreen.scrollBy(FileReadDiagnosticsScreen.scrollStep *
                FileReadDiagnosticsScreen.pageScrollLines);
        } else if (key === "KEY_PAGE_UP" || key === "PAGE_UP" || code === 33 ||
                key === "KEY_YELLOW" || code === 21 || code === 406) {
            FileReadDiagnosticsScreen.scrollBy(-FileReadDiagnosticsScreen.scrollStep *
                FileReadDiagnosticsScreen.pageScrollLines);
        } else if (key === "KEY_ENTER") {
            FileReadDiagnosticsScreen.runSelected();
        } else if (key === "KEY_GREEN") {
            FileReadDiagnosticsScreen.refresh();
        } else if (key === "KEY_RETURN") {
            returnTarget = SvyatogorNavigation.returnUrl(
                FileReadDiagnosticsScreen.mockMode ? "index.html?mock=1" : "index.html",
                FileReadDiagnosticsScreen.mockMode);
            FileReadDiagnosticsScreen.setStatus("RETURN → " + returnTarget);
            window.location.href = returnTarget;
        } else if (key === "KEY_EXIT") {
            var stop = FileReadDiagnosticsScreen.runtime && FileReadDiagnosticsScreen.runtime.system ?
                FileReadDiagnosticsScreen.runtime.system.requestExit() : false;
            FileReadDiagnosticsScreen.setStatus(stop ? "EXIT REQUESTED" :
                (FileReadDiagnosticsScreen.mockMode ? "EXIT SIMULATED · NO TV OPERATION" :
                    "EXIT UNAVAILABLE"));
        }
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

    installMockKeys: function () {
        var self = this;
        var map = {
            "38": 38, "40": 40, "33": 33, "34": 34, "13": 13,
            "27": 46, "8": 8, "21": 21, "22": 22, "406": 406
        };

        FileReadDiagnosticsScreen.previousDocumentHandler = document.onkeydown || null;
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

    maxScroll: function () {
        var viewport = document.getElementById("diag-scroll");
        var content = document.getElementById("diag-content");

        if (!viewport || !content) {
            return 0;
        }
        return Math.max(0, content.offsetHeight - viewport.clientHeight);
    },

    scrollBy: function (delta) {
        var next = FileReadDiagnosticsScreen.scrollOffset + delta;

        if (next < 0) {
            next = 0;
        }
        if (next > FileReadDiagnosticsScreen.maxScroll()) {
            next = FileReadDiagnosticsScreen.maxScroll();
        }
        FileReadDiagnosticsScreen.scrollOffset = next;
        FileReadDiagnosticsScreen.applyScroll();
        FileReadDiagnosticsScreen.renderScrollStatus();
    },

    applyScroll: function () {
        var content = document.getElementById("diag-content");

        if (content) {
            content.style.top = (-FileReadDiagnosticsScreen.scrollOffset) + "px";
        }
    },

    resetScroll: function () {
        FileReadDiagnosticsScreen.scrollOffset = 0;
        FileReadDiagnosticsScreen.applyScroll();
    },

    scrollStatusText: function () {
        var maximum = FileReadDiagnosticsScreen.maxScroll();

        return maximum > 0 ? "SCROLL " + Math.round(FileReadDiagnosticsScreen.scrollOffset) +
            " / " + Math.round(maximum) : "SCROLL —";
    },

    renderScrollStatus: function () {
        FileReadDiagnosticsScreen.setElement("frd-scroll",
            FileReadDiagnosticsScreen.scrollStatusText());
    },

    ensureSelectedVisible: function () {
        var container = document.getElementById("frd-rows");
        var viewport = document.getElementById("diag-scroll");
        var rows;
        var row;
        var top;
        var bottom;

        if (!container || !viewport) {
            return;
        }
        rows = container.getElementsByTagName("tr");
        row = rows[Math.min(Svyatogor.Runtime.FileReadDiagnostics.getSelected() + 1,
            rows.length - 1)];
        if (!row) {
            return;
        }
        top = row.offsetTop;
        bottom = top + (row.offsetHeight || FileReadDiagnosticsScreen.scrollStep);
        if (top < FileReadDiagnosticsScreen.scrollOffset) {
            FileReadDiagnosticsScreen.scrollBy(top - FileReadDiagnosticsScreen.scrollOffset);
        } else if (bottom > FileReadDiagnosticsScreen.scrollOffset + viewport.clientHeight) {
            FileReadDiagnosticsScreen.scrollBy(bottom -
                (FileReadDiagnosticsScreen.scrollOffset + viewport.clientHeight));
        }
    },

    shutdown: function () {
        var module = Svyatogor.Runtime && Svyatogor.Runtime.FileReadDiagnostics;

        if (module && typeof module.endBridgeSession === "function") {
            module.endBridgeSession();
        }
        if (FileReadDiagnosticsScreen.runtime &&
                typeof FileReadDiagnosticsScreen.runtime.off === "function") {
            FileReadDiagnosticsScreen.runtime.off("input:key",
                FileReadDiagnosticsScreen.onKey);
        }
        if (FileReadDiagnosticsScreen.previousDocumentHandler !== null) {
            document.onkeydown = FileReadDiagnosticsScreen.previousDocumentHandler;
        }
    }
};

window.onbeforeunload = function () {
    FileReadDiagnosticsScreen.shutdown();
};
