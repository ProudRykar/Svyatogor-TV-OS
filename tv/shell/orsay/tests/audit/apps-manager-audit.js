/*
 * Svyatogor TV OS - Apps Manager targeted offline audit.
 *
 * Loads apps-manager.js and runtime.js in a Node VM. No network, no SEF and
 * no application launch is performed. NOT packed into the widget ZIP.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const APPS_SOURCE = fs.readFileSync(
    path.join(ROOT, 'js', 'runtime', 'apps-manager.js'), 'utf8');
const RUNTIME_SOURCE = fs.readFileSync(
    path.join(ROOT, 'js', 'runtime', 'runtime.js'), 'utf8');

const OUTPUTS = [];

function check(name, pass, observed) {
    OUTPUTS.push({name: name, pass: !!pass, observed: observed});
}

function makeEnvironment(config) {
    const sandbox = {
        window: {Svyatogor: {Runtime: {}}},
        document: {visibilityState: 'visible'},
        Date: Date,
        Math: Math,
        Number: Number,
        String: String,
        RegExp: RegExp,
        XMLHttpRequest: function () {
            sandbox.__networkCalls += 1;
            throw new Error('network disabled');
        }
    };
    sandbox.__networkCalls = 0;
    sandbox.window.XMLHttpRequest = sandbox.XMLHttpRequest;
    vm.createContext(sandbox);
    vm.runInContext(APPS_SOURCE, sandbox, {filename: 'apps-manager.js'});
    vm.runInContext(RUNTIME_SOURCE, sandbox, {filename: 'runtime.js'});

    const namespace = sandbox.window.Svyatogor.Runtime;
    namespace.APIRegistry = function () {
        this.detect = function () {};
        this.isAvailable = function (id) { return id === 'Widget' || id === 'TVKeyValue'; };
        this.getSummary = function () { return {available: ['Widget'], entries: [{}]}; };
    };
    namespace.InputManager = function () {
        this.attach = function () {};
        this.detach = function () {};
        this.getCapabilities = function () { return {}; };
    };
    namespace.TVManager = function () { this.getCapabilities = function () { return {}; }; };
    namespace.SystemManager = function () { this.getCapabilities = function () { return {}; }; };
    namespace.MediaManager = function () { this.getCapabilities = function () { return {}; }; };
    namespace.ControlManager = function () {
        this.getState = function () { return {}; };
    };

    const runtime = new namespace.Runtime(Object.assign({
        appVersion: '1.9.3.0-apps-manager',
        controlMock: false
    }, config || {}));
    return {sandbox: sandbox, namespace: namespace, runtime: runtime};
}

function main() {
    const executable = APPS_SOURCE
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
    const forbidden = ['XMLHttpRequest', 'SetVolume', 'SetMute', 'SendKeyCode',
        'Open(', 'Execute(', 'POST /run'];
    const found = forbidden.filter(function (token) {
        return executable.indexOf(token) !== -1;
    });
    check('Apps runtime code has no network, SEF, DIAL or launch implementation',
        found.length === 0, found);

    check('Runtime creates AppsManager module',
        !!(makeEnvironment({}).runtime.start().apps));

    const env = makeEnvironment({controlMock: false});
    env.runtime.start();
    const catalog = env.runtime.apps.getCatalog();
    check('Catalog is explicitly UNSUPPORTED with empty app list',
        catalog.status === 'UNSUPPORTED' && catalog.ok === false &&
        catalog.apps.length === 0 && catalog.error === '',
        {status: catalog.status, count: catalog.apps.length});

    check('No metadata is fabricated',
        Object.keys(catalog.metadata).every(function (key) {
            return catalog.metadata[key] === false;
        }), catalog.metadata);

    check('Launch is reported as UNSUPPORTED',
        catalog.launch.status === 'UNSUPPORTED' &&
        /No documented/.test(catalog.launch.reason), catalog.launch);

    const launch = env.runtime.apps.launch('any-widget');
    check('launch() never changes state and reports UNSUPPORTED',
        launch.ok === false && launch.status === 'UNSUPPORTED' &&
        launch.stateChanged === false && launch.appId === 'any-widget', launch);
    check('Launch attempt is counted only after explicit call',
        env.runtime.apps.launchAttempts === 1, env.runtime.apps.launchAttempts);

    const candidates = {};
    catalog.candidates.forEach(function (item) { candidates[item.api] = item; });
    check('Widget lifecycle and TVKeyValue are device-confirmed',
        candidates['Common.API.Widget'].deviceStatus === 'CONFIRMED_ON_DEVICE' &&
        candidates['Common.API.TVKeyValue'].deviceStatus === 'CONFIRMED_ON_DEVICE');
    check('Tizen Application API is marked not applicable',
        candidates['Tizen Application API'].deviceStatus ===
            'NOT_APPLICABLE_TO_ORSAY_2012');
    check('SEF AppCommon requires approval and is not used',
        candidates['SEF AppCommon / Application plugin'].note.indexOf('SEF approval') !== -1);

    check('No network request was created',
        env.sandbox.__networkCalls === 0, env.sandbox.__networkCalls);

    const mock = makeEnvironment({controlMock: true});
    mock.runtime.start();
    const mockCatalog = mock.runtime.apps.getCatalog();
    const mockLaunch = mock.runtime.apps.launch('mock-app');
    check('Mock Mode catalog and launch stay UNSUPPORTED with no network',
        mockCatalog.status === 'UNSUPPORTED' &&
        mockCatalog.apps.length === 0 &&
        mockLaunch.status === 'UNSUPPORTED' &&
        mockLaunch.stateChanged === false &&
        mock.sandbox.__networkCalls === 0,
        {catalog: mockCatalog.status, network: mock.sandbox.__networkCalls});

    const failed = OUTPUTS.filter(function (item) { return !item.pass; });
    console.log(JSON.stringify({
        suite: 'apps-manager-audit',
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
