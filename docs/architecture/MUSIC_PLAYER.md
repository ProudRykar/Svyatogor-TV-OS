# Svyatogor Music Player

Full music application for Samsung UE32ES6307 (Orsay, legacy WebKit, 960×540).
It replaces diagnostic-only `PLAYER_NATIVE_PROBE` usage with a user-facing
library, queue and native playback screen while keeping all diagnostic modules
unchanged.

Status vocabulary follows the project convention:
`CONFIRMED_ON_TV`, `REA_VERIFIED`, `CONFIRMED_IN_CODE`, `STUB_ONLY`,
`UNCONFIRMED`.

## 1. Architecture

```text
Music Player UI (js/music-player.js)
        |
        +--> MusicPlayerState  (single playback state source)
        |
        +--> MusicLibrary      (read-only USB FileSystem.readDir)
        |
        +--> MusicQueue        (folder queue, modes, current index)
        |
        +--> MusicMetadata     (ID3 tags when supplied, filename fallback)
        |
        +--> MusicPlayerController
                 |
                 +--> clsid:SAMSUNG-INFOLINK-PLAYER
                        InitPlayer / StartPlayback / Stop / Pause / Resume
                        PlayerEvtListener.OnXxx string callback paths
```

Each box is an isolated ES5 module under `tv/shell/orsay/js/runtime/`. The UI
controller owns one `Runtime input:key` listener and renders one two-column
screen (`library` / `controls` zones); it owns no native call and no USB read
logic. The queue stays internal for Next/Previous and folder playback.

### Files

New runtime modules:

- `js/runtime/music-player-state.js` — state enum and transition record.
- `js/runtime/music-library.js` — bounded USB root discovery, cached directory
  listing, extension filtering and error handling.
- `js/runtime/music-queue.js` — queue order, next/previous, repeat-one,
  removal and clear.
- `js/runtime/music-player-controller.js` — Direct Native Player lifecycle,
  callback contract, generation guards and call log.
- `js/runtime/music-metadata.js` — display metadata model: supplied ID3 tags,
  labelled filename fallback, size/format and `OnCurrentPlayTime` elapsed time.
  Async reads carry a token so a late result cannot replace the next track.
- `js/id3.js` — ES5 ID3v1/v2 parser, reused when a caller supplies bytes. It
  exposes `TIT2/TPE1/TALB/TPE2/TCOM/TCON/TRCK/TDRC/TYER/TLEN/TENC/TCOP/COMM`
  and estimates MP3 duration from frame headers only over supplied bytes.

New screen files:

- `music-player.html` — page and hidden NPAPI container.
- `js/music-player.js` — UI controller and remote navigation.
- `css/music-player.css` — fixed 960×540 layout with manual row scrolling.

New tests and docs:

- `tests/audit/music-player-audit.js` — isolated VM checks (`STUB_ONLY`).
- `tests/audit/music-player-integration-audit.js` — static integration and ZIP
  checks.
- `tests/visual-qa/music-player-qa.js` — local browser QA (`STUB_ONLY`).
- `docs/architecture/MUSIC_PLAYER.md` — this document.
- `docs/research/METADATA_PROGRESS_LIBRARY_RESEARCH.md` — 8-section metadata,
  duration, progress and library-sync report with evidence labels.

Integrated existing files:

- `js/runtime/svyatogor-apps.js` — registers `music-player` descriptor.
- `js/sections.js` — adds the app to the USB Music section and runtime labels.
- `build-zip.sh` — includes `music-player.html`.

No existing USB Media Browser, FileSystem diagnostic, Player API Discovery,
Debug Bridge, test or docstring was removed or rewritten.

## 2. USB library

`MusicLibrary` uses the acquisition order already confirmed by USB Media Browser
and the successful TV probe:

1. bare `FileSystem`;
2. `window.FileSystem`;
3. `self.FileSystem`;
4. `top.FileSystem`.

For each candidate, a direct `readDir` function is preferred; otherwise a
guarded `new FileSystem()` is attempted, including host objects reported as
`object` by Orsay JSC.

Root discovery is bounded:

- read `/dtv/usb/` once and use only directory entries returned by native code;
- if that fails, probe at most eight mount names and accept one only when
  `readDir` succeeds;
- no fixed drive letter is assumed, no recursive scan and no background
  polling is performed.

Each directory listing is cached until GREEN refresh. Native `name` and
`isDir` fields are used; `..`, names containing separators and malformed
entries are rejected. Cyrillic names pass through unchanged.

