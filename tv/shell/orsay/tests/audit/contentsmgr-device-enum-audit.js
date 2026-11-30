/*
 * Svyatogor TV OS - ContentsMgr Stage 1 enumeration audit.
 *
 * Isolated Node VM checks. No TV widget, Samsung API, file or network is used.
 * The SAMSUNG-INFOLINK-SEF object and Stage 0 module are stubbed by this test
 * only. The shipped screen and controller never fabricate device data.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const MODULE_PATH = path.join(PROJECT, 'js/runtime/contentsmgr-device-enum.js');
const CONTROLLER_PATH = path.join(PROJECT, 'js/runtime/contentsmgr-devices.js');
const source = fs.readFileSync(MODULE_PATH, 'utf8');
const controllerSource = fs.readFileSync(CONTROLLER_PATH, 'utf8');
const results = [];

const ALLOWED = [
    'GetDeviceListNum', 'GetDevicekey', 'GetDeviceName', 'GetPartitionNum',
    'GetPartitionKey', 'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
    'GetFileSystem', 'GetTotalSize', 'GetAvailSize', 'GetMountPath'
];

const FORBIDDEN = [
    'Copy', 'WriteBase64', 'Delete', 'Move', 'Play', 'Set', 'CreateContentsMgr'
];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function makeHarness(overrides) {
    const config = overrides || {};
    const calls = [];
    const logs = [];
    const sef = {
        Execute: function () {
            const args = Array.prototype.slice.call(arguments);
            const command = args[0];
            calls.push(args);

            if (command === 'GetDeviceListNum') {
                return config.deviceCount === undefined ? 2 : config.deviceCount;
            }
            if (command === 'GetDevicekey') {
                return args[1] === '0' ? 101 : 102;
            }
            if (command === 'GetDeviceName') {
                return args[1] === '0' ? 'USB-A' : 'USB-B';
            }
            if (command === 'GetPartitionNum') {
                if (config.partitionCount0 !== undefined && args[1] === '0') {
                    return config.partitionCount0;
                }
                return args[1] === '0' ? 1 : 2;
            }
            if (command === 'GetPartitionKey') {
                return args[1] === '0' && args[2] === '0' ? 1001 :
                    (args[1] === '1' && args[2] === '0' ? 2001 : 2002);
            }
            if (command === 'GetVenderNameWithPatitionKey') {
                return 'VENDOR-' + args[1];
            }
            if (command === 'GetDeviceTypeWithPatitionKey') {
                return 5;
            }
            if (command === 'GetFileSystem') {
                return 3;
            }
            if (command === 'GetTotalSize') {
                return String(1000000 + Number(args[1]));
            }
            if (command === 'GetAvailSize') {
                return String(500000 + Number(args[1]));
            }
            if (command === 'GetMountPath') {
                return '/mnt/usb' + args[1] + 'p' + args[2];
            }
            return 'UNEXPECTED:' + command;
        }
    };
    const stage0Rows = [
        {status: 'NOT RUN', details: 'Select with LEFT/RIGHT; press ENTER to run this stage.'},
        {status: 'NOT RUN', details: 'Select with LEFT/RIGHT; press ENTER to run this stage.'},
        {status: 'NOT RUN', details: 'Select with LEFT/RIGHT; press ENTER to run this stage.'}
    ];
    const stage0 = {
        run: function (index) {
            if (index === 1) {
                documentStub.sef = sef;
                stage0Rows[1].status = 'OBJECT CREATED · NOTHING OPENED';
            }
            if (index === 2) {
                stage0Rows[2].status = 'OPEN RETURNED · NO EXCEPTION';
            }
        },
        getTests: function () {
            return stage0Rows;
        }
    };
    const documentStub = {
        sef: null,
        getElementById: function (id) {
            return id === 'probeContentsMgrSef' ? documentStub.sef : null;
        }
    };
    const runtime = {
        log: function (level, message, context) {
            logs.push({level, message, context});
        }
    };
    const sandbox = {
        window: {},
        document: documentStub,
        console,
        isFinite,
        Math,
        JSON,
        Object,
        String,
        Number,
        Array,
        RegExp,
        parseInt
    };
    sandbox.window.Svyatogor = {Runtime: {}};
    sandbox.Svyatogor = sandbox.window.Svyatogor;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox, {filename: 'contentsmgr-device-enum.js'});

    return {
        module: sandbox.Svyatogor.Runtime.ContentsMgrDeviceEnum,
        stage0: stage0,
        calls: calls,
        logs: logs,
        runtime: runtime,
        sef: sef,
        setStage0: function () {
            sandbox.Svyatogor.Runtime.ContentsMgrProbe = stage0;
        }
    };
}

function runAll(harness) {
    harness.setStage0();
    harness.module.reset(false);
    for (let stage = 0; stage < harness.module.getStageCount(); stage += 1) {
        harness.module.run(stage, false, null, harness.runtime);
    }
}

/* Static ES5 / safety checks. */
const combined = source + '\n' + controllerSource;
check('ES5: no let/const/class declaration/arrow/Promise/async',
    !/\b(let|const|Promise|async|await)\b|=>|\bclass\s+[A-Za-z_$]/.test(combined),
    combined.match(/\b(let|const|Promise|async|await)\b|=>|\bclass\s+[A-Za-z_$]/g) || []);

