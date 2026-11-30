/*
 * Svyatogor TV OS - Media Source QA (isolated stub harness).
 * Verifies the guarded webapis.tv.window read/save/switch/restore flow.
 * No real TV API is contacted and no widget is installed.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'media-source';
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_CORE_PATH ||
    '/tmp/opencode/visual-qa-env/node_modules/playwright-core';
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const { chromium } = require(PLAYWRIGHT_PATH);
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
    '.js':'application/javascript; charset=utf-8'};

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

function stub(mode) {
    const ivMethods = ['setFrameArea','play','show','stop','clearScreen','hide','destroy'];
    const ivBody = ivMethods.map(function (name) {
        return name + ':function(){window.__ivCalls.push(["' + name + '"].concat(' +
            'Array.prototype.slice.call(arguments)));}';
    }).join(',');
    let source = '';
    if (mode !== 'nosource') {
        const getBody = mode === 'unknown' ? 'return -1;' :
            'window.__sourceGets++;return {type:1,number:0};';
        const setBody = mode === 'error' ? 'throw new Error("setSource blocked");' :
            'window.__sourceCalls.push([id,source]);return true;';
        source = 'window.webapis={tv:{window:{getSource:function(id){' +
            'window.__getArgs.push(id);' + getBody + '},' +
            'setSource:function(id,source){' + setBody + '}}}};';
    }
    return [
        'window.__ivCalls=[];window.__sourceCalls=[];window.__sourceGets=0;window.__getArgs=[];',
        'window.Common={API:{Widget:function(){this.sendExitEvent=function(){};},',
        'TVKeyValue:function(){this.KEY_RETURN=461;this.KEY_EXIT=0;}}};',
        source,
        'window.CImageViewer=function(){};window.CImageViewer.prototype={' + ivBody + '};'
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

    async function open(query, mode) {
        const context = await browser.newContext({viewport: {width: 960, height: 540}});
        const page = await context.newPage();
        page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
        page.on('pageerror', e => report.pageErrors.push(e.message));
        await page.route('**/Common/**', r => r.fulfill({status: 200,
            contentType: 'application/javascript', body: ''}));
        await page.addInitScript({content: stub(mode)});
        await page.goto(base + '/system-imageviewer.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.SystemImageViewer && SystemImageViewer.runtime &&
                SystemImageViewer.runtime.state === 'ready' &&
                SystemImageViewer.ACTIONS.length === 13 &&
                document.querySelectorAll('#iv-actions .iv-row').length === 13;
        });
        return {context, page};
    }

    async function act(page, label) {
        const index = await page.evaluate(function (text) {
            let i;
            for (i = 0; i < SystemImageViewer.ACTIONS.length; i += 1) {
                if (SystemImageViewer.ACTIONS[i].label === text) {
                    SystemImageViewer.selectedIndex = i;
                    SystemImageViewer.render();
                    SystemImageViewer.showFocus();
                    return i;
                }
            }
            return -1;
        }, label);
        if (index < 0) throw new Error('action not found: ' + label);
        await page.evaluate(function () {
            SystemImageViewer.runtime.input.handleKey(13, null);
        });
        return page.evaluate(function (i) {
            const action = SystemImageViewer.ACTIONS[i];
            return SystemImageViewer.results[action.id];
        }, index);
    }

    let session = await open('?from=applications', 'full');
    report.load = await session.page.evaluate(function () {
        const app = document.getElementById('app');
        return {
            gets: window.__sourceGets,
            sourceCalls: window.__sourceCalls,
            getArgs: window.__getArgs,
            api: document.getElementById('iv-source-api').innerHTML,
            restore: document.getElementById('iv-source-restore').innerHTML,
            list: document.getElementById('iv-source-list').innerHTML,
            scrollWidth: app.scrollWidth,
            scrollHeight: app.scrollHeight
        };
    });
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-load.png')});

    report.switchWarning = await session.page.evaluate(function () {
        let i;
        for (i = 0; i < SystemImageViewer.ACTIONS.length; i += 1) {
            if (SystemImageViewer.ACTIONS[i].label === 'Switch to Media') {
                SystemImageViewer.selectedIndex = i;
                SystemImageViewer.showFocus();
                return document.getElementById('iv-focus-detail').innerHTML;
            }
        }
        return '';
    });

    report.preconditions = {earlySwitch: await act(session.page, 'Switch to Media')};
    report.preconditions.calls = await session.page.evaluate(function () {
        return window.__sourceCalls;
    });

    report.read = await act(session.page, 'Read Current Source');
    report.save1 = await act(session.page, 'Save Current Source');
    report.save2 = await act(session.page, 'Save Current Source');
    report.saved = await session.page.evaluate(function () {
        return JSON.stringify(SystemImageViewer.savedSource);
    });
    report.switch = await act(session.page, 'Switch to Media');
    report.afterSwitch = await session.page.evaluate(function () {
        return {gets: window.__sourceGets, getArgs: window.__getArgs,
            sourceCalls: window.__sourceCalls};
    });

    await session.page.evaluate(function () {
        SystemImageViewer.runtime.input.handleKey(46, null);
    });
    report.exitWarning = await session.page.evaluate(function () {
        return {url: window.location.href,
            status: document.getElementById('status').innerHTML,
            detail: document.getElementById('iv-focus-detail').innerHTML,
            switched: SystemImageViewer.sourceSwitchedToMedia};
    });

    report.viewer = {};
    for (const label of ['Initialize', 'Set Frame', 'Play Image', 'Show', 'Stop',
        'Clear Screen', 'Hide', 'Destroy']) {
        report.viewer[label] = await act(session.page, label);
    }
    report.beforeRestore = await session.page.evaluate(function () {
        return {sourceCalls: window.__sourceCalls, ivCalls: window.__ivCalls};
    });
    report.restore = await act(session.page, 'Restore Previous Source');
    report.afterRestore = await session.page.evaluate(function () {
        return {sourceCalls: window.__sourceCalls, status:
            document.getElementById('status').innerHTML};
    });
    await session.page.evaluate(function () {
        SystemImageViewer.runtime.input.handleKey(46, null);
    });
    await session.page.waitForURL(/section-applications\.html/, {timeout: 5000});
    report.return = await session.page.evaluate(function () { return window.location.href; });
    await session.context.close();

    session = await open('?from=applications', 'nosource');
    report.nosource = {
        read: await act(session.page, 'Read Current Source'),
        switch: await act(session.page, 'Switch to Media'),
        api: await session.page.evaluate(function () {
            return document.getElementById('iv-source-api').innerHTML;
        }),
        restore: await session.page.evaluate(function () {
            return document.getElementById('iv-source-restore').innerHTML;
        })
    };
    await session.context.close();

    session = await open('?from=applications', 'unknown');
    report.unknown = {
        read: await act(session.page, 'Read Current Source'),
        switch: await act(session.page, 'Switch to Media'),
        calls: await session.page.evaluate(function () { return window.__sourceCalls; })
    };
    await session.context.close();

    session = await open('?from=applications', 'error');
    await act(session.page, 'Read Current Source');
    await act(session.page, 'Save Current Source');
    report.error = await act(session.page, 'Switch to Media');
    report.errorAlive = await session.page.evaluate(function () {
        return SystemImageViewer.runtime.state;
    });
    await session.context.close();

    session = await open('?mock=1', 'full');
    report.mock = {
        read: await act(session.page, 'Read Current Source'),
        switch: await act(session.page, 'Switch to Media'),
        api: await session.page.evaluate(function () {
            return document.getElementById('iv-source-api').innerHTML;
        }),
        gets: await session.page.evaluate(function () { return window.__sourceGets; }),
        calls: await session.page.evaluate(function () { return window.__sourceCalls; })
    };
    await session.context.close();

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const failures = [];
    if (report.load.gets !== 0 || report.load.sourceCalls.length !== 0 ||
            report.load.getArgs.length !== 0 || report.load.api.indexOf('PRESENT') === -1 ||
            report.load.restore.indexOf('POSSIBLE') === -1 ||
            report.load.list.indexOf('NO_ENUMERATION_API') === -1 ||
            report.load.scrollWidth > 960 || report.load.scrollHeight > 760) {
        failures.push('source API was called on load or diagnostics/layout are wrong');
    }
    if (report.switchWarning.indexOf('ENTER') === -1 ||
            report.switchWarning.indexOf('Restore Previous Source') === -1) {
        failures.push('switch warning was not shown before ENTER');
    }
    if (report.preconditions.earlySwitch.indexOf('CURRENT_SOURCE_UNKNOWN') === -1 ||
            report.preconditions.calls.length !== 0) {
        failures.push('switch was allowed without a known current source');
    }
    if (report.read.indexOf('SUCCESS') === -1 || report.save1.indexOf('SAVED') === -1 ||
            report.save2.indexOf('ALREADY_SAVED') === -1 ||
            report.saved !== '{"type":1,"number":0}' ||
            report.switch.indexOf('SUCCESS') === -1 ||
            JSON.stringify(report.afterSwitch.getArgs) !== '[0]' ||
            JSON.stringify(report.afterSwitch.sourceCalls) !==
                JSON.stringify([[0, 43], [0, {type: 1, number: 0}]]) &&
            JSON.stringify(report.afterSwitch.sourceCalls) !==
                JSON.stringify([[0, 43]])) {
        failures.push('read/save/switch sequence did not preserve source or call API exactly');
    }
    if (report.exitWarning.url.indexOf('system-imageviewer.html') === -1 ||
            report.exitWarning.status.indexOf('TV MAY REMAIN ON MEDIA') === -1 ||
            report.exitWarning.detail.indexOf('Restore Previous Source') === -1 ||
            report.exitWarning.switched !== true) {
        failures.push('exit after Media switch did not show the source warning');
    }
    if (report.beforeRestore.sourceCalls.length !== 1 ||
            report.beforeRestore.ivCalls.length !== 7 ||
            report.restore.indexOf('SUCCESS') === -1 ||
            JSON.stringify(report.afterRestore.sourceCalls) !==
                JSON.stringify([[0, 43], [0, {type: 1, number: 0}]])) {
        failures.push('restore did not happen separately after ImageViewer cleanup');
    }
    if (report.return.indexOf('section-applications.html') === -1) {
        failures.push('RETURN did not restore Applications');
    }
    if (report.nosource.read.indexOf('UNSUPPORTED') === -1 ||
            report.nosource.switch.indexOf('UNSUPPORTED') === -1 ||
            report.nosource.api.indexOf('API_ABSENT') === -1 ||
            report.nosource.restore.indexOf('IMPOSSIBLE') === -1) {
        failures.push('absent source API was not reported honestly');
    }
    if (report.unknown.read.indexOf('INVALID_SOURCE') === -1 ||
            report.unknown.switch.indexOf('CURRENT_SOURCE_UNKNOWN') === -1 ||
            report.unknown.calls.length !== 0) {
        failures.push('unknown current source did not block switching');
    }
    if (report.error.indexOf('ERROR · setSource blocked') === -1 ||
            report.errorAlive !== 'ready') {
        failures.push('source API error was not isolated');
    }
    if (report.mock.api !== 'NOT_PROBED' || report.mock.gets !== 0 ||
            report.mock.calls.length !== 0) {
        failures.push('Mock Mode called a real source API');
    }
    failures.push.apply(failures, report.consoleErrors.map(e => 'console: ' + e));
    failures.push.apply(failures, report.pageErrors.map(e => 'page: ' + e));

    const text = ['MEDIA SOURCE QA · ' + LABEL,
        'load: ' + JSON.stringify(report.load),
        'switch warning: ' + report.switchWarning,
        'preconditions: ' + JSON.stringify(report.preconditions),
        'read/save/switch: ' + JSON.stringify({read: report.read, save1: report.save1,
            save2: report.save2, saved: report.saved, switch: report.switch,
            calls: report.afterSwitch}),
        'exit warning: ' + JSON.stringify(report.exitWarning),
        'viewer: ' + JSON.stringify(report.viewer),
        'before restore: ' + JSON.stringify(report.beforeRestore),
        'after restore: ' + JSON.stringify(report.afterRestore),
        'return: ' + report.return,
        'no source API: ' + JSON.stringify(report.nosource),
        'unknown source: ' + JSON.stringify(report.unknown),
        'error: ' + JSON.stringify({status: report.error, state: report.errorAlive}),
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