Extensions shown as music candidates: MP3, AAC, M4A, WAV, WMA, OGG, FLAC.
Unknown files remain visible as `ФАЙЛ · ФОРМАТ НЕ ПРОВЕРЕН`; attempting to play
one produces a clear message instead of a native call. This list is a UI hint,
not a claim that the hardware decoder supports every format.

## 3. Native Player lifecycle

Object creation uses the TV-proven form:

```html
<OBJECT id="music-player-native"
        classid="clsid:SAMSUNG-INFOLINK-PLAYER"
        style="width:0px;height:0px;display:block;"></OBJECT>
```

The OBJECT is inserted only on the first user playback action, into a rendered
zero-size container. `display:none` and `createElement` positioning were
rejected because they did not expose scriptable methods on the TV.

Callbacks are installed with the firmware contract confirmed on TV:

```javascript
player.OnStreamInfoReady = "PlayerEvtListener.OnStreamInfoReady";
window.PlayerEvtListener.OnStreamInfoReady = function () { /* handler */ };
```

Twelve confirmed handlers are installed. Assigning JS functions directly to
the OBJECT caused the earlier diagnostic hard-kill and is never repeated.

Confirmed native methods only:

```text
InitPlayer(filePath)  → returned 1 on TV
StartPlayback()       → returned 1 on TV
Stop()                → user-confirmed lifecycle
Pause()               → user-confirmed lifecycle
Resume()              → user-confirmed lifecycle
```

`GetDuration()` returned `0` and is not called by the application. Generic SEF
`Execute`, `window.Player`, HTML5 Audio, network streams and file writes are
not used. A call allow-list in the controller blocks every other method.

`InitPlayer` return value alone is not treated as proof of playback. The state
machine moves to `PLAYING` only on `OnBufferingComplete` or increasing
`OnCurrentPlayTime`. `OnRenderingComplete` moves to `COMPLETED` and, in
sequence mode, schedules one guarded advance. Native errors move to `ERROR`.

A generation counter increments on every play/stop. Since the native Player
has no session identifier, stale callback filtering is best-effort: decreasing
`OnCurrentPlayTime` values are ignored, and completion advances only if the
generation and `COMPLETED` state still match after the guarded timer.

## 4. States

```text
IDLE → INITIALIZING → BUFFERING → PLAYING ⇄ PAUSED
                                      ↓
                                  COMPLETED → next track (sequence mode)
                                      ↓
                                    ERROR

Any active state → STOPPED via Stop() (or controller destroy)
```

The UI shows state, generation, last callback, current track and file path.

## 5. Queue

- ENTER on a file in the library replaces the queue with **all file rows in the
  current folder** (directories are not included), starting at the selected
  file. Unknown formats stay in the queue as visible rows and are blocked with
  a message when selected.
- The queue is internal: no queue tab is user-visible. Previous/Next use the
  queue order, and the player card exposes toggle, Stop, Previous and Next.
- Modes: `sequence` (wrap around), `repeat-one` (same track).
- Removing the current track keeps the index inside the remaining list;
  clearing sets `currentIndex = -1`. The library highlight follows
  `controller.state.track`, not a parallel UI `currentTrack`.
- Only the current folder is loaded; root discovery and listing remain bounded
  by `MusicLibrary`.

## 6. Remote control

One `Runtime input:key` route is used; no second global key handler is created
on the TV.

| Key | Action |
| --- | --- |
| UP / DOWN | move library row or transport focus by zone |
| RIGHT | from library enter transport controls; inside controls move right |
| LEFT | move transport focus left; from first button return to library |
| ENTER | open folder, play file or activate focused control |
| PLAY / PAUSE / STOP | transport actions |
| PREVIOUS / NEXT (or RW / FF) | queue track switching |
| GREEN | refresh current library directory |
| YELLOW / BLUE | page scroll up / down |
| RETURN | up one folder, or return from controls to library |
| EXIT | return to USB Music section |

Rows are translated inside a fixed viewport; CSS `overflow` scrolling is not
relied upon. No mouse dependency exists.

## 7. Metadata, duration and progress

The now-playing card shows only values with a real source:

- title from ID3 `TIT2`; a filename is shown only with the explicit
  `ИМЯ ФАЙЛА` badge, never as artist or album;
- artist `TPE1`, album `TALB`, album artist `TPE2`, composer `TCOM`, genre
  `TCON`, year `TDRC`/`TYER`, track `TRCK`, encoder `TENC`, copyright `TCOP`,
  comment `COMM`, cover `APIC` and the real ID3 frame count when supplied;
