/*
 * Svyatogor TV OS - Player Native Probe x Debug Bridge integration audit.
 *
 * VM fixtures only: a fake XHR transport and mock Player methods. A successful
 * run proves the local event chain, not UE32ES6307 behavior.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const BRIDGE_PATH = path.join(PROJECT, 'js/runtime/debug-bridge.js');
const PROBE_PATH = path.join(PROJECT, 'js/runtime/player-native-probe.js');
const bridgeSource = fs.readFileSync(BRIDGE_PATH, 'utf8');
const probeSource = fs.readFileSync(PROBE_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function makeHarness(options) {
    const opts = options || {};
    const sent = [];
    const timers = [];
    const xhrs = [];
    const calls = [];
    const elements = {};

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

    function player(id) {
        const object = {
            id,
            setAttribute(name, value) {
                this[name] = value;
            },
            appendChild(child) {
                if (child.id) { elements[child.id] = child; }
            },
            InitPlayer(url) {
                calls.push({method: 'InitPlayer', args: [url]});
                return true;
            },
            StartPlayback() {
                calls.push({method: 'StartPlayback', args: []});
                return true;
            },
            GetDuration() {
                calls.push({method: 'GetDuration', args: []});
                return 10;
            },
            Stop() {
                calls.push({method: 'Stop', args: []});
                return true;
            },
            Execute() {
                calls.push({method: 'Execute', args: Array.prototype.slice.call(arguments)});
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
                elements[idMatch[1]] = child;
            }
        });
        return object;
    }

    function FakeFileSystem() {}
    FakeFileSystem.prototype.readDir = function (directory) {
        calls.push({method: 'readDir', args: [directory]});
        return [{name: 'АнимациЯ - Ильич.mp3', isDir: false, size: 10}];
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
            return player(tag === 'object' ? '' : 'pnp-native-container');
        }
    };

    const sandbox = {
        window: {
            location: {search: opts.search || ''},
            FileSystem: FakeFileSystem,
            SvyatogorDebugBridgeConfig: {
                enabled: true,
                endpoint: 'http://127.0.0.1:8766',
                token: 'TEST-TOKEN',
                batchSize: 1
            }
        },
        document: documentMock,
        FileSystem: FakeFileSystem,
        SvyatogorDebugBridgeConfig: {
            enabled: true,
            endpoint: 'http://127.0.0.1:8766',
            token: 'TEST-TOKEN',
            batchSize: 1
        },
        console, Date, Math, JSON, Object, String, Number, Array, isFinite,
        XMLHttpRequest: opts.noXHR ? undefined : FakeXHR,
        setTimeout: opts.noTimer ? undefined : function (fn) {
            timers.push(fn);
            return timers.length;
        }
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    sandbox.Svyatogor = sandbox.window.Svyatogor;
    vm.createContext(sandbox);
    vm.runInContext(bridgeSource, sandbox, {filename: BRIDGE_PATH});
    vm.runInContext(probeSource, sandbox, {filename: PROBE_PATH});

    const bridge = sandbox.Svyatogor.Runtime.DebugBridge;
    const probe = sandbox.Svyatogor.Runtime.PlayerNativeProbe;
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
    }

    bridge.init({scenario: 'PLAYER_NATIVE_PROBE'});
    probe.reset(false, bridge.getSessionId());
    probe.setBridge(bridge);
    for (let index = 0; index < probe.getRowCount(); index += 1) {
        probe.setSelected(index);
        probe.runSelected(false, runtime, null, bridge);
    }
    drain();

    return {sandbox, bridge, probe, sent, calls, xhrs, drain};
}

const live = makeHarness();
const eventRequests = live.sent.filter(item => item.url.indexOf('/api/events') !== -1);
const reportRequests = live.sent.filter(item => item.url.indexOf('/api/report') !== -1);
const events = eventRequests.map(item => item.body);
const eventNames = events.map(item => item.event);

check('bridge is enabled and shares the probe session ID',
    live.bridge.isEnabled() && live.probe.getSessionId() === live.bridge.getSessionId(),
    {bridge: live.bridge.getSessionId(), probe: live.probe.getSessionId()});
check('all seven probe events are streamed through the bridge',
    events.filter(item => item.event === 'ACTION_START').length === 7 &&
    events.filter(item => item.event === 'ACTION_RESULT').length === 7,
    {start: eventNames.filter(name => name === 'ACTION_START').length,
        result: eventNames.filter(name => name === 'ACTION_RESULT').length});
check('state-changing calls and callback installation are logged',
    events.filter(item => item.event === 'METHOD_CALL').length === 4 &&
    events.some(item => item.event === 'CALLBACKS_INSTALLED') &&
    events.some(item => item.event === 'FILE_VERIFICATION') &&
    events.some(item => item.event === 'PROBE_REPORT'),
    eventNames);
check('the probe reuses the shared session and sends no second report',
    eventNames[0] === 'ACTION_START' && reportRequests.length === 0 &&
    events.every(item => item.session_id === live.bridge.getSessionId()),
    {first: eventNames[0], reports: reportRequests.length});
check('events are contiguous, timestamped and session-scoped',
    events.map(item => item.sequence).join(',') ===
        Array.from({length: events.length}, (unused, index) => index + 1).join(',') &&
    events.every(item => item.session_id === live.bridge.getSessionId() &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(item.timestamp_tv)),
    {count: events.length});
check('every request carries the token only in the header',
    eventRequests.length > 0 &&
    eventRequests.every(item => item.headers['X-Svyatogor-Token'] === 'TEST-TOKEN') &&
    live.sent.every(item => JSON.stringify(item.body).indexOf('TEST-TOKEN') === -1),
    {headers: eventRequests[0] ? eventRequests[0].headers : null});
check('no Execute call is generated by the complete pipeline',
    live.calls.every(call => call.method !== 'Execute'),
    live.calls.filter(call => call.method === 'Execute'));
check('token is never placed in a request URL',
    live.sent.every(item => item.url.indexOf('TEST-TOKEN') === -1),
    live.sent.map(item => item.url));
check('probe report records call and callback evidence',
    events.some(item => item.event === 'PROBE_REPORT' &&
        item.payload.callMethods.indexOf('StartPlayback') !== -1 &&
        item.payload.callbackNames.indexOf('OnStreamInfoReady') !== -1),
    events.filter(item => item.event === 'PROBE_REPORT').map(item => ({
        status: item.payload.status,
        keys: Object.keys(item.payload),
        callMethods: item.payload.callMethods,
        callbackNames: item.payload.callbackNames
    })));

const offline = makeHarness({noXHR: true, noTimer: true});
check('a missing transport still leaves all probe actions local',
    !offline.bridge.isEnabled() && offline.sent.length === 0 &&
    offline.probe.getRows().every(row => row.status.indexOf('ACTION GUARD') === -1 &&
        row.status.indexOf('STUB_ONLY') === -1),
    {state: offline.bridge.getState(), statuses: offline.probe.getRows().map(row => row.status)});

const passed = results.filter(item => item.pass).length;
console.log(`Player Native Probe integration audit: ${passed}/${results.length}`);
results.forEach(item => {
    if (!item.pass) {
        console.log(`FAIL: ${item.name} :: ${JSON.stringify(item.observed)}`);
    }
});
if (passed !== results.length) { process.exitCode = 1; }
