/*
 * Svyatogor TV OS - Music Player audit.
 *
 * Isolated Node VM checks. No TV widget, USB device, Samsung API, file write or
 * network is used. Native Player and FileSystem are QA stubs only. Every
 * playback success in this file is STUB_ONLY, never CONFIRMED_ON_TV.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULES = [
    'js/id3.js',
    'js/runtime/music-player-state.js',
    'js/runtime/music-library.js',
    'js/runtime/music-queue.js',
    'js/runtime/music-player-controller.js',
    'js/runtime/usb-metadata-provider.js',
    'js/runtime/music-metadata.js'
];
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function makeHarness(options) {
    const opts = options || {};
    const calls = [];
    const readPaths = [];
    const writes = [];
    const xhrRequests = [];
    const timers = {};
    const objects = {};
    let timerSequence = 0;
    const listings = opts.listings || {
        '/dtv/usb/': [{name: 'sda', isDir: true}],
        '/dtv/usb/sda': [
            {name: '.', isDir: true},
            {name: '..', isDir: true},
            {name: 'АнимациЯ', isDir: true},
            {name: 'Readme.txt', isDir: false, size: 12}
        ],
        '/dtv/usb/sda/АнимациЯ': [
            {name: 'АнимациЯ - Ильич.mp3', isDir: false, size: 100},
            {name: 'track.aac', isDir: false},
            {name: 'unknown.bin', isDir: false},
            {name: 'notes.txt', isDir: false}
        ],
        '/dtv/usb/sda/Пусто': []
    };

    function nativeList(items) {
        const wrapped = {length: items.length};
        for (let index = 0; index < items.length; index += 1) {
            wrapped[index] = items[index];
        }
        wrapped.item = function (index) { return wrapped[index]; };
        return wrapped;
    }

    function playerStub() {
        const player = {
            InitPlayer: function (value) { calls.push(['InitPlayer', value]); return 1; },
            StartPlayback: function () { calls.push(['StartPlayback']); return 1; },
            Stop: function () { calls.push(['Stop']); return 1; },
            Pause: function () { calls.push(['Pause']); return 1; },
            Resume: function () { calls.push(['Resume']); return 1; },
            GetDuration: function () { calls.push(['GetDuration']); return 0; },
            Execute: function () { calls.push(['Execute']); return 1; }
        };
        return player;
    }

    const documentStub = {
        body: {appendChild: function () { return true; }},
        documentElement: {},
        createElement: function (tag) {
            return {tagName: tag, id: '', style: {}, setAttribute: function (name, value) { this[name] = value; }};
        },
        getElementById: function (id) {
            if (Object.prototype.hasOwnProperty.call(objects, id)) { return objects[id]; }
            return {
                id: id,
                style: {},
                set innerHTML(value) {
                    writes.push([id, String(value)]);
                    if (id === 'music-player-object-container' &&
                            String(value).indexOf('music-player-native') !== -1) {
                        objects['music-player-native'] = playerStub();
                    }
                    if (id === 'music-player-object-container' && String(value) === '') {
                        delete objects['music-player-native'];
                    }
                },
                get innerHTML() { return ''; }
            };
        }
    };

    const sandbox = {
        window: {},
        document: documentStub,
        console,
        Date,
        String,
        Number,
        Boolean,
        Object,
        Array,
        ArrayBuffer,
        Math,
        JSON,
        RegExp,
        Uint8Array,
        isFinite,
        parseInt,
        setTimeout: function (fn, ms) {
            timerSequence += 1;
            timers[timerSequence] = {fn: fn, ms: ms};
            return timerSequence;
        },
        clearTimeout: function (id) { delete timers[id]; }
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    sandbox.Svyatogor = sandbox.window.Svyatogor;
    sandbox.XMLHttpRequest = function () {
        this.readyState = 0;
        this.status = 0;
        this.response = null;
        this.onreadystatechange = null;
        this.onerror = null;
        this.open = function (method, url) {
            this.method = method;
            this.path = url;
            this.readyState = 1;
        };
        this.setRequestHeader = function (name, value) {
            this.range = value;
        };
        this.send = function () {
            const self = this;
            const bytes = new Uint8Array(16);
            bytes[0] = 0x49; bytes[1] = 0x44; bytes[2] = 0x33; bytes[3] = 3;
            xhrRequests.push({path: this.path, range: this.range});
            this.readyState = 4;
            this.status = 200;
            this.response = bytes.buffer;
            if (self.onreadystatechange) { self.onreadystatechange(); }
        };
    };

    if (!opts.noFileSystem) {
        if (opts.directFileSystem) {
            const direct = {
                readDir: function (requested) {
                    readPaths.push(String(requested));
                    const found = listings[String(requested)] || [];
                    return opts.objectPaths && opts.objectPaths[String(requested)] ?
                        nativeList(found) : found;
                }
            };
            sandbox.FileSystem = direct;
            sandbox.window.FileSystem = direct;
        } else {
            sandbox.FileSystem = function FileSystem() {
                if (opts.constructThrows) { throw new Error('fs ctor failed'); }
                this.readDir = function (requested) {
                    readPaths.push(String(requested));
                    if (opts.throwPaths && opts.throwPaths[String(requested)]) {
                        throw new Error('USB disconnected');
                    }
                    if (opts.failPaths && opts.failPaths[String(requested)]) {
                        return null;
                    }
                    const found = listings[String(requested)] || [];
                    return opts.objectPaths && opts.objectPaths[String(requested)] ?
                        nativeList(found) : found;
                };
            };
        }
    }

    vm.createContext(sandbox);
    for (const file of MODULES) {
        vm.runInContext(fs.readFileSync(path.join(PROJECT, file), 'utf8'), sandbox,
            {filename: file});
    }

    return {
        sandbox,
        calls,
        readPaths,
        writes,
        xhrRequests,
        timers,
        objects,
        listings,
        runTimer: function (id) {
            if (timers[id]) {
                const fn = timers[id].fn;
                delete timers[id];
                fn();
                return true;
            }
            return false;
        },
        makeLibrary: function (extra) {
            return new sandbox.MusicLibrary(Object.assign({mockMode: false}, extra || {}));
        },
        makeController: function (queue, extra) {
            return new sandbox.MusicPlayerController(Object.assign({
                stateModule: sandbox.MusicPlayerState,
                queue: queue || new sandbox.MusicQueue()
            }, extra || {}));
        }
    };
}

function countMethod(calls, method) {
    return calls.filter((entry) => entry[0] === method).length;
}

/* 1. ES5-only source shape. */
const allSources = MODULES.map((file) => fs.readFileSync(path.join(PROJECT, file), 'utf8'));
check('ES5 source: no let/const/arrow/class/Promise/async',
    allSources.every((source) => !/\b(let|const|class|async|await)\b|=>|\bPromise\b/.test(source)));

