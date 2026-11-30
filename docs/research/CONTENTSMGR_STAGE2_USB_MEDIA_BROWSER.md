# ContentsMgr Stage 2 — USB media browser and native Player probe

Target: Samsung UE32ES6307, Orsay MST10, `T-MST10PDEUC-2007.0`.

Scope: read-only firmware reverse engineering, one diagnostic screen, local tests and a ZIP
for manual installation. No TV installation, playback, metadata claim or Mock-to-device
promotion is made in this document.

## Status vocabulary

| Status | Meaning |
| --- | --- |
| `CONFIRMED` | Observed on the real TV by the user, or directly observed in local tests. |
| `REA-VERIFIED (static)` | Produced from shipped firmware artifacts with REA/Ghidra headless or binutils; not runtime execution. |
| `DISCOVERED` | Relation inferred from static evidence, not proven by a call on TV. |
| `DOCUMENTED` | Found in decoded firmware JavaScript or prior target evidence. |
| `UNCONFIRMED` | Requires the physical TV run. |
| `BLOCKED` | Deliberately not called because it would break the read-only boundary. |

## Evidence sources

- SEF artifact: `/tmp/opencode/sef_copy.so`, SHA-256
  `a893c3213cadbd6ce1614480bf5b395b80637ba8834617aa6a0b837b76663ae0`.
  REA artifact evidence `ev_6192185d486bd5a29948db5529292e704daee5103e4b31b8d649de2136587c43`.
- Stage 1 retained bundle: `/tmp/opencode/rea_contentsmgr_stage1_bundle.json` (3 records).
- Stage 2 ContentsMgr static bundle: `/tmp/opencode/rea_contentsmgr_stage2_bundle.json`.
- Player plugin copy: `/tmp/opencode/PlayerPlugin_copy.so`, SHA-256
  `67aeb22e2f31386308c775e2809cb039da41473476689ba8b98bc08644b74549`.
- Stage 2 Player REA bundle: `/tmp/opencode/rea_player_stage2_bundle.json` (7 records).
  Retained evidence IDs: `ev_523068bf89016f68c54ed544d154aff589880c801e374c77907c3f16f69cc1ca`,
  `ev_a5433af2d343e71f308de60622bc568dcc83a580392813b48ae1f213154d37ca`,
  `ev_8028d4eaec4ac7adaeff018d2071d3e7336071a3d1e1c6a501a01a82439728f3`,
  `ev_6d5bd244060a72844cfa20bbdc19bcd7a1e515e53ee55f242bbfa55091d5d323`.
- `WidgetEngine` from `.../extracted/exe/InfoLink/lib/WidgetEngine`, SHA-256
  `55b21c44ba3cfd5f0dc74660a9e4ec0bfac582e3e239dbe38a61ac1a27b6cb91`;
  decompilation log `/tmp/opencode/widgetengine_fs_decompile.log`.
- Native mode evidence: `/tmp/opencode/fs_mode_decompile.log`;
  generic SEF dispatcher evidence: `/tmp/opencode/sef_fs_decompile.log`;
  NPAPI plugin evidence: `/tmp/opencode/fs_plugin_decompile.log`.
- Address convention: native VA as reported by ELF/objdump; Ghidra address = native + `0x10000`
  for `libSefLegacyEmp.so`.

REA decomposition/xrefs were unavailable on this Linux host (`unsupported_version`, Ghidra
12.1.2 below the required 12.2, Java 8, no Hopper/IDA/Kuna). All static signatures below are
therefore `REA-VERIFIED (static)` from dynsym, strings, PLT/dispatcher disassembly and Ghidra
headless output, not dynamically observed calls.

## 1. User-confirmed TV facts

| Fact | Status |
| --- | --- |
| `Open("ContentsMgr","1.000","ContentsMgr")` returns `1` from an ordinary Widget. | `CONFIRMED` |
| `Execute("GetDeviceListNum")` returns `2`. | `CONFIRMED` |
| USB: deviceIndex `1`, deviceKey `3`, name `UDisk`. | `CONFIRMED` |
| USB partitionIndex `0`, partitionKey `24`, vendor `General`, filesystem `1`. | `CONFIRMED` |
| Mount path `/dtv/usb/sda`. | `CONFIRMED` |
| `Open("FileSystem","1.000","FileSystem")` returns `1`. | `CONFIRMED` |
| Generic SEF `Execute("GetListFiles","/dtv/usb/sda")` returned `entries:0`, `raw:-4`. | `CONFIRMED` |
| Native Player API is reachable through the SEF plugin on the TV. | `CONFIRMED` by user; exact local MP3 playback not tested. |