const executeLiterals = [];
const executePattern = /execute\(\s*index\s*,\s*"([A-Za-z0-9_]+)"/g;
let match = executePattern.exec(source);
while (match) {
    executeLiterals.push(match[1]);
    match = executePattern.exec(source);
}
check('all Execute commands are on the read-only allow-list',
    executeLiterals.length > 0 && executeLiterals.every((name) => ALLOWED.indexOf(name) !== -1),
    executeLiterals);
check('all allow-listed read commands are present',
    ALLOWED.every((name) => executeLiterals.indexOf(name) !== -1),
    executeLiterals);
const forbiddenFound = FORBIDDEN.filter((name) =>
    new RegExp('(?:execute\\s*\\(\\s*index\\s*,|Execute\\()\\s*"' + name).test(combined));
check('no forbidden write/play/system command literals',
    forbiddenFound.length === 0, forbiddenFound);
check('Stage 1 does not call Open directly', !/state\.sefObject\.Open\s*\(/.test(source));
check('mount stage requires confirmed partition keys',
    /function stageMountPaths[\s\S]*?requireStage\(index,\s*"partition-keys"\)/.test(source));
check('controller does not call Execute directly',
    !/\.Execute\s*\(/.test(controllerSource));

/* Behavioral happy path. */
const harness = makeHarness();
runAll(harness);
const callCommands = harness.calls.map((args) => args[0]);
check('happy path: halted flag empty', harness.module.isHalted() === '',
    harness.module.isHalted());
check('happy path: device count is 2', harness.module.getDeviceCount() === 2,
    harness.module.getDeviceCount());
check('happy path: exact read-only call sequence',
    JSON.stringify(callCommands) === JSON.stringify([
        'GetDeviceListNum',
        'GetDevicekey', 'GetDevicekey',
        'GetDeviceName', 'GetDeviceName',
        'GetPartitionNum', 'GetPartitionNum',
        'GetPartitionKey', 'GetPartitionKey', 'GetPartitionKey',
        'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
        'GetFileSystem', 'GetTotalSize', 'GetAvailSize',
        'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
        'GetFileSystem', 'GetTotalSize', 'GetAvailSize',
        'GetVenderNameWithPatitionKey', 'GetDeviceTypeWithPatitionKey',
        'GetFileSystem', 'GetTotalSize', 'GetAvailSize',
        'GetMountPath', 'GetMountPath', 'GetMountPath'
    ]),
    callCommands);
check('happy path: GetMountPath only after all partition keys',
    harness.calls.map((args) => args[0]).lastIndexOf('GetMountPath') >
    harness.calls.map((args) => args[0]).lastIndexOf('GetPartitionKey'),
    callCommands);
check('happy path: no guessed indices or keys',
    JSON.stringify(harness.calls.filter((args) => args[0] === 'GetMountPath')) ===
    JSON.stringify([
        ['GetMountPath', '0', '0'],
        ['GetMountPath', '1', '0'],
        ['GetMountPath', '1', '1']
    ]),
    harness.calls.filter((args) => args[0] === 'GetMountPath'));
check('happy path: devices and partitions recorded',
    harness.module.getDevices().length === 2 &&
    harness.module.getDevices()[1].partitions.length === 2,
    harness.module.getDevices().map((device) => ({
        index: device.index,
        key: device.key,
        name: device.name,
        partitions: device.partitions.length
    })));
check('happy path: diagnostic log written through runtime.log',
    harness.logs.length > 0 &&
    harness.logs.some((entry) => entry.context === 'ContentsMgrDeviceEnum' &&
        entry.message.indexOf('CONTENTSMGR DEVICE ENUMERATION') !== -1),
    harness.logs.length);

/* Mock Mode must stay synthetic. */
const mockHarness = makeHarness();
mockHarness.setStage0();
mockHarness.module.reset(true);
mockHarness.module.run(0, true, null, null);
check('mock mode: no Execute call', mockHarness.calls.length === 0, mockHarness.calls);
check('mock mode: no device simulated', mockHarness.module.getDevices().length === 0,
    mockHarness.module.getDevices().length);
check('mock mode: explicit synthetic status',
    String(mockHarness.module.getStages()[0].status).indexOf('MOCK') !== -1,
    mockHarness.module.getStages()[0].status);

/* Invalid count must halt before any index is guessed. */
const badCount = makeHarness({deviceCount: 'not-a-number'});
badCount.setStage0();
badCount.module.reset(false);
badCount.module.run(0, false, null, null);
badCount.module.run(1, false, null, null);
check('invalid device count halts before indexed calls',
    badCount.module.isHalted() === 'INVALID DEVICE COUNT' &&
    JSON.stringify(badCount.calls.map((args) => args[0])) === JSON.stringify(['GetDeviceListNum']),
    {halted: badCount.module.isHalted(), calls: badCount.calls});

/* Unreasonable partition count must halt before partition keys. */
const badPartitions = makeHarness({partitionCount0: 99});
badPartitions.setStage0();
badPartitions.module.reset(false);
for (let stage = 0; stage <= 4; stage += 1) {
    badPartitions.module.run(stage, false, null, null);
}
check('oversized partition count halts before partition-key calls',
    badPartitions.module.isHalted() === 'PARTITION COUNT LIMIT EXCEEDED' &&
    badPartitions.calls.every((args) => args[0] !== 'GetPartitionKey'),
    {halted: badPartitions.module.isHalted(), calls: badPartitions.calls.map((args) => args[0])});

const failed = results.filter((entry) => !entry.pass);
results.forEach((entry) => {
    console.log((entry.pass ? 'PASS' : 'FAIL') + '  ' + entry.name +
        (entry.observed === null ? '' : '  → ' + JSON.stringify(entry.observed)));
});
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
if (failed.length) {
    process.exitCode = 1;
}
