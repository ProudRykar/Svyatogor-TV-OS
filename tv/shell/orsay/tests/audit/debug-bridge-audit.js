/*
 * Svyatogor TV OS - Debug Bridge static and VM audit.
 *
 * No TV, no PC collector and no real network is used. The XHR constructor and
 * timer functions below are QA fixtures; passing them proves only the local
 * queue and retry logic, never Orsay or collector compatibility.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULE_PATH = path.join(PROJECT, 'js/runtime/debug-bridge.js');
const source = fs.readFileSync(MODULE_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function makeHarness(options) {
    const opts = options || {};
    const sent = [];
    const timers = [];
    const xhrs = [];
    let failuresLeft = opts.failures || 0;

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
        sent.push({
            url: this.url,
            method: this.method,
            async: this.async,
            headers: Object.assign({}, this.headers),
            body: JSON.parse(body),
            raw: body
        });
        xhrs.push(this);
        if (!opts.hang) {
            this.status = failuresLeft > 0 ? 500 : 200;
            if (failuresLeft > 0) { failuresLeft -= 1; }
            this.readyState = 4;
            this.completed = true;
            this.onreadystatechange();
        }
    };

    const sandbox = {
        window: {location: {search: opts.search || ''}},
        console,
        Date,
        Math,
        JSON,
        Object,
        String,
        Number,
        Array,
        isFinite,
        XMLHttpRequest: opts.noXHR ? undefined : FakeXHR,
        setTimeout: opts.noTimer ? undefined : function (fn, delay) {
            timers.push({fn, delay});
            return timers.length;
        }
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    sandbox.window.ActiveXObject = opts.activeX ? function (name) {
        if (name !== 'Microsoft.XMLHTTP') { throw new Error('bad ProgID'); }
        return new FakeXHR();
    } : undefined;
    sandbox.Svyatogor = sandbox.window.Svyatogor;
    if (opts.globalConfig) {
        sandbox.window.SvyatogorDebugBridgeConfig = opts.globalConfig;
    }
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, {filename: MODULE_PATH});
    const module = sandbox.Svyatogor.Runtime.DebugBridge;
    return {sandbox, module, sent, timers, drain(limit = 2000) {
        let count = 0;
        while (count < limit &&
                (timers.length || xhrs.some(item => !item.completed))) {
            if (timers.length) {
                timers.shift().fn();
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
    }};
}

check('bridge source exists', source.length > 0, source.length);
check('no ES6 let/const/arrow syntax',
    !/\blet\s+[A-Za-z_$]/.test(source) && !/\bconst\s+[A-Za-z_$]/.test(source) &&
    !/=>/.test(source));
const executableBridgeText = source
    .split('\n')
    .filter(line => !/^\s*\*/.test(line) && !/^\s*\/\//.test(line))
    .join('\n');
check('no Promise/fetch/WebSocket/sendBeacon',
    !/\b(Promise|fetch|WebSocket|sendBeacon|async|await)\b/.test(executableBridgeText));
check('only event and report endpoints are declared',
    (source.match(/\/api\/[a-z]+/g) || []).sort().join(',') === '/api/events,/api/report',
    (source.match(/\/api\/[a-z]+/g) || []));
