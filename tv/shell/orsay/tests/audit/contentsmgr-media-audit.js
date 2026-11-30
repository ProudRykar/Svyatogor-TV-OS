/*
 * Svyatogor TV OS - ContentsMgr Stage 2 media browser audit.
 *
 * Isolated Node VM checks. No TV widget, Samsung API, file or network is used.
 * The ContentsMgr/Player SEF objects and the WidgetEngine global FileSystem
 * are stubbed by this test only. The shipped screen never fabricates USB data
 * or playback success.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULE_PATH = path.join(PROJECT, 'js/runtime/contentsmgr-media.js');
const CONTROLLER_PATH = path.join(PROJECT, 'js/runtime/contentsmgr-media-screen.js');
const source = fs.readFileSync(MODULE_PATH, 'utf8');
const controllerSource = fs.readFileSync(CONTROLLER_PATH, 'utf8');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function actionRow(harness, index) {
    const module = harness.module;
    return module.getRows()[module.getSummary().entryCount + index];
}

function makeHarness(options) {
    const opts = options || {};
    const calls = [];
    const logs = [];
    const writes = [];
    const readDirPaths = [];
    const contentsSef = {
        Open: function () { return 1; },
        Execute: function () {
            const args = Array.prototype.slice.call(arguments);
            calls.push(['ContentsMgr'].concat(args));
            if (args[0] === 'GetMetadataFieldCount') { return 2; }
            if (args[0] === 'GetMetadataField') { return 10 + Number(args[1]); }
            if (args[0] === 'GetValue') { return 'RAW-' + args[1]; }
            return 'UNEXPECTED:' + args[0];
        }
    };
    const playerSef = {
        Open: function () { return 1; },
        Execute: function () {
            const args = Array.prototype.slice.call(arguments);
            calls.push(['Player'].concat(args));
            if (args[0] === 'GetDuration') { return 42; }
            return 1;
        }
    };
    const objects = {
        probeContentsMgrSef: contentsSef,
        cmmPlayerSef: playerSef
    };
    const documentStub = {
        getElementById: function (id) {
            if (Object.prototype.hasOwnProperty.call(objects, id)) { return objects[id]; }
            return {
                id: id,
                set innerHTML(value) { writes.push([id, String(value)]); },
                get innerHTML() { return ''; }
            };
        }
    };
    const stage0Rows = [
        {status: 'NOT RUN', details: ''},
        {status: 'NOT RUN', details: ''},
        {status: 'OPEN RETURNED · NO EXCEPTION', details: 'ok'}
    ];
    const stage0 = {
        run: function (index) {
            if (index === 1) { stage0Rows[1].status = 'OBJECT CREATED · NOTHING OPENED'; }
            if (index === 2) { stage0Rows[2].status = 'OPEN RETURNED · NO EXCEPTION'; }
        },
        getTests: function () { return stage0Rows; }
    };
    const sandbox = {
        window: {Player: {}},
        document: documentStub,
        console,
        Date,
        RegExp,
        Object,
        String,
        Number,
        Array,
        Math,
        JSON,
        isFinite,
        parseInt
    };
    sandbox.window.Svyatogor = {Runtime: {ContentsMgrProbe: stage0}};
    sandbox.Svyatogor = sandbox.window.Svyatogor;

    function FileSystemCtor() {
        if (opts.constructThrows) {
            throw new Error('FileSystem constructor failed');
        }
        this.readDir = function (requestedPath) {
            readDirPaths.push(requestedPath);
            if (opts.throwPaths && opts.throwPaths[requestedPath]) {
                throw new Error('USB disconnected');
            }
            if (opts.failPaths && opts.failPaths[requestedPath]) {
                return null;
            }
            const list = (opts.listings && opts.listings[requestedPath]) || [];
            const native = [];
            for (let i = 0; i < list.length; i += 1) {
                native.push({
                    name: list[i].name,
                    isDir: !!list[i].isDir,
                    size: typeof list[i].size === 'number' ? list[i].size : undefined
                });
            }
            return native;
        };
    }
    if (opts.objectGlobalOnly) {
        sandbox.FileSystem = new FileSystemCtor();
    } else if (!opts.noGlobal && !opts.bareGlobalOnly) {
        sandbox.window.FileSystem = FileSystemCtor;
    }
    if (opts.bareGlobalOnly) {
        sandbox.FileSystem = FileSystemCtor;
    }

    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, {filename: 'contentsmgr-media.js'});
    vm.runInContext(controllerSource, sandbox, {filename: 'contentsmgr-media-screen.js'});

    const runtime = {
        state: 'ready',
        log: function (level, message, context) {
            logs.push({level, message, context});
        }
    };

    return {
        module: sandbox.Svyatogor.Runtime.ContentsMgrMedia,
        controller: sandbox.ContentsMgrMediaScreen,
        calls,
        logs,
        writes,
        readDirPaths,
        objects,
        runtime,
        sandbox,
        mockMode: false,
        runAction: function (index) {
            const module = sandbox.Svyatogor.Runtime.ContentsMgrMedia;
            module.setSelected(module.getSummary().entryCount + index);
            return module.runSelected(this.mockMode, runtime, null);
        },
        selectEntry: function (index) {
            const module = sandbox.Svyatogor.Runtime.ContentsMgrMedia;
            module.setSelected(index);
            return module.runSelected(this.mockMode, runtime, null);
        }
    };
}

const ROOT = '/dtv/usb/sda';
const DIR_ROWS = {name: 'Music', isDir: true};
const MP3_ROWS = {name: 'track.mp3', isDir: false, size: 123};

/* Static ES5 and safety checks. */
const combined = source + '\n' + controllerSource;
const es5Hits = combined.match(/\b(let|const|Promise|async|await)\b|=>|\bclass\s+[A-Za-z_$]/g) || [];
check('ES5: no let/const/class declaration/arrow/Promise/async/await',
    es5Hits.length === 0, es5Hits);

