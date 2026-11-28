/*
 * Svyatogor TV OS - External Apps screen visual QA (isolated harness).
 *
 * The runSearchWidget() stub only counts calls. It is never invoked by the
 * real page code or by this QA script.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'external-apps';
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

const STUB = [
    'window.__runCount = 0;',
    'window.__pathCalls = [];',
    'window.__launchArgs = [];',
    'window.Common = {API:{',
    'Widget:function(){',
    'this.runSearchWidget=function(appId, extraInfo){',
    'window.__runCount++; window.__launchArgs.push([appId, extraInfo]);};',
    'this.getChannelWidgetListPath=function(){',
    'window.__pathCalls.push("channel");',
    'return "file://localhost/mtd_down/common/WidgetMgr/channelWidgetList.xml";};',
    'this.getSearchWidgetListPath=function(){',
    'window.__pathCalls.push("search"); return "";};',
    'this.sendExitEvent=function(){};',
    '},',
    'TVKeyValue:function(){this.KEY_RETURN=461;this.KEY_EXIT=0;}',
    '}};'
].join('\n');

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
    const report = {label: LABEL, consoleErrors: [], pageErrors: []};

    async function openPage(url, stub) {
        const context = await browser.newContext({viewport: {width: 960, height: 540}});
        const page = await context.newPage();
        page.on('console', msg => {
            if (msg.type() === 'error') report.consoleErrors.push(msg.text());
        });
        page.on('pageerror', err => report.pageErrors.push(err.message));
        await page.route('**/Common/**', route => route.fulfill({
            status: 200, contentType: 'application/javascript', body: ''
        }));
        if (stub) await page.addInitScript({content: STUB});
        await page.goto(base + url, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.ExternalApps && ExternalApps.runtime &&
                ExternalApps.runtime.state === 'ready' && ExternalApps.rows.length === 7;
        });
        return {context, page};
    }

    // Mock Mode: no Common API and no launch.
    let session = await openPage('/external-apps.html?mock=1&from=applications', false);
    report.mock = await session.page.evaluate(function () {
        return {
            mock: ExternalApps.mockMode,
            rows: ExternalApps.rows.length,
            focused: document.querySelectorAll('.external-row.focused').length,
            runMethod: ExternalApps.inspection.methods.runSearchWidget.status,
            channelPath: ExternalApps.inspection.paths.getChannelWidgetListPath.status,
            common: ExternalApps.inspection.widgetObjectAvailable,
            status: document.getElementById('status').innerHTML,
            appScrollWidth: document.getElementById('app').scrollWidth,
            appScrollHeight: document.getElementById('app').scrollHeight
        };
    });
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png')});
    for (let i = 0; i < 6; i++) await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    await session.page.keyboard.press('Enter');
    report.mock.execute = await session.page.evaluate(function () {
        return {
            status: document.getElementById('status').innerHTML,
            reason: ExternalApps.lastLaunchResult ? ExternalApps.lastLaunchResult.reason : null,
            called: ExternalApps.lastLaunchResult ? ExternalApps.lastLaunchResult.called : null
        };
    });
    await session.page.keyboard.press('Escape');
    await session.page.waitForURL(/section-applications\.html/);
    report.mock.returnUrl = session.page.url();
    await session.context.close();

    // Fake Common API: method detection, path reads, prepared call and blocked launch.
    session = await openPage('/external-apps.html?from=applications', true);
    report.realStub = await session.page.evaluate(function () {
        return {
            mock: ExternalApps.mockMode,
            common: ExternalApps.inspection.widgetObjectAvailable,
            runMethod: ExternalApps.inspection.methods.runSearchWidget.status,
            runPath: ExternalApps.inspection.paths.runSearchWidget.status,
            channelStatus: ExternalApps.inspection.paths.getChannelWidgetListPath.status,
            channelValue: ExternalApps.inspection.paths.getChannelWidgetListPath.value,
            searchStatus: ExternalApps.inspection.paths.getSearchWidgetListPath.status,
            runCount: window.__runCount,
            pathCalls: window.__pathCalls
        };
    });
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-stub.png')});
    for (let i = 0; i < 5; i++) await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.prepare = await session.page.evaluate(function () {
        return {
            status: document.getElementById('status').innerHTML,
            detail: document.getElementById('external-focus-detail').innerHTML,
            runCount: window.__runCount
        };
    });
    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.confirm = await session.page.evaluate(function () {
        return {
            status: document.getElementById('status').innerHTML,
            detail: document.getElementById('external-focus-detail').innerHTML,
            runCount: window.__runCount,
            lastResult: ExternalApps.lastLaunchResult || null
        };
    });
    await session.page.keyboard.press('Enter');
    report.execute = await session.page.evaluate(function () {
        return {
            status: document.getElementById('status').innerHTML,
            detail: document.getElementById('external-focus-detail').innerHTML,
            runCount: window.__runCount,
            launchArgs: window.__launchArgs,
            lastResult: ExternalApps.lastLaunchResult || null
        };
    });
    await session.context.close();

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const failures = [];
    if (!report.mock.mock || report.mock.rows !== 7 || report.mock.focused !== 1 ||
            report.mock.runMethod !== 'NOT_PROBED' || report.mock.common !== false ||
            report.mock.appScrollWidth > 960 || report.mock.appScrollHeight > 540) {
        failures.push('mock inspection failed');
    }
    if (report.mock.returnUrl.indexOf('section-applications.html') === -1) {
        failures.push('mock RETURN failed');
    }
    if (!report.mock.execute || report.mock.execute.status.indexOf('BLOCKED') === -1 ||
            report.mock.execute.reason !== 'MOCK_MODE' || report.mock.execute.called !== false) {
        failures.push('mock launch was not blocked');
    }
    if (report.realStub.mock || !report.realStub.common ||
            report.realStub.runMethod !== 'SUCCESS' || report.realStub.runPath !== 'NOT_CALLED' ||
            report.realStub.channelStatus !== 'SUCCESS' ||
            report.realStub.searchStatus !== 'EMPTY_RESULT' ||
            report.realStub.runCount !== 0 || report.realStub.pathCalls.join(',') !== 'channel,search') {
        failures.push('stub inspection failed');
    }
    if (report.prepare.status.indexOf('REQUIRES_MANUAL_APPROVAL') === -1 ||
            report.prepare.detail.indexOf('29_fullbrowser') === -1 ||
            report.prepare.runCount !== 0) {
        failures.push('prepare did not produce a safe call description');
    }
    if (report.confirm.status.indexOf('CONFIRM REQUIRED') === -1 ||
            report.confirm.runCount !== 0 || report.confirm.lastResult !== null) {
        failures.push('first ENTER did not require confirmation');
    }
    if (report.execute.status.indexOf('CALL_ACCEPTED') === -1 ||
            report.execute.runCount !== 1 ||
            report.execute.launchArgs.length !== 1 ||
            report.execute.launchArgs[0][0] !== '29_fullbrowser' ||
            report.execute.launchArgs[0][1] !== 'http://www.google.com' ||
            !report.execute.lastResult || report.execute.lastResult.called !== true) {
        failures.push('confirmed launch did not call the stub with exact arguments');
    }
    failures.push.apply(failures, report.consoleErrors.map(e => 'console: ' + e));
    failures.push.apply(failures, report.pageErrors.map(e => 'page: ' + e));

    const text = ['EXTERNAL APPS QA · ' + LABEL,
        'mock: ' + JSON.stringify(report.mock),
        'stub: ' + JSON.stringify(report.realStub),
        'prepare: ' + JSON.stringify(report.prepare),
        'confirm: ' + JSON.stringify(report.confirm),
        'execute: ' + JSON.stringify(report.execute),
        'console errors: ' + report.consoleErrors.length,
        'page errors: ' + report.pageErrors.length,
        'failures: ' + failures.length];
    failures.forEach(f => text.push('  - ' + f));
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.txt'), text.join('\n') + '\n');
    console.log(text.join('\n'));
    if (failures.length) process.exitCode = 1;
})().catch(async function (err) {
    console.error(err);
    try { if (global.__qaBrowser) await global.__qaBrowser.close(); } catch (e) {}
    try { if (global.__qaServer) await new Promise(r => global.__qaServer.close(r)); } catch (e) {}
    process.exitCode = 2;
});