- elapsed time only from `OnCurrentPlayTime` (milliseconds confirmed on TV);
- duration only from labelled sources: `ID3 TLEN`, an explicit provider value,
  `ОЦЕНКА MP3` computed from supplied MPEG Layer III frames, or
  `НАБЛЮДЁНО ТВ` learned from the final `OnCurrentPlayTime` before
  `OnRenderingComplete`;
- format and file size from the USB listing.

`SvyatogorID3.parse(bytes)` is used when bytes are supplied through
`track.tags` or `window.MusicMetadataProvider.read(path, done)`. The confirmed
`FileSystem.readDir` API exposes names and sizes only, but a later TV run
confirmed that an asynchronous XMLHttpRequest GET with `responseType =
"arraybuffer"` returns a real USB MP3 and its ID3 bytes. The Range header is
ignored by this firmware, so the whole file arrives; the provider passes those
bytes to the parser unchanged. No native command, network metadata service or
file write is used. Without bytes the UI stays honest: artist/album are
`Неизвестно`, other fields are `—`, and duration is `--:--`.

Every metadata read carries an incrementing token. The callback applies data
only when the token matches and the path is still the controller's active
track, so a slow provider cannot overwrite the next track.

Progress has exactly one source: `OnCurrentPlayTime`. There is no independent
UI timer. Time callbacks are ignored while `PAUSED`, `STOPPED`, `COMPLETED` or
`ERROR`, so pause freezes the bar and resume continues from the same value.
`Stop()` resets progress to unknown. On `OnRenderingComplete` the bar moves to
100% because completion is confirmed evidence of the end of media.

When a real total is known (`ID3 TLEN`, provider value, MP3 frame estimate or a
previously observed end time) the bar is a percentage of that total. When no
total exists, the strip stays inactive and only the numeric elapsed time is
shown with `UNKNOWN_DURATION · ТОЛЬКО ВРЕМЯ`. There is no moving position-like
slider, no false percentage and no invented total.

No unverified native metadata method is called. `GetDuration()` returned `0`
and remains `UNCONFIRMED`; it is never called. REA export-table inspection
(`ev_f9fa41c78016492dfdbb317ff82845548699cfe74574aeda471f1d8f50586bdf`) shows
`GetDuration`, `GetLiveDuration`, `GetCurrentBitrates` and
`GetAvailableBitrates` as C++ exports in `libPlayerPlugin.so`, but no widget JS
binding or usable local-file semantics was verified. They are not called.
Native metadata retrieval is `UNCONFIRMED` on this firmware.

## 8. Safety

- No file write, delete, move or upload.
- No external stream, network service or conversion.
- No automatic playback on page load.
- NPAPI OBJECT is created only after a user action and removed on exit.
- All callbacks are replaced with inert functions on destroy; timers are
  cleared and the Runtime key listener is detached.
- Debug Bridge is not required and is not contacted by this application.

## 9. Status of functions

| Function | Status |
| --- | --- |
| FileSystem acquisition via `new FileSystem()` | `CONFIRMED_ON_TV` |
| Bounded root discovery from `/dtv/usb/` | `CONFIRMED_IN_CODE` · TV run pending for this app |
| Cyrillic file names | `CONFIRMED_ON_TV` (Media Browser/probe artifact) |
| MP3 playback via Direct Player | `CONFIRMED_ON_TV` (diagnostic probe + user) |
| Stop, Pause, Resume, reinitialize | `CONFIRMED_ON_TV` (user) |
| Callback string paths | `CONFIRMED_ON_TV` |
| Queue and state machine in the new app | `CONFIRMED_IN_CODE` / `STUB_ONLY` tests |
| Folder queue from the launched directory | `CONFIRMED_IN_CODE` / `STUB_ONLY` tests |
| USB MP3 bytes via XHR `arraybuffer` | `CONFIRMED_ON_TV` (diagnostic bridge session) |
| ID3 display when bytes/tags are supplied | `CONFIRMED_IN_CODE` / `STUB_ONLY` tests; byte source now `CONFIRMED_ON_TV` |
| MP3 frame duration estimate over supplied bytes | `CONFIRMED_IN_CODE` / `STUB_ONLY` tests |
| Stale async metadata token/path guard | `CONFIRMED_IN_CODE` / `STUB_ONLY` tests |
| Progress only from `OnCurrentPlayTime`; pause freeze and stop reset | `CONFIRMED_IN_CODE` / `STUB_ONLY` tests |
| Library highlight driven by `controller.state.track` | `CONFIRMED_IN_CODE` / `STUB_ONLY` tests |
| USB byte access for ID3 tags on TV | `UNCONFIRMED` · no method assumed |
| AAC/M4A/WAV/WMA/OGG/FLAC decoding | `UNCONFIRMED` |
| Native metadata | `UNCONFIRMED` |
| Auto-advance after `OnRenderingComplete` | `CONFIRMED_IN_CODE` · TV pending |
| Generic SEF `Execute` | `UNCONFIRMED` and not used |

