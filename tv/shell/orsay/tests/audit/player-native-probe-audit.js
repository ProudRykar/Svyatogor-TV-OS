/*
 * Svyatogor TV OS - Player Native Probe audit.
 *
 * Isolated Node VM checks. Every OBJECT, FileSystem entry and Player method
 * below is a QA fixture. Mock results are labelled STUB_ONLY and are never
 * presented as confirmation of UE32ES6307 behavior.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULE_PATH = path.join(PROJECT, 'js/runtime/player-native-probe.js');
const MEDIA_PATH = path.join(PROJECT, 'js/runtime/contentsmgr-media.js');
const MEDIA_SCREEN_PATH = path.join(PROJECT, 'js/runtime/contentsmgr-media-screen.js');
const source = fs.readFileSync(MODULE_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function hash(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function makeHarness(options) {
    const opts = options || {};
    const created = [];
    const elements = {};
    const calls = [];
    const events = [];
    const dirs = [];
    const runtimeLines = [];

    function player(id) {
        const object = {
            id,
            setAttribute(name, value) {
                this[name] = value;
            },
            appendChild(child) {
                this.children = this.children || [];
                this.children.push(child);
                if (child.id) { elements[child.id] = child; }
            },
            InitPlayer(url) {
                calls.push({method: 'InitPlayer', args: [url], id});
                return true;
            },
            StartPlayback() {
                calls.push({method: 'StartPlayback', args: [], id});
                return true;
            },
            GetDuration() {
                calls.push({method: 'GetDuration', args: [], id});
                return 12.5;
            },
            Stop() {
                calls.push({method: 'Stop', args: [], id});
                return true;
            },
            Boom() {
                calls.push({method: 'Boom', args: [], id});
                throw new Error('boom');
            },
            Execute() {
                calls.push({method: 'Execute', args: Array.prototype.slice.call(arguments), id});
                return 1;
            },
            Open() {
                calls.push({method: 'Open', args: Array.prototype.slice.call(arguments), id});
                return 1;
            }
        };
        Object.defineProperty(object, 'innerHTML', {
            get() {
                return object._html || '';
            },
            set(html) {
                object._html = html;
                const idMatch = /id="([^"]+)"/.exec(html);
                const classMatch = /classid="([^"]+)"/.exec(html);
                if (!idMatch) { return; }
                const child = player(idMatch[1]);
                child.tagName = 'object';
                if (classMatch) { child.classid = classMatch[1]; }
                object.children = object.children || [];
                object.children.push(child);
                created.push(child);
                elements[idMatch[1]] = child;
            }
        });
        return object;
    }

    function FakeFileSystem() {}
    FakeFileSystem.prototype.readDir = function (directory) {
        dirs.push(directory);
        if (opts.missingFile) {
            return [];
        }
        return [{name: 'АнимациЯ - Ильич.mp3', isDir: false, size: 100}];
    };

    const documentMock = {
        body: {
            appendChild(element) {
                if (element.id) { elements[element.id] = element; }
            }
        },
        getElementById(id) {
            return elements[id] || null;
        },
        createElement(tag) {
            const element = player('');
            element.tagName = tag;
            created.push(element);
            return element;
        }
    };

    const bridge = {
        log(category, event, payload) {
            events.push({level: 'INFO', category, event, payload});
            return true;
        },
        warn(category, event, payload) {
            events.push({level: 'WARN', category, event, payload});
            return true;
        },
        error(category, event, payload) {
            events.push({level: 'ERROR', category, event, payload});
            return true;
        },
        getSessionId() {
            return 'PNP-TEST-SESSION';
        },
        getState() {
            return {enabled: true, reason: 'MockBridge', queued: 0, accepted: events.length};
        }
    };

    const runtime = {
        log(level, text) {
            runtimeLines.push({level, text});
        }
    };

    const sandbox = {
        window: {FileSystem: opts.objectFileSystem ? {} : FakeFileSystem},
        document: documentMock,
        FileSystem: opts.objectFileSystem ? undefined : FakeFileSystem,
        console, Date, Math, JSON, Object, String, Number, Array, isFinite
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    sandbox.Svyatogor = sandbox.window.Svyatogor;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, {filename: MODULE_PATH});

    return {
        created,
        elements,
        calls,
        events,
        dirs,
        runtimeLines,
        bridge,
        runtime,
        sandbox,
        module: sandbox.Svyatogor.Runtime.PlayerNativeProbe,
        run(index, mockMode) {
            this.module.setSelected(index);
            return this.module.runSelected(!!mockMode, runtime, null, bridge);
        }
    };
}

const load = makeHarness();
check('module loads without creating an OBJECT', load.created.length === 0,
    {created: load.created.length});
check('module loads without calling any Player method', load.calls.length === 0,
    {calls: load.calls});
check('module exposes exactly seven actions', load.module.getRowCount() === 7,
    {rows: load.module.getRowCount()});
check('action titles include PLAYER NATIVE PROBE stages',
    load.module.getRows().map(row => row.title).join('|').indexOf('INSPECT DIRECT PLAYER') !== -1 &&
    load.module.getRows().map(row => row.title).join('|').indexOf('EXPORT DIAGNOSTIC REPORT') !== -1,
    load.module.getRows().map(row => row.title));

const mocked = makeHarness();
mocked.module.reset(true, 'PNP-MOCK');
for (let index = 0; index < 7; index += 1) {
    mocked.run(index, true);
}
check('mock mode marks all seven actions STUB_ONLY',
    mocked.module.getRows().every(row => row.status.indexOf('STUB_ONLY') === 0),
    mocked.module.getRows().map(row => row.status));
check('mock mode creates no OBJECT', mocked.created.length === 0,
    {created: mocked.created.length});
check('mock mode calls no Player method', mocked.calls.length === 0,
    {calls: mocked.calls});
check('mock mode never calls Execute',
    mocked.calls.every(call => call.method !== 'Execute'), {calls: mocked.calls});

const locked = makeHarness();
locked.module.reset(false, 'PNP-LOCK');
locked.module.configureSignatures({
    initPlayer: {confirmed: false, source: 'UNCONFIRMED', calls: []},
    play: {confirmed: false, source: 'UNCONFIRMED', calls: []},
    stop: {confirmed: false, source: 'UNCONFIRMED', calls: []}
});
locked.run(2, false);
locked.run(3, false);
check('unconfirmed InitPlayer signature blocks the call',
    locked.module.getRows()[3].status.indexOf('BLOCKED · SIGNATURE NOT CONFIRMED') !== -1,
    locked.module.getRows()[3].status);
check('blocked initialization sends no InitPlayer',
    locked.calls.every(call => call.method !== 'InitPlayer'), {calls: locked.calls});

const sequence = makeHarness();
sequence.module.reset(false, 'PNP-SESSION');
sequence.module.configureSignatures({
    initPlayer: {
        confirmed: true,
        source: 'TEST',
        callbacks: ['OnStreamInfoReady'],
        calls: [{method: 'InitPlayer', args: [sequence.module.TEST_FILE]}]
    },
    play: {
        confirmed: true,
        source: 'TEST',
        calls: [
            {method: 'StartPlayback', args: []},
            {method: 'GetDuration', args: [], optional: true}
        ]
    },
    stop: {
        confirmed: true,
        source: 'TEST',
        calls: [{method: 'Stop', args: []}]
    }
});
for (let index = 0; index < 7; index += 1) {
    sequence.run(index, false);
}
const sequenceObjects = sequence.created.filter(item => item.tagName === 'object');
check('stage 03 creates exactly one Direct Player OBJECT',
    sequenceObjects.length === 1 &&
    sequenceObjects[0].classid === 'clsid:SAMSUNG-INFOLINK-PLAYER',
    sequence.created.map(item => ({id: item.id, tag: item.tagName, classid: item.classid})));
check('InitPlayer receives only the exact verified test path',
    sequence.calls.some(call => call.method === 'InitPlayer' &&
        call.args.length === 1 && call.args[0] === sequence.module.TEST_FILE),
    sequence.calls.filter(call => call.method === 'InitPlayer'));
check('playback uses zero-argument StartPlayback',
    sequence.calls.some(call => call.method === 'StartPlayback' && call.args.length === 0),
    sequence.calls.filter(call => call.method === 'StartPlayback'));
check('GetDuration is an optional read-only observation',
    sequence.calls.some(call => call.method === 'GetDuration' && call.args.length === 0) &&
    sequence.module.getRows()[4].status.indexOf('PLAYBACK TEST STARTED') !== -1,
    sequence.calls.filter(call => call.method === 'GetDuration'));
check('Stop is called only after a started playback test',
    sequence.calls.some(call => call.method === 'Stop' && call.args.length === 0) &&
    sequence.module.getRows()[5].status.indexOf('PLAYBACK STOPPED') !== -1,
    sequence.calls.filter(call => call.method === 'Stop'));
check('only the expected test directory is read',
    sequence.dirs.length > 0 && sequence.dirs.every(dir => dir === sequence.module.TEST_DIR),
    sequence.dirs);
const acquisition = sequence.module.getSummary().fileVerification;
check('FileSystem acquisition mirrors the USB Browser candidate order',
    !!acquisition && acquisition.via.indexOf('constructed') !== -1 &&
    acquisition.attempts.some(item => item.indexOf('constructed readDir=function') !== -1),
    acquisition);
check('a documented callback handler is installed',
    sequence.module.getSummary().callbackHandlers === 1,
    sequence.module.getSummary().callbackHandlers);
check('exactly seven ACTION_START and seven ACTION_RESULT events are emitted',
    sequence.events.filter(item => item.event === 'ACTION_START').length === 7 &&
    sequence.events.filter(item => item.event === 'ACTION_RESULT').length === 7,
    {start: sequence.events.filter(item => item.event === 'ACTION_START').length,
        result: sequence.events.filter(item => item.event === 'ACTION_RESULT').length});
check('PROBE_REPORT reaches the bridge',
    sequence.events.some(item => item.event === 'PROBE_REPORT'),
    sequence.events.map(item => item.event));
check('report is written to runtime log', sequence.runtimeLines.length === 1,
    sequence.runtimeLines.map(item => item.level));
check('no Execute call is generated by the full sequence',
    sequence.calls.every(call => call.method !== 'Execute'), {calls: sequence.calls});
check('full sequence remains STUB_ONLY-safe outside TV',
    sequence.calls.every(call => call.method !== 'Execute' || call.args.length === 0),
    {calls: sequence.calls.length});

const callbackEvent = makeHarness();
callbackEvent.module.reset(false, 'PNP-CALLBACK');
callbackEvent.module.configureSignatures({
    initPlayer: {
        confirmed: true,
        source: 'TEST',
        callbacks: ['OnStreamInfoReady'],
        calls: [{method: 'InitPlayer', args: [callbackEvent.module.TEST_FILE]}]
    },
    play: {confirmed: true, source: 'TEST', calls: []},
    stop: {confirmed: true, source: 'TEST', calls: []}
});
callbackEvent.run(2, false);
callbackEvent.run(3, false);
const direct = callbackEvent.elements['pnp-direct-player'];
const listener = callbackEvent.sandbox.window.PlayerEvtListener;
check('direct object receives firmware-style string callback path',
    !!direct && direct.OnStreamInfoReady === 'PlayerEvtListener.OnStreamInfoReady' &&
    !!listener && typeof listener.OnStreamInfoReady === 'function',
    {assigned: direct && direct.OnStreamInfoReady,
        listener: !!(listener && typeof listener.OnStreamInfoReady === 'function')});
if (listener && typeof listener.OnStreamInfoReady === 'function') {
    listener.OnStreamInfoReady('mp3', 12);
}
check('installed callback records its arguments in the probe log',
    callbackEvent.module.getSummary().callbackEvents === 1 &&
    callbackEvent.events.some(item => item.event === 'PLAYER_EVENT'),
    {summary: callbackEvent.module.getSummary(),
        events: callbackEvent.events.map(item => item.event)});

const exception = makeHarness();
exception.module.reset(false, 'PNP-EXCEPTION');
exception.module.configureSignatures({
    initPlayer: {
        confirmed: true,
        source: 'TEST',
        calls: [{method: 'InitPlayer', args: [exception.module.TEST_FILE]}]
    },
    play: {
        confirmed: true,
        source: 'TEST',
        calls: [{method: 'StartPlayback', args: []}]
    },
    stop: {
        confirmed: true,
        source: 'TEST',
        calls: [{method: 'Boom', args: []}]
    }
});
exception.run(2, false);
exception.run(3, false);
exception.run(4, false);
const stopResult = exception.run(5, false);
check('a thrown Player exception is captured and surfaced',
    stopResult.status.indexOf('STOP FAILED') !== -1 &&
    stopResult.details.indexOf('boom') !== -1,
    stopResult);

const missingFile = makeHarness({missingFile: true});
missingFile.module.reset(false, 'PNP-NOFILE');
missingFile.run(2, false);
missingFile.run(3, false);
check('missing test file blocks initialization before any call',
    missingFile.module.getRows()[3].status.indexOf('BLOCKED · TEST FILE UNAVAILABLE') !== -1 &&
    missingFile.calls.every(call => call.method !== 'InitPlayer'),
    missingFile.module.getRows()[3].status);

const objectFileSystem = makeHarness({objectFileSystem: true});
objectFileSystem.module.reset(false, 'PNP-OBJFS');
objectFileSystem.run(2, false);
objectFileSystem.run(3, false);
check('an object-only FileSystem candidate is probed and construction attempted',
    objectFileSystem.module.getRows()[3].status.indexOf('BLOCKED · TEST FILE UNAVAILABLE') !== -1 &&
    objectFileSystem.calls.every(call => call.method !== 'InitPlayer') &&
    objectFileSystem.events.some(item => item.event === 'FILE_VERIFICATION' &&
        item.payload.attempts.some(line => line.indexOf('window.FileSystem: typeof=object') !== -1)),
    objectFileSystem.events.filter(item => item.event === 'FILE_VERIFICATION'));

check('module source stays ES5-only',
    !/\b(?:let|const|class|Promise|async|await)\b|=>|\bfetch\s*\(/.test(source),
    {matched: (source.match(/\b(?:let|const|class|Promise|async|await)\b|=>|\bfetch\s*\(/g) || []).slice(0, 5)});
check('module source never calls Execute',
    source.indexOf('.Execute(') === -1,
    {found: source.indexOf('.Execute(')});
check('USB Media Browser module is unchanged',
    hash(MEDIA_PATH) === '86aeb2b6f2b628ab7eca9d4e7b2b0713fcb069d6f2df4a85fc9b3c51fc1fdb28',
    hash(MEDIA_PATH));
check('USB Media Browser screen module is unchanged',
    hash(MEDIA_SCREEN_PATH) === 'caa0adeabd91b318e5fafb4f1b2f424fa4c1da75568cbf104e1627a745959a91',
    hash(MEDIA_SCREEN_PATH));

const passed = results.filter(item => item.pass).length;
console.log(`Player Native Probe audit: ${passed}/${results.length}`);
results.forEach(item => {
    if (!item.pass) {
        console.log(`FAIL: ${item.name} :: ${JSON.stringify(item.observed)}`);
    }
});
if (passed !== results.length) { process.exitCode = 1; }
