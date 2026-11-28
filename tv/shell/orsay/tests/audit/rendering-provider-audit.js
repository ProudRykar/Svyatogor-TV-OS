/*
 * Svyatogor TV OS - RenderingControl provider offline audit.
 *
 * Loads control-manager.js and real-renderingcontrol-provider.js in a Node VM.
 * All XHR objects are fake; no sockets are created and no TV command is sent.
 * This file is NOT packed into the widget ZIP.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const MANAGER_SOURCE = fs.readFileSync(
    path.join(ROOT, 'js', 'runtime', 'control-manager.js'), 'utf8');
const PROVIDER_SOURCE = fs.readFileSync(
    path.join(ROOT, 'js', 'runtime', 'real-renderingcontrol-provider.js'), 'utf8');

const OUTPUTS = [];

function result(name, observed, pass) {
    OUTPUTS.push({name: name, observed: observed, pass: !!pass});
}

function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function makeEnvironment(config) {
    const sandbox = {
        window: {Svyatogor: {Runtime: {}}},
        setTimeout: setTimeout,
        clearTimeout: clearTimeout,
        Date: Date,
        Math: Math,
        Number: Number,
        String: String,
        RegExp: RegExp
    };
    sandbox.window.setTimeout = setTimeout;
    sandbox.window.clearTimeout = clearTimeout;
    vm.createContext(sandbox);
    vm.runInContext(MANAGER_SOURCE, sandbox, {filename: 'control-manager.js'});
    vm.runInContext(PROVIDER_SOURCE, sandbox,
        {filename: 'real-renderingcontrol-provider.js'});

    const namespace = sandbox.window.Svyatogor.Runtime;
    const events = [];
    const runtimeConfig = config || {allowTVRead: false, allowTVControl: false,
        controlMock: true};
    const runtime = {
        config: runtimeConfig,
        emit: function (name, data) {
            events.push({name: name, data: data});
        },
        log: function (level, message, context) {
            events.push({name: 'log', level: level, message: message,
                context: context});
        }
    };
    const manager = new namespace.ControlManager(runtime);
    return {sandbox: sandbox, namespace: namespace, manager: manager,
        runtime: runtime, runtimeConfig: runtimeConfig, events: events};
}

function makeXhrFactory(specs, created) {
    return function () {
        const spec = specs.shift() || {};
        const xhr = {
            readyState: 0,
            status: 0,
            responseText: '',
            headers: {},
            opened: null,
            sentBody: null,
            aborted: false,
            onreadystatechange: null,
            onerror: null
        };
        xhr.open = function (method, url, asyncValue) {
            xhr.opened = {method: method, url: url, async: asyncValue};
        };
        xhr.setRequestHeader = function (name, value) {
            xhr.headers[name] = value;
        };
        xhr.send = function (body) {
            xhr.sentBody = body;
            setTimeout(function () {
                if (spec.mode === 'timeout') {
                    return;
                }
                if (spec.mode === 'error') {
                    if (typeof xhr.onerror === 'function') {
                        xhr.onerror();
                    }
                    return;
                }
                xhr.readyState = 4;
                xhr.status = typeof spec.status === 'number' ? spec.status : 200;
                xhr.responseText = spec.body || '';
                if (typeof xhr.onreadystatechange === 'function') {
                    xhr.onreadystatechange();
                }
            }, spec.delay || 5);
        };
        xhr.abort = function () { xhr.aborted = true; };
        created.push(xhr);
        return xhr;
    };
}

function soapSuccessBody(tag, value) {
    return '<?xml version="1.0"?><s:Envelope ' +
        'xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">' +
        '<s:Body><u:' + tag + 'Response ' +
        'xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1">' +
        '<' + value.tag + '>' + value.text + '</' + value.tag + '>' +
        '</u:' + tag + 'Response></s:Body></s:Envelope>';
}

function soapFaultBody() {
    return '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">' +
        '<s:Body><s:Fault><faultcode>s:Client</faultcode>' +
        '<detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0">' +
        '<errorCode>501</errorCode>' +
        '<errorDescription>Action Failed</errorDescription>' +
        '</UPnPError></detail></s:Fault></s:Body></s:Envelope>';
}

function writeActionsSent(created) {
    const actions = [];
    created.forEach(function (xhr) {
        const header = xhr.headers.SOAPAction || '';
        if (header.indexOf('#SetVolume') !== -1 ||
                header.indexOf('#SetMute') !== -1) {
            actions.push(header);
        }
    });
    return actions;
}

async function run() {
    // 1. No automatic provider registration.
    {
        const env = makeEnvironment();
        const names = env.manager.getState().providers.map(function (p) {
            return p.name;
        });
        result('1. No automatic provider registration', {
            providers: names,
            allowTVRead: env.manager.getState().allowTVRead,
            allowTVControl: env.manager.getState().allowTVControl,
            controlMock: env.manager.getState().mockMode
        }, names.length === 1 && names[0] === 'mock' &&
           env.manager.getState().allowTVRead === false &&
           env.manager.getState().allowTVControl === false &&
           env.manager.getState().mockMode === true);
    }

    // 2. Registration helper refuses mock mode.
    {
        const env = makeEnvironment({allowTVRead: true, controlMock: true});
        const provider = env.namespace.registerRealRenderingControlProvider(
            env.manager, {
                allowTVRead: true,
                controlMock: true,
                enableDeviceSoapReadTest: true,
                scope: env.sandbox.window,
                xhrFactory: makeXhrFactory([], [])
            });
        const names = env.manager.getState().providers.map(function (p) {
            return p.name;
        });
        result('2. registerRealRenderingControlProvider refuses Mock Mode', {
            provider: provider,
            providers: names
        }, provider === null && names.indexOf('renderingControl') === -1);
    }

    // 3. Mock Mode cannot invoke a manually registered real provider.
    {
        const env = makeEnvironment({allowTVRead: true, controlMock: true});
        const created = [];
        const provider = new env.namespace.RealRenderingControlProvider({
            runtime: env.runtime,
            scope: env.sandbox.window,
            xhrFactory: makeXhrFactory([], created)
        });
        env.manager.registerProvider('renderingControl', {
            layer: 'upnp-soap-readonly',
            operations: provider.operations,
            impl: provider
        });
        const enabled = env.manager.enableProvider('renderingControl');
        // Hostile in-process override must still be blocked by invoke().
        env.manager.activeProvider = 'renderingControl';
        env.manager.providers.renderingControl.enabled = true;
        const call = env.manager.getVolume();
        result('3. Mock Mode blocks real read provider', {
            enableProvider: enabled,
            invokeOk: call.ok,
            reason: call.reason,
            xhrCount: created.length
        }, enabled === false && call.ok === false &&
           call.reason === 'REAL_READ_DISABLED' && created.length === 0);
    }

    // 4. getVolume success through ControlManager.
    {
        const created = [];
        const specs = [{
            status: 200,
            body: soapSuccessBody('GetVolume',
                {tag: 'CurrentVolume', text: '42'})
        }];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        const provider = env.namespace.registerRealRenderingControlProvider(
            env.manager, {
                allowTVRead: true,
                controlMock: false,
                enableDeviceSoapReadTest: true,
                runtime: env.runtime,
                scope: env.sandbox.window,
                xhrFactory: makeXhrFactory(specs, created)
            });
        const enabled = env.manager.enableProvider('renderingControl');
        let finalResult = null;
        const pending = env.manager.getVolume(function (r) { finalResult = r; });
        await wait(30);
        const stateEvents = env.events.filter(function (e) {
            return e.name === 'control:state';
        }).length;
        result('4. getVolume success', {
            enabled: enabled,
            pendingReason: pending.reason,
            finalOk: finalResult ? finalResult.ok : null,
            value: finalResult && finalResult.data ? finalResult.data.value : null,
            method: created[0] ? created[0].opened.method : null,
            urlPath: created[0] ? created[0].opened.url.split('7676')[1] : null,
            soapAction: created[0] ? created[0].headers.SOAPAction : null,
            stateEvents: stateEvents,
            realInvocationCount: env.manager.getState().realInvocationCount
        }, enabled === true && pending.reason === 'PENDING' &&
           finalResult && finalResult.ok === true &&
           finalResult.data.value === '42' &&
           created[0].opened.method === 'POST' &&
           created[0].headers.SOAPAction ===
               '"urn:schemas-upnp-org:service:RenderingControl:1#GetVolume"' &&
           stateEvents >= 2 &&
           env.manager.getState().realInvocationCount === 1);
    }

    // 5. getMute success.
    {
        const created = [];
        const specs = [{
            status: 200,
            body: soapSuccessBody('GetMute', {tag: 'CurrentMute', text: '1'})
        }];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        env.namespace.registerRealRenderingControlProvider(env.manager, {
            allowTVRead: true,
            controlMock: false,
            enableDeviceSoapReadTest: true,
            runtime: env.runtime,
            scope: env.sandbox.window,
            xhrFactory: makeXhrFactory(specs, created)
        });
        env.manager.enableProvider('renderingControl');
        let finalResult = null;
        env.manager.getMute(function (r) { finalResult = r; });
        await wait(30);
        result('5. getMute success', {
            finalOk: finalResult ? finalResult.ok : null,
            value: finalResult && finalResult.data ? finalResult.data.value : null,
            soapAction: created[0] ? created[0].headers.SOAPAction : null
        }, finalResult && finalResult.ok === true &&
           finalResult.data.value === '1' &&
           created[0].headers.SOAPAction ===
               '"urn:schemas-upnp-org:service:RenderingControl:1#GetMute"');
    }

    // 6. SOAP Fault handling.
    {
        const created = [];
        const specs = [{status: 500, body: soapFaultBody()}];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        env.namespace.registerRealRenderingControlProvider(env.manager, {
            allowTVRead: true,
            controlMock: false,
            enableDeviceSoapReadTest: true,
            runtime: env.runtime,
            scope: env.sandbox.window,
            xhrFactory: makeXhrFactory(specs, created)
        });
        env.manager.enableProvider('renderingControl');
        let finalResult = null;
        env.manager.getVolume(function (r) { finalResult = r; });
        await wait(30);
        const errorEvents = env.events.filter(function (e) {
            return e.name === 'control:error';
        }).length;
        result('6. SOAP Fault', {
            finalOk: finalResult ? finalResult.ok : null,
            reason: finalResult ? finalResult.reason : null,
            errorEvents: errorEvents,
            realInvocationCount: env.manager.getState().realInvocationCount
        }, finalResult && finalResult.ok === false &&
           finalResult.reason.indexOf('SOAP_FAULT') !== -1 &&
           errorEvents === 1 &&
           env.manager.getState().realInvocationCount === 0);
    }

    // 7. Timeout handling.
    {
        const created = [];
        const specs = [{mode: 'timeout'}];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        env.namespace.registerRealRenderingControlProvider(env.manager, {
            allowTVRead: true,
            controlMock: false,
            enableDeviceSoapReadTest: true,
            timeoutMs: 15,
            runtime: env.runtime,
            scope: env.sandbox.window,
            xhrFactory: makeXhrFactory(specs, created)
        });
        env.manager.enableProvider('renderingControl');
        let finalResult = null;
        env.manager.getVolume(function (r) { finalResult = r; });
        await wait(50);
        result('7. Timeout', {
            finalOk: finalResult ? finalResult.ok : null,
            reason: finalResult ? finalResult.reason : null,
            aborted: created[0] ? created[0].aborted : null
        }, finalResult && finalResult.ok === false &&
           finalResult.reason.indexOf('TIMEOUT') !== -1 &&
           created[0].aborted === true);
    }

    // 8. TV unavailable.
    {
        const created = [];
        const specs = [{mode: 'error'}];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        env.namespace.registerRealRenderingControlProvider(env.manager, {
            allowTVRead: true,
            controlMock: false,
            enableDeviceSoapReadTest: true,
            runtime: env.runtime,
            scope: env.sandbox.window,
            xhrFactory: makeXhrFactory(specs, created)
        });
        env.manager.enableProvider('renderingControl');
        let finalResult = null;
        env.manager.getVolume(function (r) { finalResult = r; });
        await wait(30);
        result('8. TV unavailable', {
            finalOk: finalResult ? finalResult.ok : null,
            reason: finalResult ? finalResult.reason : null
        }, finalResult && finalResult.ok === false &&
           finalResult.reason.indexOf('TV_UNAVAILABLE') !== -1);
    }

    // 9. Write interfaces and range check stay blocked.
    {
        const created = [];
        const specs = [];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        const provider = env.namespace.registerRealRenderingControlProvider(
            env.manager, {
                allowTVRead: true,
                controlMock: false,
                enableDeviceSoapReadTest: true,
                runtime: env.runtime,
                scope: env.sandbox.window,
                xhrFactory: makeXhrFactory(specs, created)
            });
        env.manager.enableProvider('renderingControl');
        const errors = [];
        provider.setVolume(55).then(null, function (e) { errors.push(e); });
        provider.setVolume(150).then(null, function (e) { errors.push(e); });
        provider.setMute(true).then(null, function (e) { errors.push(e); });
        const managerWrite = env.manager.invoke('setVolume', [55]);
        await wait(20);
        result('9. setVolume/setMute blocked', {
            managerWriteOk: managerWrite.ok,
            managerWriteReason: managerWrite.reason,
            writeAttemptCount: provider.writeAttemptCount,
            rejectedInterfaces: errors.length,
            rejectionReasons: errors.map(function (e) { return e.reason; }),
            invalidVolumeDetail: errors[1] ? errors[1].detail : null,
            xhrCount: created.length,
            writeActionsSent: writeActionsSent(created)
        }, managerWrite.ok === false &&
           managerWrite.reason === 'NO_ACTIVE_PROVIDER' &&
           provider.writeAttemptCount === 3 && errors.length === 3 &&
           errors[0].reason === 'WRITE_BLOCKED' &&
           errors[1].detail === 'INVALID_VOLUME' &&
           created.length === 0 && writeActionsSent(created).length === 0);
    }

    // 10. Logs never expose endpoint, XML or requested values.
    {
        const created = [];
        const specs = [{
            status: 200,
            body: soapSuccessBody('GetVolume',
                {tag: 'CurrentVolume', text: '77'})
        }];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        env.namespace.registerRealRenderingControlProvider(env.manager, {
            allowTVRead: true,
            controlMock: false,
            enableDeviceSoapReadTest: true,
            runtime: env.runtime,
            scope: env.sandbox.window,
            xhrFactory: makeXhrFactory(specs, created)
        });
        env.manager.enableProvider('renderingControl');
        env.manager.getVolume();
        await wait(30);
        const messages = env.events.filter(function (e) {
            return e.name === 'log';
        }).map(function (e) { return e.message; }).join(' | ');
        const leaked = messages.indexOf('192.168.88.249') !== -1 ||
            messages.indexOf('<s:Envelope') !== -1 ||
            messages.indexOf('77') !== -1;
        result('10. Sanitized logging', {
            logMessages: messages,
            leaked: leaked
        }, leaked === false && messages.indexOf('GetVolume SUCCESS http=200') !== -1);
    }

    // 11. Existing 1.9.1 mock path remains compatible.
    {
        const env = makeEnvironment({allowTVControl: false, controlMock: true});
        const enabled = env.manager.enableMockProvider();
        const before = env.manager.getState().volume;
        const call = env.manager.volumeUp();
        const after = env.manager.getState().volume;
        result('11. Runtime 1.9.1 mock compatibility', {
            mockEnabled: enabled,
            callOk: call.ok,
            simulated: call.simulated,
            volumeBefore: before,
            volumeAfter: after
        }, enabled === true && call.ok === true && call.simulated === true &&
           after === before + 1);
    }

    // 12. allowTVControl alone never enables a read.
    {
        const created = [];
        const env = makeEnvironment({allowTVRead: false, allowTVControl: true,
            controlMock: false});
        const provider = env.namespace.registerRealRenderingControlProvider(
            env.manager, {
                allowTVRead: false,
                allowTVControl: true,
                controlMock: false,
                enableDeviceSoapReadTest: true,
                runtime: env.runtime,
                scope: env.sandbox.window,
                xhrFactory: makeXhrFactory([], created)
            });
        const call = env.manager.getVolume();
        result('12. allowTVControl does not enable read', {
            helper: provider,
            reason: call.reason,
            xhrCount: created.length
        }, provider === null && call.ok === false &&
           call.reason === 'NO_ACTIVE_PROVIDER' && created.length === 0);
    }

    // 13. Read requires allowTVRead but not allowTVControl.
    {
        const created = [];
        const specs = [{
            status: 200,
            body: soapSuccessBody('GetMute', {tag: 'CurrentMute', text: '1'})
        }];
        const env = makeEnvironment({allowTVRead: true, allowTVControl: false,
            controlMock: false});
        const provider = env.namespace.registerRealRenderingControlProvider(
            env.manager, {
                allowTVRead: true,
                allowTVControl: false,
                controlMock: false,
                enableDeviceSoapReadTest: true,
                runtime: env.runtime,
                scope: env.sandbox.window,
                xhrFactory: makeXhrFactory(specs, created)
            });
        const enabled = env.manager.enableProvider('renderingControl');
        let finalResult = null;
        env.manager.getMute(function (r) { finalResult = r; });
        await wait(30);
        result('13. Read permission is independent of control', {
            enabled: enabled,
            finalOk: finalResult ? finalResult.ok : null,
            value: finalResult && finalResult.data ? finalResult.data.value : null,
            xhrCount: created.length
        }, enabled === true && finalResult && finalResult.ok === true &&
           finalResult.data.value === '1' && created.length === 1);
    }

    // 14. Two concurrent reads are refused; only one XHR is created.
    {
        const created = [];
        const specs = [{status: 200,
            body: soapSuccessBody('GetVolume',
                {tag: 'CurrentVolume', text: '20'}), delay: 40}];
        const env = makeEnvironment({allowTVRead: true, controlMock: false});
        const provider = new env.namespace.RealRenderingControlProvider({
            runtime: env.runtime,
            scope: env.sandbox.window,
            allowTVRead: true,
            controlMock: false,
            xhrFactory: makeXhrFactory(specs, created)
        });
        let first = null;
        let second = null;
        provider.getVolume().then(function (r) { first = r; });
        provider.getVolume().then(null, function (e) { second = e; });
        await wait(70);
        result('14. No concurrent read requests', {
            firstOk: first ? first.ok : null,
            secondReason: second ? second.reason : null,
            xhrCount: created.length,
            inProgressAfter: provider.requestInProgress
        }, first && first.ok === true &&
           second && second.reason === 'REQUEST_IN_PROGRESS' &&
           created.length === 1 && provider.requestInProgress === false);
    }

    const failed = OUTPUTS.filter(function (o) { return !o.pass; });
    console.log(JSON.stringify({
        sources: ['control-manager.js', 'real-renderingcontrol-provider.js'],
        isolation: 'Node VM with fake XHR objects only',
        realTvCommandsSent: false,
        results: OUTPUTS
    }, null, 2));
    if (failed.length) {
        process.exit(1);
    }
}

run().catch(function (error) {
    console.error(error);
    process.exit(1);
});