## 10. Tests and deployment

```sh
node tv/shell/orsay/tests/audit/music-player-audit.js
node tv/shell/orsay/tests/audit/music-player-integration-audit.js
node tv/shell/orsay/tests/visual-qa/music-player-qa.js
sh tv/shell/orsay/build-zip.sh 1_11_2_elapsed_progress
```

`STUB_ONLY` QA never upgrades a result to `CONFIRMED_ON_TV`. Physical-TV
verification requires installing the ZIP and exercising the remote scenario in
section **Музыка с USB → Svyatogor Music Player** without the diagnostic
panels.

## 11. Full UI redesign (single-screen library + now-playing card)

The old `Играет` and `Очередь` tabs are gone from the user interface. The page
now renders one fixed 960x540 screen:

- left column (280px): USB roots, folders and music files;
- right column (580px): cover, title/artist/album, genre/tags, progress bar and
  three large transport buttons;
- footer: short remote hints;
- diagnostic nodes remain in the DOM only as hidden QA hooks and are never
  displayed in ordinary user mode.

Queue logic is still used internally for `Next` and `Previous`. Launching a file
from the library replaces the queue with every file row in that folder and
starts at the selected row. Queue management, filesystem status, generation,
callback names and native lifecycle are not user-facing.

### Remote focus model

| Remote key | Library zone | Player-control zone |
|---|---|---|
| UP / DOWN | move library selection, manual scroll follows | return to library, then move selection |
| RIGHT | enter controls, primary Play/Pause focused | move focus right |
| LEFT | no-op at root | move focus left; from first button return to library |
| ENTER | open folder or play file | activate focused button |
| Previous / Next / Play / Pause | work regardless of focus | work regardless of focus |
| RETURN | parent folder | return to library |
| EXIT | section navigation (shell-owned) | section navigation (shell-owned) |
| GREEN | refresh current folder | refresh current folder |

## 12. Metadata investigation and honest fallback

Existing mechanisms were inspected before the redesign:

- `js/usb-music.js` already contained an ID3v1/ID3v2 reader, but it works only
  in the local mock QA harness: it reads tag bytes through an XHR/stub source
  map that is unavailable on the TV.
- `js/runtime/music-metadata.js` previously derived artist and album from the
  filename. That was misleading and has been removed. A filename is now shown
  as a title only with the explicit `ИМЯ ФАЙЛА` badge.
- Confirmed player callbacks (`OnStreamInfoReady`, `OnCurrentPlayTime`, etc.)
  deliver no metadata payload; `OnStreamInfoReady` arrived with empty args in
  diagnostic session `PAD-20261130-003627-667901`.
- `FileSystem.readDir` confirms entry names only. Decoded firmware research
  (`docs/research/USB_FILESYSTEM_BINARY_READ.md`) confirms that the only
  `openFile` implementation found reads `$WIDGET/config.xml` text; no confirmed
  method reads arbitrary MP3 bytes. Generic SEF `Execute` and `window.Player`
  remain locked/unconfirmed and are not used.

Conclusion: real ID3 display is impossible on TV with the currently confirmed
API set. The app does not pretend otherwise. It accepts tags/bytes from a
verified provider hook (`window.MusicMetadataProvider.read`) or from supplied
`track.tags`, parses them with `js/id3.js`, and otherwise displays neutral
`Неизвестно` / `—` values. No network lookup or invented value is used.

### Fields actually supported

| Field | Source | Status |
|---|---|---|
| Title, Artist, Album, Album artist, Composer | ID3 tags supplied by provider/bytes | `CONFIRMED_IN_CODE` / `STUB_ONLY` QA |
| Genre, Year, Track, Encoder, Copyright, Comment | ID3 tags supplied by provider/bytes | `CONFIRMED_IN_CODE` / `STUB_ONLY` QA |
| Frame count and cover art | real ID3 frame count / APIC bytes | `CONFIRMED_IN_CODE` / `STUB_ONLY` QA |
| Duration | labelled `ID3 TLEN`, provider value, MP3 frame estimate over supplied bytes, or observed end time | `CONFIRMED_IN_CODE` / `STUB_ONLY` QA |
| Elapsed time | `OnCurrentPlayTime` (milliseconds verified on TV) | `CONFIRMED_ON_TV` source, new app TV run pending |
| Filename fallback | visible only with `ИМЯ ФАЙЛА` badge | `CONFIRMED_IN_CODE` |
| Real ID3 read on TV | no confirmed byte-read API | `UNCONFIRMED` / unavailable |

