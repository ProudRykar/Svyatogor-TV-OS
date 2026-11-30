# Svyatogor Music Player — metadata, duration, progress and library sync

Status labels used below:

- `CONFIRMED_ON_TV` — directly observed on UE32ES6307, firmware
  `T-MST10PDEUC-2007.0`.
- `REA_VERIFIED` — verified in archived reverse-engineering findings or in the
  shipped native artifacts; not a widget-side proof.
- `STUB_ONLY` — verified in Node/VM or browser QA stubs only.
- `UNCONFIRMED` — documented elsewhere or hypothesized, but not confirmed for
  this widget path on this TV.

A live decompiler-backed REA session could not be used in this pass: the
installed Ghidra is `12.1.2`, while the provider requires `>=12.2`. Archived REA
notes, REA's portable ELF export reader and local static artifact checks were
used instead. No claim in this report upgrades a stub result to a TV result.

## 1. Sources reviewed

| Source | What it contributed |
|---|---|
| `docs/research/PLAYER_API_DISCOVERY.md` | Native Player object discovery, confirmed methods/callback names, status vocabulary. |
| `docs/research/ORSAY_FULL_FILESYSTEM_RESEARCH.md` | FileSystem contract, documented Player API limits, no metadata methods. |
| `docs/research/ORSAY_PRIVATE_API_REA_FINDINGS.md` | Private `ContentsMgr`, `AllShare`, `Storage` and SEF findings. |
| `docs/research/CONTENTSMGR_STAGE2_USB_MEDIA_BROWSER.md` | `CreateBrowser`, `GetMetadataFieldCount`, field-ID caveats, thumbnail writes. |
| `docs/research/SVYATOGOR_REVERSE_ENGINEERING_KNOWLEDGE_BASE.md`, §20.3 | AllShare/DLNA API documentation boundaries for 2012 models. |
| Local `PlayerPlugin_copy.so` string check | Player method/callback strings; no title/artist/album/cover strings. |
| REA portable ELF export reader on shipped `libPlayerPlugin.so` | `REA_VERIFIED` export symbols `GetDuration`, `GetLiveDuration`, `GetCurrentBitrates`, `GetAvailableBitrates`; no metadata getters. Evidence `ev_f9fa41c78016492dfdbb317ff82845548699cfe74574aeda471f1d8f50586bdf`. |
| Local `sef_copy.so` string check | `CM_METADATA_*` constants and `GetMetadataField`/`GetValue`/thumbnail strings. |
| Official-style API snippets found by web search | `OnStreamInfoReady` description and later-generation `AudioItem` getters; both remain unconfirmed for this widget path. |
| Earlier physical-TV diagnostic sessions | `InitPlayer → 1`, `StartPlayback → 1`, 12 installed callbacks, audible MP3, empty `OnStreamInfoReady`, `GetDuration() → 0`, increasing `OnCurrentPlayTime` in milliseconds. |

## 2. How Samsung Link / Smart Hub obtains metadata

`CONFIRMED_ON_TV` / TV documentation only: the built-in AllShare Play UI can
browse and play Videos, Photos and Music from USB, PCs and DLNA devices. Its
internal media stack therefore has access to DLNA metadata and/or file tags,
but this is the TV application, not a published widget API.

`DOCUMENTED, UNCONFIRMED for this widget`: AllShare API Reference ASF 0.4
(SDK 3.5, 2012 models) documents `device`, `devicefinder`, `item`,
`mediasharing`, `provider` and discovery of media providers. Later ASF 1.5
documents `AudioItem.getAlbumArt()`, `getAlbumTitle()`, `getArtist()` and
`getDuration()`, but targets SDK 4.5+ generations. Neither reference proves
that `music-player.html` on `T-MST10PDEUC-2007.0` can call those objects.

`UNCONFIRMED`: no Samsung Link launch ID, DLNA browse binding or widget-side
`AudioItem` object was found for this firmware. The app does not use DLNA,
network metadata services or any undocumented AllShare factory.

## 3. Widget-accessible APIs

### Native Player — `CONFIRMED_ON_TV`

