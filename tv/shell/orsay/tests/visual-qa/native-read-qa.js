/*
 * Svyatogor TV OS - native read-only page browser QA.
 *
 * NOT packed into the widget ZIP. Uses Playwright Core, a local HTTP server,
 * injected Common API stubs and a fake webapis object. No TV API is reachable.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'native-read';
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
            this.KEY_LEFT = 37;
            this.KEY_RIGHT = 39;
            this.KEY_ENTER = 13;
            this.KEY_RETURN = 46;
            this.KEY_EXIT = 8;
        }
        window.Common = {API: {Widget: Widget, TVKeyValue: TVKeyValue}};
    };
}

function webapisStubScript() {
    return function () {
        window.__nativeQa = {calls: []};
        function record(api, method) {
            window.__nativeQa.calls.push({api: api, method: method});
        }
        window.webapis = {
            tv: {
                info: {
                    getModel: function () {
                        record('tv.info', 'getModel'); return 'UE32ES6307';
                    },
                    getFirmware: function () {
                        record('tv.info', 'getFirmware'); return 'FW-TEST';
                    },
                    getCountry: function () {
                        record('tv.info', 'getCountry'); return 'RU';
                    },
                    getTimeZone: function () {
                        record('tv.info', 'getTimeZone'); return '3';
                    }
                },
                channel: {
                    getCurrentChannel: function (ok, fail) {
                        record('tv.channel', 'getCurrentChannel');
                        setTimeout(function () { ok({major: 28, minor: 0}); }, 0);
                    },
                    getCurrentProgram: function (ok, fail) {
                        record('tv.channel', 'getCurrentProgram');
                        setTimeout(function () { ok({title: 'PROGRAM'}); }, 0);
                    }
                }
            }
        };
    };
}

async function settled(page) {
    await page.waitForFunction(function () {
        return window.NativeRead && NativeRead.busy === false &&
            document.getElementById('status').textContent.indexOf('PENDING') === -1;
    });
}

function tableText(page) {
    return page.evaluate(function () {
        return document.getElementById('native-result-table').textContent;
    });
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

    await page.goto(base + '/native-read.html?read=1', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.NativeRead && NativeRead.runtime &&
            NativeRead.cards.length === 8;
    });

    report.steps.initial = await page.evaluate(function () {
        return {
            mockMode: NativeRead.mockMode,
            readOptIn: NativeRead.readOptIn,
            allowTVRead: NativeRead.runtime.config.allowTVRead,
            allowTVControl: NativeRead.runtime.config.allowTVControl,
            controlMock: NativeRead.runtime.config.controlMock,
            provider: NativeRead.provider,
            apiCalls: window.__nativeQa.calls.length,
            selected: NativeRead.selectedIndex,
            table: document.getElementById('native-result-table').textContent
        };
    });

    /* First ENTER: explicit UNSUPPORTED, with no real API call. */
    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.unsupported = await page.evaluate(function () {
        return {
            apiCalls: window.__nativeQa.calls.length,
            provider: NativeRead.provider !== null,
            table: document.getElementById('native-result-table').textContent,
            status: document.getElementById('status').textContent
        };
    });

    /* DOWN moves one row to GET MODEL; ENTER reads a real stubbed API. */
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.model = await page.evaluate(function () {
        return {
            apiCalls: window.__nativeQa.calls.slice(),
            table: document.getElementById('native-result-table').textContent,
            status: document.getElementById('status').textContent,
            selected: NativeRead.selectedIndex
        };
    });

    /* RIGHT moves to GET FIRMWARE; LEFT + UP return to row 0. */
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.firmware = await page.evaluate(function () {
        return {
            apiCalls: window.__nativeQa.calls.slice(),
            table: document.getElementById('native-result-table').textContent
        };
    });
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    report.steps.navigation = await page.evaluate(function () {
        return {selected: NativeRead.selectedIndex};
    });

    /* Row 0 + three RIGHT moves reaches GET CHANNEL. */
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.channel = await page.evaluate(function () {
        return {
            apiCalls: window.__nativeQa.calls.slice(),
            table: document.getElementById('native-result-table').textContent,
            selected: NativeRead.selectedIndex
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

    await mockPage.goto(base + '/native-read.html?read=1&mock=1',
        {waitUntil: 'networkidle'});
    await mockPage.keyboard.press('Enter');
    await mockPage.waitForTimeout(120);
    report.steps.mock = await mockPage.evaluate(function () {
        return {
            mockMode: NativeRead.mockMode,
            provider: NativeRead.provider,
            apiCalls: window.__nativeQa.calls.length,
            table: document.getElementById('native-result-table').textContent,
            status: document.getElementById('status').textContent
        };
    });
    await mockPage.screenshot({path: path.join(ARTIFACTS, LABEL + '-mock.png')});

    const s = report.steps;
    report.pass =
        s.initial.mockMode === false &&
        s.initial.readOptIn === true &&
        s.initial.allowTVRead === true &&
        s.initial.allowTVControl === false &&
        s.initial.controlMock === false &&
        s.initial.provider === null &&
        s.initial.apiCalls === 0 &&
        s.initial.selected === 0 &&
        s.initial.table.indexOf('NO METHOD CALLED') !== -1 &&
        s.unsupported.apiCalls === 0 &&
        s.unsupported.provider === true &&
        s.unsupported.table.indexOf('UNSUPPORTED') !== -1 &&
        s.unsupported.status.indexOf('UNSUPPORTED') !== -1 &&
        s.model.apiCalls.length === 1 &&
        s.model.apiCalls[0].method === 'getModel' &&
        s.model.table.indexOf('UE32ES6307') !== -1 &&
        s.model.table.indexOf('SUCCESS') !== -1 &&
        s.model.selected === 4 &&
        s.firmware.apiCalls.length === 2 &&
        s.firmware.apiCalls[1].method === 'getFirmware' &&
        s.firmware.table.indexOf('FW-TEST') !== -1 &&
        s.navigation.selected === 0 &&
        s.channel.apiCalls.length === 3 &&
        s.channel.apiCalls[2].method === 'getCurrentChannel' &&
        s.channel.table.indexOf('getCurrentChannel') !== -1 &&
        s.channel.table.indexOf('SUCCESS') !== -1 &&
        s.channel.table.indexOf('28') !== -1 &&
        s.channel.selected === 3 &&
        s.mock.mockMode === true &&
        s.mock.provider === null &&
        s.mock.apiCalls === 0 &&
        s.mock.table.indexOf('MOCK MODE · NO NATIVE API CALLS') !== -1 &&
        s.mock.status.indexOf('NO API CALLS') !== -1 &&
        report.badRequests.length === 0 &&
        report.consoleErrors.length === 0 &&
        report.pageErrors.length === 0;

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));
    console.log('initial:', JSON.stringify(s.initial));
    console.log('api calls:', s.model.apiCalls.length, s.firmware.apiCalls.length,
        s.channel.apiCalls.length, s.mock.apiCalls);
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