Stage 2 uses the confirmed mount path directly and does not repeat device enumeration.

## 2. Root cause of `raw=-4`

The observed `-4` is `0xfffffffc`, returned by `MakeSafePath` before path validation and before
`opendir`. It is **not** USB absence, an OCR/path typo, or a failed directory scan.

| Evidence | Native address | Finding | Status |
| --- | --- | --- | --- |
| `CEmpTaskFileSystem` constructor | `0x8e924` (Ghidra `0x9e924`) | Leaves `*(this+0x31a0)=0`, so the SEF task mode stays at zero. | `REA-VERIFIED (static)` |
| `MakeSafePath` | `0x909bc` (Ghidra `0xa09bc`) | Immediately returns `0xfffffffc` (`-4`) for mode `0`, before `IsSafeSystemPath`, `IsSafeSystemString`, `validPath` and `opendir`. | `REA-VERIFIED (static)` |
| `GetListFiles` dispatcher / task | `0x8c984` / `0x91564` | Dispatches one path string to `CEmpTaskFileSystem::GetListFiles`; the task calls `MakeSafePath` first. | `REA-VERIFIED (static)` |
| `SetWidgetInfo(int,char*)` | `0x8dd74` | Can write the task mode, but the NPAPI plugin calls it with `"1"` only for its own SEF client. Not used as a bypass. | `REA-VERIFIED (static)` / `BLOCKED` |

Conclusion: a successful generic SEF `Open` only proves that the SEF engine was opened. The
delegated `CEmpTaskFileSystem` instance still has an uninitialised mode, so `GetListFiles`
cannot reach `/dtv/usb/sda`. Do not retry this route, do not write `SetWidgetInfo`, and do not
call file-write methods such as `Copy`, `Move`, `Delete` or `WriteBase64`.

## 3. Safe ordinary-Widget listing path

`WidgetEngine` installs a global `FileSystem` constructor and `FileSystemPrototype` in every
widget JS context:

- `jxInitializeJSExtensions` @ `0x4b278` → `jxInitFileSystemPrototype` @ `0x4c674`;
- method table `0x93354` maps `readDir`;
- `jxFileSystemReadDir` @ `0x4cbc8` expands `$USB_DIR` to `/dtv/usb/`;
- allow-list explicitly includes `/dtv/usb/`, `/mtd_down/common`, `/mtd_rwcommon/common`;
- implementation calls `opendir` / `readdir_r`;
- returned `File` objects expose `name`, `isDir`, `size`, `atime`, `mtime`, `ctime`.

Usage in the shipped screen:

```javascript
var fs = new FileSystem();
var entries = fs.readDir("/dtv/usb/sda");
```

Native registration uses `JSContextGetGlobalObject` + `JSObjectSetProperty` with the literal
`"FileSystem"`; it does not guarantee that the constructor is also mirrored as
`window.FileSystem`. Two real TV runs have now `CONFIRMED` that (1) `window.FileSystem` is not a
function and (2) all probed aliases are `typeof ... === "object"`, not `"function"`. That shape is
compatible with a JSC host object exposing `[[Construct]]` but not ordinary `[[Call]]`, and also
with an already-instantiated global. Action 02 therefore probes the bare global first, then
`window`, `self` and `top`, accepts object candidates, checks for a direct `readDir` method, and
only then tries guarded `new` construction. It prints every candidate type and attempt in the
result/details. No `clsid:SAMSUNG-INFOLINK-SEF` object, `Open` or `Execute` is used; this avoids
the uninitialised SEF task mode completely. `REA-VERIFIED (static)` that the global is registered
and accepts `/dtv/usb/`; the actual `readDir` return value remains `UNCONFIRMED` until the patched
ZIP is run.

## 4. ContentsMgr metadata and Player signatures

### 4.1 ContentsMgr metadata commands

