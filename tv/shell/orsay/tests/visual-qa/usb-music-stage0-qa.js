/*
 * Svyatogor TV OS - USB Music local QA.
 *
 * Isolated local-browser harness. No TV widget is installed, no Samsung USB
 * API is called and no real USB device is accessed. Mock Mode builds a folder
 * tree from test paths and reads locally generated MP3 fixtures only after an
 * explicit ENTER on a track.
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
const LABEL = process.argv[2] || 'usbmusic-stage0-qa-20261128';
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_CORE_PATH ||
    '/tmp/opencode/visual-qa-env/node_modules/playwright-core';
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const { chromium } = require(PLAYWRIGHT_PATH);

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mp3': 'audio/mpeg',
    '.jpg': 'image/jpeg'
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
        args: ['--no-sandbox', '--disable-dev-shm-usage',
            '--autoplay-policy=no-user-gesture-required']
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
        entry: Sections.currentTools()[0] && Sections.currentTools()[0].entry
    }));
    check('USB Music section lists the real player, the native Player probe and Music Player',
        report.section.key === 'usbmusic' && report.section.tools.length === 3 &&
        report.section.tools[0] === 'Моя музыка' &&
        report.section.tools[1] === 'Нативный Player API' &&
        report.section.tools[2] === 'Svyatogor Music Player' &&
        report.section.entry === 'usb-music.html', report.section);
    await session.context.close();

    session = await open('/usb-music.html', '?mock=1');
    await session.page.waitForFunction(() => window.UsbMusic && UsbMusic.runtime);
    report.before = await session.page.evaluate(() => ({
        mode: UsbMusic.mode,
        src: document.getElementById('usb-audio').src,
        paused: document.getElementById('usb-audio').paused,
        xhrCalls: window.__xhrCalls,
        status: document.getElementById('status').textContent,
        api: UsbMusic.api
    }));
    check('Player makes no USB call, metadata request or playback on load',
        report.before.mode === 'intro' && report.before.src === '' &&
        report.before.paused === true && report.before.xhrCalls.length === 0 &&
        report.before.api.picker === true, report.before);

    await session.page.keyboard.press('Enter');
    report.tree = await session.page.evaluate(() => ({
        mode: UsbMusic.mode,
        root: UsbMusic.items.map(item => item.name),
        queue: UsbMusic.queue.map(track => track.path),
        xhrCalls: window.__xhrCalls.length
    }));
    check('ENTER opens a hierarchical library without network or playback',
        report.tree.mode === 'browser' && report.tree.root[0] === 'mock' &&
        report.tree.queue.length === 4 && report.tree.xhrCalls === 0, report.tree);

    for (let i = 0; i < 5; i += 1) {
        await session.page.keyboard.press('Enter');
    }
    await session.page.waitForFunction(() =>
        document.getElementById('usb-audio').currentTime > 0.1,
        null, {timeout: 10000});
    report.play = await session.page.evaluate(() => ({
        mode: UsbMusic.mode,
        title: document.getElementById('usb-now-title').textContent,
        detail: document.getElementById('usb-now-detail').textContent,
        currentTime: document.getElementById('usb-audio').currentTime,
        duration: document.getElementById('usb-audio').duration,
        cover: !!document.querySelector('#usb-now-cover img'),
        progress: document.getElementById('usb-now-progress').textContent,
        xhrCalls: window.__xhrCalls.map(call => call.url),
        status: document.getElementById('status').textContent
    }));
    check('Nested folder selection plays a real local MP3 with parsed ID3 and cover',
        report.play.title === 'Юникод v2.4' &&
        report.play.detail.indexOf('Артист UTF-16') !== -1 &&
        report.play.currentTime > 0.1 && report.play.duration > 0 &&
        report.play.cover === true &&
        report.play.xhrCalls.length === 1 &&
        report.play.xhrCalls[0].indexOf('id3v24.mp3') !== -1 &&
        report.play.xhrCalls.every(url => url.indexOf('vk.com') === -1),
        report.play);

    const beforeSeek = report.play.currentTime;
    await session.page.keyboard.press('ArrowRight');
    await session.page.waitForFunction((value) =>
        document.getElementById('usb-audio').currentTime >= value + 3,
        beforeSeek, {timeout: 10000});
    report.seek = await session.page.evaluate(() => ({
        currentTime: document.getElementById('usb-audio').currentTime,
        status: document.getElementById('status').textContent
    }));
    check('RIGHT performs a real five-second seek through Runtime input',
        report.seek.currentTime >= beforeSeek + 3 &&
        report.seek.status.indexOf('ПЕРЕМОТКА') === 0, report.seek);

    await session.page.keyboard.press('o');
    report.pause = await session.page.evaluate(() => ({
        paused: document.getElementById('usb-audio').paused,
        status: document.getElementById('status').textContent
    }));
    check('PAUSE key actually pauses HTML5 Audio',
        report.pause.paused === true && report.pause.status === 'ПАУЗА', report.pause);

    await session.page.keyboard.press('w');
    await session.page.waitForFunction(() =>
        document.getElementById('usb-now-title').textContent === 'Только v1',
        null, {timeout: 10000});
    report.next = await session.page.evaluate(() => ({
        title: document.getElementById('usb-now-title').textContent,
        src: document.getElementById('usb-audio').src,
        queueIndex: UsbMusic.queueIndex,
        xhrCalls: window.__xhrCalls.length
    }));
    check('FF alias advances to the next track in the preserved queue',
        report.next.title === 'Только v1' && report.next.queueIndex === 1 &&
        report.next.src.indexOf('id3v1.mp3') !== -1 && report.next.xhrCalls === 2,
        report.next);

    await session.page.keyboard.press('q');
    await session.page.waitForFunction(() =>
        document.getElementById('usb-now-title').textContent === 'Юникод v2.4',
        null, {timeout: 10000});
    report.previous = await session.page.evaluate(() => ({
        title: document.getElementById('usb-now-title').textContent,
        queueIndex: UsbMusic.queueIndex
    }));
    check('RW alias returns to the previous track',
        report.previous.title === 'Юникод v2.4' && report.previous.queueIndex === 0,
        report.previous);

    await session.page.keyboard.press('s');
    report.stop = await session.page.evaluate(() => ({
        paused: document.getElementById('usb-audio').paused,
        currentTime: document.getElementById('usb-audio').currentTime,
        status: document.getElementById('status').textContent
    }));
    check('STOP releases playback and resets position',
        report.stop.paused === true && report.stop.currentTime === 0 &&
        report.stop.status === 'СТОП', report.stop);

    await session.page.keyboard.press('Escape');
    report.back = await session.page.evaluate(() => ({
        mode: UsbMusic.mode,
        folder: UsbMusic.folder && UsbMusic.folder.name,
        paused: document.getElementById('usb-audio').paused,
        xhrCalls: window.__xhrCalls.length
    }));
    check('RETURN stops audio and restores the previous folder state',
        report.back.mode === 'browser' && report.back.folder === 'Album 2' &&
        report.back.paused === true && report.back.xhrCalls === 2, report.back);

    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-player.png'),
        fullPage: true});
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
