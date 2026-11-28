/*
 * Svyatogor TV OS - isolated Visual QA harness.
 *
 * This script is NOT part of the TV widget and is never packed into the ZIP.
 * It uses Playwright Core from a separate dev environment and renders the real
 * project HTML/CSS/JS through a local static HTTP server.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'run';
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

function intersects(a, b) {
    const t = 0.5;
    return a.x < b.right - t && b.x < a.right - t &&
           a.y < b.bottom - t && b.y < a.bottom - t;
}

function inside(child, parent) {
    const t = 0.5;
    return child.x >= parent.x - t && child.right <= parent.right + t &&
           child.y >= parent.y - t && child.bottom <= parent.bottom + t;
}

async function collect(page) {
    return page.evaluate(function () {
        function box(el) {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {
                x: Math.round(r.x * 100) / 100,
                y: Math.round(r.y * 100) / 100,
                width: Math.round(r.width * 100) / 100,
                height: Math.round(r.height * 100) / 100,
                right: Math.round(r.right * 100) / 100,
                bottom: Math.round(r.bottom * 100) / 100,
                scrollWidth: el.scrollWidth,
                scrollHeight: el.scrollHeight,
                clientWidth: el.clientWidth,
                clientHeight: el.clientHeight,
                text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90),
                parentId: el.parentElement ? el.parentElement.id || '' : ''
            };
        }
        const selectors = [
            '#app', '#header', '#logo', '#source-indicator', '#source-indicator-value',
            '#system-status', '#clock', '#version', '#mock-banner', '#main', '#hero',
            '#hero .eyebrow', '#hero h1', '#hero p', '#hero-source', '#hero-source-value',
            '#section-navigation', '#section-navigation h2', '#sections-list',
            '#section-apps', '#section-apps h2', '#apps-list',
            '#focus-panel', '#focus-title', '#focus-detail',
            '#footer', '#footer span:nth-child(1)', '#status', '#keyhint'
        ];
        const items = {};
        selectors.forEach(function (sel) { items[sel] = box(document.querySelector(sel)); });

        const cards = {};
        ['sections-list', 'apps-list'].forEach(function (id) {
            const wrapper = document.getElementById(id);
            cards[id] = [];
            if (wrapper) {
                const list = wrapper.getElementsByClassName('home-card');
                for (let i = 0; i < list.length; i++) {
                    const b = box(list[i]);
                    b.selector = '#' + id + ' .home-card:nth-child(' + (i + 1) + ')';
                    b.className = list[i].className;
                    cards[id].push(b);
                }
            }
        });

        const metrics = {
            windowInnerWidth: window.innerWidth,
            windowInnerHeight: window.innerHeight,
            documentClientWidth: document.documentElement.clientWidth,
            documentClientHeight: document.documentElement.clientHeight,
            documentScrollWidth: document.documentElement.scrollWidth,
            documentScrollHeight: document.documentElement.scrollHeight,
            screenWidth: window.screen ? window.screen.width : null,
            screenHeight: window.screen ? window.screen.height : null,
            devicePixelRatio: window.devicePixelRatio,
            outerWidth: window.outerWidth,
            outerHeight: window.outerHeight,
            appScrollWidth: document.getElementById('app') ?
                document.getElementById('app').scrollWidth : null,
            appScrollHeight: document.getElementById('app') ?
                document.getElementById('app').scrollHeight : null,
            visualViewportWidth: window.visualViewport ? window.visualViewport.width : null,
            visualViewportHeight: window.visualViewport ? window.visualViewport.height : null
        };

        return {items: items, cards: cards, metrics: metrics};
    });
}

function analyze(data) {
    const violations = [];
    function violation(kind, nameA, a, nameB, b, note) {
        violations.push({kind, a: nameA, b: nameB, aRect: a, bRect: b, note: note || ''});
    }
    function need(sel) {
        if (!data.items[sel]) violation('missing', sel, null, '', null, 'element not found');
        return data.items[sel];
    }

    const app = need('#app');
    const header = need('#header');
    const hero = need('#hero');
    const sSections = need('#section-navigation');
    const sApps = need('#section-apps');
    const focus = need('#focus-panel');
    const footer = need('#footer');
    const main = need('#main');

    // Parent containment.
    [['#logo', '#header'], ['#source-indicator', '#header'], ['#system-status', '#header'],
     ['#clock', '#header'], ['#version', '#header'], ['#hero h1', '#hero'],
     ['#hero-source', '#hero'],
     ['#section-navigation h2', '#section-navigation'],
     ['#sections-list', '#section-navigation'],
     ['#section-apps h2', '#section-apps'], ['#apps-list', '#section-apps'],
     ['#focus-title', '#focus-panel'], ['#focus-detail', '#focus-panel'],
     ['#status', '#footer'], ['#keyhint', '#footer']].forEach(function (pair) {
        const child = need(pair[0]);
        const parent = need(pair[1]);
        if (child && parent && !inside(child, parent)) {
            violation('containment', pair[0], child, pair[1], parent,
                'child is outside its parent container');
        }
    });

    // Independent visual components must not intersect.
    [['#logo', '#clock'], ['#logo', '#source-indicator'], ['#source-indicator', '#clock'],
     ['#source-indicator', '#system-status'], ['#system-status', '#clock'],
     ['#clock', '#version'], ['#header', '#mock-banner'], ['#header', '#hero'],
     ['#hero', '#section-navigation'], ['#section-navigation', '#section-apps'],
     ['#section-apps', '#focus-panel'],
     ['#focus-panel', '#footer'], ['#main', '#footer']].forEach(function (pair) {
        const a = need(pair[0]);
        const b = need(pair[1]);
        if (a && b && intersects(a, b)) {
            violation('overlap', pair[0], a, pair[1], b,
                'independent components intersect');
        }
    });

    // Card grid containment and card-to-card overlap.
    Object.keys(data.cards).forEach(function (id) {
        const row = data.items['#' + id];
        const cards = data.cards[id];
        if (!row) return;
        cards.forEach(function (card, i) {
            if (!inside(card, row)) {
                violation('card-overflow', card.selector || (id + ' card ' + i), card,
                    '#' + id, row, 'card escapes its grid row');
            }
        });
        for (let i = 0; i < cards.length - 1; i++) {
            if (intersects(cards[i], cards[i + 1])) {
                violation('card-overlap', cards[i].selector || (id + ' card ' + i), cards[i],
                    cards[i + 1].selector || (id + ' card ' + (i + 1)), cards[i + 1],
                    'neighbor cards intersect');
            }
        }
    });

    // Overflow checks.
    const m = data.metrics;
    if (m.appScrollWidth > 960) {
        violation('horizontal-overflow', '#app', {width: 960, scrollWidth: m.appScrollWidth},
            '', null, 'app scrollWidth exceeds 960');
    }
    if (m.documentScrollWidth > m.windowInnerWidth) {
        violation('horizontal-overflow', 'document', {clientWidth: m.windowInnerWidth,
            scrollWidth: m.documentScrollWidth}, '', null, 'document scrolls horizontally');
    }
    if (m.appScrollHeight > 540) {
        violation('vertical-overflow', '#app', {height: 540, scrollHeight: m.appScrollHeight},
            '', null, 'app scrollHeight exceeds 540');
    }
    if (main && footer && main.bottom > footer.y - 2) {
        violation('footer-overlap', '#main', main, '#footer', footer,
            'main content reaches footer area');
    }

    // Text clipping. Ellipsis is treated as clipping for TV readability.
    ['#logo', '#clock', '#source-indicator', '#system-status', '#version', '#hero h1',
     '#section-navigation h2', '#section-apps h2',
     '#focus-title', '#status', '#keyhint'].forEach(function (sel) {
        const el = need(sel);
        if (el && el.scrollWidth > el.clientWidth + 1) {
            violation('text-clipping', sel, el, '', null, 'scrollWidth > clientWidth');
        }
    });
    Object.keys(data.cards).forEach(function (id) {
        data.cards[id].forEach(function (card) {
            if (card.scrollWidth > card.clientWidth + 1) {
                violation('text-clipping', card.selector || id, card, '', null,
                    'card content wider than card');
            }
        });
    });

    return violations;
}

async function screenshotElement(page, selector, file) {
    const handle = await page.$(selector);
    if (handle) await handle.screenshot({path: file});
}

(async function () {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    let server = serve(PROJECT);
    global.__qaServer = server;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    let browser = null;
    browser = await chromium.launch({
        executablePath: CHROMIUM_PATH,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });

    global.__qaBrowser = browser;
    const report = {label: LABEL, runs: [], consoleErrors: [], pageErrors: []};

    async function runViewport(width, height, tag) {
        const context = await browser.newContext({
            viewport: {width, height},
            deviceScaleFactor: 1
        });
        const page = await context.newPage();
        page.on('console', msg => {
            if (msg.type() === 'error') report.consoleErrors.push(tag + ': ' + msg.text());
        });
        page.on('pageerror', err => report.pageErrors.push(tag + ': ' + err.message));
        // Samsung scripts are absent locally. Mock Mode gets empty modules;
        // the "device" run gets Common API stubs so Home Screen uses its real
        // read-only snapshot path without any network or TV state changes.
        const commonBody = tag === 'device' ? [
            'var Common={API:{',
            'Widget:function(){',
            'this.sendReadyEvent=function(){};',
            'this.sendExitEvent=function(){};',
            'this.putInnerHTML=function(el,html){el.innerHTML=String(html);};',
            '},',
            'TVKeyValue:function(){',
            'this.KEY_UP=38;this.KEY_DOWN=40;this.KEY_LEFT=37;this.KEY_RIGHT=39;',
            'this.KEY_ENTER=13;this.KEY_RETURN=461;this.KEY_EXIT=0;this.KEY_GREEN=405;',
            '},',
            'Plugin:function(){}',
            '}};'
        ].join('\n') : '';
        await page.route('**/Common/webapi/**', route => route.fulfill({
            status: 200, contentType: 'application/javascript', body: ''
        }));
        await page.route('**/Common/API/**', route => route.fulfill({
            status: 200, contentType: 'application/javascript', body: commonBody
        }));

        const homeUrl = tag === 'device' ? '/index.html' : '/index.html?mock=1';
        await page.goto('http://127.0.0.1:' + port + homeUrl,
            {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.Main && Main.runtime && Main.runtime.state === 'ready' &&
                document.querySelectorAll('.home-card').length >= 9;
        });

        const data = await collect(page);
        const violations = analyze(data);
        const runtimeErrors = await page.evaluate(function () {
            return window.Main && Main.runtime ? Main.runtime.getLog('error') : [];
        });
        const deviceSummary = await page.evaluate(function () {
            if (!window.Main || !Main.deviceData) return null;
            return {
                model: Main.deviceData.model.display,
                productCode: Main.deviceData.productCode.display,
                firmware: Main.deviceData.firmware.display,
                currentSource: Main.deviceData.currentSource.display,
                sourceCount: Main.deviceData.sources.value.length,
                apps: Main.deviceData.apps.status,
                api: Main.deviceData.apiStatus.display
            };
        });
        report.runs.push({
            tag, requestedViewport: {width, height},
            metrics: data.metrics, items: data.items, cards: data.cards,
            violations, runtimeErrors, deviceSummary
        });

        await page.screenshot({path: path.join(ARTIFACTS, LABEL + '-home-' + tag + '.png'),
            fullPage: true});
        if (tag === '960x540') {
            await screenshotElement(page, '#header',
                path.join(ARTIFACTS, LABEL + '-header.png'));
            await screenshotElement(page, '#section-navigation',
                path.join(ARTIFACTS, LABEL + '-sections.png'));
            await screenshotElement(page, '#section-apps',
                path.join(ARTIFACTS, LABEL + '-apps.png'));
            await screenshotElement(page, '#footer',
                path.join(ARTIFACTS, LABEL + '-footer.png'));

            // Keyboard navigation checks in Mock Mode through the new hierarchy.
            const nav = [];
            await page.keyboard.press('ArrowDown');
            nav.push({key: 'ArrowDown', section: await page.evaluate(() => Main.selectedSection)});
            await page.keyboard.press('ArrowRight');
            nav.push({key: 'ArrowRight', item: await page.evaluate(() => Main.selectedIndex[1])});
            await page.keyboard.press('ArrowUp');
            nav.push({key: 'ArrowUp', target: await page.evaluate(function () {
                return {
                    section: Main.selectedSection,
                    item: Main.selectedIndex[0],
                    label: Main.sections[0].items[Main.selectedIndex[0]].label
                };
            })});

            await Promise.all([
                page.waitForURL(/section-diagnostics\.html/, {timeout: 5000}),
                page.keyboard.press('Enter')
            ]);
            nav.push({key: 'Enter section', url: page.url()});
            await page.waitForFunction(function () {
                return window.Sections && Sections.runtime && Sections.tools.length === 4;
            });
            await page.keyboard.press('ArrowDown');
            nav.push({key: 'ArrowDown tool', index: await page.evaluate(() => Sections.selectedIndex)});
            await page.keyboard.press('ArrowUp');
            await Promise.all([
                page.waitForURL(/\/diagnostics\.html/, {timeout: 5000}),
                page.keyboard.press('Enter')
            ]);
            nav.push({key: 'Enter tool', url: page.url()});
            await Promise.all([
                page.waitForURL(/section-diagnostics\.html/, {timeout: 5000}),
                page.keyboard.press('Escape')
            ]);
            nav.push({key: 'Escape tool', url: page.url()});
            await Promise.all([
                page.waitForURL(/index\.html/, {timeout: 5000}),
                page.keyboard.press('Escape')
            ]);
            nav.push({key: 'Escape section', url: page.url(),
                restored: await page.evaluate(function () {
                    return {section: Main.selectedSection, item: Main.selectedIndex[0],
                        label: Main.sections[0].items[Main.selectedIndex[0]].label};
                })});
            report.runs[report.runs.length - 1].navigation = nav;

            // Diagnostics scroll check on a fresh page.
            await page.goto('http://127.0.0.1:' + port + '/diagnostics.html?mock=1',
                {waitUntil: 'networkidle'});
            await page.waitForFunction(function () {
                return window.Diagnostics && Diagnostics.runtime &&
                    Diagnostics.runtime.state === 'ready';
            });
            await page.screenshot({path: path.join(ARTIFACTS, LABEL + '-diagnostics.png'),
                fullPage: true});
            const diag = await page.evaluate(function () {
                const el = document.getElementById('diag-scroll');
                return {mock: Diagnostics.mockMode, start: el.scrollTop,
                    max: Math.max(0, el.scrollHeight - el.clientHeight)};
            });
            await page.keyboard.press('ArrowDown');
            diag.afterDown = await page.evaluate(() => document.getElementById('diag-scroll').scrollTop);
            await Promise.all([
                page.waitForURL(/index\.html/, {timeout: 5000}),
                page.keyboard.press('Escape')
            ]);
            diag.afterEscapeUrl = page.url();
            report.runs[report.runs.length - 1].diagnostics = diag;
        }
        await context.close();
    }

    await runViewport(960, 540, '960x540');
    await runViewport(1280, 720, '1280x720');
    await runViewport(960, 540, 'device');

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const text = [];
    text.push('VISUAL QA REPORT · ' + LABEL);
    report.runs.forEach(function (run) {
        text.push('');
        text.push('=== ' + run.tag + ' ===');
        text.push('requested: ' + run.requestedViewport.width + 'x' +
            run.requestedViewport.height);
        text.push('window.inner: ' + run.metrics.windowInnerWidth + 'x' +
            run.metrics.windowInnerHeight);
        text.push('document.client: ' + run.metrics.documentClientWidth + 'x' +
            run.metrics.documentClientHeight);
        text.push('screen: ' + run.metrics.screenWidth + 'x' + run.metrics.screenHeight);
        text.push('dpr: ' + run.metrics.devicePixelRatio);
        text.push('outer: ' + run.metrics.outerWidth + 'x' + run.metrics.outerHeight);
        text.push('app scroll: ' + run.metrics.appScrollWidth + 'x' +
            run.metrics.appScrollHeight);
        if (run.deviceSummary) text.push('device: ' + JSON.stringify(run.deviceSummary));
        text.push('runtime errors: ' + run.runtimeErrors.length);
        text.push('violations: ' + run.violations.length);
        run.violations.forEach(function (v) {
            const a = v.aRect ? (' @ ' + v.aRect.x + ',' + v.aRect.y + ' ' +
                v.aRect.width + 'x' + v.aRect.height) : '';
            const b = v.bRect ? (' @ ' + v.bRect.x + ',' + v.bRect.y + ' ' +
                v.bRect.width + 'x' + v.bRect.height) : '';
            text.push('  [' + v.kind + '] ' + v.a + a + ' <> ' + v.b + b +
                ' — ' + v.note);
        });
        if (run.navigation) text.push('navigation: ' + JSON.stringify(run.navigation));
        if (run.diagnostics) text.push('diagnostics: ' + JSON.stringify(run.diagnostics));
    });
    text.push('');
    text.push('console JS errors: ' + report.consoleErrors.length);
    report.consoleErrors.forEach(e => text.push('  ' + e));
    text.push('page errors: ' + report.pageErrors.length);
    report.pageErrors.forEach(e => text.push('  ' + e));

    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.json'),
        JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(ARTIFACTS, LABEL + '-report.txt'), text.join('\n') + '\n');
    console.log(text.join('\n'));

    const bad = report.runs.reduce((n, r) => n + r.violations.length +
        r.runtimeErrors.length, 0) + report.consoleErrors.length +
        report.pageErrors.length;
    if (bad) process.exitCode = 1;
})().catch(async function (err) {
    console.error(err);
    try { if (global.__qaBrowser) await global.__qaBrowser.close(); } catch (e) {}
    try { if (global.__qaServer) await new Promise(r => global.__qaServer.close(r)); } catch (e) {}
    process.exitCode = 2;
});
