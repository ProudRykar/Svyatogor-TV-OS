/*
 * Svyatogor TV OS - native Player API local QA.
 *
 * Isolated local-browser harness. No TV widget is installed, no Samsung Player
 * plugin exists and no USB device is accessed. Mock Mode replaces the Player
 * plugin with a local stub; every logged value is explicitly a stub result and
 * must not be presented as evidence of playback on UE32ES6307.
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
const LABEL = process.argv[2] || 'usb-native-player-qa-20261128';
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_CORE_PATH ||
    '/tmp/opencode/visual-qa-env/node_modules/playwright-core';
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const { chromium } = require(PLAYWRIGHT_PATH);

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8'
};

function serve(root) {
    return http.createServer(function (req, res) {
        const parsed = new URL(req.url, 'http://127.0.0.1');
        let pathname = decodeURIComponent(parsed.pathname);

        if (pathname.indexOf('/Common/') === 0) {
            res.writeHead(200, {'Content-Type': 'application/javascript'});
            res.end('');
            return;
        }
        let rel = pathname;
        if (rel === '/' || rel === '') rel = '/index.html';
        const full = path.resolve(root, '.' + rel);
        if (!full.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
        fs.readFile(full, function (err, data) {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, {'Content-Type': MIME[path.extname(full)] ||
                'application/octet-stream', 'Cache-Control': 'no-store',
                'Content-Length': data.length});
            res.end(data);
        });
    });
}

function requestCounter() {
    return [
        'window.__xhrCalls=[];',
        '(function(){var original=XMLHttpRequest.prototype.open;',
        'XMLHttpRequest.prototype.open=function(method,url){',
        'window.__xhrCalls.push({method:String(method),url:String(url)});',
        'return original.apply(this,arguments);};}());'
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

    async function open(pagePath, query) {
        const context = await browser.newContext({viewport: {width: 960, height: 540}});
        const page = await context.newPage();
        page.on('console', msg => {
            if (msg.type() === 'error') report.consoleErrors.push(msg.text());
        });
        page.on('pageerror', err => report.pageErrors.push(err.message));
        await page.route('**/Common/**', route => route.fulfill({
            status: 200, contentType: 'application/javascript', body: ''
        }));
        await page.addInitScript({content: requestCounter()});
        await page.goto(base + pagePath + query, {waitUntil: 'networkidle'});
        return {context, page};
    }

    let session = await open('/section-usbmusic.html', '?mock=1');
    await session.page.waitForFunction(() => window.Sections && Sections.runtime);
    report.section = await session.page.evaluate(() => ({
        key: Sections.key,
        tools: Sections.currentTools().map(tool => tool.name),
        entries: Sections.currentTools().map(tool => tool.entry)
    }));
    check('USB section exposes the native Player probe and full Music Player',
        report.section.key === 'usbmusic' &&
        report.section.tools.length === 3 &&
        report.section.tools[1] === 'Нативный Player API' &&
        report.section.entries[1] === 'usb-native-player.html' &&
        report.section.tools[2] === 'Svyatogor Music Player' &&
        report.section.entries[2] === 'music-player.html', report.section);
    await session.context.close();

    session = await open('/usb-native-player.html', '?mock=1');
    await session.page.waitForFunction(() =>
        window.UsbNativePlayer && UsbNativePlayer.runtime);
    report.before = await session.page.evaluate(() => ({
        status: document.getElementById('status').textContent,
        audioElements: document.getElementsByTagName('audio').length,
        xhrCalls: window.__xhrCalls.length,
        api: UsbNativePlayer.api,
        opened: UsbNativePlayer.opened,
        log: UsbNativePlayer.log.length,
        path: document.getElementById('native-path-value').textContent
    }));
    check('Probe loads without audio element, XHR, Player call or real path',
        report.before.status.indexOf('MOCK') === 0 &&
        report.before.audioElements === 0 && report.before.xhrCalls === 0 &&
        report.before.api.plugin === true && report.before.api.picker === true &&
        report.before.opened === false && report.before.log === 0 &&
        report.before.path === 'НЕТ ВЫБРАННОГО ФАЙЛА', report.before);

    await session.page.keyboard.press('Enter');
    report.picker = await session.page.evaluate(() => ({
        path: document.getElementById('native-path-value').textContent,
        meta: document.getElementById('native-path-meta').textContent,
        xhrCalls: window.__xhrCalls.length,
        status: document.getElementById('status').textContent
    }));
    check('ENTER returns an untouched string path and no network request',
        report.picker.path === '/mock/Music/native-selection.mp3' &&
        report.picker.meta.indexOf('TYPE[0]: string') !== -1 &&
        report.picker.xhrCalls === 0 && report.picker.status.indexOf('MOCK') === 0,
        report.picker);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.play = await session.page.evaluate(() => ({
        calls: UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text),
        events: UsbNativePlayer.log.filter(item => item.kind === 'EVENT')
            .map(item => item.text),
        duration: document.getElementById('native-duration').textContent,
        status: document.getElementById('status').textContent,
        opened: UsbNativePlayer.opened,
        player: UsbNativePlayer.api.player,
        audioElements: document.getElementsByTagName('audio').length
    }));
    check('Play(path) is executed on the plugin and stub events are displayed',
        report.play.opened === true && report.play.player === true &&
        report.play.calls.some(text => text.indexOf(
            'Play(/mock/Music/native-selection.mp3)') === 0) &&
        report.play.events.some(text => text.indexOf('OnStreamInfoReady') !== -1) &&
        report.play.events.some(text => text.indexOf('OnCurrentPlayTime') !== -1) &&
        report.play.duration.indexOf('12 s') !== -1 &&
        report.play.status.indexOf('РЕАЛЬНОГО ЗВУКА НЕТ') !== -1 &&
        report.play.audioElements === 0, report.play);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.initStart = await session.page.evaluate(() =>
        UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text));
    check('InitPlayer(path) then StartPlayback() are both executed',
        report.initStart.some(text => text.indexOf('InitPlayer(') === 0) &&
        report.initStart.some(text => text.indexOf('StartPlayback(') === 0) &&
        report.initStart.findIndex(text => text.indexOf('InitPlayer(') === 0) <
        report.initStart.findIndex(text => text.indexOf('StartPlayback(') === 0),
        report.initStart);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.pause = await session.page.evaluate(() => ({
        calls: UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text),
        status: document.getElementById('status').textContent
    }));
    check('PAUSE executes Pause and reports a stub-only result',
        report.pause.calls.some(text => text.indexOf('Pause() → true') !== -1) &&
        report.pause.status === 'MOCK · PAUSE ВЫЗВАН', report.pause);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.resume = await session.page.evaluate(() => ({
        calls: UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text),
        status: document.getElementById('status').textContent
    }));
    check('RESUME executes Resume and reports a stub-only result',
        report.resume.calls.some(text => text.indexOf('Resume() → true') !== -1) &&
        report.resume.status === 'MOCK · RESUME ВЫЗВАН', report.resume);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.stop = await session.page.evaluate(() => ({
        calls: UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text),
        status: document.getElementById('status').textContent
    }));
    check('STOP executes Stop and reports a stub-only result',
        report.stop.calls.some(text => text.indexOf('Stop() → true') !== -1) &&
        report.stop.status === 'MOCK · STOP ВЫЗВАН', report.stop);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    report.duration = await session.page.evaluate(() => ({
        calls: UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text),
        duration: document.getElementById('native-duration').textContent,
        status: document.getElementById('status').textContent
    }));
    check('DURATION executes GetDuration and displays the returned value',
        report.duration.calls.some(text => text.indexOf('GetDuration() → 12') !== -1) &&
        report.duration.duration.indexOf('12 s') !== -1 &&
        report.duration.status === 'MOCK · ДЛИТЕЛЬНОСТЬ ИЗ СТУБА', report.duration);

    await session.page.keyboard.press('p');
    await session.page.keyboard.press('o');
    await session.page.keyboard.press('s');
    report.transportKeys = await session.page.evaluate(() => ({
        calls: UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text),
        lastKey: UsbNativePlayer.runtime.input.getLastKey()
    }));
    check('PLAY/PAUSE/STOP keys route through the existing InputManager',
        report.transportKeys.calls.some(text => text.indexOf('Play(') === 0) &&
        report.transportKeys.calls.some(text => text.indexOf('Pause() →') !== -1) &&
        report.transportKeys.calls.some(text => text.indexOf('Stop() →') !== -1) &&
        report.transportKeys.lastKey &&
        report.transportKeys.lastKey.name === 'GENERIC_STOP', report.transportKeys);

    for (let i = 0; i < 6; i += 1) {
        await session.page.keyboard.press('ArrowUp');
    }
    await session.page.keyboard.press('Enter');
    report.browserOpen = await session.page.evaluate(() => ({
        mode: UsbNativePlayer.mode,
        current: UsbNativePlayer.browser.current,
        source: UsbNativePlayer.browser.source,
        title: document.getElementById('native-browser-title').textContent,
        entries: UsbNativePlayer.browser.entries.map(entry => entry.name)
    }));
    check('USB FILES opens a FileSystem browser at the documented $USB_DIR root',
        report.browserOpen.mode === 'browser' &&
        report.browserOpen.current === '$USB_DIR' &&
        report.browserOpen.source === 'MOCK' &&
        report.browserOpen.title.indexOf('$USB_DIR') !== -1 &&
        report.browserOpen.entries.length === 1 &&
        report.browserOpen.entries[0] === 'Music', report.browserOpen);

    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('ArrowUp');
    await session.page.keyboard.press('Enter');
    await session.page.keyboard.press('Enter');
    await session.page.keyboard.press('Enter');
    await session.page.keyboard.press('p');
    report.browser = await session.page.evaluate(() => ({
        mode: UsbNativePlayer.mode,
        path: document.getElementById('native-path-value').textContent,
        meta: document.getElementById('native-path-meta').textContent,
        calls: UsbNativePlayer.log.filter(item => item.kind === 'CALL')
            .map(item => item.text),
        audioElements: document.getElementsByTagName('audio').length,
        xhrCalls: window.__xhrCalls.length
    }));
    check('Own browser navigates directories and passes the raw path to Player',
        report.browser.mode === 'actions' &&
        report.browser.path === '$USB_DIR/Music/Artist/native-selection.mp3' &&
        report.browser.meta.indexOf('ВЫБРАНО ИЗ FILESYSTEM') !== -1 &&
        report.browser.calls.some(text => text.indexOf(
            'Play($USB_DIR/Music/Artist/native-selection.mp3)') === 0) &&
        report.browser.audioElements === 0 && report.browser.xhrCalls === 0,
        report.browser);

    report.metadata = await session.page.evaluate(() =>
        document.getElementById('native-metadata').textContent);
    check('Screen states that Player API has no ID3 metadata methods',
        report.metadata.indexOf('НЕ ПРЕДУСМОТРЕНЫ В PLAYER_172') !== -1,
        report.metadata);

    await session.page.screenshot({
        path: path.join(ARTIFACTS, LABEL + '-native-player.png'),
        fullPage: true
    });
    await session.context.close();

    await browser.close();
    server.close();

    const passed = report.checks.filter(item => item.pass).length;
    const summary = {
        label: report.label,
        passed,
        total: report.checks.length,
        failures: report.checks.filter(item => !item.pass),
        consoleErrors: report.consoleErrors,
        pageErrors: report.pageErrors
    };
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(Object.assign({checks: report.checks}, summary), null, 2));
    console.log(JSON.stringify(summary, null, 2));
    if (summary.failures.length || summary.consoleErrors.length ||
            summary.pageErrors.length) {
        process.exitCode = 1;
    }
}()).catch(error => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
});
