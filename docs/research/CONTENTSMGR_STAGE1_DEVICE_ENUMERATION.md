# ContentsMgr Stage 1 — read-only device enumeration evidence

Target: Samsung UE32ES6307, Orsay MST10, T-MST10PDEUC-2007.0.
Artifact: `/tmp/opencode/sef_copy.so` (`libSefLegacyEmp.so`),
SHA-256 `a893c3213cadbd6ce1614480bf5b395b80637ba8834617aa6a0b837b76663ae0`.
REA artifact evidence: `ev_6192185d486bd5a29948db5529292e704daee5103e4b31b8d649de2136587c43`.
Retained REA bundle: `/tmp/opencode/rea_contentsmgr_stage1_bundle.json` (3 records).
Native REA decomposition provider was unavailable on this Linux host (`unsupported_host` /
Ghidra version mismatch), so signatures below were produced with Ghidra headless and are
labelled `REA-VERIFIED (static)` rather than dynamically observed.

## Status summary

| Status | Meaning in this report |
| --- | --- |
| `CONFIRMED` | Observed on the real TV by the user. |
| `REA-VERIFIED` | Confirmed by static REA/Ghidra evidence in the shipped firmware library. |
| `DISCOVERED` | New fact established during Stage 1 research. |
| `DOCUMENTED` | Known from decoded firmware JavaScript / existing Stage 0 work. |
| `UNCONFIRMED` | Not yet observed on the real TV. |
| `UNSUPPORTED` | Deliberately out of scope / blocked. |

- `CONFIRMED`: ordinary Widget SEF host is reachable;
  `Open("ContentsMgr","1.000","ContentsMgr")` returned `1`;
  `Execute("GetDeviceListNum")` returned the number `2`.
- `DOCUMENTED`: the `Open(name,"1.000",name)` shape comes from decoded
  `Common/core.js plugin2()`; Stage 0 reuses that exact path.
- `REA-VERIFIED`: all dispatcher references, task signatures, argument parsing and
  return-value conversions below.
- `DISCOVERED`: partition-level methods require a **partition key** obtained by
  `GetPartitionKey(deviceIndex, partitionIndex)`; `GetMountPath` instead takes
  **device index + partition index**, not keys.
- `UNCONFIRMED`: real device names, partition counts, keys, sizes and mount paths.
  No Stage 1 screen has been installed or run on the TV in this session.
- `UNSUPPORTED`: Copy / WriteBase64 / Delete / Move / playback / system-app launch /
  write commands are not present in the Stage 1 allow-list.

## Dispatcher mapping (`CEmpEngineContentsMgr::Execute`)

Ghidra addresses use image base `+0x10000` relative to the native file vaddr/offset.
Every numeric argument is parsed by `strtol(value, 0, 10)` in the dispatcher.

| Command | Dispatcher | Parsed JS args | Task function (Ghidra) | Result conversion |
| --- | --- | --- | --- | --- |
| `GetDeviceListNum` | `0x7dfbc` | none | `GetDeviceListNum(int*)` `@0x898a8` | `SetReturnValueInteger` → JS number |
| `GetDevicekey` | `0x7e008` | `deviceIndex` | `GetDevicekey(int,int*)` `@0x88ef0` | `SetReturnValueInteger` → JS number |
| `GetDeviceName` | `0x7e118` | `deviceIndex` | `GetDeviceName(int,char*)` `@0x8aea0` | `SetReturnValueASCII` → JS string |
| `GetVenderNameWithPatitionKey` | `0x7e130` | `partitionKey` | `@0x8f500` `(int,char*)` | `SetReturnValueASCII` → JS string |
| `GetDeviceTypeWithPatitionKey` | `0x7e1e4` | `partitionKey` | `@0x8cde0` `(int,int*)` | `SetReturnValueInteger` → JS number |
| `GetFileSystem` | `0x7e338` | `partitionKey` | `@0x81fb8` `(int,int*)` | `SetReturnValueInteger` → JS number |
| `GetTotalSize` | `0x7e384` | `partitionKey` | `@0x822cc` `(int,ulong*)` | `PCString::Print("%ld")` → `SetReturnValueASCII` → JS decimal string |
| `GetAvailSize` | `0x7e410` | `partitionKey` | `@0x8256c` `(int,ulong*)` | `PCString::Print("%ld")` → `SetReturnValueASCII` → JS decimal string |
| `GetPartitionNum` | `0x7e474` | `deviceIndex` | `@0x8857c` `(int,int*)` | `SetReturnValueInteger` → JS number |
| `GetPartitionKey` | `0x7e4c0` | `deviceIndex, partitionIndex` | `@0x87f60` `(int,int,int*)` | `SetReturnValueInteger` → JS number |
| `GetMountPath` | `0x7e528` | `deviceIndex, partitionIndex` | `@0x8a514` `(int,int,char*)` | `SetReturnValueASCII` → JS string |

