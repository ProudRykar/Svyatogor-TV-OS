/*
 * Svyatogor TV OS - ContentsMgr Stage 0 probe audit.
 *
 * Isolated Node VM checks. No TV widget, Samsung API, file or network is used.
 * Every Open/Execute call is recorded by a stub and compared with the exact
 * allow-list established by the REA research.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULE_PATH = path.join(PROJECT, 'js/runtime/contentsmgr-probe.js');
const source = fs.readFileSync(MODULE_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

let elements;
let openCalls;
let executeCalls;
let hasMethodCalls;
let registryGets;
let sef;

function makeSef() {
    return {
        Open: function () {
            openCalls.push(Array.prototype.slice.call(arguments));
            return true;
        },
        Execute: function () {
            executeCalls.push(Array.prototype.slice.call(arguments));
            if (executeCalls.length === 1) {
                return 3;
            }
            return 0;
        },
        HasMethod: function () {
            hasMethodCalls.push('HasMethod');
            return false;
        },
        SefClientHasMethod: function () {
            hasMethodCalls.push('SefClientHasMethod');
            throw new Error('SefClientHasMethod must not be called');
        },
        getAttribute: function (name) {
            return name === 'classid' ? 'clsid:SAMSUNG-INFOLINK-SEF' : '';
        }
    };
}

function makeContainer() {
    const element = {id: 'diag-contentsmgr-sef-container', attrs: {}};
    let markup = '';
    Object.defineProperty(element, 'innerHTML', {
        get: function () { return markup; },
        set: function (value) {
            markup = String(value);
            if (markup.indexOf('probeContentsMgrSef') !== -1) {
                sef = makeSef();
                elements.probeContentsMgrSef = sef;
            }
        }
    });
    element.getAttribute = function (name) { return element.attrs[name] || ''; };
    return element;
}

function load() {
    elements = {'diag-contentsmgr-sef-container': makeContainer()};
    openCalls = [];
    executeCalls = [];
    hasMethodCalls = [];
    registryGets = [];
    sef = null;

    const document = {
        getElementById: function (id) {
            return elements[id] || null;
        },
        createElement: function () {
            throw new Error('createElement must not be used by this probe');
        }
    };
    const runtimeStub = {
        registry: {
            get: function (name) {
                registryGets.push(name);
                return {available: true, note: 'VM stub, not a TV'};
            },
            getSEFObject: function () {
                return {Open: function () {}, Execute: function () {}};
            }
        }
    };

    const context = vm.createContext({
        window: {},
        document: document,
        JSON: JSON,
        Object: Object,
        String: String,
        Math: Math,
        console: console
    });
    vm.runInContext(source, context, {filename: 'contentsmgr-probe.js'});
    return {module: context.Svyatogor.Runtime.ContentsMgrProbe, runtime: runtimeStub};
}

const executeCommands = [];
const commandPattern = /Execute\(\s*["']([^"']+)["']/g;
let match;
while ((match = commandPattern.exec(source)) !== null) {
    executeCommands.push(match[1]);
}
check('Only GetDeviceListNum is ever passed to Execute',
    executeCommands.length > 0 && executeCommands.every(command => command === 'GetDeviceListNum'),
    executeCommands);

const forbidden = [
    'GetMountPath', 'GetDevicekey', 'GetPartitionNum', 'GetDeviceType', 'GetTotalSize',
    'CreateSynchronizer', 'AddSyncDevice', 'RemoveBrowserDevice', 'Start', 'Play',
    'Copy', 'Move', 'Delete', 'Remove', 'Write'
];
const forbiddenHits = forbidden.filter(command =>
    new RegExp('Execute\\(\\s*["\']' + command + '["\']').test(source));
check('No write, playback, enumeration or unknown command is passed to Execute',
    forbiddenHits.length === 0, forbiddenHits);
check('No direct document.write, XMLHttpRequest or sendKey path exists',
    source.indexOf('document.write') === -1 && source.indexOf('XMLHttpRequest') === -1 &&
    source.indexOf('sendKey') === -1, {});

let session = load();
session.module.reset(false);
check('Six probes are listed and none runs on load',
    session.module.getTestCount() === 6 &&
    session.module.getTests().every(row => row.status === 'NOT RUN') &&
    openCalls.length === 0 && executeCalls.length === 0 && registryGets.length === 0 &&
    !elements.probeContentsMgrSef,
    {count: session.module.getTestCount(),
     statuses: session.module.getTests().map(row => row.status),
     openCalls, executeCalls, registryGets, object: !!elements.probeContentsMgrSef});

session.module.reset(true);
for (let i = 0; i < 6; i += 1) {
    session.module.run(i, true, null, session.runtime);
}
check('Mock Mode never creates an object, opens a plugin or calls Execute',
    session.module.getTests().every(row => row.status === 'MOCK · NOT EXECUTED') &&
    !elements.probeContentsMgrSef && openCalls.length === 0 &&
    executeCalls.length === 0 && hasMethodCalls.length === 0 && registryGets.length === 0,
    {statuses: session.module.getTests().map(row => row.status),
     object: !!elements.probeContentsMgrSef, openCalls, executeCalls,
     hasMethodCalls, registryGets});

session = load();
session.module.reset(false);
session.module.run(0, false, null, session.runtime);
check('SEF host row only reads the registry and reports types',
    session.module.getTests()[0].status === 'SEF HOST REPORTED · NOTHING OPENED' &&
    registryGets.join(',') === 'sef' && openCalls.length === 0 &&
    executeCalls.length === 0,
    {status: session.module.getTests()[0].status, registryGets, openCalls, executeCalls});

session.module.run(2, false);
session.module.run(4, false);
check('Open and Execute rows are blocked before object creation and Open',
    session.module.getTests()[2].status === 'BLOCKED · OBJECT NOT CREATED' &&
    session.module.getTests()[4].status === 'BLOCKED · OBJECT NOT CREATED' &&
    openCalls.length === 0 && executeCalls.length === 0,
    {statuses: [session.module.getTests()[2].status, session.module.getTests()[4].status],
     openCalls, executeCalls});

session.module.run(1, false);
check('Object creation inserts one dedicated SEF OBJECT and opens nothing',
    session.module.getTests()[1].status === 'OBJECT CREATED · NOTHING OPENED' &&
    !!elements.probeContentsMgrSef && openCalls.length === 0 && executeCalls.length === 0,
    {status: session.module.getTests()[1].status,
     object: !!elements.probeContentsMgrSef, openCalls, executeCalls});

session.module.run(3, false);
check('Method surface row uses typeof only and never calls internal HasMethod hooks',
    session.module.getTests()[3].status === 'METHOD TYPES REPORTED · NO METHOD CALLED' &&
    hasMethodCalls.length === 0 && openCalls.length === 0 && executeCalls.length === 0,
    {status: session.module.getTests()[3].status, hasMethodCalls, openCalls, executeCalls});

session.module.run(2, false);
check('Open uses the exact core.js argument triple before any Execute',
    session.module.getTests()[2].status === 'OPEN RETURNED · NO EXCEPTION' &&
    openCalls.length === 1 && openCalls[0].length === 3 &&
    openCalls[0][0] === 'ContentsMgr' && openCalls[0][1] === '1.000' &&
    openCalls[0][2] === 'ContentsMgr' && executeCalls.length === 0,
    {status: session.module.getTests()[2].status, openCalls, executeCalls});

session.module.run(4, false);
check('GetDeviceListNum is called with one command argument and no params',
    session.module.getTests()[4].status === 'DEVICE COUNT RETURNED' &&
    executeCalls.length === 1 && executeCalls[0].length === 1 &&
    executeCalls[0][0] === 'GetDeviceListNum',
    {status: session.module.getTests()[4].status, executeCalls});

session.module.run(5, false);
check('GetMountPath stays blocked and makes no Execute call',
    session.module.getTests()[5].status === 'BLOCKED · NO VALID IDS' &&
    executeCalls.length === 1,
    {status: session.module.getTests()[5].status, executeCalls});

session = load();
session.module.reset(false);
session.module.run(1, false);
sef.Open = function () { throw new Error('OPEN_DENIED_STUB'); };
session.module.run(2, false);
check('Open exceptions are reported with name, message and stack',
    session.module.getTests()[2].status === 'OPEN FAILED' &&
    session.module.getTests()[2].details.indexOf('OPEN_DENIED_STUB') !== -1 &&
    session.module.getTests()[2].details.indexOf('stack:') !== -1,
    {status: session.module.getTests()[2].status,
     details: session.module.getTests()[2].details});

session = load();
session.module.reset(false);
session.module.run(1, false);
session.module.run(2, false);
sef.Execute = function () { throw new Error('EXECUTE_DENIED_STUB'); };
session.module.run(4, false);
check('Execute exceptions are reported and no count is claimed',
    session.module.getTests()[4].status === 'EXECUTE FAILED' &&
    session.module.getTests()[4].details.indexOf('EXECUTE_DENIED_STUB') !== -1,
    {status: session.module.getTests()[4].status,
     details: session.module.getTests()[4].details});

const passed = results.filter(result => result.pass).length;
console.log(JSON.stringify({suite: 'contentsmgr-probe-audit', passed, total: results.length,
    failures: results.filter(result => !result.pass)}, null, 2));
if (passed !== results.length) {
    process.exit(1);
}
