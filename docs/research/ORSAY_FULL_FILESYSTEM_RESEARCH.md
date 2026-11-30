# Samsung Orsay / MST10 full filesystem research

Target: **Samsung UE32ES6307**, `T-MST10PDEUC-2007.0`, Orsay / Samsung Legacy Smart TV, MST10, 2012 platform class, 960×540.

This is a research-only document. No application code, Player API, USB Music screen, Native Player screen, `widgetlist.xml`, firmware or system file was changed. No ZIP was built and no physical TV action was performed.

## Status vocabulary

| Status | Meaning |
|---|---|
| `CONFIRMED` | Observed on the physical UE32ES6307. |
| `DOCUMENTED` | Documented in the Legacy SDK corpus for the 2012 platform class. |
| `DISCOVERED` | Present in an SDK/system artifact, but not established as callable by this target widget. |
| `UNCONFIRMED` | Requires a physical or runtime check; absence of evidence is not evidence of absence. |
| `UNSUPPORTED` | Confirmed absence in the stated context (API, class, or widget runtime). |

`DOCUMENTED` does not mean `CONFIRMED` on this TV. `DISCOVERED` does not mean available to a widget. Native capability of the TV does not imply a widget-facing API.

## 0. Source inventory and search boundary

### Primary local sources

- Samsung Legacy SDK text corpus: `/tmp/opencode/legacy/text/...`
- Duplicate Legacy API corpora: `/tmp/opencode/legacy-api/txt/...`, `/tmp/opencode/orsay-docs/txt/...`, `/tmp/opencode/orsay-docs/txtall/...`, `/tmp/opencode/orsay-research/api-references/...`
- Flat research extracts: `/tmp/opencode/research-text/...`
- User manuals: `/tmp/opencode/manuals/XTDVBEUE-ENG-1109.txt`, `/tmp/opencode/manuals/X9DVBEU4E-ENG.txt`
- Runtime captures: `/tmp/opencode/uart.txt`, `/tmp/opencode/orsay-research/smarthub-debug.txt`
- Target identity capture: `/tmp/opencode/tv-research/p7676-smp10.xml`
- Prior REA evidence: `/tmp/opencode/svyatogor-rea-evidence-20261128*.json`
- Current project source and docs: `/home/proudrykar/Develop/TV_proshivka/...`

Target identity from the local UPnP capture: `/tmp/opencode/tv-research/p7676-smp10.xml:9` `[TV]UE32ES6307`, `:13` `UE32ES6307`, `:20` `<sec:ProductCap>Browser,Y2012</sec:ProductCap>`. The firmware value is the user-supplied `T-MST10PDEUC-2007.0`.

### What was not available locally

- No firmware dump, root filesystem image, `.bin`, `.img`, `.rom`, `.so`, `.apk`, `.asar` or system application package for UE32ES6307 was found in `/tmp/opencode` or the repository.
- No real `$MANAGER_WIDGET/Common/...` JavaScript library is present locally; only documentation references it.
- No `app.json`, `init.js` or `lang/*.js` from Samsung's SDK is present locally.
- No full Storage plugin reference page or documented `<object>` declaration for `pluginObjectStorage` exists in the corpus.
- The SDK ZIPs and PDFs were already extracted to text by earlier work; PDF extraction added no Storage CLSID or file-byte API.
- The three large prior REA evidence JSONs contain repeated `CImageViewer` project traces (42 occurrences each) but no `pluginObjectStorage`, `GetUSBMountPath`, `GetUSBDeviceID`, `sf.service.USB`, `$USB_DIR`, `FileReader` or `GetStoragePath` API contract. They are not new platform evidence.

### Negative search boundary

Case-insensitive search over all extracted SDK text corpora found **no documented JS API** with these names:

`GetStoragePath`, `FileReader`, `readAsArrayBuffer`, `createObjectURL`, `webkitdirectory`, `GetFileList`, `SAMSUNG-INFOLINK-STORAGE`, `openFileReader`, `pluginObjectFileSystem`.

Also absent as JS API contracts: `Mount`/`Unmount`, `rename`, `seek`, `offset`, POSIX-style `fopen/open/read/close`, and a documented JS USB plug/unplug event. This is API-level absence in the available corpus, not proof that internal TV components lack such mechanisms.

---

## 1. Filesystem architecture map

