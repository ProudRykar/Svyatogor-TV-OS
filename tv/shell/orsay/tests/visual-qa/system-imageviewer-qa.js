/*
 * Svyatogor TV OS - CImageViewer functional QA (isolated stub harness).
 * No widget is installed and no TV API is contacted. Every stubbed call is
 * recorded with exact method name and arguments.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'imageviewer';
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
    const methods = mode === 'missing' ? ['play'] :
        ['setFrameArea','play','show','stop','clearScreen','hide','destroy'];
    const body = methods.map(function (name) {
        return name + ':function(){window.__calls.push(["' + name + '"].concat(' +
            'Array.prototype.slice.call(arguments)));}';
    }).join(',');
    const constructor = mode === 'absent' ? '' :
        'window.CImageViewer=function(){window.__created++;};' +
        'window.CImageViewer.prototype={' + body + '};';
    const source = mode === 'nosource' ? '' :
        'window.__sourceCalls=[];window.__sourceGets=0;' +
        'window.webapis={tv:{window:{getSource:function(){window.__sourceGets++;' +
        'return {type:1,number:0};},setSource:function(id,source){' +
        'window.__sourceCalls.push([id,source]);return true;}}}};';
    return [
        'window.__created=0;window.__calls=[];window.__sourceCalls=[];window.__sourceGets=0;',
        'window.Common={API:{Widget:function(){this.sendExitEvent=function(){};},',
        'TVKeyValue:function(){this.KEY_RETURN=461;this.KEY_EXIT=0;}}};',
        source,
        constructor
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
        if (mode) await page.addInitScript({content: stub(mode)});
        await page.goto(base + '/system-imageviewer.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.SystemImageViewer && SystemImageViewer.runtime &&
                SystemImageViewer.runtime.state === 'ready' &&
                SystemImageViewer.ACTIONS.length === 13 &&
                document.querySelectorAll('#iv-actions .iv-row').length === 13;
        });
        return {context, page};
    }

    function select(page, label) {
        return page.evaluate(function (text) {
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
    }

    function key(page, code) {
        return page.evaluate(function (value) {
            SystemImageViewer.runtime.input.handleKey(value, null);
        }, code);
    }

    let session = await open('?from=applications', 'full');
    report.load = await session.page.evaluate(function () {
        const app = document.getElementById('app');
        return {
            mock: SystemImageViewer.mockMode,
            constructor: SystemImageViewer.results.constructor,
            initialize: SystemImageViewer.results.initialize,
            frame: SystemImageViewer.results.setFrameArea,
            created: window.__created,
            calls: window.__calls,
            sourceCalls: window.__sourceCalls,
            sourceGets: window.__sourceGets,
            sourceApi: SystemImageViewer.results['source-read'],
            scrollWidth: app.scrollWidth,
            scrollHeight: app.scrollHeight
        };
    });
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-load.png')});

    await select(session.page, 'Play Image');
    report.warning = await session.page.evaluate(function () {
        return document.getElementById('iv-focus-detail').innerHTML;
    });

    await select(session.page, 'Set Frame');
    await key(session.page, 13);
    report.beforeInit = await session.page.evaluate(function () {
        return {status: SystemImageViewer.results.setFrameArea, calls: window.__calls};
    });

    const order = ['Initialize', 'Set Frame', 'Play Image', 'Show', 'Stop',
        'Clear Screen', 'Hide', 'Destroy'];
    report.actionStatuses = {};
    for (const label of order) {
        await select(session.page, label);
        await key(session.page, 13);
        report.actionStatuses[label] = await session.page.evaluate(function (text) {
            let i;
            for (i = 0; i < SystemImageViewer.ACTIONS.length; i += 1) {
                if (SystemImageViewer.ACTIONS[i].label === text) {
                    return SystemImageViewer.results[SystemImageViewer.ACTIONS[i].id];
                }
            }
            return '';
        }, label);
    }
    report.sequence = await session.page.evaluate(function () {
        return {
            created: window.__created,
            calls: window.__calls,
            instance: !!SystemImageViewer.instance,
            statuses: SystemImageViewer.results,
            status: document.getElementById('status').innerHTML
        };
    });
    await key(session.page, 46);
    await session.page.waitForURL(/section-applications\.html/, {timeout: 5000});
    report.return = await session.page.evaluate(function () { return window.location.href; });
    await session.context.close();

    session = await open('?from=applications', 'absent');
    report.absent = await session.page.evaluate(function () {
        return {constructor: SystemImageViewer.results.constructor,
            initialize: SystemImageViewer.results.initialize,
            frame: SystemImageViewer.results.setFrameArea,
            created: window.__created};
    });
    await select(session.page, 'Initialize');
    await key(session.page, 13);
    report.absent.after = await session.page.evaluate(function () {
        return {status: document.getElementById('status').innerHTML, created: window.__created};
    });
    await session.context.close();

    session = await open('?from=applications', 'missing');
    await select(session.page, 'Set Frame');
    await key(session.page, 13);
    report.missingMethod = await session.page.evaluate(function () {
        return {frame: SystemImageViewer.results.setFrameArea,
            presence: document.getElementById('iv-focus-detail').innerHTML,
            calls: window.__calls};
    });
    await session.context.close();

    session = await open('?mock=1', 'full');
    await select(session.page, 'Initialize');
    await key(session.page, 13);
    await select(session.page, 'Play Image');
    await key(session.page, 13);
    report.mock = await session.page.evaluate(function () {
        return {mock: SystemImageViewer.mockMode,
            constructor: SystemImageViewer.results.constructor,
            created: window.__created, calls: window.__calls,
            status: document.getElementById('status').innerHTML};
    });
    await session.context.close();

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const failures = [];
    if (report.load.mock || report.load.created !== 0 || report.load.calls.length !== 0 ||
            report.load.sourceCalls.length !== 0 || report.load.sourceGets !== 0 ||
            report.load.constructor.indexOf('SUCCESS') === -1 ||
            report.load.initialize !== 'NOT_TESTED' || report.load.frame !== 'NOT_TESTED' ||
            report.load.scrollWidth > 960 || report.load.scrollHeight > 760) {
        failures.push('TV API was called during page load or layout overflowed');
    }
    if (report.warning.indexOf('MEDIA') === -1 || report.warning.indexOf('SOURCE') === -1) {
        failures.push('media source warning was not shown before Play Image');
    }
    if (report.beforeInit.status !== 'NOT_INITIALIZED' || report.beforeInit.calls.length !== 0) {
        failures.push('method call before Initialize was not blocked');
    }
    const expected = [
        ['setFrameArea', 0, 0, 960, 540],
        ['play', '$WIDGET/assets/imageviewer-test.jpg', 960, 540],
        ['show'], ['stop'], ['clearScreen'], ['hide'], ['destroy']
    ];
    if (report.sequence.created !== 1 || report.sequence.instance ||
            JSON.stringify(report.sequence.calls) !== JSON.stringify(expected) ||
            report.actionStatuses['Play Image'].indexOf('VISUAL CHECK REQUIRED') === -1 ||
            report.actionStatuses['Show'].indexOf('VISUAL CHECK REQUIRED') === -1 ||
            report.actionStatuses.Destroy !== 'SUCCESS') {
        failures.push('manual action sequence did not call documented methods exactly');
    }
    if (report.return.indexOf('section-applications.html') === -1) {
        failures.push('RETURN did not restore the Applications section');
    }
    if (report.absent.constructor !== 'UNSUPPORTED · CONSTRUCTOR_ABSENT' ||
            report.absent.after.created !== 0 ||
            report.absent.after.status.indexOf('CONSTRUCTOR_ABSENT') === -1) {
        failures.push('absent constructor was not handled honestly');
    }
    if (report.missingMethod.frame !== 'UNSUPPORTED · METHOD_ABSENT' ||
            report.missingMethod.presence.indexOf('METHOD ABSENT') === -1 ||
            report.missingMethod.calls.length !== 0) {
        failures.push('absent method was not handled honestly');
    }
    if (!report.mock.mock || report.mock.constructor !== 'NOT_TESTED' ||
            report.mock.created !== 0 || report.mock.calls.length !== 0 ||
            report.mock.status.indexOf('MOCK') === -1) {
        failures.push('Mock Mode called CImageViewer');
    }
    failures.push.apply(failures, report.consoleErrors.map(e => 'console: ' + e));
    failures.push.apply(failures, report.pageErrors.map(e => 'page: ' + e));

    const text = ['CIMAGEVIEWER QA · ' + LABEL,
        'load: ' + JSON.stringify(report.load),
        'warning: ' + report.warning,
        'before-init: ' + JSON.stringify(report.beforeInit),
        'sequence: ' + JSON.stringify(report.sequence),
        'return: ' + report.return,
        'absent: ' + JSON.stringify(report.absent),
        'missing-method: ' + JSON.stringify(report.missingMethod),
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