/* 2-7. USB library. */
{
    const h = makeHarness();
    const fsResult = h.makeLibrary().getFileSystem();
    check('FileSystem constructed from object without direct readDir',
        fsResult.ok && fsResult.mode === 'constructed' &&
            fsResult.attempts.some((line) => line.indexOf('constructed readDir=function') !== -1),
        fsResult.mode);
}
{
    const h = makeHarness({directFileSystem: true});
    const fsResult = h.makeLibrary().getFileSystem();
    check('Direct FileSystem object with readDir is accepted',
        fsResult.ok && fsResult.mode === 'direct object', fsResult.mode);
}
{
    const h = makeHarness();
    const library = h.makeLibrary();
    const roots = library.discoverRoots(false);
    check('USB root discovered from /dtv/usb/ listing',
        roots.ok && roots.roots.indexOf('/dtv/usb/sda') !== -1, roots.roots);
    check('Root listing is not repeated after discovery',
        h.readPaths.filter((entry) => entry === '/dtv/usb/').length === 1, h.readPaths);
}
{
    const h = makeHarness();
    const library = h.makeLibrary();
    const listing = library.listDirectory('/dtv/usb/sda/АнимациЯ', false);
    const mp3 = listing.entries.filter((entry) => entry.name === 'АнимациЯ - Ильич.mp3')[0];
    check('Nested Cyrillic directory is listed', listing.ok && !!mp3,
        listing.entries.map((entry) => entry.name));
    check('Supported music extension is marked', !!mp3 && mp3.supported === true);
    check('Unknown file is kept in the library but not marked supported',
        listing.entries.some((entry) => entry.name === 'unknown.bin' && entry.supported === false));
    const parent = library.listDirectory('/dtv/usb/sda', false);
    check('Directory and file are distinguished',
        parent.entries.some((entry) => entry.name === 'АнимациЯ' && entry.isDirectory) &&
        !!mp3 && mp3.isFile === true);
    check('Dot entries from readDir are hidden',
        !parent.entries.some((entry) => entry.name === '.' || entry.name === '..'));
    library.listDirectory('/dtv/usb/sda/АнимациЯ', false);
    check('Directory cache prevents repeated readDir',
        h.readPaths.filter((entry) => entry === '/dtv/usb/sda/АнимациЯ').length === 1, h.readPaths);
    library.refresh('/dtv/usb/sda/АнимациЯ');
    check('Explicit refresh re-reads the same directory',
        h.readPaths.filter((entry) => entry === '/dtv/usb/sda/АнимациЯ').length === 2);
}
{
    const h = makeHarness();
    const result = h.makeLibrary().listDirectory('/dtv/usb/sda/Пусто', false);
    check('Empty directory returns an empty list without error',
        result.ok && result.entries.length === 0, result);
}
{
    const h = makeHarness({failPaths: {'/dtv/usb/sda/Нет': true}});
    const result = h.makeLibrary().listDirectory('/dtv/usb/sda/Нет', false);
    check('Null readDir result becomes a readable error',
        !result.ok && /no result/i.test(result.error), result.error);
}
{
    const h = makeHarness({throwPaths: {'/dtv/usb/sda/Сбой': true}});
    const result = h.makeLibrary().listDirectory('/dtv/usb/sda/Сбой', false);
    check('readDir exception is caught', !result.ok && /threw/.test(result.error), result.error);
}
{
    const h = makeHarness({objectPaths: {'/dtv/usb/sda': true}});
    const result = h.makeLibrary().listDirectory('/dtv/usb/sda', false);
    check('Array-like FileSystem list is normalised',
        result.ok && result.entries.length === 2 && result.entries[0].name === 'АнимациЯ');
}
{
    const h = makeHarness({noFileSystem: true});
    const result = h.makeLibrary().discoverRoots(false);
    check('Missing FileSystem does not crash the library',
        !result.ok && result.roots.length === 0, result.error);
}
{
    const h = makeHarness();
    const library = new h.sandbox.MusicLibrary({
        mockMode: true,
        mockRoots: ['/dtv/usb/sdz'],
        mockListings: {'/dtv/usb/sdz': [{name: 'Мок.mp3', isDir: false}]}
    });
    const listing = library.listDirectory('/dtv/usb/sdz', false);
    check('Mock library mode uses QA data only',
        listing.ok && listing.entries[0].name === 'Мок.mp3' && h.readPaths.length === 0);
}