```text
Widget / application JavaScript
├─ Browser File API (new FileSystem())              DOCUMENTED, target-class
│  ├─ common app I/O area: openCommonFile/writeAll/readAll   text only
│  ├─ app install area: openFile('$WIDGET/...', 'r')          text only
│  └─ USB metadata only: readDir('$USB_DIR' + mountPath)      no content
├─ Apps Framework 2.0.0 (sf.*)                       DOCUMENTED, target-class but AF bootstrap required
│  ├─ sf.core.readFile(path) → String                app-local file, not USB bytes
│  ├─ sf.core.plugin(name)/sefplugin(name)           plugin accessors
│  └─ sf.service.USB.show({fileType, callback})      USB picker → Array of path strings
├─ pluginObjectStorage usage example                 DOCUMENTED USAGE ONLY
│  ├─ GetUSBDeviceID(0)                              no full method reference
│  └─ GetUSBMountPath(deviceId, 0)                   no object declaration/CLSID
├─ WebAPI filesystem / deviceapis.filesystem.file    DISCOVERED, not tied to 2012 target
│  ├─ webapis.filesystem.resolve(...)                async File handle, no byte read doc here
│  └─ deviceapis.filesystem.file.*                   create/delete/copy/move only
├─ CAPH 5.0/5.1 (2013/2014)                         NOT TARGET
│  ├─ caph.platform.dtv.Device.plugin('Storage'/'FileSystem')
│  ├─ LocalStorageCache.insertBinary/insertBlob      app-provided data cache
│  └─ XHRLoader.getBlob()                            network loader, not USB
├─ Pepper 2013/2014 PPB_FileIO/PPB_FileRef           NOT TARGET
└─ SEF plugin host (id="plugin", SAMSUNG-INFOLINK-SEF)
   ├─ Player, TV, AppCommon, NNavi, etc.             DOCUMENTED
   └─ no documented generic widget file-byte API

TV system / internal components
├─ AllShare Play / Media Player / USB Media UI       TV capability only
├─ StorageManager / Scanner / native FileSystem      internal logs, other platform capture
└─ no proven widget bridge from these to file bytes
```

---

## 2. Complete filesystem API inventory

### 2.1 Browser `FileSystem` — Legacy File API

Source: `/tmp/opencode/legacy/text/api/api-references/file/File API.txt:2-3` — compatible with SDK 2.5/3.5/4.5/5.0/5.1 and 2010–2014 models. This includes the 2012 target class.

Object acquisition, `/tmp/opencode/legacy/text/api/api-references/file/Filesystem.txt:11-21`:

```js
var fileSystemObj = new FileSystem();
```

Return: `Browser FileSystem object`. No script tag, SEF plugin or classid is documented.

Critical restriction, `Filesystem.txt:18-19`:

> "reading and writing texts are available. Binary format file is not supported."

Documented method list, `Filesystem.txt:25-36`: `openCommonFile`, `closeCommonFile`, `deleteCommonFile`, `createCommonDir`, `deleteCommonDir`, `isValidCommonPath`, `readLine`, `writeLine`, `readlAll` (documentation typo for `readAll`), `writeAll`, `readDir`, `openFile`.

All methods are synchronous; no callback or event model is documented.

| Method | Exact signature | Return | Scope | Status |
|---|---|---|---|---|
| `openCommonFile(filePath, mode)` | `/tmp/opencode/legacy/text/api/api-references/file/openCommonFile.txt:11-34`; modes `r`, `w`, `a`, `r+`, `w+`, `a+` | Browser file object | common app I/O area | `DOCUMENTED` |
| `closeCommonFile(fileObj)` | `closeCommonFile.txt:11-20` | Boolean | common area | `DOCUMENTED` |
| `deleteCommonFile(filePath)` | `deleteCommonFile.txt:11-16` | Boolean | common area | `DOCUMENTED` |
| `createCommonDir(directoryPath)` | `createCommonDir.txt:11-18` | Boolean | common area | `DOCUMENTED` |
| `deleteCommonDir(directoryPath)` | `deleteCommonDir.txt:11-16` | Boolean | common area | `DOCUMENTED` |
| `isValidCommonPath(directoryPath)` | `isValidCommonPath.txt:11-19` | Int `0/1/2` | common area | `DOCUMENTED` |
| `readLine()` | `readLine.txt:11-16` | String or `null` | opened text file | `DOCUMENTED` |
| `readAll()` | `readAll.txt:11-16` | String | opened text file | `DOCUMENTED` |
| `writeLine(text)` | `writeLine.txt:11-16` | Boolean | opened text file | `DOCUMENTED` |
| `writeAll(text)` | `writeAll.txt:11-16` | Boolean | opened text file | `DOCUMENTED` |
| `readDir(directoryPath)` | `readDir.txt:11-31` | Array of metadata or `false` | **USB directories only** | `DOCUMENTED` |
| `openFile(filePath, mode)` | `openFile.txt:11-27`; only `r` | Browser file object | **application install directory only** | `DOCUMENTED` |

`readDir` element fields, `readDir.txt:19-24`: `name`, `isDir`, `size`, `atime`, `mtime`, `ctime`. It does not return file contents.