```text
clsid:SAMSUNG-INFOLINK-PLAYER
InitPlayer(path), StartPlayback(), Stop(), Pause(), Resume()
OnStreamInfoReady, OnBufferingStart, OnBufferingProgress, OnBufferingComplete,
OnCurrentPlayTime, OnRenderingComplete, OnRenderError, OnStreamNotFound,
OnConnectionFailed, OnAuthenticationFailed, OnNetworkDisconnected, OnEOF
```

Only these five methods are allow-listed. `GetDuration()` is never called: it
returned `0` on the TV. `OnStreamInfoReady` arrived with empty arguments in
diagnostic session `PAD-20261130-003627-667901`; the shipped
`libPlayerPlugin.so` contains no title/artist/album/genre/cover getter strings.
REA's portable ELF export reader additionally confirms `GetLiveDuration`,
`GetCurrentBitrates` and `GetAvailableBitrates` as native C++ exports
(`REA_VERIFIED`), but no widget JS binding or usable local-file duration rule
was verified, so none is called. Player callbacks are playback/stream state,
not metadata fields.

### FileSystem — `CONFIRMED_ON_TV`

`FileSystem.readDir` returns entries with `name`, `isDir`, `size` and time
fields. The only decoded `openFile` path reads text from `$WIDGET/config.xml`.
A later TV run confirmed that an asynchronous XMLHttpRequest GET with
`responseType = "arraybuffer"` reads a real USB MP3 through `/dtv/usb/...`;
the firmware accepts but ignores the Range header and returns the whole file.
The first bytes are a valid ID3v2 tag (`49 44 33 ... TIT2`). This is the byte
source used by `usb-metadata-provider.js`; no native byte-read method is
claimed.

### ContentsMgr / SEF — `REA_VERIFIED`, not widget-accessible

Archived REA findings identify private methods `GetMetadataFieldCount`,
`GetMetadataField`, `GetValue`, `CreateBrowser`, `GetThumbnailPath` and
`CM_METADATA_TITLE/ARTIST/ALBUM/GENRE/YEAR/DURATION/...` strings in shipped
artifacts. However:

- no confirmed binding maps a browser item to a specific USB file path;
- no widget-side `CreateBrowser` call was verified for this app;
- `GetThumbnailPath` writes a file, which is outside the allowed contract;
- generic SEF `Open`/`Execute` remains `UNCONFIRMED` and locked.

These APIs are not used.

## 4. Fields and their real sources

| Field | Source available to this app | Status |
|---|---|---|
| Title | ID3 `TIT2` supplied by provider/tags; filename only with `ИМЯ ФАЙЛА` badge | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Artist, Album | ID3 `TPE1`, `TALB`; never filename-derived | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Album artist, Composer | ID3 `TPE2`, `TCOM` | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Genre, Year, Track | ID3 `TCON`, `TDRC`/`TYER`, `TRCK` | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Encoder, Copyright, Comment | ID3 `TENC`, `TCOP`, `COMM` | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Cover art | ID3 `APIC` bytes supplied by provider; otherwise vinyl placeholder | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Frame count | Real parsed ID3 frame count | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Duration | `ID3 TLEN`, explicit provider value, MP3 frame estimate over supplied bytes, or observed end time | `CONFIRMED_IN_CODE` / `STUB_ONLY` |
| Elapsed time | `OnCurrentPlayTime`, milliseconds confirmed on TV | source `CONFIRMED_ON_TV`; new app TV run pending |
| Format, size | `FileSystem.readDir` entry metadata | `CONFIRMED_ON_TV` |

With no supplied tags the UI shows `Неизвестно` / `—` / `--:--`. No value is
invented from a filename, folder name, file size or network lookup.

## 5. Limitations and rejected paths

- `GetDuration()` is unusable: TV returned `0`; it is never called.
- `OnStreamInfoReady` has no metadata payload on this firmware.
- `FileSystem.readDir` has no bytes, but XHR `arraybuffer` on a USB MP3 path
  is `CONFIRMED_ON_TV`; real ID3 parsing through that provider is pending a
  music-player TV run.
- PlayerPlugin has no native metadata getter; only `GetDuration`,
  `GetVideoResolution`, bitrate getters and state callbacks.
