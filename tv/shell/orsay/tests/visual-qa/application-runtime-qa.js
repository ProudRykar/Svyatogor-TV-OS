/*
 * Svyatogor TV OS - Application Runtime screen browser QA.
 *
 * NOT packed into the widget ZIP. Uses Playwright Core, a local HTTP server
 * and Common API stubs. No TV API, network request or external launch occurs.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'application-runtime';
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
            res.writeHead(403); res.end('forbidden'); return;
        }
        fs.readFile(full, function (err, data) {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, {
                'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
                'Cache-Control': 'no-store'
            });
            res.end(data);
        });
    });
}

function commonStubScript() {
    return function () {
        function Widget() {
            this.sendReadyEvent = function () {};
            this.sendExitEvent = function () {};
        }
        function TVKeyValue() {
            this.KEY_LEFT = 37;
            this.KEY_UP = 38;
            this.KEY_RIGHT = 39;
            this.KEY_DOWN = 40;
            this.KEY_ENTER = 13;
            this.KEY_RETURN = 46;
            this.KEY_EXIT = 8;
        }
        window.Common = {API: {Widget: Widget, TVKeyValue: TVKeyValue}};
    };
}

async function prepareContext(browser, base, report) {
    const context = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    await context.addInitScript(commonStubScript());
    await context.route('**/Common/API/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    await context.route('**/webapis.js', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    return context;
}

function attachDiagnostics(page, base, report) {
    page.on('request', request => {
        if (request.url().indexOf(base) !== 0 &&
                request.url().indexOf('data:') !== 0) {
            report.badRequests.push(request.url());
        }
    });
    page.on('response', response => {
        if (response.status() >= 400) {
            report.badResponses.push(response.status() + ' ' + response.url());
        }
    });
    page.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => report.pageErrors.push(err.message));
}