check('no playback command invocation',
    !/\.\s*(Play|InitPlayer|StartPlayback|ResumePlay|Pause|Resume|Stop)\s*\(/.test(source));
check('token is sent only as a header',
    source.indexOf('xhr.setRequestHeader(TOKEN_HEADER, state.config.token)') !== -1 &&
    source.indexOf('query.token') === -1);

const disabled = makeHarness();
const disabledState = disabled.module.init({});
check('bridge is off by default and generates a session ID',
    !disabled.module.isEnabled() && disabledState.reason === 'DISABLED_BY_CONFIG' &&
    /^PAD-\d{8}-\d{6}-\d{6}$/.test(disabled.module.getSessionId()), disabledState);
check('disabled bridge emits nothing but stays safe',
    disabled.module.info('TEST', 'NOOP', {a: 1}) === false &&
    disabled.sent.length === 0 && disabled.module.getState().localEvents === 1);

const enabled = makeHarness();
enabled.module.init({enabled: true, endpoint: 'http://192.168.88.254:8766/',
    scenario: 'PLAYER_API_DISCOVERY'});
enabled.module.info('PLAYER_API_DISCOVERY', 'GLOBAL_INSPECTION',
    {source: 'FileSystem', typeof: 'object'});
enabled.drain();
check('one asynchronous XHR POST carries a complete event',
    enabled.sent.length === 1 && enabled.sent[0].method === 'POST' &&
    enabled.sent[0].async === true &&
    enabled.sent[0].url === 'http://192.168.88.254:8766/api/events' &&
    enabled.sent[0].headers['Content-Type'] === 'application/json; charset=utf-8',
    enabled.sent[0]);
check('event schema is complete and preserves TV timestamp',
    enabled.sent[0].body.session_id === enabled.module.getSessionId() &&
    enabled.sent[0].body.sequence === 1 &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(enabled.sent[0].body.timestamp_tv) &&
    enabled.sent[0].body.level === 'INFO' &&
    enabled.sent[0].body.payload.source === 'FileSystem',
    enabled.sent[0].body);

const tokenHarness = makeHarness();
tokenHarness.module.init({enabled: true, endpoint: 'http://192.168.88.254:8766',
    token: 'LOCAL_SECRET_123'});
tokenHarness.module.info('T', 'E', {note: 'ok'});
tokenHarness.drain();
check('token travels in the header only and is never serialized',
    tokenHarness.sent[0].headers['X-Svyatogor-Token'] === 'LOCAL_SECRET_123' &&
    tokenHarness.sent[0].raw.indexOf('LOCAL_SECRET_123') === -1,
    tokenHarness.sent[0].headers);

const urlToken = makeHarness({search: '?token=URL_SECRET&collector=http%3A%2F%2F192.168.88.254%3A8766'});
urlToken.module.init({});
urlToken.module.info('T', 'E', {});
urlToken.drain();
check('collector URL parameter opts in without reading a URL token',
    urlToken.module.isEnabled() &&
    !Object.prototype.hasOwnProperty.call(urlToken.sent[0].headers, 'X-Svyatogor-Token') &&
    urlToken.sent[0].raw.indexOf('URL_SECRET') === -1,
    urlToken.sent[0]);

const bareHost = makeHarness();
bareHost.module.init({enabled: true, endpoint: '192.168.88.254:8766'});
bareHost.module.info('T', 'BARE_HOST', {});
bareHost.drain();
check('bare host:port config is normalized to an http endpoint',
    bareHost.module.isEnabled() && bareHost.sent.length === 1 &&
    bareHost.sent[0].url === 'http://192.168.88.254:8766/api/events',
    {enabled: bareHost.module.isEnabled(), sent: bareHost.sent.length});

const forcedOff = makeHarness({search: '?bridge=0&collector=http%3A%2F%2F192.168.88.254%3A8766'});
forcedOff.module.init({});
check('bridge=0 forces the transport off', !forcedOff.module.isEnabled(),
    forcedOff.module.getState());

const ordered = makeHarness({hang: true});
ordered.module.init({enabled: true, endpoint: 'http://127.0.0.1:8766'});
for (let index = 0; index < 6; index += 1) {
    ordered.module.info('T', 'EVENT_' + index, {index});
}
ordered.drain(1);
check('queue holds events in order while the collector is busy',
    ordered.module.getState().queued === 6 && ordered.sent.length === 1,
    ordered.module.getState());
ordered.drain();
check('queued events are sent one at a time with growing sequence numbers',
    ordered.sent.length === 6 &&
    ordered.sent.map(item => item.body.sequence).join(',') === '1,2,3,4,5,6',
    ordered.sent.map(item => item.body.sequence));

const retry = makeHarness({failures: 1});
retry.module.init({enabled: true, endpoint: 'http://127.0.0.1:8766',
    maxRetries: 3, retryDelayMs: 5});
retry.module.warn('T', 'RETRY_ME', {});
retry.drain();
check('one HTTP error is retried and then accepted',
    retry.sent.length === 2 && retry.module.getState().accepted === 1 &&
    retry.module.getState().failed === 0,
    {sent: retry.sent.length, state: retry.module.getState()});

const unavailable = makeHarness({failures: 99});
unavailable.module.init({enabled: true, endpoint: 'http://127.0.0.1:8766',
    maxRetries: 2, retryDelayMs: 1});
unavailable.module.error('T', 'OFFLINE', {});
const drained = unavailable.drain();
check('bounded retries never loop forever when the collector is down',
    unavailable.sent.length === 2 && drained < 100 &&
    unavailable.module.getState().failed === 1 &&
    unavailable.module.getState().queued === 0,
    {sent: unavailable.sent.length, drained, state: unavailable.module.getState()});

const noApi = makeHarness({noXHR: true, noTimer: true});
const noApiState = noApi.module.init({enabled: true, endpoint: 'http://127.0.0.1:8766'});
check('missing XMLHttpRequest is reported without throwing',
    noApiState.reason.indexOf('NO_TRANSPORT') === 0 && !noApi.module.isEnabled() &&
    noApi.module.error('T', 'NO_API', {}) === false && noApi.sent.length === 0,
    noApiState);

const activeX = makeHarness({noXHR: true, activeX: true});
const activeXState = activeX.module.init({enabled: true,
    endpoint: 'http://127.0.0.1:8766'});
activeX.module.info('T', 'ACTIVEX_FALLBACK', {});
activeX.drain();
check('ActiveXObject is used when XMLHttpRequest is absent',
    activeXState.enabled && activeXState.transportKind === 'ActiveXObject' &&
    activeX.sent.length === 1 &&
    activeX.sent[0].url === 'http://127.0.0.1:8766/api/events',
    {state: activeXState, sent: activeX.sent.length});

const bounded = makeHarness({hang: true});
bounded.module.init({enabled: true, endpoint: 'http://127.0.0.1:8766',
    queueLimit: 3});
for (let index = 0; index < 5; index += 1) {
    bounded.module.info('T', 'EVENT_' + index, {});
}
check('queue limit drops the oldest events and counts drops',
    bounded.module.getState().queued === 3 && bounded.module.getState().dropped === 2,
    bounded.module.getState());

const final = makeHarness();
final.module.init({enabled: true, endpoint: 'http://127.0.0.1:8766',
    scenario: 'PLAYER_API_DISCOVERY', firmwareVersion: 'E6307'});
final.module.info('PLAYER_API_DISCOVERY', 'ACTION_START', {action: 'log'});
final.module.endSession({status: 'CONFIRMED_ON_TV', actions: 11});
final.drain();
const reportRequest = final.sent.filter(item => item.url.indexOf('/api/report') !== -1);
const sessionEnd = final.sent.filter(item =>
    item.body.event === 'SESSION_END' && item.url.indexOf('/api/events') !== -1);
check('endSession emits SESSION_END then a single final report',
    reportRequest.length === 1 && sessionEnd.length === 1 &&
    final.sent[final.sent.length - 1].url.indexOf('/api/report') !== -1,
    final.sent.map(item => item.url));
check('final report contains session metadata without playback commands',
    reportRequest[0].body.session_id === final.module.getSessionId() &&
    reportRequest[0].body.report.status === 'CONFIRMED_ON_TV' &&
    reportRequest[0].body.report.scenario === 'PLAYER_API_DISCOVERY' &&
    reportRequest[0].body.report.event_count === 2,
    reportRequest[0].body);

const changedSession = makeHarness({globalConfig: {enabled: true,
    endpoint: 'http://127.0.0.1:8766'}});
changedSession.module.init({});
const before = changedSession.module.getSessionId();
const after = changedSession.module.newSession();
check('newSession replaces the ID and resets the event sequence',
    before !== after && /^PAD-\d{8}-\d{6}-\d{6}$/.test(after) &&
    changedSession.module.getState().sequence === 0,
    {before, after});

const passed = results.filter(item => item.pass).length;
console.log(`Debug Bridge audit: ${passed}/${results.length}`);
results.forEach(item => {
    if (!item.pass) {
        console.log(`FAIL: ${item.name} :: ${JSON.stringify(item.observed)}`);
    }
});
if (passed !== results.length) { process.exitCode = 1; }