- ContentsMgr metadata constants are `REA_VERIFIED` but not file-bound and not
  exposed to the widget; thumbnail retrieval writes files.
- AAC/M4A/WAV/WMA/OGG/FLAC decoding is `UNCONFIRMED`; only MP3 playback is
  user-confirmed. Extensions in the library are UI hints only.
- A periodic time callback is not a total duration. The previous app had no
  confirmed end time, so progress could not legitimately reach 100% at stop.
- Auto-advance after `OnRenderingComplete` is implemented but TV-verification
  is still pending.

## 6. Implemented changes

- `js/id3.js`: parses `TCOM`, `TENC`, `TCOP` and `COMM` in addition to existing
  ID3v1/v2 fields; accepts numeric-string `TLEN`; estimates MPEG Layer III
  duration only from supplied bytes and marks it `durationEstimated`.
- `js/runtime/music-metadata.js`: adds album artist, composer, encoder,
  copyright, comment, frame lines and explicit `durationSource`
  (`ID3 TLEN`, `ОЦЕНКА MP3`, `НАБЛЮДЁНО ТВ`, `НЕИЗВЕСТНО`). `read()` accepts a
  token and returns it with the callback.
- `js/music-player.js`: removed the parallel UI `currentTrack`; all metadata
  callbacks are guarded by request token **and** active controller path. Stale
  meta/cover maps are cleared before a new play. The now-playing card shows
  extended fields and the labelled duration source. `syncLibraryToCurrentTrack`
  moves selection/scroll to `controller.state.track` for manual, auto and
  transport changes. A `.mp-row-current` marker is independent of keyboard
  focus.
- `js/runtime/music-player-controller.js`: `OnCurrentPlayTime` is ignored in
  `PAUSED`, `STOPPED`, `COMPLETED` and `ERROR`; the final real time before
  `OnRenderingComplete` is stored as an observed duration for that path and
  reused on replay. No independent progress timer exists.
- UI completion sets progress to 100% because `OnRenderingComplete` is
  confirmed end-of-media evidence; pause freezes and stop resets progress.
- When no numeric total exists, the same `OnCurrentPlayTime` value moves a
  labelled 60-second elapsed ruler (`ЦИКЛ N · НЕ ДЛИТЕЛЬНОСТЬ`). The duration
  readout remains `--:--`; this is not a percentage and not an invented total.

## 7. Local verification

All results below are PC/stub checks only:

- `music-player-audit`: `56/56` (VM modules with QA stubs).
- `music-player-integration-audit`: `43/43`, including ZIP/size/`widgetlist.xml`
  verification.
- `music-player-qa`: `42/42 · STUB_ONLY` (browser stubs, no real USB/Player).
- `id3-parser.test.js`: `6/6` (locally generated ID3 fixtures).
- New archive: `Svyatogor_1_11_2_elapsed_progress_Europe_20261130.zip`,
  `490640` bytes, SHA-256
  `aca65a12cdc34d1ba24a9b2acdc54ffa3dd171b2031d0d75d688c2e28ecb6b9a`.
- ES5 check: no `let`, `const`, arrows, `Promise`, `fetch`, Flexbox/Grid or
  modern CSS animations in the changed runtime/UI sources.
- Safety check: no `Execute`, `GetDuration`, network metadata, USB write or
  arbitrary native call in the changed sources.

The stub QA explicitly verifies a late provider callback for the previous path
cannot replace the next track, string `TLEN` drives proportional progress,
an unknown total produces the labelled 60-second elapsed ruler with a moving
fill and a frozen fill while paused, `OnRenderingComplete` reaches 100%, and
NEXT moves the library highlight to the player-state track.

## 8. Physical-TV acceptance plan and conclusion

Install the new ZIP and run these scenarios on UE32ES6307; nothing below has
been executed on hardware in this pass:

1. Open **Музыка с USB → Svyatogor Music Player**, enter a Cyrillic folder and
   play an MP3. Expect no `MOCK MODE`, audible playback, hidden diagnostics only.
