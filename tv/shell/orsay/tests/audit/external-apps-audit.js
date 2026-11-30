/*
 * Svyatogor TV OS - External Apps research audit.
 *
 * Isolated Node VM checks. No real widget or TV API is contacted.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROVIDER_PATH = path.join(PROJECT, 'js/runtime/external-apps-provider.js');
const CONTROLLER_PATH = path.join(PROJECT, 'js/external-apps.js');
const providerSource = fs.readFileSync(PROVIDER_PATH, 'utf8');
const controllerSource = fs.readFileSync(CONTROLLER_PATH, 'utf8');
const stripBlockComments = text => text.replace(/\/\*[\s\S]*?\*\//g, '');
const providerCode = stripBlockComments(providerSource);
const controllerCode = stripBlockComments(controllerSource);
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function loadProvider(sandbox) {
    const context = vm.createContext(Object.assign({
        window: {},
        JSON: JSON,
        Object: Object,
        String: String,
        console: console
    }, sandbox || {}));
    vm.runInContext(providerSource, context, {filename: 'external-apps-provider.js'});
    return context.Svyatogor.Runtime.ExternalAppsProvider;
}

// 1. Static safety.
const forbidden = [
    '.runSearchWidget(',
    'fetch(',
    'WebSocket',
    'sendWidgetEvent',
    'Open(',
    'Execute(',
    'POST /run',
    '.open("POST"',
    '.open("post"',
    'SOAP Set',
    'sendKey('
];
const staticHits = forbidden.filter(token => providerCode.indexOf(token) !== -1 ||
    controllerCode.indexOf(token) !== -1);
check('Research code contains no launch/network/SEF/Legacy/SOAP implementation',
    staticHits.length === 0, staticHits);

// 2. Missing Common API.
let provider = loadProvider({Common: undefined});
let result = provider.inspect(false);
check('Missing Common.API.Widget is reported UNSUPPORTED',
    result.widgetObjectAvailable === false &&
    result.methods.runSearchWidget.status === 'UNSUPPORTED' &&
    result.methods.getChannelWidgetListPath.status === 'UNSUPPORTED' &&
    result.methods.getSearchWidgetListPath.status === 'UNSUPPORTED',
    {
        widget: result.widgetObjectAvailable,
        methods: Object.keys(result.methods).map(k => result.methods[k].status)
    });

// 3. Read-only method inspection with a fake Widget.
let runCallCount = 0;
let pathCalls = [];
let launchArgs = [];
const FakeWidget = function () {};
FakeWidget.prototype.runSearchWidget = function (appId, extraInfo) {
    runCallCount += 1;
    launchArgs.push([appId, extraInfo]);
};
FakeWidget.prototype.getChannelWidgetListPath = function () {
    pathCalls.push('channel');
    return 'file://localhost/mtd_down/common/WidgetMgr/channelWidgetList.xml';
};
FakeWidget.prototype.getSearchWidgetListPath = function () {
    pathCalls.push('search');
    return '';
};
provider = loadProvider({Common: {API: {Widget: FakeWidget}}});
result = provider.inspect(false);
check('Present methods are detected',
    result.methods.runSearchWidget.status === 'SUCCESS' &&
    result.methods.getChannelWidgetListPath.status === 'SUCCESS' &&
    result.methods.getSearchWidgetListPath.status === 'SUCCESS',
    Object.keys(result.methods).map(k => result.methods[k].status));
check('Path methods are read safely',
    result.paths.getChannelWidgetListPath.status === 'SUCCESS' &&
    result.paths.getSearchWidgetListPath.status === 'EMPTY_RESULT' &&
    pathCalls.join(',') === 'channel,search',
    {channel: result.paths.getChannelWidgetListPath, search: result.paths.getSearchWidgetListPath});
check('runSearchWidget() is never invoked during inspection',
    runCallCount === 0 && result.paths.runSearchWidget.status === 'NOT_CALLED',
    {runCallCount, status: result.paths.runSearchWidget.status});

// 4. Constructor error is contained.
const ThrowingWidget = function () { throw new Error('constructor failed'); };
provider = loadProvider({Common: {API: {Widget: ThrowingWidget}}});
result = provider.inspect(false);
check('Widget constructor failure is reported as ERROR',
    result.methods.runSearchWidget.status === 'ERROR' &&
    result.note.indexOf('constructor failed') !== -1,
    {status: result.methods.runSearchWidget.status, note: result.note});

// 5. Mock Mode never touches Common.
let commonTouched = false;
const TouchedWidget = function () { commonTouched = true; };
provider = loadProvider({Common: {API: {Widget: TouchedWidget}}});
result = provider.inspect(true);
check('Mock Mode reports NOT_PROBED without touching Common',
    commonTouched === false &&
    result.methods.runSearchWidget.status === 'NOT_PROBED' &&
    result.methods.getSearchWidgetListPath.status === 'NOT_PROBED',
    {commonTouched, status: result.methods.runSearchWidget.status});

// 6. Preparation is descriptive only.
provider = loadProvider({Common: undefined});
const prepared = provider.prepareLaunch('browser-example');
check('prepareLaunch() returns exact call without executing it',
    prepared.status === 'REQUIRES_MANUAL_APPROVAL' &&
    prepared.call === 'new Common.API.Widget().runSearchWidget("29_fullbrowser", "http://www.google.com");' &&
    prepared.launchCallCount === 0,
    prepared.call);
check('Unknown scenario is rejected',
    provider.prepareLaunch('unknown').status === 'ERROR',
    provider.prepareLaunch('unknown'));

const launchables = provider.getLaunchables();
check('Only the device-confirmed app is exposed as a launchable card',
    launchables.length === 1 &&
        launchables[0].id === 'browser-example' &&
        launchables[0].name === 'Samsung Full Browser' &&
        launchables[0].appId === '29_fullbrowser',
    launchables);
const requiredFields = ['id', 'name', 'description', 'appId', 'launchable',
    'confirmedOnDevice', 'launchMethod', 'status', 'source'];
check('Application records contain every required launcher field',
    launchables.every(app => requiredFields.every(field =>
        Object.prototype.hasOwnProperty.call(app, field))),
    launchables[0]);
check('getApplications() returns only device-confirmed records',
    provider.getApplications().length === 1 &&
        provider.getApplications()[0].confirmedOnDevice === true &&
        provider.getApplications()[0].launchable === true,
    provider.getApplications());
const availabilityProvider = loadProvider({Common: {API: {Widget: FakeWidget}}});
check('Availability check is read-only and Mock Mode stays unavailable',
    availabilityProvider.getAvailability('browser-example', false).status === 'READY' &&
        availabilityProvider.getAvailability('browser-example', true).status === 'MOCK · NO CALL' &&
        runCallCount === 0,
    {
        real: availabilityProvider.getAvailability('browser-example', false),
        mock: availabilityProvider.getAvailability('browser-example', true)
    });

// 7. Guarded launch: confirmation and Mock Mode gate the state-changing call.
const launchProvider = loadProvider({Common: {API: {Widget: FakeWidget}}});
const beforeUnconfirmed = runCallCount;
launchProvider.SCENARIOS.push({
    id: 'unconfirmed-test',
    name: 'Unconfirmed test app',
    description: 'Test-only unconfirmed record',
    appId: 'never-launched',
    launchable: false,
    confirmedOnDevice: false,
    launchMethod: '',
    status: 'UNCONFIRMED',
    source: 'test fixture'
});
const unconfirmed = launchProvider.launch('unconfirmed-test',
    {confirmed: true, mockMode: false});
launchProvider.SCENARIOS.pop();
check('Unconfirmed application is blocked before any Widget call',
    unconfirmed.status === 'BLOCKED' && unconfirmed.reason === 'UNCONFIRMED_APP' &&
        unconfirmed.called === false && runCallCount === beforeUnconfirmed,
    unconfirmed);
let guarded = launchProvider.launch('browser-example', {confirmed: false, mockMode: false});
check('Launch without confirmation is blocked',
    guarded.status === 'BLOCKED' && guarded.reason === 'CONFIRMATION_REQUIRED' &&
        guarded.called === false && runCallCount === 0,
    guarded);
guarded = launchProvider.launch('browser-example', {confirmed: true, mockMode: true});
check('Launch in Mock Mode is blocked even when confirmed',
    guarded.status === 'BLOCKED' && guarded.reason === 'MOCK_MODE' &&
        guarded.called === false && runCallCount === 0,
    guarded);

const NoLaunchWidget = function () {};
provider = loadProvider({Common: {API: {Widget: NoLaunchWidget}}});
guarded = provider.launch('browser-example', {confirmed: true, mockMode: false});
check('Missing runSearchWidget is reported UNSUPPORTED without a call',
    guarded.status === 'UNSUPPORTED' && guarded.reason === 'METHOD_ABSENT' &&
        guarded.called === false,
    guarded);

guarded = launchProvider.launch('browser-example', {confirmed: true, mockMode: false});
check('Confirmed launch calls the method once with exact arguments',
    guarded.status === 'CALL_ACCEPTED' && guarded.called === true &&
        runCallCount === 1 &&
        launchArgs.length === 1 &&
        launchArgs[0][0] === '29_fullbrowser' &&
        launchArgs[0][1] === 'http://www.google.com',
    {guarded, runCallCount, launchArgs});

const passed = results.filter(r => r.pass).length;
console.log(JSON.stringify({
    suite: 'external-apps-audit',
    total: results.length,
    passed,
    failed: results.filter(r => !r.pass),
    results
}, null, 2));
if (passed !== results.length) process.exitCode = 1;
