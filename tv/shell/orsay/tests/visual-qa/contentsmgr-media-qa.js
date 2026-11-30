/*
 * Svyatogor TV OS - ContentsMgr Stage 2 media browser visual QA.
 *
 * Isolated, explicitly labelled QA stub harness. No TV widget is installed,
 * no Samsung API is contacted and no MP3 is played. Every SEF response below
 * is a QA fixture. PC Mock mode is tested separately and must remain inert.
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
const LABEL = process.argv[2] || 'contentsmgr-media';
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
        'window.__cm={openCalls:[],executeCalls:[],readDirCalls:[]};',
        'window.__qaFs={listings:{"/dtv/usb/sda":[',
        '{name:"Music",isDir:true},{name:"Artist",isDir:true},',
        '{name:"track.mp3",isDir:false,size:123}],',
        '"/dtv/usb/sda/Music":[',
        '{name:"Music",isDir:true},{name:"Artist",isDir:true},',
        '{name:"track.mp3",isDir:false,size:123}]},fail:{},throws:{}};',
        'window.FileSystem=function(){',
        'this.readDir=function(p){',
        'window.__cm.readDirCalls.push(p);',
        'if(window.__qaFs.throws[p])throw new Error("QA USB disconnect");',
        'if(window.__qaFs.fail[p])return null;',
        'var src=window.__qaFs.listings[p]||[];var out=[];',
        'for(var i=0;i<src.length;i+=1){out.push({name:src[i].name,',
        'isDir:!!src[i].isDir,size:src[i].size});}',
        'return out;};};',
        'FileSystem=window.FileSystem;',
        'window.Common={API:{',
        'Widget:function(){',
        'this.sendReadyEvent=function(){};this.sendExitEvent=function(){};',
        'this.sendReturnEvent=function(){};this.blockNavigation=function(){};',
        'this.putInnerHTML=function(el,html){if(el){el.innerHTML=String(html);}};',
        'this.runSearchWidget=function(){};',
        'this.getSearchWidgetListPath=function(){return "";};',
        'this.getChannelWidgetListPath=function(){return "";};',
        '},',
        'TVKeyValue:function(){this.KEY_UP=38;this.KEY_DOWN=40;this.KEY_LEFT=37;',
        'this.KEY_RIGHT=39;this.KEY_ENTER=13;this.KEY_RETURN=461;this.KEY_EXIT=0;',
        'this.KEY_GREEN=20;this.KEY_YELLOW=21;this.KEY_BLUE=22;',
        'this.KEY_PAGE_UP=33;this.KEY_PAGE_DOWN=34;}',
        '}};',
        'window.Player={};',
        'if(typeof HTMLObjectElement!=="undefined"){',
        'Object.defineProperty(HTMLObjectElement.prototype,"Open",{configurable:true,value:function(){',
        'var a=Array.prototype.slice.call(arguments);',
        'window.__cm.openCalls.push([this.id||"?"].concat(a));',
        'this.__qaTarget=a[0];return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Execute",{configurable:true,value:function(){',
        'var a=Array.prototype.slice.call(arguments);var t=this.__qaTarget||"?";',
        'window.__cm.executeCalls.push([t].concat(a));',
        'if(t==="ContentsMgr"){',
        'if(a[0]==="GetMetadataFieldCount")return 2;',
        'if(a[0]==="GetMetadataField")return 10+Number(a[1]);',
        'if(a[0]==="GetValue")return "QA-FIELD-"+a[1];',
        'return "UNEXPECTED-CONTENTS:"+a[0];}',
        'if(t==="Player"){if(a[0]==="GetDuration")return 42;return 1;}',
        'return "UNEXPECTED-TARGET:"+t;}});',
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
        await page.goto(base + '/contentsmgr-media.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.ContentsMgrMediaScreen && ContentsMgrMediaScreen.runtime &&
                ContentsMgrMediaScreen.runtime.state === 'ready' &&
                window.Svyatogor.Runtime.ContentsMgrMedia &&
                window.Svyatogor.Runtime.ContentsMgrProbe;
        });
        return {context, page};
    }

    async function snapshot(page) {
        return page.evaluate(function () {
            const module = Svyatogor.Runtime.ContentsMgrMedia;
            const summary = module.getSummary();
            const rows = module.getRows();
            const offset = summary.entryCount;
            return {
                mockMode: ContentsMgrMediaScreen.mockMode,
                entryCount: summary.entryCount,
                currentPath: summary.currentPath,
                selectedFile: summary.selectedFile,
                statuses: rows.slice(offset).map(row => row.status),
                entries: rows.slice(0, offset).map(row => ({
                    title: row.title, status: row.status, note: row.note
                })),
                objects: {
                    contents: !!document.getElementById('probeContentsMgrSef'),
                    fs: !!document.getElementById('cmmFileSystemSef'),
                    player: !!document.getElementById('cmmPlayerSef')
                },
                calls: window.__cm,
                playerEventsBound: !!window.Player &&
                    typeof window.Player.OnRenderingComplete === 'function' &&
                    typeof window.Player.OnCurrentPlayTime === 'function' &&
                    typeof window.Player.OnRenderError === 'function',
                renderedRows: document.querySelectorAll('#cmm-rows .diag-test-row').length,
                footer: document.getElementById('status').innerHTML,
                selectedPathUi: document.getElementById('cmm-selected-path').innerHTML
            };
        });
    }

    async function runAction(page, index) {
        await page.evaluate(function (actionIndex) {
            const module = Svyatogor.Runtime.ContentsMgrMedia;
            module.setSelected(module.getSummary().entryCount + actionIndex);
        }, index);
        await page.keyboard.press('Enter');
    }

    async function scrollInfo(page) {
        return page.evaluate(function () {
            const viewport = document.getElementById('diag-scroll');
            const content = document.getElementById('diag-content');
            return {
                offset: ContentsMgrMediaScreen.scrollOffset,
                max: ContentsMgrMediaScreen.maxScroll(),
                top: content.style.top,
                step: ContentsMgrMediaScreen.scrollStep,
                pageLines: ContentsMgrMediaScreen.pageScrollLines,
                contentHeight: content.scrollHeight,
                viewportHeight: viewport.clientHeight,
                status: document.getElementById('status').innerHTML
            };
        });
    }

    // 1. PC Mock Mode: inert by design.
    let session = await open('?mock=1');
    report.mockBefore = await snapshot(session.page);
    check('PC Mock lists inert actions and touches no SEF object',
        report.mockBefore.mockMode === true &&
        report.mockBefore.statuses.every(status => status === 'MOCK · NOT EXECUTED') &&
        report.mockBefore.renderedRows === report.mockBefore.statuses.length &&
        !report.mockBefore.objects.contents && !report.mockBefore.objects.fs &&
        !report.mockBefore.objects.player &&
        report.mockBefore.calls.openCalls.length === 0 &&
        report.mockBefore.calls.executeCalls.length === 0 &&
        report.mockBefore.entryCount === 0,
        report.mockBefore);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('PageDown');
    await session.page.keyboard.press('Enter');
    report.mockAfter = await snapshot(session.page);
    check('Mock arrow/page/ENTER keys cause no object, call or playback',
        report.mockAfter.calls.openCalls.length === 0 &&
        report.mockAfter.calls.executeCalls.length === 0 &&
        !report.mockAfter.objects.contents && !report.mockAfter.objects.fs &&
        !report.mockAfter.objects.player &&
        String(report.mockAfter.footer).indexOf('MOCK') !== -1,
        report.mockAfter);
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png'), fullPage: true});
    await session.context.close();

    // 2. QA stub: no implicit access on load.
    session = await open('');
    report.initial = await snapshot(session.page);
    check('QA stub does not create or open any SEF target on load',
        report.initial.mockMode === false &&
        !report.initial.objects.contents && !report.initial.objects.fs &&
        !report.initial.objects.player &&
        report.initial.calls.openCalls.length === 0 &&
        report.initial.calls.executeCalls.length === 0 &&
        report.initial.statuses.every(status => status === 'NOT RUN'),
        report.initial);

    await runAction(session.page, 0);
    report.reuse = await snapshot(session.page);
    check('Action 01 reuses Stage 0 ContentsMgr object and Open only',
        report.reuse.statuses[0].indexOf('STAGE 0 OBJECT REUSED') === 0 &&
        report.reuse.objects.contents === true &&
        report.reuse.calls.openCalls.length === 1 &&
        report.reuse.calls.openCalls[0].join('|') ===
            'probeContentsMgrSef|ContentsMgr|1.000|ContentsMgr' &&
        report.reuse.calls.executeCalls.length === 0,
        report.reuse);

    await runAction(session.page, 1);
    report.fsOpen = await snapshot(session.page);
    check('Action 02 constructs global FileSystem without a SEF Open',
        report.fsOpen.statuses[1].indexOf('FILESYSTEM GLOBAL READY') === 0 &&
        report.fsOpen.objects.fs === false &&
        report.fsOpen.calls.openCalls.length === 1 &&
        report.fsOpen.calls.readDirCalls.length === 0 &&
        report.fsOpen.calls.executeCalls.length === 0,
        report.fsOpen);

    await runAction(session.page, 2);
    report.listed = await snapshot(session.page);
    check('Action 03 calls readDir with the raw /dtv/usb/sda path',
        report.listed.statuses[2] === 'DIRECTORY LISTED' &&
        report.listed.entryCount === 3 &&
        report.listed.entries[2].note === '/dtv/usb/sda/track.mp3' &&
        JSON.stringify(report.listed.calls.readDirCalls) ===
            JSON.stringify(['/dtv/usb/sda']) &&
        !report.listed.calls.executeCalls.some(call => call[0] === 'FileSystem'),
        report.listed);

    await runAction(session.page, 3);
    report.props = await snapshot(session.page);
    check('Action 04 displays native name/isDir/size fields from readDir',
        report.props.statuses[3].indexOf('NATIVE ENTRY FIELDS AVAILABLE') === 0 &&
        report.props.entries[0].status.indexOf('isDir=true') !== -1 &&
        report.props.entries[2].status.indexOf('isFile=true') !== -1 &&
        report.props.entries[2].status.indexOf('size=123') !== -1 &&
        !report.props.calls.executeCalls.some(call =>
            /^(GetProperty|GetItemType|GetFileSize)$/.test(call[1])),
        report.props);

    await page_eval_select(session.page, 2);
    async function page_eval_select(targetPage, index) {
        await targetPage.evaluate(function (rowIndex) {
            Svyatogor.Runtime.ContentsMgrMedia.setSelected(rowIndex);
        }, index);
        await targetPage.keyboard.press('Enter');
    }
    report.selected = await snapshot(session.page);
    check('ENTER stores the complete unmodified MP3 path in the UI',
        report.selected.selectedFile === '/dtv/usb/sda/track.mp3' &&
        String(report.selected.selectedPathUi).indexOf('/dtv/usb/sda/track.mp3') !== -1,
        report.selected);

    await runAction(session.page, 4);
    report.metadata = await snapshot(session.page);
    check('Action 05 exposes raw field IDs but never asserts ID3 labels',
        report.metadata.statuses[4] === 'RAW FIELDS RETURNED · UNBOUND' &&
        report.metadata.calls.executeCalls.some(call =>
            call[0] === 'ContentsMgr' && call[1] === 'GetMetadataFieldCount') &&
        report.metadata.calls.executeCalls.some(call =>
            call[0] === 'ContentsMgr' && call[1] === 'GetValue'),
        report.metadata);

    await runAction(session.page, 5);
    report.thumbnail = await snapshot(session.page);
    check('Action 06 blocks thumbnail commands with write side effects',
        report.thumbnail.statuses[5] === 'BLOCKED · WRITE SIDE EFFECTS' &&
        !report.thumbnail.calls.executeCalls.some(call =>
            call[1] === 'ThumbnailRequest' || call[1] === 'GetThumbnailPath'),
        report.thumbnail);

    await runAction(session.page, 6);
    report.playerOpen = await snapshot(session.page);
    check('Action 07 opens Player SEF and binds available event callbacks',
        report.playerOpen.statuses[6].indexOf('PLAYER OPENED') === 0 &&
        report.playerOpen.objects.player === true &&
        report.playerOpen.playerEventsBound === true &&
        report.playerOpen.calls.openCalls.length === 2 &&
        report.playerOpen.calls.openCalls[1].join('|') ===
            'cmmPlayerSef|Player|1.112|Player',
        report.playerOpen);

    await runAction(session.page, 7);
    report.play = await snapshot(session.page);
    check('Action 08 calls Play with the raw QA MP3 path unchanged',
        report.play.statuses[7] === 'PLAYER Play RETURNED' &&
        report.play.calls.executeCalls.some(call => call[0] === 'Player' &&
            call[1] === 'Play' && call[2] === '/dtv/usb/sda/track.mp3'),
        report.play);

    await runAction(session.page, 8);
    report.initStart = await snapshot(session.page);
    const initAt = report.initStart.calls.executeCalls.findIndex(call =>
        call[0] === 'Player' && call[1] === 'InitPlayer');
    const startAt = report.initStart.calls.executeCalls.findIndex(call =>
        call[0] === 'Player' && call[1] === 'StartPlayback');
    check('Action 09 performs InitPlayer then StartPlayback as separate calls',
        initAt !== -1 && startAt !== -1 && initAt < startAt,
        report.initStart.calls.executeCalls.filter(call => call[0] === 'Player'));

    await runAction(session.page, 9);
    await runAction(session.page, 10);
    await runAction(session.page, 11);
    await runAction(session.page, 12);
    report.transport = await snapshot(session.page);
    check('Pause, Resume, Stop and GetDuration are separate zero-argument actions',
        ['Pause', 'Resume', 'Stop', 'GetDuration'].every(command =>
            report.transport.calls.executeCalls.some(call => call[0] === 'Player' &&
                call[1] === command && call.length === 2)),
        report.transport.calls.executeCalls.filter(call => call[0] === 'Player'));

    await runAction(session.page, 13);
    report.logged = await session.page.evaluate(function () {
        const lines = Svyatogor.Runtime.ContentsMgrMedia.getLogLines();
        const logs = ContentsMgrMediaScreen.runtime.getLog('info');
        const module = Svyatogor.Runtime.ContentsMgrMedia;
        return {
            status: module.getRows()[module.getSummary().entryCount + 13].status,
            hasPath: lines.some(line => line.indexOf('/dtv/usb/sda/track.mp3') !== -1),
            hasReadDir: lines.some(line => line.indexOf('readDir(/dtv/usb/sda)') !== -1),
            hasPlay: lines.some(line => line.indexOf('Play') !== -1),
            runtimeMatches: logs.filter(entry => entry.context === 'ContentsMgrMedia').length
        };
    });
    check('Action 14 writes the full diagnostic log including path and player call',
        report.logged.status === 'DIAGNOSTIC LOG WRITTEN' &&
        report.logged.hasPath === true && report.logged.hasReadDir === true &&
        report.logged.hasPlay === true && report.logged.runtimeMatches >= 1,
        report.logged);

    await session.page.evaluate(function () {
        Svyatogor.Runtime.ContentsMgrMedia.setSelected(0);
    });
    await session.page.keyboard.press('ArrowRight');
    report.entered = await snapshot(session.page);
    check('RIGHT enters the confirmed directory and lists it without recursion',
        report.entered.currentPath === '/dtv/usb/sda/Music' &&
        report.entered.entryCount === 3 &&
        JSON.stringify(report.entered.calls.readDirCalls) ===
            JSON.stringify(['/dtv/usb/sda', '/dtv/usb/sda/Music']) &&
        !report.entered.calls.executeCalls.some(call => call[0] === 'FileSystem'),
        report.entered);

    await session.page.keyboard.press('ArrowLeft');
    report.parent = await snapshot(session.page);
    check('LEFT returns to the parent directory and never goes above confirmed root',
        report.parent.currentPath === '/dtv/usb/sda',
        report.parent);

    report.scrollBefore = await scrollInfo(session.page);
    check('Diagnostic log produces a real scroll range',
        report.scrollBefore.contentHeight > report.scrollBefore.viewportHeight &&
        report.scrollBefore.max > report.scrollBefore.step,
        report.scrollBefore);

    await session.page.keyboard.press('PageDown');
    report.pageScroll = await scrollInfo(session.page);
    check('PAGE DOWN scrolls ten lines by moving #diag-content',
        report.pageScroll.offset ===
            report.scrollBefore.step * report.scrollBefore.pageLines &&
        report.pageScroll.top === (-report.pageScroll.offset) + 'px' &&
        String(report.pageScroll.status).indexOf('SCROLL ') === 0,
        report.pageScroll);

    await session.page.keyboard.press('ArrowDown');
    report.downScroll = await scrollInfo(session.page);
    check('DOWN moves selection one row without losing scroll state',
        report.downScroll.offset >= report.pageScroll.offset,
        report.downScroll);

    // TV remote has no PAGE keys: YELLOW/BLUE must scroll through Runtime input.
    await session.page.evaluate(function () {
        ContentsMgrMediaScreen.runtime.input.handleKey(21);
    });
    report.yellowScroll = await scrollInfo(session.page);
    check('YELLOW scrolls back to the top through the single Runtime route',
        report.yellowScroll.offset === 0, report.yellowScroll);

    await session.page.evaluate(function () {
        ContentsMgrMediaScreen.runtime.input.handleKey(22);
    });
    report.blueScroll = await scrollInfo(session.page);
    check('BLUE scrolls ten lines by moving #diag-content',
        report.blueScroll.offset ===
            report.blueScroll.step * report.blueScroll.pageLines &&
        report.blueScroll.top === (-report.blueScroll.offset) + 'px',
        report.blueScroll);

    await session.page.evaluate(function () {
        ContentsMgrMediaScreen.runtime.input.handleKey(21);
        Svyatogor.Runtime.ContentsMgrMedia.setSelected(0);
        ContentsMgrMediaScreen.renderRows();
        ContentsMgrMediaScreen.ensureSelectedVisible();
    });
    const rowCount = await session.page.evaluate(function () {
        return Svyatogor.Runtime.ContentsMgrMedia.getRowCount();
    });
    for (let index = 1; index < rowCount; index += 1) {
        await session.page.keyboard.press('ArrowDown');
    }
    await session.page.keyboard.press('ArrowDown');
    report.autoScroll = await session.page.evaluate(function () {
        const module = Svyatogor.Runtime.ContentsMgrMedia;
        const rows = document.querySelectorAll('#cmm-rows .diag-test-row');
        const row = rows[module.getSelected()];
        const viewport = document.getElementById('diag-scroll');
        const content = document.getElementById('diag-content');
        const top = row.getBoundingClientRect().top - content.getBoundingClientRect().top;
        const bottom = row.getBoundingClientRect().bottom - content.getBoundingClientRect().top;
        const visibleTop = viewport.getBoundingClientRect().top -
            content.getBoundingClientRect().top;
        return {
            selected: module.getSelected(),
            rowCount: module.getRowCount(),
            offset: ContentsMgrMediaScreen.scrollOffset,
            max: ContentsMgrMediaScreen.maxScroll(),
            visible: top >= visibleTop - 1 &&
                bottom <= visibleTop + viewport.clientHeight + 1,
            status: document.getElementById('status').innerHTML
        };
    });
    check('UP/DOWN auto-scrolls and clamps the selected row on the TV remote',
        report.autoScroll.selected === report.autoScroll.rowCount - 1 &&
        report.autoScroll.offset > 0 &&
        report.autoScroll.visible &&
        String(report.autoScroll.status).indexOf('SCROLL ') !== -1,
        report.autoScroll);

    check('No console errors and no uncaught page errors',
        report.consoleErrors.length === 0 && report.pageErrors.length === 0,
        {consoleErrors: report.consoleErrors, pageErrors: report.pageErrors});

    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-stub.png'), fullPage: true});
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));

    const passed = report.checks.filter(item => item.pass).length;
    console.log(JSON.stringify({
        label: LABEL,
        passed,
        total: report.checks.length,
        failures: report.checks.filter(item => !item.pass),
        consoleErrors: report.consoleErrors,
        pageErrors: report.pageErrors
    }, null, 2));

    await browser.close();
    server.close();
    process.exit(passed === report.checks.length ? 0 : 1);
})().catch(function (error) {
    console.error(error && error.stack ? error.stack : error);
    if (global.__qaBrowser) { global.__qaBrowser.close(); }
    if (global.__qaServer) { global.__qaServer.close(); }
    process.exit(1);
});
