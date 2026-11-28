/*
 * Svyatogor TV OS - ControlManager offline audit.
 *
 * Runs control-manager.js in an isolated Node VM with fake providers that only
 * increment local counters. No sockets, SOAP, Legacy keys, SEF or DIAL are
 * involved. This file is NOT packed into the widget ZIP.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'js', 'runtime', 'control-manager.js'),
    'utf8');

function makeManager(config, events) {
    const sandbox = {
        window: {Svyatogor: {Runtime: {}}},
        events: events || []
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    vm.createContext(sandbox);
    vm.runInContext(SOURCE, sandbox, {filename: 'control-manager.js'});
    const Manager = sandbox.window.Svyatogor.Runtime.ControlManager;
    const runtime = {
        config: config || {},
        emit: function (name, data) {
            sandbox.events.push({name: name, data: data});
        },
        log: function () {}
    };
    return {manager: new Manager(runtime), events: sandbox.events};
}

function fakeProvider(counter, shouldThrow) {
    return {
        layer: 'test-only',
        operations: {volumeUp: true},
        impl: {
            volumeUp: function () {
                counter.value += 1;
                if (shouldThrow) {
                    throw new Error('fake provider failure');
                }
                return {ok: true, called: counter.value};
            }
        }
    };
}

function result(name, observed, pass) {
    return {name: name, observed: observed, pass: !!pass};
}

const outputs = [];

// 1. allowTVControl absent ---------------------------------------------------
{
    const t = makeManager({controlMock: false});
    const counter = {value: 0};
    t.manager.registerProvider('fake-real', fakeProvider(counter, false));
    const enable = t.manager.enableProvider('fake-real');
    const call = t.manager.volumeUp();
    outputs.push(result('1. allowTVControl absent', {
        allowTVControl: t.manager.getState().allowTVControl,
        realControlAllowed: t.manager.getState().realControlAllowed,
        enableProvider: enable,
        invokeReason: call.reason,
        fakeProviderCalls: counter.value,
        realInvocationCount: t.manager.getState().realInvocationCount
    }, t.manager.getState().allowTVControl === false &&
       enable === false && call.ok === false && counter.value === 0));
}

// 2. allowTVControl = false --------------------------------------------------
{
    const t = makeManager({allowTVControl: false, controlMock: false});
    const counter = {value: 0};
    t.manager.registerProvider('fake-real', fakeProvider(counter, false));
    const enable = t.manager.enableProvider('fake-real');
    const call = t.manager.volumeUp();
    outputs.push(result('2. allowTVControl = false', {
        realControlAllowed: t.manager.getState().realControlAllowed,
        enableProvider: enable,
        invokeReason: call.reason,
        fakeProviderCalls: counter.value
    }, enable === false && call.ok === false && counter.value === 0));
}

// 3. allowTVControl = true ---------------------------------------------------
{
    const t = makeManager({allowTVControl: true, controlMock: false});
    const before = t.manager.volumeUp();
    const counter = {value: 0};
    t.manager.registerProvider('fake-real', fakeProvider(counter, false));
    const enable = t.manager.enableProvider('fake-real');
    const call = t.manager.volumeUp();
    const state = t.manager.getState();
    outputs.push(result('3. allowTVControl = true (VM fake provider only)', {
        beforeEnableReason: before.reason,
        enableProvider: enable,
        invokeOk: call.ok,
        invokeReason: call.reason,
        fakeProviderCalls: counter.value,
        realInvocationCount: state.realInvocationCount,
        realControlAllowed: state.realControlAllowed
    }, before.ok === false && enable === true && call.ok === true &&
       counter.value === 1 && state.realInvocationCount === 1));
}

// 4. controlMock = true ------------------------------------------------------
{
    const t = makeManager({allowTVControl: true, controlMock: true});
    const mockEnable = t.manager.enableMockProvider();
    const call = t.manager.volumeUp();
    const state = t.manager.getState();
    const counter = {value: 0};
    t.manager.registerProvider('fake-real', fakeProvider(counter, false));
    const realEnable = t.manager.enableProvider('fake-real');
    outputs.push(result('4. controlMock = true', {
        mockEnable: mockEnable,
        mockInvokeOk: call.ok,
        simulated: call.simulated,
        realControlAllowed: state.realControlAllowed,
        realEnable: realEnable,
        fakeProviderCalls: counter.value,
        realInvocationCount: state.realInvocationCount
    }, mockEnable === true && call.ok === true && call.simulated === true &&
       state.realControlAllowed === false && realEnable === false &&
       counter.value === 0 && state.realInvocationCount === 0));
}

// 5. controlMock = false -----------------------------------------------------
{
    const t = makeManager({allowTVControl: false, controlMock: false});
    const mockEnable = t.manager.enableMockProvider();
    const call = t.manager.volumeUp();
    const state = t.manager.getState();
    outputs.push(result('5. controlMock = false', {
        mockEnable: mockEnable,
        activeProvider: state.activeProvider,
        mockCommands: state.policy.mockCommands,
        invokeReason: call.reason
    }, mockEnable === false && state.activeProvider === 'none' &&
       state.policy.mockCommands === 'BLOCKED' && call.ok === false));
}

// 6. Mock Mode activated -----------------------------------------------------
{
    const t = makeManager({allowTVControl: false, controlMock: true});
    const enabled = t.manager.enableMockProvider();
    const call = t.manager.selectSource('68', 'HDMI 2');
    const state = t.manager.getState();
    outputs.push(result('6. Mock Mode activated', {
        mockProviderEnabled: enabled,
        mockMode: state.mockMode,
        activeProvider: state.activeProvider,
        selectSourceOk: call.ok,
        sourceId: state.sourceId,
        sourceLabel: state.sourceLabel,
        simulated: call.simulated
    }, enabled === true && state.mockMode === true &&
       state.activeProvider === 'mock' && call.ok === true &&
       state.sourceId === '68' && call.simulated === true));
}

// 7. Mock Mode: attempt to enable a real provider ----------------------------
{
    const t = makeManager({allowTVControl: true, controlMock: true});
    const counter = {value: 0};
    t.manager.registerProvider('fake-real', fakeProvider(counter, false));
    const enable = t.manager.enableProvider('fake-real');
    // Hostile in-process override: even this cannot reach the implementation.
    t.manager.activeProvider = 'fake-real';
    t.manager.providers['fake-real'].enabled = true;
    const call = t.manager.volumeUp();
    const state = t.manager.getState();
    outputs.push(result('7. Mock Mode tries to enable real provider', {
        enableProvider: enable,
        activeProviderAfterOverride: t.manager.activeProvider,
        invokeOk: call.ok,
        invokeReason: call.reason,
        fakeProviderCalls: counter.value,
        realInvocationCount: state.realInvocationCount
    }, enable === false && call.ok === false &&
       call.reason === 'REAL_CONTROL_DISABLED' && counter.value === 0 &&
       state.realInvocationCount === 0));
}

// 8. Invalid / unknown provider registration --------------------------------
{
    const t = makeManager({controlMock: true});
    const emptyName = t.manager.registerProvider('', {});
    const mockName = t.manager.registerProvider('mock', {});
    const nullProvider = t.manager.registerProvider('valid', null);
    const protoName = t.manager.registerProvider('__proto__', {
        layer: 'test', operations: {}, impl: {}
    });
    const valid = t.manager.registerProvider('valid-ok', {
        layer: 'test', operations: {volumeUp: true}, impl: {}
    });
    const polluted = Object.prototype.pollutedMarker === true;
    const state = t.manager.getState();
    const names = state.providers.map(function (p) { return p.name; });
    outputs.push(result('8. Invalid / unknown provider registration', {
        emptyName: emptyName,
        mockName: mockName,
        nullProvider: nullProvider,
        protoName: protoName,
        valid: valid,
        objectPrototypePolluted: polluted,
        providerNames: names
    }, emptyName === false && mockName === false && nullProvider === false &&
       protoName === true && valid === true && polluted === false &&
       names.indexOf('valid-ok') !== -1 && names.indexOf('mock') !== -1));
}

// 9. Unknown operation -------------------------------------------------------
{
    const t = makeManager({controlMock: true});
    t.manager.enableMockProvider();
    const call = t.manager.invoke('launchRocket');
    const errors = t.events.filter(function (e) { return e.name === 'control:error'; });
    const state = t.manager.getState();
    outputs.push(result('9. Unknown operation', {
        invokeOk: call.ok,
        reason: call.reason,
        blockedInvocationCount: state.blockedInvocationCount,
        controlErrorEvents: errors.length
    }, call.ok === false && call.reason === 'UNKNOWN_OPERATION' &&
       state.blockedInvocationCount === 1 && errors.length === 1));
}

// 10. Provider throws --------------------------------------------------------
{
    const t = makeManager({allowTVControl: true, controlMock: false});
    const counter = {value: 0};
    t.manager.registerProvider('throwing', fakeProvider(counter, true));
    const enable = t.manager.enableProvider('throwing');
    let thrown = false;
    let call = null;
    try {
        call = t.manager.volumeUp();
    } catch (error) {
        thrown = true;
    }
    const errors = t.events.filter(function (e) { return e.name === 'control:error'; });
    const state = t.manager.getState();
    outputs.push(result('10. Provider throws exception', {
        enableProvider: enable,
        uncaughtException: thrown,
        invokeOk: call ? call.ok : null,
        reason: call ? call.reason : null,
        fakeProviderCalls: counter.value,
        realInvocationCount: state.realInvocationCount,
        controlErrorEvents: errors.length
    }, enable === true && thrown === false && call.ok === false &&
       call.reason.indexOf('PROVIDER_ERROR') === 0 && counter.value === 1 &&
       state.realInvocationCount === 0 && errors.length === 1));
}

// Events architecture check --------------------------------------------------
{
    const t = makeManager({controlMock: true});
    t.manager.enableMockProvider();
    t.manager.volumeUp();
    t.manager.invoke('unknown');
    const names = t.events.map(function (e) { return e.name; });
    const stateEvents = names.filter(function (n) { return n === 'control:state'; }).length;
    const errorEvents = names.filter(function (n) { return n === 'control:error'; }).length;
    outputs.push(result('Events: control:state / control:error', {
        controlStateEvents: stateEvents,
        controlErrorEvents: errorEvents,
        sequence: names
    }, stateEvents === 2 && errorEvents === 1));
}

const failed = outputs.filter(function (o) { return !o.pass; });
const report = {
    source: 'js/runtime/control-manager.js',
    isolation: 'Node VM, fake providers with local counters only',
    realTvCommandsSent: false,
    results: outputs
};
console.log(JSON.stringify(report, null, 2));
if (failed.length) process.exit(1);
