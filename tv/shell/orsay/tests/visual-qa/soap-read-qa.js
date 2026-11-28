/*
 * Svyatogor TV OS - device SOAP read page browser QA.
 *
 * NOT packed into the widget ZIP. Uses Playwright Core, a local HTTP server,
 * injected Common API stubs and a fake XMLHttpRequest. No real TV request is
 * possible: every non-local request is recorded as a failure.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'soap-read';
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

function fakeXhrScript() {
    return function () {
        window.__soapQa = {mode: 'success', xhrCount: 0, requests: []};
        function FakeXHR() {
            const self = this;
            this.readyState = 0;
            this.status = 0;
            this.responseText = '';
            this.headers = {};
            this.opened = null;
            this.onreadystatechange = null;
            this.onerror = null;
            this.open = function (method, url, asyncValue) {
                self.opened = {method: method, url: url, async: asyncValue};
            };
            this.setRequestHeader = function (name, value) {
                self.headers[name] = value;
            };
            this.abort = function () { self.aborted = true; };
            this.send = function (body) {
                const record = {
                    method: self.opened ? self.opened.method : null,
                    url: self.opened ? self.opened.url : null,
                    headers: self.headers,
                    body: body
                };
                window.__soapQa.requests.push(record);
                const mode = window.__soapQa.mode;
                if (mode === 'timeout') {
                    return;
                }
                setTimeout(function () {
                    if (mode === 'error') {
                        self.readyState = 4;
                        self.status = 0;
                        if (typeof self.onerror === 'function') {
                            self.onerror({type: 'error'});
                        }
                        return;
                    }
                    self.readyState = 4;
                    self.status = mode === 'fault' ? 500 : 200;
                    if (mode === 'fault') {
                        self.responseText = '<s:Envelope ' +
                            'xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">' +
                            '<s:Body><s:Fault><faultcode>s:Client</faultcode>' +
                            '<detail><UPnPError>' +
                            '<errorCode>501</errorCode>' +
                            '<errorDescription>Action Failed</errorDescription>' +
                            '</UPnPError></detail></s:Fault></s:Body></s:Envelope>';
                    } else {
                        const mute = (self.headers.SOAPAction || '').indexOf('GetMute') !== -1;
                        self.responseText = '<s:Envelope ' +
                            'xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">' +
                            '<s:Body><u:' + (mute ? 'GetMute' : 'GetVolume') +
                            'Response xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1">' +
                            '<' + (mute ? 'CurrentMute' : 'CurrentVolume') + '>' +
                            (mute ? '1' : '42') + '</' +
                            (mute ? 'CurrentMute' : 'CurrentVolume') + '>' +
                            '</u:' + (mute ? 'GetMute' : 'GetVolume') +
                            'Response></s:Body></s:Envelope>';
                    }
                    if (typeof self.onreadystatechange === 'function') {
                        self.onreadystatechange();
                    }
                }, mode === 'slow' ? 350 : 10);
            };
            window.__soapQa.xhrCount += 1;
        }
        window.XMLHttpRequest = FakeXHR;
    };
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
            this.KEY_GREEN = 51;
        }
        window.Common = {API: {Widget: Widget, TVKeyValue: TVKeyValue}};
    };
}

async function settled(page) {
    await page.waitForFunction(function () {
        return window.SoapRead && SoapRead.busy === false &&
            document.getElementById('status').textContent.indexOf('PENDING') === -1;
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
    await context.addInitScript(fakeXhrScript());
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

    await page.goto(base + '/soap-read.html?read=1', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.SoapRead && SoapRead.runtime && SoapRead.provider === null;
    });

    report.steps.initial = await page.evaluate(function () {
        return {
            mockMode: SoapRead.mockMode,
            readOptIn: SoapRead.readOptIn,
            allowTVRead: SoapRead.runtime.config.allowTVRead,
            allowTVControl: SoapRead.runtime.config.allowTVControl,
            controlMock: SoapRead.runtime.config.controlMock,
            provider: SoapRead.provider,
            xhrCount: window.__soapQa.xhrCount,
            endpoint: SoapRead.endpoint
        };
    });

    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.success = await page.evaluate(function () {
        const table = document.getElementById('soap-result-table').textContent;
        const request = window.__soapQa.requests[0] || {};
        return {
            xhrCount: window.__soapQa.xhrCount,
            method: request.method,
            url: request.url,
            soapAction: request.headers.SOAPAction || null,
            table: table,
            status: document.getElementById('status').textContent
        };
    });

    await page.evaluate(function () { window.__soapQa.mode = 'fault'; });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.fault = await page.evaluate(function () {
        const table = document.getElementById('soap-result-table').textContent;
        const request = window.__soapQa.requests[1] || {};
        return {
            xhrCount: window.__soapQa.xhrCount,
            soapAction: request.headers.SOAPAction || null,
            table: table,
            status: document.getElementById('status').textContent
        };
    });

    await page.evaluate(function () { window.__soapQa.mode = 'slow'; });
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    report.steps.concurrent = await page.evaluate(function () {
        return {
            xhrCount: window.__soapQa.xhrCount,
            busy: SoapRead.busy,
            status: document.getElementById('status').textContent
        };
    });
    await settled(page);
    report.steps.concurrent.after = await page.evaluate(function () {
        return {xhrCount: window.__soapQa.xhrCount, busy: SoapRead.busy};
    });

    await page.evaluate(function () {
        window.__soapQa.mode = 'timeout';
        SoapRead.provider.timeoutMs = 80;
    });
    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.timeout = await page.evaluate(function () {
        const table = document.getElementById('soap-result-table').textContent;
        return {
            table: table,
            status: document.getElementById('status').textContent,
            xhrCount: window.__soapQa.xhrCount
        };
    });

    await page.evaluate(function () { window.__soapQa.mode = 'error'; });
    await page.keyboard.press('Enter');
    await settled(page);
    report.steps.networkError = await page.evaluate(function () {
        const table = document.getElementById('soap-result-table').textContent;
        return {
            table: table,
            status: document.getElementById('status').textContent,
            xhrCount: window.__soapQa.xhrCount
        };
    });

    await page.screenshot({path: path.join(ARTIFACTS, LABEL + '-real.png')});

    const mockContext = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    await mockContext.addInitScript(fakeXhrScript());
    await mockContext.route('**/Common/API/**', route => route.fulfill({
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

    await mockPage.goto(base + '/soap-read.html?read=1&mock=1',
        {waitUntil: 'networkidle'});
    await mockPage.keyboard.press('Enter');
    await mockPage.waitForTimeout(150);
    report.steps.mock = await mockPage.evaluate(function () {
        const table = document.getElementById('soap-result-table').textContent;
        return {
            mockMode: SoapRead.mockMode,
            provider: SoapRead.provider,
            xhrCount: window.__soapQa.xhrCount,
            table: table,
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
        s.initial.xhrCount === 0 &&
        s.initial.endpoint.indexOf('/smp_20_') !== -1 &&
        s.success.xhrCount === 1 &&
        s.success.method === 'POST' &&
        s.success.soapAction ===
            '"urn:schemas-upnp-org:service:RenderingControl:1#GetVolume"' &&
        s.success.table.indexOf('CurrentVolume') === -1 &&
        s.success.table.indexOf('>42<') === -1 &&
        s.success.table.indexOf('42') !== -1 &&
        s.success.table.indexOf('DONE') !== -1 &&
        s.success.table.indexOf('200') !== -1 &&
        s.fault.xhrCount === 2 &&
        s.fault.soapAction ===
            '"urn:schemas-upnp-org:service:RenderingControl:1#GetMute"' &&
        s.fault.table.indexOf('501') !== -1 &&
        s.fault.table.indexOf('SOAP_FAULT') !== -1 &&
        s.concurrent.xhrCount === 3 &&
        s.concurrent.busy === true &&
        s.concurrent.status.indexOf('REQUEST IN PROGRESS') !== -1 &&
        s.concurrent.after.xhrCount === 3 &&
        s.concurrent.after.busy === false &&
        s.timeout.xhrCount === 4 &&
        s.timeout.table.indexOf('TIMEOUT') !== -1 &&
        s.timeout.status.indexOf('TIMEOUT') !== -1 &&
        s.networkError.xhrCount === 5 &&
        s.networkError.table.indexOf('TV_UNAVAILABLE') !== -1 &&
        s.networkError.table.indexOf('event:error') !== -1 &&
        s.mock.mockMode === true &&
        s.mock.provider === null &&
        s.mock.xhrCount === 0 &&
        s.mock.table.indexOf('MOCK MODE · READ BLOCKED · NO XHR') !== -1 &&
        s.mock.status.indexOf('READ RESULT') === -1 &&
        report.badRequests.length === 0 &&
        report.consoleErrors.length === 0 &&
        report.pageErrors.length === 0;

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));
    console.log('initial:', JSON.stringify(s.initial));
    console.log('requests:', s.success.xhrCount, s.fault.xhrCount,
        s.concurrent.after.xhrCount, s.timeout.xhrCount,
        s.networkError.xhrCount, s.mock.xhrCount);
    console.log('bad requests:', report.badRequests.length);
    console.log('console JS errors:', report.consoleErrors.length);
    console.log('page errors:', report.pageErrors.length);
    console.log('PASS:', report.pass);

    await browser.close();
    server.close();
    if (!report.pass) {
        process.exit(1);
    }
}

run().catch(function (error) {
    console.error(error);
    process.exit(1);
});