| Command | JS args | Native task | Return / behavior |
| --- | --- | --- | --- |
| `GetMetadataFieldCount` | 0 | `CEmpTaskContentsMgr::GetMetadataFieldCount(int*)` @ `0x72a94` | integer count; `-1` if browser not initialized |
| `GetMetadataField` | 1 decimal string index | `CEmpTaskContentsMgr::GetMetadataField(int,int*)` @ `0x7280c` | integer field ID |
| `GetValue` | 1 decimal string field ID | `CEmpTaskContentsMgr::GetValue(int,std::string*)` @ `0x73e68` | ASCII string on success; integer error otherwise |
| `CreateBrowser` | 3 decimal integer strings | `CEmpTaskContentsMgr::CreateBrowser(int,int,int)` | integer; **no path argument** |
| `ThumbnailRequest` | 4 strings: path, type `-1`, width `100`, height `100` | @ `0x7b270` | drives thumbnail decode/cache |
| `GetThumbnailPath` | 1 string path | @ `0x76d18` | creates dir, removes old file, saves JPEG |

`CreateBrowser(int,int,int)` has no path argument and no other confirmed command binds a
filesystem path to the ContentsMgr browser. Stage 2 therefore shows raw field IDs and values
with an `UNBOUND` warning; it never labels them as ID3 title, artist, album or genre and never
attributes them to the selected MP3 without TV-side correlation.

`ThumbnailRequest` and `GetThumbnailPath` are `BLOCKED`: static analysis shows file
removal/creation/save side effects that violate the read-only boundary.

### 4.2 Native Player signatures

| JS method | Native plugin | SEF tuple | Return |
| --- | --- | --- | --- |
| `Play(url)` | `0x588c` | `("Play", url, "", "", "")` | boolean from integer `1` |
| `InitPlayer(url)` | `0x4ef8` | `("InitPlayer", url, "", "", "")` | boolean from integer `1` |
| `StartPlayback([time])` | `0x53e4` | `("StartPlayback", decimal time, "", "", "")` | boolean |
| `Pause()` | `0x61ac` | `("Pause", "", "", "", "")` | boolean |
| `Resume()` | `0x6640` | `("Resume", "", "", "", "")` | boolean |
| `Stop()` | `0x5d18` | `("Stop", "", "", "", "")` | boolean |
| `GetDuration()` | `0x7d18` | `("GetDuration", "", "", "", "")` | uint32 number, `0` on failure |

`CMediaPlayer::Play(char const*, uint)` @ `0xac514` calls `InitPlayer(url)` on a fresh player and
then `StartPlayback(start)`, so the two-step probe is a distinct supported path. The decoded
wrapper only replaces `&amp;` with `&`; the native plugin passes the URL string unchanged. No
`file://`, `$USB_DIR` or other rewrite occurs in this path.

Event identifiers confirmed statically: `OnCurrentPlayTime` event `14`, `OnRenderError` event `6`,
`OnRenderingComplete` event `8`. The screen binds the documented callback properties when
`window.Player` exists.

## 5. Implementation

New screen: `tv/shell/orsay/contentsmgr-media.html`, reachable from
`Система → Состояние → USB Media Browser` (deep link `section-system.html?group=1&item=3`).
Controller `js/runtime/contentsmgr-media-screen.js` owns the only Runtime `input:key` route;
`js/runtime/contentsmgr-media.js` owns all allow-listed calls.

Listing path:

1. Action 01 reuses the Stage 0 ContentsMgr object and `Open`, without device enumeration.
2. Action 02 inspects the bare `FileSystem`, `window.FileSystem`, `self.FileSystem` and
   `top.FileSystem` candidates regardless of whether `typeof` reports `function` or `object`.
   It uses a candidate with a direct `readDir` method, otherwise it tries guarded construction
   and requires `readDir` on the result. It never assumes `window.FileSystem` exists or that
   `typeof FileSystem === "function"`.
3. Action 03 calls `readDir(state.currentPath)`; no SEF `Open` or `GetListFiles` is used.
4. Action 04 displays native `name`, `isDir` and `size` fields; `isFile` is derived from `isDir`.
5. Only names ending in `.mp3` (case-insensitive) can be selected for Player; directories are
   entered explicitly via RIGHT. Listing is non-recursive and capped at 256 entries.
6. A selected raw path is passed unchanged to `Play` or `InitPlayer`; no scheme rewrite and no
   HTML5 `<audio>`.

Navigation:

- UP/DOWN: one row, clamped at the edge, with one-line auto-scroll.
- PAGE UP/DOWN, YELLOW/BLUE and raw codes `21/22/33/34/406`: ten 16 px lines.
- LEFT: parent directory, never above `/dtv/usb/sda`.
- RIGHT: enter the selected confirmed directory and list it once.
- ENTER: select an MP3 path or run the selected diagnostic action.
- BACK/GREEN/EXIT: existing Runtime/Navigation behavior.