/* 8-11. Queue. */
{
    const harness = makeHarness();
    const queue = new harness.sandbox.MusicQueue();
    const first = {path: '/dtv/usb/sda/1.mp3', name: '1.mp3'};
    const second = {path: '/dtv/usb/sda/2.mp3', name: '2.mp3'};
    const third = {path: '/dtv/usb/sda/3.mp3', name: '3.mp3'};
    queue.add(first);
    queue.add(second);
    queue.add(third);
    queue.select(1);
    check('Queue add and select', queue.items.length === 3 && queue.current().path === second.path);
    check('Queue next moves to the following track', queue.next().path === third.path);
    check('Queue next wraps to first', queue.next().path === first.path);
    check('Queue previous wraps to last', queue.previous().path === third.path);
    queue.select(2);
    const removed = queue.remove(2);
    check('Removing current track keeps a valid current index',
        removed.ok && removed.currentChanged && queue.currentIndex === 1 &&
        queue.current().path === second.path, queue.currentIndex);
    queue.setMode('repeat-one');
    check('Repeat-one keeps current track on next/previous',
        queue.next().path === queue.current().path && queue.previous().path === queue.current().path);
    queue.clear();
    check('Queue clear is safe on empty queue',
        queue.items.length === 0 && queue.currentIndex === -1 && queue.next() === null);
}

