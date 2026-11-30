/*
 * Svyatogor TV OS - shell UI QA (isolated harness).
 *
 * NOT part of the TV widget and never packed into the ZIP. Uses Playwright
 * Core, a local static server and injected Common stubs. The device-like run
 * records runSearchWidget arguments but never contacts a TV.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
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
        if (!full.startsWith(root)) {
            res.writeHead(403);
            res.end('forbidden');
            return;
        }
        fs.readFile(full, function (err, data) {
            if (err) {
                res.writeHead(404);
                res.end('not found');
                return;
            }
            res.writeHead(200, {
                'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
                'Cache-Control': 'no-store'
            });
            res.end(data);
        });
    });
}

function deviceStub() {
    return [
        'window.__runCount = 0;',
        'window.__launchArgs = [];',
        'window.Common = {API:{',
        'Widget:function(){',
        'this.sendReadyEvent=function(){};',
        'this.sendExitEvent=function(){};',
        'this.runSearchWidget=function(appId, extraInfo){',
        'window.__runCount++; window.__launchArgs.push([appId, extraInfo]);',
        '};',
        '},',
        'TVKeyValue:function(){',
        'this.KEY_LEFT=37;this.KEY_UP=38;this.KEY_RIGHT=39;this.KEY_DOWN=40;',
        'this.KEY_ENTER=13;this.KEY_RETURN=46;this.KEY_EXIT=8;this.KEY_GREEN=405;',
        '},',
        'Plugin:function(){}',
        '}};'
    ].join('\n');
}

function overlaps(a, b) {
    return a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 &&
           a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
}

function inside(child, parent) {
    return child.x >= parent.x - 1 && child.x + child.width <= parent.x + parent.width + 1 &&
           child.y >= parent.y - 1 && child.y + child.height <= parent.y + parent.height + 1;
}

(async function () {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({
        executablePath: CHROMIUM_PATH,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });
    const report = {checks: [], consoleErrors: [], pageErrors: []};

    function check(name, pass, details) {
        report.checks.push({name, pass: !!pass, details: details || null});
    }

    const context = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    const page = await context.newPage();
    page.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => report.pageErrors.push(err.message));
    await page.route('**/Common/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));

    // ---------------------------------------------------------------- Home
    await page.goto(base + '/index.html?mock=1', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.Main && Main.runtime && Main.runtime.state === 'ready' &&
            document.querySelectorAll('.home-card').length === 5;
    });

    const home = await page.evaluate(function () {
        const app = document.getElementById('app');
        const list = document.getElementById('sections-list');
        const cards = Array.prototype.slice.call(list.getElementsByClassName('home-card'));
        const rect = el => {
            const r = el.getBoundingClientRect();
            return {x: r.x, y: r.y, width: r.width, height: r.height};
        };
        return {
            labels: cards.map(el => el.querySelector('.card-label').textContent.trim()),
            text: document.getElementById('app').textContent.replace(/\s+/g, ' '),
            cardRects: cards.map(rect),
            listRect: rect(list),
            appScrollWidth: app.scrollWidth,
            appScrollHeight: app.scrollHeight,
            documentScrollWidth: document.documentElement.scrollWidth,
            labelFont: parseFloat(window.getComputedStyle(
                cards[0].querySelector('.card-label')).fontSize),
            detailFont: parseFloat(window.getComputedStyle(
                cards[0].querySelector('.card-detail')).fontSize),
            selectedIndex: Main.selectedIndex,
            clock: document.getElementById('clock').textContent.trim()
        };
    });
    check('home-five-cards',
        JSON.stringify(home.labels) === JSON.stringify(
            ['ТВ', 'Приложения', 'Медиа', 'Браузер', 'Система']), home.labels);
    check('home-no-developer-labels',
        !/SOAP|UPNP|RUNTIME|DIAGNOSTICS|VIEWPORT|SOURCE READ|API REGISTRY/i.test(home.text),
        home.text.slice(0, 180));
    check('home-one-system-card',
        home.labels.filter(label => label === 'Система').length === 1);
    check('home-960x540-no-overflow',
        home.appScrollWidth <= 960 && home.appScrollHeight <= 540 &&
        home.documentScrollWidth <= 960, home);
    check('home-cards-contained',
        home.cardRects.every(rect => inside(rect, home.listRect)) &&
        home.cardRects.every((rect, i) => i === 0 ||
            !overlaps(home.cardRects[i - 1], rect)));
    check('home-large-text', home.labelFont >= 18 && home.detailFont >= 11,
        {labelFont: home.labelFont, detailFont: home.detailFont});
    check('home-clock-present', home.clock.length > 0, home.clock);
    await page.screenshot({path: path.join(ARTIFACTS, 'shell-home-mock.png')});

    await page.keyboard.press('ArrowRight');
    check('home-right-moves-cards', await page.evaluate(() => Main.selectedIndex) === 1);
    await page.keyboard.press('ArrowLeft');
    check('home-left-moves-cards', await page.evaluate(() => Main.selectedIndex) === 0);
    await page.keyboard.press('ArrowDown');
    check('home-down-moves-cards', await page.evaluate(() => Main.selectedIndex) === 1);
    await page.keyboard.press('ArrowUp');
    check('home-up-moves-cards', await page.evaluate(() => Main.selectedIndex) === 0);
    await page.keyboard.press('Enter');
    const disabledStatus = await page.evaluate(() => document.getElementById('status').textContent);
    check('home-disabled-tv-is-honest', /ПОКА НЕДОСТУПНА/.test(disabledStatus), disabledStatus);

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.waitForURL(/section-applications\.html/, {timeout: 5000});
    await page.waitForFunction(function () {
        return window.Sections && Sections.runtime && Sections.tools.length === 3;
    });

    // ---------------------------------------------------------- Applications
    const apps = await page.evaluate(function () {
        const app = document.getElementById('app');
        return {
            names: Array.prototype.slice.call(document.querySelectorAll('.section-tool-name'))
                .map(el => el.textContent.trim()),
            title: document.getElementById('section-title').textContent.trim(),
            allowTVRead: Sections.runtime.config.allowTVRead,
            allowTVControl: Sections.runtime.config.allowTVControl,
            controlMock: Sections.runtime.config.controlMock,
            appScrollWidth: app.scrollWidth,
            appScrollHeight: app.scrollHeight
        };
    });
    check('applications-user-only',
        JSON.stringify(apps.names) === JSON.stringify(
            ['Samsung Full Browser', 'Svyatogor', 'Система']), apps.names);
    check('applications-no-diagnostics-tool',
        !apps.names.some(name => /Диагностик|SOAP|Runtime/i.test(name)), apps.names);
    check('applications-fail-closed',
        apps.allowTVRead === false && apps.allowTVControl === false &&
        apps.controlMock === true, apps);
    check('applications-960x540', apps.appScrollWidth <= 960 && apps.appScrollHeight <= 540, apps);
    await page.screenshot({path: path.join(ARTIFACTS, 'shell-applications-mock.png')});

    await page.keyboard.press('ArrowDown');
    check('applications-down-moves-item',
        await page.evaluate(() => Sections.selectedIndex) === 1);
    await page.keyboard.press('ArrowUp');
    check('applications-up-moves-item',
        await page.evaluate(() => Sections.selectedIndex) === 0);
    await page.keyboard.press('Enter');
    check('applications-browser-mock-blocked',
        /РЕЖИМЕ ПРОВЕРКИ/.test(await page.evaluate(() =>
            document.getElementById('status').textContent)));
    await page.keyboard.press('Escape');
    await page.waitForURL(/index\.html/, {timeout: 5000});
    const restored = await page.evaluate(function () {
        return {
            index: Main.selectedIndex,
            label: Main.cards[Main.selectedIndex].label
        };
    });
    check('home-focus-restored', restored.index === 1 && restored.label === 'Приложения', restored);

    // ----------------------------------------------------------------- Media
    await page.goto(base + '/section-media.html?mock=1', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.Sections && Sections.runtime && Sections.tools.length === 1;
    });
    const media = await page.evaluate(function () {
        const app = document.getElementById('app');
        return {
            names: Array.prototype.slice.call(document.querySelectorAll('.section-tool-name'))
                .map(el => el.textContent.trim()),
            disabled: Sections.tools[0].disabled === true,
            appScrollWidth: app.scrollWidth,
            appScrollHeight: app.scrollHeight
        };
    });
    check('media-honest-empty-state',
        media.names[0] === 'Фото и видео' && media.disabled === true, media);
    check('media-960x540', media.appScrollWidth <= 960 && media.appScrollHeight <= 540, media);
    await page.screenshot({path: path.join(ARTIFACTS, 'shell-media-mock.png')});

    // ---------------------------------------------------------------- System
    await page.goto(base + '/section-system.html?mock=1', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.Sections && Sections.runtime && Sections.config.groups.length === 6;
    });
    const system = await page.evaluate(function () {
        const app = document.getElementById('app');
        const entries = [];
        Sections.config.groups.forEach(function (group) {
            group.items.forEach(function (item) { entries.push(item.entry); });
        });
        return {
            groupCount: document.querySelectorAll('.system-group').length,
            itemCount: document.querySelectorAll('.section-tool').length,
            destinations: Array.from(new Set(entries)).sort(),
            appScrollWidth: app.scrollWidth,
            appScrollHeight: app.scrollHeight,
            groupRect: document.getElementById('system-groups').getBoundingClientRect().toJSON(),
            itemRect: document.getElementById('section-tools').getBoundingClientRect().toJSON()
        };
    });
    const requiredDestinations = [
        'apps.html', 'control.html', 'diagnostics.html', 'native-read.html',
        'runtime-apps.html', 'soap-read.html', 'sources.html', 'system.html',
        'system-imageviewer.html', 'system-apps.html'
    ];
    check('system-six-groups', system.groupCount === 6, system.groupCount);
    check('system-all-diagnostics-present',
        requiredDestinations.every(url => system.destinations.indexOf(url) !== -1),
        system.destinations);
    check('system-960x540',
        system.appScrollWidth <= 960 && system.appScrollHeight <= 540 &&
        !overlaps(system.groupRect, system.itemRect), system);
    await page.screenshot({path: path.join(ARTIFACTS, 'shell-system-mock.png')});

    await page.keyboard.press('ArrowRight');
    check('system-right-switches-group',
        await page.evaluate(() => Sections.groupIndex) === 1);
    await page.keyboard.press('ArrowDown');
    check('system-down-moves-item',
        await page.evaluate(() => Sections.selectedIndex) === 1);
    await page.keyboard.press('Enter');
    await page.waitForURL(/diagnostics\.html/, {timeout: 5000});
    const openedUrl = page.url();
    check('system-tool-keeps-focus-query',
        /group=1/.test(openedUrl) && /item=1/.test(openedUrl), openedUrl);
    await page.keyboard.press('Escape');
    await page.waitForURL(/section-system\.html/, {timeout: 5000});
    const systemRestored = await page.evaluate(function () {
        return {group: Sections.groupIndex, item: Sections.selectedIndex};
    });
    check('system-focus-restored',
        systemRestored.group === 1 && systemRestored.item === 1, systemRestored);

    // --------------------------------------------- Device-like browser launch
    const deviceContext = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    const devicePage = await deviceContext.newPage();
    devicePage.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push('device: ' + msg.text());
    });
    devicePage.on('pageerror', err => report.pageErrors.push('device: ' + err.message));
    await devicePage.route('**/Common/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: deviceStub()
    }));
    await devicePage.goto(base + '/index.html', {waitUntil: 'networkidle'});
    await devicePage.waitForFunction(function () {
        return window.Main && Main.runtime && Main.runtime.state === 'ready';
    });
    await devicePage.evaluate(function () {
        document.getElementById('remote-focus').focus();
    });
    for (let i = 0; i < 3; i += 1) {
        await devicePage.keyboard.press('ArrowRight');
    }
    check('device-browser-card-focused',
        await devicePage.evaluate(() => Main.selectedIndex) === 3);
    await devicePage.keyboard.press('Enter');
    const launch = await devicePage.evaluate(function () {
        return {
            count: window.__runCount,
            args: window.__launchArgs,
            status: document.getElementById('status').textContent
        };
    });
    check('device-browser-launch-arguments',
        launch.count === 1 &&
        JSON.stringify(launch.args) === JSON.stringify(
            [['29_fullbrowser', 'http://www.google.com']]), launch);
    check('device-browser-status-is-request-only',
        /ОТКРЫВАЕТСЯ/.test(launch.status) && !/УСПЕШНО|ОТКРЫТО/.test(launch.status),
        launch.status);
    await devicePage.screenshot({path: path.join(ARTIFACTS, 'shell-browser-device.png')});

    await deviceContext.close();
    await context.close();
    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const failed = report.checks.filter(item => !item.pass);
    report.summary = {
        total: report.checks.length,
        passed: report.checks.length - failed.length,
        failed: failed.length,
        consoleErrors: report.consoleErrors.length,
        pageErrors: report.pageErrors.length
    };
    fs.writeFileSync(path.join(ARTIFACTS, 'shell-qa-report.json'),
        JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report.summary, null, 2));
    if (failed.length || report.consoleErrors.length || report.pageErrors.length) {
        console.log(JSON.stringify({
            failed: failed,
            consoleErrors: report.consoleErrors,
            pageErrors: report.pageErrors
        }, null, 2));
        process.exitCode = 1;
    }
}());