`openFile` restriction, `openFile.txt:25-27`:

> "openFile() is only able to 'read' files in directory where an application is installed."

Example, `openFile.txt:26`:

```js
var fileObj = fileSystemObj.openFile('$WIDGET' + '/testFile.data', 'r');
var data = fileObj.readAll();
```

Therefore `openFile()` cannot be redirected to USB by documented contract. There is no documented byte mode, `ArrayBuffer`, `Blob`, `Uint8Array`, seek or offset in this File API.

### 2.2 Apps Framework services

Apps Framework is documented for 2011–2014 and removed in 2015 (`/tmp/opencode/legacy/text/guides/getting-started/AppsFramework.txt:2,6-9`). A real AF app requires `app.json`, `init.js` with `onStart()`, scenes and optional `lang/[code].js` resources (`Coding Your AppsFramework Application.txt:22-77`, `Framework.txt:38-57`).

| API | Acquisition / script | Signature | Return / events | Status |
|---|---|---|---|---|
| `sf.core.readFile(path)` | `sf.core`, `$MANAGER_WIDGET/Common/af/2.0.0/loader.js` | `readFile('app.json')` | String contents | `DOCUMENTED`; app-local, not USB |
| `sf.core.plugin(name)` | same | e.g. `sf.core.plugin('NNAVI')` | plugin object | `DOCUMENTED` (`SF.CORE.txt:191-212`) |
| `sf.core.sefplugin(name, method?)` | same | returns plugin or method result | Object/result | `DOCUMENTED` (`SF.CORE.txt:235-255`) |
| `sf.core.getEnvValue('lang')` | same | reads URL GET parameter | String | `DOCUMENTED` (`SF.CORE.txt:80-101`); not language loading |
| `sf.service.USB.show({callback, fileType})` | `var usb = sf.service.USB` (`SF.SERVICE.USB.txt:19-21`) | filters `all/image/text/video/music` | callback receives Array of selected path strings | `DOCUMENTED` (`SF.SERVICE.USB.txt:30-63`); emulator N |
| `sf.service.USB.hide()` | same | none | Void | `DOCUMENTED` (`SF.SERVICE.USB.txt:65-80`) |

`sf.core.readFile` source, `/tmp/opencode/legacy/text/api/api-references/application/framework/SF.CORE.txt:214-233`:

```js
var json = sf.core.readFile('app.json');
var appobj = JSON.parse(json);
```

It returns a String; no binary mode and no USB path contract are documented.

`sf.service.USB.show` does not read file contents. It only presents the native USB browser and returns selected path strings. It is an AF service, which explains the observed `r.lang.SID_USB` failure when only `loader.js` is included in a plain widget; see §8 and KB §31.

### 2.3 Storage plugin example-only usage

The only documented USB-root construction is in `/tmp/opencode/legacy/text/api/api-references/common-modules/CImageViewer Module.txt:115-156`:

```js
var eStoragePlugin = document.getElementById('pluginObjectStorage');
var deviceId = eStoragePlugin.GetUSBDeviceID(0);
var mountPath = eStoragePlugin.GetUSBMountPath(deviceId, 0);
var USBRootPath = '$USB_DIR/' + mountPath;
var fileSystemObj = new FileSystem();
var data = fileSystemObj.readDir(USBRootPath);
```

Limitations:

- No `<object id="pluginObjectStorage" classid="...">` declaration exists in the corpus.
- No `SAMSUNG-INFOLINK-STORAGE` CLSID exists in the corpus.
- No full method list, argument types, return types, event list or error contract is documented.
- The guide says other functions exist for more USB ports/partitions but does not enumerate them (`CImageViewer Module.txt:131-132`).
- The documented Plugin Objects list contains only TVMW, Video, NNavi and AppCommon (`Plugin Objects.txt:72-82`) plus the SEF host and Network elsewhere; no Storage object.

Status: `DOCUMENTED USAGE ONLY`; not a safe widget contract for fresh code. An already-existing object may be inspected at runtime, but it must not be invented or created from a guessed CLSID.

### 2.4 WebAPI `filesystem` / `deviceapis.filesystem.file`

These pages are present locally but have no year/SDK compatibility header tying them to UE32ES6307/MST10. Treat as `DISCOVERED`, not target-confirmed.

