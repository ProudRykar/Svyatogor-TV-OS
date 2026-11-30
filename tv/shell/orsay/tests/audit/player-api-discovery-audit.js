/*
 * Svyatogor TV OS - Player API Discovery audit.
 *
 * Isolated Node VM checks. No TV widget, Samsung API, file or network is used.
 * Every SEF/NPAPI object below is a QA fixture. The shipped module never
 * fabricates TV data and never sends a playback command.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULE_PATH = path.join(PROJECT, 'js/runtime/player-api-discovery.js');
const SCREEN_PATH = path.join(PROJECT, 'js/runtime/player-api-discovery-screen.js');
const source = fs.readFileSync(MODULE_PATH, 'utf8');
const screenSource = fs.readFileSync(SCREEN_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function makeHarness(options) {
    const opts = options || {};
    const calls = {open: [], execute: [], inserted: [], logs: []};
    const objects = {};

    function objectFor(id) {
        const object = {
            id: id,
            Open: function () {
                const args = Array.prototype.slice.call(arguments);
                calls.open.push([id].concat(args));
                if (opts.openThrows) { throw new Error('QA Open fault'); }
                return opts.openValue === undefined ? 1 : opts.openValue;
            },
            Execute: function () {
                const args = Array.prototype.slice.call(arguments);
                calls.execute.push([id].concat(args));
                return 1;
            },
            HasMethod: function () { return 1; }
        };
        object.Play = function () { calls.execute.push([id, 'Play']); };
        object.InitPlayer = function () { calls.execute.push([id, 'InitPlayer']); };
        object.StartPlayback = function () { calls.execute.push([id, 'StartPlayback']); };
        object.Ready = true;
        return object;
    }

    const container = {
        id: 'pad-sef-container',
        set innerHTML(value) {
            const text = String(value);
            const match = /id="([^"]+)"[^>]*classid="([^"]+)"/.exec(text);
            calls.inserted.push({html: text, id: match ? match[1] : null,
                classid: match ? match[2] : null});
            if (match) { objects[match[1]] = objectFor(match[1]); }
        },
        get innerHTML() { return ''; }
    };

    const documentStub = {
        getElementById: function (id) {
            if (opts.containerLookupThrows && id === 'pad-sef-container') {
                throw new Error('QA container fault');
            }
            if (id === 'pad-sef-container') { return container; }
            return objects[id] || null;
        }
    };

    const player = {
        Play: function () {},
        InitPlayer: function () {},
        OnRenderingComplete: null
    };
    if (opts.badPropertyGetter) {
        Object.defineProperty(player, 'Exploding', {
            enumerable: true,
            get: function () { throw new Error('QA getter fault'); }
        });
    }

    const sandbox = {
        window: {Player: player},
        document: documentStub,
        console,
        Date,
        RegExp,
        Object,
        String,
        Number,
        Array,
        Math,
        JSON,
        isFinite,
        parseInt,
        self: {},
        top: {},
        sf: {service: {VideoPlayer: {play: function () {}}}},
        webapis: {avplay: {}},
        $: {sf: {plugin: function () {}, plugin2: function () {}}},
        Common: {API: {Plugin: function () {}}}
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    sandbox.Svyatogor = sandbox.window.Svyatogor;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, {filename: MODULE_PATH});
    const module = sandbox.Svyatogor.Runtime.PlayerApiDiscovery;
    module.reset(!!opts.mockMode);
    return {sandbox, module, calls, mockMode: !!opts.mockMode};
}

function runAll(harness) {
    const statuses = [];
    for (let index = 0; index < harness.module.getRowCount(); index += 1) {
        harness.module.setSelected(index);
        const result = harness.module.runSelected(harness.mockMode, {
            log: function (level, text, sourceName) {
                harness.calls.logs.push({level, text, sourceName});
            }
        });
        statuses.push(result.status);
    }
    return statuses;
}

check('module source exists and parses', !!source.length, source.length);
check('screen source exists and parses', !!screenSource.length, screenSource.length);
check('no ES6 let declarations', !/\blet\s+[A-Za-z_$]/.test(source + screenSource));
check('no ES6 const declarations', !/\bconst\s+[A-Za-z_$]/.test(source + screenSource));
check('no arrow functions', !/=>/.test(source + screenSource));
const executableText = (source + screenSource)
    .split('\n')
    .filter(line => !/^\s*\*/.test(line))
    .join('\n');
check('no Promise/async/await/class syntax',
    !/\b(Promise|async|await)\b/.test(executableText) &&
    !/^\s*class\s+[A-Za-z_$]/m.test(executableText.replace(/class=/g, '')));