2. With no verified byte provider, expect `Неизвестно` artist/album, `—` other
   fields, `--:--` duration and `ИМЯ ФАЙЛА` badge where applicable. The strip
   must still move as a labelled 60-second elapsed ruler, not as a percentage.
3. Press PAUSE/PLAY: elapsed time and the ruler must freeze, then resume from
   the same native time without jumping.
4. Press STOP: elapsed becomes `--:--`, progress returns to 0%.
5. Press NEXT/PREVIOUS: clear old playing row, highlight the new row and scroll
   if the new track is outside the manual viewport.
6. Let a track finish: progress reaches 100%, sequence mode advances, and a
   replay of the same path uses the labelled observed duration if no tag exists.
7. Confirm RETURN/EXIT still work and no diagnostic IDs are visible.

Conclusion: the real, honest metadata path is the explicit provider/tag hook;
native Player and confirmed FileSystem APIs cannot supply tags on this firmware.
Duration still uses only real playback evidence or clearly labelled calculations
over supplied bytes; with no total available the bar is an explicitly labelled
elapsed-time ruler, never a fake percentage. Library highlight has one owner:
player state. All hardware acceptance items remain `UNCONFIRMED` until the
scenarios above are run on the TV.

## 9. Addendum — JS byte access, explicit duration sources and file-read diagnostics

Status labels are the same as above. No physical TV run was performed in this
stage; every local browser and VM result is `STUB_ONLY`.

### 9.1 JavaScript methods that could read file bytes

Four widget-side routes were considered:

1. `FileSystem` host object methods — `readDir` is `CONFIRMED_ON_TV`; binary
   `read`/`readFile` on USB remains `UNCONFIRMED`.
2. `XMLHttpRequest` with `responseType = "arraybuffer"` — supported by the
   shipped WebKit engine at the C++ binding level (`REA_VERIFIED` in the
   exported `webkit_copy.so` symbols: `JSXMLHttpRequest`,
   `XMLHttpRequest::responseType`, `JSArrayBuffer`, `JSFileReader`,
   `FileReader::readAsArrayBuffer`), but widget access to a USB path is
   `UNCONFIRMED`.
3. `FileReader.readAsArrayBuffer` — engine support is `REA_VERIFIED`, but a
   `Blob` cannot be constructed from a USB path by any confirmed API here.
4. Native Player/SEF `Execute` — not used; generic `Execute` is
   `UNCONFIRMED` and forbidden by this project's safety rules.

The widget-side diagnostic page now reports all four capability classes
without inventing a working byte reader.

### 9.2 Real TV results

No new physical run happened in this pass. The previous TV facts remain the
only `CONFIRMED_ON_TV` results: `InitPlayer → 1`, `StartPlayback → 1`,
audible MP3, `Stop`, `Pause`/`Resume`, twelve callbacks, increasing
`OnCurrentPlayTime` in milliseconds, empty `OnStreamInfoReady`, `GetDuration → 0`,
and `FileSystem.readDir` returning directory entries only.

### 9.3 Confirmed and unconfirmed APIs

- `REA_VERIFIED`: `PlayerPlugin_copy.so` exports `GetDuration`,
  `GetLiveDuration`, `GetCurrentBitrates`, `GetAvailableBitrates`; no widget
  binding or local-file interpretation was confirmed. None are called.
- `REA_VERIFIED`: shipped `webkit_copy.so` contains JS bindings for
  `FileReader`, `ArrayBuffer` and `XMLHttpRequest.responseType`. This proves
  engine implementation, not USB authorization.
- `REA_VERIFIED`: `fs_plugin.so` exports native `NSPlFileSystem` methods,
  but no widget-visible method table or MP3 byte read was confirmed.
- `UNCONFIRMED`: `pluginObjectStorage`, `GetUSBDeviceID`,
  `GetUSBMountPath`, SEF `Execute`, `sf.service.USB`, and USB XHR.
- `UNVERIFIED_ON_UE32ES6307`: AllShare Play / Samsung Link (`36_allshare`)
  is registered in the system-apps provider from community evidence only.
  Samsung's ASFService `duration` property belongs to DLNA-shared media, not
  to this app's local USB path. Without the installed widget package from the
  television there is no evidence to copy from it.