| API | Source | Signature | Return / mode | Status |
|---|---|---|---|---|
| `webapis.filesystem.resolve(location, onsuccess, onerror?, mode?)` | `/tmp/opencode/legacy/text/api/api-references/application/tv-control/FILESYSTEM.txt:4-13,27-61` | virtual path; modes `r`, `rw`, `a`, `w` | Void; callbacks; `onsuccess(File)` | `DISCOVERED` |
| `deviceapis.filesystem.file.createDirectory(dirPath)` | `FILESYSTEM.FILE.txt:29-48` | relative DOMString | File | `DISCOVERED` |
| `deleteDirectory(directory, recursive, onsuccess?, onerror?)` | `:50-96` | DOMString, Boolean | Void, callbacks | `DISCOVERED` |
| `copyTo(originFilePath, destinationFilePath, overwrite, onsuccess?, onerror?)` | `:98-139` | strings, Boolean | Void, callbacks | `DISCOVERED` |
| `moveTo(...)` | `:141-179` | same | Void, callbacks | `DISCOVERED` |
| `createFile(filePath)` | `:181-198` | DOMString | File | `DISCOVERED` |
| `deleteFile(file, onsuccess?, onerror?)` | `:200-242` | DOMString | Void, callbacks | `DISCOVERED` |

No documented method here reads file bytes. `resolve()` produces a File handle and logs `dir.path`; no `readAsArrayBuffer`/`read()` contract follows in these pages.

### 2.5 CAPH and Pepper — later platforms, not target

CAPH Framework Overview, `/tmp/opencode/legacy/text/guides/getting-started/CAPH Framework Overview.txt:2`: compatible with SDK 5.0/5.1 and 2013/2014 models only.

`caph.platform.dtv.Device.plugin(name)` accepts names including `'Storage'` and `'FileSystem'` (`CAPH.PLATFORM.DTV.DEVICE.txt:189-212`). `sefPlugin(name, method?)` can return a plugin or call result (`:214-239`). No method list for USB byte reading is present, and this is not the 2012 Browser File API.

Binary-related CAPH items:

- `LocalStorageCache.insertBinary`, `insertBlob`, `encodeUInt8ArrayToBase64` (`CAPH.DAL.LOCALSTORAGECACHE.txt:51-62,170-251`) — caches data supplied by the app; not USB access.
- `Xhrloader.getBlob()` (`CAPH.DAL.XHRLOADER.txt:92-111`) — network loader result; not USB access.
- Pepper 2013/2014 lists `PPB_FileIO`, `PPB_FileRef`, `PPB_FileSystem`, `PPB_VarArrayBuffer` (`Pepper API reference 2013.txt:32-40,101`; 2014 equivalent `:32-36,109`) but only as interface lists, with no target-widget acquisition contract.

None of these may be attributed to UE32ES6307.

### 2.6 SEF plugin host

Exact documented object, e.g. `/tmp/opencode/legacy/text/api/api-references/media/player/PLAYER_172.txt:6-19`:

```html
<object id="plugin" classid="clsid:SAMSUNG-INFOLINK-SEF" style="width:0px; height:0px;"></object>
```

```js
var plugin = document.getElementById("plugin");
plugin.Open("Player", "1.112", "Player");
plugin.Execute("method", ...);
```

Documented CLSIDs found in the corpus: `SAMSUNG-INFOLINK-SEF`, `-TVMW`, `-VIDEO`, `-NNAVI`, `-APPCOMMON`, `-NETWORK`. No generic file-reading SEF plugin is documented for the widget. The SEF layer is used for Player/TV/AppCommon/NNavi controls, not for MP3 byte access.

---

## 3. USB lifecycle

| Step | Evidence | Widget-facing status | Notes |
|---|---|---|---|
| 1. Detect attached device | Manual: `/tmp/opencode/manuals/XTDVBEUE-ENG-1109.txt:8643-8712` shows the TV prompting "New device connected" and opening AllShare Play categories. Native logs: `smarthub-debug.txt:5564,5593-5594,5643` show `StorageManager` / USB module loading on another platform. | `UNCONFIRMED` | No documented JS USB attach/detach event. Manual behavior is TV UI, not a widget API. |
| 2. Device ID | `CImageViewer Module.txt:126` `GetUSBDeviceID(0)` | `DOCUMENTED USAGE ONLY` | Only example usage; no plugin declaration or full reference. |
| 3. Mount path | `CImageViewer Module.txt:129` `GetUSBMountPath(deviceId, 0)` | `DOCUMENTED USAGE ONLY` | Return type not documented. |
| 4. Partitions | `CImageViewer Module.txt:131-132` says other functions exist for multiple ports/partitions | `UNCONFIRMED` | Functions not enumerated. Do not guess. |
| 5. Filesystem type (FAT32 etc.) | Manual says USB Mass Storage Class (`XTDVBEUE-ENG-1109.txt:8643-8650`); SDK gives no JS filesystem-type probe | `UNCONFIRMED` | No API to query FAT32/NTFS from widget docs. |
| 6. Root path | `readDir.txt:26-31`: `'$USB_DIR' + usb_mount_path`; `CImageViewer Module.txt:130`: `'$USB_DIR/' + mountPath` | `DOCUMENTED` for these tokens; target behavior `UNCONFIRMED` | `$USB_DIR` is an API token, not a general filesystem namespace. CImageViewer example `$USB_DIR/sda1/...` is illustrative, not a universal mount. |
| 7. Enumerate directories | `readDir.txt:11-31` | `DOCUMENTED`; target `UNCONFIRMED` | Returns metadata array or `false`. |
| 8. Read file content | No documented USB content reader in Legacy File API | `UNSUPPORTED` in documented widget context | `readDir` returns names only; `openFile` is `$WIDGET`-only. |
| 9. Read binary bytes | `Filesystem.txt:18-19` explicitly says binary file not supported | `UNSUPPORTED` in Browser File API | No byte/range/ArrayBuffer API on target class. |
| 10. Size and metadata | `readDir.txt:19-24` | `DOCUMENTED` | name, isDir, size, atime, mtime, ctime. No ID3. |
| 11. Plug/unplug tracking | No JS event found | `UNCONFIRMED` / no documented API | Native `OnDevice*` strings in UART are internal logs only. |
| 12. Safe completion | `closeCommonFile.txt:11-20` for common files; no USB handle lifecycle | `DOCUMENTED` only for common area | Nothing to close for `readDir` metadata. |