async function run() {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({
        executablePath: CHROMIUM_PATH,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });
    const report = {
        label: LABEL,
        badRequests: [],
        badResponses: [],
        consoleErrors: [],
        pageErrors: [],
        steps: {}
    };
    const context = await prepareContext(browser, base, report);
    const page = await context.newPage();
    await page.route('**/favicon.ico', route => route.fulfill({status: 204}));
    attachDiagnostics(page, base, report);

    await page.goto(base + '/runtime-apps.html', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.RuntimeApps && RuntimeApps.runtime &&
            RuntimeApps.getApps().length === 6;
    });

    report.steps.initial = await page.evaluate(function () {
        const snapshot = RuntimeApps.runtime.application.getSnapshot();
        return {
            mockMode: RuntimeApps.mockMode,
            allowTVRead: RuntimeApps.runtime.config.allowTVRead,
            allowTVControl: RuntimeApps.runtime.config.allowTVControl,
            controlMock: RuntimeApps.runtime.config.controlMock,
            appCount: snapshot.apps.length,
            ids: snapshot.apps.map(function (app) { return app.id; }),
            states: snapshot.states,
            activeId: snapshot.activeId,
            eventCount: snapshot.events.length,
            rows: document.querySelectorAll('.runtime-app-row').length
        };
    });

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    report.steps.launch = await page.evaluate(function () {
        const snapshot = RuntimeApps.runtime.application.getSnapshot();
        return {
            selected: RuntimeApps.selectedIndex,
            activeId: snapshot.activeId,
            state: snapshot.states.system,
            lastResult: RuntimeApps.lastResult.status,
            eventNames: RuntimeApps.receivedEvents.slice(-6)
        };
    });

    await page.keyboard.press('ArrowRight');
    report.steps.switch = await page.evaluate(function () {
        const snapshot = RuntimeApps.runtime.application.getSnapshot();
        return {
            selected: RuntimeApps.selectedIndex,
            activeId: snapshot.activeId,
            systemState: snapshot.states.system,
            lastResult: RuntimeApps.lastResult.status,
            eventNames: RuntimeApps.receivedEvents.slice(-8)
        };
    });

    await page.keyboard.press('Enter');
    report.steps.repeat = await page.evaluate(function () {
        return {
            status: RuntimeApps.lastResult.status,
            activeId: RuntimeApps.runtime.application.getActive().id
        };
    });
    await page.screenshot({path: path.join(ARTIFACTS, LABEL + '-real.png')});

    await page.keyboard.press('Backspace');
    report.steps.exit = await page.evaluate(function () {
        return {
            status: document.getElementById('status').textContent,
            url: window.location.pathname
        };
    });

    await page.keyboard.press('Delete');
    await page.waitForURL('**/index.html', {waitUntil: 'networkidle'});
    report.steps.return = await page.evaluate(function () {
        return {url: window.location.pathname};
    });
    report.steps.home = await page.evaluate(function () {
        function labels(selector) {
            return Array.prototype.map.call(
                document.querySelectorAll(selector),
                function (element) { return element.textContent; });
        }
        return {
            apps: labels('#apps-list .home-card .card-label'),
            sections: labels('#sections-list .home-card .card-label')
        };
    });

    const mockContext = await prepareContext(browser, base, report);
    const mockPage = await mockContext.newPage();
    await mockPage.route('**/favicon.ico', route => route.fulfill({status: 204}));
    attachDiagnostics(mockPage, base, report);
    await mockPage.goto(base + '/runtime-apps.html?mock=1', {waitUntil: 'networkidle'});
    await mockPage.waitForFunction(function () {
        return window.RuntimeApps && RuntimeApps.getApps().length === 6;
    });
    report.steps.mock = await mockPage.evaluate(function () {
        const snapshot = RuntimeApps.runtime.application.getSnapshot();
        return {
            mockMode: RuntimeApps.mockMode,
            activeId: snapshot.activeId,
            appCount: snapshot.apps.length,
            allowTVRead: RuntimeApps.runtime.config.allowTVRead,
            allowTVControl: RuntimeApps.runtime.config.allowTVControl,
            status: document.getElementById('status').textContent
        };
    });
    await mockPage.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png')});

    const s = report.steps;
    report.pass =
        s.initial.mockMode === false &&
        s.initial.appCount === 6 &&
        s.initial.ids.join(',') === 'home,system,diagnostics,vk-music,usb-music,music-player' &&
        s.initial.activeId === null &&
        s.initial.eventCount === 0 &&
        s.initial.rows === 6 &&
        s.initial.allowTVRead === false &&
        s.initial.allowTVControl === false &&
        s.initial.controlMock === true &&
        s.launch.activeId === 'system' &&
        s.launch.state === 'RUNNING' &&
        s.launch.lastResult === 'RUNNING' &&
        s.launch.eventNames.indexOf('app:launch') !== -1 &&
        s.launch.eventNames.indexOf('app:activate') !== -1 &&
        s.switch.activeId === 'diagnostics' &&
        s.switch.systemState === 'RUNNING' &&
        s.switch.lastResult === 'SWITCHED' &&
        s.switch.eventNames.indexOf('app:deactivate') !== -1 &&
        s.switch.eventNames.indexOf('app:switch') !== -1 &&
        s.repeat.status === 'ALREADY_ACTIVE' &&
        s.repeat.activeId === 'diagnostics' &&
        s.exit.url === '/runtime-apps.html' &&
        s.exit.status.indexOf('EXIT') !== -1 &&
        s.return.url === '/index.html' &&
        // The viewer Home Screen no longer exposes internal runtime apps.
        s.home.apps.length === 0 &&
        s.home.sections.indexOf('Приложения') !== -1 &&
        s.home.sections.indexOf('Браузер') !== -1 &&
        s.home.sections.indexOf('Система') !== -1 &&
        s.mock.mockMode === true &&
        s.mock.activeId === null &&
        s.mock.appCount === 6 &&
        s.mock.allowTVRead === false &&
        s.mock.allowTVControl === false &&
        s.mock.status.indexOf('NO SAMSUNG API') !== -1 &&
        report.badRequests.length === 0 &&
        report.badResponses.length === 0 &&
        report.consoleErrors.length === 0 &&
        report.pageErrors.length === 0;

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));
    console.log('registered apps:', s.initial.ids.join(','));
    console.log('active before ENTER:', s.initial.activeId,
        'after ENTER:', s.launch.activeId,
        'after RIGHT:', s.switch.activeId);
    console.log('bad requests:', report.badRequests.length);
    console.log('bad responses:', report.badResponses.length);
    console.log('console JS errors:', report.consoleErrors.length);
    console.log('page errors:', report.pageErrors.length);
    console.log('PASS:', report.pass);

    await browser.close();
    server.close();
    if (!report.pass) { process.exit(1); }
}

run().catch(function (error) {
    console.error(error);
    process.exit(1);
});
