/*
 * Svyatogor TV OS - Native Read integration targeted offline audit.
 *
 * Loads changed runtime modules in a Node VM with fake webapis. No network,
 * no SEF, no SOAP, no real channel call. NOT packed into the widget ZIP.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const FILES = {
    manager: 'js/runtime/control-manager.js',
    provider: 'js/runtime/native-read-provider.js',
    runtime: 'js/runtime/runtime.js',
    system: 'js/runtime/system-manager.js',
    device: 'js/runtime/device-data.js'
};
const SOURCE = {};
Object.keys(FILES).forEach(function (key) {
    SOURCE[key] = fs.readFileSync(path.join(ROOT, FILES[key]), 'utf8');
});

const OUTPUTS = [];

function check(name, pass, observed) {
    OUTPUTS.push({name: name, pass: !!pass, observed: observed});
}

function makeEnvironment(config) {
    const calls = [];
    const sandbox = {
        window: {Svyatogor: {Runtime: {}}, webapis: {tv: {}}},
        document: {visibilityState: 'visible'},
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

    Object.keys(FILES).forEach(function (key) {
        vm.runInContext(SOURCE[key], sandbox, {filename: FILES[key]});
    });

    const namespace = sandbox.window.Svyatogor.Runtime;
    namespace.APIRegistry = function () {
        this.detect = function () {};
        this.isAvailable = function (id) {
            return id === 'tv.info' || id === 'Widget';
        };
        this.getSummary = function () {
            return {available: ['Widget', 'tv.info'], entries: [{}, {}]};
        };
    };
    namespace.InputManager = function () {
        this.attach = function () {};
        this.detach = function () {};
        this.getCapabilities = function () { return {}; };
    };
    namespace.TVManager = function () {
        this.getCapabilities = function () { return {}; };
    };
    namespace.MediaManager = function () {
        this.getCapabilities = function () { return {}; };
    };

    const values = {
        getModel: 'UE32ES6307',
        getFirmware: 'FW-TEST',
        getCountry: 'RU',
        getTimeZone: '3',
        getLanguage: '0',
        getVersion: 'VER-TEST',
        getEpochTime: 1500000000,
        getDeviceID: 'DEVICE-TEST',
        getProduct: 'PRODUCT-TEST'
    };
    const info = {};
    Object.keys(values).forEach(function (method) {
        info[method] = function () {
            calls.push({api: 'tv.info', method: method});
            return values[method];
        };
    });
    sandbox.window.webapis.tv.info = info;
    sandbox.window.webapis.tv.channel = {
        getCurrentChannel: function (ok, fail) {
            calls.push({api: 'tv.channel', method: 'getCurrentChannel'});
            fail({name: 'API_ERROR', message: 'tuner unavailable'});
        },
        getCurrentProgram: function (ok, fail) {
            calls.push({api: 'tv.channel', method: 'getCurrentProgram', ok: typeof ok,
                fail: typeof fail});
        }
    };

    const runtime = new namespace.Runtime(Object.assign({
        appVersion: '1.9.2.3-native-integration',
        notifyWidgetReady: false,
        allowTVRead: false,
        allowTVControl: false
    }, config || {}));
    return {sandbox: sandbox, namespace: namespace, runtime: runtime, calls: calls};
}

function main() {
    const executable = [SOURCE.runtime, SOURCE.system, SOURCE.device, SOURCE.provider]
        .map(function (source) {
            return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        }).join('\n');
    const forbidden = ['SetVolume', 'SetMute', 'SendKeyCode', 'XMLHttpRequest',
        'Open(', 'Execute(', 'POST /run'];
    check('Changed runtime code contains no forbidden transport/control tokens',
        forbidden.every(function (token) { return executable.indexOf(token) === -1; }));

    const real = makeEnvironment({controlMock: false});
    real.runtime.start();
    check('Runtime creates NativeReadProvider without changing allowTVRead',
        !!real.runtime.nativeRead &&
        real.runtime.config.allowTVRead === false &&
        real.runtime.config.allowTVControl === false);

    const model = real.runtime.readNativeInfo('getModel');
    check('Runtime reads confirmed model via provider',
        model.available === true && model.status === 'SUCCESS' &&
        model.value === 'UE32ES6307', model);

    const native = real.runtime.system.getNativeInfo();
    check('SystemManager exposes confirmed system values',
        native.values.model.status === 'SUCCESS' &&
        native.values.firmware.status === 'SUCCESS' &&
        native.values.country.status === 'SUCCESS' &&
        native.values.timeZone.status === 'SUCCESS',
        {
            model: native.values.model.status,
            firmware: native.values.firmware.status,
            country: native.values.country.status,
            timeZone: native.values.timeZone.status
        });

    const device = real.namespace.DeviceData.collect(real.runtime, false);
    check('DeviceData uses Runtime native read path',
        device.model.available === true &&
        device.model.value === 'UE32ES6307' &&
        device.country.value === 'RU' &&
        device.timeZone.value === '3',
        {model: device.model.value, country: device.country.value,
            timeZone: device.timeZone.value});

    const channelDiagnostic = real.runtime.system.getChannelDiagnostics();
    const channelCallsAfterDiagnostic = real.calls.filter(function (call) {
        return call.api === 'tv.channel';
    }).length;
    check('Channel diagnostics report ERROR without re-running channel call',
        channelDiagnostic.status === 'ERROR' &&
        channelDiagnostic.apiPresent === true &&
        channelDiagnostic.methods.getCurrentChannel === 'function' &&
        channelCallsAfterDiagnostic === 0,
        channelDiagnostic);

    check('Channel signature matches documented success/error callbacks',
        channelDiagnostic.signature === 'getCurrentChannel(success, error)' &&
        channelDiagnostic.callbackContract === 'success(value), error(error)',
        {signature: channelDiagnostic.signature,
            callback: channelDiagnostic.callbackContract});

    const channelResult = real.runtime.nativeRead.getCurrentChannel();
    const channelOutcome = {};
    channelResult.then(function (data) { channelOutcome.data = data; },
        function (error) { channelOutcome.error = error; });
    check('Channel error callback origin is recorded as diagnostics',
        channelOutcome.error && channelOutcome.error.status === 'ERROR' &&
        channelOutcome.error.extra.origin === 'error-callback', channelOutcome.error);

    const mock = makeEnvironment({controlMock: true});
    mock.runtime.start();
    const mockInfo = mock.runtime.system.getNativeInfo();
    const mockDevice = mock.namespace.DeviceData.collect(mock.runtime, true);
    check('Mock Mode has no native provider and makes zero webapis calls',
        mock.runtime.nativeRead === null &&
        mock.runtime.readNativeInfo('getModel').available === false &&
        mockInfo.values.model.status === 'UNSUPPORTED' &&
        mockDevice.mock === true &&
        mock.calls.length === 0,
        {provider: mock.runtime.nativeRead, calls: mock.calls});

    const failed = OUTPUTS.filter(function (item) { return !item.pass; });
    console.log(JSON.stringify({
        suite: 'native-integration-audit',
        total: OUTPUTS.length,
        passed: OUTPUTS.length - failed.length,
        failed: failed,
        results: OUTPUTS
    }, null, 2));
    if (failed.length) { process.exitCode = 1; }
}

try {
    main();
} catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
}
