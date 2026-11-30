/*
 * Svyatogor TV OS - ID3 parser unit tests.
 *
 * Node-only harness. It loads the browser ES5 parser verbatim and feeds it
 * locally generated, rights-cleared MP3 fixtures. No network, TV API or widget
 * runtime is involved.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PROJECT = path.resolve(__dirname, '..', '..');
const PARSER = path.join(PROJECT, 'js', 'id3.js');
const FIXTURES = path.join(PROJECT, 'tests', 'fixtures', 'usb-music');

const sandbox = {Uint8Array: Uint8Array, Object: Object, String: String,
    Number: Number, Math: Math, RegExp: RegExp};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(PARSER, 'utf8'), sandbox, {filename: PARSER});
const ID3 = sandbox.SvyatogorID3;

const checks = [];
function check(name, pass, observed) {
    checks.push({name, pass: !!pass, observed});
}

function read(name) {
    return new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)));
}

function parse(name) {
    return ID3.parse(read(name));
}

const v23 = parse('id3v23.mp3');
check('ID3v2.3 UTF-8 Russian title and artist',
    v23.version === '2.3.0' && v23.title === 'Русский трек v2.3' &&
    v23.artist === 'Исполнитель Тест',
    {version: v23.version, title: v23.title, artist: v23.artist});

check('ID3v2.3 album, track, year, genre and APIC',
    v23.album === 'Альбомv2.3' && v23.albumArtist === 'Альбомный Исполнитель' &&
    v23.track === '3' && v23.year === '2012' && v23.genre === 'Rock' &&
    v23.cover && v23.cover.mime === 'image/jpeg' && v23.cover.data.length > 100,
    {album: v23.album, albumArtist: v23.albumArtist, track: v23.track,
        year: v23.year, genre: v23.genre,
        cover: v23.cover && {mime: v23.cover.mime, bytes: v23.cover.data.length}});

const v24 = parse('id3v24.mp3');
check('ID3v2.4 UTF-16 title and APIC with BOM',
    v24.version === '2.4.0' && v24.title === 'Юникод v2.4' &&
    v24.artist === 'Артист UTF-16' && v24.album === 'Альбом UTF-16' &&
    v24.year === '2026' && v24.genre === 'Electronic' &&
    v24.cover && v24.cover.mime === 'image/jpeg' && v24.cover.data.length > 100,
    {version: v24.version, title: v24.title, artist: v24.artist,
        album: v24.album, year: v24.year, genre: v24.genre,
        cover: v24.cover && {mime: v24.cover.mime, bytes: v24.cover.data.length}});

const v1 = parse('id3v1.mp3');
check('ID3v1 Cyrillic fallback fields',
    v1.version1 === true && v1.title === 'Только v1' &&
    v1.artist === 'Исполнитель v1' && v1.album === 'Альбом v1' &&
    v1.year === '1999' && v1.genre === 'Blues',
    {version1: v1.version1, title: v1.title, artist: v1.artist,
        album: v1.album, year: v1.year, genre: v1.genre});

const noTags = parse('no-tags.mp3');
check('Missing tags return empty fields, never invented metadata',
    !noTags.hasTags && !noTags.title && !noTags.artist && !noTags.cover,
    {hasTags: noTags.hasTags, title: noTags.title, artist: noTags.artist,
        cover: noTags.cover});

const truncated = new Uint8Array(read('id3v23.mp3').subarray(0, 96));
const partial = ID3.parse(truncated);
check('Truncated tag never throws and is marked truncated',
    partial.truncated === true, {truncated: partial.truncated,
        frameCount: partial.frameCount});

const passed = checks.filter(item => item.pass).length;
const report = {passed, total: checks.length, failures: checks.filter(item => !item.pass),
    checks};
console.log(JSON.stringify(report, null, 2));
if (report.failures.length) {
    process.exitCode = 1;
}