If no cover bytes are supplied, a compact JS-driven vinyl record is shown: a
black disc with concentric rings, an `SV` label and a centre hole. It rotates
with a 120ms `setInterval` only while state is `PLAYING`/`BUFFERING`, stops on
pause and resets on stopped/idle. It uses `-webkit-transform` with a plain
`transform` fallback and no Canvas, WebGL or CSS animation dependency.

The progress bar is read-only. `GetDuration()` is never called because it
returned `0` on the physical TV and is not a reliable source. When a real total
is unavailable the right label stays `--:--`; the bar becomes an explicitly
labelled 60-second elapsed ruler driven by the same `OnCurrentPlayTime` value,
so it moves without pretending to know the track length. A completed track
moves the bar to 100% because `OnRenderingComplete` is confirmed evidence that
the media ended.

## 13. Final build for honest elapsed progress

```sh
sh tv/shell/orsay/build-zip.sh 1_11_2_elapsed_progress
```

Archive: `tv/shell/orsay/Widget/Svyatogor_1_11_2_elapsed_progress_Europe_20261130.zip`
Size: `490640` bytes
SHA-256: `aca65a12cdc34d1ba24a9b2acdc54ffa3dd171b2031d0d75d688c2e28ecb6b9a`

`widgetlist.xml` points to that archive and its declared size matches the file.
Final local results: music player audit `56/56`, integration/build audit
`43/43`, visual QA `42/42 · STUB_ONLY`, ID3 parser `6/6`, full audit suite
passed. These are PC/stub results only; physical TV verification of this build
is still pending.

## 14. Remote focus target

The hidden input target is an `<a href="javascript:void(0);" id="remote-focus">`,
matching every other Orsay screen in this project. It is focusable by the
legacy WebKit/TV input pipeline; a plain `<div>` cannot reliably receive remote
key events even if `.focus()` is called. QA asserts both the tag and that
`document.activeElement` is the target after load, plus explicit UP/DOWN
selection checks for folder and file rows.

## 15. Restored proven row-selection path

UP/DOWN and page scrolling no longer call a full `render()` on every press.
They set the zone directly, then use `renderRows()` + `ensureSelectedVisible()`,
the same sequence that worked in the 1.10.x player. This keeps the hidden
focus target, row highlight and manual scroll stable on legacy WebKit.

## 16. Native-mode startup regression

The redesigned page initially omitted the Samsung Orsay Common API includes
from `music-player.html`. Without `Widget.js`, `TVKeyValue.js` and `Plugin.js`,
`Common.API` was undefined, `detectMockMode()` returned `true`, and the app
showed `MOCK MODE` plus empty mock roots — hence `Папка недоступна` and
`Подключите USB-устройство` on the TV.

The working 1.10.x page proves the required include order. The redesigned page
now loads:

- `$MANAGER_WIDGET/Common/API/Widget.js`
- `$MANAGER_WIDGET/Common/API/TVKeyValue.js`
- `$MANAGER_WIDGET/Common/API/Plugin.js`
- `tv-manager.js`, `system-manager.js`, `media-manager.js`, `control-manager.js`

before `runtime.js`. The mock banner is asserted hidden whenever `Common.API`
is present. `detectMockMode()` also no longer treats a missing `Common.API` as
mock mode when native `FileSystem` is available.

## 17. Layout collision fixes

Two CSS/controller regressions caused the reported placement problems:

- `css/main.css` was still linked. Its ID rules for `#header` and `#footer`
  won over the new class rules and moved/resized both bands.
- `render()` replaced each transport button's `className` with only
  `mp-control`, erasing `mp-control-prev`, `mp-control-play` and
  `mp-control-next`. All three buttons then stacked at `left:0`.

Fixes:

- `music-player.html` loads only `css/music-player.css`.
- `render()` preserves the positional classes and appends `focus` to them.
- Header/footer use `box-sizing: border-box` and exact 50px/32px bands.
- QA asserts header/footer geometry, separated buttons inside 960x540 and
  non-overlapping footer hints.