### Are `$USB_DIR`, `$USB_DIR/` and `$USB_DIR/<mountPath>` real paths?

They are documented tokens used by specific APIs:

- `readDir.txt:26-31` constructs `'$USB_DIR' + usb_mount_path`.
- `CImageViewer Module.txt:130` constructs `'$USB_DIR/' + mountPath`.
- `CImageViewer Module.txt:155` shows the illustrative literal `'$USB_DIR/sda1/myphotos/picture_2.jpg'`.

They are not documented as a general OS path that can be passed to arbitrary APIs such as `openFile`, `sf.core.readFile` or `XMLHttpRequest`. Treat them as API-specific virtual roots.

---

## 4. Reading file contents — the central boundary

### 4.1 What can be read

| Context | API | Data form | Status |
|---|---|---|---|
| Widget install directory | `openFile('$WIDGET/...', 'r')` + `readAll()`/`readLine()` | String | `DOCUMENTED` |
| Common app I/O area | `openCommonFile(...)` + `readAll()`/`readLine()` | String | `DOCUMENTED` |
| Apps Framework app resources | `sf.core.readFile(path)` | String | `DOCUMENTED` |
| USB directory entries | `FileSystem.readDir(...)` | Metadata array | `DOCUMENTED` |
| USB file bytes | none found in target-class widget API | — | `UNSUPPORTED` in documented context |

### 4.2 Why `openFile()` cannot be used for USB

`openFile.txt:25-27` limits it to the directory where the application is installed and gives only `$WIDGET` usage. The File API overview (`File API.txt:5-12`) distinguishes the common application I/O area from USB; `readDir` is the only documented USB-specific method. There is no documented mode or path token that turns `openFile()` into a USB byte reader.

### 4.3 Binary, range and streaming

- `Filesystem.txt:18-19`: binary format file is not supported by the Browser FileSystem.
- No documented `seek`, offset, byte count, `ArrayBuffer`, `Uint8Array`, `Blob`, `FileReader`, `readAsArrayBuffer`, `createObjectURL` or stream handle exists in the target-class corpus.
- CAPH `insertBinary`/`insertBlob` and Pepper `PPB_FileIO` are later-platform artifacts and cannot fill this gap for UE32ES6307.
- `webapis.filesystem.resolve()` returns a File handle but the local pages do not document reading its bytes.

Conclusion: the documented widget can know **that** an MP3 exists, its name, size and timestamps. It cannot obtain MP3 bytes through documented target-class APIs, so ID3v1/ID3v2 and APIC parsing on the TV is `UNSUPPORTED`.

---

## 5. System applications and internal TV mechanisms

### 5.1 TV capability

The 2012 e-Manual confirms that the TV itself can browse and play USB media:

- `/tmp/opencode/manuals/XTDVBEUE-ENG-1109.txt:8643-8712`: AllShare Play views/plays photos, music and movies from USB Mass Storage Class devices, PCs and DLNA devices; USB prompts category selection; folders and files are displayed.
- `:9931-10010`: AllShare Play Music flow — select Music, select device, select folder/file, play, fast-forward/rewind.

This is `DOCUMENTED` TV functionality. It is **not** proof that a widget can enumerate or launch that media app.

### 5.2 Widget-facing launch/content APIs