check('no network transport primitives',
    !/XMLHttpRequest|WebSocket|sendBeacon|\bfetch\s*\(/.test(source + screenSource));
check('no playback command invocation',
    !/\.\s*(Play|InitPlayer|StartPlayback|ResumePlay|Pause|Resume|Stop)\s*\(/.test(source));
check('no Execute invocation', !/\.\s*Execute\s*\(/.test(executableText));
check('no HTML5 audio/media tag', !/<audio|new Audio|\.play\s*\(/i.test(source + screenSource));
check('session id generated on reset', /^PAD-\d{8}-\d{6}-\d{6}$/.test(makeHarness().module.getSessionId()),
    makeHarness().module.getSessionId());
check('all eleven actions declared', makeHarness().module.getRowCount() === 11,
    makeHarness().module.getRowCount());

const baseline = makeHarness();
const statuses = runAll(baseline);
check('actions 02-05 enumerate without exception',
    statuses[1].indexOf('GLOBALS ENUMERATED') !== -1 &&
    statuses[2].indexOf('OWN PROPERTIES ENUMERATED') !== -1 &&
    statuses[3].indexOf('PROTOTYPE SHAPE ENUMERATED') !== -1 &&
    statuses[4].indexOf('FACTORY SHAPE ENUMERATED') !== -1,
    statuses.slice(1, 5));
check('two generic SEF OBJECTs inserted and one direct Player OBJECT',
    baseline.calls.inserted.length === 3 &&
    baseline.calls.inserted.filter(item =>
        item.classid === 'clsid:SAMSUNG-INFOLINK-SEF').length === 2 &&
    baseline.calls.inserted.filter(item =>
        item.classid === 'clsid:SAMSUNG-INFOLINK-PLAYER').length === 1,
    baseline.calls.inserted);
check('direct Player OBJECT inserted once',
    statuses[9].indexOf('CONFIRMED_ON_TV') !== -1 &&
    statuses[9].indexOf('OBJECT CREATED') !== -1,
    statuses[9]);
check('documented and firmware Open versions used exactly',
    baseline.calls.open.length === 2 &&
    baseline.calls.open[0][1] === 'Player' && baseline.calls.open[0][2] === '1.112' &&
    baseline.calls.open[0][3] === 'Player' &&
    baseline.calls.open[1][1] === 'Player' && baseline.calls.open[1][2] === '1.000' &&
    baseline.calls.open[1][3] === 'Player',
    baseline.calls.open);
check('Execute was never called by any action', baseline.calls.execute.length === 0,
    baseline.calls.execute);
check('global candidates were typed, not invoked',
    baseline.module.getRows()[1].details.indexOf('window.Player=typeof=object') !== -1 &&
    baseline.module.getRows()[1].details.indexOf('sf.service.VideoPlayer=typeof=object') !== -1 &&
    baseline.module.getRows()[1].details.indexOf('webapis.avplay=typeof=object') !== -1,
    baseline.module.getRows()[1].details);
check('post-open surface types known names but does not call them',
    baseline.module.getRows()[8].details.indexOf('Execute=function') !== -1 &&
    baseline.module.getRows()[8].details.indexOf('InitPlayer=function') !== -1 &&
    baseline.module.getRows()[8].details.indexOf('StartPlayback=function') !== -1,
    baseline.module.getRows()[8].details);
check('session ID present on every result',
    baseline.module.getRows().every(row =>
        row.details.indexOf('sessionId=' + baseline.module.getSessionId()) !== -1));
check('diagnostic log written through runtime.log',
    baseline.calls.logs.length === 1 &&
    baseline.calls.logs[0].sourceName === 'PlayerApiDiscovery' &&
    baseline.calls.logs[0].text.indexOf('CLASSIFICATION') !== -1,
    baseline.calls.logs.length);
check('log contains all five classification labels',
    ['CONFIRMED_ON_TV', 'REA_VERIFIED', 'CONFIRMED_IN_CODE', 'STUB_ONLY', 'UNCONFIRMED']
        .every(label => baseline.module.getLogLines().join('\n').indexOf(label) !== -1));
check('safety banner names every forbidden command',
    baseline.module.getLogLines().join('\n').indexOf('no Play / InitPlayer / ' +
        'StartPlayback / Pause / Resume / Stop / Execute call was sent') !== -1);

const mock = makeHarness({mockMode: true});
runAll(mock);
check('PC Mock is inert: no OBJECT and no Open',
    mock.calls.inserted.length === 0 && mock.calls.open.length === 0 &&
    mock.calls.execute.length === 0,
    {inserted: mock.calls.inserted.length, open: mock.calls.open.length});
check('PC Mock statuses are STUB_ONLY',
    mock.module.getRows().every(row => row.status.indexOf('STUB_ONLY') !== -1),
    mock.module.getRows().map(row => row.status));

const getterFault = makeHarness({badPropertyGetter: true});
runAll(getterFault);
check('throwing property getter does not abort enumeration',
    getterFault.module.getRows()[2].status.indexOf('OWN PROPERTIES ENUMERATED') !== -1 &&
    getterFault.module.getRows()[2].details.indexOf('own[Exploding]=error:') !== -1,
    getterFault.module.getRows()[2].status);

const openFault = makeHarness({openThrows: true});
runAll(openFault);
check('Open exception is caught and reported independently',
    openFault.module.getRows()[6].status.indexOf('OPEN THREW') !== -1 &&
    openFault.module.getRows()[7].status.indexOf('OPEN THREW') !== -1,
    [openFault.module.getRows()[6].status, openFault.module.getRows()[7].status]);

const containerFault = makeHarness({containerLookupThrows: true});
runAll(containerFault);
check('container lookup fault is caught without Open or Execute',
    containerFault.module.getRows()[5].status.indexOf('CONTAINER LOOKUP FAILED') !== -1 &&
    containerFault.calls.open.length === 0 && containerFault.calls.execute.length === 0,
    containerFault.module.getRows()[5].status);

const sessionA = baseline.module.getSessionId();
baseline.module.setSelected(0);
baseline.module.runSelected(false, null);
check('action 01 creates a fresh session ID', baseline.module.getSessionId() !== sessionA,
    {before: sessionA, after: baseline.module.getSessionId()});

const passed = results.filter(item => item.pass).length;
console.log(`Player API Discovery audit: ${passed}/${results.length}`);
results.forEach(item => {
    if (!item.pass) {
        console.log(`FAIL: ${item.name} :: ${JSON.stringify(item.observed)}`);
    }
});
if (passed !== results.length) { process.exitCode = 1; }