/* 12. State transitions. */
{
    const stateHarness = makeHarness();
    const state = stateHarness.sandbox.MusicPlayerState.create();
    const module = stateHarness.sandbox.MusicPlayerState;
    module.set(state, 'INITIALIZING', 'init');
    module.set(state, 'BUFFERING', 'buffering');
    module.set(state, 'PLAYING', 'callback');
    module.set(state, 'PAUSED', 'pause');
    module.set(state, 'STOPPED', 'stop');
    check('State machine records ordered transitions',
        state.previous === 'PAUSED' && state.value === 'STOPPED' && state.generation === 0,
        state);
}

/* 13-20. Native controller lifecycle. */
{
    const h = makeHarness();
    const controller = h.makeController();
    check('Controller creation makes no native call and no OBJECT',
        h.calls.length === 0 && controller.object === null);
    check('InitPlayer → StartPlayback lifecycle',
        controller.play({path: '/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3', supported: true}) &&
        countMethod(h.calls, 'InitPlayer') === 1 && countMethod(h.calls, 'StartPlayback') === 1 &&
        controller.state.value === 'BUFFERING', h.calls);
    check('Callback properties receive firmware string paths',
        h.objects['music-player-native'].OnStreamInfoReady === 'PlayerEvtListener.OnStreamInfoReady' &&
        typeof h.sandbox.window.PlayerEvtListener.OnStreamInfoReady === 'function');
    check('OnBufferingComplete is required before PLAYING',
        controller.handleCallback('OnBufferingComplete', ['', '']) &&
        controller.state.value === 'PLAYING');
    check('Pause → Resume uses only confirmed methods',
        controller.pause() && controller.state.value === 'PAUSED' &&
        controller.resume() && controller.state.value === 'BUFFERING' &&
        countMethod(h.calls, 'Pause') === 1 && countMethod(h.calls, 'Resume') === 1);
    check('Stop uses verified Stop() method',
        controller.stop('test') && controller.state.value === 'STOPPED' &&
        countMethod(h.calls, 'Stop') === 1);
    check('Reinitialization of another track after Stop does not call Stop twice',
        controller.play({path: '/dtv/usb/sda/second.mp3', supported: true}) &&
        countMethod(h.calls, 'Stop') === 1 && countMethod(h.calls, 'InitPlayer') === 2 &&
        controller.state.generation === 3);
    check('GetDuration and Execute are blocked',
        !controller.call('GetDuration', []).ok && !controller.call('Execute', []).ok &&
        countMethod(h.calls, 'GetDuration') === 0 && countMethod(h.calls, 'Execute') === 0);
}
{
    const h = makeHarness();
    const controller = h.makeController();
    const unsupported = controller.play({path: '/dtv/usb/sda/file.xyz', supported: false});
    check('Unsupported format is rejected with a readable error',
        !unsupported && controller.state.value === 'ERROR' &&
        /не проверен/.test(controller.state.error) && countMethod(h.calls, 'InitPlayer') === 0,
        controller.state.error);
}
{
    const h = makeHarness();
    const queue = new h.sandbox.MusicQueue();
    const controller = h.makeController(queue);
    queue.add({path: '/dtv/usb/sda/one.mp3', name: 'one.mp3', supported: true});
    queue.add({path: '/dtv/usb/sda/two.mp3', name: 'two.mp3', supported: true});
    controller.play(queue.current());
    controller.handleCallback('OnCurrentPlayTime', ['4000', '']);
    controller.handleCallback('OnRenderingComplete', ['', '']);
    const timerIds = Object.keys(h.timers);
    check('OnRenderingComplete moves to COMPLETED',
        controller.state.value === 'COMPLETED' && timerIds.length === 1);
    h.runTimer(Number(timerIds[0]));
    check('Completion advances once to the next track in sequence mode',
        countMethod(h.calls, 'InitPlayer') === 2 &&
        h.calls.filter((entry) => entry[0] === 'InitPlayer')[1][1] === '/dtv/usb/sda/two.mp3');
}
{
    const h = makeHarness();
    const controller = h.makeController();
    controller.play({path: '/dtv/usb/sda/one.mp3', supported: true});
    controller.handleCallback('OnCurrentPlayTime', ['5000', '']);
    controller.play({path: '/dtv/usb/sda/two.mp3', supported: true});
    controller.handleCallback('OnCurrentPlayTime', ['6000', '']);
    controller.handleCallback('OnCurrentPlayTime', ['100', '']);
    check('Decreasing play time from an older track is ignored',
        controller.state.value === 'PLAYING' && controller.lastPlayTime === 6000,
        controller.lastPlayTime);
}
{
    const h = makeHarness();
    const controller = h.makeController();
    controller.play({path: '/dtv/usb/sda/one.mp3', supported: true});
    controller.handleCallback('OnStreamNotFound', ['missing', '']);
    check('Native error callback moves to ERROR', controller.state.value === 'ERROR',
        controller.state.error);
}
{
    const h = makeHarness();
    const controller = h.makeController();
    controller.play({path: '/dtv/usb/sda/one.mp3', supported: true});
    const listener = h.sandbox.window.PlayerEvtListener;
    controller.destroy();
    check('Destroy stops playback and releases callbacks',
        countMethod(h.calls, 'Stop') === 1 && controller.state.value === 'IDLE' &&
        typeof listener.OnStreamInfoReady === 'function' &&
        listener.OnStreamInfoReady() === false && controller.object === null);
    check('Destroy removes the NPAPI OBJECT markup',
        h.writes.some((entry) => entry[0] === 'music-player-object-container' && entry[1] === ''));
}
{
    const h = makeHarness();
    const queue = new h.sandbox.MusicQueue();
    queue.add({path: '/dtv/usb/sda/one.mp3', name: 'one.mp3', supported: true});
    queue.add({path: '/dtv/usb/sda/two.mp3', name: 'two.mp3', supported: true});
    const controller = h.makeController(queue);
    controller.play(queue.current());
    controller.handleCallback('OnRenderingComplete', ['', '']);
    const before = Object.keys(h.timers).length;
    controller.stop('cleanup');
    check('Stop clears pending auto-advance timer',
        before === 1 && Object.keys(h.timers).length === 0);
}

