/*
 * Svyatogor TV OS - isolated RenderingControl provider browser QA.
 *
 * NOT packed into the widget ZIP. Uses Playwright Core from a separate dev
 * environment, serves the real project over a local HTTP server and blocks
 * every non-local request. The provider is exercised with a fake XHR only.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'provider';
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
    const context = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    const page = await context.newPage();
    const report = {
        label: LABEL,
        badRequests: [],
        consoleErrors: [],
        pageErrors: [],
        requests: []
    };

    page.on('request', request => {
        report.requests.push(request.url());
        if (request.url().indexOf(base) !== 0 &&
                request.url().indexOf('data:') !== 0) {
            report.badRequests.push(request.url());
        }
    });
    page.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => report.pageErrors.push(err.message));

    await page.route('**/Common/webapi/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    await page.route('**/Common/API/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));

    await page.goto(base + '/index.html?mock=1', {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.Svyatogor && Svyatogor.Runtime &&
            Svyatogor.Runtime.current && Svyatogor.Runtime.current.control;
    });

    report.browser = await page.evaluate(async function () {
        const namespace = window.Svyatogor.Runtime;
        const runtime = namespace.current;
        const manager = runtime.control;
        const state = manager.getState();
        const providerNames = state.providers.map(function (p) { return p.name; });
        const refused = namespace.registerRealRenderingControlProvider(manager, {
            allowTVRead: true,
            controlMock: true,
            enableDeviceSoapReadTest: true
        });

        const created = [];
        function FakeXHR() {
            this.readyState = 0;
            this.status = 0;
            this.responseText = '';
            this.headers = {};
            this.onreadystatechange = null;
            this.onerror = null;
            const self = this;
            this.open = function (method, url, asyncValue) {
                self.opened = {method: method, url: url, async: asyncValue};
            };
            this.setRequestHeader = function (name, value) {
                self.headers[name] = value;
            };
            this.send = function () {
                setTimeout(function () {
                    self.readyState = 4;
                    self.status = 200;
                    self.responseText = '<s:Envelope ' +
                        'xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">' +
                        '<s:Body><u:GetVolumeResponse ' +
                        'xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1">' +
                        '<CurrentVolume>33</CurrentVolume>' +
                        '</u:GetVolumeResponse></s:Body></s:Envelope>';
                    if (typeof self.onreadystatechange === 'function') {
                        self.onreadystatechange();
                    }
                }, 5);
            };
            created.push(this);
        }

        /* Isolated read permission: the page runtime itself stays Mock Mode. */
        const isolatedRuntime = {
            config: {allowTVRead: true, allowTVControl: false, controlMock: false},
            log: function () {},
            emit: function () {}
        };
        const provider = new namespace.RealRenderingControlProvider({
            runtime: isolatedRuntime,
            scope: window,
            allowTVRead: true,
            controlMock: false,
            xhrFactory: function () { return new FakeXHR(); }
        });

        function settled(deferred) {
            return new Promise(function (resolve, reject) {
                deferred.then(resolve, reject);
            });
        }

        const read = await settled(provider.getVolume());
        const writeErrors = [];
        try { await settled(provider.setVolume(55)); }
        catch (error) { writeErrors.push(error); }
        try { await settled(provider.setMute(true)); }
        catch (error) { writeErrors.push(error); }

        return {
            appVersion: runtime.getStatus().appVersion,
            providerNames: providerNames,
            apiClass: typeof namespace.RealRenderingControlProvider,
            helperClass: typeof namespace.registerRealRenderingControlProvider,
            helperRefused: refused === null,
            read: {
                ok: read.ok,
                value: read.value,
                simulated: read.simulated,
                method: created[0] ? created[0].opened.method : null,
                soapAction: created[0] ? created[0].headers.SOAPAction : null
            },
            writeErrors: writeErrors.map(function (e) { return e.reason; }),
            xhrCount: created.length,
            writeAttemptCount: provider.writeAttemptCount,
            diagnostics: provider.getDiagnostics()
        };
    });

    await page.screenshot({
        path: path.join(ARTIFACTS, LABEL + '-provider.png')
    });

    report.pass =
        report.browser.appVersion === '1.10.4-media-source' &&
        report.browser.providerNames.length === 1 &&
        report.browser.providerNames[0] === 'mock' &&
        report.browser.apiClass === 'function' &&
        report.browser.helperClass === 'function' &&
        report.browser.helperRefused === true &&
        report.browser.read.ok === true &&
        report.browser.read.value === '33' &&
        report.browser.read.simulated === false &&
        report.browser.read.method === 'POST' &&
        report.browser.read.soapAction ===
            '"urn:schemas-upnp-org:service:RenderingControl:1#GetVolume"' &&
        report.browser.writeErrors.length === 2 &&
        report.browser.writeErrors[0] === 'WRITE_BLOCKED' &&
        report.browser.writeErrors[1] === 'WRITE_BLOCKED' &&
        report.browser.xhrCount === 1 &&
        report.browser.writeAttemptCount === 2 &&
        report.badRequests.length === 0 &&
        report.consoleErrors.length === 0 &&
        report.pageErrors.length === 0;

    fs.writeFileSync(
        path.join(ARTIFACTS, LABEL + '-provider-report.json'),
        JSON.stringify(report, null, 2));

    console.log('provider:', JSON.stringify(report.browser));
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
