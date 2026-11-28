/*
 * Svyatogor TV OS - Apps screen browser QA.
 *
 * NOT packed into the widget ZIP. Uses Playwright Core, a local HTTP server
 * and Common API stubs. No app launch or network operation is possible.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'apps';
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
            this.KEY_UP = 38;
            this.KEY_DOWN = 40;
            this.KEY_ENTER = 13;
            this.KEY_RETURN = 46;
            this.KEY_EXIT = 8;
        }
        window.Common = {API: {Widget: Widget, TVKeyValue: TVKeyValue}};
        window.__appsQa = {navigationCalls: 0};
        const originalHref = window.location.href;
        void originalHref;
    };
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

    const page = await context.newPage();
    await page.route('**/favicon.ico', route => route.fulfill({status: 204}));
    page.on('response', response => {
        if (response.status() >= 400) {
            report.badResponses.push(response.status() + ' ' + response.url());
        }
    });
    page.on('request', request => {
        if (request.url().indexOf(base) !== 0 &&
                request.url().indexOf('data:') !== 0) {
            report.badRequests.push(request.url());
        }
    });
    page.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => report.pageErrors.push(err.message));

    await page.goto(base + '/apps.html', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.Apps && Apps.runtime && Apps.rows.length === 10;
    });

    report.steps.initial = await page.evaluate(function () {
        return {
            mockMode: Apps.mockMode,
            allowTVRead: Apps.runtime.config.allowTVRead,
            allowTVControl: Apps.runtime.config.allowTVControl,
            controlMock: Apps.runtime.config.controlMock,
            catalogStatus: Apps.catalog.status,
            appCount: Apps.catalog.apps.length,
            launchCalls: Apps.launchCalls,
            managerAttempts: Apps.runtime.apps.launchAttempts,
            rows: Apps.rows.map(function (row) {
                return {name: row.name, status: row.status, action: row.action || ''};
            })
        };
    });

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    report.steps.navigation = await page.evaluate(function () {
        return {
            selected: Apps.selectedIndex,
            focus: document.getElementById('apps-focus-title').textContent,
            launchCalls: Apps.launchCalls
        };
    });

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    report.steps.launch = await page.evaluate(function () {
        return {
            launchCalls: Apps.launchCalls,
            managerAttempts: Apps.runtime.apps.launchAttempts,
            status: document.getElementById('status').textContent,
            focus: document.getElementById('apps-focus-title').textContent
        };
    });
    await page.screenshot({path: path.join(ARTIFACTS, LABEL + '-real.png')});

    await page.keyboard.press('Backspace');
    report.steps.exit = await page.evaluate(function () {
        return {
            status: document.getElementById('status').textContent,
            url: window.location.pathname,
            launchCalls: Apps.launchCalls
        };
    });

    await page.keyboard.press('Delete');
    await page.waitForURL('**/index.html', {waitUntil: 'networkidle'});
    report.steps.return = await page.evaluate(function () {
        return {url: window.location.pathname};
    });

    const mockContext = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    await mockContext.addInitScript(commonStubScript());
    await mockContext.route('**/Common/API/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    await mockContext.route('**/webapis.js', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    const mockPage = await mockContext.newPage();
    await mockPage.route('**/favicon.ico', route => route.fulfill({status: 204}));
    mockPage.on('response', response => {
        if (response.status() >= 400) {
            report.badResponses.push(response.status() + ' ' + response.url());
        }
    });
    mockPage.on('request', request => {
        if (request.url().indexOf(base) !== 0 &&
                request.url().indexOf('data:') !== 0) {
            report.badRequests.push(request.url());
        }
    });
    mockPage.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    mockPage.on('pageerror', err => report.pageErrors.push(err.message));

    await mockPage.goto(base + '/apps.html?mock=1', {waitUntil: 'networkidle'});
    await mockPage.waitForFunction(function () {
        return window.Apps && Apps.rows.length === 10;
    });
    report.steps.mock = await mockPage.evaluate(function () {
        return {
            mockMode: Apps.mockMode,
            catalogStatus: Apps.catalog.status,
            appCount: Apps.catalog.apps.length,
            launchCalls: Apps.launchCalls,
            status: document.getElementById('status').textContent
        };
    });
    await mockPage.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png')});

    const s = report.steps;
    report.pass =
        s.initial.mockMode === false &&
        s.initial.allowTVRead === false &&
        s.initial.allowTVControl === false &&
        s.initial.controlMock === false &&
        s.initial.catalogStatus === 'UNSUPPORTED' &&
        s.initial.appCount === 0 &&
        s.initial.launchCalls === 0 &&
        s.initial.managerAttempts === 0 &&
        s.initial.rows.length === 10 &&
        s.initial.rows[1].status === 'EMPTY' &&
        s.initial.rows[2].action === 'launch' &&
        s.navigation.launchCalls === 0 &&
        s.navigation.selected === 1 &&
        s.launch.launchCalls === 1 &&
        s.launch.managerAttempts === 1 &&
        s.launch.status.indexOf('LAUNCH BLOCKED') !== -1 &&
        s.launch.focus.indexOf('UNSUPPORTED') !== -1 &&
        s.exit.url === '/apps.html' &&
        s.exit.launchCalls === 1 &&
        s.exit.status.indexOf('EXIT') !== -1 &&
        s.return.url === '/index.html' &&
        s.mock.mockMode === true &&
        s.mock.catalogStatus === 'UNSUPPORTED' &&
        s.mock.appCount === 0 &&
        s.mock.launchCalls === 0 &&
        s.mock.status.indexOf('NO APP OPERATIONS') !== -1 &&
        report.badRequests.length === 0 &&
        report.badResponses.length === 0 &&
        report.consoleErrors.length === 0 &&
        report.pageErrors.length === 0;

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));
    console.log('rows:', s.initial.rows.length);
    console.log('launch calls before ENTER:', s.initial.launchCalls,
        'after ENTER:', s.launch.launchCalls);
    console.log('bad requests:', report.badRequests.length);
    console.log('bad responses:', report.badResponses);
    console.log('console JS errors:', report.consoleErrors);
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