/* Metadata display model. */
{
    const h = makeHarness();
    const meta = h.sandbox.MusicMetadata;
    const view = meta.create({
        name: 'АнимациЯ - Ильич.mp3',
        path: '/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3',
        tags: {title: 'Реальный заголовок', artist: 'Реальный исполнитель',
            album: 'Реальный альбом', length: 123000,
            cover: {data: [255, 216, 255]}}
    });
    check('ID3 tags override filename-derived metadata',
        view.title === 'Реальный заголовок' &&
        view.artist === 'Реальный исполнитель' &&
        view.album === 'Реальный альбом' && view.titleSource === 'ID3', view);
    check('Duration comes only from supplied tags, never from GetDuration',
        view.durationMs === 123000 && meta.formatTime(view.durationMs) === '02:03', view);
    check('Cover bytes are available without inventing metadata',
        /^data:image\/jpeg;base64,/.test(meta.coverDataUrl(view.cover)), view.cover);
    const fallback = meta.create({name: 'Artist - Title.mp3',
        path: '/dtv/usb/sda/Album/Artist - Title.mp3'});
    check('Filename fallback is labelled and never presented as artist',
        fallback.title === 'Artist - Title.mp3' &&
        fallback.titleSource === 'ИМЯ ФАЙЛА' &&
        fallback.artist === meta.UNKNOWN_ARTIST && fallback.album === meta.UNKNOWN_ALBUM, fallback);
    const unknown = meta.create(null);
    check('Missing track yields readable metadata placeholders',
        unknown.title === meta.UNKNOWN && unknown.durationMs === 0, unknown);
}
{
    const h = makeHarness();
    const queue = new h.sandbox.MusicQueue();
    const controller = h.makeController(queue);
    const track = {path: '/dtv/usb/sda/tagged.mp3', name: 'tagged.mp3',
        supported: true, size: '10', folder: '/dtv/usb/sda',
        durationMs: '60000', tags: {title: 'Tagged', artist: 'Artist', hasTags: true}};
    queue.add(track);
    controller.play(queue.current());
    check('Queue and controller preserve supplied metadata fields',
        queue.items[0].tags.title === 'Tagged' && queue.items[0].size === '10' &&
        controller.state.track.tags.artist === 'Artist' &&
        controller.state.track.durationMs === '60000', controller.state.track);
}