### 9.4 ID3 result

The ID3 parser remains unchanged and `STUB_ONLY` at browser level:
`6/6` parser tests and provider-driven tag display pass. Real ID3 on TV is
still `UNCONFIRMED` because no confirmed byte reader exists. The new
diagnostic page provides ENTER-gated probes for a discovered USB TXT and the
first 1024 bytes of a discovered MP3; it never runs them automatically.

### 9.5 Duration separation

Four explicit source IDs now exist in `music-metadata.js` and
`music-player-controller.js`: `METADATA_DURATION`, `PLAYER_DURATION`,
`OBSERVED_DURATION`, `UNKNOWN_DURATION`. Priority is metadata → player →
observed → unknown. `PLAYER_DURATION` is defined but never populated because
no confirmed Player API is used. `OBSERVED_DURATION` is the last real
`OnCurrentPlayTime` before completion, is labelled approximate with `~`, and
never replaces a real TLEN/provider duration.

### 9.6 Progress result

The 60-second ruler was removed. With `METADATA_DURATION` or
`PLAYER_DURATION`, the strip is proportional. With `OBSERVED_DURATION` or
`UNKNOWN_DURATION`, the strip is inactive and only elapsed time moves;
the source line says `ТОЛЬКО ВРЕМЯ`. Pause freezes elapsed time, resume
continues, stop resets, track change resets, and `OnRenderingComplete`
moves a known strip to 100%. All of this is `STUB_ONLY`.

### 9.7 Library sync result

One player-owned state source remains: `controller.state.track`. A new QA
case plays A, fires `OnRenderingComplete` for A, waits for automatic advance
to B, and verifies that exactly one `.mp-row-current` exists, it is B, and
A no longer has the marker. Manual Previous and Next checks were kept.

### 9.8 Changed files

- `js/runtime/music-metadata.js`: duration kinds, priority selector and
  labelled duration snapshots.
- `js/runtime/music-player-controller.js`: observed duration is now
  `OBSERVED_DURATION` only; tags win over observations.
- `js/music-player.js`, `music-player.html`, `css/music-player.css`:
  elapsed-only UI when total is unknown.
- `js/runtime/file-read-diagnostics.js`,
  `js/runtime/file-read-diagnostics-screen.js`,
  `file-read-diagnostics.html`, `css/file-read-diagnostics.css`,
  `fixtures/file-read-probe.txt`: isolated read-only diagnostics screen.
- `js/sections.js`, `build-zip.sh`, `widgetlist.xml`: navigation and build.
- QA/audit files updated for A → B sync and new source IDs.

### 9.9 New build

`Svyatogor_1_11_3_file_read_diagnostics_Europe_20261130.zip`, size `509548`,
SHA-256
`a87ab91f950747b9f85adef61ccfd49caefb8db94714fcfb18012379e413a61a`.

Local results: `music-player-audit 59/59`,
`music-player-integration-audit 53/53`, `music-player-qa 44/44 · STUB_ONLY`,
`id3-parser.test.js 6/6`. REA evidence bundle:
`/tmp/opencode/rea-file-read-final-investigation.json`. No commit, push or
merge was performed.

### 9.10 Debug bridge on page entry

`file-read-diagnostics.html` now loads `debug-bridge-config.js` and
`debug-bridge.js`. On load the screen calls `init({scenario: "FILE_READ_DIAGNOSTICS"})`,
attaches the bridge to the diagnostic module, emits `SCREEN_LOADED` with the
complete row list of available/unavailable objects and `STATUS_COUNTS`, then
flushes to the configured PC collector. ENTER-gated USB probes emit
`USB_XHR_RESULT`; page exit emits a session end and flush. This is transport
behaviour only: `CONFIRMED_ON_TV` still requires the physical run. The config
contains the existing local endpoint/token and is excluded from event payloads.

### 9.11 Real TV bridge session PAD-20261130-095214-034331

`CONFIRMED_ON_TV`: the configured collector received `SCREEN_LOADED`,
`STATUS_COUNTS` and the session envelope with `direction: TV_TO_PC_ONLY`.
The bridge reported `enabled=true`, `ready=true`,
`reason=READY · XMLHttpRequest`, `transportKind=XMLHttpRequest`,
`endpointSet=true`, `dropped=0`, `failed=0`, `errors=[]`.

