/*
 * Svyatogor TV OS - VK Music Stage 0 visual QA.
 *
 * Isolated local-browser harness. No TV widget is installed, no Samsung API is
 * called and no VK endpoint is contacted. The companion endpoints are served
 * by this harness only to verify explicit ENTER-driven widget behavior.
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
const LABEL = process.argv[2] || 'vkmusic-stage0-qa-20261128';
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_CORE_PATH ||
    '/tmp/opencode/visual-qa-env/node_modules/playwright-core';
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const { chromium } = require(PLAYWRIGHT_PATH);

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4'
};

function serve(root) {
    return http.createServer(function (req, res) {
        const parsed = new URL(req.url, 'http://127.0.0.1');
        let pathname = decodeURIComponent(parsed.pathname);

        if (pathname === '/api/health') {
            const body = JSON.stringify({ok: true, stage: '0', catalog: 'UNSUPPORTED'});
            res.writeHead(200, {'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store'});
            res.end(body);
            return;
        }
        if (pathname.indexOf('/Common/') === 0) {
            res.writeHead(200, {'Content-Type': 'application/javascript'});
            res.end('');
            return;
        }
        if (pathname.indexOf('/audio/') === 0) {
            pathname = '/assets' + pathname;
        }

        let rel = pathname;
        if (rel === '/' || rel === '') rel = '/index.html';
        const full = path.resolve(root, '.' + rel);
        if (!full.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
        fs.readFile(full, function (err, data) {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            const headers = {'Content-Type': MIME[path.extname(full)] ||
                'application/octet-stream', 'Cache-Control': 'no-store',
                'Accept-Ranges': 'bytes'};
            const range = req.headers.range;
            const match = range && /^bytes=(\d+)-(\d+)$/.exec(range);
            if (match) {
                const start = Number(match[1]);
                const end = Math.min(Number(match[2]), data.length - 1);
                const chunk = data.subarray(start, end + 1);
                headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + data.length;
                headers['Content-Length'] = chunk.length;
                res.writeHead(206, headers);
                res.end(chunk);
                return;
            }
            headers['Content-Length'] = data.length;
            res.writeHead(200, headers);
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

    let session = await open('/index.html', '?mock=1');
    await session.page.waitForFunction(() => window.Main && Main.cards.length === 6);
    report.home = await session.page.evaluate(() => ({
        labels: Array.from(document.querySelectorAll('.card-label')).map(el => el.textContent),
        selected: Main.getSelectedCard().sectionId,
        xhrCalls: window.__xhrCalls
    }));
    check('Home shows VK Music as a real section card and no network request',
        report.home.labels[0] === 'VK Music' && report.home.labels[1] === 'Музыка' &&
        report.home.selected === 'vkmusic' && report.home.xhrCalls.length === 0,
        report.home);
    await session.context.close();

    session = await open('/section-vkmusic.html', '?mock=1');
    await session.page.waitForFunction(() => window.Sections && Sections.runtime);
    report.section = await session.page.evaluate(() => ({
        key: Sections.key,
        tools: Sections.currentTools().map(tool => tool.name),
        statuses: Sections.currentTools().map(tool => tool.status)
    }));
    check('VK Music section lists only Stage 0 status and audio test',
        report.section.key === 'vkmusic' && report.section.tools.length === 2 &&
        report.section.tools[0] === 'Stage 0 статус' &&
        report.section.tools[1] === 'Тест аудио', report.section);
    await session.context.close();

    const companionQuery = '?mock=1&companion=' + encodeURIComponent(base);
    session = await open('/audio-test.html', companionQuery);
    await session.page.waitForFunction(() => window.AudioTest && AudioTest.runtime);
    report.audioBefore = await session.page.evaluate(() => ({
        src: document.getElementById('audio-player').src,
        paused: document.getElementById('audio-player').paused,
        xhrCalls: window.__xhrCalls,
        status: document.getElementById('status').textContent
    }));
    check('Audio page does not set a source, play or call network on load',
        report.audioBefore.src === '' && report.audioBefore.paused === true &&
        report.audioBefore.xhrCalls.length === 0 &&
        report.audioBefore.status.indexOf('MOCK') === 0, report.audioBefore);

    await session.page.keyboard.press('Enter');
    await session.page.waitForFunction(() =>
        document.getElementById('audio-player').currentTime > 0.1,
        null, {timeout: 10000});
    report.audioAfter = await session.page.evaluate(() => ({
        currentTime: document.getElementById('audio-player').currentTime,
        status: document.getElementById('status').textContent,
        rowStatus: AudioTest.rows[0].status,
        xhrCalls: window.__xhrCalls
    }));
    check('ENTER starts a generated tone and playback event is observed',
        report.audioAfter.currentTime > 0.1 &&
        report.audioAfter.status.indexOf('ВОСПРОИЗВЕДЕНИЕ ПОДТВЕРЖДЕНО') === 0 &&
        report.audioAfter.rowStatus === 'ЗВУК ИДЁТ' &&
        report.audioAfter.xhrCalls.every(call => call.url.indexOf('vk.com') === -1),
        report.audioAfter);

    await session.page.keyboard.press('s');
    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    await session.page.waitForFunction(() =>
        AudioTest.rows[1].status === 'ЗВУК ИДЁТ' &&
        document.getElementById('audio-player').currentTime > 0.1,
        null, {timeout: 10000});
    report.mp3 = await session.page.evaluate(() => ({
        currentTime: document.getElementById('audio-player').currentTime,
        status: document.getElementById('status').textContent,
        rowStatus: AudioTest.rows[1].status
    }));
    check('MP3 test tone reaches real playback, not just load',
        report.mp3.currentTime > 0.1 && report.mp3.rowStatus === 'ЗВУК ИДЁТ' &&
        report.mp3.status.indexOf('ВОСПРОИЗВЕДЕНИЕ ПОДТВЕРЖДЕНО') === 0, report.mp3);

    await session.page.keyboard.press('s');
    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    await session.page.waitForFunction(() =>
        AudioTest.rows[2].status === 'ЗВУК ИДЁТ' &&
        document.getElementById('audio-player').currentTime > 0.1,
        null, {timeout: 10000});
    report.aac = await session.page.evaluate(() => ({
        currentTime: document.getElementById('audio-player').currentTime,
        status: document.getElementById('status').textContent,
        rowStatus: AudioTest.rows[2].status
    }));
    check('AAC/MP4 test tone reaches real playback, not just load',
        report.aac.currentTime > 0.1 && report.aac.rowStatus === 'ЗВУК ИДЁТ' &&
        report.aac.status.indexOf('ВОСПРОИЗВЕДЕНИЕ ПОДТВЕРЖДЕНО') === 0, report.aac);

    await session.page.keyboard.press('s');
    await session.page.keyboard.press('ArrowDown');
    await session.page.keyboard.press('Enter');
    await session.page.waitForFunction(() => {
        const text = document.getElementById('status').textContent;
        return text.indexOf('RANGE 206') === 0 ||
            text.indexOf('RANGE ИГНОРИРОВАН') === 0 ||
            text.indexOf('RANGE ОШИБКА') === 0;
    }, null, {timeout: 10000});
    report.range = await session.page.evaluate(() => ({
        status: document.getElementById('status').textContent,
        xhrCalls: window.__xhrCalls
    }));
    check('Range probe uses one GET and reports 206 without playback',
        report.range.status.indexOf('RANGE 206') === 0 &&
        report.range.xhrCalls.length === 1 &&
        report.range.xhrCalls[0].method === 'GET' &&
        report.range.xhrCalls[0].url.indexOf('/audio/tone-wav.wav') !== -1 &&
        report.range.xhrCalls.every(call => call.method !== 'POST'),
        report.range);
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-audio.png'),
        fullPage: true});
    await session.context.close();

    session = await open('/vk-music.html', companionQuery);
    await session.page.waitForFunction(() => window.VkMusic && VkMusic.runtime);
    report.statusBefore = await session.page.evaluate(() => ({
        xhrCalls: window.__xhrCalls.length,
        rows: VkMusic.rows.map(row => row.status)
    }));
    check('Stage 0 status page makes no request on load',
        report.statusBefore.xhrCalls === 0 && report.statusBefore.rows.length === 3,
        report.statusBefore);
    await session.page.keyboard.press('Enter');
    await session.page.waitForFunction(() =>
        document.getElementById('status').textContent.indexOf('COMPANION OK') !== -1,
        null, {timeout: 10000});
    report.statusAfter = await session.page.evaluate(() => ({
        status: document.getElementById('status').textContent,
        xhrCalls: window.__xhrCalls
    }));
    check('ENTER health check reaches only the local companion',
        report.statusAfter.status.indexOf('MOCK · COMPANION OK') === 0 &&
        report.statusAfter.xhrCalls.length === 1 &&
        report.statusAfter.xhrCalls[0].url.indexOf('/api/health') !== -1 &&
        report.statusAfter.xhrCalls.every(call => call.url.indexOf('vk.com') === -1),
        report.statusAfter);
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-status.png'),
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
