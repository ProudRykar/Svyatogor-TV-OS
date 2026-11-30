/*
 * Svyatogor TV OS - Widget Manager diagnostics audit.
 *
 * Isolated Node VM checks. No real widget, TV API, file or network is used.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULE_PATH = path.join(PROJECT, 'js/runtime/widget-manager-diagnostics.js');
const source = fs.readFileSync(MODULE_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function load(sandbox) {
    const context = vm.createContext(Object.assign({
        window: {},
        JSON: JSON,
        Object: Object,
        String: String,
        Math: Math,
        console: console
    }, sandbox || {}));
    vm.runInContext(source, context, {filename: 'widget-manager-diagnostics.js'});
    return context.Svyatogor.Runtime.WidgetManagerDiagnostics;
}

const staticForbidden = [
    '.runSearchWidget(',
    '.open("POST"',
    ".open('POST'",
    'fetch(',
    'WebSocket',
    'sendKey(',
    '.Open(',
    '.Execute(',
    'SetMainTVSource'
];
const staticHits = staticForbidden.filter(token => source.indexOf(token) !== -1);
check('No launch, POST, SEF, Legacy key or SOAP control call in module',
    staticHits.length === 0, staticHits);

let touched = {common: 0, fs: 0, xhr: 0};
let pathCalls = [];
let launchCalls = [];
let xhrCalls = [];
let openCalls = [];
let readCalls = [];

function FakeWidget() { touched.common += 1; }
FakeWidget.prototype.runSearchWidget = function () { launchCalls.push(arguments); };
FakeWidget.prototype.getSearchWidgetListPath = function () {
    pathCalls.push('search');
    return 'file://localhost/mtd_down/common/WidgetMgr/searchWidgetList.xml';
};
FakeWidget.prototype.getChannelWidgetListPath = function () {
    pathCalls.push('channel');
    return 'file://localhost/mtd_down/common/WidgetMgr/channelWidgetList.xml';
};
FakeWidget.prototype.sendReadyEvent = function () {};
FakeWidget.prototype.sendExitEvent = function () {};
FakeWidget.prototype.sendReturnEvent = function () {};
FakeWidget.prototype.blockNavigation = function () {};
FakeWidget.prototype.putInnerHTML = function () {};

function FakeFileSystem() { touched.fs += 1; }
FakeFileSystem.prototype.openFile = function (filePath, mode) {
    openCalls.push([filePath, mode]);
    return {
        readAll: function () { readCalls.push('readAll'); return '<widget>config</widget>'; },
        readLine: function () { readCalls.push('readLine'); return 'line'; },
        close: function () {}
    };
};
FakeFileSystem.prototype.openCommonFile = function () { throw new Error('openCommonFile must not be used'); };
FakeFileSystem.prototype.readDir = function () { throw new Error('readDir must not be used'); };

function FakeXMLHttpRequest() { touched.xhr += 1; this.readyState = 0; this.status = 0; this.responseText = ''; }
FakeXMLHttpRequest.prototype.open = function (method, url, async) {
    xhrCalls.push({method, url, async});
};
FakeXMLHttpRequest.prototype.send = function (payload) {
    this.readyState = 4;
    this.status = 200;
    this.responseText = '<list><UpdateInfo><widget id="TEST"/></UpdateInfo></list>';
    if (typeof this.onreadystatechange === 'function') {
        this.onreadystatechange();
    }
    return payload;
};

function sandbox() {
    touched = {common: 0, fs: 0, xhr: 0};
    pathCalls = [];
    launchCalls = [];
    xhrCalls = [];
    openCalls = [];
    readCalls = [];
    return {
        Common: {API: {Widget: FakeWidget}},
        FileSystem: FakeFileSystem,
        XMLHttpRequest: FakeXMLHttpRequest,
        curWidget: {id: 'svyatogor-test'}
    };
}

let module = load(sandbox());
module.reset(false);
let rows = module.getTests();
check('Eight probes are listed and none runs on load',
    rows.length === 8 && rows.every(row => row.status === 'NOT RUN') &&
    touched.common === 0 && touched.fs === 0 && touched.xhr === 0,
    {count: rows.length, statuses: rows.map(row => row.status), touched});

module.reset(true);
module.run(0, true);
module.run(3, true);
module.run(7, true);
rows = module.getTests();
check('Mock Mode never constructs a TV object, file object or XHR',
    touched.common === 0 && touched.fs === 0 && touched.xhr === 0 &&
    rows[0].status === 'MOCK · NOT EXECUTED' && rows[3].status === 'MOCK · NOT EXECUTED' &&
    rows[7].status === 'MOCK · NOT EXECUTED',
    {touched, statuses: [rows[0].status, rows[3].status, rows[7].status]});

module = load(sandbox());
module.reset(false);
module.run(0, false);
check('API shape probe uses typeof only and never calls runSearchWidget',
    launchCalls.length === 0 && pathCalls.length === 0 &&
    module.getTests()[0].status === 'METHODS REPORTED · NO METHOD CALLED',
    {launchCalls: launchCalls.length, pathCalls, status: module.getTests()[0].status});

module.reset(false);
module.run(3, false);
check('Text preview is blocked until a path is captured by ENTER',
    xhrCalls.length === 0 && module.getTests()[3].status === 'BLOCKED · PATH NOT CAPTURED',
    {xhrCalls, status: module.getTests()[3].status});

module.run(1, false);
module.run(2, false);
check('Path getters are called only from their own ENTER rows',
    pathCalls.join(',') === 'search,channel' && launchCalls.length === 0,
    {pathCalls, launchCalls: launchCalls.length});

module.run(3, false);
module.run(4, false);
check('Both list previews use GET only and never parse IDs as inventory',
    xhrCalls.length === 2 && xhrCalls.every(call => call.method === 'GET') &&
    module.getTests()[3].status === 'TEXT RECEIVED · NOT AN INVENTORY CLAIM' &&
    module.getTests()[4].status === 'TEXT RECEIVED · NOT AN INVENTORY CLAIM',
    {xhrCalls, statuses: [module.getTests()[3].status, module.getTests()[4].status]});

module.run(5, false);
check('File API presence probe constructs no file object and opens nothing',
    openCalls.length === 0 && readCalls.length === 0 &&
    module.getTests()[5].status === 'PRESENCE REPORTED · NOTHING OPENED',
    {openCalls, readCalls, status: module.getTests()[5].status});

module.run(6, false);
check('Own config read uses documented r mode and one read only',
    openCalls.length === 1 && openCalls[0][0] === '$WIDGET/config.xml' &&
    openCalls[0][1] === 'r' && readCalls.length === 1,
    {openCalls, readCalls});

module.run(7, false);
check('DIAL descriptor probe uses GET /ws/app/ with no POST',
    xhrCalls.length === 3 && xhrCalls[2].method === 'GET' && xhrCalls[2].url === '/ws/app/' &&
    module.getTests()[7].status === 'DESCRIPTOR TEXT RECEIVED · NO LAUNCH',
    {dial: xhrCalls[2], status: module.getTests()[7].status});

const passed = results.filter(result => result.pass).length;
console.log(JSON.stringify({suite: 'widget-manager-diagnostics-audit', passed, total: results.length,
    failures: results.filter(result => !result.pass)}, null, 2));
if (passed !== results.length) {
    process.exit(1);
}
