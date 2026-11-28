/*
 * Svyatogor TV OS - System Apps diagnostics QA (isolated stub harness).
 * No widget is installed and no Samsung API is contacted. All launches are
 * recorded by a local stub with exact arguments.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'system-apps';
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_CORE_PATH ||
    '/tmp/opencode/visual-qa-env/node_modules/playwright-core';
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const { chromium } = require(PLAYWRIGHT_PATH);
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
    '.js':'application/javascript; charset=utf-8','.xml':'application/xml; charset=utf-8'};

function serve(root) {
    return http.createServer(function (req, res) {
        let rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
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

function stub(base, mode) {
    const launch = mode === 'no-method' ? '' :
        'this.runSearchWidget=function(a,b){window.__runCount++;window.__launchArgs.push([a,b]);};';
    const paths = mode === 'no-method' ? '' :
        'this.getSearchWidgetListPath=function(){return "' + base + '/searchWidgetList.xml";};' +
        'this.getChannelWidgetListPath=function(){return "' + base + '/channelWidgetList.xml";};';
    return [
        'window.__runCount=0;window.__launchArgs=[];',
        'window.Common={API:{Widget:function(){' + launch + paths +
            'this.sendExitEvent=function(){};},',
        'TVKeyValue:function(){this.KEY_RETURN=461;this.KEY_EXIT=0;}}};',
        mode === 'no-method' ? '' :
            'window.CImageViewer=function(){};' +
            'window.CImageViewer.prototype={play:function(){},show:function(){},' +
            'stop:function(){},clearScreen:function(){},hide:function(){},' +
            'destroy:function(){},setFrameArea:function(){}};'
    ].join('\n');
}

(async function () {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    global.__qaServer = server;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({executablePath: CHROMIUM_PATH, headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']});
    global.__qaBrowser = browser;
    const report = {label: LABEL, consoleErrors: [], pageErrors: []};

    async function open(query, inject, mode) {
        const context = await browser.newContext({viewport: {width: 960, height: 540}});
        const page = await context.newPage();
        page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
        page.on('pageerror', e => report.pageErrors.push(e.message));
        await page.route('**/Common/**', r => r.fulfill({status: 200,
            contentType: 'application/javascript', body: ''}));
        await page.route('**/searchWidgetList.xml', r => r.fulfill({status: 200,
            contentType: 'application/xml',
            body: '<widgets><widget id="36_allshare" name="Samsung Link"/></widgets>'}));
        await page.route('**/channelWidgetList.xml', r => r.fulfill({status: 200,
            contentType: 'application/xml', body: '<widgets/>'}));
        if (inject) await page.addInitScript({content: stub(base, mode)});
        await page.goto(base + '/system-apps.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.SystemApps && SystemApps.runtime &&
                SystemApps.runtime.state === 'ready' && SystemApps.rows.length === 17;
        });
        await page.waitForFunction(function () {
            const search = SystemApps.rows.filter(function (r) { return r.id === 'xml-search'; })[0];
            return search.status !== 'WAITING' && search.status !== 'REQUESTED';
        }, {timeout: 10000});
        return {context, page};
    }

    function select(page, label) {
        return page.evaluate(function (text) {
            let i;
            for (i = 0; i < SystemApps.rows.length; i += 1) {
                if (SystemApps.rows[i].label === text) {
                    SystemApps.selectedIndex = i;
                    SystemApps.render();
                    return i;
                }
            }
            return -1;
        }, label);
    }

    function key(page, code) {
        return page.evaluate(function (value) { SystemApps.runtime.input.handleKey(value, null); }, code);
    }

    let session = await open('?from=applications', true, 'full');
    report.documented = await session.page.evaluate(function () {
        const app = document.getElementById('app');
        const rows = {};
        SystemApps.rows.forEach(function (r) { rows[r.id] = r.status; });
        return {
            mock: SystemApps.mockMode,
            rows: SystemApps.rows.length,
            first: SystemApps.rows[0].appId || SystemApps.rows[0].value,
            firstStatus: SystemApps.rows[0].status,
            statuses: rows,
            runCount: window.__runCount,
            scrollWidth: app.scrollWidth,
            scrollHeight: app.scrollHeight
        };
    });
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-documented.png')});
    await select(session.page, 'Prepare manual launch');
    await key(session.page, 13);
    report.prepare = await session.page.evaluate(function () {
        return {status: document.getElementById('status').innerHTML,
            title: document.getElementById('sys-detail-title').innerHTML,
            detail: document.getElementById('sys-detail-text').innerHTML,
            runCount: window.__runCount};
    });
    await select(session.page, 'Execute launch');
    await key(session.page, 13);
    report.confirm = await session.page.evaluate(function () {
        return {status: document.getElementById('status').innerHTML,
            confirming: SystemApps.confirmingLaunch, runCount: window.__runCount};
    });
    await key(session.page, 13);
    report.launch = await session.page.evaluate(function () {
        return {url: window.location.href,
            status: document.getElementById('status').innerHTML,
            runCount: window.__runCount, args: window.__launchArgs,
            result: SystemApps.lastLaunchResult || null};
    });
    await key(session.page, 46);
    await session.page.waitForURL(/section-applications\.html/, {timeout: 5000});
    report.return = await session.page.evaluate(function () { return window.location.href; });
    await session.context.close();

    session = await open('?from=applications', true, 'no-method');
    report.noMethod = await session.page.evaluate(function () {
        const rows = {};
        SystemApps.rows.forEach(function (r) { rows[r.id] = r.status; });
        return {mock: SystemApps.mockMode, runStatus: rows['method-run'],
            runCount: window.__runCount};
    });
    await select(session.page, 'Prepare manual launch');
    await key(session.page, 13);
    await select(session.page, 'Execute launch');
    await key(session.page, 13);
    await key(session.page, 13);
    report.noMethod.after = await session.page.evaluate(function () {
        return {status: document.getElementById('status').innerHTML,
            runCount: window.__runCount, result: SystemApps.lastLaunchResult || null};
    });
    await session.context.close();

    session = await open('?mock=1', true, 'full');
    await select(session.page, 'Prepare manual launch');
    await key(session.page, 13);
    await select(session.page, 'Execute launch');
    await key(session.page, 13);
    await key(session.page, 13);
    report.mock = await session.page.evaluate(function () {
        const rows = {};
        SystemApps.rows.forEach(function (r) { rows[r.id] = r.status; });
        return {mock: SystemApps.mockMode, native: rows['native-cimageviewer'],
            xml: rows['xml-search'], status: document.getElementById('status').innerHTML,
            runCount: window.__runCount};
    });
    await session.context.close();

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const failures = [];
    const statuses = report.documented.statuses;
    if (report.documented.mock || report.documented.rows !== 17 ||
            report.documented.first !== '29_fullbrowser' ||
            report.documented.firstStatus.indexOf('CONFIRMED') === -1 ||
            report.documented.runCount !== 0 ||
            report.documented.scrollWidth > 960 || report.documented.scrollHeight > 540 ||
            statuses['candidate-allshare-community'].indexOf('UNVERIFIED') === -1 ||
            statuses['native-cimageviewer'] !== 'PRESENT' ||
            statuses['native-cimageviewer-methods'].indexOf('7') === -1 ||
            statuses['xml-search'] !== 'SUCCESS') {
        failures.push('documented discovery page was not populated honestly');
    }
    if (report.prepare.detail.indexOf('runSearchWidget("29_fullbrowser", "http://www.google.com")') === -1 ||
            report.prepare.runCount !== 0 || report.confirm.runCount !== 0 ||
            !report.confirm.confirming || report.launch.runCount !== 1 ||
            report.launch.args.length !== 1 || report.launch.args[0][0] !== '29_fullbrowser' ||
            report.launch.args[0][1] !== 'http://www.google.com' ||
            !report.launch.result || report.launch.result.status !== 'CALL_ACCEPTED' ||
            report.launch.url.indexOf('system-apps.html') === -1) {
        failures.push('two-step manual launch did not use exact stub arguments');
    }
    if (report.return.indexOf('section-applications.html') === -1) {
        failures.push('RETURN did not restore the Applications section');
    }
    if (report.noMethod.runStatus === 'SUCCESS' || report.noMethod.after.runCount !== 0 ||
            report.noMethod.after.status.indexOf('UNSUPPORTED') === -1) {
        failures.push('missing Widget method was not handled honestly');
    }
    if (!report.mock.mock || report.mock.native !== 'NOT_PROBED' ||
            report.mock.xml !== 'NOT_PROBED' || report.mock.runCount !== 0 ||
            report.mock.status.indexOf('BLOCKED') === -1) {
        failures.push('Mock Mode touched a real API candidate');
    }
    failures.push.apply(failures, report.consoleErrors.map(e => 'console: ' + e));
    failures.push.apply(failures, report.pageErrors.map(e => 'page: ' + e));

    const text = ['SYSTEM APPS QA · ' + LABEL,
        'documented: ' + JSON.stringify(report.documented),
        'prepare: ' + JSON.stringify(report.prepare),
        'confirm: ' + JSON.stringify(report.confirm),
        'launch: ' + JSON.stringify(report.launch),
        'return: ' + report.return,
        'no-method: ' + JSON.stringify(report.noMethod),
        'mock: ' + JSON.stringify(report.mock),
        'console errors: ' + report.consoleErrors.length,
        'page errors: ' + report.pageErrors.length,
        'failures: ' + failures.length];
    failures.forEach(f => text.push('  - ' + f));
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'), JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.txt'), text.join('\n') + '\n');
    console.log(text.join('\n'));
    if (failures.length) process.exitCode = 1;
})().catch(async function (err) {
    console.error(err);
    try { if (global.__qaBrowser) await global.__qaBrowser.close(); } catch (e) {}
    try { if (global.__qaServer) await new Promise(r => global.__qaServer.close(r)); } catch (e) {}
    process.exitCode = 2;
});