- Official `Common.API.Widget` surface (`/tmp/opencode/research-text/widget-object.txt:6-27`) lists `sendReadyEvent`, `sendExitEvent`, `sendReturnEvent`, `blockNavigation`, `putInnerHTML`; no media-app launch or content query.
- Project `AppsManager` explicitly reports no documented Orsay 2012 widget inventory/cross-widget launch API and excludes Tizen `getApps`/`launch` (`tv/shell/orsay/js/runtime/apps-manager.js:3-11,54-121`).
- The only device-confirmed external call in this project is the exact community-sourced browser scenario `runSearchWidget("29_fullbrowser", "http://www.google.com")` (`tv/shell/orsay/js/runtime/external-apps-provider.js:28-42,164-165`). It is not an official API and does not establish media-app launch.
- `36_allshare` is community-sourced, unverified and launch-disabled (`system-apps-provider.js:32-45`).
- No `sf.service.MediaBrowser` or `sf.service.Content` was found anywhere in the corpus.
- No documented widget API returns the built-in media app's content list.

### 5.3 Internal logs are not widget APIs

`/tmp/opencode/uart.txt` and `/tmp/opencode/orsay-research/smarthub-debug.txt` show internal native components: FileSystem plugin open, `StorageManager`, `LoadUSBModules`, `Scanner` and `GetFileInfo`. However their identity is `T-MST14DEUC-2600.4` / `UE50H6400` (`uart.txt:1234,2508-2509,3392`), not the target. These logs demonstrate internal platform machinery on another TV/firmware; they provide no callable widget contract and cannot be transferred to MST10.

---

## 6. Player API and local paths

Source: `/tmp/opencode/legacy/text/api/api-references/media/player/PLAYER_172.txt`.

Exact object and discovery, `:6-19`:

```html
<object id="plugin" classid="clsid:SAMSUNG-INFOLINK-SEF" style="width:0px; height:0px;"></object>
```

```js
plugin = document.getElementById("plugin");
plugin.Open('Player', '1.112', 'Player');
plugin.Execute(method, ...);
```

Documented methods, `:23-50`: `InitPlayer`, `StartPlayback`, `Stop`, `Pause`, `Resume`, `JumpForward`, `JumpBackward`, `SetPlaybackSpeed`, `GetDuration`, `GetVideoResolution`, `GetAvailableBitrates`, `GetCurrentBitrates`, `GetPlayerVersion`.

Launch contracts:

| Method | Source | Parameter | Return |
|---|---|---|---|
| `InitPlayer(url)` | `:249-270` | generic String `url` | always `true`; does not start playback |
| `StartPlayback()` | `:272-292` | none | Boolean success/fail |
| `Play(url)` | `:294-313` | generic String `url` | Boolean success/fail |

Important boundaries:

- The document does **not** define `file://`, `$USB_DIR`, `$WIDGET` or Storage-plugin paths as accepted URL schemes.
- There is no documented "unsupported local path" error. `OnStreamNotFound` is about a streaming server (`PLAYER_172.txt:88-92`); `OnConnectionFailed` is about HTTP/HTTPS streaming (`:53-57`); `OnRenderError` reports unsupported container/codec/resolution (`:123-128`).
- `SetDisplayArea` and `SetInitialBufferSize` appear only in examples (`:267-270,289-292`), not in the method index.
- Informational calls are `GetDuration` (`:433-452`, `-1` on failure), `GetVideoResolution` (`:453-474`), bitrate getters (`:476-518`) and `GetPlayerVersion` (`:520-536`).
- No title, artist, album, genre or album-art method exists. Player metadata is stream/playback state only.

`sf.service.USB.show()` returns an Array of selected path strings (`SF.SERVICE.USB.txt:56-63`) but does not define the prefix or prove Player compatibility. Passing that raw string to `Play`/`InitPlayer` is implemented in the diagnostic screen (`tv/shell/orsay/js/usb-native-player.js:673-699`) but remains `UNCONFIRMED` on the physical TV.

`webapis.avplay` is a different WebAPI-generation API (`/tmp/opencode/legacy/text/api/api-references/media/av-funtion/AVPlay_148.txt:1-8,155-170`) and must not be used to infer Legacy SEF Player path support.

---

## 7. Capability matrix

