/*
 * Svyatogor TV OS - Widget Manager diagnostics visual QA.
 *
 * Isolated stub-only harness. No TV widget is installed and no Samsung API is
 * contacted. It verifies that the grouped probes do not auto-run and that
 * path/preview calls happen only from separate ENTER actions.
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
const LABEL = process.argv[2] || 'widget-manager-diagnostics';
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

function counters() {
    return [
        'window.__probe={widgetCtor:0,fsCtor:0,xhrCtor:0,pathCalls:[],launchCalls:[],xhrCalls:[]};'
    ].join('\n');
}

function realStub() {
    return counters() + [
        'window.Common={API:{',
        'Widget:function(){window.__probe.widgetCtor++;',
        'this.sendReadyEvent=function(){};this.sendExitEvent=function(){};',
        'this.sendReturnEvent=function(){};this.blockNavigation=function(){};',
        'this.putInnerHTML=function(){};',
        'this.runSearchWidget=function(a,b){window.__probe.launchCalls.push([a,b]);};',
        'this.getSearchWidgetListPath=function(){window.__probe.pathCalls.push("search");',
        'return "file://localhost/mtd_down/common/WidgetMgr/searchWidgetList.xml";};',
        'this.getChannelWidgetListPath=function(){window.__probe.pathCalls.push("channel");',
        'return "file://localhost/mtd_down/common/WidgetMgr/channelWidgetList.xml";};',
        '},',
        'TVKeyValue:function(){this.KEY_UP=38;this.KEY_DOWN=40;this.KEY_LEFT=37;',
        'this.KEY_RIGHT=39;this.KEY_ENTER=13;this.KEY_RETURN=461;this.KEY_EXIT=0;',
        'this.KEY_GREEN=405;}',
        '}};',
        'window.FileSystem=function(){window.__probe.fsCtor++;};',
        'window.XMLHttpRequest=function(){window.__probe.xhrCtor++;this.readyState=0;',
        'this.status=0;this.responseText="";',
        'this.open=function(method,url,async){window.__probe.xhrCalls.push({method:method,url:url,async:async});};',
        'this.send=function(){this.readyState=4;this.status=200;',
        'this.responseText="<list><UpdateInfo></UpdateInfo></list>";',
        'if(typeof this.onreadystatechange==="function"){this.onreadystatechange();}};};'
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

    async function open(query, initScript) {
        const context = await browser.newContext({viewport: {width: 960, height: 540}});
        const page = await context.newPage();
        page.on('console', msg => {
            if (msg.type() === 'error') report.consoleErrors.push(msg.text());
        });
        page.on('pageerror', err => report.pageErrors.push(err.message));
        await page.route('**/Common/**', route => route.fulfill({
            status: 200, contentType: 'application/javascript', body: ''
        }));
        if (initScript) await page.addInitScript({content: initScript});
        await page.goto(base + '/diagnostics.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.Diagnostics && Diagnostics.runtime &&
                Diagnostics.runtime.state === 'ready' &&
                window.Svyatogor.Runtime.WidgetManagerDiagnostics;
        });
        return {context, page};
    }

    // 1. Mock Mode lists all probes but executes none, including on load.
    let session = await open('?mock=1', counters());
    report.mockBefore = await session.page.evaluate(function () {
        const rows = Svyatogor.Runtime.WidgetManagerDiagnostics.getTests();
        return {
            mockMode: Diagnostics.mockMode,
            count: rows.length,
            statuses: rows.map(row => row.status),
            selected: Svyatogor.Runtime.WidgetManagerDiagnostics.getSelected(),
            renderedRows: document.querySelectorAll('#diag-widget-manager-tests .diag-test-row').length,
            probe: window.__probe
        };
    });
    check('Mock Mode lists 8 unrun probes and touches no TV object',
        report.mockBefore.mockMode === true && report.mockBefore.count === 8 &&
        report.mockBefore.statuses.every(status => status === 'MOCK · NOT RUN') &&
        report.mockBefore.selected === 0 && report.mockBefore.renderedRows === 8 &&
        report.mockBefore.probe.widgetCtor === 0 && report.mockBefore.probe.fsCtor === 0 &&
        report.mockBefore.probe.xhrCtor === 0, report.mockBefore);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.mockAfter = await session.page.evaluate(function () {
        return {
            selected: Svyatogor.Runtime.WidgetManagerDiagnostics.getSelected(),
            status: Svyatogor.Runtime.WidgetManagerDiagnostics.getTests()[1].status,
            footer: document.getElementById('status').innerHTML,
            probe: window.__probe
        };
    });
    check('Mock Mode selection and ENTER are synthetic only',
        report.mockAfter.selected === 1 && report.mockAfter.status === 'MOCK · NOT EXECUTED' &&
        report.mockAfter.footer.indexOf('MOCK PROBE') === 0 &&
        report.mockAfter.probe.widgetCtor === 0 && report.mockAfter.probe.fsCtor === 0 &&
        report.mockAfter.probe.xhrCtor === 0, report.mockAfter);
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png'), fullPage: true});
    await session.context.close();

    // 2. Real stub: no path call or XHR before ENTER; two ENTERs are required for preview.
    session = await open('', realStub());
    report.realBefore = await session.page.evaluate(function () {
        const rows = Svyatogor.Runtime.WidgetManagerDiagnostics.getTests();
        return {
            mockMode: Diagnostics.mockMode,
            count: rows.length,
            statuses: rows.map(row => row.status),
            probe: window.__probe
        };
    });
    check('Real stub page does not auto-run path or network probes',
        report.realBefore.mockMode === false && report.realBefore.count === 8 &&
        report.realBefore.statuses.every(status => status === 'NOT RUN') &&
        report.realBefore.probe.pathCalls.length === 0 &&
        report.realBefore.probe.launchCalls.length === 0 &&
        report.realBefore.probe.xhrCalls.length === 0, report.realBefore);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.afterPath = await session.page.evaluate(function () {
        return {
            status: Svyatogor.Runtime.WidgetManagerDiagnostics.getTests()[1].status,
            probe: window.__probe
        };
    });
    check('ENTER on path row calls only getSearchWidgetListPath()',
        report.afterPath.status === 'PATH RETURNED · CONTENT NOT READ' &&
        report.afterPath.probe.pathCalls.join(',') === 'search' &&
        report.afterPath.probe.launchCalls.length === 0 &&
        report.afterPath.probe.xhrCalls.length === 0, report.afterPath);

    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('Enter');
    report.afterPreview = await session.page.evaluate(function () {
        return {
            status: Svyatogor.Runtime.WidgetManagerDiagnostics.getTests()[3].status,
            probe: window.__probe
        };
    });
    check('Separate ENTER on preview row sends one GET and no launch',
        report.afterPreview.status === 'TEXT RECEIVED · NOT AN INVENTORY CLAIM' &&
        report.afterPreview.probe.xhrCalls.length === 1 &&
        report.afterPreview.probe.xhrCalls[0].method === 'GET' &&
        report.afterPreview.probe.launchCalls.length === 0, report.afterPreview);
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
