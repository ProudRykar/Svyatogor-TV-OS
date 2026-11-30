/*
 * Svyatogor TV OS - static audit for the device SOAP read-only build.
 *
 * Source-only checks. No sockets, no TV operations. This file is NOT packed
 * into the widget ZIP.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const FILES = {
    runtime: path.join(ROOT, 'js', 'runtime', 'runtime.js'),
    manager: path.join(ROOT, 'js', 'runtime', 'control-manager.js'),
    provider: path.join(ROOT, 'js', 'runtime',
        'real-renderingcontrol-provider.js'),
    page: path.join(ROOT, 'js', 'soap-read.js')
};
const SRC = {};
const CODE = {};
Object.keys(FILES).forEach(function (key) {
    SRC[key] = fs.readFileSync(FILES[key], 'utf8');
    CODE[key] = stripBlockComments(SRC[key]);
});

const OUTPUTS = [];

function check(name, pass, detail) {
    OUTPUTS.push({name: name, pass: !!pass, detail: detail || ''});
}

function count(haystack, needle) {
    return haystack.split(needle).length - 1;
}

function stripBlockComments(source) {
    return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

function appJs() {
    const dir = path.join(ROOT, 'js');
    return fs.readdirSync(dir).filter(function (name) {
        return /\.js$/.test(name);
    }).map(function (name) {
        return {name: name, source: fs.readFileSync(path.join(dir, name), 'utf8')};
    });
}

// Separate opt-in defaults.
check('runtime defaults: allowTVRead=false, allowTVControl=false, controlMock=true',
    /allowTVRead:\s*false/.test(CODE.runtime) &&
    /allowTVControl:\s*false/.test(CODE.runtime) &&
    /controlMock:\s*true/.test(CODE.runtime));

check('read permission independent from control permission',
    /isRealReadAllowed/.test(CODE.manager) &&
    /READ_OPERATIONS.*getVolume/.test(CODE.manager) &&
    /REAL_READ_DISABLED/.test(CODE.manager));

check('provider enforces allowTVRead and Mock Mode',
    /this\.allowTVRead\s*=\s*provided\.allowTVRead\s*===\s*true/.test(CODE.provider) &&
    /READ_DISABLED/.test(CODE.provider) &&
    /MOCK_MODE_READ_DISABLED/.test(CODE.provider));

// Whitelist is read-only.
const readActions = /var READ_ACTIONS = \[([^\]]*)\]/.exec(CODE.provider);
check('READ_ACTIONS whitelist is exactly GetVolume/GetMute',
    !!readActions && /GetVolume/.test(readActions[1]) &&
    /GetMute/.test(readActions[1]) &&
    count(readActions[1], ',') === 1);

check('SOAPAction is built from whitelisted action only',
    /xhr\.setRequestHeader\("SOAPAction"/.test(CODE.provider) &&
    /"#" \+ action/.test(CODE.provider) &&
    /READ_ACTIONS\.indexOf\(action\)/.test(CODE.provider));

// One transport path only.
check('exactly one xhr.open and one xhr.send in whole runtime',
    count(CODE.provider, 'xhr.open(') === 1 &&
    count(CODE.provider, 'xhr.send(') === 1 &&
    count(CODE.manager, 'XMLHttpRequest') === 0 &&
    count(CODE.page, 'XMLHttpRequest') === 0 &&
    count(CODE.page, 'SOAPAction') === 0);

check('diagnostic page never registers a provider',
    count(CODE.page, 'registerProvider') === 0 &&
    count(CODE.page, 'registerRealRenderingControlProvider') === 0 &&
    /allowTVControl:\s*false/.test(CODE.page));

// Write methods are stubs; no write SOAP action can be assembled.
check('write methods always blocked',
    /prototype\.setVolume\s*=\s*function/.test(CODE.provider) &&
    /prototype\.setMute\s*=\s*function/.test(CODE.provider) &&
    count(CODE.provider, 'this.blockedWrite(') === 2 &&
    /WRITE_BLOCKED/.test(CODE.provider));

check('no SetVolume/SetMute SOAPAction literals',
    count(CODE.provider, '#SetVolume') === 0 &&
    count(CODE.provider, '#SetMute') === 0 &&
    count(CODE.provider, 'SetMainTVSource') === 0);

// XHRs only from KEY_ENTER handler in the diagnostic page.
const runCalls = count(CODE.page, 'SoapRead.runRead();');
check('single ENTER-only XHR trigger',
    runCalls === 1 && /key === "KEY_ENTER"/.test(CODE.page) &&
    /if \(SoapRead\.busy\)/.test(CODE.page) &&
    /REQUEST IN PROGRESS/.test(CODE.page));

// No forbidden transports/commands in executable app JS.
const forbidden = ['SetMainTVSource', 'SendKeyCode', 'pluginSef',
    'WebSocket', 'fetch(', '"/run"', "'/run'", '.Open()', '.Execute()'];
let forbiddenHit = [];
appJs().forEach(function (entry) {
    /* control-manager.js only documents forbidden names; it has no transport. */
    if (entry.name === 'control-manager.js') {
        return;
    }
    const executable = stripBlockComments(entry.source);
    forbidden.forEach(function (term) {
        if (executable.indexOf(term) !== -1) {
            forbiddenHit.push(entry.name + ':' + term);
        }
    });
});
check('no forbidden transport/command calls in executable JS',
    forbiddenHit.length === 0, forbiddenHit.join(', '));

const failed = OUTPUTS.filter(function (o) { return !o.pass; });
console.log(JSON.stringify({
    scope: 'static source audit',
    realTvCommandsSent: false,
    results: OUTPUTS
}, null, 2));
if (failed.length) {
    process.exit(1);
}
