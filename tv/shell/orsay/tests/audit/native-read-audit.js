/*
 * Svyatogor TV OS - Native Read Provider targeted offline audit.
 *
 * Loads control-manager.js and native-read-provider.js in a Node VM with fake
 * webapis. No network, no SEF, no key injection and no state-changing call.
 * This file is NOT packed into the widget ZIP.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const MANAGER_SOURCE = fs.readFileSync(
    path.join(ROOT, 'js', 'runtime', 'control-manager.js'), 'utf8');
const PROVIDER_SOURCE = fs.readFileSync(
    path.join(ROOT, 'js', 'runtime', 'native-read-provider.js'), 'utf8');
const RUNTIME_SOURCE = fs.readFileSync(
    path.join(ROOT, 'js', 'runtime', 'runtime.js'), 'utf8');

const OUTPUTS = [];

function check(name, pass, observed) {
    OUTPUTS.push({name: name, pass: !!pass, observed: observed});
}

function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function makeScope(config) {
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
        {filename: 'native-read-provider.js'});
    const namespace = sandbox.window.Svyatogor.Runtime;
    const runtimeConfig = config || {allowTVRead: false,
        allowTVControl: false, controlMock: true};
    const runtime = {
        config: runtimeConfig,
        emit: function () {},
        log: function () {}
    };
    return {
        scope: sandbox.window,
        namespace: namespace,
        runtime: runtime,
        manager: new namespace.ControlManager(runtime)
    };
}

function installFakeWebapis(scope, mode) {
    const calls = [];
    const info = {};
    const infoNames = ['getCountry', 'getLanguage', 'getDeviceID',
        'getFirmware', 'getModel', 'getProduct', 'getVersion', 'getEpochTime',
        'getTimeZone'];
    const values = {
        getCountry: 'RU', getLanguage: '0', getDeviceID: 'DEVICE-1',
        getFirmware: 'FW-1', getModel: 'UE32ES6307', getProduct: 'PRODUCT-1',
        getVersion: 'VER-1', getEpochTime: 1500000000, getTimeZone: '3'
    };

    infoNames.forEach(function (name) {
        info[name] = function () {
            calls.push({api: 'info', method: name});
            if (values[name] === undefined) { return null; }
            return values[name];
        };
    });

    scope.webapis = {
        tv: {
            info: info,
            channel: {
                getCurrentChannel: function (ok, fail) {
                    calls.push({api: 'channel', method: 'getCurrentChannel'});
                    if (mode === 'channel-error') {
                        fail({name: 'API_ERROR', message: 'no tuner'});
                    } else {
                        ok({major: 28, minor: 0});
                    }
                },
                getCurrentProgram: function (ok, fail) {
                    calls.push({api: 'channel', method: 'getCurrentProgram'});
                    ok({title: 'PROGRAM'});
                },
                tune: function () {
                    calls.push({api: 'channel', method: 'tune'});
                }
            }
        }
    };
    return {calls: calls, values: values};
}

function makeProvider(env, config) {
    const options = config || {};
    const provider = new env.namespace.NativeReadProvider({
        runtime: env.runtime,
        scope: env.scope,
        allowTVRead: options.allowTVRead === true,
        controlMock: options.controlMock !== false,
        timeoutMs: 40
    });
    return provider;
}

async function main() {
    const defaultsOk = RUNTIME_SOURCE.indexOf('allowTVRead: false') !== -1 &&
        RUNTIME_SOURCE.indexOf('allowTVControl: false') !== -1;
    check('Runtime defaults keep allowTVRead=false and allowTVControl=false',
        defaultsOk);

    const executableSource = PROVIDER_SOURCE
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
    const forbidden = ['SetVolume', 'SetMute', 'SendKeyCode', 'XMLHttpRequest',
        'Open(', 'Execute(', 'POST /run'];
    const forbiddenFound = forbidden.filter(function (token) {
        return executableSource.indexOf(token) !== -1;
    });
    check('Provider source contains no write/transport tokens',
        forbiddenFound.length === 0, forbiddenFound);

    const env = makeScope({allowTVRead: true, allowTVControl: false,
        controlMock: false});
    const fake = installFakeWebapis(env.scope, 'success');
    const provider = makeProvider(env, {allowTVRead: true, controlMock: false});
    const model = await new Promise(function (resolve) {
        provider.getModel().then(resolve, resolve);
    });
    check('webapis.tv.info.getModel returns confirmed value',
        model.ok === true && model.status === 'SUCCESS' &&
        model.value === 'UE32ES6307', model);
    check('Successful read records API and method',
        provider.getLastRead().api === 'webapis.tv.info' &&
        provider.getLastRead().method === 'getModel' &&
        provider.getLastRead().status === 'SUCCESS', provider.getLastRead());

    const channel = await new Promise(function (resolve) {
        provider.getCurrentChannel().then(resolve, resolve);
    });
    check('webapis.tv.channel.getCurrentChannel returns async value',
        channel.ok === true && channel.status === 'SUCCESS' &&
        channel.value.major === 28, channel);

    const volume = await new Promise(function (resolve) {
        provider.getVolume().then(resolve, resolve);
    });
    const mute = await new Promise(function (resolve) {
        provider.getMute().then(resolve, resolve);
    });
    const source = await new Promise(function (resolve) {
        provider.getCurrentSource().then(resolve, resolve);
    });
    check('Volume/mute/source reads are explicitly UNSUPPORTED',
        volume.status === 'UNSUPPORTED' && mute.status === 'UNSUPPORTED' &&
        source.status === 'UNSUPPORTED',
        [volume.status, mute.status, source.status]);

    const opNames = Object.keys(provider.operations);
    const writeOps = ['setVolume', 'setMute', 'volumeUp', 'volumeDown',
        'selectSource', 'tune'];
    check('Provider exposes no write operation',
        writeOps.every(function (name) { return opNames.indexOf(name) === -1; }),
        opNames);

    /* ControlManager compatibility, without allowTVControl. */
    env.manager.registerProvider('nativeRead', {
        layer: 'samsung-native-readonly',
        operations: provider.operations,
        impl: provider
    });
    check('Read-only provider enables with allowTVRead only',
        env.manager.enableProvider('nativeRead') === true &&
        env.manager.config.allowTVControl === false);

    const managerResult = await new Promise(function (resolve) {
        env.manager.invokeAsync('getCountry', [], resolve);
    });
    check('ControlManager dispatches native read operation',
        managerResult.ok === true &&
        managerResult.provider === 'nativeRead' &&
        managerResult.reason === 'OK', managerResult);

    const blockedWrite = env.manager.invoke('setVolume', [10]);
    check('ControlManager still blocks setVolume',
        blockedWrite.ok === false &&
        blockedWrite.reason === 'NO_ACTIVE_PROVIDER', blockedWrite.reason);

    /* Missing API must degrade to UNSUPPORTED, never to a fake value. */
    const emptyEnv = makeScope({allowTVRead: true, allowTVControl: false,
        controlMock: false});
    const emptyProvider = makeProvider(emptyEnv, {allowTVRead: true,
        controlMock: false});
    const missing = await new Promise(function (resolve) {
        emptyProvider.getModel().then(resolve, resolve);
    });
    check('Missing webapis.tv.info reports UNSUPPORTED',
        missing.status === 'UNSUPPORTED', missing);

    /* Mock Mode must not call the fake TV API at all. */
    const mockEnv = makeScope({allowTVRead: true, allowTVControl: true,
        controlMock: true});
    const mockFake = installFakeWebapis(mockEnv.scope, 'success');
    const mockProvider = makeProvider(mockEnv, {allowTVRead: true,
        controlMock: true});
    const mockResult = await new Promise(function (resolve) {
        mockProvider.getModel().then(resolve, resolve);
    });
    check('Mock Mode provider blocks real API read',
        mockResult.ok !== true &&
        mockResult.reason === 'MOCK_MODE_READ_DISABLED', mockResult);
    check('Mock Mode made zero webapis calls',
        mockFake.calls.length === 0, mockFake.calls);
    check('ControlManager mock mode refuses real provider',
        mockEnv.manager.enableProvider('nativeRead') === false);

    /* Error callback path is reported as ERROR, not as a fabricated success. */
    const errorEnv = makeScope({allowTVRead: true, allowTVControl: false,
        controlMock: false});
    installFakeWebapis(errorEnv.scope, 'channel-error');
    const errorProvider = makeProvider(errorEnv, {allowTVRead: true,
        controlMock: false});
    const errorResult = await new Promise(function (resolve) {
        errorProvider.getCurrentChannel().then(resolve, resolve);
    });
    check('Async API error callback is reported as ERROR',
        errorResult.status === 'ERROR', errorResult);

    await wait(10);
    const failed = OUTPUTS.filter(function (item) { return !item.pass; });
    console.log(JSON.stringify({
        suite: 'native-read-audit',
        total: OUTPUTS.length,
        passed: OUTPUTS.length - failed.length,
        failed: failed,
        results: OUTPUTS
    }, null, 2));
    if (failed.length) { process.exitCode = 1; }
}

main().catch(function (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
});
