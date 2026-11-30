/*
 * Svyatogor TV OS - ContentsMgr Stage 0 diagnostics visual QA.
 *
 * Isolated stub-only harness. No TV widget is installed and no Samsung API is
 * contacted. The SAMSUNG-INFOLINK-SEF object is emulated by prototype methods.
 * It verifies that creation, Open and Execute happen only from separate
 * ENTER actions, that Mock Mode is synthetic, and that GetMountPath is blocked.
 */
import fs from 'fs';
import path from 'path';
import http from 'http';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'contentsmgr-probe';
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_CORE_PATH ||
    '/tmp/opencode/visual-qa-env/node_modules/playwright-core';
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const { chromium } = require(PLAYWRIGHT_PATH);

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.info': 'text/plain; charset=utf-8'
};

function serve(root) {
    return http.createServer(function (req, res) {
        const url = new URL(req.url, 'http://127.0.0.1');
        let rel = decodeURIComponent(url.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const full = path.resolve(root, '.' + rel);
        if (!full.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
        fs.readFile(full, function (err, data) {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, {'Content-Type': MIME[path.extname(full)] ||
                'application/octet-stream', 'Cache-Control': 'no-store'});
            res.end(data);
        });
    });
}

function stub() {
    return [
        '(function(){',
        'window.__cm={openCalls:[],executeCalls:[],hasMethodCalls:[]};',
        'window.Common={API:{',
        'Widget:function(){',
        'this.sendReadyEvent=function(){};this.sendExitEvent=function(){};',
        'this.sendReturnEvent=function(){};this.blockNavigation=function(){};',
        'this.putInnerHTML=function(el,html){if(el){el.innerHTML=String(html);}};',
        'this.runSearchWidget=function(){};',
        'this.getSearchWidgetListPath=function(){return "file://localhost/mtd_down/common/WidgetMgr/searchWidgetList.xml";};',
        'this.getChannelWidgetListPath=function(){return "file://localhost/mtd_down/common/WidgetMgr/channelWidgetList.xml";};',
        '},',
        'TVKeyValue:function(){this.KEY_UP=38;this.KEY_DOWN=40;this.KEY_LEFT=37;',
        'this.KEY_RIGHT=39;this.KEY_ENTER=13;this.KEY_RETURN=461;this.KEY_EXIT=0;',
        'this.KEY_GREEN=20;}',
        '}};',
        'if(typeof HTMLObjectElement!=="undefined"){',
        'Object.defineProperty(HTMLObjectElement.prototype,"Open",{configurable:true,value:function(){',
        'window.__cm.openCalls.push(Array.prototype.slice.call(arguments));return true;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Execute",{configurable:true,value:function(){',
        'window.__cm.executeCalls.push(Array.prototype.slice.call(arguments));return 3;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"HasMethod",{configurable:true,value:function(){',
        'window.__cm.hasMethodCalls.push("HasMethod");return false;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"SefClientHasMethod",{configurable:true,value:function(){',
        'window.__cm.hasMethodCalls.push("SefClientHasMethod");throw new Error("must not be called");}});',
        '}',
        '})();'
    ].join('\n');
}

(async function () {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    global.__qaServer = server;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({
        executablePath: CHROMIUM_PATH,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });
    global.__qaBrowser = browser;
    const report = {label: LABEL, consoleErrors: [], pageErrors: [], checks: []};

    function check(name, pass, observed) {
        report.checks.push({name, pass: !!pass, observed});
    }

    async function open(query) {
        const context = await browser.newContext({viewport: {width: 960, height: 540}});
        const page = await context.newPage();
        page.on('console', msg => {
            if (msg.type() === 'error') report.consoleErrors.push(msg.text());
        });
        page.on('pageerror', err => report.pageErrors.push(err.message));
        await page.route('**/Common/**', route => route.fulfill({
            status: 200, contentType: 'application/javascript', body: ''
        }));
        await page.addInitScript({content: stub()});
        await page.goto(base + '/diagnostics.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.Diagnostics && Diagnostics.runtime &&
                Diagnostics.runtime.state === 'ready' &&
                window.Svyatogor.Runtime.ContentsMgrProbe &&
                window.Svyatogor.Runtime.WidgetManagerDiagnostics;
        });
        return {context, page};
    }

    // 1. Mock Mode: rows exist, but no object, Open or Execute is reachable.
    let session = await open('?mock=1');
    report.mockBefore = await session.page.evaluate(function () {
        const rows = Svyatogor.Runtime.ContentsMgrProbe.getTests();
        return {
            mockMode: Diagnostics.mockMode,
            group: Diagnostics.probeGroup,
            count: rows.length,
            statuses: rows.map(row => row.status),
            renderedRows: document.querySelectorAll('#diag-contentsmgr-tests .diag-test-row').length,
            object: !!document.getElementById('probeContentsMgrSef'),
            calls: window.__cm
        };
    });
    check('Mock Mode lists six unrun probes and touches no SEF object',
        report.mockBefore.mockMode === true && report.mockBefore.group === 'widget-manager' &&
        report.mockBefore.count === 6 &&
        report.mockBefore.statuses.every(status => status === 'MOCK · NOT RUN') &&
        report.mockBefore.renderedRows === 6 && report.mockBefore.object === false &&
        report.mockBefore.calls.openCalls.length === 0 &&
        report.mockBefore.calls.executeCalls.length === 0,
        report.mockBefore);

    await session.page.evaluate(function () {
        Diagnostics.runtime.input.handleKey(21, {});
    });
    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.mockAfter = await session.page.evaluate(function () {
        return {
            group: Diagnostics.probeGroup,
            selected: Svyatogor.Runtime.ContentsMgrProbe.getSelected(),
            status: Svyatogor.Runtime.ContentsMgrProbe.getTests()[1].status,
            footer: document.getElementById('status').innerHTML,
            object: !!document.getElementById('probeContentsMgrSef'),
            calls: window.__cm
        };
    });
    check('Mock YELLOW + ENTER produce only synthetic results',
        report.mockAfter.group === 'contentsmgr' && report.mockAfter.selected === 1 &&
        report.mockAfter.status === 'MOCK · NOT EXECUTED' &&
        report.mockAfter.footer.indexOf('MOCK CONTENTSMGR PROBE') === 0 &&
        report.mockAfter.object === false && report.mockAfter.calls.openCalls.length === 0 &&
        report.mockAfter.calls.executeCalls.length === 0,
        report.mockAfter);
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png'), fullPage: true});
    await session.context.close();

    // 2. Device-like stub: each SEF action needs its own ENTER and correct order.
    session = await open('');
    report.realBefore = await session.page.evaluate(function () {
        const rows = Svyatogor.Runtime.ContentsMgrProbe.getTests();
        return {
            mockMode: Diagnostics.mockMode,
            group: Diagnostics.probeGroup,
            statuses: rows.map(row => row.status),
            object: !!document.getElementById('probeContentsMgrSef'),
            calls: window.__cm
        };
    });
    check('Device-like stub does not auto-create or open ContentsMgr',
        report.realBefore.mockMode === false && report.realBefore.group === 'widget-manager' &&
        report.realBefore.statuses.every(status => status === 'NOT RUN') &&
        report.realBefore.object === false &&
        report.realBefore.calls.openCalls.length === 0 &&
        report.realBefore.calls.executeCalls.length === 0,
        report.realBefore);

    await session.page.evaluate(function () {
        Diagnostics.runtime.input.handleKey(21, {});
    });
    report.group = await session.page.evaluate(function () {
        return {
            group: Diagnostics.probeGroup,
            renderedRows: document.querySelectorAll('#diag-contentsmgr-tests .diag-test-row').length
        };
    });
    check('YELLOW switches the single input router to ContentsMgr Probe',
        report.group.group === 'contentsmgr' && report.group.renderedRows === 6,
        report.group);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.created = await session.page.evaluate(function () {
        const object = document.getElementById('probeContentsMgrSef');
        return {
            status: Svyatogor.Runtime.ContentsMgrProbe.getTests()[1].status,
            object: !!object,
            openType: object ? typeof object.Open : 'none',
            executeType: object ? typeof object.Execute : 'none',
            calls: window.__cm
        };
    });
    check('First ENTER creates the dedicated SEF object but opens nothing',
        report.created.status === 'OBJECT CREATED · NOTHING OPENED' &&
        report.created.object === true && report.created.openType === 'function' &&
        report.created.executeType === 'function' &&
        report.created.calls.openCalls.length === 0 &&
        report.created.calls.executeCalls.length === 0,
        report.created);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.opened = await session.page.evaluate(function () {
        return {
            status: Svyatogor.Runtime.ContentsMgrProbe.getTests()[2].status,
            calls: window.__cm
        };
    });
    check('Second ENTER calls Open with the exact version triple only',
        report.opened.status === 'OPEN RETURNED · NO EXCEPTION' &&
        report.opened.calls.openCalls.length === 1 &&
        report.opened.calls.openCalls[0].join('|') === 'ContentsMgr|1.000|ContentsMgr' &&
        report.opened.calls.executeCalls.length === 0,
        report.opened);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.methods = await session.page.evaluate(function () {
        return {
            status: Svyatogor.Runtime.ContentsMgrProbe.getTests()[3].status,
            calls: window.__cm
        };
    });
    check('Method surface ENTER performs typeof only, no HasMethod call',
        report.methods.status === 'METHOD TYPES REPORTED · NO METHOD CALLED' &&
        report.methods.calls.hasMethodCalls.length === 0 &&
        report.methods.calls.openCalls.length === 1 &&
        report.methods.calls.executeCalls.length === 0,
        report.methods);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.deviceCount = await session.page.evaluate(function () {
        return {
            status: Svyatogor.Runtime.ContentsMgrProbe.getTests()[4].status,
            calls: window.__cm
        };
    });
    check('ENTER on GetDeviceListNum sends one command argument and no params',
        report.deviceCount.status === 'DEVICE COUNT RETURNED' &&
        report.deviceCount.calls.executeCalls.length === 1 &&
        report.deviceCount.calls.executeCalls[0].length === 1 &&
        report.deviceCount.calls.executeCalls[0][0] === 'GetDeviceListNum',
        report.deviceCount);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.mount = await session.page.evaluate(function () {
        return {
            status: Svyatogor.Runtime.ContentsMgrProbe.getTests()[5].status,
            calls: window.__cm
        };
    });
    check('GetMountPath row stays blocked without issuing any Execute',
        report.mount.status === 'BLOCKED · NO VALID IDS' &&
        report.mount.calls.executeCalls.length === 1 &&
        report.mount.calls.openCalls.length === 1,
        report.mount);

    await session.page.evaluate(function () {
        Diagnostics.runtime.input.handleKey(21, {});
    });
    report.groupBack = await session.page.evaluate(function () {
        return {
            group: Diagnostics.probeGroup,
            renderedRows: document.querySelectorAll('#diag-widget-manager-tests .diag-test-row').length,
            calls: window.__cm
        };
    });
    check('YELLOW returns to Widget Manager without touching SEF again',
        report.groupBack.group === 'widget-manager' && report.groupBack.renderedRows === 8 &&
        report.groupBack.calls.openCalls.length === 1 &&
        report.groupBack.calls.executeCalls.length === 1,
        report.groupBack);
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-real.png'), fullPage: true});
    await session.context.close();

    await browser.close();
    server.close();

    const passed = report.checks.filter(item => item.pass).length;
    report.passed = passed;
    report.total = report.checks.length;
    report.failures = report.checks.filter(item => !item.pass);
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({label: LABEL, passed, total: report.total,
        failures: report.failures, consoleErrors: report.consoleErrors,
        pageErrors: report.pageErrors}, null, 2));
    if (passed !== report.total || report.consoleErrors.length || report.pageErrors.length) {
        process.exitCode = 1;
    }
}()).catch(function (error) {
    console.error(error);
    if (global.__qaBrowser) global.__qaBrowser.close();
    if (global.__qaServer) global.__qaServer.close();
    process.exitCode = 1;
});