| Возможность | API | Документация | Orsay/MST10 | Доступ из Widget | Статус |
|---|---|---|---|---|---|
| Обнаружение USB | TV AllShare UI; native StorageManager logs | Manual `XTDVBEUE-ENG-1109.txt:8643-8712`; logs other platform | TV UI exists; widget event absent | No documented JS event | `UNCONFIRMED` for widget |
| Получение ID устройства | `pluginObjectStorage.GetUSBDeviceID(0)` | `CImageViewer Module.txt:126` | Example-only, target-class doc | Only if object already exists; no declaration | `DOCUMENTED USAGE ONLY` |
| Получение mount path | `pluginObjectStorage.GetUSBMountPath(deviceId, 0)` | `CImageViewer Module.txt:129` | Example-only | Same restriction | `DOCUMENTED USAGE ONLY` |
| Чтение каталога | `new FileSystem().readDir('$USB_DIR' + mountPath)` | `readDir.txt:11-31` | Legacy 2012 class | Yes, metadata only | `DOCUMENTED`; target `UNCONFIRMED` |
| Получение размера файла | `readDir(...)[i].size` | `readDir.txt:19-24` | Legacy 2012 class | Yes | `DOCUMENTED`; target `UNCONFIRMED` |
| Чтение текстового файла | `openFile('$WIDGET/...','r').readAll()`; `openCommonFile(...)` | `openFile.txt`, `openCommonFile.txt`, `readAll.txt` | Legacy 2012 class | App/common area only | `DOCUMENTED` |
| Чтение бинарного файла | none in target-class widget API | `Filesystem.txt:18-19` forbids binary | Not documented | No | `UNSUPPORTED` in documented widget context |
| Чтение диапазона байтов | none | negative search | Not documented | No | `UNSUPPORTED` in documented widget context |
| Потоковое чтение | none | negative search | Not documented | No | `UNSUPPORTED` in documented widget context |
| Получение ID3 | none | Player method list; File API | Not documented | No byte access | `UNSUPPORTED` on TV |
| Получение APIC | none | same | Not documented | No byte access | `UNSUPPORTED` on TV |
| Передача файла Player API | `plugin.Execute("Play", path)` / `InitPlayer(path)` | `PLAYER_172.txt:249-313` | Legacy SEF Player | Yes, generic url parameter; path scheme unknown | `DOCUMENTED` call; path acceptance `UNCONFIRMED` |
| Запуск системного Media Player | no documented widget API | Manual shows TV feature only | TV can play internally | No confirmed appID/URI contract | `UNCONFIRMED` / not widget-documentable |

---

## 8. Explanation of `r.lang.SID_USB`

Evidence chain:

1. `sf.service.USB` is an Apps Framework 2.0.0 service; its documented include is only `loader.js` (`SF.SERVICE.USB.txt:12-14`).
2. A real AF application also needs `app.json`, `init.js` with `onStart()`, scenes, and optional `lang/[code].js` resources loaded through `app.json.languages` (`Coding Your AppsFramework Application.txt:22-77`, `Framework.txt:38-57`).
3. `sf.core.getEnvValue('lang')` only reads Smart Hub GET parameters (`SF.CORE.txt:80-101`); it does not load language resources.
4. No `SID_USB` string or `r.lang` definition exists in the local corpus.
5. The diagnostic page loads `Widget.js`, `TVKeyValue.js`, `af/2.0.0/loader.js` but has no `app.json`, `init.js`, scenes or `lang/*.js` (`tv/shell/orsay/usb-native-player.html:7-9`).

Therefore the service module can load while its language dictionary is not initialized. The physical error `TypeError: undefined is not an object (evaluating r.lang.SID_USB)` is consistent with that missing AF bootstrap. This is an inference bounded by documentation and the observed error, not a decompiled statement from Samsung source. No fake `lang` object or invented translation is justified.

---

## 9. Current Svyatogor Runtime boundary

Reviewed source:

- `tv/shell/orsay/js/runtime/api-registry.js:1-7,153-159,269-287`: safe detection/registration; SEF `Open()` opt-in and disabled by default.
- `tv/shell/orsay/js/runtime/native-read-provider.js:1-8,130-148,350-362`: read-only WebAPI info/channel adapter; no filesystem.
- `tv/shell/orsay/js/runtime/system-apps-provider.js:1-11,62-191,220-259`: presence checks only; never launches, no SEF/KEY/SOAP state change.
- `tv/shell/orsay/js/runtime/media-manager.js:1-8,51-69`: read-only media facade; `playbackControlExposed:false`.
- `tv/shell/orsay/js/runtime/control-manager.js:1-14,264-271,398-466,543-551`: control candidates only; real providers blocked by default.
- `tv/shell/orsay/js/runtime/widget-manager-diagnostics.js:226-264,266-329`: probes `FileSystem/openFile/openCommonFile/readDir` presence and reads own `$WIDGET/config.xml`; no USB path opened or listed.
- `tv/shell/orsay/js/runtime/external-apps-provider.js:22-234,488-586`: detects widget methods, guarded browser launch only; no content API.

The Runtime does not expose a new filesystem capability. The Native Player diagnostic deliberately calls the documented Player plugin outside Runtime gating, but only for the isolated experiment.

---

## 10. Limitations classified

