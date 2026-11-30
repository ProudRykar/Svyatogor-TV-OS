/*
 * Svyatogor TV OS - ContentsMgr Stage 1 enumeration visual QA.
 *
 * Isolated stub-only harness. No TV widget is installed and no Samsung API is
 * contacted. The SAMSUNG-INFOLINK-SEF object is emulated by prototype methods.
 * The stub devices are QA fixtures, never PC Mock device data.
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
const LABEL = process.argv[2] || 'contentsmgr-device-enum';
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
        'window.__cm={openCalls:[],executeCalls:[]};',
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
        'window.__cm.openCalls.push(Array.prototype.slice.call(arguments));return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Execute",{configurable:true,value:function(){',
        'var a=Array.prototype.slice.call(arguments);window.__cm.executeCalls.push(a);',
        'switch(a[0]){',
        'case "GetDeviceListNum":return 2;',
        'case "GetDevicekey":return a[1]==="0"?101:102;',
        'case "GetDeviceName":return a[1]==="0"?"USB-A":"USB-B";',
        'case "GetPartitionNum":return a[1]==="0"?1:2;',
        'case "GetPartitionKey":return a[1]==="0"&&a[2]==="0"?1001:(a[1]==="1"&&a[2]==="0"?2001:2002);',
        'case "GetVenderNameWithPatitionKey":return "QA-VENDOR-"+a[1];',
        'case "GetDeviceTypeWithPatitionKey":return 5;',
        'case "GetFileSystem":return 3;',
        'case "GetTotalSize":return String(1000000+Number(a[1]));',
        'case "GetAvailSize":return String(500000+Number(a[1]));',
        'case "GetMountPath":return "/mnt/qa/"+a[1]+"/"+a[2];',
        'default:return "UNEXPECTED:"+a[0];}}});',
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
        await page.goto(base + '/contentsmgr-devices.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.ContentsMgrDevices && ContentsMgrDevices.runtime &&
                ContentsMgrDevices.runtime.state === 'ready' &&
                window.Svyatogor.Runtime.ContentsMgrDeviceEnum &&
                window.Svyatogor.Runtime.ContentsMgrProbe;
        });
        return {context, page};
    }

    async function snapshot(page) {
        return page.evaluate(function () {
            const module = Svyatogor.Runtime.ContentsMgrDeviceEnum;
            return {
                mockMode: ContentsMgrDevices.mockMode,
                selected: module.getSelected(),
                stages: module.getStages().map(row => row.status),
                deviceCount: module.getDeviceCount(),
                devices: module.getDevices().map(device => ({
                    index: device.index, key: device.key, name: device.name,
                    partitionCount: device.partitionCount,
                    partitions: device.partitions.map(part => ({
                        index: part.index, key: part.key, vendor: part.vendor,
                        type: part.type, fs: part.fileSystem,
                        total: part.totalRaw, avail: part.availRaw,
                        mount: part.mountPath
                    }))
                })),
                halted: module.isHalted(),
                object: !!document.getElementById('probeContentsMgrSef'),
                renderedStages: document.querySelectorAll('#cmde-stages .diag-test-row').length,
                calls: window.__cm,
                footer: document.getElementById('status').innerHTML
            };
        });
    }

    async function runStage(page) {
        await page.keyboard.press('Enter');
    }

    async function nextStage(page) {
        await page.keyboard.press('ArrowRight');
    }

    // 1. Mock Mode: no object, no Open, no Execute, no device rows.
    let session = await open('?mock=1');
    report.mockBefore = await snapshot(session.page);
    check('Mock Mode lists nine unrun stages and touches no SEF object',
        report.mockBefore.mockMode === true && report.mockBefore.stages.length === 9 &&
        report.mockBefore.stages.every(status => status === 'MOCK · NOT EXECUTED') &&
        report.mockBefore.renderedStages === 9 && report.mockBefore.object === false &&
        report.mockBefore.calls.openCalls.length === 0 &&
        report.mockBefore.calls.executeCalls.length === 0 &&
        report.mockBefore.deviceCount === null && report.mockBefore.devices.length === 0,
        report.mockBefore);

    await runStage(session.page);
    report.mockAfter = await snapshot(session.page);
    check('Mock ENTER remains synthetic and creates no object',
        report.mockAfter.calls.openCalls.length === 0 &&
        report.mockAfter.calls.executeCalls.length === 0 &&
        report.mockAfter.object === false && report.mockAfter.devices.length === 0 &&
        String(report.mockAfter.footer).indexOf('MOCK') !== -1,
        report.mockAfter);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('PageDown');
    report.mockScroll = await session.page.evaluate(function () {
        return {
            offset: ContentsMgrDevices.scrollOffset,
            status: document.getElementById('status').innerHTML,
            calls: window.__cm
        };
    });
    check('Mock UP/DOWN and PAGE keys scroll locally without any SEF call',
        report.mockScroll.calls.openCalls.length === 0 &&
        report.mockScroll.calls.executeCalls.length === 0 &&
        String(report.mockScroll.status).indexOf('MOCK') !== -1,
        report.mockScroll);
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png'), fullPage: true});
    await session.context.close();

    // 2. QA stub: one ENTER per stage, strict call order.
    session = await open('');
    report.realBefore = await snapshot(session.page);
    check('Device-like stub does not auto-create or open ContentsMgr',
        report.realBefore.mockMode === false &&
        report.realBefore.stages.every(status => status === 'NOT RUN') &&
        report.realBefore.object === false &&
        report.realBefore.calls.openCalls.length === 0 &&
        report.realBefore.calls.executeCalls.length === 0,
        report.realBefore);

    await runStage(session.page);
    report.reused = await snapshot(session.page);
    check('Stage 01 reuses Stage 0 object and Open only',
        report.reused.stages[0].indexOf('STAGE 0 OBJECT REUSED') === 0 &&
        report.reused.object === true &&
        report.reused.calls.openCalls.length === 1 &&
        report.reused.calls.openCalls[0].join('|') === 'ContentsMgr|1.000|ContentsMgr' &&
        report.reused.calls.executeCalls.length === 0,
        report.reused);

    await nextStage(session.page);
    await runStage(session.page);
    report.count = await snapshot(session.page);
    check('Stage 02 reads device count with one zero-param command',
        report.count.stages[1].indexOf('DEVICE COUNT RETURNED') === 0 &&
        JSON.stringify(report.count.calls.executeCalls) === JSON.stringify([['GetDeviceListNum']]),
        report.count);

    await nextStage(session.page);
    await runStage(session.page);
    report.keys = await snapshot(session.page);
    check('Stage 03 derives device keys only from index 0..count-1',
        JSON.stringify(report.keys.calls.executeCalls.slice(1)) ===
        JSON.stringify([['GetDevicekey', '0'], ['GetDevicekey', '1']]),
        report.keys);

    await nextStage(session.page);
    await runStage(session.page);
    report.names = await snapshot(session.page);
    check('Stage 04 returns both device names as ASCII',
        JSON.stringify(report.names.calls.executeCalls.slice(3)) ===
        JSON.stringify([['GetDeviceName', '0'], ['GetDeviceName', '1']]) &&
        report.names.devices[0].name === 'USB-A' && report.names.devices[1].name === 'USB-B',
        report.names);

    await nextStage(session.page);
    await runStage(session.page);
    report.partitionCounts = await snapshot(session.page);
    check('Stage 05 reads partition counts by device index',
        JSON.stringify(report.partitionCounts.calls.executeCalls.slice(5)) ===
        JSON.stringify([['GetPartitionNum', '0'], ['GetPartitionNum', '1']]) &&
        report.partitionCounts.devices[0].partitionCount === 1 &&
        report.partitionCounts.devices[1].partitionCount === 2,
        report.partitionCounts);

    await nextStage(session.page);
    await runStage(session.page);
    report.partitionKeys = await snapshot(session.page);
    check('Stage 06 derives partition keys only from confirmed indices',
        JSON.stringify(report.partitionKeys.calls.executeCalls.slice(7)) ===
        JSON.stringify([
            ['GetPartitionKey', '0', '0'],
            ['GetPartitionKey', '1', '0'],
            ['GetPartitionKey', '1', '1']
        ]),
        report.partitionKeys);

    await nextStage(session.page);
    await runStage(session.page);
    report.metadata = await snapshot(session.page);
    check('Stage 07 queries metadata only by confirmed partition keys',
        JSON.stringify(report.metadata.calls.executeCalls.slice(10, 25).map(call => call[0])) ===
        JSON.stringify([
            'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
            'GetFileSystem', 'GetTotalSize', 'GetAvailSize',
            'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
            'GetFileSystem', 'GetTotalSize', 'GetAvailSize',
            'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
            'GetFileSystem', 'GetTotalSize', 'GetAvailSize'
        ]),
        report.metadata);

    report.mountBefore = await snapshot(session.page);
    check('GetMountPath is not called before partition keys are confirmed',
        report.mountBefore.calls.executeCalls.every(call => call[0] !== 'GetMountPath'),
        report.mountBefore.calls.executeCalls.map(call => call[0]));

    await nextStage(session.page);
    await runStage(session.page);
    report.mount = await snapshot(session.page);
    check('Stage 08 calls GetMountPath only with confirmed device/partition indices',
        JSON.stringify(report.mount.calls.executeCalls.slice(25)) ===
        JSON.stringify([
            ['GetMountPath', '0', '0'],
            ['GetMountPath', '1', '0'],
            ['GetMountPath', '1', '1']
        ]) &&
        report.mount.devices[1].partitions[1].mount === '/mnt/qa/1/1',
        report.mount);

    await nextStage(session.page);
    await runStage(session.page);
    report.logged = await session.page.evaluate(function () {
        const lines = Svyatogor.Runtime.ContentsMgrDeviceEnum.getLogLines();
        const logs = ContentsMgrDevices.runtime.getLog('info');
        return {
            status: Svyatogor.Runtime.ContentsMgrDeviceEnum.getStages()[8].status,
            lineCount: lines.length,
            hasHeader: lines.some(line => line.indexOf('CONTENTSMGR DEVICE ENUMERATION') === 0),
            hasMount: lines.some(line => line.indexOf('mount="/mnt/qa/1/1"') !== -1),
            runtimeMatches: logs.filter(entry => entry.context === 'ContentsMgrDeviceEnum').length
        };
    });
    check('Stage 09 writes the full enumeration to the diagnostic log',
        report.logged.status === 'DIAGNOSTIC LOG WRITTEN' &&
        report.logged.hasHeader === true && report.logged.hasMount === true &&
        report.logged.runtimeMatches >= report.logged.lineCount,
        report.logged);

    report.scrollBefore = await session.page.evaluate(function () {
        const viewport = document.getElementById('diag-scroll');
        const content = document.getElementById('diag-content');
        return {
            step: ContentsMgrDevices.scrollStep,
            pageLines: ContentsMgrDevices.pageScrollLines,
            offset: ContentsMgrDevices.scrollOffset,
            max: ContentsMgrDevices.maxScroll(),
            top: content.style.top,
            contentHeight: content.scrollHeight,
            viewportHeight: viewport.clientHeight
        };
    });
    check('Long log has a scrollable content range',
        report.scrollBefore.contentHeight > report.scrollBefore.viewportHeight &&
        report.scrollBefore.max > report.scrollBefore.step,
        report.scrollBefore);

    await session.page.keyboard.press('ArrowDown');
    report.scrollDown = await session.page.evaluate(function () {
        return {
            offset: ContentsMgrDevices.scrollOffset,
            top: document.getElementById('diag-content').style.top,
            status: document.getElementById('status').innerHTML
        };
    });
    check('KEY_DOWN scrolls exactly one diagnostic line via relative content offset',
        report.scrollDown.offset === report.scrollBefore.step &&
        report.scrollDown.top === (-report.scrollBefore.step) + 'px' &&
        String(report.scrollDown.status).indexOf('SCROLL ' + report.scrollDown.offset + ' / ') === 0,
        report.scrollDown);

    await session.page.keyboard.press('PageDown');
    report.scrollPage = await session.page.evaluate(function () {
        return {
            offset: ContentsMgrDevices.scrollOffset,
            top: document.getElementById('diag-content').style.top,
            status: document.getElementById('status').innerHTML
        };
    });
    const expectedPageOffset = Math.min(report.scrollBefore.max,
        report.scrollBefore.step * (1 + report.scrollBefore.pageLines));
    check('PAGE DOWN scrolls several lines when the input layer supplies code 34',
        report.scrollPage.offset === expectedPageOffset &&
        report.scrollPage.top === (-expectedPageOffset) + 'px' &&
        String(report.scrollPage.status).indexOf('SCROLL ' + expectedPageOffset + ' / ') === 0,
        report.scrollPage);

    await session.page.keyboard.press('ArrowUp');
    report.scrollUp = await session.page.evaluate(function () {
        return {offset: ContentsMgrDevices.scrollOffset};
    });
    check('KEY_UP scrolls back exactly one line',
        report.scrollUp.offset === expectedPageOffset - report.scrollBefore.step,
        report.scrollUp);

    await session.page.keyboard.press('ArrowRight');
    report.selectionRight = await session.page.evaluate(function () {
        return Svyatogor.Runtime.ContentsMgrDeviceEnum.getSelected();
    });
    await session.page.keyboard.press('ArrowLeft');
    report.selectionLeft = await session.page.evaluate(function () {
        return Svyatogor.Runtime.ContentsMgrDeviceEnum.getSelected();
    });
    check('LEFT/RIGHT selection still works after scrolling',
        report.selectionRight === 0 && report.selectionLeft === 8,
        {right: report.selectionRight, left: report.selectionLeft});

    const executedCommands = report.logged ? report.mount.calls.executeCalls.map(call => call[0]) : [];
    const allowed = [
        'GetDeviceListNum', 'GetDevicekey', 'GetDeviceName', 'GetPartitionNum',
        'GetPartitionKey', 'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
        'GetFileSystem', 'GetTotalSize', 'GetAvailSize', 'GetMountPath'
    ];
    check('QA stub executed only the read-only allow-list',
        executedCommands.every(command => allowed.indexOf(command) !== -1),
        Array.from(new Set(executedCommands)));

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
