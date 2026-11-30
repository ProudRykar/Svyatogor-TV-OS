/*
 * Svyatogor TV OS - Player API Discovery x Debug Bridge integration audit.
 *
 * VM fixtures only: no TV, no widget, no collector and no playback command.
 * A successful run proves the local event chain, not Samsung Orsay behaviour.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const BRIDGE_PATH = path.join(PROJECT, 'js/runtime/debug-bridge.js');
const PAD_PATH = path.join(PROJECT, 'js/runtime/player-api-discovery.js');
const bridgeSource = fs.readFileSync(BRIDGE_PATH, 'utf8');
const padSource = fs.readFileSync(PAD_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function makeHarness(options) {
    const opts = options || {};
    const sent = [];
    const timers = [];
    const xhrs = [];
    const calls = {open: [], execute: [], inserted: []};
    const objects = {};

    function FakeXHR() {
        this.readyState = 0;
        this.status = 200;
        this.headers = {};
    }
    FakeXHR.prototype.open = function (method, url, async) {
        this.method = method;
        this.url = url;
        this.async = async;
    };
    FakeXHR.prototype.setRequestHeader = function (name, value) {
        this.headers[name] = value;
    };
    FakeXHR.prototype.send = function (body) {
        sent.push({url: this.url, headers: Object.assign({}, this.headers),
            body: JSON.parse(body)});
        xhrs.push(this);
    };

    function objectFor(id) {
        const object = {
            id,
            Open: function () {
                calls.open.push([id].concat(Array.prototype.slice.call(arguments)));
                return 1;
            },
            Execute: function () {
                calls.execute.push([id].concat(Array.prototype.slice.call(arguments)));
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
        set innerHTML(value) {
            const match = /id="([^"]+)"[^>]*classid="([^"]+)"/.exec(String(value));
            if (match) {
                calls.inserted.push({id: match[1], classid: match[2]});
                objects[match[1]] = objectFor(match[1]);
            }
        },
        get innerHTML() { return ''; }
    };
    const sandbox = {
        window: {location: {search: opts.search || ''},
            Player: {Play: function () {}, InitPlayer: function () {}}},
        document: {getElementById: id => id === 'pad-sef-container' ? container :
            objects[id] || null},
        console, Date, Math, JSON, Object, String, Number, Array, isFinite,
        XMLHttpRequest: opts.noXHR ? undefined : FakeXHR,
        setTimeout: opts.noTimer ? undefined : function (fn) {
            timers.push(fn);
            return timers.length;
        },
        sf: {service: {VideoPlayer: {}}},
        webapis: {avplay: {}},
        $: {sf: {plugin: function () {}, plugin2: function () {}}},
        Common: {API: {Plugin: function () {}}}
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    sandbox.Svyatogor = sandbox.window.Svyatogor;
    vm.createContext(sandbox);
    vm.runInContext(bridgeSource, sandbox, {filename: BRIDGE_PATH});
    vm.runInContext(padSource, sandbox, {filename: PAD_PATH});
    const bridge = sandbox.Svyatogor.Runtime.DebugBridge;
    const pad = sandbox.Svyatogor.Runtime.PlayerApiDiscovery;
    const runtime = {log: function () {}};

    function drain(limit = 4000) {
        let count = 0;
        while (count < limit && (timers.length || xhrs.some(item => !item.completed))) {
            if (timers.length) {
                timers.shift()();
            } else {
                const xhr = xhrs.find(item => !item.completed);
                xhr.completed = true;
                xhr.status = 200;
                xhr.readyState = 4;
                xhr.onreadystatechange();
            }
            count += 1;
        }
        return count;
    }

    bridge.init({mockMode: !!opts.mockMode, scenario: 'PLAYER_API_DISCOVERY'});
    pad.reset(!!opts.mockMode, bridge.getSessionId());
    pad.setBridge(bridge);
    for (let index = 0; index < pad.getRowCount(); index += 1) {
        pad.setSelected(index);
        pad.runSelected(!!opts.mockMode, runtime, null, bridge);
    }
    drain();
    return {sandbox, bridge, pad, sent, calls, drain};
}

const live = makeHarness({search: '?collector=http%3A%2F%2F127.0.0.1%3A8766'});
const eventRequests = live.sent.filter(item => item.url.indexOf('/api/events') !== -1);
const reportRequests = live.sent.filter(item => item.url.indexOf('/api/report') !== -1);
const events = eventRequests.map(item => item.body);

check('bridge enabled by explicit collector URL and shares session ID',
    live.bridge.isEnabled() &&
    live.bridge.getSessionId() === live.pad.getSessionId(),
    {bridge: live.bridge.getSessionId(), pad: live.pad.getSessionId()});
check('all eleven actions still complete locally with a bridge attached',
    live.pad.getRows().every(row => row.status.indexOf('CONFIRMED_ON_TV') !== -1),
    live.pad.getRows().map(row => row.status));
check('complete event sequence is streamed, not just the final result',
    events.length >= 25 &&
    events.filter(item => item.event === 'ACTION_START').length === 11 &&
    events.filter(item => item.event === 'ACTION_RESULT').length === 11 &&
    events.filter(item => item.event === 'GLOBAL_TYPES').length === 1 &&
    events.filter(item => item.event === 'OWN_PROPERTIES').length === 1 &&
    events.filter(item => item.event === 'PROTOTYPE_SHAPE').length === 1 &&
    events.filter(item => item.event === 'PLAYER_SURFACE').length === 1,
    events.map(item => item.event));
check('event sequence numbers are contiguous and ordered',
    events.map(item => item.sequence).join(',') ===
        Array.from({length: events.length}, (unused, index) => index + 1).join(','),
    events.map(item => item.sequence));
check('every event carries session ID and TV timestamp',
    events.every(item => item.session_id === live.bridge.getSessionId() &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(item.timestamp_tv)),
    events.length);
check('SESSION_START and SESSION_END frame the diagnostic run',
    events[0].event === 'SESSION_START' &&
    events[events.length - 1].event === 'SESSION_END',
    [events[0].event, events[events.length - 1].event]);
check('structured observations include typeof and own properties',
    events.some(item => item.event === 'GLOBAL_TYPES' &&
        item.payload.candidates.some(entry => typeof entry.type === 'string')) &&
    events.some(item => item.event === 'OWN_PROPERTIES' &&
        item.payload.candidates.length > 0) &&
    events.some(item => item.event === 'PLAYER_SURFACE' &&
        item.payload.surface.some(entry => entry.name === 'Execute' &&
            typeof entry.type === 'string')),
    events.filter(item => ['GLOBAL_TYPES', 'OWN_PROPERTIES', 'PLAYER_SURFACE']
        .indexOf(item.event) !== -1).map(item => item.event));
check('final report is the last request and records diagnostic status',
    reportRequests.length === 1 &&
    live.sent[live.sent.length - 1].url.indexOf('/api/report') !== -1 &&
    reportRequests[0].body.report.status === 'CONFIRMED_ON_TV' &&
    reportRequests[0].body.report.details.actions.length === 11 &&
    reportRequests[0].body.report.details.safety.indexOf('playback') !== -1,
    reportRequests.map(item => item.body.report.status));
check('no Execute, Play or state-changing command was sent during integration',
    live.calls.execute.length === 0 && live.calls.open.length === 2 &&
    live.calls.inserted.length === 3,
    {execute: live.calls.execute.length, open: live.calls.open.length});
check('diagnostic log reports bridge state on the TV screen',
    live.pad.getLogLines().join('\n').indexOf('BRIDGE ENABLED') !== -1,
    live.pad.getLogLines()[2]);

const offline = makeHarness({noXHR: true, noTimer: true});
check('Player API Discovery continues with no supported transport',
    !offline.bridge.isEnabled() && offline.sent.length === 0 &&
    offline.pad.getRows().every(row => row.status.indexOf('CONFIRMED_ON_TV') !== -1) &&
    offline.pad.getLogLines().join('\n').indexOf('BRIDGE DISABLED') !== -1,
    offline.bridge.getState());

const mock = makeHarness({mockMode: true,
    search: '?collector=http%3A%2F%2F127.0.0.1%3A8766'});
check('PC Mock stays inert even when a collector URL is present',
    !mock.bridge.isEnabled() && mock.sent.length === 0 &&
    mock.calls.open.length === 0 && mock.calls.execute.length === 0 &&
    mock.pad.getRows().every(row => row.status.indexOf('STUB_ONLY') !== -1),
    {sent: mock.sent.length, open: mock.calls.open.length});

const passed = results.filter(item => item.pass).length;
console.log(`Debug Bridge integration audit: ${passed}/${results.length}`);
results.forEach(item => {
    if (!item.pass) {
        console.log(`FAIL: ${item.name} :: ${JSON.stringify(item.observed)}`);
    }
});
if (passed !== results.length) { process.exitCode = 1; }
