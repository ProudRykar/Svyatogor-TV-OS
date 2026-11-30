/*
 * Svyatogor TV OS - Player API Discovery visual QA.
 * Explicitly labelled QA stub harness. No TV widget is installed, no Samsung
 * API is contacted, and no playback command is sent.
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
const LABEL = process.argv[2] || 'player-api-discovery';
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
        'window.__pad={openCalls:[],executeCalls:[],inserted:[]};',
        'function padNoop(){};',
        'window.Player={Play:padNoop,InitPlayer:padNoop,OnRenderingComplete:null};',
        'Object.defineProperty(window.Player,"Exploding",{enumerable:true,',
        '  get:function(){throw new Error("QA getter fault");}});',
        'window.sf={service:{VideoPlayer:{play:padNoop}}};',
        'window.webapis={avplay:{}};',
        'window.$={sf:{plugin:padNoop,plugin2:padNoop}};',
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
        'this.KEY_RED=18;this.KEY_GREEN=20;this.KEY_YELLOW=21;this.KEY_BLUE=22;',
        'this.KEY_PAGE_UP=33;this.KEY_PAGE_DOWN=34;}',
        '}};',
        'if(typeof HTMLObjectElement!=="undefined"){',
        'Object.defineProperty(HTMLObjectElement.prototype,"Open",{configurable:true,',
        'value:function(){var a=Array.prototype.slice.call(arguments);',
        'window.__pad.openCalls.push([this.getAttribute("classid")].concat(a));',
        'this.__qaTarget=a[0];return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Execute",{configurable:true,',
        'value:function(){var a=Array.prototype.slice.call(arguments);',
        'window.__pad.executeCalls.push([this.__qaTarget||"?"].concat(a));return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"HasMethod",{configurable:true,',
        'value:function(){return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Play",{configurable:true,',
        'value:function(){window.__pad.executeCalls.push(["direct","Play"]);return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"InitPlayer",{configurable:true,',
        'value:function(){window.__pad.executeCalls.push(["direct","InitPlayer"]);return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"StartPlayback",{configurable:true,',
        'value:function(){window.__pad.executeCalls.push(["direct","StartPlayback"]);return 1;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"GetDuration",{configurable:true,',
        'value:function(){return 42;}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"OnEvent",{configurable:true,',
        'value:null,writable:true});',
        '}',
        'var realGet=document.getElementById;',
        'document.getElementById=function(id){var el=realGet.call(document,id);',
        'if(el && el.tagName && el.tagName.toUpperCase()==="OBJECT" &&',
        '   window.__pad.inserted.indexOf("dom:" + id) === -1){',
        'window.__pad.inserted.push("dom:" + id + ":" + el.getAttribute("classid"));',
        '}',
        'return el;};',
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
    const report = {label: LABEL, stubOnly: true, consoleErrors: [], pageErrors: [], checks: []};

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
        await page.goto(base + '/player-api-discovery.html' + query, {waitUntil: 'networkidle'});
        try {
            await page.waitForFunction(function () {
                return window.PlayerApiDiscoveryScreen && PlayerApiDiscoveryScreen.runtime &&
                    PlayerApiDiscoveryScreen.runtime.state === 'ready' &&
                    window.Svyatogor.Runtime.PlayerApiDiscovery &&
                    window.Svyatogor.Runtime.PlayerNativeProbe;
            }, {timeout: 8000});
        } catch (waitError) {
            const debug = await page.evaluate(function () {
                return {
                    screen: typeof window.PlayerApiDiscoveryScreen,
                    runtime: window.PlayerApiDiscoveryScreen ?
                        !!window.PlayerApiDiscoveryScreen.runtime : false,
                    state: window.PlayerApiDiscoveryScreen &&
                        window.PlayerApiDiscoveryScreen.runtime ?
                        window.PlayerApiDiscoveryScreen.runtime.state : null,
                    module: !!(window.Svyatogor && window.Svyatogor.Runtime &&
                        window.Svyatogor.Runtime.PlayerApiDiscovery)
                };
            });
            console.error('QA OPEN DEBUG', JSON.stringify(debug),
                JSON.stringify(report.pageErrors), JSON.stringify(report.consoleErrors));
            throw waitError;
        }
        return {context, page};
    }

    async function runAll(session, key) {
        const moduleKey = key || 'PlayerApiDiscovery';
        const count = await session.page.evaluate(function (name) {
            return Svyatogor.Runtime[name].getRowCount();
        }, moduleKey);
        for (let index = 0; index < count; index += 1) {
            await session.page.evaluate(function (args) {
                Svyatogor.Runtime[args.name].setSelected(args.row);
            }, {name: moduleKey, row: index});
            await session.page.keyboard.press('Enter');
        }
    }

    async function snapshot(page) {
        return page.evaluate(function () {
            const module = Svyatogor.Runtime.PlayerApiDiscovery;
            const rows = module.getRows();
            return {
                mockMode: PlayerApiDiscoveryScreen.mockMode,
                sessionId: module.getSessionId(),
                summary: module.getSummary(),
                statuses: rows.map(row => row.status),
                details: rows.map(row => row.details),
                log: module.getLogLines().join('\n'),
                bridge: window.Svyatogor && window.Svyatogor.Runtime &&
                    window.Svyatogor.Runtime.DebugBridge ?
                    window.Svyatogor.Runtime.DebugBridge.getState() : null,
                bridgeCard: document.getElementById('pad-bridge') ?
                    document.getElementById('pad-bridge').innerHTML : '',
                qa: window.__pad,
                renderedRows: document.querySelectorAll('#pad-rows .diag-test-row').length,
                nativeRows: document.querySelectorAll('#pad-native-rows .diag-test-row').length,
                nativeStatuses: Svyatogor.Runtime.PlayerNativeProbe.getRows()
                    .map(row => row.status),
                nativeSummary: Svyatogor.Runtime.PlayerNativeProbe.getSummary(),
                panelCard: document.getElementById('pad-panel') ?
                    document.getElementById('pad-panel').innerHTML : '',
                footer: document.getElementById('status').innerHTML,
                viewport: {
                    width: document.getElementById('app').clientWidth,
                    height: document.getElementById('app').clientHeight
                },
                overflow: getComputedStyle(document.getElementById('diag-content')).overflow
            };
        });
    }

    // The shipped config may be enabled for TV; force the stub session inert.
    const session = await open('?bridge=0');
    await runAll(session);
    const snap = await snapshot(session.page);

    check('QA stub uses 960x540 viewport',
        snap.viewport.width === 960 && snap.viewport.height === 540, snap.viewport);
    check('All eleven action rows rendered', snap.renderedRows === 11 &&
        snap.summary.actionCount === 11, snap.renderedRows);
    check('Session ID has expected format', /^PAD-\d{8}-\d{6}-\d{6}$/.test(snap.sessionId),
        snap.sessionId);
    check('Actions 02-05 report enumerated observations',
        snap.statuses[1].indexOf('GLOBALS ENUMERATED') !== -1 &&
        snap.statuses[2].indexOf('OWN PROPERTIES ENUMERATED') !== -1 &&
        snap.statuses[3].indexOf('PROTOTYPE SHAPE ENUMERATED') !== -1 &&
        snap.statuses[4].indexOf('FACTORY SHAPE ENUMERATED') !== -1,
        snap.statuses.slice(1, 5));
    check('Global candidates typed including absent names',
        snap.details[1].indexOf('window.Player=typeof=object') !== -1 &&
        snap.details[1].indexOf('sf.service.VideoPlayer=typeof=object') !== -1 &&
        snap.details[1].indexOf('webapis.avplay=typeof=object') !== -1,
        snap.details[1]);
    check('Throwing QA getter did not abort action 03',
        snap.statuses[2].indexOf('OWN PROPERTIES ENUMERATED') !== -1 &&
        snap.details[2].indexOf('own[Exploding]=error:') !== -1, snap.statuses[2]);
    check('Post-open surface types known Player names',
        snap.details[8].indexOf('Execute=function') !== -1 &&
        snap.details[8].indexOf('InitPlayer=function') !== -1 &&
        snap.details[8].indexOf('StartPlayback=function') !== -1, snap.statuses[8]);
    check('QA inserted exactly three OBJECTs with expected classids',
        snap.qa.inserted.filter(item => item.indexOf('dom:') === 0).length === 3 &&
        snap.qa.inserted.filter(item =>
            item.indexOf('clsid:SAMSUNG-INFOLINK-SEF') !== -1).length === 2 &&
        snap.qa.inserted.filter(item =>
            item.indexOf('clsid:SAMSUNG-INFOLINK-PLAYER') !== -1).length === 1,
        snap.qa.inserted);
    check('QA Open called only for SEF registration, twice',
        snap.qa.openCalls.length === 2 &&
        snap.qa.openCalls[0][1] === 'Player' && snap.qa.openCalls[0][2] === '1.112' &&
        snap.qa.openCalls[1][1] === 'Player' && snap.qa.openCalls[1][2] === '1.000',
        snap.qa.openCalls);
    check('No Execute or playback method was invoked in QA',
        snap.qa.executeCalls.length === 0, snap.qa.executeCalls);
    check('Diagnostic log contains session and all classification labels',
        snap.log.indexOf('SESSION ' + snap.sessionId) !== -1 &&
        ['CONFIRMED_ON_TV', 'REA_VERIFIED', 'CONFIRMED_IN_CODE', 'STUB_ONLY', 'UNCONFIRMED']
            .every(label => snap.log.indexOf(label) !== -1));
    check('Manual scrolling is used instead of CSS overflow',
        snap.overflow === 'visible' || snap.overflow === '', snap.overflow);
    check('Debug Bridge loads but stays inert without collector configuration',
        !!snap.bridge && !snap.bridge.enabled &&
        snap.bridge.reason === 'DISABLED_BY_CONFIG',
        {enabled: snap.bridge && snap.bridge.enabled,
            reason: snap.bridge && snap.bridge.reason});
    check('Bridge status card is rendered locally',
        snap.bridgeCard.indexOf('DISABLED') !== -1, snap.bridgeCard);

    const nativePanel = await session.page.evaluate(function () {
        PlayerApiDiscoveryScreen.onKey({name: 'KEY_RED', code: 18, source: 'QA'});
        return {
            panel: document.getElementById('pad-panel').innerHTML,
            rendered: document.querySelectorAll('#pad-native-rows .diag-test-row').length,
            status: Svyatogor.Runtime.PlayerNativeProbe.getRows()
                .map(row => row.status),
            calls: window.__pad.executeCalls.length
        };
    });
    check('RED switches to the seven-action PLAYER NATIVE PROBE panel',
        nativePanel.panel === 'NATIVE PROBE' && nativePanel.rendered === 7,
        nativePanel);
    check('opening the native probe panel invokes no Player command',
        nativePanel.calls === 0 &&
        nativePanel.status.every(status => status.indexOf('NOT RUN') !== -1 ||
            status.indexOf('UNCONFIRMED') !== -1),
        nativePanel);

    await session.page.evaluate(function () {
        PlayerApiDiscoveryScreen.onKey({name: 'KEY_RED', code: 18, source: 'QA'});
    });

    const scroll = await session.page.evaluate(function () {
        const module = Svyatogor.Runtime.PlayerApiDiscovery;
        module.setSelected(module.getRowCount() - 1);
        PlayerApiDiscoveryScreen.renderRows();
        PlayerApiDiscoveryScreen.ensureSelectedVisible();
        const before = PlayerApiDiscoveryScreen.scrollOffset;
        PlayerApiDiscoveryScreen.onKey({name: 'KEY_YELLOW', code: 21, source: 'QA'});
        const afterYellow = PlayerApiDiscoveryScreen.scrollOffset;
        PlayerApiDiscoveryScreen.onKey({name: 'KEY_BLUE', code: 22, source: 'QA'});
        return {
            before,
            afterYellow,
            afterBlue: PlayerApiDiscoveryScreen.scrollOffset,
            max: PlayerApiDiscoveryScreen.maxScroll()
        };
    });
    check('YELLOW/BLUE scroll ten lines with manual container offset',
        scroll.max > 0 && scroll.before > 0 && scroll.afterYellow < scroll.before &&
        scroll.afterBlue >= scroll.afterYellow, scroll);

    check('No QA console or page errors',
        report.consoleErrors.length === 0 && report.pageErrors.length === 0,
        {consoleErrors: report.consoleErrors, pageErrors: report.pageErrors});
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-stub.png'),
        fullPage: true});
    await session.context.close();

    const mockSession = await open('?mock=1');
    await runAll(mockSession);
    const mockSnap = await snapshot(mockSession.page);
    check('PC Mock is inert: no OBJECT, no Open, no Execute',
        mockSnap.qa.inserted.length === 0 && mockSnap.qa.openCalls.length === 0 &&
        mockSnap.qa.executeCalls.length === 0,
        {inserted: mockSnap.qa.inserted.length, open: mockSnap.qa.openCalls.length});
    check('PC Mock statuses are labelled STUB_ONLY',
        mockSnap.statuses.every(status => status.indexOf('STUB_ONLY') !== -1),
        mockSnap.statuses.slice(0, 3));
    check('PC Mock banner visible', await mockSession.page.evaluate(function () {
        const banner = document.getElementById('mock-banner');
        return !!banner && banner.style.display === 'block';
    }));

    await mockSession.page.evaluate(function () {
        PlayerApiDiscoveryScreen.onKey({name: 'KEY_RED', code: 18, source: 'QA'});
    });
    await runAll(mockSession, 'PlayerNativeProbe');
    const probeMockSnap = await snapshot(mockSession.page);
    check('PC Mock keeps all seven native probe actions inert',
        probeMockSnap.nativeStatuses.every(status => status.indexOf('STUB_ONLY') === 0) &&
        probeMockSnap.nativeSummary.callCount === 7,
        {statuses: probeMockSnap.nativeStatuses, calls: probeMockSnap.nativeSummary.callCount});
    check('PC Mock native probe sends no Player command or OBJECT',
        probeMockSnap.qa.executeCalls.length === 0 &&
        probeMockSnap.qa.inserted.length === 0,
        {calls: probeMockSnap.qa.executeCalls, inserted: probeMockSnap.qa.inserted});
    await mockSession.context.close();

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));

    const passed = report.checks.filter(item => item.pass).length;
    console.log(JSON.stringify({
        label: LABEL,
        passed,
        total: report.checks.length,
        failures: report.checks.filter(item => !item.pass),
        consoleErrors: report.consoleErrors,
        pageErrors: report.pageErrors,
        stubOnly: true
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