| Limitation | Category |
|---|---|
| Binary I/O absent from `FileSystem` | Specific Legacy File API limitation, explicitly documented (`Filesystem.txt:18-19`) |
| `openFile` limited to `$WIDGET` | Specific Legacy File API limitation (`openFile.txt:25-27`) |
| `readDir` returns metadata only | Specific USB File API limitation (`readDir.txt:19-31`) |
| Storage plugin has no object declaration/method reference | Missing documented functionality in corpus |
| No USB attach/detach JS event | No documented functionality found; internal logs are irrelevant to widget |
| No generic system media app launch/content list | No documented widget API; TV capability only |
| `sf.service.USB` fails outside AF bootstrap | Apps Framework initialization limitation; observed on target, inferred cause |
| Player path scheme unknown | Missing confirmation; document says only generic `url` |
| ID3/APIC unavailable on TV | Consequence of no byte access plus no Player metadata API |
| CAPH/Pepper/WebAPI file/blob APIs exist | Later or undated platform discovery, not UE32ES6307 |
| No firmware/system app package locally | Research material limitation; no decompilation possible in this pass |

---

## 11. Most promising route and minimal next experiment

### Full binary MP3 access

There is **no documented target-class widget API** that provides USB file bytes. The closest documented surface is `FileSystem.readDir()` metadata plus the `sf.service.USB`/Storage path tokens. The CAPH/Pepper/WebAPI layers contain richer file/blob concepts, but they are either later-platform or undated and cannot be safely applied to MST10. Internal TV scanners clearly process media files, but no widget-facing service is documented.

Therefore full MP3 byte/ID3/APIC access from an unmodified UE32ES6307 widget is `UNSUPPORTED` in the documented context, not merely "not found in one class".

### Practical playback-only route without ID3

1. Fix or bypass `sf.service.USB` bootstrap:
   - either rebuild the screen as a genuine Apps Framework app with real Samsung language resources, or
   - keep the current in-app `FileSystem.readDir()` browser that uses `$USB_DIR` tokens.
2. Pass the raw selected path unchanged to `plugin.Execute("Play", path)` or `InitPlayer(path)` + `StartPlayback()`.
3. Display only honest metadata from filename/`readDir`; state that ID3/APIC is unavailable.

This route can be tested for audible playback, but it cannot deliver tags or cover art.

### Minimal read-only next experiment on the TV

Not performed in this pass. It should be additive and diagnostic only:

1. On the diagnostic screen, report `typeof FileSystem` and whether `readDir('$USB_DIR')` and `readDir('$USB_DIR/')` return arrays; log the exact first entries.
2. Report whether `document.getElementById('pluginObjectStorage')` exists on UE32ES6307. If it exists, enumerate only documented method names `GetUSBDeviceID` and `GetUSBMountPath`; do not invent a CLSID or call unknown methods.
3. If a valid USB path is obtained, attempt `sf.core.readFile(path)` on a tiny known **text** file and report the exact returned type/value or error. Do not treat a failure as proof about all APIs; do not use it for MP3 bytes.
4. Run Player `Play(path)` and `InitPlayer(path)` + `StartPlayback()` with the exact raw path, log all return values and events, and report whether sound is heard.
5. Do not change firmware, system files, `widgetlist.xml`, source control state, TV source or other applications.

This experiment can confirm real root/path shape and Player acceptance. It does not create a new byte-read API; a new official contract would be required for ID3/APIC on the TV.

---

## 12. Final answer to the main question

**Can we obtain full USB file access from our own Orsay Widget, including binary MP3 reading?**

No, not through any documented API available for the UE32ES6307 / MST10 2012 widget runtime. The widget can discover USB paths and enumerate metadata via `FileSystem.readDir()`, and it can pass a raw path to the Legacy Player plugin, but:

- `FileSystem` explicitly does not support binary files;
- `openFile()` is limited to the widget install directory;
- no documented `readFile` for USB bytes, range read, seek, `ArrayBuffer`, `Blob` or `FileReader` exists;
- `pluginObjectStorage` has only two example method calls and no object declaration or full API;
- system media apps can play USB files, but no widget-facing launch/content/byte service is documented;
- Player has no ID3/APIC methods and does not document local path schemes.

Practical alternatives that remain real:

- path-only USB browsing plus Native Player for audio, with no ID3/APIC;
- a genuine Apps Framework bootstrap if the native `sf.service.USB` picker is required;
- preprocessing metadata outside the TV if mandatory tags are required, which is outside the direct-USB/no-companion constraint and was not implemented here.

No alternative in this research justifies inventing APIs, using HTML5 Audio as proof of filesystem access, sending SOAP/DIAL, changing firmware, or claiming on-device success without physical verification.
