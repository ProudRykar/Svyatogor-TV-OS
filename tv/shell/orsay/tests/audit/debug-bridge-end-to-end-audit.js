/*
 * Svyatogor TV OS - end-to-end collector pipeline audit.
 *
 * A real loopback Python Collector process receives the full Player API
 * Discovery sequence through an HTTP-backed XHR shim in a Node VM. This is a
 * PC pipeline check (CONFIRMED_IN_CODE), not a Samsung Orsay or TV check.
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import vm from 'vm';
import net from 'net';
import http from 'http';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..', '..', '..', '..');
const BRIDGE_PATH = path.join(PROJECT, 'tv/shell/orsay/js/runtime/debug-bridge.js');
const PAD_PATH = path.join(PROJECT, 'tv/shell/orsay/js/runtime/player-api-discovery.js');
const COLLECTOR_PATH = path.join(PROJECT, 'debug/svyatogor_debug_collector.py');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function freePort() {
    return new Promise(resolve => {
        const server = net.createServer();
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
    });
}

function waitFor(condition, timeoutMs = 12000) {
    const started = Date.now();
    return new Promise((resolve, reject) => {
        function step() {
            if (condition()) { resolve(true); return; }
            if (Date.now() - started > timeoutMs) {
                reject(new Error('timeout waiting for collector pipeline'));
                return;
            }
            setTimeout(step, 20);
        }
        step();
    });
}

function health(port) {
    return new Promise(resolve => {
        const request = http.get({host: '127.0.0.1', port, path: '/api/health'}, response => {
            response.resume();
            response.on('end', () => resolve(response.statusCode === 200));
        });
        request.on('error', () => resolve(false));
    });
}

function buildWidget(port) {
    const bridgeSource = fs.readFileSync(BRIDGE_PATH, 'utf8');
    const padSource = fs.readFileSync(PAD_PATH, 'utf8');
    const calls = {open: [], execute: [], inserted: []};
    const objects = {};

    function FakeXHR() {
        this.readyState = 0;
        this.status = 0;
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
        const target = new URL(this.url);
        const request = http.request({
            host: '127.0.0.1', port, path: target.pathname, method: 'POST',
            headers: Object.assign({}, this.headers, {'Content-Length': Buffer.byteLength(body)})
        }, response => {
            let raw = '';
            response.setEncoding('utf8');
            response.on('data', chunk => { raw += chunk; });
            response.on('end', () => {
                this.status = response.statusCode;
                this.readyState = 4;
                this.onreadystatechange();
            });
        });
        request.on('error', () => {
            this.status = 0;
            this.readyState = 4;
            this.onreadystatechange();
        });
        request.end(body);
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
        window: {location: {search: ''},
            Player: {Play: function () {}, InitPlayer: function () {}}},
        document: {getElementById: id => id === 'pad-sef-container' ? container :
            objects[id] || null},
        console, Date, Math, JSON, Object, String, Number, Array, isFinite,
        XMLHttpRequest: FakeXHR, setTimeout,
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
    return {bridge: sandbox.Svyatogor.Runtime.DebugBridge,
        pad: sandbox.Svyatogor.Runtime.PlayerApiDiscovery, calls};
}

(async function () {
    const port = await freePort();
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svyatogor-pipeline-'));
    const child = spawn('python3', [COLLECTOR_PATH, '--host', '127.0.0.1',
        '--port', String(port), '--data-dir', dataDir], {cwd: PROJECT, stdio: 'ignore'});

    try {
        await waitFor(() => health(port), 8000);
        const widget = buildWidget(port);
        widget.bridge.init({enabled: true,
            endpoint: 'http://127.0.0.1:' + port,
            scenario: 'PLAYER_API_DISCOVERY'});
        widget.pad.reset(false, widget.bridge.getSessionId());
        widget.pad.setBridge(widget.bridge);
        for (let index = 0; index < widget.pad.getRowCount(); index += 1) {
            widget.pad.setSelected(index);
            widget.pad.runSelected(false, {log: function () {}}, null, widget.bridge);
        }
        await waitFor(() => {
            const state = widget.bridge.getState();
            return !state.inFlight && state.queued === 0;
        }, 12000);

        const sessionId = widget.bridge.getSessionId();
        const sessionDir = path.join(dataDir, sessionId);
        const records = fs.readFileSync(path.join(sessionDir, 'events.jsonl'), 'utf8')
            .trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
        const report = JSON.parse(fs.readFileSync(path.join(sessionDir, 'report.json'),
            'utf8'));
        const metadata = JSON.parse(fs.readFileSync(path.join(sessionDir, 'metadata.json'),
            'utf8'));

        check('collector accepted the complete event sequence',
            records.length >= 25 &&
            records[0].event === 'SESSION_START' &&
            records[records.length - 1].event === 'SESSION_END',
            {count: records.length, first: records[0] && records[0].event,
                last: records[records.length - 1] && records[records.length - 1].event});
        check('all eleven actions reached the PC with ordered sequences',
            records.filter(item => item.event === 'ACTION_START').length === 11 &&
            records.filter(item => item.event === 'ACTION_RESULT').length === 11 &&
            records.map(item => item.sequence).join(',') ===
                Array.from({length: records.length}, (unused, index) => index + 1).join(','),
            records.map(item => item.sequence));
        check('PC receiver time is added without replacing TV time',
            records.every(item => item.timestamp_tv && item.received_at_pc),
            records[0]);
        check('final report was written once with diagnostic status',
            report.session_id === sessionId &&
            report.report.status === 'CONFIRMED_ON_TV' &&
            report.report.details.actions.length === 11 &&
            metadata.session_id === sessionId,
            {status: report.report && report.report.status,
                actions: report.report.details.actions.length});
        check('no playback command was executed in the widget fixture',
            widget.calls.execute.length === 0 && widget.calls.open.length === 2,
            {execute: widget.calls.execute.length, open: widget.calls.open.length});
        check('bridge queue drained with no failed or dropped events',
            widget.bridge.getState().failed === 0 &&
            widget.bridge.getState().dropped === 0 &&
            widget.bridge.getState().accepted >= 25,
            widget.bridge.getState());
    } catch (error) {
        check('end-to-end pipeline completed', false,
            error && error.message ? error.message : String(error));
    } finally {
        child.kill();
        fs.rmSync(dataDir, {recursive: true, force: true});
    }

    const passed = results.filter(item => item.pass).length;
    console.log(`Debug Bridge end-to-end audit: ${passed}/${results.length}`);
    results.forEach(item => {
        if (!item.pass) {
            console.log(`FAIL: ${item.name} :: ${JSON.stringify(item.observed)}`);
        }
    });
    process.exit(passed === results.length ? 0 : 1);
}());