Actions 01–14: ContentsMgr reuse → FileSystem global → list → native fields → metadata →
thumbnail blocked notice → Player open → Play → Init+Start → Pause → Resume → Stop → Duration →
diagnostic log. No action runs on page load. PC Mock Mode inserts no OBJECT, opens no target,
constructs no FileSystem and reports no real data.

## 6. Local tests

| Test | Result |
| --- | --- |
| `node --check` on Stage 2 JS | Passed |
| `contentsmgr-media-audit.js` | `41/41` |
| `contentsmgr-media-qa.js` (isolated, explicitly labeled stub QA) | `24/24`, no console/page errors |
| `contentsmgr-probe-audit.js` | `14/14` |
| `contentsmgr-device-enum-audit.js` | `19/19` |
| `contentsmgr-device-enum-qa.js` | `20/20` |
| `widget-manager-diagnostics-audit.js` | `10/10` |
| `widget-manager-diagnostics-qa.js` | `5/5` |
| `native-read-audit.js` | `15/15` |
| `application-runtime-audit.js` | `15/17`, pre-existing unrelated failures |
| `sections-qa.js` | pre-existing `waitForFunction` timeout, unrelated to Stage 2 |

QA fixtures `/dtv/usb/sda/Music`, `/dtv/usb/sda/Artist` and `/dtv/usb/sda/track.mp3` exist only
inside the Playwright harness. They are not presented as TV data, and a Mock success is not
device proof.

## 7. TV checks still required

0. `CONFIRMED` from the first TV run of the previous build: `window.FileSystem` is not a function
   on UE32ES6307, and action 02 correctly made no SEF object and no `readDir` call. This invalidated
   the earlier static assumption that the native global is mirrored on `window`.
1. `CONFIRMED` from the second TV run: all four probed aliases report `typeof ... === "object"`,
   not `"function"`. The old `typeof === "function"` gate rejected a real native object. The new
   build accepts object candidates, reports direct `readDir` presence and guarded construction
   attempts, and still makes no SEF object and no `readDir` call until `readDir` is proven.
2. Whether the accepted object candidate exposes `readDir` directly or via `new`, and whether
   `readDir("/dtv/usb/sda")` returns real names on UE32ES6307.
3. Exact native `File` field types/values (`name`, `isDir`, `size`) and entry order.
4. Whether RIGHT enters a listed directory and LEFT returns to the confirmed root.
5. Whether `.mp3` selection produces an unchanged raw path acceptable to Player.
6. Which raw ContentsMgr metadata field IDs appear and whether any correlate to ID3 fields.
7. Whether `Player.Play(path)` or `InitPlayer(path)` + `StartPlayback()` produces sound and which
   events fire.
8. `GetDuration` value and error behavior on a real MP3.

## 8. Build artifact

ZIP rebuilt from current sources under the same name so the existing `widgetlist.xml` entry stays
valid:

`tv/shell/orsay/Widget/Svyatogor_contentsmgr_stage2_usb_browser_Europe_20261129.zip`

SHA-256: `0dd94d086d90e6e4d5fc97065bfe9a466747571a92b7c1728b10adf2abf8a48c`.

Selected source hashes:

| File | SHA-256 |
| --- | --- |
| `js/runtime/contentsmgr-media.js` | `86aeb2b6f2b628ab7eca9d4e7b2b0713fcb069d6f2df4a85fc9b3c51fc1fdb28` |
| `js/runtime/contentsmgr-media-screen.js` | `caa0adeabd91b318e5fafb4f1b2f424fa4c1da75568cbf104e1627a745959a91` |
| `contentsmgr-media.html` | `fab509c016c4c248c9179352c738126e4888b288d7c24a60afe3c32d1f868725` |

The `widgetlist.xml` download URL and ZIP name were not changed; only `compression size` was
synchronized to `424936` so the existing entry matches the rebuilt artifact. No ZIP was installed
or synchronized to the TV.

Conclusion: `raw=-4` is statically explained. Real TV runs have `CONFIRMED` both that the native
global is not mirrored as `window.FileSystem` and that its `typeof` is `object`, not `function`.
The patched safe route therefore accepts object candidates, proves a `readDir` method directly or
after guarded construction, and reports every attempt before any path is listed. The ordinary-Widget
route through `WidgetEngine.FileSystem.readDir` is implemented and locally verified, but real USB
listing, metadata meaning and audible MP3 playback remain `UNCONFIRMED` until the patched ZIP is
manually run on UE32ES6307.