`SetReturnValueInteger` is an external SEF callback `@0x655bc`;
`SetReturnValueASCII` is `@0x67374`. String buffers in `Execute` are `0x400` bytes
(`memset(local_498,0,0x400)`).

## Argument semantics and index safety

1. `GetDeviceListNum()` returns the number of devices. `GetDevicekey(index)`,
   `GetDeviceName(index)`, `GetPartitionNum(index)` and `GetMountPath(index, ...)`
   validate `index < GetDeviceListNum()` before indexing the device array.
2. `GetPartitionNum(deviceIndex)` returns the partition count from that device object.
   Valid partition indices are `0..count-1`; `GetPartitionKey(deviceIndex, partitionIndex)`
   uses that index against the device's partition getter. The task itself does not
   re-check the partition bound, so the screen never guesses a partition index.
3. `GetVenderNameWithPatitionKey`, `GetDeviceTypeWithPatitionKey`, `GetFileSystem`,
   `GetTotalSize` and `GetAvailSize` resolve a **partition key** via the DeviceManager
   vtable entry `+0x38`/`+0x3c`. Passing a device key or a raw index would be wrong.
4. `GetMountPath(deviceIndex, partitionIndex)` validates the device index, then obtains
   partition `partitionIndex` from the device object and calls its `+0x2c` mount-path
   method. A device type of `7` takes a separate constant-path branch; no real type-7
   device has been observed, so that branch remains `UNCONFIRMED`.

Failure codes observed in static code: `-1` for missing DeviceManager / invalid device
index / failed lookup / failed cast, and `-3` for a null output pointer. The dispatcher
always supplies output buffers, so a JS exception is not expected from a null pointer.

## Important limitations

- `GetTotalSize`/`GetAvailSize` write a 32-bit `unsigned long` but format it with
  signed `"%ld"`. Values above `INT32_MAX` may appear negative; the screen records both
  the raw ASCII string and the parsed integer, without claiming byte-exact interpretation.
- `GetFileSystem` maps native device values `0..6` to `0,1,2,-1,3,4,5` in the task;
  enum labels are not asserted by this report.
- `GetVenderNameWithPatitionKey` contains a native null-buffer bug (copy before null
  check), but the confirmed dispatcher always passes a `0x400` buffer, so no null
  buffer is ever supplied by this screen.
- No write, delete, copy, move, playback, system-app, network or unknown command is
  sent. `SefClientHasMethod` remains typed only, never called.
- PC Mock Mode inserts no SEF OBJECT, opens no target, calls no Execute and reports no
  real devices. Playwright QA uses a clearly labelled QA stub, not Mock Mode.

## Implementation / verification

- Screen: `tv/shell/orsay/contentsmgr-devices.html`.
- Logic: `js/runtime/contentsmgr-device-enum.js` (11-command allow-list, staged gates,
  halt on invalid data, caps 32 devices / 32 partitions per device).
- Controller: `js/runtime/contentsmgr-devices.js` (single Runtime `input:key`
  route; ES5 relative `#diag-content` top scrolling with line/page steps and a
  `SCROLL position / maximum` footer indicator).
- Stage 0 object/Open path is reused via `js/runtime/contentsmgr-probe.js`; no parallel
  SEF mechanism is created.
- Tests: `tests/audit/contentsmgr-device-enum-audit.js` 19/19;
  `tests/visual-qa/contentsmgr-device-enum-qa.js` 20/20 (fixed `#diag-scroll`
  viewport, one-line UP/DOWN and multi-line PAGE UP/DOWN via relative
  `#diag-content` offset, LEFT/RIGHT selection after scroll, PC Mock no-call),
  no console/page errors.
- Stage 0 regressions: `contentsmgr-probe-audit.js` 14/14;
  `contentsmgr-probe-qa.js` 10/10; `widget-manager-diagnostics-qa.js` 5/5.
- Pre-existing unrelated failures remain: `application-runtime-audit.js` 15/17 and
  `sections-qa.js` `waitForFunction` timeout (also reproducible without the Stage 1
  navigation entry).
