/*
 * Svyatogor TV OS - Music Player integration/build audit.
 *
 * Static checks only. No TV operation is performed. ZIP metadata is checked
 * against widgetlist.xml after build-zip.sh has produced the archive.
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(PROJECT, '..', '..', '..');
const results = [];

function check(name, pass, observed) {
    results.push({name, pass: !!pass, observed: observed === undefined ? null : observed});
}

function read(relative) {
    return fs.readFileSync(path.join(PROJECT, relative), 'utf8');
}

const registry = read('js/runtime/svyatogor-apps.js');
const sections = read('js/sections.js');
const build = read('build-zip.sh');
const page = read('music-player.html');
const css = read('css/music-player.css');
const ui = read('js/music-player.js');
const runtimeFiles = [
    'js/runtime/music-player-state.js',
    'js/runtime/music-library.js',
    'js/runtime/music-queue.js',
    'js/runtime/music-player-controller.js',
    'js/runtime/music-metadata.js'
];
const runtimeSources = runtimeFiles.map(read);
const allNewSources = runtimeSources.concat([read('js/id3.js'), ui]);

check('App descriptor registers music-player with native player entry',
    /id:\s*"music-player"/.test(registry) &&
    /entry:\s*"music-player\.html"/.test(registry) &&
    /controller:\s*"MusicPlayerApp"/.test(registry) &&
    /audio:\s*"NATIVE_PLAYER_ONLY"/.test(registry));
check('USB Music section exposes Svyatogor Music Player',
    /id:\s*"music-player"/.test(sections) &&
    /entry:\s*"music-player\.html"/.test(sections) &&
    /"music-player":\s*"Svyatogor Music Player"/.test(sections));
check('ZIP build includes music-player.html', build.indexOf('music-player.html') !== -1);

for (const file of runtimeFiles) {
    check('HTML loads ' + file, page.indexOf('src="' + file + '"') !== -1);
}
check('HTML loads MusicPlayerApp UI controller',
    page.indexOf('src="js/music-player.js"') !== -1);
check('HTML loads the ID3 parser and MusicMetadata module',
    page.indexOf('src="js/id3.js"') !== -1 &&
    page.indexOf('src="js/runtime/music-metadata.js"') !== -1);
check('HTML exposes the metadata panel under the player',
    ['mp-meta-source', 'mp-meta-artist', 'mp-meta-album',
        'mp-meta-duration', 'mp-meta-format',
        'mp-meta-albumartist', 'mp-meta-composer'].every((id) =>
        page.indexOf('id="' + id + '"') !== -1));
check('HTML shows extended metadata and labelled duration source',
    ['mp-extra', 'mp-duration-source'].every((id) =>
        page.indexOf('id="' + id + '"') !== -1));
check('HTML loads Music Player stylesheet',
    page.indexOf('href="css/music-player.css"') !== -1);
check('HTML loads Samsung Orsay Common API before Runtime',
    page.indexOf('src="$MANAGER_WIDGET/Common/API/Widget.js"') !== -1 &&
    page.indexOf('src="$MANAGER_WIDGET/Common/API/TVKeyValue.js"') !== -1 &&
    page.indexOf('src="$MANAGER_WIDGET/Common/API/Plugin.js"') !== -1 &&
    page.indexOf('Common/API/Widget.js') < page.indexOf('js/runtime/runtime.js'));
check('HTML loads all Runtime manager modules',
    ['tv-manager.js', 'system-manager.js', 'media-manager.js', 'control-manager.js']
        .every((name) => page.indexOf('src="js/runtime/' + name + '"') !== -1));
check('HTML keeps confirmed zero-size rendered OBJECT container',
    /id="music-player-object-container"/.test(page) &&
    /width:0px;height:0px;overflow:hidden/.test(page));
check('HTML keeps the anchor remote-focus target used by Runtime input',
    /<a[^>]+id="remote-focus"[^>]*><\/a>/.test(page));
check('CSS uses fixed manual row viewport without overflow scrolling',
    /\.mp-library-viewport[\s\S]{0,120}height:\s*338px/.test(css) &&
    css.indexOf('overflow: hidden') !== -1 &&
    css.indexOf('overflow: auto') === -1 &&
    css.indexOf('overflow: scroll') === -1);

check('New modules avoid HTML5 Audio and window.Player calls',
    allNewSources.every((source) =>
        !/new\s+Audio\s*\(|HTMLAudioElement|window\.Player\s*\./.test(source)));
check('New modules avoid generic SEF Execute and GetDuration calls',
    allNewSources.every((source) => !/\bExecute\s*\(|\bGetDuration\s*\(/.test(source)));
check('New runtime modules remain ES5-only',
    allNewSources.every((source) =>
        !/\blet\s+[A-Za-z_$]|\bconst\s+[A-Za-z_$]|\bclass\s+[A-Za-z_$]|\basync\s+function\b|\bawait\s|=>|\bPromise\b/.test(source)));
check('Only one Runtime input:key handler; mock key handler is QA-only',
    (ui.match(/runtime\.on\("input:key"/g) || []).length === 1 &&
    /if \(this\.mockMode\)[\s\S]{0,1200}installMockKeys/.test(ui) &&
    /document\.onkeydown\s*=/.test(ui));
check('UI shuts down controller and key listener on unload',
    /window\.onbeforeunload/.test(ui) &&
    /controller\.destroy\(\)/.test(ui) &&
    /runtime\.off\("input:key"/.test(ui));
check('Launching a library file replaces the queue with its whole folder',
    /playLibraryFile:\s*function/.test(ui) &&
    /this\.queue\.setItems\(tracks,\s*selected\)/.test(ui) &&
    /if \(listing\.entries\[index\]\.isDirectory\)[\s\S]{0,120}continue/.test(ui));
check('UI renders supplied metadata and elapsed callback time',
    /MusicMetadata\.create\(track\)/.test(ui) &&
    /mp-meta-duration/.test(ui) &&
    /MusicMetadata\.read\(track/.test(ui));
check('Async metadata results carry a token and path identity guard',
    /this\.metadataRequest\s*\+=\s*1/.test(ui) &&
    /MusicMetadata\.read\(track,\s*function \(meta, token\)/.test(ui) &&
    /token !== request \|\| !self\.isActiveTrack\(track\)/.test(ui));
check('No independent UI currentTrack competes with player state',
    ui.indexOf('currentTrack:') === -1 &&
    /syncLibraryToCurrentTrack:\s*function/.test(ui) &&
    /controller\.state\.track/.test(ui));
check('CSS marks the playing row separately from keyboard focus',
    /\.mp-row-current\s*\{/.test(css) && /\.mp-row-playing\s*\{/.test(css) &&
    /\.mp-duration-source\s*\{/.test(css));
check('Unknown duration no longer uses a moving ruler',
    ui.indexOf('elapsedScaleMs') === -1 &&
    ui.indexOf('ШКАЛА 60 С') === -1 &&
    /mp-progress-elapsed-only/.test(ui) && /mp-progress-elapsed-only/.test(css));
check('All four duration source IDs are defined',
    [runtimeSources[3], runtimeSources[4]].every((source) =>
        source.indexOf('METADATA_DURATION') !== -1 &&
        source.indexOf('PLAYER_DURATION') !== -1 &&
        source.indexOf('OBSERVED_DURATION') !== -1 &&
        source.indexOf('UNKNOWN_DURATION') !== -1));

const diagnosticsHtml = read('file-read-diagnostics.html');
const diagnosticsModule = read('js/runtime/file-read-diagnostics.js');
const diagnosticsScreen = read('js/runtime/file-read-diagnostics-screen.js');
const diagnosticsSources = [diagnosticsModule, diagnosticsScreen];
check('Confirmed USB byte metadata provider is wired into music player',
    page.indexOf('src="js/runtime/usb-metadata-provider.js"') !== -1 &&
    read('js/runtime/usb-metadata-provider.js').indexOf('responseType = "arraybuffer"') !== -1 &&
    read('js/runtime/usb-metadata-provider.js').indexOf('"/dtv/usb/"') !== -1 &&
    !/GetDuration\s*\(|\bExecute\s*\(/.test(read('js/runtime/usb-metadata-provider.js')));
check('File-read diagnostics page is isolated and self-contained',
    diagnosticsHtml.indexOf('src="js/runtime/file-read-diagnostics.js"') !== -1 &&
    diagnosticsHtml.indexOf('src="js/runtime/file-read-diagnostics-screen.js"') !== -1 &&
    diagnosticsHtml.indexOf('href="css/file-read-diagnostics.css"') !== -1 &&
    /id="remote-focus"/.test(diagnosticsHtml));
check('File-read diagnostics never starts playback or calls Execute',
    diagnosticsSources.every((source) =>
        !/SAMSUNG-INFOLINK-PLAYER|InitPlayer\s*\(|StartPlayback\s*\(|\bExecute\s*\(|\bGetDuration\s*\(/.test(source)));
check('File-read diagnostics are ES5-only and read-only',
    diagnosticsSources.every((source) =>
        !/\blet\s+[A-Za-z_$]|\bconst\s+[A-Za-z_$]|=>|\bPromise\b/.test(source)) &&
    diagnosticsModule.indexOf('responseType') !== -1 &&
    diagnosticsModule.indexOf('readDir') !== -1 &&
    diagnosticsModule.indexOf('readAsArrayBuffer') !== -1);
check('Diagnostics HTML loads debug bridge config and transport',
    diagnosticsHtml.indexOf('src="js/debug-bridge-config.js"') !== -1 &&
    diagnosticsHtml.indexOf('src="js/runtime/debug-bridge.js"') !== -1 &&
    diagnosticsHtml.indexOf('id="frd-bridge"') !== -1);
check('All available/unavailable objects are emitted on page load',
    diagnosticsModule.indexOf('setBridge') !== -1 &&
    diagnosticsModule.indexOf('SCREEN_LOADED') !== -1 &&
    diagnosticsModule.indexOf('STATUS_COUNTS') !== -1 &&
    diagnosticsModule.indexOf('flushBridge') !== -1 &&
    diagnosticsScreen.indexOf('scenario: "FILE_READ_DIAGNOSTICS"') !== -1 &&
    diagnosticsScreen.indexOf('endBridgeSession') !== -1);
check('USB listing accepts array-like host objects',
    runtimeSources[1].indexOf('nativeListToArray') !== -1 &&
    diagnosticsModule.indexOf('READ_DIR_SHAPE') !== -1 &&
    diagnosticsModule.indexOf('"/dtv/usb/sda"') !== -1 &&
    diagnosticsModule.indexOf('ENTRY_LIST') !== -1 &&
    diagnosticsModule.indexOf('USB_CANDIDATES') !== -1 &&
    diagnosticsModule.indexOf('isDotEntry') !== -1 &&
    runtimeSources[1].indexOf('name === "." || name === ".."') !== -1);
check('Manual scrolling follows the CSS row height',
    /rowHeight:\s*37/.test(ui) &&
    /getVisibleRows:\s*function/.test(ui) &&
    /container\.clientHeight/.test(ui));

check('Music Player documentation exists',
    fs.existsSync(path.join(REPO, 'docs/architecture/MUSIC_PLAYER.md')));
check('Metadata/progress/library research report exists',
    fs.existsSync(path.join(REPO,
        'docs/research/METADATA_PROGRESS_LIBRARY_RESEARCH.md')));

const widgetlist = fs.readFileSync(path.join(PROJECT, 'widgetlist.xml'), 'utf8');
const zipMatch = widgetlist.match(/<download>([^<]+Svyatogor_1_11_3_file_read_diagnostics_Europe_\d+\.zip)<\/download>/);
const sizeMatch = widgetlist.match(/<compression size="(\d+)" type="zip"\/>/);
const zipDir = path.join(PROJECT, 'Widget');
const zips = fs.existsSync(zipDir) ?
    fs.readdirSync(zipDir).filter((name) =>
        /^Svyatogor_1_11_3_file_read_diagnostics_Europe_\d+\.zip$/.test(name)) : [];
let zipInfo = null;

if (zips.length === 1) {
    const zipPath = path.join(zipDir, zips[0]);
    const listing = execFileSync('unzip', ['-l', zipPath], {encoding: 'utf8'});
    zipInfo = {
        name: zips[0],
        size: fs.statSync(zipPath).size,
        listing: listing
    };
    check('widgetlist.xml points to the Music Player ZIP',
        !!zipMatch && zipMatch[1].indexOf(zips[0]) !== -1, zipMatch && zipMatch[1]);
    check('widgetlist.xml size matches the ZIP file',
        !!sizeMatch && Number(sizeMatch[1]) === zipInfo.size,
        sizeMatch && {declared: Number(sizeMatch[1]), actual: zipInfo.size});
    for (const required of [
        'music-player.html',
        'js/music-player.js',
        'js/runtime/music-player-state.js',
        'js/runtime/music-library.js',
        'js/runtime/music-queue.js',
        'js/runtime/music-player-controller.js',
        'js/runtime/music-metadata.js',
        'js/id3.js',
        'css/music-player.css',
        'file-read-diagnostics.html',
        'js/runtime/file-read-diagnostics.js',
        'js/runtime/file-read-diagnostics-screen.js',
        'css/file-read-diagnostics.css',
        'fixtures/file-read-probe.txt'
    ]) {
        check('ZIP contains ' + required, listing.indexOf(required) !== -1);
    }
    check('ZIP keeps existing USB Media Browser and Player Discovery',
        listing.indexOf('contentsmgr-media.js') !== -1 &&
        listing.indexOf('player-native-probe.js') !== -1);
} else {
    check('Music Player ZIP is built exactly once', false, zips);
}

const passed = results.filter((result) => result.pass).length;
console.log(`music-player-integration-audit ${passed}/${results.length}`);
for (const result of results) {
    if (!result.pass) {
        console.log('FAIL:', result.name, JSON.stringify(result.observed));
    }
}
process.exit(passed === results.length ? 0 : 1);