check('single Runtime input:key route',
    (controllerSource.match(/runtime\.on\(\s*"input:key"/g) || []).length === 1);
check('only Mock Mode installs a document keydown bridge',
    (controllerSource.match(/document\.onkeydown\s*=/g) || []).length === 1);
check('scroll uses relative content offset, not CSS overflow auto',
    controllerSource.indexOf('content.style.top = (-ContentsMgrMediaScreen.scrollOffset)') !== -1 &&
    controllerSource.indexOf('SCROLL ') !== -1 &&
    controllerSource.indexOf('overflow: auto') === -1);
check('TV remote color keys scroll without PAGE keys',
    controllerSource.indexOf('key === "KEY_YELLOW" || code === 21 || code === 406') !== -1 &&
    controllerSource.indexOf('key === "KEY_BLUE" || code === 22') !== -1);
check('UP/DOWN keeps the selected row visible via explicit auto-scroll',
    controllerSource.indexOf('ensureSelectedVisible: function ()') !== -1 &&
    controllerSource.indexOf('ContentsMgrMediaScreen.ensureSelectedVisible();') !== -1 &&
    controllerSource.indexOf('moveSelection: function (delta)') !== -1);

check('no file:// URL/path rewrite literal',
    combined.indexOf('"file://"') === -1 &&
    combined.indexOf("'file://'") === -1 &&
    !/(url|src|href)\s*[:=]\s*["']file:/.test(combined));
check('confirmed USB mount path is used verbatim',
    source.indexOf('var ROOT_PATH = "/dtv/usb/sda";') !== -1);
check('no generic FileSystem SEF Open/GetListFiles call remains',
    source.indexOf('Open("FileSystem"') === -1 &&
    source.indexOf('"GetListFiles"') === -1 &&
    source.indexOf('FS_SEF_ID') === -1);
check('FileSystem.readDir is the listing path',
    source.indexOf('state.fs.readDir(attempted)') !== -1 &&
    source.indexOf('name/isDir/size') !== -1);
check('FileSystem lookup does not depend solely on window.FileSystem',
    source.indexOf('constructor = window.FileSystem;') === -1 &&
    source.indexOf('typeof FileSystem !== "undefined"') !== -1 &&
    source.indexOf('window.FileSystem') !== -1);
check('TV-reported object FileSystem is accepted instead of rejected',
    source.indexOf('No FileSystem constructor candidate is a function') === -1 &&
    source.indexOf('readDirType(value)') !== -1 &&
    source.indexOf('typeof value !== "function" && typeof value !== "object"') !== -1);
check('no HTML5 audio fallback',
    combined.indexOf('<audio') === -1 &&
    combined.indexOf('createElement("audio")') === -1 &&
    combined.indexOf("createElement('audio')") === -1);

/* PC Mock Mode: no object, no native FileSystem, no call, no playback. */
const mock = makeHarness({noGlobal: true});
mock.module.reset(true);
mock.mockMode = true;
mock.runAction(0);
mock.runAction(1);
mock.runAction(2);
mock.runAction(7);
check('PC Mock performs no SEF call, no readDir and writes no OBJECT container',
    mock.calls.length === 0 && mock.writes.length === 0 &&
    mock.readDirPaths.length === 0 &&
    mock.module.getCallLog().length === 0 &&
    actionRow(mock, 0).status === 'MOCK · NOT EXECUTED' &&
    actionRow(mock, 2).status === 'MOCK · NOT EXECUTED',
    {calls: mock.calls, writes: mock.writes, readDirPaths: mock.readDirPaths});

/* A TV-canonical bare global may not be mirrored onto window. */
const bareGlobal = makeHarness({
    bareGlobalOnly: true,
    listings: {[ROOT]: [MP3_ROWS]}
});
bareGlobal.module.reset(false);
bareGlobal.runAction(1);
bareGlobal.runAction(2);
check('action 02 accepts bare FileSystem global when window.FileSystem is absent',
    actionRow(bareGlobal, 1).status === 'FILESYSTEM GLOBAL READY · NO SEF OPEN' &&
    bareGlobal.module.getSummary().fsSource === 'FileSystem' &&
    bareGlobal.readDirPaths.length === 1 &&
    bareGlobal.readDirPaths[0] === ROOT &&
    bareGlobal.calls.length === 0,
    {
        status: actionRow(bareGlobal, 1).status,
        source: bareGlobal.module.getSummary().fsSource,
        readDirPaths: bareGlobal.readDirPaths,
        calls: bareGlobal.calls
    });

/* UE32ES6307 reports typeof FileSystem === "object", not "function". */
const objectGlobal = makeHarness({
    objectGlobalOnly: true,
    listings: {[ROOT]: [MP3_ROWS]}
});
objectGlobal.module.reset(false);
objectGlobal.runAction(1);
objectGlobal.runAction(2);
check('action 02 accepts object FileSystem with a readDir method',
    actionRow(objectGlobal, 1).status === 'FILESYSTEM GLOBAL READY · NO SEF OPEN' &&
    objectGlobal.module.getSummary().fsSource === 'FileSystem' &&
    objectGlobal.module.getSummary().fsMode === 'direct object' &&
    objectGlobal.readDirPaths.length === 1 &&
    objectGlobal.readDirPaths[0] === ROOT &&
    objectGlobal.calls.length === 0,
    {
        status: actionRow(objectGlobal, 1).status,
        summary: objectGlobal.module.getSummary(),
        readDirPaths: objectGlobal.readDirPaths,
        calls: objectGlobal.calls
    });

/* Native $USB_DIR expansion diagnostic. */
const pathHarness = makeHarness();
check('$USB_DIR expansion mirrors native WidgetEngine mapping',
    pathHarness.module.resolvePath('$USB_DIR/sda') === ROOT &&
    pathHarness.module.resolvePath('$USB_DIR') === '/dtv/usb/' &&
    pathHarness.module.resolvePath(ROOT) === ROOT,
    {
        usb: pathHarness.module.resolvePath('$USB_DIR/sda'),
        bare: pathHarness.module.resolvePath('$USB_DIR'),
        raw: pathHarness.module.resolvePath(ROOT)
    });

/* Real stub flow: list native fields, select, metadata, player, log. */
const h = makeHarness({
    listings: {
        [ROOT]: [DIR_ROWS, {name: 'Artist', isDir: true}, MP3_ROWS]
    }
});
h.module.reset(false);
h.runAction(0);
h.runAction(1);
check('action 01 reuses Stage 0 and action 02 constructs global FileSystem',
    actionRow(h, 0).status === 'STAGE 0 OBJECT REUSED · CONTENTS MGR OPENED' &&
    actionRow(h, 1).status === 'FILESYSTEM GLOBAL READY · NO SEF OPEN' &&
    h.module.getSummary().runtimeOpen.contents === true &&
    h.module.getSummary().fsReady === true &&
    h.writes.length === 0,
    {writes: h.writes, status: actionRow(h, 1).status});

h.runAction(2);
check('action 03 calls readDir with the raw mount path and parses native entries',
    actionRow(h, 2).status === 'DIRECTORY LISTED' &&
    h.module.getSummary().entryCount === 3 &&
    h.readDirPaths.length === 1 && h.readDirPaths[0] === ROOT &&
    !h.calls.some((call) => call[1] === 'GetListFiles'),
    {readDirPaths: h.readDirPaths, calls: h.calls});

h.runAction(3);
check('action 04 shows name/isDir/size from native File objects',
    actionRow(h, 3).status === 'NATIVE ENTRY FIELDS AVAILABLE · 3' &&
    h.module.getRows()[0].status.indexOf('isDir=true') !== -1 &&
    h.module.getRows()[2].status.indexOf('size=123') !== -1,
    h.module.getRows().slice(0, 3).map((row) => row.status));

h.selectEntry(2);
check('ENTER stores the full raw MP3 path unchanged',
    h.module.getSummary().selectedFile === ROOT + '/track.mp3' &&
    h.module.getSelectedFile().sizeRaw === '123',
    h.module.getSelectedFile());

h.runAction(4);
check('metadata probe reports raw field IDs without asserting ID3 labels',
    actionRow(h, 4).status === 'RAW FIELDS RETURNED · UNBOUND' &&
    actionRow(h, 4).details.indexOf('MUST NOT be attributed') !== -1 &&
    h.calls.some((call) => call[0] === 'ContentsMgr' && call[1] === 'GetMetadataFieldCount') &&
    h.calls.some((call) => call[0] === 'ContentsMgr' && call[1] === 'GetValue'),
    actionRow(h, 4).status);

h.runAction(5);
check('thumbnail commands are blocked by write-side-effect policy',
    actionRow(h, 5).status === 'BLOCKED · WRITE SIDE EFFECTS' &&
    !h.calls.some((call) => call[1] === 'ThumbnailRequest' || call[1] === 'GetThumbnailPath'));

h.runAction(6);
h.runAction(7);
check('Player Open and Play(raw path) use exact target/version and raw path',
    actionRow(h, 6).status === 'PLAYER OPENED · EVENTS BOUND' &&
    actionRow(h, 7).status === 'PLAYER Play RETURNED' &&
    h.calls.some((call) => call[0] === 'Player' && call[1] === 'Play' &&
        call[2] === ROOT + '/track.mp3'),
    h.calls.filter((call) => call[0] === 'Player'));

h.runAction(8);
h.runAction(9);
h.runAction(10);
h.runAction(11);
h.runAction(12);
const playerCommands = h.calls.filter((call) => call[0] === 'Player')
    .map((call) => call[1]);
check('InitPlayer+StartPlayback, Pause, Resume, Stop and GetDuration are distinct actions',
    ['InitPlayer', 'StartPlayback', 'Pause', 'Resume', 'Stop', 'GetDuration']
        .every((command) => playerCommands.indexOf(command) !== -1),
    playerCommands);

h.runAction(13);
const logText = h.logs.length ? h.logs[h.logs.length - 1].message : '';
check('diagnostic log contains full paths, readDir and player calls',
    actionRow(h, 13).status === 'DIAGNOSTIC LOG WRITTEN' &&
    logText.indexOf(ROOT + '/track.mp3') !== -1 &&
    logText.indexOf('readDir(' + ROOT + ')') !== -1 &&
    logText.indexOf('GetDuration') !== -1,
    {status: actionRow(h, 13).status, logLines: logText.split('\n').length});

check('no forbidden write/thumbnail command was ever sent',
    !h.calls.some((call) => /^(Copy|Move|Delete|WriteBase64|ThumbnailRequest|GetThumbnailPath|CreateBrowser)$/
        .test(call[1])),
    h.calls.map((call) => call[1]));

/* Empty directory. */
const empty = makeHarness({listings: {[ROOT]: []}});
empty.module.reset(false);
empty.runAction(1);
empty.runAction(2);
check('empty USB directory is reported without invented entries',
    actionRow(empty, 2).status === 'DIRECTORY EMPTY' &&
    empty.module.getSummary().entryCount === 0 &&
    empty.module.getRowCount() === empty.module.ACTION_COUNT,
    actionRow(empty, 2).status);

/* Nested directory navigation without recursion. */
const nested = makeHarness({
    listings: {
        [ROOT]: [DIR_ROWS, MP3_ROWS],
        [ROOT + '/Music']: [{name: 'Deep', isDir: true}, {name: 'song.MP3', isDir: false, size: 7}]
    }
});
nested.module.reset(false);
nested.runAction(1);
nested.runAction(2);
nested.module.setSelected(0);
nested.module.enterSelectedDirectory(0);
nested.runAction(2);
check('RIGHT enters a nested directory and lists only that directory',
    nested.module.getCurrentPath() === ROOT + '/Music' &&
    nested.module.getSummary().entryCount === 2 &&
    nested.readDirPaths[1] === ROOT + '/Music',
    {path: nested.module.getCurrentPath(), readDirPaths: nested.readDirPaths});
nested.module.goParent(0);
check('LEFT returns to the confirmed root without climbing above it',
    nested.module.getCurrentPath() === ROOT &&
    nested.readDirPaths[nested.readDirPaths.length - 1] === ROOT,
    {path: nested.module.getCurrentPath(), readDirPaths: nested.readDirPaths});

/* MP3 filtering. */
const filtered = makeHarness({
    listings: {
        [ROOT]: [
            {name: 'notes.txt', isDir: false, size: 4},
            {name: 'cover.jpg', isDir: false, size: 9},
            {name: 'track.Mp3', isDir: false, size: 11}
        ]
    }
});
filtered.module.reset(false);
filtered.runAction(1);
filtered.runAction(2);
const blockedFileResult = filtered.selectEntry(0);
check('non-MP3 file selection is blocked before Player',
    filtered.module.getSummary().selectedFile === null &&
    blockedFileResult && blockedFileResult.status === 'BLOCKED · NOT MP3' &&
    !filtered.calls.some((call) => call[0] === 'Player'),
    blockedFileResult);
filtered.selectEntry(2);
check('case-insensitive .Mp3 extension is accepted as an MP3 path',
    filtered.module.getSummary().selectedFile === ROOT + '/track.Mp3',
    filtered.module.getSummary().selectedFile);

/* Access error / USB disconnect. */
const denied = makeHarness({failPaths: {[ROOT]: true}});
denied.module.reset(false);
denied.runAction(1);
denied.runAction(2);
check('readDir null reports an access error without guessing entries',
    actionRow(denied, 2).status === 'LIST FAILED · NULL RESULT' &&
    denied.module.getSummary().entryCount === 0 &&
    denied.readDirPaths[0] === ROOT,
    actionRow(denied, 2));

const disconnected = makeHarness({throwPaths: {[ROOT]: true}});
disconnected.module.reset(false);
disconnected.runAction(1);
disconnected.runAction(2);
disconnected.runAction(3);
check('readDir throw halts the browser and blocks later actions',
    actionRow(disconnected, 2).status === 'READIR THREW' &&
    actionRow(disconnected, 3).status === 'BLOCKED · HALTED' &&
    disconnected.module.getSummary().halted === 'READIR THREW',
    {list: actionRow(disconnected, 2).status, fields: actionRow(disconnected, 3).status});

const absent = makeHarness({noGlobal: true});
absent.module.reset(false);
absent.runAction(1);
absent.runAction(2);
check('missing window.FileSystem is blocked without any readDir attempt',
    actionRow(absent, 1).status === 'FILESYSTEM READIR UNAVAILABLE' &&
    actionRow(absent, 2).status === 'BLOCKED · HALTED' &&
    absent.readDirPaths.length === 0,
    {open: actionRow(absent, 1).status, list: actionRow(absent, 2).status});

/* Long names and paths remain complete in the model. */
const longName = 'very-long-track-name-' + new Array(80).join('x') + '.mp3';
const longHarness = makeHarness({
    listings: {[ROOT]: [{name: longName, isDir: false, size: 999}]}
});
longHarness.module.reset(false);
longHarness.runAction(1);
longHarness.runAction(2);
check('long MP3 name and full path are stored uncut',
    longHarness.module.getSummary().entryCount === 1 &&
    longHarness.module.getRows()[0].note === ROOT + '/' + longName &&
    longHarness.module.getRows()[0].title.indexOf(longName) !== -1,
    {length: longName.length, note: longHarness.module.getRows()[0].note});

/* Entry count caps and scroll-relevant row counts. */
[1, 5, 20].forEach(function (count) {
    const rows = [];
    for (let i = 0; i < count; i += 1) {
        rows.push({name: 'file-' + i + '.mp3', isDir: false, size: i});
    }
    const harness = makeHarness({listings: {[ROOT]: rows}});
    harness.module.reset(false);
    harness.runAction(1);
    harness.runAction(2);
    check('listing ' + count + ' entries produces exactly ' + count + ' rows',
        harness.module.getSummary().entryCount === count &&
        harness.module.getRowCount() === count + harness.module.ACTION_COUNT &&
        actionRow(harness, 2).status === 'DIRECTORY LISTED',
        {entryCount: harness.module.getSummary().entryCount,
            rowCount: harness.module.getRowCount()});
});
const largeRows = [];
for (let i = 0; i < 1000; i += 1) {
    largeRows.push({name: 'file-' + i + '.mp3', isDir: false, size: i});
}
const large = makeHarness({listings: {[ROOT]: largeRows}});
large.module.reset(false);
large.runAction(1);
large.runAction(2);
check('1000-entry listing is capped at 256 without guessing more',
    large.module.getSummary().entryCount === 256 &&
    actionRow(large, 2).details.indexOf('nativeEntries=1000') !== -1 &&
    actionRow(large, 2).details.indexOf('CAP 256') !== -1,
    {entryCount: large.module.getSummary().entryCount,
        details: actionRow(large, 2).details});

/* Selection clamping is part of the remote navigation contract and is owned
   by the one screen controller, not by the raw model select() helper. */
const clamp = makeHarness({listings: {[ROOT]: [MP3_ROWS]}});
clamp.module.reset(false);
clamp.runAction(1);
clamp.runAction(2);
const totalRows = clamp.module.getRowCount();
clamp.module.setSelected(0);
const clampTop = clamp.controller.moveSelection(-1);
clamp.module.setSelected(totalRows - 1);
const clampBottom = clamp.controller.moveSelection(1);
check('controller clamps UP/DOWN at both ends without wrap',
    clampTop === 0 && clampBottom === totalRows - 1 &&
    clamp.module.getSelected() === totalRows - 1,
    {totalRows, clampTop, clampBottom});

const passed = results.filter((result) => result.pass).length;
console.log(JSON.stringify({
    passed,
    total: results.length,
    failures: results.filter((result) => !result.pass)
}, null, 2));
process.exit(passed === results.length ? 0 : 1);
