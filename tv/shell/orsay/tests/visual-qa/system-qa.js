/*
 * Svyatogor TV OS - System screen browser QA.
 *
 * NOT packed into the widget ZIP. Uses Playwright Core, a local HTTP server
 * and injected Common/webapis stubs. No TV API is reachable.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'system';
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
    };
}

function webapisStubScript() {
    return function () {
        window.__systemQa = {calls: []};
        function record(api, method) {
            window.__systemQa.calls.push({api: api, method: method});
        }
        window.webapis = {
            tv: {
                info: {
                    getModel: function () { record('tv.info', 'getModel'); return 'UE32ES6307'; },
                    getFirmware: function () { record('tv.info', 'getFirmware'); return 'FW-SYSTEM'; },
                    getCountry: function () { record('tv.info', 'getCountry'); return 'RU'; },
                    getTimeZone: function () { record('tv.info', 'getTimeZone'); return '3'; },
                    getLanguage: function () { record('tv.info', 'getLanguage'); return '0'; },
                    getVersion: function () { record('tv.info', 'getVersion'); return 'VER-SYSTEM'; },
                    getEpochTime: function () {
                        record('tv.info', 'getEpochTime'); return 1500000000;
                    }
                },
                channel: {
                    getCurrentChannel: function (ok, fail) {
                        record('tv.channel', 'getCurrentChannel');
                        fail({name: 'API_ERROR', message: 'must not be called'});
                    },
                    getCurrentProgram: function (ok, fail) {
                        record('tv.channel', 'getCurrentProgram');
                        fail({name: 'API_ERROR', message: 'must not be called'});
                    }
                }
            }
        };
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
        consoleErrors: [],
        pageErrors: [],
        steps: {}
    };

    const context = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    await context.addInitScript(commonStubScript());
    await context.addInitScript(webapisStubScript());
    await context.route('**/Common/API/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    await context.route('**/Common/webapi/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));

    const page = await context.newPage();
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

    await page.goto(base + '/system.html', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.System && System.runtime && System.rows.length === 9;
    });

    report.steps.initial = await page.evaluate(function () {
        return {
            mockMode: System.mockMode,
            allowTVRead: System.runtime.config.allowTVRead,
            allowTVControl: System.runtime.config.allowTVControl,
            controlMock: System.runtime.config.controlMock,
            provider: !!System.runtime.nativeRead,
            rows: System.rows.map(function (row) {
                return {name: row.name, value: row.value, status: row.status};
            }),
            apiCalls: window.__systemQa.calls.slice()
        };
    });

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    report.steps.navigation = await page.evaluate(function () {
        return {
            selected: System.selectedIndex,
            focus: document.getElementById('system-focus-title').textContent,
            detail: document.getElementById('system-focus-detail').textContent
        };
    });
    await page.screenshot({path: path.join(ARTIFACTS, LABEL + '-real.png')});

    const mockContext = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    await mockContext.addInitScript(webapisStubScript());
    await mockContext.route('**/Common/API/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    await mockContext.route('**/Common/webapi/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    const mockPage = await mockContext.newPage();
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

    await mockPage.goto(base + '/system.html?mock=1', {waitUntil: 'networkidle'});
    await mockPage.waitForFunction(function () {
        return window.System && System.rows.length === 9;
    });
    report.steps.mock = await mockPage.evaluate(function () {
        return {
            mockMode: System.mockMode,
            provider: !!System.runtime.nativeRead,
            apiCalls: window.__systemQa.calls.length,
            values: System.rows.map(function (row) { return row.value; }),
            statuses: System.rows.map(function (row) { return row.status; }),
            status: document.getElementById('status').textContent
        };
    });
    await mockPage.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png')});

    const s = report.steps;
    const byName = {};
    s.initial.rows.forEach(function (row) { byName[row.name] = row; });
    const channelCalls = s.initial.apiCalls.filter(function (call) {
        return call.api === 'tv.channel';
    }).length;

    report.pass =
        s.initial.mockMode === false &&
        s.initial.allowTVRead === false &&
        s.initial.allowTVControl === false &&
        s.initial.controlMock === false &&
        s.initial.provider === true &&
        s.initial.rows.length === 9 &&
        byName.Model.value === 'UE32ES6307' &&
        byName.Model.status === 'SUCCESS' &&
        byName.Firmware.value === 'FW-SYSTEM' &&
        byName.Region.value === 'RU' &&
        byName['Time Zone'].value === '3' &&
        byName['Get Channel'].status === 'ERROR' &&
        byName['Volume / Mute / Source'].status === 'UNSUPPORTED' &&
        channelCalls === 0 &&
        s.navigation.selected === 1 &&
        s.navigation.focus.indexOf('Firmware') !== -1 &&
        s.mock.mockMode === true &&
        s.mock.provider === false &&
        s.mock.apiCalls === 0 &&
        s.mock.values.every(function (value) { return value === '—'; }) &&
        s.mock.statuses.indexOf('MOCK') !== -1 &&
        s.mock.status.indexOf('NO API CALLS') !== -1 &&
        report.badRequests.length === 0 &&
        report.consoleErrors.length === 0 &&
        report.pageErrors.length === 0;

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));
    console.log('rows:', s.initial.rows.length);
    console.log('api calls:', s.initial.apiCalls.length, 'channel calls:', channelCalls);
    console.log('bad requests:', report.badRequests.length);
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
