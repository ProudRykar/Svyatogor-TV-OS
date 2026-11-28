/*
 * Svyatogor TV OS - section navigation visual QA (isolated harness).
 *
 * Not part of the TV widget and never packed into the ZIP. Uses the existing
 * Playwright Core dev environment and serves the real project over localhost.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'sections';
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_CORE_PATH ||
    '/tmp/opencode/visual-qa-env/node_modules/playwright-core';
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const { chromium } = require(PLAYWRIGHT_PATH);

const SECTIONS = [
    {key: 'diagnostics', title: 'Диагностика', tools: 4, next: 'system'},
    {key: 'system', title: 'Система', tools: 3, next: 'control'},
    {key: 'control', title: 'Управление', tools: 2, next: 'applications'},
    {key: 'applications', title: 'Приложения', tools: 7, next: 'media'},
    {key: 'media', title: 'Мультимедиа', tools: 1, next: 'diagnostics'}
];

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
        if (!full.startsWith(root)) {
            res.writeHead(403); res.end('forbidden'); return;
        }
        fs.readFile(full, function (err, data) {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, {'Content-Type': MIME[path.extname(full)] ||
                'application/octet-stream', 'Cache-Control': 'no-store'});
            res.end(data);
        });
    });
}

(async function () {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    global.__qaServer = server;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = 'http://127.0.0.1:' + port;
    const browser = await chromium.launch({
        executablePath: CHROMIUM_PATH,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });
    global.__qaBrowser = browser;

    const report = {label: LABEL, sections: [], consoleErrors: [], pageErrors: []};
    const context = await browser.newContext({viewport: {width: 960, height: 540}});
    const page = await context.newPage();
    page.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => report.pageErrors.push(err.message));
    await page.route('**/Common/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));

    for (const definition of SECTIONS) {
        await page.goto(base + '/section-' + definition.key + '.html?mock=1',
            {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.Sections && Sections.runtime &&
                Sections.runtime.state === 'ready' && Sections.tools.length > 0;
        });
        const observed = await page.evaluate(function () {
            const app = document.getElementById('app').getBoundingClientRect();
            return {
                key: Sections.key,
                title: document.getElementById('section-title').innerHTML,
                toolCount: Sections.tools.length,
                focusedCount: document.querySelectorAll('.section-tool.focused').length,
                selectedIndex: Sections.selectedIndex,
                mock: Sections.mockMode,
                allowTVRead: Sections.runtime.config.allowTVRead,
                allowTVControl: Sections.runtime.config.allowTVControl,
                controlMock: Sections.runtime.config.controlMock,
                status: document.getElementById('status').innerHTML,
                appWidth: Math.round(app.width),
                appHeight: Math.round(app.height),
                appScrollWidth: document.getElementById('app').scrollWidth,
                appScrollHeight: document.getElementById('app').scrollHeight,
                registeredStatus: (function () {
                    const rows = document.querySelectorAll('.section-tool-status');
                    for (let i = 0; i < rows.length; i += 1) {
                        if (rows[i].innerHTML.indexOf('ЗАРЕГИСТРИРОВАНО') !== -1) {
                            return rows[i].innerHTML;
                        }
                    }
                    return '';
                })(),
                activeStatus: (function () {
                    const rows = document.querySelectorAll('.section-tool-status');
                    for (let i = 0; i < rows.length; i += 1) {
                        if (rows[i].innerHTML.indexOf('НЕТ АКТИВНОГО') !== -1 ||
                                rows[i].innerHTML.indexOf('RUNNING') !== -1) {
                            return rows[i].innerHTML;
                        }
                    }
                    return '';
                })()
            };
        });
        await page.screenshot({path: path.join(ARTIFACTS,
            LABEL + '-' + definition.key + '.png')});
        await page.keyboard.press('ArrowDown');
        observed.afterDown = await page.evaluate(() => Sections.selectedIndex);
        await Promise.all([
            page.waitForURL(new RegExp('section-' + definition.next + '\\.html')),
            page.keyboard.press('ArrowRight')
        ]);
        observed.afterRight = await page.evaluate(() => Sections.key);
        report.sections.push({expected: definition, observed: observed});
    }

    // Tool navigation and return-to-section path.
    await page.goto(base + '/section-control.html?mock=1', {waitUntil: 'networkidle'});
    await page.waitForFunction(() => window.Sections && Sections.tools.length === 2);
    await page.keyboard.press('ArrowDown');
    await Promise.all([
        page.waitForURL(/\/sources\.html/),
        page.keyboard.press('Enter')
    ]);
    const sources = await page.evaluate(function () {
        return {
            rows: document.querySelectorAll('.source-row').length,
            mock: Sources.mockMode,
            controlMock: Sources.runtime.config.controlMock,
            allowTVControl: Sources.runtime.config.allowTVControl
        };
    });
    await Promise.all([
        page.waitForURL(/section-control\.html/),
        page.keyboard.press('Escape')
    ]);
    report.sources = {observed: sources, returned: page.url()};

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const failures = [];
    report.sections.forEach(function (entry) {
        const expected = entry.expected;
        const observed = entry.observed;
        if (observed.key !== expected.key) failures.push('wrong section key: ' + expected.key);
        if (observed.title !== expected.title) failures.push('wrong title: ' + expected.key);
        if (observed.toolCount !== expected.tools) failures.push('wrong tool count: ' + expected.key);
        if (observed.focusedCount !== 1) failures.push('focus missing: ' + expected.key);
        if (!observed.mock) failures.push('mock mode missing: ' + expected.key);
        if (observed.allowTVRead !== false || observed.allowTVControl !== false ||
                observed.controlMock !== true) {
            failures.push('unsafe runtime config: ' + expected.key);
        }
        if (observed.appWidth !== 960 || observed.appHeight !== 540 ||
                observed.appScrollWidth > 960 || observed.appScrollHeight > 540) {
            failures.push('viewport overflow: ' + expected.key);
        }
        const expectedDown = expected.tools > 1 ? 1 : 0;
        if (observed.afterDown !== expectedDown) {
            failures.push('DOWN navigation failed: ' + expected.key);
        }
        if (observed.afterRight !== expected.next) {
            failures.push('RIGHT section navigation failed: ' + expected.key);
        }
    });
    if (report.sections[3] && report.sections[3].observed.registeredStatus !==
            '3 ЗАРЕГИСТРИРОВАНО') {
        failures.push('registered app status missing');
    }
    if (report.sections[3] && report.sections[3].observed.activeStatus !== 'НЕТ АКТИВНОГО') {
        failures.push('active app status missing');
    }
    if (report.sources.observed.rows !== 7 || report.sources.observed.mock !== true ||
            report.sources.observed.controlMock !== true ||
            report.sources.observed.allowTVControl !== false) {
        failures.push('sources page unsafe or empty');
    }
    if (report.sources.returned.indexOf('section-control.html') === -1) {
        failures.push('sources RETURN did not restore section');
    }
    failures.push.apply(failures, report.consoleErrors.map(e => 'console: ' + e));
    failures.push.apply(failures, report.pageErrors.map(e => 'page: ' + e));

    const text = ['SECTIONS QA · ' + LABEL,
        'sections: ' + report.sections.length,
        'sources: ' + JSON.stringify(report.sources),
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
