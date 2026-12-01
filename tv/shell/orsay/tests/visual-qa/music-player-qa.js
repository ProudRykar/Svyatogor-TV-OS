/*
 * Svyatogor TV OS - Music Player visual QA.
 *
 * Explicitly labelled QA stub harness. No TV widget is installed, no real USB
 * device is read and no hardware playback occurs. FileSystem and
 * SAMSUNG-INFOLINK-PLAYER are browser stubs; all results are STUB_ONLY.
 */
import fs from 'fs';
import path from 'path';
import http from 'http';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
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
    '.xml': 'application/xml; charset=utf-8'
};

function serve(root) {
    return http.createServer(function (req, res) {
        const url = new URL(req.url, 'http://127.0.0.1');
        let rel = decodeURIComponent(url.pathname);
        if (rel === '/' || rel === '') rel = '/music-player.html';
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

function stubScript() {
    return [
        '(function(){',
        'window.__mp={calls:[],fs:{',
        '"/dtv/usb/":[{name:"sda",isDir:true}],',
        '"/dtv/usb/sda":[{name:"АнимациЯ",isDir:true},{name:"Readme.txt",isDir:false}],',
        '"/dtv/usb/sda/АнимациЯ":[{name:"АнимациЯ - Ильич.mp3",isDir:false,size:100},',
        '  {name:"track.aac",isDir:false},{name:"unknown.bin",isDir:false}]',
        '}};',
        /* STUB_ONLY ID3v1 provider: no real file is read on the TV. */
        'function mpTag(title, artist, album, year){',
        ' var b=new Uint8Array(128);',
        ' function put(text, offset, length){',
        '  var i; for(i=0;i<length;i+=1){ b[offset+i]=i<text.length?text.charCodeAt(i):0; }',
        ' }',
        ' b[0]=84;b[1]=65;b[2]=71;',
        ' put(title,3,30);put(artist,33,30);put(album,63,30);put(year,93,4);',
        ' b[127]=17; return b;',
        '}',
        'window.__mp.metadata={"/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3":',
        ' mpTag("Test Title","Test Artist","Test Album","2026")};',
        'window.MusicMetadataProvider={read:function(path, done){',
        ' done(window.__mp.metadata[path] ? {bytes:window.__mp.metadata[path]} : null);',
        '}};',
        'window.Common={API:{',
        'Widget:function(){this.sendReadyEvent=function(){};this.sendExitEvent=function(){};',
        'this.sendReturnEvent=function(){};this.blockNavigation=function(){};',
        'this.putInnerHTML=function(el,html){if(el){el.innerHTML=String(html);}};},',
        'TVKeyValue:function(){this.KEY_UP=38;this.KEY_DOWN=40;this.KEY_LEFT=37;',
        'this.KEY_RIGHT=39;this.KEY_ENTER=13;this.KEY_RETURN=461;this.KEY_EXIT=0;',
        'this.KEY_RED=18;this.KEY_GREEN=20;this.KEY_YELLOW=21;this.KEY_BLUE=22;',
        'this.KEY_PLAY=80;this.KEY_PAUSE=79;this.KEY_STOP=83;this.KEY_PREVIOUS=81;',
        'this.KEY_NEXT=87;this.KEY_DELETE=46;}',
        '}};',
        'window.FileSystem=function FileSystem(){',
        'this.readDir=function(p){return window.__mp.fs[String(p)]||[];};};',
        'if(typeof HTMLObjectElement!=="undefined"){',
        'function mpCall(name,args){window.__mp.calls.push([name].concat(args||[]));return 1;}',
        'Object.defineProperty(HTMLObjectElement.prototype,"InitPlayer",{configurable:true,',
        'value:function(p){return mpCall("InitPlayer",[p]);}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"StartPlayback",{configurable:true,',
        'value:function(){return mpCall("StartPlayback",[]);}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Stop",{configurable:true,',
        'value:function(){return mpCall("Stop",[]);}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Pause",{configurable:true,',
        'value:function(){return mpCall("Pause",[]);}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Resume",{configurable:true,',
        'value:function(){return mpCall("Resume",[]);}});',
        'Object.defineProperty(HTMLObjectElement.prototype,"Execute",{configurable:true,',
        'value:function(){window.__mp.calls.push(["Execute"]);return 1;}});',
        '}',
        '})();'
    ].join('\n');
}

const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

async function main() {
    fs.mkdirSync(ARTIFACTS, {recursive: true});
    const server = serve(PROJECT);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const browser = await chromium.launch({executablePath: CHROMIUM_PATH, headless: true});
    const page = await browser.newPage({viewport: {width: 960, height: 540}});
    const errors = [];
    page.on('console', (message) => {
        /* $MANAGER_WIDGET script URLs are intentionally absent in local QA. */
        if (message.type() === 'error' &&
                message.text().indexOf('Failed to load resource') === -1) {
            errors.push('console: ' + message.text());
        }
    });
    page.on('pageerror', (error) => errors.push('pageerror: ' + error.message));

    await page.addInitScript(stubScript());
    await page.goto('http://127.0.0.1:' + port + '/music-player.html');
    await page.waitForFunction(() => window.MusicPlayerApp &&
        window.MusicPlayerApp.controller);

    check('Remote focus target is focusable and receives focus',
        await page.evaluate(() => {
            const target = document.getElementById('remote-focus');
            return !!target && target.tagName === 'A' &&
                document.activeElement === target;
        }),
        await page.evaluate(() => ({
            tag: document.getElementById('remote-focus').tagName,
            active: document.activeElement.id
        })));

    check('Header and footer occupy separate full-width bands',
        await page.evaluate(() => {
            const h = document.getElementById('header').getBoundingClientRect();
            const f = document.getElementById('footer').getBoundingClientRect();
            return h.x === 0 && h.y === 0 && h.width === 960 && h.height === 50 &&
                f.x === 0 && f.y === 508 && f.width === 960 && f.height === 32 &&
                h.bottom <= f.top;
        }),
        await page.evaluate(() => ({
            header: document.getElementById('header').getBoundingClientRect().toJSON(),
            footer: document.getElementById('footer').getBoundingClientRect().toJSON()
        })));

    check('Transport buttons are separated and inside the 960x540 viewport',
        await page.evaluate(() => {
            const ids = ['mp-control-previous', 'mp-control-toggle', 'mp-control-next'];
            const boxes = ids.map((id) => document.getElementById(id).getBoundingClientRect());
            return boxes[0].right < boxes[1].left &&
                boxes[1].right < boxes[2].left &&
                boxes[2].right <= 960 && boxes[2].bottom <= 540;
        }),
        await page.evaluate(() => ['mp-control-previous', 'mp-control-toggle', 'mp-control-next']
            .map((id) => document.getElementById(id).getBoundingClientRect().toJSON())));

    check('Footer hints do not overlap each other',
        await page.evaluate(() => {
            const spans = Array.prototype.slice.call(
                document.querySelectorAll('#footer span'));
            for (let i = 1; i < spans.length; i += 1) {
                if (spans[i].getBoundingClientRect().left <
                        spans[i - 1].getBoundingClientRect().right) {
                    return false;
                }
            }
            return spans.length === 4;
        }),
        await page.evaluate(() => Array.prototype.slice.call(
            document.querySelectorAll('#footer span'))
            .map((el) => el.getBoundingClientRect().toJSON())));

    check('Mock-mode banner is hidden when Common API is available',
        await page.evaluate(() => {
            const banner = document.getElementById('mock-banner');
            return window.MusicPlayerApp.mockMode === false &&
                !!banner && window.getComputedStyle(banner).display === 'none';
        }),
        await page.evaluate(() => ({
            mockMode: window.MusicPlayerApp.mockMode,
            display: window.getComputedStyle(document.getElementById('mock-banner')).display
        })));

    const initialCalls = await page.evaluate(() => window.__mp.calls.slice(0));
    check('No native call on page load', initialCalls.length === 0, initialCalls);
    check('USB root is discovered from stubbed FileSystem',
        (await page.textContent('#mp-roots')).indexOf('/dtv/usb/sda') !== -1);
    check('Cyrillic folder is visible',
        (await page.textContent('#mp-library-rows')).indexOf('АнимациЯ') !== -1);
    check('Unknown file remains visible but unmarked',
        (await page.textContent('#mp-library-rows')).indexOf('Readme.txt') !== -1);

    async function key(code) {
        await page.evaluate((value) => {
            const element = document.getElementById('remote-focus') || document.body;
            const event = new KeyboardEvent('keydown', {keyCode: value, which: value, bubbles: true});
            Object.defineProperty(event, 'keyCode', {get: function () { return value; }});
            if (element.onkeydown) {
                element.onkeydown(event);
            } else {
                window.MusicPlayerApp.runtime.input.handleKey(value, event);
            }
        }, code);
    }

    check('Initial library focus is on the first folder row',
        await page.evaluate(() => {
            const focused = document.querySelector('.mp-row.focus');
            return !!focused && focused.textContent.indexOf('АнимациЯ') !== -1 &&
                window.MusicPlayerApp.zone === 'library' &&
                window.MusicPlayerApp.selected === 0;
        }));

    await key(40);
    check('DOWN moves selection to the next file row',
        await page.evaluate(() => {
            const focused = document.querySelector('.mp-row.focus');
            return !!focused && focused.textContent.indexOf('Readme.txt') !== -1 &&
                window.MusicPlayerApp.selected === 1;
        }),
        await page.evaluate(() => ({
            selected: window.MusicPlayerApp.selected,
            focused: document.querySelector('.mp-row.focus').textContent
        })));

    await key(38);
    check('UP returns selection to the folder row',
        await page.evaluate(() => {
            const focused = document.querySelector('.mp-row.focus');
            return !!focused && focused.textContent.indexOf('АнимациЯ') !== -1 &&
                window.MusicPlayerApp.selected === 0;
        }));

    await key(13);
    check('ENTER opens the nested Cyrillic directory',
        (await page.textContent('#mp-path')) === '/dtv/usb/sda/АнимациЯ',
        await page.textContent('#mp-path'));
    check('Nested MP3 is listed',
        (await page.textContent('#mp-library-rows')).indexOf('АнимациЯ - Ильич.mp3') !== -1);

    const mp3Index = await page.evaluate(() => MusicPlayerApp.rows.findIndex((row) =>
        row.action === 'track' && row.entry.name.indexOf('Ильич') !== -1));
    check('MP3 row is selectable', mp3Index >= 0, mp3Index);
    for (let step = 0; step < mp3Index; step += 1) {
        await key(40);
    }
    await key(13);
    await page.waitForFunction(() => window.__mp.calls.length >= 2);
    const playCalls = await page.evaluate(() => window.__mp.calls.slice(0));
    check('ENTER plays the selected MP3 through Direct Player',
        playCalls[0][0] === 'InitPlayer' &&
        playCalls[0][1] === '/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3' &&
        playCalls[1][0] === 'StartPlayback', playCalls);
    check('Now-playing card is visible and state awaits callback',
        await page.evaluate(() => {
            const card = document.getElementById('mp-now-section');
            return card && card.offsetHeight > 0 &&
                document.getElementById('mp-tab-library') === null;
        }) && (await page.textContent('#mp-state')) === 'BUFFERING',
        await page.textContent('#mp-state'));
    check('Callback properties use firmware string paths',
        await page.evaluate(() => {
            const object = document.getElementById('music-player-native');
            return object && object.OnStreamInfoReady === 'PlayerEvtListener.OnStreamInfoReady' &&
                typeof window.PlayerEvtListener.OnStreamInfoReady === 'function';
        }));
    check('ID3 tags are displayed in the now-playing card',
        (await page.textContent('#mp-track-artist')).indexOf('Test Artist') !== -1 &&
        (await page.textContent('#mp-track-album')).indexOf('Test Album') !== -1 &&
        (await page.textContent('#mp-track-title')).indexOf('Test Title') !== -1 &&
        (await page.textContent('#mp-title-source')).indexOf('ID3') !== -1,
        {
            title: await page.textContent('#mp-track-title'),
            artist: await page.textContent('#mp-track-artist'),
            album: await page.textContent('#mp-track-album'),
            source: await page.textContent('#mp-title-source')
        });
    check('Now-playing card fits inside the 960x540 viewport',
        await page.evaluate(() => {
            const card = document.getElementById('mp-now-section');
            const app = document.getElementById('app');
            const cover = document.getElementById('mp-cover');
            return !!card && card.offsetTop + card.offsetHeight <= app.clientHeight &&
                !!cover && cover.offsetWidth === 150 && cover.offsetHeight === 150 &&
                app.scrollHeight <= 540;
        }),
        await page.evaluate(() => {
            const card = document.getElementById('mp-now-section');
            return {bottom: card.offsetTop + card.offsetHeight,
                appHeight: document.getElementById('app').scrollHeight};
        }));

    await page.evaluate(() => window.PlayerEvtListener.OnBufferingComplete('', ''));
    check('OnBufferingComplete moves state to PLAYING',
        (await page.textContent('#mp-state')) === 'PLAYING',
        await page.textContent('#mp-state'));
    await page.evaluate(() => window.PlayerEvtListener.OnCurrentPlayTime('12000', ''));
    check('Unknown duration shows only elapsed time and an inactive strip',
        (await page.textContent('#mp-elapsed')).indexOf('00:12') !== -1 &&
        (await page.textContent('#mp-duration')) === '--:--' &&
        (await page.textContent('#mp-duration-source')).indexOf('UNKNOWN_DURATION') !== -1 &&
        (await page.textContent('#mp-duration-source')).indexOf('ТОЛЬКО ВРЕМЯ') !== -1 &&
        (await page.textContent('#mp-duration-source')).indexOf('ШКАЛА') === -1 &&
        /width:\s*0%/.test(await page.getAttribute('#mp-progress-fill', 'style')) &&
        (await page.evaluate(() => document.getElementById('mp-progress-knob').style.display)) === 'none',
        {
            elapsed: await page.textContent('#mp-elapsed'),
            duration: await page.textContent('#mp-duration'),
            source: await page.textContent('#mp-duration-source'),
            fill: await page.getAttribute('#mp-progress-fill', 'style'),
            knob: await page.evaluate(() => document.getElementById('mp-progress-knob').style.display)
        });

    const elapsedBeforePause = await page.textContent('#mp-elapsed');
    await key(79);
    await page.evaluate(() => window.PlayerEvtListener.OnCurrentPlayTime('15000', ''));
    check('PAUSE key calls Pause() and freezes elapsed time',
        (await page.textContent('#mp-state')) === 'PAUSED' &&
        (await page.textContent('#mp-elapsed')) === elapsedBeforePause &&
        (await page.evaluate(() => window.__mp.calls.some((entry) => entry[0] === 'Pause'))),
        {before: elapsedBeforePause, after: await page.textContent('#mp-elapsed')});
    await key(80);
    check('PLAY key resumes a paused track',
        (await page.textContent('#mp-state')) === 'BUFFERING');
    await key(83);
    check('STOP key calls Stop() and moves to STOPPED',
        (await page.textContent('#mp-state')) === 'STOPPED' &&
        (await page.evaluate(() => window.__mp.calls.some((entry) => entry[0] === 'Stop'))));

    /* Explicit QA stubs: provider callbacks are delayed by hand and their
       paths are not real USB reads. This verifies the token/identity guard. */
    await page.evaluate(() => {
        const app = window.MusicPlayerApp;
        const mp3 = app.queue.items[app.queue.indexOfPath(
            '/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3')];
        const aac = app.queue.items[app.queue.indexOfPath(
            '/dtv/usb/sda/АнимациЯ/track.aac')];
        const callbacks = [];
        delete mp3.tags;
        delete aac.tags;
        window.MusicMetadata.tagCache = {};
        window.MusicMetadata.tagCacheOrder = [];
        window.MusicMetadata.inFlight = {};
        delete app.metaByPath[mp3.path];
        delete app.metaByPath[aac.path];
        delete app.coverByPath[mp3.path];
        delete app.coverByPath[aac.path];
        window.__mp.metadataCallbacks = callbacks;
        window.MusicMetadataProvider.read = function (path, done) {
            callbacks.push({path: path, done: done});
        };
        app.startPlayback(mp3);
        app.startPlayback(aac);
        window.__mp.metadataCallbackCount = callbacks.length;
        window.__mp.metadataCallbackPaths = callbacks.map(function (entry) {
            return entry.path;
        });
        callbacks[0].done({tags: {title: 'STALE TITLE', artist: 'STALE ARTIST'}});
        callbacks[1].done({tags: {title: 'FRESH TITLE', artist: 'FRESH ARTIST'}});
    });
    check('Both metadata provider reads were requested for the two active paths',
        await page.evaluate(() => {
            const paths = window.__mp.metadataCallbackPaths || [];
            return paths.length === 2 &&
                paths[0].indexOf('Ильич.mp3') !== -1 &&
                paths[1].indexOf('track.aac') !== -1;
        }),
        await page.evaluate(() => window.__mp.metadataCallbackPaths));
    check('Late provider callback cannot overwrite the next track',
        (await page.textContent('#mp-track-title')).indexOf('FRESH TITLE') !== -1 &&
        (await page.textContent('#mp-track-artist')).indexOf('FRESH ARTIST') !== -1 &&
        (await page.textContent('#mp-track-title')).indexOf('STALE') === -1,
        {
            title: await page.textContent('#mp-track-title'),
            artist: await page.textContent('#mp-track-artist')
        });

    await page.evaluate(() => {
        const app = window.MusicPlayerApp;
        const mp3 = app.queue.items[app.queue.indexOfPath(
            '/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3')];
        mp3.tags = {length: '123000', durationSource: 'ID3 TLEN'};
        app.queue.select(app.queue.indexOfPath(mp3.path));
        app.startPlayback(mp3);
    });
    await page.evaluate(() => window.PlayerEvtListener.OnBufferingComplete('', ''));
    await page.evaluate(() => window.PlayerEvtListener.OnCurrentPlayTime('61500', ''));
    check('TLEN string is METADATA_DURATION and drives proportional progress',
        (await page.textContent('#mp-duration')) === '02:03' &&
        (await page.textContent('#mp-duration-source')).indexOf('METADATA_DURATION') !== -1 &&
        (await page.textContent('#mp-duration-source')).indexOf('ID3 TLEN') !== -1 &&
        /width:\s*50%/.test(await page.getAttribute('#mp-progress-fill', 'style')),
        {
            duration: await page.textContent('#mp-duration'),
            source: await page.textContent('#mp-duration-source'),
            fill: await page.getAttribute('#mp-progress-fill', 'style')
        });

    await page.evaluate(() => window.PlayerEvtListener.OnRenderingComplete('', ''));
    check('Rendering complete moves the progress bar to the end',
        /width:\s*100%/.test(await page.getAttribute('#mp-progress-fill', 'style')),
        await page.getAttribute('#mp-progress-fill', 'style'));

    await page.waitForFunction(() => window.MusicPlayerApp.controller.state.track &&
        window.MusicPlayerApp.controller.state.track.path.indexOf('track.aac') !== -1,
        null, {timeout: 3000});
    check('Automatic A → B completion moves highlight from A to B',
        await page.evaluate(() => {
            const app = window.MusicPlayerApp;
            const current = document.querySelectorAll('.mp-row-current');
            const rows = Array.prototype.slice.call(document.querySelectorAll('.mp-row'));
            const oldRow = rows.filter((row) => row.textContent.indexOf('Ильич.mp3') !== -1)[0];
            return current.length === 1 &&
                current[0].textContent.indexOf('track.aac') !== -1 &&
                !!oldRow && oldRow.className.indexOf('mp-row-current') === -1 &&
                app.rows[app.selected] && app.rows[app.selected].entry &&
                app.rows[app.selected].entry.name === 'track.aac';
        }),
        await page.evaluate(() => ({
            selected: window.MusicPlayerApp.rows[window.MusicPlayerApp.selected],
            current: Array.prototype.slice.call(document.querySelectorAll('.mp-row-current'))
                .map((row) => row.textContent),
            track: window.MusicPlayerApp.controller.state.track
        })));

    await key(81);
    await page.waitForFunction(() => window.MusicPlayerApp.controller.state.track &&
        window.MusicPlayerApp.controller.state.track.path.indexOf('Ильич.mp3') !== -1);
    check('Previous switches library highlight to the player state track',
        await page.evaluate(() => {
            const current = document.querySelector('.mp-row-current');
            return !!current && current.textContent.indexOf('Ильич.mp3') !== -1;
        }));
    await key(87);
    await page.waitForFunction(() => window.MusicPlayerApp.controller.state.track &&
        window.MusicPlayerApp.controller.state.track.path.indexOf('track.aac') !== -1);
    check('Next switches library highlight to the player state track',
        await page.evaluate(() => {
            const current = document.querySelector('.mp-row-current');
            return !!current && current.textContent.indexOf('track.aac') !== -1;
        }));

    check('Queue still holds every file from the launched folder',
        await page.evaluate(() => {
            const names = window.MusicPlayerApp.queue.items.map((item) => item.name).sort();
            return names.length === 3 && names.join('|') ===
                ['АнимациЯ - Ильич.mp3', 'track.aac', 'unknown.bin'].sort().join('|');
        }),
        await page.evaluate(() => window.MusicPlayerApp.queue.items.map((item) => item.name)));
    check('Hidden diagnostics are not displayed in the user interface',
        await page.evaluate(() => {
            const panel = document.getElementById('mp-diagnostics');
            return panel && window.getComputedStyle(panel).display === 'none' &&
                document.querySelector('.mp-tab') === null;
        }));

    await key(39);
    check('RIGHT enters player controls with primary button focused',
        await page.evaluate(() => window.MusicPlayerApp.zone === 'controls' &&
            window.MusicPlayerApp.controlFocus === 1 &&
            document.getElementById('mp-control-toggle').className.indexOf('focus') !== -1));
    await key(39);
    check('RIGHT moves focus to the next-track button',
        await page.evaluate(() => window.MusicPlayerApp.controlFocus === 2 &&
            document.getElementById('mp-control-next').className.indexOf('focus') !== -1));
    await key(37);
    check('LEFT moves focus back to the primary button',
        await page.evaluate(() => window.MusicPlayerApp.controlFocus === 1));
    await key(37);
    check('LEFT moves focus to previous, then LEFT returns to library',
        await page.evaluate(() => window.MusicPlayerApp.controlFocus === 0));
    await key(37);
    check('LEFT from the first control returns to library focus',
        await page.evaluate(() => window.MusicPlayerApp.zone === 'library'));
    await key(39);
    await key(38);
    check('UP returns from controls to library navigation',
        await page.evaluate(() => window.MusicPlayerApp.zone === 'library'));

    await page.evaluate(() => {
        const app = window.MusicPlayerApp;
        const listing = [];
        for (let i = 0; i < 100; i += 1) {
            listing.push({name: 'track-' + i + '.mp3', isDir: false});
        }
        window.__mp.fs['/dtv/usb/sda/Много'] = listing;
        app.path = '/dtv/usb/sda/Много';
        app.library.refresh(app.path);
        app.setZone('library');
        app.render();
        app.selected = app.rows.length - 1;
        app.renderRows();
        app.ensureSelectedVisible();
    });
    check('100-row folder scrolls to the last reachable row',
        await page.evaluate(() => window.MusicPlayerApp.scrollOffset > 0 &&
            window.MusicPlayerApp.rows.length === 101 &&
            document.getElementById('mp-library-rows').textContent.indexOf('track-99.mp3') !== -1),
        await page.evaluate(() => ({offset: window.MusicPlayerApp.scrollOffset,
            rows: window.MusicPlayerApp.rows.length})));

    const forbidden = await page.evaluate(() => window.__mp.calls.filter((entry) =>
        entry[0] === 'GetDuration' || entry[0] === 'Execute'));
    check('No GetDuration or Execute call in the UI flow', forbidden.length === 0, forbidden);

    await page.screenshot({path: path.join(ARTIFACTS, 'music-player-final.png')});
    await page.evaluate(() => window.MusicPlayerApp.shutdown());
    check('Shutdown marks controller destroyed',
        await page.evaluate(() => window.MusicPlayerApp.controller.destroyed === true));
    check('No console or page errors', errors.length === 0, errors);

    await browser.close();
    await new Promise((resolve) => server.close(resolve));

    const passed = results.filter((result) => result.pass).length;
    console.log(`music-player-qa ${passed}/${results.length} · STUB_ONLY`);
    for (const result of results) {
        if (!result.pass) { console.log('FAIL:', result.name, JSON.stringify(result.observed)); }
    }
    process.exit(passed === results.length ? 0 : 1);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