{
    const h = makeHarness();
    const provider = h.sandbox.window.MusicMetadataProvider;
    let result = null;
    provider.read('/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3', function (value) {
        result = value;
    });
    check('USB metadata provider returns ArrayBuffer bytes from XHR',
        !!result && !!result.bytes && result.bytes.byteLength === 16 &&
        h.xhrRequests.length === 1 &&
        h.xhrRequests[0].path === '/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3' &&
        typeof h.xhrRequests[0].range === 'undefined', h.xhrRequests);
    result = null;
    provider.read('fixtures/file-read-probe.txt', function (value) { result = value; });
    check('Metadata provider rejects non-USB paths',
        !!result && !!result.error && h.xhrRequests.length === 1);
}

/* Real-bytes duration and extended metadata. */
{
    const h = makeHarness();
    const meta = h.sandbox.MusicMetadata;
    const bytes = new Uint8Array(fs.readFileSync(path.join(__dirname, '..',
        'fixtures', 'usb-music', 'no-tags.mp3')));
    const parsed = meta.parseTags(bytes);
    check('MP3 duration is estimated only from supplied real bytes',
        !!parsed && Number(parsed.length) > 0 && parsed.durationEstimated === true,
        parsed && {length: parsed.length, estimated: parsed.durationEstimated});
    check('Numeric TLEN string is accepted as milliseconds',
        meta.durationMs({length: '123000'}) === 123000,
        meta.durationMs({length: '123000'}));
    const view = meta.create({
        path: '/dtv/usb/sda/extended.mp3',
        name: 'extended.mp3',
        tags: {
            title: 'Title', artist: 'Artist', album: 'Album',
            albumArtist: 'Album Artist', composer: 'Composer',
            genre: 'Rock', year: '2012', track: '3',
            length: '123000', comment: 'Note'
        }
    });
    check('Album artist, composer and other tags have explicit display lines',
        view.albumArtist === 'Album Artist' && view.composer === 'Composer' &&
        view.peopleLine === 'Album Artist · Composer' &&
        view.genreLine === 'Rock · 2012 · №3' &&
        view.otherLine === 'Note' && view.durationSource === 'ID3 TLEN', view);
    let returnedToken = null;
    meta.read({path: '/dtv/usb/sda/token.mp3', name: 'token.mp3'},
        function (result, token) { returnedToken = token; }, 77);
    check('Metadata callback receives the caller token for stale guards',
        returnedToken === 77, returnedToken);
}

{
    const h = makeHarness();
    const meta = h.sandbox.MusicMetadata;
    const track = {path: '/dtv/usb/sda/cache.mp3', name: 'cache.mp3', size: '42'};
    let callbacks = 0;
    meta.read(track, function () { callbacks += 1; }, 1);
    meta.read({path: track.path, name: track.name, size: track.size},
        function () { callbacks += 1; }, 2);
    check('Repeated metadata reads use bounded in-memory tags',
        h.xhrRequests.length === 1 && callbacks === 2, h.xhrRequests.length);
}

