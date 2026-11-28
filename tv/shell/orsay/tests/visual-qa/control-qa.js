/*
 * Svyatogor TV OS - isolated Control UI QA harness.
 *
 * NOT part of the widget ZIP. Uses Playwright Core from a separate dev env and
 * renders the real HTML/CSS/JS through a local static HTTP server. It records
 * every browser request and fails on any non-local or POST/SOAP request.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'control';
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
        if (rel === '/' || rel === '') rel = '/control.html';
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

async function collect(page) {
    return page.evaluate(function () {
        function box(el) {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {
                x: r.x, y: r.y, width: r.width, height: r.height,
                right: r.right, bottom: r.bottom,
                scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
                scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
                text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100)
            };
        }
        const selectors = [
            '#app', '#header', '#logo', '#control-policy', '#clock', '#version',
            '#mock-banner', '#main', '#control-hero', '#control-summary',
            '#control-policy-panel', '#control-policy-value',
            '#section-sources', '#section-sources h2', '#control-sources',
            '#section-sound', '#section-sound h2', '#control-sound',
            '#control-focus', '#control-focus-title', '#control-focus-detail',
            '#footer', '#status', '#keyhint'
        ];
        const items = {};
        selectors.forEach(function (sel) { items[sel] = box(document.querySelector(sel)); });

        const cards = {};
        ['control-sources', 'control-sound'].forEach(function (id) {
            const wrapper = document.getElementById(id);
            cards[id] = [];
            if (wrapper) {
                const list = wrapper.getElementsByClassName('home-card');
                for (let i = 0; i < list.length; i++) {
                    const b = box(list[i]);
                    b.label = box(list[i].getElementsByClassName('card-label')[0]);
                    b.detail = box(list[i].getElementsByClassName('card-detail')[0]);
                    b.className = list[i].className;
                    cards[id].push(b);
                }
            }
        });

        const state = window.Control && Control.runtime && Control.runtime.control ?
            Control.runtime.control.getState() : null;
        const metrics = {
            windowInnerWidth: window.innerWidth,
            windowInnerHeight: window.innerHeight,
            documentClientWidth: document.documentElement.clientWidth,
            documentClientHeight: document.documentElement.clientHeight,
            screenWidth: window.screen ? window.screen.width : null,
            screenHeight: window.screen ? window.screen.height : null,
            devicePixelRatio: window.devicePixelRatio,
            appScrollWidth: document.getElementById('app') ?
                document.getElementById('app').scrollWidth : null,
            appScrollHeight: document.getElementById('app') ?
                document.getElementById('app').scrollHeight : null,
            cardCount: document.querySelectorAll('.home-card').length,
            focusedCount: document.querySelectorAll('.home-card.focused').length
        };
        return {metrics, items, cards, state};
    });
}

function analyze(data) {
    const violations = [];
    const m = data.metrics;

    if (m.windowInnerWidth !== 960 || m.windowInnerHeight !== 540) {
        violations.push('viewport is not 960x540');
    }
    if (m.documentClientWidth !== 960 || m.documentClientHeight !== 540) {
        violations.push('document client is not 960x540');
    }
    if (m.devicePixelRatio !== 1) violations.push('devicePixelRatio is not 1');
    if (m.appScrollWidth > 960 || m.appScrollHeight > 540) {
        violations.push('app scroll overflow');
    }
    if (m.cardCount !== 11) violations.push('expected 11 cards, got ' + m.cardCount);
    if (m.focusedCount !== 1) violations.push('expected 1 focused card');

    Object.keys(data.items).forEach(function (sel) {
        const b = data.items[sel];
        if (!b) { violations.push('missing element ' + sel); return; }
        if (b.right > 960.5 || b.bottom > 540.5 || b.x < -0.5 || b.y < -0.5) {
            violations.push('out of viewport: ' + sel);
        }
        if (b.scrollWidth > b.clientWidth + 1) {
            violations.push('horizontal overflow: ' + sel);
        }
        if (b.scrollHeight > b.clientHeight + 1) {
            violations.push('vertical overflow: ' + sel);
        }
    });

    Object.keys(data.cards).forEach(function (id) {
        data.cards[id].forEach(function (card, i) {
            if (card.right > 910.5) {
                violations.push(id + ' card ' + (i + 1) + ' exceeds row');
            }
            ['label', 'detail'].forEach(function (part) {
                if (card[part] && card[part].scrollWidth > card[part].clientWidth + 1) {
                    violations.push(id + ' card ' + (i + 1) + ' ' + part + ' clipped');
                }
            });
        });
    });
    return violations;
}

(async function () {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const browser = await chromium.launch({executablePath: CHROMIUM_PATH, headless: true});
    const context = await browser.newContext({
        viewport: {width: 960, height: 540},
        deviceScaleFactor: 1
    });
    const page = await context.newPage();
    const report = {
        label: LABEL,
        requests: [],
        consoleErrors: [],
        pageErrors: [],
        steps: [],
        violations: [],
        guard: null,
        state: null,
        navigation: []
    };

    page.on('request', req => report.requests.push({
        method: req.method(), url: req.url(),
        soapAction: req.headers()['soapaction'] || ''
    }));
    page.on('console', msg => {
        if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => report.pageErrors.push(err.message));

    await page.route('**/Common/**', route => route.fulfill({
        status: 200, contentType: 'application/javascript', body: ''
    }));
    await page.goto('http://127.0.0.1:' + port + '/control.html?mock=1',
        {waitUntil: 'networkidle'});
    await page.waitForFunction(function () {
        return window.Control && Control.runtime &&
            Control.runtime.state === 'ready' &&
            document.querySelectorAll('.home-card').length === 11;
    });

    const data = await collect(page);
    report.violations = analyze(data);
    report.state = data.state;
    report.metrics = data.metrics;

    const screenshot = path.join(ARTIFACTS, LABEL + '-control.png');
    await page.screenshot({path: screenshot});

    async function step(key) {
        await page.keyboard.press(key);
        const focus = await page.evaluate(function () {
            const el = document.querySelector('.home-card.focused');
            return {
                title: document.getElementById('control-focus-title').textContent,
                detail: document.getElementById('control-focus-detail').textContent,
                status: document.getElementById('status').textContent,
                focusedLabel: el ?
                    el.getElementsByClassName('card-label')[0].textContent : null
            };
        });
        report.navigation.push({key: key, focus: focus});
    }

    await step('ArrowDown');
    await step('ArrowRight');
    await step('Enter');
    await step('ArrowRight');
    await step('Enter');
    await step('ArrowRight');
    await step('Enter');
    await step('ArrowUp');
    await step('ArrowRight');
    await step('ArrowRight');
    await step('ArrowRight');
    await step('Enter');

    const afterKeys = await page.evaluate(function () {
        return {
            state: Control.runtime.control.getState(),
            summary: document.getElementById('control-summary').textContent,
            policy: document.getElementById('control-policy').textContent
        };
    });
    report.afterKeys = afterKeys;

    // Attempt to force a real provider while Mock Mode is still active. The
    // provider implementation only increments a local counter and is never
    // reached; no socket, SOAP or Legacy key path exists in the app.
    report.guard = await page.evaluate(function () {
        const manager = Control.runtime.control;
        let called = 0;
        manager.registerProvider('qa-fake-real', {
            layer: 'test-only',
            operations: {volumeUp: true},
            impl: {volumeUp: function () { called += 1; return {ok: true}; }}
        });
        manager.config.allowTVControl = true;
        const enabled = manager.enableProvider('qa-fake-real');
        manager.activeProvider = 'qa-fake-real';
        manager.providers['qa-fake-real'].enabled = true;
        const result = manager.volumeUp();
        manager.config.allowTVControl = false;
        return {
            enabled: enabled,
            result: result,
            called: called,
            realInvocationCount: manager.getState().realInvocationCount
        };
    });

    const runtimeErrors = await page.evaluate(function () {
        return Control.runtime.getLog('error');
    });
    report.runtimeErrors = runtimeErrors;

    const badRequests = report.requests.filter(function (request) {
        return !request.url.startsWith('http://127.0.0.1:' + port) ||
            request.method !== 'GET' || request.soapAction;
    });
    report.badRequests = badRequests;

    if (report.guard.called !== 0 || report.guard.realInvocationCount !== 0) {
        report.violations.push('real provider guard failed');
    }
    if (badRequests.length) {
        report.violations.push('unexpected network request detected');
    }
    if (runtimeErrors.length || report.consoleErrors.length || report.pageErrors.length) {
        report.violations.push('runtime/console/page error detected');
    }
    if (afterKeys.state.sourceId !== '68' || afterKeys.state.volume !== 13 ||
            afterKeys.state.muted !== true) {
        report.violations.push('mock navigation did not update state');
    }
    if (afterKeys.state.allowTVControl !== false ||
            afterKeys.state.mockMode !== true) {
        report.violations.push('safety policy not active');
    }

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-control-report.json'),
        JSON.stringify(report, null, 2));
    const lines = [
        'CONTROL QA REPORT · ' + LABEL,
        'viewport: 960x540 @ dpr=1',
        'cards: ' + data.metrics.cardCount + ' / focused: ' + data.metrics.focusedCount,
        'state: ' + JSON.stringify(report.state),
        'guard: ' + JSON.stringify(report.guard),
        'requests: ' + report.requests.length + ' / bad: ' + badRequests.length,
        'runtime errors: ' + runtimeErrors.length,
        'console errors: ' + report.consoleErrors.length,
        'page errors: ' + report.pageErrors.length,
        'violations: ' + report.violations.length
    ];
    report.violations.forEach(v => lines.push('  - ' + v));
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-control-report.txt'),
        lines.join('\n') + '\n');
    console.log(lines.join('\n'));
    if (report.violations.length) process.exit(1);
})().catch(function (error) {
    console.error(error);
    process.exit(2);
});
