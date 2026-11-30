/*
 * Svyatogor TV OS - Application Runtime targeted offline audit.
 *
 * Loads the registry, lifecycle manager, built-in descriptors and Runtime in a
 * Node VM. No browser, TV API, network request or external widget is used.
 * NOT packed into the widget ZIP.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const FILES = [
    'js/runtime/application-registry.js',
    'js/runtime/application-runtime.js',
    'js/runtime/svyatogor-apps.js',
    'js/runtime/runtime.js'
];
const SOURCES = {};
FILES.forEach(function (file) {
    SOURCES[file] = fs.readFileSync(path.join(ROOT, file), 'utf8');
});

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
        Object: Object,
        JSON: JSON,
        XMLHttpRequest: function () {
            sandbox.__networkCalls += 1;
            throw new Error('network disabled');
        }
    };
    sandbox.__networkCalls = 0;
    sandbox.window.XMLHttpRequest = sandbox.XMLHttpRequest;
    vm.createContext(sandbox);
    FILES.forEach(function (file) {
        vm.runInContext(SOURCES[file], sandbox, {filename: file});
    });

    const namespace = sandbox.window.Svyatogor.Runtime;
    namespace.APIRegistry = function () {
        this.detect = function () {};
        this.isAvailable = function () { return false; };
        this.getSummary = function () { return {available: [], entries: []}; };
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
    namespace.AppsManager = function () {
        this.getCapabilities = function () { return {}; };
    };

    const runtime = new namespace.Runtime(Object.assign({
        appVersion: '1.9.4.0-application-runtime',
        controlMock: true,
        allowTVRead: false,
        allowTVControl: false,
        probeSEF: false
    }, config || {}));
    return {sandbox: sandbox, namespace: namespace, runtime: runtime};
}

function makeCounters() {
    return {
        launch: 0,
        activate: 0,
        deactivate: 0,
        close: 0,
        errors: []
    };
}

function makeTestApp(id, counters, options) {
    const settings = options || {};
    return {
        id: id,
        name: id + ' test app',
        description: 'Local lifecycle test application',
        icon: 'icon-' + id,
        version: '1.0',
        entry: 'test://' + id,
        metadata: {source: 'audit', sourceId: id},
        onLaunch: function (context) {
            counters.launch += 1;
            if (settings.failLaunch) {
                throw new Error('launch exploded in ' + id);
            }
            if (!context || !context.app || context.app.id !== id) {
                counters.errors.push('bad launch context');
            }
        },
        onActivate: function (context) {
            counters.activate += 1;
            if (settings.failActivate) {
                return {ok: false, error: 'activate rejected'};
            }
            if (!context || context.runtime === undefined ||
                    context.reason !== 'switch' && context.reason !== 'launch') {
                counters.errors.push('bad activate context');
            }
        },
        onDeactivate: function (context) {
            counters.deactivate += 1;
            if (!context || !context.nextAppId) {
                counters.errors.push('bad deactivate context');
            }
        },
        onClose: function (context) {
            counters.close += 1;
            if (!context || !context.reason) {
                counters.errors.push('bad close context');
            }
        }
    };
}

function main() {
    const executable = [
        SOURCES['js/runtime/application-registry.js'],
        SOURCES['js/runtime/application-runtime.js'],
        SOURCES['js/runtime/svyatogor-apps.js']
    ].join('\n')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
    const forbidden = ['XMLHttpRequest', 'SetVolume', 'SetMute', 'SendKeyCode',
        'Open(', 'Execute(', 'POST /run', 'iframe'];
    const found = forbidden.filter(function (token) {
        return executable.indexOf(token) !== -1;
    });
    check('Application runtime source contains no TV/network/SEF/iframe implementation',
        found.length === 0, found);

    const env = makeEnvironment();
    env.runtime.start();
    const appRuntime = env.runtime.application;

    check('Runtime creates protected registry and application manager',
        !!env.runtime.applicationRegistry && !!appRuntime &&
        !!env.runtime.applicationRegistry._apps &&
        Object.getPrototypeOf(env.runtime.applicationRegistry._apps) === null);

    check('Built-in applications are registered from existing screens',
        env.runtime.applicationRegistry.count() === 6 &&
        ['home', 'system', 'diagnostics', 'vk-music', 'usb-music', 'music-player'].every(function (id) {
            return env.runtime.applicationRegistry.has(id);
        }), env.runtime.applicationRegistry.getDiagnostics().ids);

    check('Application metadata contains real descriptor values',
        (function () {
            const home = env.runtime.applicationRegistry.get('home');
            const diag = env.runtime.applicationRegistry.get('diagnostics');
            return home.entry === 'index.html' &&
                home.metadata.source === 'js/main.js' &&
                diag.entry === 'diagnostics.html' &&
                diag.metadata.controller === 'Diagnostics';
        })());

    const registry = env.namespace.ApplicationRegistry;
    const standalone = new registry();
    const first = standalone.register({id: 'home', name: 'first'});
    const duplicate = standalone.register({id: 'home', name: 'dup'});
    const reserved = standalone.register({id: 'constructor', name: 'bad'});
    const pollutedMeta = JSON.parse('{"__proto__":{"polluted":true},"safe":1}');
    const safeApp = standalone.register({id: 'safe', name: 'Safe', metadata: pollutedMeta});
    check('Duplicate and reserved IDs are rejected',
        first.ok && duplicate.status === 'DUPLICATE_ID' &&
        reserved.status === 'INVALID_ID' &&
        standalone.count() === 2,
        {duplicate: duplicate.status, reserved: reserved.status});
    check('Metadata cannot pollute Object.prototype',
        safeApp.ok &&
        standalone.get('safe').metadata.safe === 1 &&
        typeof ({}).polluted === 'undefined' &&
        !Object.prototype.hasOwnProperty.call(standalone.get('safe').metadata, '__proto__'),
        {safe: standalone.get('safe'), polluted: ({}).polluted});

    const events = [];
    const eventNames = ['app:register', 'app:state', 'app:launch', 'app:activate',
        'app:deactivate', 'app:close', 'app:switch', 'app:error', 'app:launch-rejected'];
    eventNames.forEach(function (name) {
        env.runtime.on(name, function (data, record) {
            events.push({name: record.name, data: data});
        });
    });

    const countersA = makeCounters();
    const countersB = makeCounters();
    const countersFail = makeCounters();
    appRuntime.register(makeTestApp('appA', countersA));
    appRuntime.register(makeTestApp('appB', countersB));
    appRuntime.register(makeTestApp('appFail', countersFail, {failLaunch: true}));

    check('Registration publishes app:register on Runtime event bus',
        events.filter(function (event) { return event.name === 'app:register'; }).length === 3,
        events.filter(function (event) { return event.name === 'app:register'; }).length);

    const launchA = appRuntime.launch('appA', {source: 'audit'});
    const repeatA = appRuntime.launch('appA');
    check('launch() starts application and passes context to onLaunch/onActivate',
        launchA.ok && launchA.status === 'RUNNING' &&
        appRuntime.getState('appA') === 'RUNNING' &&
        appRuntime.getActive().id === 'appA' &&
        countersA.launch === 1 && countersA.activate === 1 &&
        countersA.errors.length === 0, launchA);
    check('Repeated launch is rejected without calling hooks again',
        !repeatA.ok && repeatA.status === 'ALREADY_RUNNING' &&
        countersA.launch === 1 &&
        events.some(function (event) { return event.name === 'app:launch-rejected'; }),
        repeatA);

    const switchB = appRuntime.switchTo('appB', {source: 'audit-switch'});
    check('switchTo() changes active application and emits lifecycle events',
        switchB.ok && switchB.status === 'SWITCHED' &&
        appRuntime.getActive().id === 'appB' &&
        appRuntime.getState('appA') === 'RUNNING' &&
        countersA.deactivate === 1 && countersB.launch === 1 &&
        countersB.activate === 1 &&
        events.some(function (event) { return event.name === 'app:deactivate'; }) &&
        events.some(function (event) { return event.name === 'app:switch'; }),
        switchB);

    const closeB = appRuntime.close('appB', {source: 'audit-close'});
    check('close() stops application and clears active tracking',
        closeB.ok && closeB.status === 'STOPPED' &&
        appRuntime.getState('appB') === 'STOPPED' &&
        appRuntime.getActive() === null &&
        countersB.close === 1, closeB);

    const failLaunch = appRuntime.launch('appFail');
    appRuntime.close('appA');
    const afterFail = appRuntime.launch('appA');
    check('Failing hook is isolated and application enters ERROR',
        !failLaunch.ok && failLaunch.status === 'ERROR' &&
        appRuntime.getState('appFail') === 'ERROR' &&
        events.some(function (event) { return event.name === 'app:error'; }) &&
        env.runtime.getLog('error').length > 0, failLaunch);
    check('Runtime continues working after an application error',
        afterFail.ok && afterFail.status === 'RUNNING' &&
        appRuntime.getActive().id === 'appA', afterFail);

    const lifecycleNames = appRuntime.getEvents().map(function (event) {
        return event.name;
    });
    check('Lifecycle events are published through the single Runtime event bus',
        lifecycleNames.indexOf('app:state') !== -1 &&
        lifecycleNames.indexOf('app:launch') !== -1 &&
        lifecycleNames.indexOf('app:activate') !== -1 &&
        lifecycleNames.indexOf('app:deactivate') !== -1 &&
        lifecycleNames.indexOf('app:close') !== -1 &&
        lifecycleNames.indexOf('app:error') !== -1 &&
        env.runtime.eventHistory.some(function (event) {
            return event.name.indexOf('app:') === 0;
        }));

    const unregisterRunning = appRuntime.unregister('appA');
    check('Running application cannot be unregistered',
        !unregisterRunning.ok && unregisterRunning.status === 'APP_ACTIVE',
        unregisterRunning);

    check('No network request was created',
        env.sandbox.__networkCalls === 0, env.sandbox.__networkCalls);

    const mock = makeEnvironment({controlMock: true});
    mock.runtime.start();
    check('Mock Mode registers apps locally without real TV APIs or network',
        mock.runtime.config.controlMock === true &&
        mock.runtime.config.allowTVRead === false &&
        mock.runtime.config.allowTVControl === false &&
        mock.runtime.application.getCapabilities().registered === 6 &&
        mock.runtime.nativeRead === null &&
        mock.sandbox.__networkCalls === 0,
        {registered: mock.runtime.application.getCapabilities().registered,
         network: mock.sandbox.__networkCalls});

    const failed = OUTPUTS.filter(function (item) { return !item.pass; });
    console.log(JSON.stringify({
        suite: 'application-runtime-audit',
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