/* Progress source and frozen-state checks. */
{
    const h = makeHarness();
    const queue = new h.sandbox.MusicQueue();
    const controller = h.makeController(queue);
    queue.add({path: '/dtv/usb/sda/progress.mp3', name: 'progress.mp3',
        supported: true, size: '10', folder: '/dtv/usb/sda'});
    controller.play(queue.current());
    const listener = h.sandbox.window.PlayerEvtListener;
    listener.OnCurrentPlayTime('5000', '');
    check('OnCurrentPlayTime is the first progress source',
        controller.lastPlayTime === 5000, controller.lastPlayTime);
    controller.pause();
    listener.OnCurrentPlayTime('9000', '');
    check('Trailing time callbacks are ignored while PAUSED',
        controller.lastPlayTime === 5000, controller.lastPlayTime);
    controller.resume();
    listener.OnCurrentPlayTime('11000', '');
    check('Resume accepts the next real time callback',
        controller.lastPlayTime === 11000, controller.lastPlayTime);
    controller.stop('test');
    check('Stop resets progress to unknown',
        controller.lastPlayTime === -1, controller.lastPlayTime);
}
{
    const h = makeHarness();
    const queue = new h.sandbox.MusicQueue();
    const controller = h.makeController(queue);
    const path = '/dtv/usb/sda/observed.mp3';
    queue.add({path: path, name: 'observed.mp3', supported: true, size: '10',
        folder: '/dtv/usb/sda'});
    controller.play(queue.current());
    const listener = h.sandbox.window.PlayerEvtListener;
    listener.OnCurrentPlayTime('40000', '');
    listener.OnRenderingComplete('', '');
    check('Final observed time is OBSERVED_DURATION only',
        controller.observedDurations[path] === 40000 &&
        controller.state.track.durationMs === '40000' &&
        controller.state.track.durationKind === 'OBSERVED_DURATION' &&
        controller.state.track.durationSource === 'OBSERVED_DURATION · ПРИБЛИЗИТЕЛЬНО',
        {observed: controller.observedDurations[path],
            track: controller.state.track});
    controller.stop('replay');
    controller.play(queue.current());
    check('Observed duration is reused as approximate without GetDuration',
        controller.state.track.durationMs === '40000' &&
        controller.state.track.durationKind === 'OBSERVED_DURATION' &&
        controller.state.track.durationSource === 'OBSERVED_DURATION · ПРИБЛИЗИТЕЛЬНО',
        controller.state.track);
}
{
    const h = makeHarness();
    const meta = h.sandbox.MusicMetadata;
    const k = meta.DURATION_KINDS;
    check('METADATA_DURATION outranks OBSERVED_DURATION',
        meta.selectDuration([
            {kind: k.OBSERVED, value: 40000, detail: 'ПРИБЛИЗИТЕЛЬНО'},
            {kind: k.METADATA, value: 120000, detail: 'ID3 TLEN'}
        ]).kind === k.METADATA);
    check('PLAYER_DURATION outranks OBSERVED_DURATION',
        meta.selectDuration([
            {kind: k.OBSERVED, value: 40000, detail: 'ПРИБЛИЗИТЕЛЬНО'},
            {kind: k.PLAYER, value: 90000, detail: 'GET_DURATION'}
        ]).kind === k.PLAYER);
    check('No usable source yields UNKNOWN_DURATION with zero value',
        meta.selectDuration([]).kind === k.UNKNOWN &&
        meta.selectDuration([]).value === 0);
}

const passed = results.filter((result) => result.pass).length;
console.log(`music-player-audit ${passed}/${results.length}`);
for (const result of results) {
    if (!result.pass) {
        console.log('FAIL:', result.name, JSON.stringify(result.observed));
    }
}
process.exit(passed === results.length ? 0 : 1);
