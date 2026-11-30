/*
 * Svyatogor TV OS - Applications section external launch QA.
 *
 * Isolated stub-only harness. No TV widget is installed and no real Samsung
 * API is contacted. The stub records the exact runSearchWidget arguments.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..', '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const LABEL = process.argv[2] || 'external-launch';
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
        if (!full.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
        fs.readFile(full, function (err, data) {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, {'Content-Type': MIME[path.extname(full)] ||
                'application/octet-stream', 'Cache-Control': 'no-store'});
            res.end(data);
        });
    });
}

function stub(withMethod) {
    return [
        'window.__runCount = 0;',
        'window.__launchArgs = [];',
        'window.Common = {API:{',
        'Widget:function(){',
        withMethod ?
            'this.runSearchWidget=function(appId, extraInfo){' +
                'window.__runCount++; window.__launchArgs.push([appId, extraInfo]);};' : '',
        'this.sendExitEvent=function(){};',
        '},',
        'TVKeyValue:function(){this.KEY_RETURN=461;this.KEY_EXIT=0;}',
        '}};'
    ].join('\n');
}

(async function () {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    global.__qaServer = server;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({
        executablePath: CHROMIUM_PATH,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });
    global.__qaBrowser = browser;
    const report = {label: LABEL, consoleErrors: [], pageErrors: []};

    async function openSection(query, inject, methodAvailable) {
        const context = await browser.newContext({viewport: {width: 960, height: 540}});
        const page = await context.newPage();
        page.on('console', msg => {
            if (msg.type() === 'error') report.consoleErrors.push(msg.text());
        });
        page.on('pageerror', err => report.pageErrors.push(err.message));
        await page.route('**/Common/**', route => route.fulfill({
            status: 200, contentType: 'application/javascript', body: ''
        }));
        if (inject) await page.addInitScript({content: stub(methodAvailable)});
        await page.goto(base + '/section-applications.html' + query, {waitUntil: 'networkidle'});
        await page.waitForFunction(function () {
            return window.Sections && Sections.runtime &&
                Sections.runtime.state === 'ready' && Sections.tools.length === 3;
        });
        return {context, page};
    }

    // One ENTER on the first Applications card calls the confirmed browser app.
    let session = await openSection('?from=applications', true, true);
    report.before = await session.page.evaluate(function () {
        const app = document.getElementById('app');
        return {
            url: window.location.href,
            mock: Sections.mockMode,
            tools: Sections.tools.length,
            first: {
                id: Sections.tools[0].id,
                name: Sections.tools[0].name,
                description: Sections.tools[0].description,
                externalId: Sections.tools[0].externalId,
                appId: Sections.tools[0].appId,
                launchable: Sections.tools[0].launchable,
                confirmedOnDevice: Sections.tools[0].confirmedOnDevice,
                launchMethod: Sections.tools[0].launchMethod,
                status: Sections.tools[0].status,
                source: Sections.tools[0].source
            },
            firstCardClass: document.querySelector('.app-card').className,
            focusCount: document.querySelectorAll('.app-card.focused').length,
            launchHint: document.querySelector('.app-card-launch').innerHTML,
            firstStatus: document.querySelectorAll('.section-tool-status')[0].innerHTML,
            runCount: window.__runCount,
            appScrollWidth: app.scrollWidth,
            appScrollHeight: app.scrollHeight
        };
    });
    await session.page.screenshot({path: path.join(ARTIFACTS, LABEL + '-launch.png')});
    await session.page.keyboard.press('ArrowDown');
    report.arrowDown = await session.page.evaluate(function () {
        return {
            selectedIndex: Sections.selectedIndex,
            focusedCount: document.querySelectorAll('.app-card.focused').length,
            launchHint: document.querySelectorAll('.app-card-launch')[1].innerHTML
        };
    });
    await session.page.keyboard.press('ArrowUp');
    report.arrowUp = await session.page.evaluate(function () {
        return {
            selectedIndex: Sections.selectedIndex,
            focusedCount: document.querySelectorAll('.app-card.focused').length
        };
    });
    await session.page.evaluate(function () { Sections.runtime.input.handleKey(13, null); });
    report.launch = await session.page.evaluate(function () {
        return {
            url: window.location.href,
            status: document.getElementById('status').innerHTML,
            runCount: window.__runCount,
            launchArgs: window.__launchArgs,
            result: Sections.lastExternalLaunch || null
        };
    });
    await Promise.all([
        session.page.waitForURL(/index\.html/, {timeout: 5000}),
        session.page.evaluate(function () { Sections.runtime.input.handleKey(46, null); })
    ]);
    report.return = await session.page.evaluate(function () {
        return {
            url: window.location.href,
            section: SvyatogorNavigation.getQuery('section'),
            selectedIndex: Main.selectedIndex,
            label: Main.cards[Main.selectedIndex] ? Main.cards[Main.selectedIndex].label : ''
        };
    });
    await session.context.close();

    // Mock Mode never calls runSearchWidget even when ENTER is pressed twice.
    session = await openSection('?mock=1', false, true);
    await session.page.keyboard.press('Enter');
    await session.page.keyboard.press('Enter');
    report.mock = await session.page.evaluate(function () {
        return {
            url: window.location.href,
            mock: Sections.mockMode,
            firstStatus: document.querySelectorAll('.section-tool-status')[0].innerHTML,
            status: document.getElementById('status').innerHTML,
            callCount: typeof window.__runCount === 'number' ? window.__runCount : null
        };
    });
    await session.context.close();

    // Missing method is honest and does not call anything.
    session = await openSection('?from=applications', true, false);
    report.missingMethod = await session.page.evaluate(function () {
        return {
            firstStatus: document.querySelectorAll('.section-tool-status')[0].innerHTML,
            runCount: window.__runCount
        };
    });
    await session.page.evaluate(function () { Sections.runtime.input.handleKey(13, null); });
    report.missingMethod.afterEnter = await session.page.evaluate(function () {
        return {
            status: document.getElementById('status').innerHTML,
            result: Sections.lastExternalLaunch || null,
            runCount: window.__runCount
        };
    });
    await session.context.close();

    await browser.close();
    await new Promise(resolve => server.close(resolve));

    const failures = [];
    const requiredFields = ['id', 'name', 'description', 'appId', 'launchable',
        'confirmedOnDevice', 'launchMethod', 'status', 'source'];
    if (report.before.mock || report.before.tools !== 3 ||
            report.before.first.externalId !== 'browser-example' ||
            report.before.first.name !== 'Samsung Full Browser' ||
            report.before.first.appId !== '29_fullbrowser' ||
            report.before.first.launchable !== true ||
            report.before.first.confirmedOnDevice !== true ||
            !requiredFields.every(field =>
                Object.prototype.hasOwnProperty.call(report.before.first, field)) ||
            report.before.firstStatus !== 'ДОСТУПНО · ENTER' ||
            report.before.launchHint !== 'ENTER · ЗАПУСК' ||
            report.before.focusCount !== 1 ||
            report.before.firstCardClass.indexOf('app-launchable') === -1 ||
            report.before.runCount !== 0 ||
            report.before.appScrollWidth > 960 || report.before.appScrollHeight > 540) {
        failures.push('Applications card was not prepared correctly');
    }
    if (report.arrowDown.selectedIndex !== 1 || report.arrowDown.focusedCount !== 1 ||
            report.arrowUp.selectedIndex !== 0 || report.arrowUp.focusedCount !== 1) {
        failures.push('arrow focus did not move between application cards');
    }
    if (report.launch.url.indexOf('section-applications.html') === -1 ||
            report.launch.status.indexOf('ЗАПУСК ЗАПРОШЕН') === -1 ||
            report.launch.runCount !== 1 ||
            report.launch.launchArgs.length !== 1 ||
            report.launch.launchArgs[0][0] !== '29_fullbrowser' ||
            report.launch.launchArgs[0][1] !== 'http://www.google.com' ||
            !report.launch.result || report.launch.result.status !== 'CALL_ACCEPTED') {
        failures.push('single ENTER did not launch the stub browser correctly');
    }
    if (report.return.url.indexOf('index.html') === -1 ||
            report.return.section !== 'applications' ||
            report.return.selectedIndex !== 1 ||
            report.return.label !== 'Приложения') {
        failures.push('RETURN did not restore Home focus');
    }
    if (!report.mock.mock || report.mock.firstStatus !== 'ПРОВЕРКА · ЗАПУСК ЗАБЛОКИРОВАН' ||
            report.mock.status.indexOf('В РЕЖИМЕ ПРОВЕРКИ') === -1 ||
            (report.mock.callCount !== null && report.mock.callCount !== 0)) {
        failures.push('Mock Mode launch was not blocked');
    }
    if (report.missingMethod.firstStatus !== 'НЕДОСТУПНО · МЕТОДА НЕТ' ||
            report.missingMethod.afterEnter.status.indexOf('МЕТОД ЗАПУСКА НЕДОСТУПЕН') === -1 ||
            report.missingMethod.afterEnter.runCount !== 0) {
        failures.push('missing method was not handled honestly');
    }
    failures.push.apply(failures, report.consoleErrors.map(e => 'console: ' + e));
    failures.push.apply(failures, report.pageErrors.map(e => 'page: ' + e));

    const text = ['EXTERNAL LAUNCH QA · ' + LABEL,
        'before: ' + JSON.stringify(report.before),
        'arrowDown: ' + JSON.stringify(report.arrowDown),
        'arrowUp: ' + JSON.stringify(report.arrowUp),
        'launch: ' + JSON.stringify(report.launch),
        'return: ' + JSON.stringify(report.return),
        'mock: ' + JSON.stringify(report.mock),
        'missing: ' + JSON.stringify(report.missingMethod),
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
