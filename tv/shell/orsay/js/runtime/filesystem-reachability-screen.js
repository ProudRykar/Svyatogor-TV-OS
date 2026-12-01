/* ES5-only screen controller for read-only openFile comparison diagnostics. */
var FileSystemReachabilityScreen = {
    runtime: null, bridge: null, mockMode: false, lastKey: "NONE", offset: 0,
    onLoad: function () {
        var module = Svyatogor.Runtime.FileSystemReachability;
        FileSystemReachabilityScreen.mockMode = String(window.location.search || "").indexOf("mock=1") !== -1;
        if (FileSystemReachabilityScreen.mockMode) {
            document.body.className += " mock-mode";
            document.getElementById("mock-banner").style.display = "block";
        }
        if (Svyatogor.Runtime.DebugBridge && typeof Svyatogor.Runtime.DebugBridge.init === "function") {
            FileSystemReachabilityScreen.bridge = Svyatogor.Runtime.DebugBridge;
            try { FileSystemReachabilityScreen.bridge.init({mockMode: FileSystemReachabilityScreen.mockMode, scenario: "FILESYSTEM_REACHABILITY", appVersion: "1.13.0.0-openfile-read-diagnostics"}); } catch (error) { FileSystemReachabilityScreen.bridge = null; }
        }
        module.setBridge(FileSystemReachabilityScreen.bridge);
        FileSystemReachabilityScreen.runtime = Svyatogor.Runtime.init({appName: "Svyatogor TV OS", appVersion: "1.13.0.0-openfile-read-diagnostics", notifyWidgetReady: !FileSystemReachabilityScreen.mockMode, inputTarget: FileSystemReachabilityScreen.mockMode ? null : "remote-focus", probeSEF: false, allowSEFReads: false});
        FileSystemReachabilityScreen.runtime.on("input:key", FileSystemReachabilityScreen.onKey);
        module.run(); FileSystemReachabilityScreen.render(); FileSystemReachabilityScreen.focus();
    },
    focus: function () { var element = document.getElementById("remote-focus"); try { if (element) { element.focus(); } } catch (error) {} },
    escape: function (value) { return String(value === null || typeof value === "undefined" ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
    statusClass: function (value) { value = String(value || ""); return value === "ДОСТУПНО" || value === "ВЫЗВАНО" ? "frs-yes" : value === "ОШИБКА" || value === "НЕТ" ? "frs-no" : ""; },
    render: function () {
        var module = Svyatogor.Runtime.FileSystemReachability, rows = module.getRows(), html = [], i, row, bridge;
        bridge = module.getBridgeState();
        document.getElementById("frs-runtime").innerHTML = FileSystemReachabilityScreen.runtime ? "READY · INPUT" : "UNAVAILABLE";
        document.getElementById("frs-constructor").innerHTML = rows.length ? FileSystemReachabilityScreen.escape(rows[0].value) : "—";
        document.getElementById("frs-instance").innerHTML = rows.length > 1 ? FileSystemReachabilityScreen.escape(rows[1].value) : "—";
        document.getElementById("frs-bridge").innerHTML = bridge && bridge.enabled ? "ENABLED · " + FileSystemReachabilityScreen.escape(bridge.sessionId || "SESSION") : "DISABLED · LOCAL ONLY";
        html.push('<table class="diag-table frs-table"><thead><tr><th>ID</th><th>СТАТУС</th><th>ПРОВЕРКА</th><th>РЕЗУЛЬТАТ</th></tr></thead><tbody>');
        for (i = 0; i < rows.length; i += 1) { row = rows[i]; html.push('<tr' + (i === module.getSelected() ? ' class="focus"' : '') + '><td>' + FileSystemReachabilityScreen.escape(row.id) + '</td><td class="' + FileSystemReachabilityScreen.statusClass(row.status) + '">' + FileSystemReachabilityScreen.escape(row.status) + '</td><td>' + FileSystemReachabilityScreen.escape(row.name) + '</td><td>' + FileSystemReachabilityScreen.escape(row.value) + (row.detail ? '<div class="frs-detail">' + FileSystemReachabilityScreen.escape(row.detail) + '</div>' : '') + '</td></tr>'); }
        html.push('</tbody></table>'); document.getElementById("frs-rows").innerHTML = html.join("");
    },
    move: function (delta) { var module = Svyatogor.Runtime.FileSystemReachability; module.setSelected(module.getSelected() + delta); FileSystemReachabilityScreen.render(); },
    run: function () { Svyatogor.Runtime.FileSystemReachability.run(); FileSystemReachabilityScreen.render(); document.getElementById("status").innerHTML = "ПРОБЫ ПОВТОРЕНЫ · READ-ONLY"; },
    keyName: function (record) { var name = String(record && record.name || ""); return name.indexOf("GENERIC_DELETE") === 0 ? "KEY_RETURN" : name; },
    onKey: function (record) {
        var key = FileSystemReachabilityScreen.keyName(record), module = Svyatogor.Runtime.FileSystemReachability;
        FileSystemReachabilityScreen.lastKey = key;
        if (key === "KEY_UP") { FileSystemReachabilityScreen.move(-1); }
        else if (key === "KEY_DOWN") { FileSystemReachabilityScreen.move(1); }
        else if (key === "KEY_ENTER") { FileSystemReachabilityScreen.run(); }
        else if (key === "KEY_GREEN") { FileSystemReachabilityScreen.run(); }
        else if (key === "KEY_RETURN") { window.location.href = FileSystemReachabilityScreen.mockMode ? "index.html?mock=1" : "index.html"; }
        else if (key === "KEY_BLUE" || key === "KEY_PAGE_DOWN") { FileSystemReachabilityScreen.offset += 220; document.getElementById("frs-scroll").scrollTop = FileSystemReachabilityScreen.offset; }
        else if (key === "KEY_YELLOW" || key === "KEY_PAGE_UP") { FileSystemReachabilityScreen.offset = Math.max(0, FileSystemReachabilityScreen.offset - 220); document.getElementById("frs-scroll").scrollTop = FileSystemReachabilityScreen.offset; }
        document.getElementById("status").innerHTML = FileSystemReachabilityScreen.escape(FileSystemReachabilityScreen.lastKey) + " · READ-ONLY";
    }
};