`CONFIRMED_ON_TV` from the received rows: `ArrayBuffer + Uint8Array`,
`Blob + FileReader`, `XMLHttpRequest.responseType`, widget-local TXT XHR and
widget-local binary XHR all succeeded. `new FileSystem()` succeeded and
`openCommonFile` is a function. `readDir("$USB_DIR")` and
`readDir("/dtv/usb/")` returned `object`; the strict `Array` check in that
build classified them as `ОШИБКА`, so no USB file candidate was produced.
`openFile("$WIDGET/config.xml")` failed with an empty error string,
`sf.core.readFile` and `pluginObjectStorage` were absent.

`UNCONFIRMED`: the exact shape of the `object` returned by `readDir`.
The rebuilt diagnostics now emit `READ_DIR_SHAPE` with tag, length, size,
`item`/`get`, enumerable keys and converted entry count; it also probes the
already confirmed `/dtv/usb/sda` mount. `MusicLibrary.readDirRaw` now accepts
array-like host lists (`length` + indices, `item(i)`, `get(i)`, `size()`), so
the same native result can feed the real library without guessing entries.
Physical re-run is still required; no byte-level USB read is claimed.

### 9.12 Real TV bridge session PAD-20261130-101159-942002

`CONFIRMED_ON_TV`: `READ_DIR_SHAPE`, `SCREEN_LOADED`, `STATUS_COUNTS` and the
session envelope arrived at the collector. `$USB_DIR` and `/dtv/usb/` remain
opaque host objects with no enumerable entries and no accessible shape.
`/dtv/usb/sda` returned a real JavaScript array with 9 entries and real
directory names: `System Volume Information`, `Noize MC`, `ZMEY GORYNICH` and
`АнимациЯ`. This confirms widget-visible USB directory metadata on
UE32ES6307.

`CONFIRMED_ON_TV` problem in the tested build: the first real child probe
selected `.`, so it re-read `/dtv/usb/sda/.` and produced no USB file
candidate. The rebuilt diagnostics skip `.`/`..` and system folders, probe up
to 12 real child directories, emit `ENTRY_LIST` with every name/isDir/size and
emit `USB_CANDIDATES` with the first TXT/MP3 paths. `MusicLibrary.toEntry()`
also drops `.` and `..`, so the real library no longer shows them.

`UNCONFIRMED`: which concrete MP3 path is found on the next run and whether
ENTER-gated `XMLHttpRequest` can return USB bytes. No byte-level read is
claimed yet.

### 9.13 Real TV bridge session PAD-20261130-101541-990766

`CONFIRMED_ON_TV`: the collector received `READ_DIR_SHAPE`, four `ENTRY_LIST`
events, `USB_CANDIDATES`, `SCREEN_LOADED`, `STATUS_COUNTS` and `USB_XHR_RESULT`.
`/dtv/usb/sda` and all probed subdirectories returned real JavaScript arrays.
Real MP3 names and sizes were observed in `/dtv/usb/sda/АнимациЯ`, including
`АнимациЯ - Ильич.mp3` with size `8250975`.

`CONFIRMED_ON_TV`: `USB_XHR_RESULT` for
`/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3` returned `readyState 4`, `HTTP
200` and `ArrayBuffer 8250975 B`. The first 16 bytes were
`49 44 33 03 00 00 00 05 1f 76 54 49 54 32 00 00`, i.e. ID3v2.3 with a TIT2
frame. This confirms real USB MP3 byte access through XMLHttpRequest on this
firmware. The Range header `bytes=0-1023` was ignored: the response was the
whole file.

`CONFIRMED_IN_CODE` / `STUB_ONLY`: `usb-metadata-provider.js` performs an
asynchronous GET with `responseType = "arraybuffer"` and a Range header, then
passes the bytes to `SvyatogorID3.parse` through `MusicMetadata.read`. No
Player method, SEF Execute, USB write or network metadata service is used.
A physical music-player run of this provider is still required before claiming
that tag fields are displayed on TV.
