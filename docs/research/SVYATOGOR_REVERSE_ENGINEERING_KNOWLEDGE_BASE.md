# Svyatogor TV OS — Reverse Engineering Knowledge Base

Status: working technical reference. Last consolidated: 2026-11-29.  
Target: Samsung UE32ES6307, Orsay / Samsung Legacy Smart TV, MST10, firmware `T-MST10PDEUC-2007.0`, widget viewport `960×540`, ES5 / legacy WebKit.

This file is the single consolidated knowledge base for the project. It intentionally preserves negative results and distinguishes code facts, documentation facts, and physically verified behavior. No TV control, installation, synchronization, firmware change, or network experiment was performed while creating this document.

## Confidence vocabulary

| Status | Meaning in this document |
|---|---|
| `CONFIRMED_ON_DEVICE` | Physically observed on UE32ES6307; evidence is in project diagnostics or earlier physical-test records. |
| `CONFIRMED_IN_CODE` | Present in source or a system artifact; execution/behavior is not claimed. |
| `DOCUMENTED` | Found in Samsung SDK/official archive or other documentation; not physically verified here. |
| `PRESENT_UNTESTED` | Detected on the TV or in code, but working behavior was not established. |
| `UNSUPPORTED` | A concrete negative result was recorded. |
| `BLOCKED` | Platform or policy rejected the call. |
| `UNKNOWN` | No reliable evidence yet. |

A method existing in code or documentation is never treated as proof that it works on this TV. `CALL_ACCEPTED`, HTTP 200, or a positive API return without visual/state verification is not claimed as functional success.

---

## 1. Project Overview

Svyatogor TV OS is an alternative Smart Hub shell implemented as an Orsay Widget. It is not a firmware replacement. It provides:

- A home/sections UI with internal tools and launchable external apps.
- An `ApplicationRegistry` and `ApplicationRuntime` for internal Svyatogor applications.
- An `ExternalAppsProvider` that performs guarded read-only checks and single-step guarded launches.
- Native/read providers and diagnostics for TV identity and state.
- A control-manager layer with `allowTVRead` and `allowTVControl` kept `false` by default.
- A CImageViewer diagnostic page with separately confirmed manual actions.
- Stage 10.4 Media Source diagnostics using `webapis.tv.window`, implemented behind explicit ENTER actions.

Current build state from the project:

- Runtime version: `1.10.4-media-source`.
- `config.xml` version: `1.1040`.
- Final manual-install ZIP: `tv/shell/orsay/Widget/Svyatogor_1_10_4_media_source_Europe_20261128.zip`.
- ZIP size: `151859 bytes`; file count: `69`; `tests/` excluded.
- `build-zip.sh` does not touch `widgetlist.xml`. At that earlier build it was stale (`size=149511`, description `UI Organization 1.9.5`, download `Svyatogor_1_10_3_imageviewer_Europe_20261128.zip`) and must not be treated as evidence of installed apps. The current Stage 2 deployment manifest state is recorded in §35.

Relevant source roots:

- `tv/shell/orsay/js/`
- `tv/shell/orsay/js/runtime/`
- `tv/shell/orsay/css/`
- `tv/shell/orsay/*.html`
- `tv/shell/orsay/config.xml`
- `tv/shell/orsay/widgetlist.xml`
- `tv/shell/orsay/tests/visual-qa/`
- `docs/architecture/orsay-api-matrix.md`
- `docs/architecture/orsay-runtime.md`

## 2. Target Hardware

| Property | Value / status |
|---|---|
| Model | Samsung UE32ES6307 — user/target identity; `CONFIRMED_ON_DEVICE` context in project records |
| Platform | Orsay / Samsung Legacy Smart TV — `CONFIRMED_ON_DEVICE` platform context |
| SoC family | MST10 — environment/project context, not read from a device API |
| Firmware | `T-MST10PDEUC-2007.0` — user-provided, **not device-confirmed**; device snapshot recorded `НЕ ПОДТВЕРЖДЕНО` |
| Product code | Device snapshot recorded `НЕДОСТУПНО` |
| Viewport | `960×540`, `devicePixelRatio=1` — `CONFIRMED_ON_DEVICE`; LCD panel physical resolution remains unknown |
| Runtime | Samsung Orsay Widget, legacy WebKit, ES5 only |
| Package format | Widget ZIP with `config.xml`, no npm dependencies |

Important correction: earlier wording that `webapis.tv.info` returned model/firmware on this TV is not supported by a raw device capture. The repository contains stub-based QA values (`FW-TEST`, `FW-SYSTEM`, `RU`, `3`, `1500000000`) that are not device facts. See contradictions in section 14.4.

Limitations derived from the platform:

- ES5 syntax only; no `let`, `const`, arrow functions, `Promise`, `fetch`, template literals, or modern module syntax in shipped widget code.
- No automatic widget installation, TV sync, `widgetlist.xml` modification, or automatic launch.
- No firmware, bootloader, service-menu, panel, tuner, or system-file modification.
- No SEF `Open()` / `Execute()`, no Legacy `KEY_*`, no DIAL POST, no SOAP `Set*`, no `sf.service.ImageViewer`.

## 3. Runtime Architecture

### 3.1 Orsay widget layer

The widget starts from `tv/shell/orsay/index.html` and loads ES5 scripts from `js/` and `js/runtime/`. Navigation is keyboard/remote driven through one input manager. The UI is a set of screens/sections rather than independent browser pages.

Script order in `index.html:8-56`:

1. Samsung host scripts: `$MANAGER_WIDGET/Common/API/Widget.js`, `TVKeyValue.js`, `Plugin.js`, optional `webapis.js`.
2. Runtime modules: `api-registry.js`, `input-manager.js`, `tv-manager.js`, `system-manager.js`, `media-manager.js`, `control-manager.js`, `apps-manager.js`, `application-registry.js`, `application-runtime.js`, `svyatogor-apps.js`, `real-renderingcontrol-provider.js`, `native-read-provider.js`, `runtime.js`, `display-diagnostics.js`, `device-data.js`, `navigation.js`.
3. `js/main.js`.

A hidden `#remote-focus` element exists at `index.html:111`. In Mock Mode browser keys are translated in `js/main.js:164-201`; no second DOM key handler is attached. `InputManager` maps `keyCode` through `TVKeyValue` or a generic fallback and emits `input:key` / `input:key:<NAME>` (`js/runtime/input-manager.js:122-139`). `Main.onRuntimeKey()` is the single Home handler (`js/main.js:229-250`).

Static REA analysis of the widget JavaScript tree parsed 31 selected source files into a JavaScript application graph with 84 graph nodes and 105 relations, with 13 JavaScript modules inventoried in the selected page. This is a static fact only; it does not prove execution.

REA evidence:

- Application graph parent: `ev_af8b3a61c00fbe9636ebc2bb6e80459acdc9af0e41b694eda2ba06a311c0732a`
- Module inventory page: `ev_fa6cdfe0d1f10e84990f896b772505ef58607c82c88b560bab25d05eb23b2f3e`

### 3.2 Svyatogor runtime modules

Key modules and their roles:

| File | Role |
|---|---|
| `js/runtime/runtime.js` | Core runtime object and state. |
| `js/runtime/input-manager.js` | Remote/key input normalization. |
| `js/runtime/api-registry.js` | API surface registration and capability reporting. |
| `js/runtime/application-registry.js` | Internal application definitions. |
| `js/runtime/application-runtime.js` | Internal application lifecycle/navigation. |
| `js/runtime/external-apps-provider.js` | External app discovery/read checks and guarded launch path. |
| `js/runtime/system-apps-provider.js` | Native/system app and CImageViewer presence diagnostics. |
| `js/runtime/native-read-provider.js` | Read-only native TV data adapters. |
| `js/runtime/control-manager.js` | State-changing control gateway; disabled by default. |
| `js/runtime/tv-manager.js` | TV information/channel wrappers. |
| `js/runtime/media-manager.js` | Media-related runtime state. |
| `js/runtime/system-manager.js` | System-level runtime helpers. |
| `js/runtime/diagnostics.js` | Diagnostic screens. |
| `js/runtime/display-diagnostics.js` | Display/device diagnostics. |
| `js/runtime/real-renderingcontrol-provider.js` | SOAP RenderingControl read path, gated by control flags. |
| `js/sections.js` | Home/sections UI and Applications entry points. |
| `js/system-imageviewer.js` | Stage 10.3/10.4 CImageViewer + Media Source diagnostic controller. |

`Runtime.start()` (`js/runtime/runtime.js:161-247`) creates `APIRegistry`, calls `detect()`, creates `Common.API.Widget` only if detected, and instantiates `input`, `tv`, `system`, `media`, `control`, `apps`, `applicationRegistry`, and `application`. Built-ins `home`, `system`, and `diagnostics` come from `js/runtime/svyatogor-apps.js:17-77`. `NativeReadProvider` is created only when `!controlMock && registry.isAvailable("tv.info")` and is not registered in `ControlManager`. `runtime:ready` is emitted after setup.

`ApplicationRegistry` (`js/runtime/application-registry.js`) uses null-prototype maps, reserved-key rejection, and a strict ID pattern. `ApplicationRuntime` (`js/runtime/application-runtime.js`) implements `REGISTERED → STARTING → RUNNING → STOPPING → STOPPED → ERROR`, optional hooks, and `app:*` events through the existing Runtime bus. `AppsManager` (`js/runtime/apps-manager.js`) honestly returns `UNSUPPORTED`; there is no documented Orsay 2012 read-only inventory or cross-widget launch API.

Device data (`js/runtime/device-data.js`) uses live `Runtime.readNativeInfo()` when available; otherwise it falls back to a captured UPnP snapshot at `2026-11-28T02:08:01+03:00`. Every value carries `source`, `confidence`, `freshness`, and `status`; mock values are explicitly `[MOCK]`. Snapshot facts include model `UE32ES6307`, source `TV` id `0`, seven listed sources, and media state `NO_MEDIA_PRESENT`. A snapshot is not a live device read.

`ExternalAppsProvider` (`js/runtime/external-apps-provider.js:28-40`) records `29_fullbrowser` / `http://www.google.com` as `CONFIRMED_ON_DEVICE`. `getLaunchables()` filters on `confirmedOnDevice === true`; `js/sections.js:143-159`, `:332-333` turns those into Applications cards. Diagnostic pages require two ENTERs; normal Applications cards launch on one deliberate ENTER. Mock and QA never call the real API.

### 3.3 Safety gates

- Runtime defaults (`js/runtime/runtime.js:13-30`): `probeSEF:false`, `allowSEFReads:false`, `allowTVRead:false`, `allowTVControl:false`, `controlMock:true`, `notifyWidgetReady:false`, `inputTarget:null`.
- `controlMock:true` is fail-closed: a missing flag cannot reach a real provider.
- `ControlManager` whitelists operations and routes them through one policy-checking `invoke()`.
- `RealRenderingControlProvider` creates no XHR at load; only `GetVolume` / `GetMute` are readable; `setVolume` / `setMute` always return `WRITE_BLOCKED`.
- Mock Mode never calls real TV APIs.
- Source switching and CImageViewer actions are separate ENTER actions; no calls occur on page load.
- If current source is unknown, switching is blocked.
- If the saved source is missing, restore is blocked.
- After switching, the first RETURN/EXIT before restore shows `WARNING · TV MAY REMAIN ON MEDIA · USE Restore Previous Source`; the second exit proceeds.

REA located the control gates statically:

- `allowTVControl` reads in `js/runtime/control-manager.js` at lines 272 and 528, and `js/runtime/real-renderingcontrol-provider.js` at line 474.
- Trace evidence: `ev_43ce51ce6b852a7a8972579cb7dc0d39b6ad8652ab50cf8ebf5c97e48db213a5`.

## 4. API Catalog

### 4.1 `Common.API.Widget`

| Method | Signature / use | Status | Evidence |
|---|---|---|---|
| `runSearchWidget` | `new Common.API.Widget().runSearchWidget("29_fullbrowser", "http://www.google.com")` | `CONFIRMED_ON_DEVICE` for this exact call only | User-confirmed physical launch and return; also statically traced in `js/runtime/external-apps-provider.js:175` and `js/external-apps.js`. Absent from official `Widget Object.pdf`; community-sourced syntax. |
| `getSearchWidgetListPath` | Read-only widget-list path API | `UNVERIFIED` on this firmware | A 2014 community report cited `file://localhost/mtd_down/common/WidgetMgr/searchWidgetList.xml` as empty/unusable; QA path values are stubs. No installed-app inventory confirmed. |
| `getChannelWidgetListPath` | Channel widget-list path API | `UNVERIFIED` | No public confirmation for this firmware; QA constant `file://localhost/mtd_down/common/WidgetMgr/channelWidgetList.xml` is a stub. |

REA evidence:

- Literal `runSearchWidget`: `ev_49072f15a29029f84d358f2e9bc18bedc927b241bb42f4ba060647a8a975a4ac`.
- Property `runSearchWidget`: `ev_1a36e49da2b09017db6fe6c50027a37d658483aee8d5a80754640a93e1e6d2ea`.

Confirmed ES5 example:

```js
var widget = new Common.API.Widget();
widget.runSearchWidget("29_fullbrowser", "http://www.google.com");
```

This launches Samsung Full Browser on the tested TV and control returns to Svyatogor after the browser closes, according to the user's physical report recorded in `docs/architecture/orsay-runtime.md:857`, `:885`, `:896`, `:915`. The QA harness never called the real API; it used a stub and explicitly reported `NO CALL` / `CALL_ACCEPTED`. A simulated return via `page.goto(index.html?section=applications)` is not device evidence. No other widget ID, unknown-ID behavior, or `extraInfo` format is confirmed.

### 4.2 `webapis.tv.info`

Documented Legacy WebAPI for 2012 MST10 platforms. Methods listed in `docs/architecture/orsay-api-matrix.md:43`, `:100`, `:103` and `docs/architecture/orsay-runtime.md:694`:

`getCountry`, `getLanguage`, `getDeviceID`, `getFirmware`, `getModel`, `getProduct`, `getVersion`, `getEpochTime`, `getTimeZone`.

Status: `DOCUMENTED` overall. The device snapshot recorded Product Code `НЕДОСТУПНО` and Firmware `НЕ ПОДТВЕРЖДЕНО` (`docs/architecture/orsay-runtime.md:471-472`, `:479`; `tv/shell/orsay/tests/visual-qa/artifacts/stage7-report.txt:37`; `stage82-final-home-report.txt:37`). No raw device capture proving successful `webapis.tv.info` reads is stored in the repository. The later claim that Model/Firmware/Region/TZ/Language/Version/EpochTime reads were integrated (`orsay-runtime.md:726-734`) is based on stub QA artifacts with fake values, not device reads.

It did **not** provide confirmed volume, mute, or source state.

No ES5 example is marked device-confirmed here. Exact wiring is in `js/runtime/tv-manager.js` and `js/runtime/device-data.js`.

### 4.3 `webapis.tv.channel`

| Method | Status | Result |
|---|---|---|
| `getCurrentChannel()` | `PRESENT_UNTESTED` with physical `ERROR` | Test 8.2.2 ended in `ERROR`; cause outside the widget was not established. The System UI deliberately does not retry. This must not be reported as working. |

`webapis.tv.channel` method names are documented in `docs/architecture/orsay-api-matrix.md:42`, `:102`; `tune`, `tuneUp`, and `tuneDown` are excluded by policy. `getChannelList`, `findChannel`, `getProgramList`, and `getNumOfAvailableTuner` are documented but not implemented in the target build (`orsay-runtime.md:696-697`, `:217`).

Contradiction: `docs/architecture/orsay-runtime.md:1018` claims `getCurrentChannel()` returned a real channel in previous QA artifacts. That claim is based on `artifacts/native-read-192-report.json:51-68` and `ui-native-192-report.json:51-68`, which use a stub returning `{"major":28,"minor":0}` (`tests/visual-qa/native-read-qa.js:89-91`). The System UI `API_ERROR` row is also an injected stub failure (`artifacts/system-192-report.json:50-52`; `tests/visual-qa/system-qa.js:84-86`). Neither is device evidence. SOAP `GetCurrentMainTVChannel` separately timed out after 2×5 s (`diagnostics/report/diagnostic_report.md:58`, `:100`, `:133`).

REA found `getCurrentChannel` in `js/runtime/tv-manager.js` and `js/runtime/native-read-provider.js`:  
`ev_726623adc5dbb6d841fcddc3c32e8a09bcac9e2153e981d3f5901a710d9abf92`.

### 4.4 `webapis.tv.window`

Documented in Samsung `TV.WINDOW.pdf` from the official `Legacy-API_References.zip`:

- `getSource(windowID)` — synchronous read.
- `setSource(windowID, source)` — synchronous Boolean return.
- `getAvailableWindow()` — asynchronous.

Known constant: `PL_WINDOW_SOURCE_MEDIA = 43`, reused from SEF `Window` plugin documentation. The SEF plugin itself requires forbidden `Open()` / `Execute()` and is not used.

Status: `DOCUMENTED`; physical presence and behavior on UE32ES6307 remain unverified. Stage 10.4 uses guarded `webapis.tv.window.getSource(0)` and `webapis.tv.window.setSource(0, 43)` only after explicit ENTER.

REA located `webapis.tv.window` reads in `js/system-imageviewer.js` at lines 265–266:  
`ev_20088aa05f1e65cdb34a1c54f065edbb3f011a6b411229842668c64b87917f72`.

No ES5 example is presented as device-confirmed here because the physical call has not yet been verified.

### 4.5 `CImageViewer`

Documented Common module (`CImageViewer Module.pdf`, SDK 2.5–5.1): `new CImageViewer(name)` with `play(url,w,h)`, `setFrameArea(l,t,w,h)`, `show()`, `stop()`, `clearScreen()`, `hide()`, `destroy()`. Status: `DOCUMENTED` for signatures, `PRESENT_UNTESTED` on UE32ES6307. `CImageViewer.js` was previously found present on the TV; method availability and visual image display were not confirmed. QA shows constructor `SUCCESS · PRESENT` and 7 methods `PRESENT · 7` using stubs only; most statuses `NOT_INITIALIZED`.

Current code supersedes the older API-matrix claim that CImageViewer is unused: `system-imageviewer.html:10` loads `CImageViewer.js`, and `js/system-imageviewer.js:38-54` defines 13 manual actions, with construction at `:559` and calls at `:588-594`.

REA located `CImageViewer` reads in:

- `js/runtime/system-apps-provider.js:147` and `:152`.
- `js/system-imageviewer.js:246`, `:256`, `:559`.

Trace evidence: `ev_5444a6a2bd2a23827c160e7da0f2552170e9e25ffd9851df628a400ec5dd638c`.

The Stage 10.4 controller sequences actions manually: Save Source → Switch to Media → Initialize → Set Frame → Play Image → Show → Stop → Clear Screen → Hide → Destroy → Restore Previous Source. `SUCCESS` means only "no exception or positive API return", not visual display.

### 4.6 SOAP / RenderingControl

- Host-side SOAP POST `GetVolume` and `GetMute` returned HTTP 200 with `CurrentVolume=0`, `CurrentMute=0`; overall 25 `SUCCESS`, 2 `SOAP_FAULT`, 3 `TIMEOUT` — `CONFIRMED_ON_DEVICE` from the computer (`diagnostics/report/diagnostic_report.md:53`, `:70-71`, `:90`; `diagnostics/report/results.json`).
- `X_GetAudioSelection` / `X_GetVideoSelection` returned HTTP 500 with `UPnPError errorCode=501` — device failure.
- `OPTIONS /smp_20_` with `Origin` / `SOAPAction` preflight timed out after 5 s; no CORS headers were observed (`orsay-runtime.md:619-626`).
- The statement that direct widget SOAP `GetVolume`/`GetMute` returns `401 Unautorised` (`orsay-runtime.md:685`) has **no raw widget-side 401 artifact** in the repository. The actual 401 artifacts are host-side GETs (`diagnostics/http/index.tsv:43-47`, `port_7676/GET__smp_2_.headers:1`, `GET__smp_6_.headers:1`, `GET__smp_10_.headers:1`, `GET__smp_18_.headers:1`; `diagnostics/REPORT.md:161-163`). Those GETs sometimes returned 200 later; varied User-Agent tests all returned 200, so the cause is unexplained and not UA-related (`diagnostics/upnp/curl_401_debug.txt`, `user_agent_test.txt`).
- Status: `CONFIRMED_ON_DEVICE` for host-side read SOAP; `UNVERIFIED` for a widget-side 401; `BLOCKED`/`UNVERIFIED` for direct widget SOAP as a reliable transport. No SOAP `Set*` method is used.

### 4.7 Legacy Remote

- Stage 1: port 55000 open; connect OK; passive read timed out; handshake was **not** sent then. Protocol identification was only a hypothesis.
- Stage 3: exactly one 81-byte handshake was sent; an 19-byte reply `000c00696170702e73616d73756e6764000100` decoded as `iapp.samsung` plus `64 00 01 00` = `ACCESS_GRANTED` (`diagnostics/legacy_remote/report/legacy_remote_report.md:52-60`, `:75-90`, `:94`, `:99-102`; `raw/handshake_run_console.txt:1-21`). This is a chronological supersession, not a contradiction.
- Authorization was valid only for that TCP session; no popup was observed; `KEY_*` commands were never sent. Actual control behavior remains `UNKNOWN`.
- Port 55001 is open but `tcpwrapped`; purpose unknown, untouched.

### 4.8 DIAL

- Device-confirmed: `Application-URL: http://192.168.88.249:80/ws/app/`; GET `/ws/app/` returned 200 with `<state>stopped</state>`, `<version>3.24903</version>`, `<atom:link rel="run" href="run"/>`, `<options allowStop="true"/>`, app `START Фильмы и сериалы 4К` (`diagnostics/upnp/dial_wsApp.txt:1-9`; `diagnostics/REPORT.md:133`, `:215-216`, `:300`, `:470-482`).
- Device-confirmed negative responses: `/ws/app` without trailing slash → 404; `/ws/` → 400.
- `POST /ws/app/run` was **not executed**; status `BLOCKED` by task/policy, not a measured denial. DIAL cannot make a widget the startup screen and requires an installed app.
- No DIAL POST is used by Svyatogor.

### 4.9 Other Common APIs and SEF surfaces

| Surface | Methods / constants | Status | Notes |
|---|---|---|---|
| `Common.API.TVKeyValue` | `KEY_*` constants | `CONFIRMED_ON_DEVICE` as constants | Used only for code→name mapping in `InputManager`; no key injection. |
| `Common.API.Plugin` | `registKey`, `unregistKey`, `SetBannerState`, `isViewerKey`, watchdog/OSD/idle methods | `DOCUMENTED` / constructor detected | State-changing methods are never invoked. |
| `Common.API.Widget` lifecycle | `sendReadyEvent`, `putInnerHTML`, `sendExitEvent` | `CONFIRMED_ON_DEVICE` | `sendReturnEvent`, `blockNavigation` documented but unused. |
| SEF `NNavi`, `TV`, `AppCommon` | `GetFirmware`, `GetModel`, `GetModelCode`, `GetDUID`, `GetProductCode`, `GetTimeZone`, `SubscribeEvent`, `UnsubscribeEvent` | `DOCUMENTED` / `UNVERIFIED` on this firmware | `Common.API.TV` is not a Common Module; TV is a SEF plugin. `probeSEF:false`; `Open()` / `Execute()` never called. |
| `MainTVAgent2.SetMainTVSource` | SOAP action | `API_DECLARED_ONLY` | Not used; source control uses documented `webapis.tv.window` instead. |
| `SendKeyCode` | SOAP action | `API_DECLARED_ONLY_COMMAND_FORBIDDEN` | Not used. |
| `webapis.imageview`, `sf.service.ImageViewer`, Player/PIG/DisplayControl | documented presence checks only | `UNVERIFIED` / forbidden where noted | No calls; `sf.service.ImageViewer` explicitly forbidden. |

### 4.10 Confidence systems in source

- `docs/architecture/orsay-api-matrix.md:17-24`: **A** device-confirmed, **B** documented 2012, **C** documented but 2012 compatibility unconfirmed, **D** not checked.
- `diagnostics/REPORT.md:7-14`: `Подтверждено`, `Высокая`, `Средняя`, `Гипотеза`.
- Code labels include `runtime-detected`, `runtime-probed`, `not-probed`, `CONFIRMED_ON_DEVICE`, `READ_CONFIRMED_FROM_HOST_WIDGET_UNCONFIRMED`, `WRITE_UNCONFIRMED_FORBIDDEN`.

## 5. Application Launching

### 5.1 Confirmed launch path

The only physically confirmed launch is:

```js
new Common.API.Widget().runSearchWidget("29_fullbrowser", "http://www.google.com");
```

Behavior:

- Samsung Full Browser starts.
- After closing Full Browser, focus returns directly to Svyatogor.
- This is invoked from the Applications section by one ENTER action.

### 5.2 Unverified app IDs

- `36_allshare` — community-sourced, `UNVERIFIED`, diagnostics only, `NO LAUNCH`.
- `111299001912` — community-sourced, `UNVERIFIED`, diagnostics only, `NO LAUNCH`.
- `20142100002` and Tizen-style IDs are excluded from the launchable UI.

### 5.3 Inventory

No documented read-only API that reliably enumerates all installed widgets was found. `widgetlist.xml` is a deployment manifest, not proof of actual installed apps. XML requests to relevant Samsung endpoints execute, but endpoint reachability is not an installed-app inventory.

### 5.4 Architecture decision

Svyatogor uses one runtime event/navigation system and one Applications section. It does not use iframes, parallel event systems, or network launch tricks. External launch is implemented in `ExternalAppsProvider` and surfaced through existing sections.

## 6. Media & Playback

### 6.1 Source control

Stage 10.4 added guarded Media Source operations:

1. `Read Current Source` — read-only `getSource`.
2. `Save Current Source` — stores the exact returned source object.
3. `Switch to Media` — calls `setSource(0, 43)` only after a saved source exists.
4. `Restore Previous Source` — restores the exact saved value.

Safety rules:

- No call on page load.
- Separate ENTER for each action.
- Switching is blocked if current source is unknown.
- Saved source is never overwritten by local Runtime state.
- Exit warning after switching before restore.

Status of source control on device: `DOCUMENTED` API, `UNVERIFIED` on UE32ES6307. No physical switch/restore was performed by the assistant.

### 6.2 CImageViewer integration

The diagnostic page `tv/shell/orsay/system-imageviewer.html` and controller `js/system-imageviewer.js` expose 13 separate manual steps (4 source + 9 ImageViewer). No step runs automatically. A real JPEG is prepared at `tv/shell/orsay/assets/imageviewer-test.jpg`. QA measured page `scrollHeight:740` at 960×540 and no horizontal scroll; this is layout QA, not device display. The component is present on TV but actual display remains user-verified.

### 6.3 Media players

- AllShare Play / Media Play IDs are community-sourced and not launched.
- Built-in audio/video player control is not confirmed through available APIs.
- No custom media player with hardware decoding was implemented.
- USB/media source playback was not experimentally verified.

## 7. Display & Graphics

- Widget viewport is `960×540`; CSS is designed for this fixed size with no horizontal scroll.
- `CImageViewer` is the only system graphics component experimentally targeted in this project; its visual behavior is not confirmed.
- No Display API, PIG, overlay-above-system-component, or hardware-acceleration capability was confirmed.
- TV Window API is documented; Stage 10.4 uses only documented `webapis.tv.window` calls under manual guard.
- No `sf.service.ImageViewer` use; explicitly forbidden.

## 8. System Control

- `webapis.tv.info` does not provide confirmed volume, mute, or source state.
- `allowTVRead` and `allowTVControl` are `false`.
- Mock Mode never invokes real TV APIs.
- SOAP `Set*` and Legacy `KEY_*` are forbidden and unused.
- Source switching is the only state-changing mechanism implemented, and only as a guarded manual diagnostic step.
- No system reboot, factory reset, service parameter change, firmware write, or permanent privileged access was attempted.

## 9. Network & Services

| Surface | Observation | Status |
|---|---|---|
| Samsung XML endpoints | XHR GET from widget physically executes | `CONFIRMED_ON_DEVICE` for request execution only |
| SOAP RenderingControl `Get*` from host | HTTP 200, real `CurrentVolume=0`, `CurrentMute=0` | `CONFIRMED_ON_DEVICE` |
| SOAP `X_GetAudioSelection` / `X_GetVideoSelection` | HTTP 500, UPnP `501` | Device failure |
| Direct SOAP from widget | CORS preflight timeout; widget-side 401 asserted in docs but no raw artifact | `UNVERIFIED` / likely blocked |
| UPnP/SOAP writes | Not used | Forbidden / not attempted |
| DIAL GET `/ws/app/` | 200, `<state>stopped</state>`, `run` link present | `CONFIRMED_ON_DEVICE` |
| DIAL `POST /ws/app/run` | Not executed | `BLOCKED` by policy |
| Legacy Remote TCP 55000 handshake | 19-byte reply decoded `ACCESS_GRANTED` | `CONFIRMED_ON_DEVICE` for handshake only |
| External Internet launch | Full Browser launched with Google URL, user report | `CONFIRMED_ON_DEVICE` |

Network reachability is not treated as proof of application availability, source success, or playback success.

## 10. Confirmed Capabilities

Physically confirmed on UE32ES6307:

1. Orsay Widget runtime executes Svyatogor.
2. Widget viewport is `960×540`, `devicePixelRatio=1`; LCD panel resolution remains unconfirmed.
3. `Common.API.Widget.runSearchWidget("29_fullbrowser", "http://www.google.com")` launches Samsung Full Browser, and close returns control to Svyatogor (user report).
4. XML HTTP requests to Samsung endpoints execute from the widget.
5. `CImageViewer.js` is present on the TV; methods/display unconfirmed.
6. Legacy Remote port 55000 handshake returned `ACCESS_GRANTED`; no control commands were sent.
7. Host-side SOAP RenderingControl `GetVolume` / `GetMute` returned real values with HTTP 200.
8. DIAL GET `/ws/app/` returned 200 with a `run` link; `POST /run` was not executed.
9. SOAP `X_GetAudioSelection` / `X_GetVideoSelection` returned UPnP `501`.
10. Several negative network probes: reverse DNS refused, TLS 443 unsupported, `/smp_4_` timeouts.

Not physically confirmed: successful `webapis.tv.info` identity reads, widget-side SOAP 401, `getCurrentChannel()` success, `webapis.tv.window`, CImageViewer visual output, source switching/restore, installed-widget inventory, and all non-`29_fullbrowser` app launches.

Confirmed in code:

1. Runtime version `1.10.4-media-source`, config version `1.1040`.
2. `ApplicationRegistry`, `ApplicationRuntime`, `ExternalAppsProvider`, sections UI, and ImageViewer diagnostic page are present.
3. `allowTVRead` / `allowTVControl` gates exist and default to `false`.
4. Stage 10.4 Media Source actions are guarded and separated.
5. Final ZIP has 69 files, 151859 bytes, excludes `tests/`.

## 11. Unsupported & Blocked

- Direct widget SOAP as a reliable transport: CORS preflight timed out; widget-side 401 asserted in docs but no raw artifact — `UNVERIFIED`, not `CONFIRMED`.
- DIAL `POST /run`: not executed; `BLOCKED` by policy, not measured as denied.
- `webapis.tv.channel.getCurrentChannel()`: physical `ERROR` in test 8.2.2; stub claims of success are not device evidence.
- SOAP `GetCurrentMainTVChannel` / `GetAvailableActions` / `GetCurrentExternalSource`: physical `TIMEOUT`.
- `X_GetAudioSelection` / `X_GetVideoSelection`: HTTP 500, UPnP `501`.
- Documented installed-widget inventory: not found.
- `webapis.tv.info` volume/mute/source reads: not confirmed; identity reads lack raw device capture.
- `widgetlist.xml` as installed-app list: explicitly rejected.
- SEF `Open()` / `Execute()`, Legacy `KEY_*`, DIAL POST, SOAP `Set*`, system/firmware modification: forbidden by project policy.
- `sf.service.ImageViewer`: forbidden.
- `<srcctl>y</srcctl>`: rejected because it switches source automatically at widget launch.
- TVMW `SetMediaSource()`: `UNVERIFIED`, unused.
- `nmap -sV --version-all` timed out; `nmap -O` needs root; `nmap -p3697` timed out. Nmap signatures `UE55D7000` and `Bada 1.2` were proven false.

## 12. Unverified Discoveries

- `webapis.tv.window.getSource(0)` / `setSource(0, 43)` — documented, not physically confirmed.
- `CImageViewer` method availability and visual image display — component present, methods untested.
- `getSearchWidgetListPath()` / `getChannelWidgetListPath()` — present/documented, no complete inventory result.
- `36_allshare` and `111299001912` — community IDs, no launch.
- Legacy Remote actual state-changing commands — not sent.
- USB/media source playback and built-in player integration — not tested.
- Display API, PIG, overlay composition, hardware acceleration — not investigated to a positive result.
- `getAvailableWindow()` — documented asynchronous method, not exercised.

## 13. Technical Limitations

- ES5 only; modern JS is unsafe on Orsay WebKit.
- Fixed `960×540` viewport; no responsive assumptions.
- No npm dependencies.
- No automatic install/sync/launch; user handles manual packaging and installation.
- No `widgetlist.xml` modification.
- No physical TV verification during this research pass.
- Static REA analysis does not prove runtime execution.
- HTTP 200, API presence, and no-exception results are not success proofs.
- Source restore is only as reliable as the exact saved `getSource` value.
- If source is unknown before switching, the safe behavior is to block.

## 14. Research Evidence

### 14.1 REA operations used

| Tool | Purpose | Result |
|---|---|---|
| `analyze_javascript_application` | Static graph of 31 selected widget JS files | Parent evidence `ev_af8b3a61c00fbe9636ebc2bb6e80459acdc9af0e41b694eda2ba06a311c0732a` |
| `inspect_analysis_view` | Summary and module inventory | `ev_276aedc16013a87d2d586ca2e42723d80179e5658df323c589e054c9075306d1`, `ev_fa6cdfe0d1f10e84990f896b772505ef58607c82c88b560bab25d05eb23b2f3e` |
| `trace_application_feature` | Semantic discovery for strings such as `runSearchWidget`, `CImageViewer`, `webapis.tv.window`, `allowTVControl` | Discovery matches retained in the exported evidence bundle |
| `trace_javascript_semantics` | Caller traces with exact source ranges for key API properties | Evidence IDs below |
| `open_binary` + `inspect_artifact` | ZIP identity and archive inventory | `ev_03d03a462767395ab2b6af952af4a5076296507b37672d0f575bc8648dec0bc3`, parent `ev_4440604be5e4ef2225ff35b217dfa270fe422621f7f3c6fcc7f822bbc` |
| `export_evidence_bundle` | Retain complete REA evidence outside repository | `/tmp/opencode/svyatogor-rea-evidence-20261128.json` |
| `close_binary` | Close ZIP analysis session | Completed |

Key semantic-trace evidence:

| Seed | Evidence ID | Static locations / note |
|---|---|---|
| literal `runSearchWidget` | `ev_49072f15a29029f84d358f2e9bc18bedc927b241bb42f4ba060647a8a975a4ac` | `js/runtime/external-apps-provider.js:175` |
| property `runSearchWidget` | `ev_1a36e49da2b09017db6fe6c50027a37d658483aee8d5a80754640a93e1e6d2ea` | `js/external-apps.js`, `js/runtime/external-apps-provider.js` |
| property `CImageViewer` | `ev_5444a6a2bd2a23827c160e7da0f2552170e9e25ffd9851df628a400ec5dd638c` | `js/runtime/system-apps-provider.js:147,152`; `js/system-imageviewer.js:246,256,559` |
| property `window` under `webapis.tv` | `ev_20088aa05f1e65cdb34a1c54f065edbb3f011a6b411229842668c64b87917f72` | `js/system-imageviewer.js:265,266` |
| property `allowTVControl` | `ev_43ce51ce6b852a7a8972579cb7dc0d39b6ad8652ab50cf8ebf5c97e48db213a5` | `js/runtime/control-manager.js:272,528`; `js/runtime/real-renderingcontrol-provider.js:474` |
| property `setSource` | `ev_9df060092f3b4a7ada5f37d01b0cc086eb57a911ebb2efd8d4cdfbb71f66fdf8` | `js/system-imageviewer.js` |
| property `getSource` | `ev_802a33b17955bf4dcd34e569359b5e1eb2c9654841fc55c290542bc5b5b52232` | `js/system-imageviewer.js` |
| property `getCurrentChannel` | `ev_726623adc5dbb6d841fcddc3c32e8a09bcac9e2153e981d3f5901a710d9abf92` | `js/runtime/tv-manager.js`, `js/runtime/native-read-provider.js` |

Continuation-pass REA evidence (§18): module-reference page `ev_162c51179e7d84ec8c05ecbaa62547a887153fafab39d95c9488c7d1fd4a0842`; JavaScript facts page `ev_e06f8083d37323b8f66d6cceddf866381e685ccfc270f09bd44a92dfe8556f21`; `GetVolume` feature trace summary `ev_beb5255918d91f6e0910f4244785a4aded57d29499eb61021aafbf3b96933c7d`; semantic backward trace `ev_1083aa37cbe99220635cb557189ea275784a841cf4f8662bb09c2e49b59deea2`. These reuse the same parent graph and do not add a new REA artifact.

REA limitations retained with the evidence:

- Semantic graph reachability is static inference, not runtime execution.
- Function fingerprints are candidates; equal digests do not prove behavior.
- Dynamic property resolution and control-flow-sensitive reaching definitions are not fully resolved.
- Negative or partial trace coverage is not proof of absence.
- ZIP inventory identifies files and hashes; it does not prove widget execution or installation on the TV.

### 14.2 Project files

Architecture and API history:

- `docs/architecture/orsay-runtime.md`
- `docs/architecture/orsay-api-matrix.md`

Implementation:

- `tv/shell/orsay/js/runtime/external-apps-provider.js`
- `tv/shell/orsay/js/runtime/system-apps-provider.js`
- `tv/shell/orsay/js/runtime/control-manager.js`
- `tv/shell/orsay/js/runtime/native-read-provider.js`
- `tv/shell/orsay/js/runtime/tv-manager.js`
- `tv/shell/orsay/js/system-imageviewer.js`
- `tv/shell/orsay/system-imageviewer.html`
- `tv/shell/orsay/css/system-imageviewer.css`
- `tv/shell/orsay/js/sections.js`
- `tv/shell/orsay/css/sections.css`
- `tv/shell/orsay/config.xml`
- `tv/shell/orsay/build-zip.sh`

Targeted QA artifacts:

- `tv/shell/orsay/tests/visual-qa/media-source-qa.js`
- `tv/shell/orsay/tests/visual-qa/system-imageviewer-qa.js`
- `tv/shell/orsay/tests/visual-qa/artifacts/src-104c-report.txt`
- `tv/shell/orsay/tests/visual-qa/artifacts/iv-104c-report.txt`

Official reference archive used in Stage 10.4:

- `https://d3unf4s5rp9dfh.cloudfront.net/SmartTV_Legacy/Legacy-API_References.zip`
- `TV.WINDOW.pdf`, `WINDOW.pdf`, `CImageViewer Module.pdf`, `WebAPIs.pdf`

### 14.3 Physical-test summary inherited from project records

These were not repeated during this research pass.

**Device-confirmed / `CONFIRMED_ON_DEVICE`:**

- Model `UE32ES6307`, Samsung OUI, 2012/E-series `Y2012`.
- Open ports: `80`, `443`, `3697`, `6000`, `7676`, `9090`, `55000`, `55001`.
- UPnP device descriptions and `GetSourceList`, `GetVolume`, `GetMute`, `GetTransportInfo` from host-side SOAP.
- Widget workspace `960×540`, `devicePixelRatio=1`; physical LCD panel matrix unknown.
- `Common.API.Widget` lifecycle/DOM constants `sendReadyEvent`, `putInnerHTML`, `sendExitEvent`; `Common.API.TVKeyValue` constants.
- `runSearchWidget("29_fullbrowser", "http://www.google.com")` launch + return to Svyatogor (user report).
- Legacy Remote handshake: 81-byte request, 19-byte reply, `ACCESS_GRANTED`; no `KEY_*` sent.
- DIAL GET `/ws/app/` returned 200 with `run` link; `/ws/app` 404; `/ws/` 400.
- `CImageViewer.js` present on TV.

**Failed / negative results:**

- `GetCurrentMainTVChannel`, `GetAvailableActions`, `GetCurrentExternalSource` — `TIMEOUT`.
- `X_GetAudioSelection`, `X_GetVideoSelection` — HTTP 500, UPnP `501`.
- `webapis.tv.channel.getCurrentChannel()` — physical `ERROR` in test 8.2.2.
- Reverse DNS refused; TLS 443 unsupported; `/smp_4_` GET timed out.
- `nmap -sV --version-all` timed out; `nmap -O` needs root; `nmap -p3697` timed out.
- Nmap signatures `UE55D7000` and `Bada 1.2` were proven false from local probe DB.
- Closed ports `8000`, `8001`, `8080`, `8081`, `5000`, `5001` — not Tizen.

**Not executed / blocked:**

- DIAL `POST /run`, all SOAP `Set*`, `SendKeyCode`, `RunBrowser`, `KEY_*` injection, SEF `Open()`/`Execute()`, WOL.
- CImageViewer physical calls, media-source switching/restore, TV widget install/sync.
- No state-changing action was performed by this research pass; no TV was contacted.

### 14.4 Explicit contradictions and stale statements

These must be preserved until a physical test resolves them.

| Topic | Statement A | Statement B / actual evidence | Resolution used here |
|---|---|---|---|
| `webapis.tv.info` identity reads | `orsay-runtime.md:726-734` says confirmed reads were integrated | `orsay-runtime.md:471-472`, `:479`, `stage7-report.txt:37` record Firmware `НЕ ПОДТВЕРЖДЕНО`, Product Code `НЕДОСТУПНО`; QA used stub values | Use `DOCUMENTED`; do not claim device-confirmed identity reads |
| `webapis.tv.channel.getCurrentChannel()` | `orsay-runtime.md:1018` claims real channel returned in QA | `orsay-runtime.md:753` records physical `ERROR`; `native-read-192-report.json` used stub `{"major":28,"minor":0}` | Use physical `ERROR`; QA stub is not evidence |
| SOAP from widget | `orsay-runtime.md:624`: unconfirmed/likely blocked | `orsay-runtime.md:685`: confirmed transport but stable 401 | Use `UNVERIFIED`; only host-side 401 artifacts exist |
| Legacy Remote 55000 | Stage 1: handshake not sent, protocol hypothesis | Stage 3: handshake sent, `ACCESS_GRANTED` | Chronological supersession; handshake confirmed, commands not sent |
| Full Browser return | User-confirmed return to Svyatogor | QA simulated return via `page.goto(...)` and says no return contract | Use user report only for this exact call |
| `widgetlist.xml` | Docs repeatedly say unchanged/not synced | Working tree points at 1.10.3 ZIP with stale 1.9.5 description while `config.xml` is 1.1040 | Treat as stale deployment manifest; do not edit without user permission |
| CImageViewer active use | API matrix says methods not called/included in active scripts | `system-imageviewer.html:10` loads `CImageViewer.js`; `js/system-imageviewer.js:38-54`, `:559`, `:588-594` implement manual calls | Matrix is stale; current page calls only on ENTER |
| `getCurrentChannel()` "not called" | `orsay-runtime.md:181` says local checks disabled | `orsay-runtime.md:752-753` records a physical call with `ERROR` | Later record supersedes early statement |
| ImageViewer "source never switches" | `orsay-runtime.md:971` | §33.4 lines 1031–1034 and current code add guarded `setSource(0,43)` / restore | §33 supersedes §32 |
| Runtime defaults | `orsay-runtime.md:81-93` omits flags | `js/runtime/runtime.js:13-30` has `probeSEF:false`, `allowSEFReads:false`, `allowTVRead:false`, `allowTVControl:false`, `controlMock:true` | Use current code |
| Early script list / key handler | `orsay-runtime.md:134-150` lists shorter script list and `Main.keyDown()` | Current `index.html:29-49` loads more modules; `main.js:15-20` says no duplicate handler, `Main.onRuntimeKey()` at `:229` | Use current code |
| Real SOAP provider registration | API matrix says no real provider registered in current build | `real-renderingcontrol-provider.js` exists but is instantiated only by explicit page opt-ins; Home defaults to `controlMock:true` | Both can be true in different scopes |
| Static research pass contacted no TV | §14.3 says "no TV was contacted" | §17 records active host-to-TV experiments on 2026-11-28 with saved/verified restore | §14.3 applies to the earlier pass only; §17 is current |
| SOAP reads from widget | Earlier reports record widget-side SOAP 401 and `UNVERIFIED` | §17 host-side SOAP on port 7676 returns 200 for `Get*`, `Set*`, source/channel/audio state | Host-side service is confirmed; widget-side transport/read remains unverified |
| `GetCurrentMainTVChannel` / `GetAvailableActions` TIMEOUT | Earlier diagnostics record TIMEOUT/FAULT | §17: both succeed on port 7676; port 80 `/smp_12_` is 403 | Treat endpoint/port as the cause; keep older failure as historical evidence |
| Source switching mechanism | Earlier Stage 10.4 uses guarded `webapis.tv.window` calls, physically unverified | §17: SOAP `SetMainTVSource` really switched `TV→SCART→TV` and readback confirmed both states | Two distinct mechanisms; SOAP host-side confirmed, `webapis.tv.window` still unknown |
| DIAL app name | Earlier capture named `START Фильмы и сериалы 4К` | §17: `/ws/app/` returns `Svyatogor TV OS`, `state=stopped` | Runtime-dependent descriptor; no DIAL POST was sent |
| MainTVAgent2 action count | §17.2 row 12 says `GetAvailableActions` returned "61 actions including..." | SCPD `/smp_11_` declares 61 actions; the live `GetAvailableActions` CSV returns 45 currently available actions (20 `Get*`/`CheckPIN`, 25 write/control actions) | Both are correct in different scopes; use 61 for declared SCPD inventory and 45 for the live availability snapshot in §18.1 |

## 15. Open Questions

1. Is `webapis.tv.window` actually present and callable on the UE32ES6307 firmware?
2. Does `getSource(0)` return a usable object, and what exact fields does it contain?
3. Does `setSource(0, 43)` visibly switch to Media, and does the saved value restore the original source? **Partially answered in §17:** SOAP `SetMainTVSource` really switches `TV→SCART→TV` with readback; `webapis.tv.window.setSource` itself remains `UNKNOWN`.
4. Which CImageViewer methods are callable on this TV, and which arguments succeed?
5. Does CImageViewer actually display a selected image after `Play Image` / `Show`?
6. Can installed widgets be enumerated without `widgetlist.xml` as a deployment manifest? **Still open;** §17 found a real network channel-list endpoint, not a widget inventory.
7. Are `36_allshare` / `111299001912` valid launch IDs on this firmware?
8. Can Legacy Remote 55000 perform read-only or reversible control safely? **Not retested in §17;** prior handshake `ACCESS_GRANTED` remains confirmed, command behavior remains unknown.
9. Are there usable PIG/Display APIs for overlay output?
10. Can built-in media playback be controlled from a widget without forbidden interfaces? **Host-side transport state is confirmed in §17;** widget-side control is still unverified and must avoid forbidden interfaces.
11. What is the exact behavior of `getAvailableWindow()` on this device?

## 16. Recommended Development Directions

Prioritized by usefulness and safety:

1. **Physical Media Source verification** — manually run Stage 10.4 diagnostics: Read → Save → Switch → ImageViewer steps → Restore. Record exact returned values and visual result. Do not automate.
2. **CImageViewer method verification** — after a saved source exists and source switch is manually authorized, test each CImageViewer step separately and record only observed results.
3. **Application launching** — keep `29_fullbrowser` as the only confirmed launch. Treat other IDs as diagnostics until a user confirms launch behavior.
4. **Read-only inventory** — continue looking for a real installed-widget inventory API; do not infer from `widgetlist.xml`.
5. **Source restoration safety** — preserve exact saved source values; never overwrite them with local state; block restore if no saved value exists.
6. **Control APIs** — keep `allowTVControl` false; only add narrowly scoped, manually triggered, reversible operations with explicit user permission.
7. **Documentation accuracy** — update this file after physical tests with exact method signatures, arguments, return values, and observed TV behavior.
8. **No new architecture** — reuse existing Runtime, sections, providers, and navigation; avoid parallel event systems, iframes, and network launch hacks.

## Change discipline for future research

- Add new findings here, not in multiple reports.
- Preserve historical negative results.
- Mark contradictions explicitly.
- Do not replace `CONFIRMED_ON_DEVICE` with documentation claims.
- Do not claim restoration unless the original state was read and verified afterward.
- Stop after documentation updates; do not start a new implementation stage from this research pass.

## 17. Active physical TV investigation — host to `192.168.88.249` (2026-11-28)

This section records the second research pass, which contacted the real TV from the computer at `192.168.88.254`. It supersedes earlier "no TV contacted" statements for this pass only. All responses below are from the physical device unless marked otherwise. No firmware, root, service-menu, system-file, factory-reset, or permanent-privilege action was attempted. No application install/sync, `widgetlist.xml` edit, DIAL `POST /run`, Legacy Remote key injection, SEF `Open()`/`Execute()`, or Tizen API was used.

### 17.1 Discovery and identity

| # | Target | Protocol | Endpoint / method | Params | Response | Actual result | Status | Possible use in Svyatogor |
|---|---|---|---|---|---|---|---|---|
| 1 | `192.168.88.249`, ICMP | ping | `ping -c 4` | none | 4/4 replies, 0% loss, 1.4–4.9 ms | TV is reachable on the LAN | `CONFIRMED_ON_DEVICE` | Confirms live target for all following tests |
| 2 | `192.168.88.249`, TCP | nmap connect scan | `-Pn -sT -p- --min-rate 2000` | none | Open: `80, 443, 3697, 6000, 7676, 9090, 55000, 55001`; 65,527 closed | No ports beyond the previously known eight were found | `CONFIRMED_ON_DEVICE` | Do not assume undiscovered HTTP/control channels |
| 3 | `192.168.88.249:7676`, HTTP | GET | `/smp_10_` | none | `MainTVServer2`, `friendlyName=[TV]UE32ES6307`, `modelName=UE32ES6307`, `deviceID=7XCJEJIY7FJ4U`, `ProductCap=Browser,Y2012` | Live device identity confirms the user's target model; Nmap `UE55D7000`/`Bada 1.2` labels are false | `CONFIRMED_ON_DEVICE` | Trust UPnP identity over Nmap service guesses |
| 4 | `192.168.88.249:7676`, HTTP | GET | `/smp_18_` | none | MediaRenderer `DMR-1.50`, same `modelName` and `deviceID` | MediaRenderer stack present and readable | `CONFIRMED_ON_DEVICE` | Basis for RenderingControl/AVTransport tests below |
| 5 | `192.168.88.249:7676`, HTTP | GET | `/smp_2_` | none | `RemoteControlReceiver:1`, ProductCap `Resolution:1280X720,ImageZoom,ImageRotate,Y2012,IMPROVEAUTH`, `MultiScreenService` at `/smp_4_` | Earlier 401 state changed to 200 during this pass; cause unknown | `CONFIRMED_ON_DEVICE` | Candidate for future read-only MultiScreenService study |
| 6 | `192.168.88.249:7676`, HTTP | GET | `/smp_6_` | none | `dialreceiver:1`, DIAL service at `/smp_8_` | DIAL device description live | `CONFIRMED_ON_DEVICE` | Confirms DIAL stack, not launch success |
| 7 | `192.168.88.249:80`, HTTP | GET | `/`, `/smp_2_` | none | `/` → 404 `Server: Swift1.0`; `/smp_2_` → 403 XHTML | Port 80 is not the useful SOAP/UPnP path | `CONFIRMED_ON_DEVICE` | Explains earlier port-80 timeouts/403s |
| 8 | `192.168.88.249`, UDP 1900 | SSDP M-SEARCH | `ST: ssdp:all`, `MX: 2` | none | 0 responses from TV within 5 s | Multicast discovery did not answer from this host | `CONFIRMED_ON_DEVICE` (negative) | Use direct port-7676 descriptions instead of SSDP |

### 17.2 SOAP control on port 7676

All SOAP calls used `http://192.168.88.249:7676` with `Content-Type: text/xml; charset="utf-8"` and the appropriate `SOAPACTION`. Port 80 equivalents are forbidden/unusable. The same POST also succeeded with `Content-Type: text/plain`, which avoids a CORS preflight but does not supply `Access-Control-Allow-Origin`.

| # | Service / endpoint | Method | Params | Key response | Actual result | Status | Possible use |
|---|---|---|---|---|---|---|---|
| 9 | `MainTVAgent2:1` `/smp_12_` | `GetSourceList` | none | `Result=OK`; `CurrentSourceType=TV`, `ID=0`; 190 source records | Current source and full source inventory readable | `CONFIRMED_ON_DEVICE` | Source picker can be based on real device data instead of guesses |
| 10 | `MainTVAgent2:1` `/smp_12_` | `GetCurrentExternalSource` | none | `TV`, `ID=0` | Current source readable | `CONFIRMED_ON_DEVICE` | Pre-switch save/restore and source validation |
| 11 | `MainTVAgent2:1` `/smp_12_` | `GetCurrentMainTVChannel` | none | `Result=OK`, `CATV`, major `55` | Earlier TIMEOUT is superseded for port 7676 | `CONFIRMED_ON_DEVICE` | Alternative to failing `webapis.tv.channel.getCurrentChannel()` — host-side only |
| 12 | `MainTVAgent2:1` `/smp_12_` | `GetAvailableActions` | none | 61 actions including `SetMainTVSource`, `GetCurrentBrowserURL`, `StartExtSourceView`, `StartCloneView`, `GetMBRDeviceList` | Action inventory readable | `CONFIRMED_ON_DEVICE` | Do not treat earlier TIMEOUT as service absence |
| 13 | `MainTVAgent2:1` `/smp_12_` | `GetCurrentBrowserURL` / `GetCurrentBrowserMode` | none | URL `http://www.google.com/search?q=...`; mode `FullBrowser` | Current browser URL/mode readable at that moment | `CONFIRMED_ON_DEVICE` | Stronger evidence for Full Browser state than widget-side reports; do not generalize to arbitrary apps |
| 14 | `MainTVAgent2:1` `/smp_12_` | `GetCurrentContentRecognition`, `GetAVOffStatus`, `GetMBRDongleStatus` | none | `NOT_SUPPORTED_CONTENT`, `Disable`, `NOT_CONNECTED` | Auxiliary state readable | `CONFIRMED_ON_DEVICE` | Useful negative capability checks |
| 15 | `MainTVAgent2:1` `/smp_12_` | `GetChannelListURL`, `GetScheduleListURL`, `GetCurrentProgramInformationURL` | none | URLs to `192.168.88.249:9090/BinaryBlob/1|2|3/...dat`; channel list version `27` | Real program-data endpoints discovered | `CONFIRMED_ON_DEVICE` | New channel/program information path for Svyatogor |
| 16 | `RenderingControl:1` `/smp_20_` | `GetVolume`, `GetMute`, `ListPresets` | `InstanceID=0`, `Channel=Master` | `0`, `0`, `FactoryDefaults` | Audio state readable from host | `CONFIRMED_ON_DEVICE` | Replaces unverified widget-side SOAP reads with a confirmed host-side path |
| 17 | `AVTransport:1` `/smp_26_` | `GetTransportInfo` | `InstanceID=0` | `NO_MEDIA_PRESENT`, `OK`, speed `1` | Renderer transport state readable | `CONFIRMED_ON_DEVICE` | Useful for media playback state detection |
| 18 | `RenderingControl:1` `/smp_20_` | `OPTIONS` preflight | `Origin`, `Access-Control-Request-Method: POST`, `Access-Control-Request-Headers: content-type,soapaction` | Timeout after 8 s, 0 bytes | CORS preflight unsupported | `CONFIRMED_ON_DEVICE` (negative) | Widget XHR cannot rely on standard preflighted SOAP |
| 19 | `RenderingControl:1` `/smp_20_` | SOAP `POST` with `Content-Type: text/plain`, `Origin` | `GetVolume`, `InstanceID=0`, `Channel=Master` | `200`, `CurrentVolume=0`, no `Access-Control-Allow-Origin` header | Request reaches service with simple content type; response not CORS-readable | `CONFIRMED_ON_DEVICE`; widget use `UNKNOWN` | Candidate for fire-and-forget widget writes; reads still unverified |

### 17.3 Reversible state experiments with saved state and verified restore

Original values were read before each write. Every write was followed by a readback and an explicit restore, then a second readback.

| # | Endpoint / method | Sent params | Readback after change | Restore | Final readback | Status |
|---|---|---|---|---|---|---|
| 20 | `MainTVAgent2:1` `/smp_12_` `SetMainTVSource` no-op to current source | `Source=TV`, `ID=0`, `UiID=0` | `Result=OK`; source remained `TV/0` | Not needed | `TV/0` | `CONFIRMED_ON_DEVICE` |
| 21 | `MainTVAgent2:1` `/smp_12_` `SetMainTVSource` real switch | `Source=SCART`, `ID=71`, `UiID=0` | `Result=OK`; `GetCurrentExternalSource` → `SCART/71` | `Source=TV`, `ID=0`, `UiID=0` | `TV/0` | `CONFIRMED_ON_DEVICE`, fully restored |
| 22 | `RenderingControl:1` `/smp_20_` `SetVolume` | `InstanceID=0`, `Channel=Master`, `DesiredVolume=1` | `GetVolume` → `1` | `DesiredVolume=0` | `0` | `CONFIRMED_ON_DEVICE`, fully restored |
| 23 | `RenderingControl:1` `/smp_20_` `SetMute` | `InstanceID=0`, `Channel=Master`, `DesiredMute=1` | `GetMute` → `1` | `DesiredMute=0` | `0` | `CONFIRMED_ON_DEVICE`, fully restored |

These are host-side network capabilities. They do **not** prove that an Orsay Widget can call the same endpoints, and they do **not** replace the manual CImageViewer/source procedure. The TV source was returned to the original `TV/0`, volume to `0`, mute to `0`.

### 17.4 Port 9090 binary blobs and channel-list structure

| # | Endpoint | Response | Parsed result | Status | Possible use |
|---|---|---|---|---|---|
| 24 | `GET http://192.168.88.249:9090/BinaryBlob/1/ChannelList.dat` | `200`, `application/octet-stream`, 23,564 bytes | Header `version=0x021b`, 190 fixed 124-byte records: 119 TV channels (indices `1–163`), 14 radio channels (`501–514`), 57 CATV entries (`1–57`). Examples: `Одинцово ТВ`, `Первый`, `Россия 1`, `НТВ`, `Радио Маяк`, `C7`, `S8` | `CONFIRMED_ON_DEVICE` for endpoint; `CONFIRMED_IN_CODE` for parsed structure | Real channel database independent of `widgetlist.xml`; widget-side XHR unverified |
| 25 | `GET /BinaryBlob/2/ScheduleList.dat` | `200`, 68 bytes | `<ScheduleList></ScheduleList>` | `CONFIRMED_ON_DEVICE` | Empty schedule at time of test; no assumption about other times |
| 26 | `GET /BinaryBlob/3/CurrentProgInfo.dat` | `200`, 94 bytes | `<CurrentProgramInformation></CurrentProgramInformation>` | `CONFIRMED_ON_DEVICE` | Empty current-program element at time of test |

The binary parser inferred a 124-byte record stride from exact file-length arithmetic (`4 + 190×124 = 23564`) and repeated record markers. Field semantics beyond index, major-number string, and UTF-8 name length are not claimed.

### 17.5 DIAL and endpoint enumeration

| # | Target | Protocol | Endpoint | Response | Actual result | Status |
|---|---|---|---|---|---|---|
| 27 | `192.168.88.249:80` | HTTP GET | `/ws/app/` | `<name>Svyatogor TV OS</name>`, `<state>stopped</state>`, `<options allowStop="true"/>`, empty `<version>` | DIAL app descriptor is runtime-dependent; earlier capture named a different app | `CONFIRMED_ON_DEVICE` |
| 28 | `192.168.88.249:80` | HTTP GET | `/ws/app/run` | `404` | No launch information from GET | `CONFIRMED_ON_DEVICE` (negative) |
| 29 | `192.168.88.249:80` | HTTP HEAD | `/ws/app/` | `404` while GET returns 200 | Server quirk; do not use HEAD for liveness | `CONFIRMED_ON_DEVICE` |
| 30 | `192.168.88.249:7676` | HTTP GET | `/smp_1_`…`/smp_40_` | Description/SCPD: `smp_2,3,6,7,10,11,18,19,22,25`; timeout/control-only: `smp_4,5,8,9,12,20,26`; 400: `smp_14`–`smp_17` | Control endpoints are POST-only; GET timeouts are not service absence | `CONFIRMED_ON_DEVICE` |

### 17.6 REA participation in this pass

- REA JavaScript analysis from the prior pass remains valid for widget-side traces: `runSearchWidget`, `CImageViewer`, `webapis.tv.window`, `allowTVControl`, `setSource`, `getSource`, `getCurrentChannel`.
- This pass attempted `open_binary` + `inspect_artifact` on the fetched `ChannelList.dat`; REA returned `unsupported_target` (`file_format_rejected`). The binary structure was therefore parsed locally with explicit noted inference. This is a tool limitation, not a claim that the artifact has no structure.
- No system JavaScript files were exposed over the probed HTTP endpoints. No new REA artifact was opened successfully in this pass; no new runtime code was executed by REA.
- The retained REA evidence was re-exported to `/tmp/opencode/svyatogor-rea-evidence-20261128.json` (`61,617,237` bytes, 36 Evidence records, 0 Unknown heads) and the investigation state was then reset. This checkpoint includes the earlier widget JS traces and the later semantic traces; it is a research artifact, not a TV artifact.

### 17.7 New discoveries and corrected statements

1. **New confirmed mechanism:** host-side SOAP on port 7676 can read current source, channel, browser state, channel-list URLs, volume, mute, and transport state, and can perform reversible source/volume/mute changes with verified restoration. This is the main new result of the active pass.
2. **Corrected limitation:** earlier `GetCurrentMainTVChannel`, `GetCurrentExternalSource`, and `GetAvailableActions` TIMEOUTs do not prove service absence; port 7676 succeeds where port 80 fails.
3. **Corrected model identity:** live UPnP confirms `UE32ES6307`; Nmap `UE55D7000`/`Bada 1.2` signatures remain false.
4. **New endpoint family:** port 9090 serves `/BinaryBlob/{1|2|3}/...dat`, including a real 190-record channel list.
5. **New DIAL observation:** `/ws/app/` currently advertises `Svyatogor TV OS`; earlier captured app name differed. No DIAL POST was sent.
6. **Still unverified:** widget-side SOAP/XHR access to port 7676 or 9090, `webapis.tv.window` presence, CImageViewer visual output, installed-widget inventory, arbitrary launch IDs, and Legacy Remote command behavior after the previously confirmed handshake.

### 17.8 Safety record for this pass

- Contacted: `192.168.88.249` only, from `192.168.88.254`.
- Read-only: ping, TCP scan, SSDP M-SEARCH, HTTP GET/HEAD/OPTIONS, SOAP `Get*`, UPnP descriptions/SCPDs, blob downloads.
- Reversible writes: source `TV→SCART→TV`, volume `0→1→0`, mute `0→1→0`; all saved, read back, restored, and verified.
- Not performed: firmware flashing, root, service-menu access, factory reset, system-file changes, boot partitions, app removal, unknown binaries, high-risk actions.
- No repository application/runtime code was modified during this research pass; only this knowledge base was updated.

## 18. Continued read-only analysis — expanded SOAP inventory and REA re-check (2026-11-28)

This continuation reused the same host (`192.168.88.254`) and TV (`192.168.88.249`). It added read-only SOAP actions, raw HTTP probing of previously unexplained ports, and a fresh REA view of the dormant SOAP adapter. No state-changing SOAP action, DIAL launch, Legacy key injection, widget install, or repository code change was performed.

### 18.1 Expanded SOAP and port experiments

| # | IP:port | Protocol | Endpoint / method | Params | Response | Actual result | Status | Possible use |
|---|---|---|---|---|---|---|---|---|
| 31 | `192.168.88.249:7676` | SOAP over HTTP | `MainTVAgent2:1` `/smp_12_` `GetAvailableActions` | none | `Result=OK`; 45 comma-separated actions | Live availability snapshot: 20 read/check actions and 25 write/control actions | `CONFIRMED_ON_DEVICE` | Distinguish declared SCPD actions from actions currently exposed by this TV state |
| 32 | `192.168.88.249:7676` | HTTP GET | `/smp_11_` (SCPD) | none | 61 declared actions | SCPD inventory is larger than the live availability snapshot | `CONFIRMED_ON_DEVICE` | Static capability ceiling; not proof every action succeeds now |
| 33 | `192.168.88.249:7676` | SOAP over HTTP | `MainTVAgent2:1` `GetDTVInformation` | none | `Result=OK`; `SupportTVVersion=2012`, `SupportGetAvailableActions=Yes`, `SupportBluetooth=Yes`, `SupportAntMode=1,2,3`, `SupportChSort=Yes`, `SupportChannelLock=Yes`, `SupportChannelInfo=Yes`, `SupportChannelDelete=Yes`, `SupportRegionalVariant=No`, `SupportPVR=Yes`, `NumberOfRecord=1`, `SupportDTV=Yes` | Device confirms 2012 DTV feature set and advertised antenna modes | `CONFIRMED_ON_DEVICE` | Explains why some regional-variant actions are unsupported while `AntennaMode=2` is syntactically accepted |
| 34 | `192.168.88.249:7676` | SOAP over HTTP | `MainTVAgent2:1` `GetDetailChannelInformation` | `Channel=<current CATV 55 XML>`, `AntennaMode=2` | `Result=OK`; `ColorSystem=Auto`, `SoundSystem=DK`, `Frequency=767250 KHz`; other fields empty | Detailed metadata for the currently tuned CATV channel is readable | `CONFIRMED_ON_DEVICE` | Real channel metadata source; no fake values |
| 35 | `192.168.88.249:7676` | SOAP over HTTP | `MainTVAgent2:1` `GetChannelLockInformation` | same current channel, `AntennaMode=2` | `Result=OK`, `Lock=Disable` | Lock state readable for current channel | `CONFIRMED_ON_DEVICE` | Read-only lock-state evidence; no lock was changed |
| 36 | `192.168.88.249:7676` | SOAP over HTTP | `MainTVAgent2:1` `GetRegionalVariantList` | `AntennaMode=2`, same current channel | `Result=NOTOK_NotSupport` | Regional variant is not supported, consistent with `GetDTVInformation` | `CONFIRMED_ON_DEVICE` (negative) | Do not promise regional-variant switching |
| 37 | `192.168.88.249:7676` | SOAP over HTTP | `MainTVAgent2:1` `GetAllProgramInformationURL` | same current channel; `AntennaMode` tested `0`, `1`, `2`, `3` | `0 → NOTOK_InvalidArgs`; `1 → NOTOK_InvalidAntMode`; `2 → NOTOK_SetTimeFirst`; `3 → NOTOK_InvalidAntMode` | Mode `2` is accepted as an antenna mode but requires time to be set first; no URL was returned | `CONFIRMED_ON_DEVICE` (negative) | Do not bypass the time prerequisite; no clock/state change was attempted |
| 38 | `192.168.88.249:7676` | SOAP over HTTP | `RenderingControl:1` `/smp_20_` `GetBrightness`, `GetContrast`, `GetSharpness`, `GetColorTemperature` | `InstanceID=0` | `45`, `50`, `62`, `3` respectively | Picture-state reads succeed from host | `CONFIRMED_ON_DEVICE` | Additional read-only state surface; no write attempted |
| 39 | `192.168.88.249:7676` | SOAP over HTTP | `AVTransport:1` `/smp_26_` `GetMediaInfo`, `GetDeviceCapabilities`, `GetTransportSettings`, `GetPositionInfo`, `GetCurrentTransportActions` | `InstanceID=0` | `MediaDuration=0:00:00`, `CurrentURI` empty, `PlayMedium=NETWORK,NONE`; `RecMedia/RecQualityModes=NOT_IMPLEMENTED`; `PlayMode=NORMAL`; track/times zero, counts `2147483647`; `Actions` empty | Renderer exposes a valid but empty transport state | `CONFIRMED_ON_DEVICE` | Do not infer active playback from API availability alone |
| 40 | `192.168.88.249:7676` | SOAP over HTTP | `ConnectionManager:1` `/smp_23_` `GetProtocolInfo`, `GetCurrentConnectionIDs`, `GetCurrentConnectionInfo` | none; `ConnectionID=0` for the last action | `Source` empty; `Sink` has 285 entries including JPEG/PNG, LPCM/MP3/AC3, and `text/xml` with `SEC.COM_DIDLSIMAGE/AUDIO/VIDEO=1`; `ConnectionIDs=0`; `RcsID=0`, `AVTransportID=0`, `PeerConnectionID=-1`, `Direction=Output`, `Status=Unknown` | ConnectionManager is readable on `/smp_23_`; `/smp_22_` is its SCPD, not its control endpoint | `CONFIRMED_ON_DEVICE` | Correct endpoint mapping; confirms image/audio sink formats but not widget-side access |
| 41 | `192.168.88.249:55001` | HTTP | `GET /` | none | `404 Not Found`, `Server: Samsung/1.0`, body `File not found.` | Port 55001 is an HTTP server distinct from ports 80 and 7676 | `CONFIRMED_ON_DEVICE` for response; service purpose `UNKNOWN` | Do not assume it is another UPnP/DIAL control path |
| 42 | `192.168.88.249:55001` | HTTP | `HEAD /`, `OPTIONS /` | none | `HEAD → 500 Error`, `OPTIONS → 500 Error`, body `Not Support Method` | Only a minimal method set is accepted | `CONFIRMED_ON_DEVICE` (negative) | Avoid using HEAD/OPTIONS here for liveness detection |
| 43 | `192.168.88.249:55001` | HTTP | `GET /ws/app/`, `GET /smp_18.xml`, `GET /index.html` | none | `/ws/app/ → 404`; `/smp_18.xml` and `/index.html` closed without response bytes | No DIAL app descriptor or UPnP description found on 55001 | `CONFIRMED_ON_DEVICE` for `/ws/app/`; other paths `UNKNOWN` | Keep DIAL evidence on port 80 only |
| 44 | `192.168.88.249:3697` | TCP raw / HTTP | connect, then `GET /`, `HEAD /` | none | TCP connect succeeds, no banner within 3 s; HTTP GET/HEAD time out | Service remains unidentified | `CONFIRMED_ON_DEVICE` for connect; protocol purpose `UNKNOWN` | Do not classify as HTTP or UPnP without further evidence |
| 45 | `192.168.88.249:55000` | TCP raw | connect without payload | none | Connect succeeds, no banner within 3 s | No new protocol evidence; the earlier handshake (`ACCESS_GRANTED`) remains the only confirmed fact for this port | `CONFIRMED_ON_DEVICE` for connect; no new command | Do not send `KEY_*` or other commands without explicit permission |

The 45 live MainTVAgent2 actions are: `CheckPIN`, `GetAllProgramInformationURL`, `GetAvailableActions`, `GetChannelListURL`, `GetChannelLockInformation`, `GetCurrentBrowserMode`, `GetCurrentBrowserURL`, `GetCurrentContentRecognition`, `GetCurrentExternalSource`, `GetCurrentMainTVChannel`, `GetCurrentProgramInformationURL`, `GetDTVInformation`, `GetDetailChannelInformation`, `GetDetailProgramInformation`, `GetMBRDeviceList`, `GetMBRDongleStatus`, `GetRecordChannel`, `GetRegionalVariantList`, `GetScheduleListURL`, `GetSourceList`, and 25 write/control actions (`AddSchedule`, `ChangeSchedule`, `DeleteChannelList`, `DeleteChannelListPIN`, `DeleteRecordedItem`, `DeleteSchedule`, `EditChannelNumber`, `EditSourceName`, `ModifyChannelName`, `ModifyFavoriteChannel`, `PlayRecordedItem`, `RunBrowser`, `SendBrowserCommand`, `SendMBRIRKey`, `SetAntennaMode`, `SetChannelListSort`, `SetChannelLock`, `SetMainTVChannel`, `SetMainTVChannelPIN`, `SetMainTVSource`, `SetRecordDuration`, `SetRegionalVariant`, `StartInstantRecording`, `StopBrowser`, `StopRecord`). None of the 25 write/control actions were executed in this continuation.

### 18.2 What the expanded inventory changes

1. **SCPD vs live availability:** 61 declared actions and 45 currently available actions are different scopes, not a contradiction to resolve by deletion. This preserves and explains the earlier §17.2 row.
2. **Antenna modes:** `SupportAntMode=1,2,3` is real, but the current CATV channel accepted only mode `2` for channel-specific reads and mode `2` still needs the clock set before `GetAllProgramInformationURL` can return a URL.
3. **MediaRenderer is richer than one transport call:** volume/mute, picture state, AVTransport state, and ConnectionManager sink formats are all readable from the host. Only `GetTransportInfo` and `GetVolume`/`GetMute` were previously recorded in §17.
4. **Unexplained ports:** 55001 is a minimal Samsung HTTP server; 3697 and 55000 accept TCP but revealed no banner in this pass. No new control channel was established.
5. **Widget access is still not proved:** these are host-side observations from `192.168.88.254`; none of them demonstrates that an Orsay widget can read or write them.

### 18.3 REA re-check of the dormant SOAP adapter

The prior evidence bundle was re-imported into REA (36 records, 0 new Unknown heads) and the existing application graph was queried again; no new REA artifact was opened and no JavaScript was executed.

- Module-reference evidence `ev_162c51179e7d84ec8c05ecbaa62547a887153fafab39d95c9488c7d1fd4a0842` confirms both `js/soap-read.js` (SHA-256 `9cee4042b233df0024a1a0486faec9d02ee532846c4332412981dc191ddcd167`) and `js/runtime/real-renderingcontrol-provider.js` (SHA-256 `e7adb7300b98c3223b0f52c4dc1a684013f31eca33331c3fed6fb8f7418f2b1c`) are inside the analyzed scope. Coverage remains partial: 121 inventoried files outside selection and 18,704 semantic unknowns.
- Facts page `ev_e06f8083d37323b8f66d6cceddf866381e685ccfc270f09bd44a92dfe8556f21` preserves exact source ranges for those modules.
- Feature trace summary `ev_beb5255918d91f6e0910f4244785a4aded57d29499eb61021aafbf3b96933c7d` found 12 semantic seeds for `GetVolume`; backward trace `ev_1083aa37cbe99220635cb557189ea275784a841cf4f8662bb09c2e49b59deea2` locates the call at `js/runtime/real-renderingcontrol-provider.js:443` with arguments `"GetVolume"` and `"CurrentVolume"`. The two dynamic-call return dependencies remain explicit REA unknowns.
- Ordinary source inspection confirms `CONFIRMED_IN_CODE`: `_soapRead()` is the only path reaching `xhr.open("POST", ...)`, it sets `Content-Type: text/xml; charset="utf-8"` and `SOAPAction`, `READ_ACTIONS` is exactly `["GetVolume","GetMute"]`, and all write methods reject with `WRITE_BLOCKED`. The provider is not registered by the Home screen; `controlMock:true` remains the default.
- §17.2 row 19 showed that a host-side `text/plain` SOAP POST avoids preflight but returns no `Access-Control-Allow-Origin`. The dormant provider still uses preflighted `text/xml`. No source file was changed to switch it. Widget-side read success therefore remains `UNKNOWN`, not `CONFIRMED_ON_DEVICE`.
- The combined 44-record evidence bundle was checkpointed to `/tmp/opencode/svyatogor-rea-evidence-20261128-continued.json` (`61,686,968` bytes, SHA-256 `a76edd540a4a77abef69375f51931703bd226756d59d4602a374f10e684e7e4c`, 0 Unknown heads) and the REA investigation was reset. The earlier 36-record bundle remains at `/tmp/opencode/svyatogor-rea-evidence-20261128.json`.

### 18.4 Safety record for this continuation

- Contacted: `192.168.88.249` only, from `192.168.88.254`.
- Read-only: all SOAP calls were `Get*`; HTTP GET/HEAD/OPTIONS; raw TCP connect/banner checks; SCPD retrieval.
- Not performed: every write/control action in the 45-action live list, DIAL `POST /run`, Legacy Remote key injection, SEF, widget install/sync/launch, firmware/service-menu/system-file changes, factory reset.
- State at end: unchanged from §17 — source `TV/0`, volume `0`, mute `0`; no new save/restore cycle was needed.
- Repository: only this knowledge base was modified; application/runtime code remains untouched.

### 18.5 Updated open questions

1. Does an Orsay widget running from the widget origin receive a readable SOAP response from `192.168.88.249:7676` using either preflighted `text/xml` or simple `text/plain`? Still `UNKNOWN`.
2. Can `GetDetailChannelInformation` and `GetChannelLockInformation` be called from a widget with a channel object obtained on-device rather than by host-side SOAP? Still `UNKNOWN`.
3. What sets the TV clock prerequisite reported by `GetAllProgramInformationURL` with `AntennaMode=2`? Not investigated; no clock change was attempted.
4. What service owns TCP `55001`, and what protocol owns TCP `3697`? Both remain `UNKNOWN` after minimal probing.
5. All physical widget-side questions from §15 remain open; no new launch ID, `webapis.tv.window`, `webapis.tv.info`, CImageViewer visual output, or installed-widget inventory test was performed.

## 19. Direction 1 — TV Tuner, Channel Data, EPG and PVR (2026-11-28)

Method: this direction re-read the existing KB, the 2012 Legacy API reference PDFs, the generic 2012 Samsung e-Manual text already in `/tmp/opencode/manuals`, and previously captured SOAP/HTTP artifacts. No TV was contacted in this pass, no channel/source/volume was changed, no recording was started, and no widget-side API was executed. Host-side observations below are inherited evidence from §17–§18, not new experiments.

### 19.1 Status summary

| Area | What is established | Status |
|---|---|---|
| Live source and source inventory | `GetSourceList` and `GetCurrentExternalSource` returned real data from the host; current source snapshot was `TV/0` | `CONFIRMED_ON_DEVICE` |
| Channel database | `ChannelList.dat` is a real 23,564-byte blob with 190 parsed records (119 TV, 14 radio, 57 CATV) | `CONFIRMED_ON_DEVICE` for the endpoint; `CONFIRMED_IN_CODE` for the inferred record structure |
| Widget-side channel XHR | No widget-origin request to port 9090 or 7676 has been shown to be readable | `UNKNOWN` |
| Documented `webapis.tv.channel` | `getChannelList`, `findChannel`, `getCurrentChannel`, `getCurrentProgram`, `getProgramList`, `getNumOfAvailableTuner`, `tune`, `tuneUp`, `tuneDown` are documented; several were absent in target-build notes, and `getCurrentChannel()` had a physical `ERROR` earlier | `DOCUMENTED`; physical success `UNKNOWN` or negatively recorded where stated |
| EPG URL endpoints | `GetChannelListURL`, `GetScheduleListURL`, `GetCurrentProgramInformationURL` returned real `9090/BinaryBlob/...` URLs | `CONFIRMED_ON_DEVICE` |
| Schedule/current-program contents | `ScheduleList.dat` and `CurrentProgInfo.dat` were valid but empty XML at capture time | `CONFIRMED_ON_DEVICE` for that snapshot only |
| Full-program URL | `GetAllProgramInformationURL` accepted `AntennaMode=2` but returned `NOTOK_SetTimeFirst`; modes `0/1/3` were invalid | `CONFIRMED_ON_DEVICE` (negative) |
| PVR feature flag | `SupportPVR=Yes`, `NumberOfRecord=1`, `SupportDTV=Yes` from `GetDTVInformation` | `CONFIRMED_ON_DEVICE` |
| PVR SOAP actions | Recording/scheduling actions are declared in SCPD and present in the live 45-action list, but were not executed | `PRESENT_UNTESTED`; behavior `UNKNOWN` |
| PVR preconditions in the e-Manual | Current time first, digital channels only, USB HDD constraints, performance test, USB memory stick incompatible | `DOCUMENTED` for the 2012 E-series manual class, not re-tested here |

### 19.2 Real tuner and channel data

- `MainTVAgent2.GetSourceList` is the most reliable device-confirmed source inventory. The raw response `/tmp/opencode/MainTVAgent2_GetSourceList.fresh.xml` contains `CurrentSourceType=TV`, `ID=0`, and exactly 7 `<Source>` records: `TV/0`, `SCART/71`, `HDMI1-DVI/67`, `HDMI2/68`, `HDMI3/69`, `AV/55`, `COMPONENT/61`. `Connected=Yes` was reported for `TV` and `SCART`; the other five were `No`.
- **Preserved contradiction / correction:** §17.2 row 9 says “190 source records”. Re-reading the raw response shows 7 source records; 190 is the channel-record count from `ChannelList.dat` in §17.4. Both statements are kept as historical text, but the corrected reading is: 7 sources, 190 channels.
- `GetCurrentExternalSource` returned `TV/0`; `GetCurrentMainTVChannel` returned `CATV`, major `55` at the earlier snapshot. The latter is a host-side observation, not proof that `webapis.tv.channel.getCurrentChannel()` works from a widget; the earlier physical `ERROR` in §4.3 remains authoritative for widget-side behavior.
- Port 9090 remains the only device-confirmed source of the actual channel database: `ChannelList.dat` with header `version=0x021b` and 190 fixed 124-byte records, split into 119 TV, 14 radio, and 57 CATV entries. Field semantics beyond index, major-number string, and name length are not claimed.
- Official `webapis.tv.channel` reference (`TV.CHANNEL.pdf`) documents `getChannelList(successCB, errorCB, mode, nStart, channelSize)`, `findChannel(major, minor, successCB, errorCB)`, `getCurrentChannel()`, `getCurrentProgram()`, `getProgramList(channel, startTime, successCB, errorCB, duration)`, `getNumOfAvailableTuner()`, and tuning methods. These are `DOCUMENTED` only for this TV; project notes already record target-build absence for several of them. Tuning methods remain excluded by policy.

### 19.3 EPG and program information

- The device-confirmed URL family is `http://192.168.88.249:9090/BinaryBlob/{1|2|3}/...dat`, obtained from `GetChannelListURL`, `GetScheduleListURL`, and `GetCurrentProgramInformationURL`; the channel-list response also reported version `27`.
- `ScheduleList.dat` was 68 bytes and contained `<ScheduleList></ScheduleList>`; `CurrentProgInfo.dat` was 94 bytes and contained `<CurrentProgramInformation></CurrentProgramInformation>`. This proves valid endpoints and a real empty snapshot, not a permanently empty EPG.
- `GetAllProgramInformationURL` is declared with `AntennaMode`, `Channel`, and returns `AllProgramInformationURL` (`scpd-11.xml:219-241`). The live call with the current CATV channel gave `NOTOK_SetTimeFirst` for mode `2`; modes `0`, `1`, and `3` were rejected as invalid/invalid antenna mode. No clock change was attempted, so the prerequisite is `CONFIRMED_ON_DEVICE` as a returned error but its mechanism is `UNKNOWN`.
- `GetDetailProgramInformation` is present in both SCPD (`scpd-11.xml:499-527`) and the live 45-action snapshot; it takes `AntennaMode`, `Channel`, `StartTime`. It was not called here: `PRESENT_UNTESTED`, behavior `UNKNOWN`.
- The documented widget-side route is `webapis.tv.channel.getProgramList(channel, webapis.tv.info.getEpochTime(), successCB, errorCB, 3600)` and `webapis.tv.channel.getCurrentProgram()` (`TV.CHANNEL.pdf:168-186`, `:208-249`). Neither has a device-confirmed success in this project. Widget-origin XHR to the 9090 URLs is also `UNKNOWN`; §17.2 row 19 only proved that a host-side simple-content-type SOAP POST is reachable, not CORS-readable.

### 19.4 PVR / recording

- `GetDTVInformation` confirms `SupportPVR=Yes`, `NumberOfRecord=1`, `SupportDTV=Yes`, and antenna modes `1,2,3` on this TV. The literal value `1` is preserved; its exact semantics (one tuner, one recording slot, or one concurrent recording) are `UNKNOWN`.
- `scpd-11.xml` declares PVR-related actions: `GetRecordChannel`, `PlayRecordedItem`, `StartInstantRecording`, `StopRecord`, `SetRecordDuration`, `DeleteRecordedItem`, plus scheduling `AddSchedule`, `ChangeSchedule`, `DeleteSchedule`. All also appear in the live 45-action inventory from §18. None was executed in this pass or in §17–§18. They are `PRESENT_UNTESTED`, not confirmed working.
- The generic 2012 e-Manual text (`/tmp/opencode/manuals/XTDVBEUE-ENG-1109.txt:961-1003`) says Schedule Recording is digital-channel-only, requires the current time to be set first, recommends a USB HDD of at least 5,400 rpm, rejects RAID and >2 TB drives, requires the Drive Performance Test, and says USB memory sticks are incompatible. It also excludes LED 4500/5400 series. This is `DOCUMENTED` family guidance, not a device test and not a claim that every restriction was verified on UE32ES6307.
- No `webapis.tv.channel` or other documented 2012 widget API exposes PVR/record control. All known record/write surfaces are SOAP `MainTVAgent2` actions and are forbidden by task policy unless the user explicitly authorizes a supervised test.
- Practical consequence: a read-only channel browser is the only near-term feature supported by real device evidence; EPG detail and PVR need either a proven widget-side network path to 7676/9090 or a host-side companion service. Recording control itself must stay outside the shell unless separately approved.

### 19.5 Direction 1 open items for later physical confirmation

1. Does an Orsay widget have readable XHR access to `http://192.168.88.249:9090/BinaryBlob/1/ChannelList.dat` from the widget origin? `UNKNOWN`.
2. Does `webapis.tv.channel.getChannelList` / `getProgramList` exist and work on this exact firmware? `UNKNOWN`; target-build notes suggest some methods are absent.
3. What exactly sets the clock prerequisite behind `NOTOK_SetTimeFirst`, and does a correct clock make `GetAllProgramInformationURL` return data? `UNKNOWN`; no clock change is allowed here.
4. Which of `GetRecordChannel`, `PlayRecordedItem`, `StartInstantRecording`, `StopRecord`, `SetRecordDuration`, `AddSchedule`, `ChangeSchedule`, `DeleteSchedule` actually succeed, and what USB storage is attached? All `UNKNOWN`; none may be run without explicit user participation.
5. Does `NumberOfRecord=1` mean one concurrent recording or one recording slot? `UNKNOWN`.

Direction 1 complete; the knowledge base was updated before starting Direction 2.

## 20. Direction 2 — Multimedia, DLNA/AllShare and Local Playback (2026-11-28)

Method: this direction re-read the KB, the remaining official Legacy API reference PDFs already present in `/tmp/opencode/legacy-api`, the generic 2012 e-Manual text, current read-only media code, and the captured MediaRenderer artifacts. No TV was contacted; no `SetAVTransportURI`, `Play`, `Stop`, CImageViewer call, app launch, or source change was performed.

### 20.1 Status summary

| Area | What is established | Status |
|---|---|---|
| MediaRenderer identity | `/smp_18_` returns `DMR-1.50`, same `modelName=UE32ES6307` and `deviceID=7XCJEJIY7FJ4U` as MainTVServer2 | `CONFIRMED_ON_DEVICE` |
| Service endpoint mapping | `/smp_19_` = RenderingControl SCPD, `/smp_20_` = RenderingControl control; `/smp_22_` = ConnectionManager SCPD, `/smp_23_` = control; `/smp_25_` = AVTransport SCPD, `/smp_26_` = control | `CONFIRMED_ON_DEVICE` |
| Read-only media state | `GetVolume`, `GetMute`, picture reads, AVTransport `Get*`, ConnectionManager `Get*` returned real values from the host | `CONFIRMED_ON_DEVICE` |
| Sink format list | `GetProtocolInfo` returned `Source` empty and 285 `Sink` entries | `CONFIRMED_ON_DEVICE` |
| Playback control actions | `SetAVTransportURI`, `Play`, `Stop`, `Pause`, `Seek`, `SetVolume`, `SetMute`, picture `Set*` are declared; none was executed | `PRESENT_UNTESTED`; widget use `UNKNOWN` |
| Widget-origin SOAP/XHR | No readable widget response from port 7676 or 9090 has been shown; preflight times out and simple `text/plain` POST lacks `Access-Control-Allow-Origin` | `UNKNOWN` for widget use; negative CORS facts `CONFIRMED_ON_DEVICE` |
| AllShare/DLNA API | ASF 0.4 is documented for SDK 3.5 and 2012 models; discovery/browse/search are documented, playback is not established for this TV | `DOCUMENTED`; on-device `UNKNOWN` |
| Built-in AllShare Play | The 2012 e-Manual documents AllShare Play for network videos/photos/music; launch ID `36_allshare` is community-sourced only | `DOCUMENTED` for the TV feature; launch `UNKNOWN`, not `CONFIRMED_ON_DEVICE` |
| CImageViewer | Compatible with 2011–2014 models, JPEG only, method signatures documented; `CImageViewer.js` was previously found present, visual output untested | `DOCUMENTED` signatures; `PRESENT_UNTESTED` on TV |
| Current Runtime playback control | `MediaManager` exposes read slots only and `playbackControlExposed:false` | `CONFIRMED_IN_CODE` |

### 20.2 Device-confirmed MediaRenderer surface

- `/tmp/opencode/tv-research/p7676-smp18.xml` confirms the MediaRenderer description and the exact SCPD/control URL pairs listed in §20.1. This is important because earlier notes could confuse `/smp_22_` with the control endpoint; `/smp_22_` is the SCPD, `/smp_23_` is the control URL.
- Confirmed host-side reads:
  - RenderingControl: `GetVolume=0`, `GetMute=0`, `ListPresets=FactoryDefaults`; expanded reads `GetBrightness=45`, `GetContrast=50`, `GetSharpness=62`, `GetColorTemperature=3` (`rc-Get*.txt`, §17.2 rows 16 and 38).
  - AVTransport: `GetMediaInfo` returned `NrTracks=0`, `MediaDuration=0:00:00`, empty `CurrentURI`, `PlayMedium=NETWORK,NONE`; `GetDeviceCapabilities` reported `RecMedia/RecQualityModes=NOT_IMPLEMENTED`; `GetTransportSettings` reported `PlayMode=NORMAL`; `GetPositionInfo` had zero track/time values and sentinel counts `2147483647`; `GetCurrentTransportActions` returned an empty `Actions` element.
  - ConnectionManager: `GetCurrentConnectionIDs` returned `0`; `GetCurrentConnectionInfo` for `ConnectionID=0` returned `RcsID=0`, `AVTransportID=0`, `PeerConnectionID=-1`, `Direction=Output`, `Status=Unknown`.
- `GetProtocolInfo` sink breakdown (285 entries) was re-counted from `cm-GetProtocolInfo.txt`: `video/vnd.dlna.mpeg-tts` 95, `video/mpeg` 56, `video/mp4` 50, `audio/mp4` 14, `video/3gpp` 13, `video/x-ms-wmv` 10, `image/jpeg` 7, `audio/vnd.dlna.adts` 6, `image/png` 4, `audio/x-ms-wma` 4, `video/x-ms-asf` 4, plus smaller audio/image groups. One special entry is `http-get:*:text/xml:SEC.COM_DIDLSIMAGE=1;SEC.COM_DIDLSAUDIO=1;SEC.COM_DIDLSVIDEO=1`. This proves advertised sink formats, not that a widget can supply content to them.
- The SCPDs declare write/playback actions: RenderingControl `SetVolume`, `SetMute`, `SetBrightness`, `SetContrast`, `SetSharpness`, `SetColorTemperature` (`scpd-19.xml`); AVTransport `SetAVTransportURI`, `Play`, `Stop`, `Pause`, `Seek`, `Next`, `Previous`, `SetPlayMode` (`scpd-25.xml`). These remain `PRESENT_UNTESTED`; no write/playback action was sent in any research pass.
- The host-side reversible `SetVolume` and `SetMute` tests in §17.3 were restored to `0/0`; they are historical control evidence, not permission for widget-side writes.

### 20.3 DLNA / AllShare documented surfaces

- The generic 2012 e-Manual (`XTDVBEUE-ENG-1109.txt:3679-3705`) says AllShare Play can play Videos, Photos, or Music located on a PC or DLNA-compatible device over the network, and that AllShare Settings can allow, deny, or delete network devices. This documents the built-in TV feature; it does not publish a widget API or launch ID.
- `AllShare API Reference (ASF 0.4).pdf` is explicitly compatible with SDK 3.5 and 2012 models. It documents modules `device`, `devicefinder`, `item`, `mediasharing`, `provider`, `servicepias`, and the discovery example `serviceapis.mediasharing.mediaproviderfinder.getMediaProviders()`. Its capability statements cover discovering DLNA devices and browsing/searching shared contents; they do **not** establish widget-side playback on UE32ES6307.
- ASF 1.5 (`AllShare API Reference (ASF 1.5).pdf`, 2013/2014, SDK 4.5+) documents `getDevices("MEDIAPROVIDER")`, `provider.browse(...)`, `provider.search(...)`, and says playback uses a proper HTML `audio`, `video`, or `image` tag (`provider.pdf`, `Media sharing.pdf`). This is `DOCUMENTED` for newer models only and must not be copied into the 2012 widget without a device probe.
- REA re-check of the current widget graph found no literal `serviceapis` seed (`ev_640ba9a3d85e86f1744c37af721ca4802f17fa1fdd15e1e0ccf63be898c2c603`, 0 matches) and only 2 partial semantic matches for `GetProtocolInfo` (`ev_627c2025f5252bb55c5ab1c214fb436ed9594097218c4e6d9e56f8644c10e8ab`). The source graph is partial, so this is evidence of no implementation in the analyzed scope, not proof of TV absence.
- `js/runtime/system-apps-provider.js:32-45` lists `36_allshare` as a community-sourced, unverified app ID with `launchable:false`. It remains an information row only; no installed-widget inventory or `runSearchWidget()` test was performed.

### 20.4 Local image and player paths

- `CImageViewer Module.pdf` is compatible with SDK 2.5/3.5/4.5/5.0/5.1 and 2011–2014 models. It documents `new CImageViewer(name)`, `play(url,width,height)`, `setFrameArea(left,top,width,height)`, `show()`, `stop()`, `clearScreen()`, `hide()`, `destroy()`, JPEG-only files, and 1920×1080 output in Media source while the application viewport stays 960×540. It also says the source must be switched to Media via `<srcctl>y</srcctl>` or TVMW `SetMediaSource()`, both state-changing and therefore not used automatically here.
- The current `system-imageviewer.html` loads `$MANAGER_WIDGET/Common/API/CImageViewer.js`; `js/system-imageviewer.js:38-54`, `:246-256`, `:559`, and `:588-594` implement presence checks and separate ENTER-triggered manual steps. Method availability and visual output remain `UNKNOWN`; QA with stubs is not device evidence (§4.5).
- `webapis.imageview.getImageView(successCB, errorCB)` is documented in `imageview_151.pdf`; `sf.service.ImageViewer` documents `draw(item)`, `clear`, `show`, `hide`, `setPosition`, `setZIndex`, `getZIndex`; `PLAYER_172.pdf`, `SF.SERVICE.VIDEOPLAYER.pdf`, and `AVPLAY.pdf` document additional player surfaces. None was called in this project; `sf.service.ImageViewer` and SEF `Open()/Execute()` are explicitly `BLOCKED` by task policy, and `webapis.avplay` belongs to later generations.
- `js/runtime/media-manager.js:3-8`, `:63-69` declares read-only media slots and `playbackControlExposed:false`. No provider is registered for playback, and none was added in this pass.

### 20.5 Safe use now and open questions

Safe now: display the device-confirmed MediaRenderer identity, endpoint map, read-only volume/mute/picture values, AVTransport empty state, and 285-format sink list as diagnostic information. Do not present any of these as widget-side access or playback capability.

1. Can a widget perform readable XHR to `192.168.88.249:7676` or `9090` with a non-preflighted content type and still read the response? `UNKNOWN`.
2. Is `serviceapis.mediasharing` present on UE32ES6307 / SDK 3.5, and can it discover DMS devices? `UNKNOWN`.
3. Does `webapis.imageview.getImageView` exist on this firmware, and can a widget draw a local JPEG without changing source? `UNKNOWN`.
4. Can `CImageViewer` display the prepared JPEG after an explicitly authorized source switch/restore, and which exact arguments succeed? `UNKNOWN`; requires user participation at the TV.
5. Do AVTransport `SetAVTransportURI` + `Play` accept a LAN media URL on this firmware? `PRESENT_UNTESTED`; may change playback state and is forbidden here.
6. Is `36_allshare` installed and launchable via any confirmed ID on this TV? `UNKNOWN`; community evidence only.

Direction 2 complete; the knowledge base was updated before starting Direction 3.

## 21. Direction 3 — TV Control and Device State (2026-11-28)

Method: this direction re-read the KB, official `TV.INFO.pdf` / `TV.WINDOW.pdf` / `WINDOW.pdf` references, current Runtime guard code, and the already captured host-side state artifacts. No TV was contacted; no `getSource`, `setSource`, `KEY_*`, SOAP `Set*`, or state-changing diagnostic step was executed.

### 21.1 Status summary

| Area | What is established | Status |
|---|---|---|
| Device identity | `modelName=UE32ES6307`, `deviceID=7XCJEJIY7FJ4U`, `friendlyName=[TV]UE32ES6307` from live UPnP descriptions | `CONFIRMED_ON_DEVICE` |
| ProductCap strings | `/smp_10_` reports `Browser,Y2012`; `/smp_2_` reports `Resolution:1280X720,ImageZoom,ImageRotate,Y2012,IMPROVEAUTH` | `CONFIRMED_ON_DEVICE` for both fields; physical panel resolution `UNKNOWN` |
| Source and A/V state | `TV/0`, 7 sources, volume `0`, mute `0`, brightness `45`, contrast `50`, sharpness `62`, color temperature `3` from host | `CONFIRMED_ON_DEVICE` |
| Reversible host writes | Source `TV/0 → SCART/71 → TV/0`, volume `0 → 1 → 0`, mute `0 → 1 → 0` were restored and verified | `CONFIRMED_ON_DEVICE`; historical only |
| `webapis.tv.info` | Documented identity/time methods, no successful device call in project evidence | `DOCUMENTED`; on-device `UNKNOWN` |
| `webapis.tv.window` | Documented source get/set/window methods and numeric source constants; no successful device call in project evidence | `DOCUMENTED`; on-device `UNKNOWN` |
| `webapis.tv.channel.getCurrentChannel()` | Earlier physical `ERROR` remains authoritative; stub successes are not device evidence | `CONFIRMED_ON_DEVICE` (negative) for that test |
| Runtime control surface | No real provider registered; real providers require explicit allow flags and non-mock mode | `CONFIRMED_IN_CODE` |
| Mock Mode | Mock provider exists only in explicit Mock Mode; no real TV API is reached | `CONFIRMED_IN_CODE` |

### 21.2 Confirmed host-side device state

- Device identity is stable across service descriptions: `/smp_10_` (`MainTVServer2`) reports `ProductCap=Browser,Y2012`, while `/smp_2_` (`RemoteControlReceiver:1`) reports `ProductCap=Resolution:1280X720,ImageZoom,ImageRotate,Y2012,IMPROVEAUTH`. These are different service capability fields, not one value that replaced the other; both are preserved. The `Resolution:1280X720` label is a capability string, not a measured panel report, so physical panel resolution remains `UNKNOWN` as in §10.
- Live source inventory and state: `GetSourceList` → `CurrentSourceType=TV`, `ID=0`, 7 sources (`TV/0`, `SCART/71`, `HDMI1/DVI/67`, `HDMI2/68`, `HDMI3/69`, `AV/55`, `COMPONENT/61`); `GetCurrentExternalSource` → `TV/0`.
- Audio/picture state from host: `GetVolume=0`, `GetMute=0`, `GetBrightness=45`, `GetContrast=50`, `GetSharpness=62`, `GetColorTemperature=3`. All are `CONFIRMED_ON_DEVICE` reads; no write was sent in this pass.
- The reversible source/volume/mute changes in §17.3 are recorded as device-confirmed control capability, but every change was restored: source `TV/0`, volume `0`, mute `0`. They do **not** imply widget-side control or permanent policy approval.
- `GetCurrentBrowserURL` / `GetCurrentBrowserMode` previously returned `http://www.google.com/search?q=...` / `FullBrowser`; that is a snapshot of browser state, not proof of arbitrary app state.

### 21.3 Documented widget-side state APIs

- `webapis.tv.info` (`TV.INFO.pdf`) documents `getCountry`, `getLanguage`, `getDeviceID`, `getFirmware`, `getModel`, `getProduct`, `getVersion`, `getEpochTime`, `getTick`, `getTimeZone`, `convertTimeToEpoch`, `convertEpochToTime`. `getEpochTime()` returns a Number; `getTimeZone()` returns an object with `timezone` and `offset`. All are `DOCUMENTED`; successful calls on UE32ES6307 remain `UNKNOWN`. REA re-trace found 5 partial semantic matches for `getEpochTime` and no literal application-graph match (`ev_2af62385a1bee0b6d0ef121b3f729ed6d49e03bda9c73b3696c839e7297f059b`); this is not device evidence.
- `webapis.tv.window` (`TV.WINDOW.pdf`) documents `getSource(windowID)` returning `SourceInfo`, `getAvailableWindow(success, error)` asynchronously, `show(windowID)`, `hide(windowID)`, `setRect(rect, subWindowID?)`, and `setSource(windowID, source?)` returning Boolean. `WINDOW.pdf` lists numeric source constants: `PL_WINDOW_SOURCE_TV=0`, `SCART1=35`, `HDMI1=31`, `DVI1=39`, `MEDIA=43`, `NONE=45`. Their presence in this TV's `webapis.tv.window` is `UNKNOWN`; REA found no literal `getAvailableWindow` seed in the retained graph (`ev_c3866560376016fedaa591c2d0f9322540188f711b606a0155a850a31952034a`), with partial coverage only.
- Signature ambiguity is preserved: `TV.WINDOW.pdf` describes `setSource(windowID, source)` with source information, while `TV.CHANNEL.pdf:280-286` shows an object-style `setSource({type:..., number:...}, callbacks, ...)` example, and the current guarded diagnostic uses numeric `setSource(0, 43)` for Media / `setSource(0, savedSource)` for restore. None is physically confirmed here; do not collapse these forms into one verified signature.
- `webapis.tv.channel.getCurrentChannel()` remains negatively recorded from test 8.2.2 (`ERROR`); §14.4 explains why stub-based success claims are invalid. Host SOAP `GetCurrentMainTVChannel` is a separate confirmed read path.
- `GetBrightness`, `GetContrast`, `GetSharpness`, and `GetColorTemperature` are confirmed host reads with no widget-side confirmation. REA found no literal `GetBrightness` seed in the current widget graph (`ev_598dae17e099e58ef35c006bdbef59f0b347ea5680e175dbfc19b0dff2cc2874`); the source graph is partial.

### 21.4 Runtime gating in the current source

- `Runtime.DEFAULTS` (`js/runtime/runtime.js:13-30`) sets `allowTVRead:false`, `allowTVControl:false`, `controlMock:true`. The comment states that default `controlMock:true` prevents a missing flag from reaching a real provider.
- **Preserved contradiction:** current Home calls `Runtime.init({..., allowTVRead:false, allowTVControl:false, controlMock: Main.mockMode})` (`js/main.js:57-68`). On a real TV `Main.mockMode` is `false`, so Home does **not** pass `controlMock:true`; fail-closed behavior there comes from the two `allow*` flags plus the absence of a registered real provider. Section screens still pass `controlMock:true` (`js/sections.js:169-174`). This refines, but does not delete, the §3.3/default statement.
- `ControlManager` (`js/runtime/control-manager.js:263-273`, `:328-370`, `:398-428`) keeps every registered provider `enabled:false`; real read providers require `allowTVRead`, real write providers require `allowTVControl`, mock providers require Mock Mode, and `_invokeInternal` rechecks the flags before calling any implementation. No Samsung implementation is registered in this build. These are `CONFIRMED_IN_CODE` facts.
- `Runtime.start()` (`js/runtime/runtime.js:210-225`) may create a **read-only** `NativeReadProvider` when `controlMock` is false and `tv.info` is detected, with internal `allowTVRead:true`; it is not registered in `ControlManager` and exposes no control operation. This does not prove that `webapis.tv.info` reads succeed on the TV; it only describes the current code path.
- `NativeReadProvider._guard()` (`js/runtime/native-read-provider.js:130-139`) blocks on `controlMock` first, then on `allowTVRead`. Its whitelist covers the documented `tv.info` methods and `getCurrentChannel`/`getCurrentProgram`; results are recorded with provenance and `simulated:false` only for real calls. No real result was captured in this research pass.
- `system-imageviewer.html` / `js/system-imageviewer.js` define separate ENTER actions for reading/saving source, switching to Media, restoring source, and CImageViewer calls. No source call occurs on page load; no action was performed here.

### 21.5 Safe integration boundary

Use the captured snapshot and host-confirmed reads as labelled diagnostic facts. Any live identity shown from `webapis.tv.info` must be reported with its observed status and source; do not silently replace a `CONFIRMED_ON_DEVICE` snapshot with an unverified API result. Do not expose source/channel/volume/mute/image controls in the visible shell, do not register a real `ControlManager` provider, and do not treat `ProductCap=Resolution:1280X720` as a measured panel specification.

### 21.6 Open items for later physical confirmation

1. Does `webapis.tv.window.getSource(0)` exist on this firmware, and what exact `SourceInfo` object does it return? `UNKNOWN`.
2. Does `webapis.tv.window.getAvailableWindow(success, error)` exist, and what window IDs does it enumerate? `UNKNOWN`.
3. Which `setSource` form is accepted: numeric `setSource(0,43)`, object-style `SourceInfo`, or neither? `UNKNOWN`; any test changes source and needs explicit user supervision.
4. Do `webapis.tv.info.getModel()`, `getFirmware()`, `getEpochTime()`, and `getTimeZone()` return real values on this TV? `UNKNOWN`.
5. Can RenderingControl `GetBrightness` / `GetContrast` / `GetSharpness` / `GetColorTemperature` be read from the widget origin? `UNKNOWN`; host reads are confirmed.
6. Does the `NOTOK_SetTimeFirst` EPG prerequisite (Direction 1) correlate with `webapis.tv.info.getEpochTime()` or with TV clock UI state? `UNKNOWN`; no clock change was attempted.

Direction 3 complete; the knowledge base was updated before starting Direction 4.

## 22. Direction 4 — Orsay Runtime and Widget Lifecycle (2026-11-28)

Method: this direction re-read the official Widget/Plugin/TVKeyValue/CAPH references, current widget source, config, prior QA notes, and retained REA evidence. No TV was contacted; no widget was installed, synchronized, launched, closed, or otherwise changed.

### 22.1 Status summary

| Area | What is established | Status |
|---|---|---|
| Official widget lifecycle | `Widget Object.pdf` (SDK 2.5–5.1, 2011–2014) documents `sendReadyEvent`, `sendExitEvent`, `sendReturnEvent`, `blockNavigation`, `putInnerHTML` | `DOCUMENTED` |
| `runSearchWidget` | Community-sourced method; only the exact Full Browser call in §4.1 is device-confirmed | `CONFIRMED_ON_DEVICE` for that call only; method otherwise `UNKNOWN` |
| Widget inventory | No documented read-only 2012 inventory and no confirmed cross-widget launch method | `UNSUPPORTED` in current Runtime; on-device inventory `UNKNOWN` |
| Runtime module graph | ES5 modules, null-prototype registries, explicit state machine, provider gating | `CONFIRMED_IN_CODE` |
| Five-card Home / focused navigation | Current UI uses Home cards, `?from=` return, hidden `remote-focus` anchor, no iframe | `CONFIRMED_IN_CODE`; local QA only |
| Application-level lifecycle | `REGISTERED → STARTING → RUNNING → STOPPING → STOPPED → ERROR`, three built-in descriptors | `CONFIRMED_IN_CODE` |
| Mock Mode | Explicit `?mock=1` / `#mock` or safe fallback when Common API is absent; no real Samsung API call | `CONFIRMED_IN_CODE` |
| This pass | No source, config, ZIP, `widgetlist.xml`, or Runtime file changed | `CONFIRMED_IN_CODE` / procedural fact |

### 22.2 Official lifecycle and input surfaces

- `Widget Object.pdf` documents the Common module at `$MANAGER_WIDGET/Common/API/Widget.js`. `sendReadyEvent()` notifies the Application Manager that the application is ready; `sendExitEvent()` ends it; `sendReturnEvent()` has the same effect as Return; `blockNavigation(keyEvent)` prevents forced Return/Exit; `putInnerHTML(div, contents)` replaces DOM content. The PDF does **not** list `runSearchWidget` or `getSearchWidgetListPath`.
- `Plugin Objects.pdf` documents `Common.API.Plugin` with key registration/unregistration, banner OSD, watchdog, idle/screensaver, full-screen, and `isViewerKey`. `index.html` loads `Plugin.js`, but the current code does not call `registKey`, `registAllKey`, `ShowTools`, `setOnWatchDog`, or other state-affecting plugin methods.
- `TVKeyValue Object.pdf` / current `InputManager` use numeric `KEY_*` constants only as a reverse map from DOM `keyCode` to a name. `InputManager` observes `onkeydown` on the hidden `remote-focus` anchor; it never sends a key command to the TV.
- `CAPH.PLATFORM.DTV.WIDGET` documents `caph.platform.dtv.Widget.setReady`, `setExit`, and `jumpToSamsungApps`. CAPH is a later-generation surface; no device evidence exists for it here and it is not used by Svyatogor.
- The only device-confirmed external launch remains `new Common.API.Widget().runSearchWidget("29_fullbrowser", "http://www.google.com")`, with control returning after the browser closes (§4.1). No other app ID, `extraInfo` format, unknown-ID behavior, or return contract is confirmed.

### 22.3 Current Runtime architecture

- `config.xml:8-9`, `:17`, `:24-29` sets `<fullwidget>y</fullwidget>`, `<srcctl>n</srcctl>`, `<network>y</network>`, and a 960×540 authored viewport. `index.html:8-32` loads `Widget.js`, `TVKeyValue.js`, `Plugin.js`, and optional `webapis.js`; `:34-48` loads only local ES5 Runtime modules. No framework, npm dependency, modern syntax, or external script is used.
- `Runtime.start()` (`js/runtime/runtime.js:161-247`) moves through registry detection, optional `Common.API.Widget` construction, module creation (`input`, `tv`, `system`, `media`, `control`, `apps`, registries, application runtime), built-in app registration, the optional read-only `NativeReadProvider`, input attachment, and `runtime:ready`. `notifyWidgetReady` is `false` in Home; `Main.onLoad()` makes the single `sendReadyEvent()` call (`js/main.js:48-54`, `:57-69`).
- `ApplicationRegistry` uses null-prototype maps and strict ID validation; `ApplicationRuntime` (`js/runtime/application-runtime.js:17-23`, `:151-405`) implements the six-state lifecycle and `app:*` events through the Runtime bus. Hook failures move an app to `ERROR` instead of throwing into the shell.
- `registerBuiltInApplications()` (`js/runtime/svyatogor-apps.js:17-77`) registers only internal descriptors: `home`, `system`, `diagnostics`. These are read-only shell screens described by existing entry pages; no iframe and no external widget is involved.
- `AppsManager` (`js/runtime/apps-manager.js:18`, `:125-175`) reports catalog and launch as `UNSUPPORTED`, with the reason “No documented read-only Orsay 2012 widget inventory API” / “No documented or confirmed Orsay 2012 cross-widget launch API”. This remains the honest boundary; no installed-widget list was fabricated.
- `ExternalAppsProvider` (`js/runtime/external-apps-provider.js:28-40`, `:168-197`, `:330-355`, `:358-378`, `:416-480`) exposes only the device-confirmed browser scenario. `runSearchWidget` is never called during inspection; `launch()` requires `settings.confirmed === true`, non-Mock Mode, an existing scenario, `Common.API.Widget`, and method presence. `getLaunchables()` filters out every scenario without `confirmedOnDevice:true`.
- `Navigation` (`js/navigation.js`) builds local `?from=...` URLs, and `Sections` restores focus to the hidden anchor after returning. This preserves the Home → section → tool hierarchy without a second Input Manager or page state mutation. Local QA is not device evidence.

### 22.4 REA and contradiction preservation

- The retained graph parent remains `ev_af8b3a61c00fbe9636ebc2bb6e80459acdc9af0e41b694eda2ba06a311c0732a`; exact trace evidence for `runSearchWidget`, `CImageViewer`, `webapis.tv.window`, `allowTVControl`, `setSource`, `getSource`, and `getCurrentChannel` is listed in §14.1.
- A new re-check for `getSearchWidgetListPath` produced no literal graph match and 7 partial semantic matches (`ev_d33ee75f309c6817ff1f675e6bb714b91c915c3a8f121c8c9160dd0b2bf58660`). Combined with the absent official PDF method list, this supports treating it as `UNKNOWN`, not as a usable inventory API. Partial graph coverage is preserved; absence is not claimed beyond the analyzed scope.
- §3.3 / §21.4 contradiction remains recorded: `Runtime.DEFAULTS.controlMock` is `true`, but Home passes `controlMock: Main.mockMode` (false on TV). Fail-closed behavior there comes from `allowTVRead:false`, `allowTVControl:false`, and no registered real provider; section screens still pass `controlMock:true`.
- Earlier QA artifacts that used stubs for native reads or widget launches remain invalid as device evidence (§4.2, §4.3, §14.4). No stub result was promoted to `CONFIRMED_ON_DEVICE` in this direction.
- No Shell/Runtime source file, `config.xml`, build script, ZIP, or `widgetlist.xml` was modified during this research pass.

### 22.5 Runtime boundary and open items

The Runtime can be a reliable local shell and diagnostic host, but it cannot replace Smart Hub, enumerate installed widgets, or safely launch arbitrary apps on this evidence. Keep lifecycle calls limited to `sendReadyEvent()` and voluntary exit/return paths; keep `runSearchWidget` behind explicit manual confirmation; keep Mock Mode free of real APIs.

1. Is `runSearchWidget` present on this firmware's `Common.API.Widget` object, and what does it return for the confirmed browser scenario? Presence `UNKNOWN`; the physical launch is confirmed but the return contract is not.
2. Does `getSearchWidgetListPath` or any equivalent inventory API exist on UE32ES6307? `UNKNOWN`; no official documentation and no confirmed file content.
3. Do `sendExitEvent` / `sendReturnEvent` behave consistently after navigating between Home, sections, and tools? Local QA only; on-device behavior `UNKNOWN`.
4. Does `Common.API.Plugin` exist on this TV, and is any key registration needed for reliable remote input? `UNKNOWN`; current code does not register keys.
5. Are the current five-card Home and hidden focus anchor fully reliable with a physical remote across all three sections? `UNKNOWN`; requires user observation at the TV.

Direction 4 complete; the knowledge base was updated before starting Direction 5.

## 23. Direction 5 — Bluetooth and Peripheral Support (2026-11-28)

Method: this direction re-read `GetDTVInformation`, the MBR SOAP declarations from `scpd-11.xml`, the generic 2012 e-Manual, all extracted Legacy API reference text, and the current widget graph. No pairing, setting change, device scan, `SendMBRIRKey`, Legacy key injection, or physical peripheral test was performed. Web searches for independent Samsung/Orsay Bluetooth API evidence returned no usable result in this pass; no forum claim is promoted to device evidence.

### 23.1 Status summary

| Area | What is established | Status |
|---|---|---|
| Bluetooth feature flag | `GetDTVInformation` returns `SupportBluetooth=Yes` alongside `SupportTVVersion=2012` | `CONFIRMED_ON_DEVICE` |
| Bluetooth used on this TV | No pairing, discovery, audio routing, or HID input was exercised | `PRESENT_UNTESTED` |
| Legacy API widget Bluetooth | No `bluetooth` string appears in any extracted Legacy API PDF or current widget source | `UNSUPPORTED` as a documented widget API; on-device behavior `UNKNOWN` |
| MBR actions | `GetMBRDongleStatus=NOT_CONNECTED` was read; `GetMBRDeviceList` and `SendMBRIRKey` are declared/live but not executed | Dongle status `CONFIRMED_ON_DEVICE`; other actions `PRESENT_UNTESTED` |
| Bluetooth keyboard / mouse | 2012 e-Manual documents Device Manager setup and “Add Bluetooth Keyboard” for LED 6100–7200 / PDP class | `DOCUMENTED` family guidance, not re-tested on UE32ES6307 |
| SoundShare audio | 2012 e-Manual documents Bluetooth Samsung Audio Devices for LED 6100+ / PDP class | `DOCUMENTED` family guidance, not re-tested |
| Gamepad API | `deviceapis.gamepad` is documented in the archive; `deviceapis.js` is not loaded by Svyatogor and no probe was run | `DOCUMENTED`; on-device `UNKNOWN` |
| Current shell behavior | Remote input is observed as DOM key events only through `TVKeyValue` constants; no Bluetooth code exists | `CONFIRMED_IN_CODE` |

### 23.2 Device-confirmed facts and their limits

- `mtv-GetDTVInformation.txt` contains `SupportBluetooth=Yes` and `SupportTVVersion=2012`. This is a real device-reported capability flag, but it does not identify a paired device, a Bluetooth stack version, a widget API, or whether a dongle is attached.
- `GetMBRDongleStatus` returned `NOT_CONNECTED` from the host (`§17.2` row 14). The acronym `MBR` is not expanded in the available SCPD; the related actions `GetMBRDeviceList` and `SendMBRIRKey` are typed only as strings (`scpd-11.xml:624-652`, `:834-851`). Do not relabel them as generic Bluetooth discovery or control without evidence.
- The Legacy Remote handshake on port 55000 returned `ACCESS_GRANTED`; no `KEY_*` command was sent. This is a separate TCP channel and is not Bluetooth evidence.
- No USB/Bluetooth HID event, paired-device list, or SoundShare state was captured in any read-only artifact.

### 23.3 Documentation-only peripheral surfaces

- A text search across all extracted Legacy API PDFs found no `bluetooth` string. Consequently there is no documented Orsay 2012 widget Bluetooth API in this archive. The current Runtime correctly contains no Bluetooth provider or pairing flow.
- The generic 2012 e-Manual (`XTDVBEUE-ENG-1109.txt:4309-4352`) documents Device Manager setup for keyboard/mouse, USB HID compatibility caveats, “Keyboard Settings” for USB or Bluetooth keyboards, and “Add Bluetooth Keyboard” for LED 6100–7200 / PDP class. It also documents SoundShare via Bluetooth for Samsung Audio Devices on LED 6100+ / PDP (`XTDVBEUE-ENG-1109.txt:4232-4270`). These are TV-menu/user features, not widget APIs. The exact applicability to UE32ES6307 is `DOCUMENTED` by model class and `PRESENT_UNTESTED` physically.
- `GAMEPAD.pdf` documents `deviceapis.gamepad` with `getGamepads()` and `registerManagerCallback()`, loaded via `deviceapis.js`. The current widget does not load `deviceapis.js`, and no gamepad was probed; this is not evidence of Bluetooth gamepad support on this TV.
- `Common.API.TVKeyValue` constants remain confirmed only as key names/codes used by `InputManager`. They neither send key commands nor imply a Bluetooth input path.
- `sf.service.USB`, `sf.service.VideoPlayer`, and other service APIs in the archive are unrelated to Bluetooth and are not used by Svyatogor.

### 23.4 REA re-check and safety boundary

- Re-tracing the retained widget graph with the literal seed `bluetooth` produced 0 literal and 0 semantic matches (`ev_63051b536e6e94f71b12d87d525ba69f370d7a41ffcfc016676df152f9e62646`). The source graph is partial, so this means no implementation was found in the analyzed scope, not that the TV lacks Bluetooth hardware.
- Do not add Bluetooth discovery, pairing, device switching, audio routing, or gamepad handling to the shell on these facts. Do not use MBR actions as a proxy for Bluetooth; `SendMBRIRKey` is a write/control action and remains forbidden here.
- Remote-control behavior in the shell must stay limited to observing DOM key events; any keyboard/mouse test needs the user to attach/pair the device at the TV and then observe what the widget receives.

### 23.5 Open items requiring user participation

1. Does the TV's Device Manager show Bluetooth as usable on this exact UE32ES6307, and is a dongle/device already paired? `UNKNOWN`; requires the TV UI.
2. Can a Bluetooth keyboard be paired and then produce DOM key events that `InputManager` names correctly? `UNKNOWN`; no pairing attempted.
3. Does `GetMBRDeviceList` return anything meaningful, and what does `MBR` mean on this firmware? `UNKNOWN`; action is present but uncalled.
4. Does SoundShare connect a Samsung Bluetooth audio device on this model? `DOCUMENTED` for the class, `UNKNOWN` here.
5. Is `deviceapis.gamepad` present or usable on this firmware? `UNKNOWN`; not loaded or probed.

Direction 5 complete; the knowledge base was updated before starting Direction 6.

## 24. Direction 6 — Network Services and Reachability (2026-11-28)

Method: this direction re-read all saved HTTP/SOAP/DIAL artifacts, Nmap/SSDP results, reverse-DNS notes, and the current network-guard code. No new TV request was sent. DIAL `POST /ws/app/run`, SOAP `Set*`, CImageViewer `Open()`/`Execute()`, pairing, recording, widget installation/synchronization, and firmware/service-menu changes remain outside this pass.

### 24.1 Confirmed port and service map

| Port / transport | What was observed | Status | Boundary |
|---|---|---|---|
| ICMP | 4/4 replies, 0% loss, 1.4–4.9 ms | `CONFIRMED_ON_DEVICE` | Target is reachable on `192.168.88.249` |
| TCP `80` | HTTP `Server: Swift1.0`; `GET /ws/app/` returns a DIAL descriptor; `GET /ws/app/run` → 404; `HEAD /ws/app/` → 404; `GET /ws/app` → 404; `GET /ws/` → 400; `GET /smp_2_` → 404 | `CONFIRMED_ON_DEVICE` | GET-only descriptor evidence; DIAL POST not executed |
| TCP `443` | Open in connect scan; no usable service/TLS result captured | `CONFIRMED_ON_DEVICE` for open port; purpose `UNKNOWN` | Do not assume HTTPS app API |
| TCP `3697` | Open; purpose not identified from available root probes | `CONFIRMED_ON_DEVICE` for open port; purpose `UNKNOWN` | No protocol claim |
| TCP `6000` | Open; root header/body probe produced no identifying response | `CONFIRMED_ON_DEVICE` for open port; purpose `UNKNOWN` | No protocol claim |
| TCP `7676` | UPnP descriptions `/smp_2_`, `/smp_3_`, `/smp_6_`, `/smp_7_`, `/smp_10_`, `/smp_11_`, `/smp_18_`, `/smp_19_`, `/smp_22_`, `/smp_25_`; SOAP control endpoints such as `/smp_12_`, `/smp_20_`, `/smp_23_`, `/smp_26_`; GET on control-only paths times out | `CONFIRMED_ON_DEVICE` | Host-side reads confirmed; widget-origin access `UNKNOWN` |
| TCP `9090` | `GET /BinaryBlob/1|2|3/...dat` returns `application/octet-stream` EPG/channel blobs | `CONFIRMED_ON_DEVICE` for host GET | No CORS/readability proof from a widget |
| TCP `55000` | Legacy Remote handshake reply decoded `ACCESS_GRANTED` | `CONFIRMED_ON_DEVICE` for handshake only | No `KEY_*` command was sent |
| TCP `55001` | Open, `tcpwrapped`; untouched | `CONFIRMED_ON_DEVICE` for open port; purpose `UNKNOWN` | Do not use it |
| UDP `1900` | SSDP M-SEARCH `ssdp:all`, MX 2 → 0 responses in 5 s | `CONFIRMED_ON_DEVICE` negative | Use direct port-7676 descriptions instead |

No ports beyond these eight TCP ports were found in the full connect scan. Nmap’s `UE55D7000` / `Bada 1.2` labels were false; live UPnP identity `UE32ES6307` is authoritative. Reverse DNS mismatch and earlier 401/200 inconsistencies on GET descriptions are preserved as unexplained, not as capability proofs.

### 24.2 UPnP / SOAP boundary

- `MainTVServer2` (`/smp_10_`) provides tuner/source/browser state; `/smp_11_` is its SCPD with 61 declared actions, while `GetAvailableActions` exposed 45 at capture time. Both counts are preserved; the live list is a state snapshot, not the static ceiling.
- `RemoteControlReceiver` (`/smp_2_`) and `MainTVServer2` both reported device ID `7XCJEJIY7FJ4U`. ProductCap differs by service description (`Browser,Y2012` on `/smp_10_`; `Resolution:1280X720,ImageZoom,ImageRotate,Y2012,IMPROVEAUTH` on `/smp_2_`), and both are recorded.
- MediaRenderer (`/smp_18_`) uses `/smp_19_`/`/smp_20_` for RenderingControl, `/smp_22_`/`/smp_23_` for ConnectionManager, and `/smp_25_`/`/smp_26_` for AVTransport. Host-side read actions succeeded; write/playback actions are declared only.
- CORS facts: `OPTIONS` with preflight timed out; a simple `Content-Type: text/plain` SOAP POST succeeded from the host and avoided preflight, but the response contained no `Access-Control-Allow-Origin`. Therefore no widget-origin read is confirmed. The widget-side result remains `UNKNOWN`, not `UNSUPPORTED`.
- `js/soap-read.js:1-10`, `:116-123`, `:302-351` creates no XHR at load; a real read requires `?read=1`, `#read`, or `#soap-read`, non-Mock Mode, and `runtime.control.isRealReadAllowed()===true`. Only `GetVolume`/`GetMute` are read actions; the provider is never registered with `ControlManager`, and write attempts return `WRITE_BLOCKED` (`js/runtime/real-renderingcontrol-provider.js:184-245`, `:490-513`). This is `CONFIRMED_IN_CODE`.
- `registerRealRenderingControlProvider()` additionally requires `enableDeviceSoapReadTest:true`; the diagnostic page does not call it. No new provider or network code was added in this pass.

### 24.3 DIAL boundary

- Earlier descriptor: app name `START Фильмы и сериалы 4К`, version `3.24903`. Current descriptor: app name `Svyatogor TV OS`, empty `version`, `<options allowStop="true"/>`, `<state>stopped</state>`, `<atom:link rel="run" href="run"/>`. This shows the DIAL descriptor reflects the currently running app state; neither value is a permanent device identity.
- `Application-URL` was `http://192.168.88.249:80/ws/app/`. `GET /ws/app/run` returned 404, so GET cannot reveal launch syntax. `HEAD /ws/app/` returning 404 while GET returns 200 is a server quirk; do not use HEAD for liveness.
- `POST /ws/app/run` is `BLOCKED` by task policy, not a measured server denial. No launch, stop, or app state transition was attempted through DIAL.
- The only confirmed external launch remains the in-widget `runSearchWidget("29_fullbrowser", "http://www.google.com")` call; it must not be generalized into a DIAL launch capability.

### 24.4 Blob endpoint and negative results

- `GetChannelListURL`, `GetScheduleListURL`, and `GetCurrentProgramInformationURL` returned `9090/BinaryBlob/...` URLs. `ChannelList.dat` was 23,564 bytes with 190 parsed channel records; `ScheduleList.dat` and `CurrentProgInfo.dat` were valid but empty XML at capture time. These are host-confirmed reads.
- No SSDP response, no extra ports, no usable TLS service, no identification of `3697`/`55001`, and no widget-side SOAP/XHR success were found. Negative results are preserved as limitations, not converted into absence claims beyond the tested scope.
- Web searches and attempted DIAL specification URLs in this pass produced no usable external reference; no forum claim or unreachable spec was used to upgrade a status.

### 24.5 Safe network boundary and open items

Safe now: display the confirmed port map, service identities, action counts, endpoint mapping, blob sizes, and CORS limitation as diagnostics. Keep the host-side SOAP/HTTP results clearly separated from widget-side capability. Do not call DIAL POST, SOAP `Set*`, Legacy commands, arbitrary URLs, or unauthenticated local services from the shell.

1. Can a widget-origin XHR read `7676` SOAP responses or `9090` blobs despite the host CORS observations? `UNKNOWN`.
2. What are `3697`, `55001`, `443`, and `6000` used for? `UNKNOWN` for all four.
3. Would `POST /ws/app/run` launch or stop an app on this firmware? `BLOCKED`; not measured.
4. Does the DIAL descriptor change while an app is running, and can it be used for passive state detection? Partially `CONFIRMED_ON_DEVICE`; full behavior `UNKNOWN`.
5. Does SSDP ever answer from this TV under a different host/network setup? `CONFIRMED_ON_DEVICE` negative only for the tested host.
6. Can the `9090` blobs be consumed inside a widget without a host companion service? `UNKNOWN`.

Direction 6 complete; the knowledge base was updated before starting the final conclusions.

## 25. Research Conclusions (2026-11-28)

### 25.1 Overall conclusion

UE32ES6307 is a real 2012 Orsay/Smart TV device with a reachable UPnP/SOAP stack, a real channel database, host-readable EPG endpoints, a MediaRenderer, a DIAL-style HTTP descriptor, and a confirmed in-widget external browser launch. It is **not** an open application platform: there is no documented 2012 widget inventory, no proven widget-origin SOAP/XHR path, no confirmed `webapis.tv.info` / `webapis.tv.window` call, no documented Bluetooth widget API, and no permission in this research to change TV state. The correct product boundary is a read-only, provenance-labelled shell plus carefully gated manual diagnostics—not a replacement Smart Hub and not a remote-control bridge.

All six directions were completed without contacting the TV in this pass, without state-changing commands, without Runtime/UI changes, without installing or synchronizing widgets, without editing `widgetlist.xml`, and without firmware/service-menu/system-file changes. Prior contradictions, negative results, dates, and status levels were preserved.

### 25.2 Capability matrix

| Capability | Best evidence | Status | Safe use now |
|---|---|---|---|
| Device identity, model, device ID, ProductCap strings | Live UPnP descriptions `/smp_2_`, `/smp_10_`, `/smp_18_` | `CONFIRMED_ON_DEVICE` | Show in System with source/capture time; do not infer panel resolution from ProductCap |
| Current source, 7-source inventory, volume/mute/picture values | Host SOAP `GetSourceList`, `GetCurrentExternalSource`, RenderingControl reads | `CONFIRMED_ON_DEVICE` | Show as snapshot; no controls in UI |
| Reversible source/volume/mute host writes | Restored tests in §17.3 | `CONFIRMED_ON_DEVICE` | Historical capability only; not a widget-control claim |
| Channel database (`ChannelList.dat`, 190 records) | Host GET on port 9090 | `CONFIRMED_ON_DEVICE` | Show parsed/captured facts; widget access `UNKNOWN` |
| EPG URL endpoints and empty schedule snapshot | Host SOAP + 9090 GETs | `CONFIRMED_ON_DEVICE` | Show endpoints/sizes; do not promise program data |
| `GetAllProgramInformationURL` clock prerequisite | `NOTOK_SetTimeFirst` for `AntennaMode=2` | `CONFIRMED_ON_DEVICE` negative | Requires user clock action before further read |
| PVR flag and declared recording/schedule actions | `SupportPVR=Yes`, `NumberOfRecord=1`, SCPD/live actions | `CONFIRMED_ON_DEVICE` for flag; `PRESENT_UNTESTED` for actions | Document constraints only; no record/delete/playback call |
| `webapis.tv.channel` read methods | Official PDFs; earlier `getCurrentChannel()` `ERROR`; target-build absence notes | `DOCUMENTED`; device success `UNKNOWN` / negative where recorded | Do not promote to live feature |
| MediaRenderer reads (volume, mute, picture, AVTransport, ConnectionManager, 285 sink formats) | Host SOAP on 7676 | `CONFIRMED_ON_DEVICE` | Show as diagnostics; widget access `UNKNOWN` |
| AVTransport/RenderingControl write/playback actions | Declared in SCPD/live list, not executed | `PRESENT_UNTESTED` | Excluded from shell |
| AllShare/DLNA discovery/browse | ASF 0.4/1.5 PDFs; manual | `DOCUMENTED` for respective model classes | Document only; no widget API confirmed |
| Built-in AllShare Play app | Generic 2012 e-Manual | `DOCUMENTED`; launch `UNKNOWN` | Information row only |
| CImageViewer JPEG display | Compatible 2011–2014 PDF; present file; no visual test | `DOCUMENTED` signatures; `PRESENT_UNTESTED` on TV | User-supervised demo only |
| `webapis.tv.info`, `webapis.tv.window` | Official PDFs, REA partial matches, no device success | `DOCUMENTED`; on-device `UNKNOWN` | Do not replace snapshot values with unverified reads |
| Common widget lifecycle | Official Widget Object PDF; code uses `sendReadyEvent` | `DOCUMENTED`; `CONFIRMED_IN_CODE` | Keep minimal, voluntary lifecycle calls |
| `runSearchWidget("29_fullbrowser", "http://www.google.com")` | User-confirmed physical launch and return | `CONFIRMED_ON_DEVICE` for exact call only | Keep behind explicit ENTER confirmation; never automatic |
| Installed-widget inventory / arbitrary launch | No documented 2012 API; current code reports `UNSUPPORTED` | `UNSUPPORTED` in Runtime; inventory `UNKNOWN` | Do not add guessed IDs |
| Bluetooth flag | `SupportBluetooth=Yes` | `CONFIRMED_ON_DEVICE` | Flag only; no pairing/audio/HID feature |
| Bluetooth widget API / peripheral behavior | No official API; manual class guidance; no pairing test | `UNSUPPORTED` as documented widget API; behavior `UNKNOWN` | Document as TV-menu feature only |
| DIAL descriptor | GET `/ws/app/` returned runtime-dependent descriptor | `CONFIRMED_ON_DEVICE` | Passive display only; no HEAD-based liveness |
| DIAL `POST /ws/app/run` | Not executed | `BLOCKED` by task policy | Do not implement/call without explicit authorization |
| Widget-origin SOAP/XHR to 7676/9090 | CORS/OPTIONS negatives; no readable widget response | `UNKNOWN` | Treat as unproven; require diagnostic confirmation |
| Ports 3697, 443, 6000, 55001 | Open in scan, no identified service | `CONFIRMED_ON_DEVICE` for open; purpose `UNKNOWN` | Do not probe or use further without approval |
| Runtime gates, Mock Mode, local apps, focus restoration | Source/code review + local QA | `CONFIRMED_IN_CODE` | Safe architectural basis; no real provider changes |

### 25.3 Prioritized valuable features

1. **Provenance-labelled System information panel (do now).** Use the captured identity, ProductCap strings, firmware snapshot, source list, and media diagnostics with explicit `source`, `capturedAt`, `confidence`, and `status`. This is the highest-value, lowest-risk feature because it is `CONFIRMED_ON_DEVICE` and requires no new API.
2. **Network/UPnP diagnostics panel (do now).** Show the eight-port map, service descriptions, 61 declared vs 45 live actions, SCPD/control endpoint pairs, 285 sink formats, SSDP negative, and CORS limitation. Label host-confirmed facts separately from widget `UNKNOWN`.
3. **Channel inventory browser (host companion / captured snapshot).** The 190-record channel list is real and valuable. Keep it read-only; either show the captured parsed facts or let a separately approved host service expose them. Do not claim widget-side 9090 access.
4. **EPG viewer with clock prerequisite (host companion + user setup).** After the user confirms the TV clock, a read-only `GetAllProgramInformationURL`/`GetDetailProgramInformation` companion could fill schedules. Current schedule/current-program files were empty, so do not promise populated data.
5. **CImageViewer JPEG demo (user-supervised).** The API is officially compatible with 2012 and JPEG-only. It needs a deliberate source switch to Media and source restore by the user; visual output on this TV is still `PRESENT_UNTESTED`.
6. **Confirmed Full Browser launch (manual only).** The exact `runSearchWidget` call is useful but state-changing. Keep the existing second-confirmation gate and never expand to other IDs without evidence.
7. **Bluetooth peripheral guidance (documentation only).** Explain Device Manager, Bluetooth keyboard, and SoundShare as TV-menu features; do not add pairing or audio-routing code.
8. **PVR information only.** Display `SupportPVR=Yes`, `NumberOfRecord=1`, and the e-Manual constraints. Do not implement record, delete, playback, or schedule control.
9. **Do not implement:** DIAL POST, arbitrary app launch, widget inventory guessing, SOAP `Set*`, Legacy `KEY_*`, `3697`/`55001` probing, firmware/service-menu actions, or unverified `webapis.tv.window`/`tv.info` substitutions.

Priority order: **P0** System + Network diagnostics; **P1** channel inventory and EPG via host companion; **P2** CImageViewer demo and confirmed browser launch under explicit confirmation; **P3** Bluetooth/PVR documentation; **Excluded** all state-changing or unverified platform-control features.

### 25.4 Experiments requiring user participation at the TV

These are not performed by the assistant. Each needs the user physically at the TV and explicit consent, especially the state-changing ones.

| # | Experiment | User action / required consent | Expected observation | Status before test |
|---|---|---|---|---|
| 1 | Widget-origin SOAP read | Open the existing read-opt-in diagnostic page (`?read=1` / `#read`) and press ENTER on a read card; do not enable writes | Whether XHR succeeds, times out, returns 401/403, or is blocked by CORS | Widget access `UNKNOWN`; CORS negatives `CONFIRMED_ON_DEVICE` |
| 2 | Widget-origin 9090 blob read | From a user-approved diagnostic page, attempt a read-only GET to `ChannelList.dat` | Response body/headers or error; no write occurs | `UNKNOWN` |
| 3 | `webapis.tv.info` probe | Run a read-only probe for `getModel`, `getFirmware`, `getEpochTime`, `getTimeZone` | Real values vs method absent/throw | `DOCUMENTED`; on-device `UNKNOWN` |
| 4 | `webapis.tv.window` read probe | Run read-only `getSource(0)` and `getAvailableWindow(success,error)` | Returned source object/window IDs or errors | `DOCUMENTED`; on-device `UNKNOWN` |
| 5 | Source-switch + restore test **state-changing** | Explicitly authorize, record current source, switch to Media with `setSource(0,43)` or accepted form, then restore | Which signature works; whether focus/visual state returns | `UNKNOWN`; source currently observed `TV/0` |
| 6 | `webapis.tv.channel` read probe | Run read-only `getChannelList`, `getProgramList`, `getCurrentProgram` | Success vs absent/error; do not call `tune*` | `DOCUMENTED`; device success `UNKNOWN` |
| 7 | Clock prerequisite | User sets the TV clock through normal UI, then permission for a read-only `GetAllProgramInformationURL(AntennaMode=2, Channel=current)` | Whether `NOTOK_SetTimeFirst` changes to data | Prerequisite `CONFIRMED_ON_DEVICE`; mechanism `UNKNOWN` |
| 8 | CImageViewer visual test **state-changing source step** | User switches source to Media, enters the prepared local JPEG URL/arguments, observes display, then restores source | JPEG renders or fails; exact argument behavior | `PRESENT_UNTESTED` |
| 9 | Full Browser launch **state-changing** | Use the existing diagnostic ENTER + second confirmation for `29_fullbrowser` only | Browser opens/closes and control returns | Exact call `CONFIRMED_ON_DEVICE`; return contract `UNKNOWN` |
| 10 | DIAL launch/stop **state-changing** | Explicitly authorize `POST /ws/app/run` or stop; accept app state change | Whether launch/stop is accepted | `BLOCKED` by policy, not measured |
| 11 | Bluetooth keyboard | Pair a Bluetooth keyboard through Device Manager, then observe DOM key events in the shell | Key names/codes match or not | Flag `CONFIRMED_ON_DEVICE`; behavior `UNKNOWN` |
| 12 | SoundShare audio | User connects a Samsung Bluetooth audio device via TV menu | Whether audio routes and state is observable | `DOCUMENTED` for class; `UNKNOWN` here |
| 13 | MBR read-only check | Run `GetMBRDeviceList` / re-run `GetMBRDongleStatus` from a host tool; no `SendMBRIRKey` | Whether any device appears; clarify MBR meaning | Dongle `NOT_CONNECTED`; device list `PRESENT_UNTESTED` |
| 14 | Physical remote focus check | Navigate the five-card Home, each section, and each tool with the real remote | Focus ring and `?from=` return reliability | `CONFIRMED_IN_CODE`; device `UNKNOWN` |
| 15 | Installed-widget inventory | User inspects Smart Hub/WidgetMgr directly if willing; no shell call invented | Actual list vs community IDs | `UNKNOWN`; Runtime `UNSUPPORTED` |

### 25.5 Final operating rule

Keep the current Runtime/UI unchanged for this research pass. Never replace a labelled snapshot with an unverified live value. Never add an API, app ID, endpoint, or peripheral capability without a matching status above. Continue only with read-only observation or with an explicitly authorized, user-supervised TV experiment; stop after this knowledge-base update.

## 26. Applications Launcher Implementation (2026-11-28)

### 26.1 Discovery conclusion

No reliable installed-app inventory was discovered for UE32ES6307 / `T-MST10PDEUC-2007.0`. This section does not supersede the earlier negative results; it turns them into an explicit product boundary.

Checked sources and methods:

| Source / method | Result | Status |
|---|---|---|
| `Common.API.Widget` lifecycle methods from official `Widget Object.pdf` | `sendReadyEvent`, `sendExitEvent`, `sendReturnEvent`, `blockNavigation`, `putInnerHTML` are documented; the PDF does not list cross-widget launch or inventory methods | `DOCUMENTED`; firmware inventory capability `UNKNOWN` |
| `runSearchWidget(appId, extraInfo)` | Exact call `new Common.API.Widget().runSearchWidget("29_fullbrowser", "http://www.google.com")` was physically confirmed earlier, including return to Svyatogor after the browser closed | `CONFIRMED_ON_DEVICE` for that exact call only |
| `getSearchWidgetListPath()` | Community report points to an empty/unusable `searchWidgetList.xml`; no official documentation and no confirmed device result | `UNKNOWN`; not usable as inventory |
| `getChannelWidgetListPath()` | No confirmed public documentation or device result for this firmware | `UNKNOWN`; not usable as inventory |
| `widgetlist.xml` | Stale deployment manifest pointing at `Svyatogor_1_10_3_imageviewer_Europe_20261128.zip`; not an installed-app list | Rejected as evidence; not edited |
| `js/runtime/system-apps-provider.js` community IDs (`36_allshare`, `111299001912`) | Published diagnostics only; no confirmed installation or launch on this TV | `UNVERIFIED`; kept non-launchable |
| Research artifacts and saved REA evidence | No documented read-only Orsay 2012 widget inventory API found | `UNSUPPORTED` in Runtime |

The launcher therefore shows one real, device-confirmed external application and a plain status note explaining that the full installed list is unavailable. No unverified app is rendered as a card.

### 26.2 Implemented launcher architecture

- `js/runtime/external-apps-provider.js` now exposes complete application records with `id`, `name`, `description`, `appId`, `launchable`, `confirmedOnDevice`, `launchMethod`, `status` and `source`. `getApplications()` returns device-confirmed records; `getLaunchables()` additionally requires `launchable === true`. `getAvailability()` checks Mock Mode, scenario confirmation, `Common.API.Widget` and the `runSearchWidget` method without calling it. `launch()` blocks unknown, unconfirmed, non-Mock-confirmed and missing-method cases before any state-changing call.
- `js/runtime/apps-manager.js` remains an honest read-only facade. Its new `getConfirmedApplications()` and `getDiscoveryStatus()` read the provider but keep `getCatalog()` and `launch()` as `UNSUPPORTED` for arbitrary widgets.
- `js/sections.js` builds Applications cards from those records. External TV apps use `.app-launchable` and show `ENTER · ЗАПУСК`; internal Svyatogor screens use `.app-internal` and show `ENTER · ОТКРЫТЬ`; unconfirmed/unavailable states have separate styling. The discovery note is a status message, not an application card.
- The existing single Runtime Input Manager, `Sections`, `ExternalAppsProvider`, Application Runtime and `SvyatogorNavigation` are reused. No iframe, second input handler, npm dependency, modern JavaScript syntax, automatic launch or real API call in Mock Mode was added.
- No widget installation/sync, `widgetlist.xml` edit, firmware/system change, DIAL `POST /ws/app/run`, Legacy Remote TCP command, SOAP `Set*`, undocumented SEF `Open()`/`Execute()` or TV source change was performed.

### 26.3 Confirmed and unconfirmed App IDs

- Confirmed launchable: `29_fullbrowser` with `extraInfo` `http://www.google.com`, `appId` status `CONFIRMED_ON_DEVICE`, launch path `new Common.API.Widget()["runSearchWidget"](appId, extraInfo)`.
- Unconfirmed and not shown as installed or launchable: `36_allshare`, `111299001912`, and any ID derived from community lists or `widgetlist.xml`.
- Method presence beyond the confirmed browser call remains unconfirmed; the method is detected read-only and the exact call is made only after one deliberate ENTER on the confirmed card.

### 26.4 Local test results (not physical TV verification)

| Check | Result |
|---|---|
| `node --check` on `apps-manager.js`, `external-apps-provider.js`, `sections.js` | Passed |
| ES5 syntax scan of changed runtime JS | No `let`, `const`, arrow function, `class` declaration or `Promise` |
| `tests/audit/external-apps-audit.js` | 18/18 passed, including metadata fields, only-confirmed exposure, unconfirmed blocking, Mock Mode blocking and exact launch arguments |
| `tests/audit/apps-manager-audit.js` | 12/12 passed; catalog and arbitrary launch remain `UNSUPPORTED` |
| `tests/visual-qa/external-launch-qa.js launcher-20261128` | 0 failures, 0 console errors, 0 page errors |
| Arrow focus | DOWN moves to internal card, UP returns to external card, exactly one focused card |
| ENTER | One deliberate ENTER calls the stub once with `29_fullbrowser` / `http://www.google.com`; no launch occurred on page load |
| Missing `Common.API.Widget` / missing method | Status shows `НЕДОСТУПНО · МЕТОДА НЕТ`; ENTER reports `МЕТОД ЗАПУСКА НЕДОСТУПЕН`; call count stays 0 |
| Mock Mode | Status shows `ПРОВЕРКА · ЗАПУСК ЗАБЛОКИРОВАН`; repeated ENTER never touches the Widget API |
| RETURN after simulated external app | Restores `index.html?section=applications` with Applications highlighted at Home index 1 |
| Build | `Widget/Svyatogor_1_10_6_applications_launcher_Europe_20261128.zip` created by `build-zip.sh`; archive contains all changed files and excludes `build-zip.sh`, `Widget/` and `widgetlist.xml` |

These are local, isolated checks with stubs or Mock Mode. They do not prove behavior on the physical television.

### 26.5 Physical checks still required from the user

1. Install the built ZIP through the TV's normal widget mechanism; the assistant did not install or sync anything.
2. Open Svyatogor → Applications and confirm only the Samsung Full Browser card is shown as a TV app launchable with ENTER, while Svyatogor sections are visibly separate.
3. Use the remote arrows to move focus between cards and confirm exactly one card is highlighted.
4. Press ENTER on Samsung Full Browser and confirm Google opens; then close the browser and confirm control returns to the Applications screen.
5. Press RETURN and confirm Home opens with Applications highlighted; open other sections to confirm the usual navigation still works.
6. Confirm that no application launches merely by opening Applications.
7. Report any observed difference in method presence, launch behavior or return behavior; do not generalize the confirmed call to other app IDs without a separate physical test.

## 27. Deep Reverse Engineering: Orsay Widget Manager & Application Inventory (2026-11-28)

This section records the continued investigation of how Orsay stores, registers, discovers, identifies and launches widgets, and what can honestly be shown as an installed-application inventory. It preserves §1–§26 and does not change any conclusion that was already device-confirmed.

Status labels used below are limited to `CONFIRMED_ON_DEVICE`, `CONFIRMED_IN_CODE`, `DOCUMENTED_MST10`, `DOCUMENTED_OTHER_PLATFORM`, `PRESENT_UNTESTED`, `INFERRED`, `UNSUPPORTED` and `UNKNOWN`. A pending physical check is written as `PRESENT_UNTESTED` with an explicit `PENDING_USER_TEST` note; it is never promoted to confirmed. Every entry states source, exact path/API/endpoint, platform/version, verification method, limitations and the next confirmation method.

### 27.A WidgetMgr internals

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| A1. The saved boot trace shows a real native widget stack: WidgetEngine starts, then WidgetService creates and activates AppManager / Widget Manager. This is a live observed log, not a mock. | `/tmp/opencode/uart.txt:2597` `CWSWidgetEngineInterface::m_StartWidgetEngine()`; `:2972` `t_CreateWidgetManager()`; `:3092–3093` `setApplicationIDInfo` / `CWEWidget::onTaskCreate` with `widgetID: /mtd_down/widgets/manager/10140000000`; `:3111` `WebPageProxy::loadURL` for `file://localhost/mtd_down/widgets/manager/10140000000/index.html.spm`; `:3130` `Completed to create AppManager`; `:3169` `Completed to active AppManager`. Device identity: `:1234` `T-MST14DEUC-2600.4`, `:2508–2509` `UE50H6400`, `:3392` user agent `SmartTV+2013 ... T-MST14DEUC-2600.4 (Samsung, UE50H6400, Wired)`. | UE50H6400, T-MST14DEUC-2600.4, model code `14_X14_BT`, boot captured 2015-02-09. | `DOCUMENTED_OTHER_PLATFORM` | Direct reading of the saved 32,241-line UART capture; no TV contact. | This is a 2014 MST14 set, not the 2012/MST10 UE32ES6307. It proves the mechanism exists on that other platform only. It must not be used as proof of an installed app or a callable API on the user’s TV. | On UE32ES6307, use only the grouped read-only diagnostic page to report whether `10140000000` or any manager widget object is visible through public widget APIs; do not open, execute or inject into it. |
| A2. On that MST14 set, `WidgetListManager` loads a widget list from `info.xml` at startup, then takes a list from WidgetEngine shared memory, reports an installed-widget count, and persists the list back to `info.xml`. | `/tmp/opencode/uart.txt:2608` `SetWidgetBaseInfoList()` → `Set widgetList from info.xml`; `:3170` `Set widgetList from widgetengine`; `:3171` `m_GetWidgetCountFromSharedMem()` → `pSharedMemory->iInstalledWidgetCount=31`; `:3204`, `:5962`, `:6543`, `:6551` `m_SaveBaseWidgetListToFile()` → `Saved widgetlist to info.xml`. | Same UE50H6400 / T-MST14 boot trace. | `DOCUMENTED_OTHER_PLATFORM` | Direct log reading and line correlation with `WidgetListManager` function names. | The log does **not** print the full filesystem path of `info.xml`; `/mtd_down/common/WidgetMgr/info.xml` is a hypothesis only, not a confirmed path. The `31` count belongs to that TV at that boot. | Do not guess or edit any `info.xml`. First determine read-only whether the target exposes any path method or safe File API access; if not, keep inventory unavailable. |
| A3. The MST14 default app list was built from the engine widget list and contained `29_fullbrowser` and `20142100002`; the engine list was 29 entries while shared memory reported 31 installed widgets. | `/tmp/opencode/uart.txt:3178–3185`: `SetDefaultWidgetInfoList()`, `Found [29_fullbrowser] widget info from WidgetList`, `[29_fullbrowser] Widget item has been added to DefaultAppList`, `[m_WidgetBaseInfoList->Size=29]`, `Found [20142100002] ...`. | Same UE50H6400 / T-MST14 boot trace. | `DOCUMENTED_OTHER_PLATFORM` for the list itself. The `29_fullbrowser` browser launch on UE32ES6307 remains separately `CONFIRMED_ON_DEVICE` from the earlier Google test. | Direct log reading. | A default list on another platform is not an installed-app inventory for UE32ES6307. It does not prove that any specific ID except the already-confirmed browser ID is installed or launchable here. | Keep only `29_fullbrowser` as a confirmed launch candidate; do not add `20142100002`, `36_allshare`, `111299001912`, or any MST14 ID as launchable without a deliberate, separately approved physical test. |
| A4. The manager widget is a real web widget with JavaScript-side methods and events such as `NormalMode.requestMiniHub()`, `requestMiniHubIcons()`, `receiveMyAppsList()`, `requestPreInstallList()`, `requestShowList()`, `requestSync()`, `WMInstaller.putWidgetList()`, `WMCoreStarter.onLoad()`, and XML events such as `EVENT_TO_UPDATE_INFO_ONLY` and `EVENT_TO_INSTALL_END`. | `/tmp/opencode/uart.txt:3088` widget `10140000000 [Widget Manager]`; `:3287` `window.onWidgetDataEvent`; `:3374`/`:3830` `WMCoreStarter.onLoad()`; `:5877–5879` `NormalMode.requestMiniHub()`, `requestMiniHubIcons()`, `requestMyAppsList()`; `:5948–5957` `receiveMyAppsList()` with `<list><UpdateInfo><widget id=...>`; `:5958`, `:5993–6003` other `NormalMode.*` methods; `:6581` `WMInstaller.putWidgetList()`; `:6517` `EVENT_TO_INSTALL_END` XML. | Same UE50H6400 / T-MST14 boot trace. | `DOCUMENTED_OTHER_PLATFORM` | Direct log reading of `Widget Alert(1)][Widget Manager]` lines. | These methods belong to Samsung’s internal manager widget and are observed in its own console output. There is no evidence here that a third-party 2012 Orsay widget can call them, and they are not part of the documented MST10 `Common.API.Widget` surface. | Search the MST10 SDK text in B/E for any public bridge. Unless one is documented, treat these names as forensic evidence only and keep them out of launcher code. |
| A5. The manager’s list/event XML carries app identifiers and names, and the Minihub/most-used caches also use numeric widget IDs. | `/tmp/opencode/uart.txt:5950–5955` `<widget id="111399001900" removable="true">` and `<widget id="20142100002" removable="true">`; `:6517` `<widget id='111399001900' name='Ruutu'><premiumGame>false</premiumGame>`; `:2621–2633` `m_SetDefaultMinihubItemToList()` IDs including `111299001912`; `:1836–1883` `/mtd_rwarea/MostUsedDir/all_content_cache_<id>` files. | Same UE50H6400 / T-MST14 boot trace. | `DOCUMENTED_OTHER_PLATFORM` | Direct log reading. | The IDs and app names are specific to that other TV/account/region. `111299001912` appears in an MST14 Minihub cache, not as proof of installation or launch capability on UE32ES6307. | Do not treat these IDs as installed on the user’s set. If the user ever wants a test, expose them only as separate `PENDING_USER_TEST` diagnostics with ENTER-only gates and no automatic ID probing. |
| A6. No publicly callable MST10 API into `WidgetListManager` was identified in Direction A. | Searched the project documents/code and saved research text for `WidgetMgr`, `WidgetManager`, `WidgetListManager`, `widgetlist.xml`, `searchWidgetList`, `channelWidgetList`, `runSearchWidget`, `/mtd_down/`, `/mtd_rwcommon/`; relevant findings were only the project’s own honest facade (`tv/shell/orsay/js/runtime/apps-manager.js:3–12`) and the MST14 log above. | Orsay 2012 / MST10 target vs MST14 artifact. | `UNKNOWN` | Keyword sweep plus manual review of matched lines; not a proof of global absence. | The SDK corpus has not yet been exhausted in this section; B and E continue that work. A missing match in saved artifacts is not proof that firmware lacks a mechanism. | Finish B/E; if no documented API or safe read path exists, keep the catalog status `UNSUPPORTED` and show only the confirmed browser card. |

Direction A conclusion: the architecture is real and native-manager-driven on the documented other platform, but it gives **no** new installed-app inventory or launch authorization for UE32ES6307. The only device-confirmation remains the exact `runSearchWidget("29_fullbrowser", "http://www.google.com")` call from §4.1/§26. `widgetlist.xml` remains a stale deployment manifest and was not changed.

### 27.B Local file access from widgets

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| B1. A documented legacy `FileSystem` object provides text-only file reading/writing; binary files are not supported. | `/tmp/opencode/legacy-api/api-references/file/File API.pdf` p.1 and `Filesystem.pdf` p.1: `new FileSystem();` / “Reading and writing texts are available. Binary format file is not supported.” Mirrored at `/tmp/opencode/legacy/text/api/api-references/file/Filesystem.txt:9–19`. | SDK 2.5/3.5/4.5/5.0/5.1; 2010–2014 models, including 2012 MST10. | `DOCUMENTED_MST10` | `pdftotext -layout` plus text mirror. | Documentation compatibility is not device presence; no UE32 probe result exists. | ENTER-gated presence-only probe: `typeof new FileSystem()` and method types; no file content read automatically. |
| B2. `openFile(filePath, mode)` is read-only and limited to files in the current widget’s installation directory; example `$WIDGET/testFile.data`. | `/tmp/opencode/legacy-api/api-references/file/openFile.pdf` p.1: `r : Open a file for reading. The file must exist. Only r mode is available.`; `openFile() is only able to 'read' files in directory where an application is installed.` Mirror `/tmp/opencode/legacy/text/api/api-references/file/openFile.txt:11–27`. | Same 2010–2014 Legacy SDK set. | `DOCUMENTED_MST10` | PDF text + mirror. | Cannot read another widget’s install directory and cannot enumerate candidates. | ENTER-gated probe of `typeof fileSystemObj.openFile`; only then read a known file inside this widget, never a guessed system path. |
| B3. `openCommonFile(filePath, mode)` accesses a shared common area and requires directories named with `curWidget.id`. | `/tmp/opencode/legacy-api/api-references/file/openCommonFile.pdf` p.1: `fileSystemObj.openCommonFile(filePath, mode);`, modes `r,w,a,r+,w+,a+`; “It is required to create directories using application ID via curWidget.id.” Mirror `/tmp/opencode/legacy/text/api/api-references/file/openCommonFile.txt:11–34`. | Same Legacy SDK set. | `DOCUMENTED_MST10` | PDF text + mirror. | Shared area, not arbitrary filesystem access. Write-capable modes exist; they are not used in read-only diagnostics. | Presence-only probe. If ever reading, use own `curWidget.id` and `r` only; no system-area path guessing. |
| B4. `fileObj.readAll()` and `fileObj.readLine()` read whole lines/content from an already-open file object. | `/tmp/opencode/legacy-api/api-references/file/readAll.pdf` p.1; `readLine.pdf` p.1; mirrors `/tmp/opencode/legacy/text/api/api-references/file/readAll.txt:11–16`, `readLine.txt:11–16`. | Same Legacy SDK set. | `DOCUMENTED_MST10` | PDF text + mirrors. | Operate only on an already-open file; no directory enumeration. | Combine with B2 presence check only; no automatic page-load file read. |
| B5. `readDir(directoryPath)` is documented as USB-only, not a general directory walker. | `/tmp/opencode/legacy-api/api-references/file/readDir.pdf` p.1: “Works only for USB directory”; example `var usbPath = '$USB_DIR' + usb_mount_path;`. Mirror `/tmp/opencode/legacy/text/api/api-references/file/readDir.txt:11–31`. | Same Legacy SDK set; storage plugin guide not present in archive. | `DOCUMENTED_MST10` for USB-only behavior; `UNSUPPORTED` as widget/system enumeration | PDF text + mirror. | Depends on a separate Storage plugin mount path; the PDF’s `ctime`/no-argument note is inconsistent. It cannot list widget installation directories. | Only test with an actually mounted USB and documented mount-path API; otherwise keep it out of inventory diagnostics. |
| B6. Common-area helpers constrain paths to `curWidget.id`; `isValidCommonPath()` returns `0` failed, `1` valid, `2` invalid. | `/tmp/opencode/legacy-api/api-references/file/createCommonDir.pdf` p.1; `isValidCommonPath.pdf` p.1; mirrors `/tmp/opencode/legacy/text/api/api-references/file/createCommonDir.txt:11–21`, `isValidCommonPath.txt:11–27`. | Same Legacy SDK set. | `DOCUMENTED_MST10` | PDF text + mirrors. | The PDF example `if (!bValid)` is wrong for return code `2`; use `=== 1`. No recursive walk is documented. | If used, numeric-validated read-only check only; no automatic calls. |
| B7. Official documented path prefixes are `$WIDGET` and `$USB_DIR`, not `file://localhost/...`. | `CImageViewer Module.pdf` p.3: `$WIDGET` = application directory, `$USB_DIR` = USB; `openFile.pdf` p.1 example `'$WIDGET' + '/testFile.data'`. Only newer-platform `file://` examples exist: `/tmp/opencode/legacy-api/api-references/all-share/asf-1.5/item.pdf` p.3 `file://Videos/clip.mp4`; `PRINTER.pdf` p.2 `deviceapis.printer.runFilePrinting('file://image/testImage.jpeg')`. | Legacy 2010–2014 vs ASF 1.5/2013–2014 and printer docs. | `DOCUMENTED_MST10` for `$WIDGET`/`$USB_DIR`; `DOCUMENTED_OTHER_PLATFORM` for `file://` media examples | PDF text and all-PDF keyword sweep. | `file://localhost/mtd_down/...` appears only in community/MST14 evidence, not in official Legacy PDFs. | Do not pass `file://localhost/...` to legacy File API as if documented; probe only documented prefixes. |
| B8. `sf.core.readFile(path)` can read one exact relative path, but MST10 applicability is not established. | `/tmp/opencode/legacy-api/api-references/application/framework/SF.CORE.pdf` p.4: `var json = sf.core.readFile('app.json');`; mirror `/tmp/opencode/legacy/text/api/api-references/application/framework/SF.CORE.txt:214–233`. | Apps Framework 2.0 loader; PDF says unsupported since 2015, no explicit 2012 line. | `INFERRED` | PDF page extraction. | Read-by-known-path, not enumeration; loader presence on UE32 unverified. | ENTER-gated presence check `typeof sf.core.readFile`; only then read a file inside this widget. |
| B9. Newer `webapis.filesystem.resolve()` and `deviceapis.filesystem.file` APIs are not confirmed MST10 file access and contain no directory enumeration. | `/tmp/opencode/legacy-api/api-references/application/tv-control/FILESYSTEM.pdf` p.1: `webapis.filesystem.resolve(location, onsuccess, onerror, mode)`, virtual paths only; `/tmp/opencode/legacy/text/api/api-references/application/tv-control/FILESYSTEM.FILE.txt:21–26,34–36,56,105,148,188,207`: `createDirectory`, `deleteDirectory`, `copyTo`, `moveTo`, `createFile`, `deleteFile`, paths “under the current directory”. `docs/architecture/orsay-api-matrix.md:98–103`. | 2014 WebAPI/deviceapis generation; MST10 2012 unconfirmed. | `DOCUMENTED_OTHER_PLATFORM`; `PRESENT_UNTESTED` on MST10 | PDF/text review and API matrix cross-check. | No valid-root list beyond `images`; async callbacks; no `listFiles`/`readEntries`/`FileReader` hits in the extracted corpus. State-changing methods are not used. | Presence-only reporting; no calls in read-only diagnostics. |
| B10. CAPH exposes a `FileSystem` plugin name and lifecycle/store widget methods, but no usable file contract or inventory. | `/tmp/opencode/legacy-api/api-references/caph/device-info/CAPH.PLATFORM.DTV.DEVICE.pdf` p.3 list includes `'Storage'`, `'FileSystem'`; `/tmp/opencode/legacy-api/api-references/caph/widget-engine/CAPH.PLATFORM.DTV.WIDGET.pdf` p.1 methods `jumpToSamsungApps`, `setExit`, `setReady`; mirrors under `/tmp/opencode/legacy/text/api/api-references/caph/`. | CAPH/newer platform, no explicit 2012 MST10 compatibility. | `DOCUMENTED_OTHER_PLATFORM` | PDF text. | Only a plugin name; no API contract. CAPH not confirmed on UE32. | Presence-only if CAPH is ever loaded; otherwise exclude. |
| B11. Exhaustive sweep of 300+ official Legacy PDFs found no documented widget inventory or launch-by-file method. | `pdftotext -layout` + `grep` over all PDFs under `/tmp/opencode/legacy-api/api-references`: 0 hits for `getSearchWidgetListPath`, `getChannelWidgetListPath`, `WidgetListManager`, `WidgetMgr`, `runSearchWidget`, `widgetlist.xml`, `info.xml`, `/mtd_down`, `/mtd_rwcommon`, `localhost` (except newer `file://` media examples noted in B7). Also `Common.API.Widget.pdf` p.1–3 and `Plugin Objects.pdf` p.1–2 list no such method. | Legacy SDK 2.5–5.1, 2010–2014. | `DOCUMENTED_MST10` for documented method lists; `UNKNOWN` for undocumented firmware members | Full-corpus PDF sweep. | Absence from official docs is not proof of firmware absence; the working browser call is itself undocumented. | Read-only method-presence report from the grouped diagnostics page; keep inventory `UNSUPPORTED` until a real device result appears. |
| B12. The current local file reader is TV-info/channel telemetry, not a filesystem reader; local catalog remains explicitly `UNSUPPORTED`. | `tv/shell/orsay/js/runtime/native-read-provider.js:14–20,142–156,350–362,368–391`; `tv/shell/orsay/native-read.html:9–11,47`; `tv/shell/orsay/js/runtime/apps-manager.js:18,91–100,125–142`; `docs/architecture/orsay-runtime.md:777–781`. | Current local ES5 Runtime. | `CONFIRMED_IN_CODE` | Direct file read. | Code presence is not device confirmation. No `FileSystem`, `openFile`, `readDir`, `sf.core.readFile`, CAPH plugin or widget-list API is implemented in the current UI. | Add only the ENTER-gated capability probes described here; never label code presence as TV support. |
| B13. Local XHR GET of a returned widget-list path exists but has no device result. | `tv/shell/orsay/js/runtime/external-apps-provider.js:256–351` (`readWidgetList(path, mockMode, callback)`; `xhr.open("GET", path, true);`; accepts status `0` or `200`; regex `/<widget\b[^>]*\bid\s*=\s*["']([^"']+)["']/gi`; max 5 ids). | Current local ES5 Runtime; path source is community/MST14 evidence. | `CONFIRMED_IN_CODE`; device result `UNKNOWN` | Code review and §27.F F1. | Requires a path from undocumented methods; QA XML is a stub. | Two-step ENTER diagnostic: first path probe, then a separate bounded escaped preview only if a path is returned. |

Direction B conclusion: MST10 widgets have documented read-by-known-path APIs (`openFile`, `openCommonFile`, `sf.core.readFile`) and USB-only `readDir`, but **no documented API can enumerate installed widgets or read a WidgetMgr manifest**. `file://localhost/mtd_down/...` is not a documented legacy prefix. Local file access therefore cannot produce an honest installed-app inventory on UE32ES6307; status remains `UNSUPPORTED`/`UNKNOWN` until a user-run, ENTER-gated, read-only probe yields a real device result.

### 27.C Smart Hub / native system components

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| C1. The target’s widget viewport is `960×540` with `devicePixelRatio=1`; the physical LCD panel resolution remains unknown. | KB §1 line 65; project device records. | UE32ES6307 / MST10 target. | `CONFIRMED_ON_DEVICE` | Existing physical device record. | It does not reveal browser process geometry, installed widgets or panel EDID. | If needed, capture viewport plus panel/service-menu information manually; do not infer panel resolution from CSS. |
| C2. The MST14 boot log is firmly identified as UE50H6400 / `T-MST14DEUC-2600.4`, not the UE32ES6307 target. | `/tmp/opencode/uart.txt:15` `Onboot X14H Main (Mar 10 2014 - 15:55:35)`; `:1234` `T-MST14DEUC-2600.4`; `:1746` `ModelCode:[14_X14_BT]`; `:2508–2509` `GetProductCode ... UE50H6400`; `:3392` user agent `SmartTV/T-MST14DEUC-2600.4 (Samsung, UE50H6400, Wired)`. | UE50H6400, 2014 image, 2015 boot capture. | `DOCUMENTED_OTHER_PLATFORM` | Saved UART log and HTML mirror cross-check (`/tmp/opencode/orsay-research/smarthub-debug.txt:3355` ↔ `uart.txt:3171`). | Different SoC/generation and model; cannot be promoted to MST10. The target firmware string `T-MST10PDEUC-2007.0` is user-provided, not independently confirmed in this pass. | Obtain UE32ES6307 read-only debug output if the user can provide it; otherwise keep all MST14 specifics out of target claims. |
| C3. MST14 shows a manager/normal widget filesystem layout, but no matching UE32 path was confirmed. | `/tmp/opencode/uart.txt:2409` mount `manager.img` → `/mtd_down/widgets/manager/10140000000`; `:3093` `MANAGER_WIDGET path`; `:3094` `WIDGET path : /mtd_down/widgets/normal`; `:2053` `/mtd_down/widgets/user/` missing; `:2100` `/mtd_down/widgets/usb/` missing; `:3111` manager `file://localhost/mtd_down/widgets/manager/10140000000/index.html.spm`; `:4243` normal widget `index.html?...`. | Same MST14 image. | `DOCUMENTED_OTHER_PLATFORM` | Direct log reading. | IDs and paths are image-specific; these are not UE32 paths. | Only read-only path/service inventory on UE32 if available; never open/execute manager widgets. |
| C4. MST14 WidgetEngine/WidgetService start before the manager UI, then AppManager is created, activated and synchronized. WebAppProxy handles widget-service run-on-load/state. | `uart.txt:2597` `Success StartWidgetEngine`; `:2723` WidgetEngine ready; `:2972` `Start to create AppManager`; `:3130` completed; `:3131` start active; `:3169` completed; `:3836` `RECEIVE_APPMANAGER_CREATED`; `:3859` sync to AppManager; `:3853–3854` `MESSAGE_WEBAPPPROXY_LAUNCHER_RUNONLOAD`; `:3865` `samsung.service.widgetservice` / `101400000099`; `:3958` `RunOnLoad()`; `:4071–4074` `WebAppProxyNormal::t_Create()` / `CWidgetManager::GetWidgetPreNeedInfo()`; `:5344–5352` status callback `95` with `systemApp`/`ready`. | Same MST14 image. | `DOCUMENTED_OTHER_PLATFORM` | Direct log reading. | This is lifecycle/sync only; it does not reveal a public third-party launch or inventory endpoint. The log upload URL `https://lcprd2.samsungcloudsolution.net/openapi/log/widget` (`:3902–3906`) is telemetry, not inventory. | Capture equivalent AppManager/WebAppProxy events on UE32 from preserved logs only; no active probing. |
| C5. MST14 manager widget logs expose internal JS handlers for full-browser config, Minihub, app list, preinstall list, sync, show list and widget installation. | `uart.txt:3157` `window.onActivate`; `:3287` `window.onWidgetDataEvent`; `:3374`/`:3830` `WMCoreStarter.onLoad()`; `:5529` `WMCore.startNormalMode()`; `:5539` `NormalMode.requestFullBrowserConfig()`; `:5876` `receiveFullBrowserConfig()`; `:5877–5879` `requestMiniHub`, `requestMiniHubIcons`, `requestMyAppsList`; `:5948` `receiveMyAppsList`; `:5958–6003` `requestPreInstallList`, `receivePreInstallList`, `requestScreenShotsImg`, `requestDownloadInstallIcons`, `requestSync`, `requestShowList`; `:6581` `WMInstaller.putWidgetList()`; `:5711`/`:5754` `curWidget.onWidgetEvent`; `:7515`/`:7546` `onWidgetDestroy`; `:5343–5371` `widgetSetpreferenceCB` with `[101400000099][systemApp][true]` / `[101400000099][ready][true]`. | Same MST14 manager widget. | `DOCUMENTED_OTHER_PLATFORM` | Direct JS trace reading. | These are internal handler names, not a recovered source file or public API contract. They are not available to the Svyatogor launcher on MST10. | Do not call them; keep them only as forensic comparison material. |
| C6. MST14 full-browser launching is EMP/BrowserLauncher/NativeBrowserTab-driven; the observed URL is not proven to originate from a widget call. | `uart.txt:3721–3727` `BROWSERUI_PATH=/mtd_exe/WebBrowser/`, launcher `/mtd_down/emps/empWebBrowser_Execute/bin/BrowserLauncher`, `PreLoading Level=2`, `Max Tab : 2`; `:3828` `BrowserManager Main Thread Start!!!`; `:4176` `BrowserLauncher Pid : 971`; `:4182` `BrowserUIPath is mtd_down`; `:4196` `Disable Fixed Layout`; `:4205` `InitBrowserRect 1280×720`; `:4974` `Browser::CreateTab`; `:5017` `Create Native Browser Tab !!!`; `:5031` `WebPageProxy::loadURL http://fi.msn.com/?pc=SMTV`; `:5365`, `:5684` `NativeBrowserTab.cpp [doNavigateToURL]`. | Same MST14 image. | `DOCUMENTED_OTHER_PLATFORM` | Direct log reading. | Geometry `1280×720` differs from the target’s `960×540`; the URL shown is not the Svyatogor Google test. | On UE32, only observe the already-confirmed `29_fullbrowser` test; do not generalize launcher paths. |
| C7. No saved Smart Hub/WidgetMgr SOAP or HTTP widget-inventory endpoint was found. | `diagnostics/REPORT.md`; `diagnostics/report/diagnostic_report.md`; `diagnostics/upnp/dial_wsApp.txt:1–10` `GET /ws/app/` → HTTP 200 with `<options allowStop="true"/>`, `<state>stopped</state>`, `<version>3.24903</version>`, `<atom:link rel="run" href="run"/>`; `diagnostics/upnp/scpd_smp_11.body.xml:374` `GetCurrentBrowserMode`, `:389` `GetCurrentBrowserURL`, `:804` `RunBrowser`, `:819` `SendBrowserCommand`, `:1199` `StopBrowser`; `diagnostics/soap/raw/MainTVAgent2__GetCurrentBrowserURL.response.xml:3` `NOTOK_OtherMode`. | Saved host-side diagnostics for the target network context. | `CONFIRMED_ON_DEVICE` for captured responses; `UNSUPPORTED` as widget inventory | Saved artifact review; no TV contacted in this pass. | DIAL `/ws/app/` is app state/control, not widget enumeration; SOAP actions are browser controls. No `POST /run` or SOAP `Set*` was executed. | Only read-only capture of AppManager traffic during a user-opened Smart Hub session could reveal an endpoint; no active probing now. |

Direction C conclusion: Smart Hub and native widget components are real, but the observed manager stack is MST14-only. On UE32ES6307 there is still no widget-origin inventory API or Smart Hub enumeration endpoint; only the exact browser launch/return remains device-confirmed.

### 27.D Network interfaces and saved read-only artifacts

| Finding | Source / exact path or API / endpoint | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| D1. The authoritative saved identity is `modelName=UE32ES6307`, `[TV]UE32ES6307`, `deviceID=7XCJEJIY7FJ4U`; Nmap’s `UE55D7000`/`Bada 1.2` labels are false signatures. | `diagnostics/upnp/smp_10.body.xml:9,13,19–20`; `diagnostics/upnp/smp_2.body.xml:9,13,18–19`; `diagnostics/upnp/smp_6.body.xml:9,13,18`; `diagnostics/upnp/smp_18.body.xml:12,16,21,75`; `diagnostics/REPORT.md:34–39,48`; `diagnostics/SOURCES.md:80–88`. | UE32ES6307 / Orsay-Legacy 2012. Firmware `T-MST10PDEUC-2007.0` is user-supplied only. | `CONFIRMED_ON_DEVICE` for identity; false-positive confirmed | Saved UPnP XML GET captures and Nmap signature review. | Firmware string was not network-confirmed; UDN serial-like fields are not firmware. | Verify firmware only through an explicitly authorized read path; do not trust Nmap model labels. |
| D2. Saved scans observed TCP ports `80,443,3697,6000,7676,9090,55000,55001`; SSDP discovered the Samsung UPnP stack with `LOCATION` URLs on port 7676. | `diagnostics/nmap/nmap_fulltcp.nmap:1–13`; `diagnostics/REPORT.md:95–116`; `diagnostics/upnp/ssdp_discovery.txt:1–13,52–97,100–119`; method `M-SEARCH * HTTP/1.1`, `MAN:"ssdp:discover"`, `MX:2`. | UE32ES6307. | `CONFIRMED_ON_DEVICE` for saved observations; a later SSDP pass returned 0 responses. | Saved full connect scan and UDP responses. | Open port ≠ usable API; 3697/55001 purpose unknown; port 80 equivalents sometimes 403, and early 7676 GETs sometimes 401 then 200. | Use direct `:7676/smp_*` GETs; repeat SSDP only if separately approved. |
| D3. Exact device-description and control/service pairs were captured, but no `ContentDirectory` service or `Browse` action exists in those captures. | `diagnostics/upnp/parsed_summary.txt:1–82` (`GET .../smp_2_`, `/smp_6_`, `/smp_10_`, `/smp_18_`); pair map `:14–18,32–36,50–54,68–82`: RCR `/smp_3_` → `/smp_4_`, DIAL `/smp_7_` → `/smp_8_`, MainTVAgent2 `/smp_11_` → `/smp_12_`, RenderingControl `/smp_19_` → `/smp_20_`, ConnectionManager `/smp_22_` → `/smp_23_`, AVTransport `/smp_25_` → `/smp_26_`; SCPD actions `:83–204`. | UE32ES6307. | `CONFIRMED_ON_DEVICE` for captured services; `UNKNOWN` for a firmware-wide `ContentDirectory` claim | HTTP GET + XML parsing and keyword sweep over `diagnostics/**`. | Absence in saved artifacts is not proof of global absence. “Browse” in AllShare docs is not an observed UE32 SOAP service. | Only read-only inspection of additional descriptions/SCPDs if explicitly authorized; do not invent a Browse call. |
| D4. Host-side SOAP allow-list reads succeeded: 25 `SUCCESS`, 2 `SOAP_FAULT`, 3 `TIMEOUT`; only `Get*` actions were sent. MainTVAgent2 static SCPD declares 61 actions, while a later live `GetAvailableActions` snapshot returned 45. | `diagnostics/report/diagnostic_report.md:9–19,51–94,165–173`; `diagnostics/report/results.json`; `diagnostics/scripts/upnp_readonly_diagnostic.py:37–80,159–169,428–441`; `diagnostics/upnp/parsed_summary.txt:85–204`; `/tmp/opencode/tv-research/mtv-GetAvailableActions.txt:1–10`. | UE32ES6307. | `CONFIRMED_ON_DEVICE` for host-side results | SOAP 1.1 POST to `:7676/smp_12_` with explicit allow-list, no state-changing actions. | Host-side only; widget-origin SOAP readability is unproven. Counts differ because static declaration and live availability are different scopes. | Do not broaden to `Set*`, `Send*` or `Run*`; widget-side SOAP, if ever tested, must use the same read-only allow-list and ENTER gating. |
| D5. Read-only host captures expose TV state and channel/program blobs, not installed widgets: source list, current channel `CATV` major 55/minor 0, `GetCurrentBrowserURL`, `GetChannelListURL`, and `BinaryBlob/1|2|3/*.dat`. | `diagnostics/soap/raw/MainTVAgent2__GetSourceList.headers.txt:1–8` and `.response.xml:1–5`; `/tmp/opencode/tv-research/current-channel-response.txt:1–12`; `diagnostics/soap/raw/MainTVAgent2__GetChannelListURL.response.xml:1–5`; `diagnostics/soap/blobs/2_ChannelList.dat.headers.txt:1–5`; `GET http://192.168.88.249:9090/BinaryBlob/1/ChannelList.dat`. | UE32ES6307. | `CONFIRMED_ON_DEVICE` for captured host-side reads; `UNSUPPORTED` as widget inventory | SOAP `Get*` plus HTTP GET of blob URLs. | Channel/program data is proprietary binary and not app inventory; widget XHR access was not proven; some older reads timed out. | If needed, one ENTER-gated widget-side GET of a known read-only URL; display only bounded, escaped text/status. Never parse unknown blobs as app data. |
| D6. RenderingControl/AVTransport/ConnectionManager read-backs were captured, including volume/mute/picture reads, `NO_MEDIA_PRESENT`, and 285 Sink profiles; negative reads such as `X_GetAudioSelection`/`X_GetVideoSelection` returned HTTP 500/UPnP 501. | `diagnostics/soap/raw/RenderingControl__GetVolume.response.xml:1–5`; `diagnostics/soap/raw/AVTransport__GetTransportInfo.response.xml:1–5`; `diagnostics/report/diagnostic_report.md:57–59,70–86,88–94`. | UE32ES6307. | `CONFIRMED_ON_DEVICE` for the saved snapshots | Saved SOAP responses. | Values are time-dependent; a timeout or fault does not prove capability absence. | Treat as telemetry only; never call `Set*`, `Play`, `Stop`, source/channel/volume controls. |
| D7. DIAL descriptor is readable by GET; app state changed across captures, while `/ws/app`, `/ws/`, and `GET /ws/app/run` returned 404/400 and no launch was attempted. | `diagnostics/upnp/smp_2.headers.txt:1–8` `Application-URL: http://192.168.88.249:80/ws/app/`; `diagnostics/upnp/dial_wsApp.txt:1–23`; `/tmp/opencode/tv-research/p80-wsApp.headers:1–7`, `p80-wsApp.body:1`, `dial-app-head.headers:1–4`, `dial-run-get.headers:1–5`. | UE32ES6307; DIAL version `3.24903` is a service version, not firmware. | `CONFIRMED_ON_DEVICE` for GET/negative responses; `UNSUPPORTED` as inventory; DIAL launch `UNSUPPORTED` by policy | HTTP GET/HEAD raw responses. | Descriptor is runtime-dependent; `HEAD /ws/app/` returned 404 while `GET` returned 200; GET 404 does not describe POST behavior. | `GET /ws/app/` only if needed; never `POST /ws/app/run` or stop. |
| D8. Port 80 serves Swift httpd but not UPnP XML; port 9090 returns an empty octet-stream except blob paths; port 443 gave no usable TLS/plain HTTP; Legacy Remote port 55000 handshake was reported `ACCESS_GRANTED` but no command was sent. | `diagnostics/http/index.tsv:2–18,19–35,53–69`; `diagnostics/REPORT.md:128–152`; `/tmp/opencode/tv-research/p9090-root.headers:1–4`; KB §10 (handshake record). | UE32ES6307. | `CONFIRMED_ON_DEVICE` for saved observations; no command behavior confirmed | HTTP GET/HEAD/OPTIONS and previous handshake record. | Raw handshake artifact was not in the inspected files; no hidden REST API may be assumed from port presence. | Safe GET/HEAD/OPTIONS only; no `KEY_*`, WOL, or remote command test without explicit approval. |
| D9. Smart Hub/Infolink/provisioning URLs in saved logs belong to UE50H6400/MST14 and must not be contacted from this project. | `/tmp/opencode/orsay-research/smarthub-debug.txt:1418,1930,2069,2534,2615,2692–2693,3354–3355,7559,9281`; identity at `:1930,2692–2693,3576,7559`. | UE50H6400 / `14_X14_BT` / `T-MST14DEUC-2600.4`. | `DOCUMENTED_OTHER_PLATFORM` | Direct log reading. | Third-party, old regional/account endpoints; not target firmware. | Treat as forensic context only; no request from the widget or host. |
| D10. AllShare/DLNA discovery/browse documentation exists for SDK 3.5/2012 and later ASF 1.5, but no widget-side success and no captured UE32 `ContentDirectory` service. | KB §14; SDK documentation review. | SDK 3.5 2012 docs vs later ASF 1.5; target UE32 unknown. | `DOCUMENTED_MST10` for documentation; `UNKNOWN` on device | Documentation review. | “Browse” here is a documented AllShare API concept, not evidence of an available UE32 SOAP service. | Only a read-only method-presence probe if explicitly authorized; do not treat docs as an installed-app list. |

Direction D conclusion: the saved artifacts prove a real UE32ES6307 UPnP/SOAP/DIAL/HTTP surface and several host-side read paths, but they do **not** prove an installed-widget inventory, widget-origin SOAP/XHR readability, `ContentDirectory/Browse`, or DIAL launch behavior. Safe operations are limited to SSDP read, GET/HEAD/OPTIONS on saved paths, and the verified SOAP `Get*` allow-list; DIAL `POST /run`, SOAP write/control actions, Legacy `KEY_*`, WOL, install/sync, root/exploit, and contacting third-party MST14 endpoints remain prohibited in this work.

### 27.E `runSearchWidget` details

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| E1. The only device-confirmed external application call is exactly `new Common.API.Widget().runSearchWidget("29_fullbrowser", "http://www.google.com")`; control returned to Svyatogor after the browser was closed. | `tv/shell/orsay/js/runtime/external-apps-provider.js:28–42` scenario record; `:552` launch acknowledgement path; `docs/architecture/orsay-runtime.md:857,885,915`; KB §4.1/§22.2/§26.1/§26.3. | UE32ES6307, T-MST10PDEUC-2007.0. | `CONFIRMED_ON_DEVICE` for this exact call and extraInfo only | Prior user physical test; code path statically traced by REA evidence `ev_49072f15…` at `external-apps-provider.js:175`. | Return value/contract, other IDs, other `extraInfo` formats and unknown-ID behavior remain unconfirmed. QA used stubs, not TV APIs. | Do not repeat automatically. If needed, use one deliberate ENTER on the confirmed card and ask the user to report the exact browser/return behavior. |
| E2. The official 2012-era `Common.API.Widget` documentation lists lifecycle/UI methods only; it does not document `runSearchWidget`, any widget inventory method, SEF `Open()`/`Execute()` on Widget, or cross-widget launch. | `/tmp/opencode/legacy-api/api-references/common-modules/Widget Object.pdf`, mirrored in `/tmp/opencode/research-text/widget-object.txt:1–2,15–38,40–170`; `docs/architecture/orsay-runtime.md:848`; KB §22.2. SDK set 2.5/3.5/4.5/5.0/5.1, 2011–2014. | MST10/Orsay 2012 documentation set. | `DOCUMENTED_MST10` for the documented method list; `UNKNOWN` for undocumented firmware members | `pdftotext -layout` plus keyword sweep across `/tmp/opencode/orsay-docs/txtall` and `/tmp/opencode/research-text`. | Absence from official docs does not prove absence from firmware; the community browser call itself is undocumented. | Read-only method-presence report on the TV; do not infer launchability from documentation alone. |
| E3. Saved REA artifacts confirm that `runSearchWidget` and the path method names exist in the local code graph/property slots, but they do not execute TV code or prove device behavior. | `/tmp/opencode/svyatogor-rea-evidence-20261128.json` (36 records), `-continued.json` (44), `-final.json` (62, SHA-256 `fef5ab082e199ce6bfc3cddfffe3a8e2c5722d5ffed23dbc31d5a62fd1a8e8f8`). Target-related IDs: `ev_49072f15…` (literal at `external-apps-provider.js:175`), `ev_1a36e49d…` (property slots in `js/external-apps.js` and provider), `ev_af8b3a61…` (parent graph), `ev_f6ef112f…` (0 literal / 7 partial semantics). Local artifact `tv/shell/orsay`, SHA-256 beginning `8bb7e7b4…`. | Local static-analysis artifact of the Svyatogor shell; not a TV capture. | `CONFIRMED_IN_CODE` | `jq` extraction of `trace_javascript_semantics` / `trace_application_feature` records. | Graph is partial; 121 inventoried files were outside selected scope. Literal-only traces for `29_fullbrowser` and `getSearchWidgetListPath` returned 0 matches because values live in config/property slots; that is not global absence. | Re-run REA with expanded `source_paths` only if a new code question appears; physical behavior still requires a user test. |
| E4. The guarded launch implementation never calls `runSearchWidget` during inspection, Mock Mode, arrow navigation or page load; it requires a confirmed scenario, Mock Mode off, method presence and one deliberate ENTER. | `tv/shell/orsay/js/runtime/external-apps-provider.js:208–216` (`NOT_CALLED` during inspection), `:353–388` (`REQUIRES_MANUAL_APPROVAL`), `:488–561` (`BLOCKED`/`UNSUPPORTED`/`CALL_ACCEPTED`), `:574–586`; `tv/shell/orsay/tests/audit/external-apps-audit.js:36–53,97–99,121–139,193–208`; KB §26.2/§26.4. | Local ES5 Runtime and local audits. | `CONFIRMED_IN_CODE` | Node audit assertions and stub QA (`ext-apps-101`, `launch-104c`, `sysapps-104c`). | `CALL_ACCEPTED` means only that the guarded call was made in a stub; it is not TV evidence. QA cannot prove physical return behavior. | Physical ENTER test only for `29_fullbrowser`; keep all other IDs blocked. |
| E5. Undocumented MST14 manager JavaScript names such as `NormalMode.requestMiniHub()` and `receiveMyAppsList()` are not public MST10 `runSearchWidget` alternatives. | `/tmp/opencode/uart.txt:5877–5879,5948–5957,6581`; `docs/architecture/orsay-runtime.md:934`; KB §27.A. | MST14 manager widget vs MST10 target. | `DOCUMENTED_OTHER_PLATFORM` for the log; `UNKNOWN` for a callable MST10 API | Direct log reading and cross-check with official MST10 docs. | These names belong to Samsung’s internal manager widget’s own console output; no third-party bridge is documented. | Do not add them to launcher code; keep them in diagnostics as evidence text only if needed. |

### 27.F Alternative inventory sources

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| F1. `getSearchWidgetListPath()` and `getChannelWidgetListPath()` are present as local wrapper code and community-reported path methods, but no reliable inventory result has been confirmed on UE32ES6307. | `tv/shell/orsay/js/runtime/external-apps-provider.js:22–26,160–163,195–227` (path-only read), `:256–351` (`readWidgetList()` GET wrapper); KB §4.2/§22.2/§26.1; community path `file://localhost/mtd_down/common/WidgetMgr/searchWidgetList.xml`; stub `tests/audit/external-apps-audit.js:77–84`. | Community 2014 report vs UE32ES6307 / 2007.0 target. | `PRESENT_UNTESTED` with `PENDING_USER_TEST` for device behavior; `CONFIRMED_IN_CODE` for the local wrapper | Code/REA/QA review; no device call in this research phase. | The community XML was reported empty/unusable; the channel XML in QA is a stub, not device content. A returned path is not an installed-app list; the file content was not fetched. | One grouped read-only diagnostic page: ENTER-only path-method probe; if a path appears, a second separate ENTER may request the XML text with `XMLHttpRequest` and show only a bounded, escaped preview. No automatic page-load call. |
| F2. No `getWidgetList` or `launchWidget` method was found in the inspected SDK text, REA artifacts, project code or docs; the only nearby string is a `NoLaunchWidget` QA helper. | Exhaustive keyword sweep over `/tmp/opencode/legacy-api`, `/tmp/opencode/orsay-docs`, `/tmp/opencode/research-text`, the three REA JSONs and `tv/shell/orsay`; helper at `tv/shell/orsay/tests/audit/external-apps-audit.js:193–194`. | All inspected corpora. | `UNKNOWN` | `rg`/`grep` sweep plus manual review. | A missing match in saved artifacts is not proof that firmware lacks a mechanism; no live method enumeration was performed. | Read-only method-presence report from the diagnostic page; if absent, keep catalog `UNSUPPORTED`. |
| F3. `widgetlist.xml` is a stale deployment manifest, not an installed-app inventory. | `tv/shell/orsay/widgetlist.xml`; KB §1, §13, §26.1; `docs/architecture/orsay-runtime.md:187,777–781,859`. | Local workspace manifest referencing `Svyatogor_1_10_3_imageviewer_Europe_20261128.zip`; target deployment state unknown. | `UNSUPPORTED` as inventory; `CONFIRMED_IN_CODE` as a stale local manifest | Manifest/document review. | It describes what the developer intended to deploy, not what Smart Hub has installed. It was not edited. | Never use as a catalog; manual Smart Hub inspection remains the only independent cross-check. |
| F4. Tizen `getApps`/`launch`, CAPH `jumpToSamsungApps`, SEF `Open()`/`Execute()`, DIAL `POST /run` and Legacy `KEY_*` are not acceptable fallbacks on this target. | `tv/shell/orsay/js/runtime/apps-manager.js:10,103–120`; KB §9, §20, §22.2, §26.4; `/tmp/opencode/orsay-docs/txtall/media__player__PLAYER_172.txt:17–19`; `docs/architecture/orsay-runtime.md:778–779,924`. | Other platform generations / documented SEF examples. | `UNSUPPORTED` on UE32ES6307; `DOCUMENTED_MST10` for the SEF example only | Documentation/code/policy review. | These are state-changing or out-of-platform; none was executed. | No action without explicit new approval; keep them out of the launcher and read-only diagnostics. |
| F5. Host-side SOAP/HTTP captures expose real service data such as `GetCurrentBrowserURL`, `GetChannelListURL` and `ChannelList.dat`, but they are not a widget inventory and widget-origin access was not proven. | KB §13/§14/§15; SOAP `MainTVAgent2:1` actions `GetCurrentBrowserURL` / `GetChannelListURL`; `GET http://192.168.88.249:9090/BinaryBlob/1/ChannelList.dat`. | UE32ES6307 host-side captures. | `CONFIRMED_ON_DEVICE` for the endpoints; `UNSUPPORTED` as widget inventory | Live HTTP/SOAP response captures. | Channel data is not installed-widget data; the captured client was not the Svyatogor widget sandbox. | `PENDING_USER_TEST`: widget-side read-only GET only, if the user explicitly runs it from the grouped diagnostics page; no POST, no `Set*`. |
| F6. `36_allshare` and `111299001912` remain diagnostics-only candidates with no target install/launch proof. | `tv/shell/orsay/js/runtime/system-apps-provider.js:32–59` (`launchable:false`); `docs/architecture/orsay-runtime.md:932–933`; KB §11/§22.2; `/tmp/opencode/uart.txt:1207,2626` (MST14 cache for `111299001912`). | Community D/E/F/H reports, openHAB/SamyGO docs and MST14 log. | `UNKNOWN` on UE32ES6307; `DOCUMENTED_OTHER_PLATFORM` for the MST14 log only | Documentation/log cross-check. | `36_allshare` came from community `/mtd_rwcommon/common/WidgetMgr/info.xml`; `111299001912` is a legacy-era service that may be discontinued; neither was observed installed on this TV. | Do not launch or enumerate by ID. If ever tested, use separate ENTER-gated diagnostics after read-only evidence exists; never auto-probe. |

Direction E/F conclusion: `runSearchWidget` is a real but undocumented firmware member whose only safe, proven use here is the exact browser call. All inventory-oriented alternatives remain `PRESENT_UNTESTED`, `DOCUMENTED_OTHER_PLATFORM`, `UNKNOWN` or `UNSUPPORTED`; no reliable installed-app inventory has been confirmed.

### 27.G Grouped read-only diagnostic module (implementation, not device proof)

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| G1. All new physical checks are in one visible section of the existing Diagnostics page: `WIDGET MANAGER · READ-ONLY PROBES`. The page never calls any probe on load. | `tv/shell/orsay/diagnostics.html:24–25` script include and section `diag-widget-manager`; `tv/shell/orsay/js/runtime/diagnostics.js:38` (`resetWidgetManagerTests()` at load, no `run()`); `tv/shell/orsay/js/runtime/widget-manager-diagnostics.js:1–8,47–60` (`reset()` only). | Local ES5 Runtime. | `CONFIRMED_IN_CODE` | Direct source review and `node --check`. | Code presence is not a TV result. In Mock Mode every row returns `MOCK · NOT EXECUTED` and no TV object, file object or XHR is touched. | User opens Diagnostics on UE32ES6307 and visually confirms no row is marked run before ENTER. |
| G2. The 8 ENTER-only probes are: 01 Widget API methods; 02 search list path; 03 channel list path; 04 search text preview; 05 channel text preview; 06 File API presence; 07 own widget config read; 08 DIAL descriptor GET. | `tv/shell/orsay/js/runtime/widget-manager-diagnostics.js:19–73` `TESTS`; `:401–447` `run()` dispatcher; `tv/shell/orsay/js/runtime/diagnostics.js:383–395` `KEY_LEFT`/`KEY_RIGHT` selection and `KEY_ENTER` run. | Local ES5 Runtime. | `CONFIRMED_IN_CODE` | Audit `tv/shell/orsay/tests/audit/widget-manager-diagnostics-audit.js` 10/10, 0 failures. | No app launch, no ID probing, no file write, no DIAL `POST`, no SOAP `Set*`, no source/channel/volume control. The confirmed browser card is not repeated here. | User selects rows with LEFT/RIGHT and presses ENTER one at a time, recording exact status text. |
| G3. Text previews are two-step: a path getter must first return a path on its own ENTER, then a separate ENTER sends a bounded `GET` and shows at most 500 escaped characters. No ID parsing or inventory claim is made. | `tv/shell/orsay/js/runtime/widget-manager-diagnostics.js:134–226` (`pathProbe`, `getPreview`), `:167–176` (blocked when no path). | Local ES5 Runtime; path sources are `PRESENT_UNTESTED`/community/MST14. | `CONFIRMED_IN_CODE`; device result `PRESENT_UNTESTED` with `PENDING_USER_TEST` | Audit checks: preview blocked before path; both previews use GET only; statuses read `TEXT RECEIVED · NOT AN INVENTORY CLAIM`. | A returned path is not proof of installed widgets; an empty/unusable XML matches the community report and does not disprove all firmware mechanisms. | User runs 02 → 04 and 03 → 05 separately on the TV and reports bounded text/status. |
| G4. File probes are deliberately limited to documented MST10 surfaces: `typeof`/constructor presence, `openFile('$WIDGET/config.xml','r')`, readAll/readLine preview, and USB-only `readDir` noted but not called. | `tv/shell/orsay/js/runtime/widget-manager-diagnostics.js:226–330`; SDK evidence §27.B B1–B7. | Legacy SDK 2.5–5.1 / 2010–2014; target UE32ES6307. | `CONFIRMED_IN_CODE` for probe limits; `PRESENT_UNTESTED` with `PENDING_USER_TEST` for device behavior | Audit checks: presence probe opens nothing; own-config read uses exactly `r` and one read. | Does not read `/mtd_down`, `/mtd_rwcommon`, `info.xml`, `widgetlist.xml`, or another widget’s directory. No `file://localhost/...` path is used. | User runs 06 then 07; report whether FileSystem exists and whether own config text is returned. |
| G5. The network probe is a single relative `GET /ws/app/` descriptor read; no DIAL launch/stop, POST, SSDP, SOAP or third-party Infolink endpoint is contacted. | `tv/shell/orsay/js/runtime/widget-manager-diagnostics.js:331–383`; saved DIAL evidence §27.D D7. | Local ES5 Runtime; device surface from saved UE32 captures. | `CONFIRMED_IN_CODE` for GET-only behavior; `PRESENT_UNTESTED` with `PENDING_USER_TEST` for widget-origin result | Audit checks `xhrCalls[2].method === "GET"` and url `/ws/app/`. | Relative URL may fail from a `file://` widget origin; that does not disprove host-side DIAL state. It is not an app inventory. | User runs 08 and reports status/preview; do not follow any `run` link. |
| G6. The existing single InputManager remains the only key path; LEFT/RIGHT select a probe and ENTER runs it through `Diagnostics.onKey`. | `tv/shell/orsay/js/runtime/input-manager.js:13–24,122–139`; `tv/shell/orsay/js/runtime/diagnostics.js` `onKey` branches for `KEY_LEFT`, `KEY_RIGHT`, `KEY_ENTER`; Mock key map `:159–197` extended with codes 37/39. | Local ES5 Runtime. | `CONFIRMED_IN_CODE` | Source review and `node --check`. | No second remote handler is attached. Mock keyboard mapping is for local QA only. | User verifies remote LEFT/RIGHT/ENTER behavior on TV. |
| G7. `tv/shell/orsay/tests/audit/widget-manager-diagnostics-audit.js` passed 10/10 with no failures; Node syntax checks passed for the new module and modified controller. | `tv/shell/orsay/tests/audit/widget-manager-diagnostics-audit.js`; command output `{suite:"widget-manager-diagnostics-audit", passed:10, total:10, failures:[]}`. | Local test environment, Node v26.13.1. | `CONFIRMED_IN_CODE` | Isolated VM with fake Widget/FileSystem/XHR; no TV contacted. | Static and stub audit cannot prove physical firmware behavior; QA used fakes. | Physical ENTER runs above; do not promote audit results to `CONFIRMED_ON_DEVICE`. |
| G8. Isolated visual QA passed 5/5 with zero console/page errors: 8 rows listed, no auto-run, Mock Mode synthetic only, path getter only on its ENTER, and preview GET only on a later ENTER. | `tv/shell/orsay/tests/visual-qa/widget-manager-diagnostics-qa.js`; artifact `tests/visual-qa/artifacts/wmd-qa-20261128-report.json`; output `{label:"wmd-qa-20261128", passed:5, total:5, failures:[], consoleErrors:[], pageErrors:[]}`. | Local Chromium 960×540 stub harness. | `CONFIRMED_IN_CODE` | Playwright with stub `Common`, `FileSystem`, `XMLHttpRequest`; no TV contacted. | Stub XHR returns synthetic XML; it does not prove a TV path exists or is readable. Screenshots are local QA only. | User runs the same rows on UE32ES6307 and reports exact on-screen status text. |
| G9. A new local ZIP was built and verified; it contains the new module and modified diagnostics page, and excludes `widgetlist.xml`, `build-zip.sh`, `Widget/` and tests. It was not installed or synced to the TV. | `tv/shell/orsay/Widget/Svyatogor_1_10_7_widget_manager_diagnostics_Europe_20261128.zip`; `unzip -l` showed `diagnostics.html` and `js/runtime/widget-manager-diagnostics.js` and no excluded paths. | Local build artifact, 2026-11-28. | `CONFIRMED_IN_CODE` | `build-zip.sh` output plus archive listing. | Build presence is not deployment proof; the TV still has whatever widget was previously installed. `widgetlist.xml` was not changed. | Only if the user explicitly installs this build, then run the ENTER-only probes and report results. |

Direction G conclusion: the diagnostic module is ready as a local, read-only research tool, but every TV-dependent result remains `PENDING_USER_TEST`. It must not be described as an installed-app inventory or as proof that any unconfirmed Widget ID is launchable.

## 28. VK Music Client Feasibility — Stage 0 (2026-11-28)

This section records the Stage 0 feasibility work for a native VK Music client inside Svyatogor on UE32ES6307 / MST10. It preserves §1–§27. The work stops at Stage 0 because a legal, documented music catalog source for a third-party application was not found; Stage 1/2 client screens were therefore not built on an unconfirmed API.

Status labels are limited to `CONFIRMED_ON_DEVICE`, `CONFIRMED_IN_CODE`, `DOCUMENTED_MST10`, `DOCUMENTED_OTHER_PLATFORM`, `PRESENT_UNTESTED`, `INFERRED`, `UNSUPPORTED` and `UNKNOWN`. Every entry states source, exact path/API/endpoint, platform/version, verification method, limitations and the next confirmation method. A TV-dependent result that has not been observed is written as `PRESENT_UNTESTED` with `PENDING_USER_TEST`; it is never promoted to confirmed.

### 28.A VK ID authorization

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| A1. VK ID is the current authorization service for ordinary apps/sites; a trusted user token is short-lived (1 hour) and is intended for server-side VK API calls. The old public authorization-code and implicit user-token flows were disabled on 2024-06-25. | `https://vk.com/dev/authcode_flow_user`; `https://vk.com/dev/access_token`; `https://vk.com/dev/permissions`, read 2026-11-28. | Official VK developer platform, current documentation at verification date. Not an Orsay platform claim. | `DOCUMENTED_OTHER_PLATFORM` | Direct official documentation fetch and text review. | The docs confirm a service-level auth path, not any music permission. No app credentials, redirect URI or code exchange was tested because the catalog is unavailable. | Only if a lawful catalog source appears: create a VK ID app, verify the exact documented server flow and scopes in the official dashboard/docs, then have the user complete authorization themselves. |
| A2. PKCE support for the chosen VK ID application configuration was not confirmed. Several guessed VK ID documentation URLs returned HTTP 404 during this pass. | Attempted `https://id.vk.com/about/business/go/docs/ru/vkid/latest/vk-id/connection/auth-through-vkid/authorization` and `.../authorization-code-flow` on 2026-11-28; both 404. | Official VK ID documentation site. | `UNKNOWN` | Direct HTTP fetch; no code was written against an unverified flow. | A 404 from a guessed URL is not proof that PKCE is absent. Conversely, no official text obtained here confirms PKCE for this configuration. | Read the current VK ID dashboard/official SDK reference before implementing any auth. Do not assume PKCE, do not embed a client secret in the widget and do not put a token in widget JavaScript. |
| A3. The Stage 0 companion service performs no authorization and stores no token, code or secret. | `companion/vk_music_companion.py`: `/api/auth/status` returns `NOT_IMPLEMENTED`; `/api/auth/login` and `/api/auth/callback` return `501 AUTH_NOT_IMPLEMENTED`; `/api/auth/logout` returns `501`; request logging uses only `urlsplit(self.path).path`, never the full query. | Local Python 3 stdlib service, Stage 0. | `CONFIRMED_IN_CODE` | Source review and `tests/companion/test_vk_music_companion.py` (7/7). | This is not a working OAuth client. The callback endpoint intentionally ignores any `code` parameter. | No physical auth test is appropriate while the catalog is unsupported. If auth is revisited, test success and failure with the user's own VK ID app only. |

Direction 28.A conclusion: authorization can be moved safely to a companion service in principle, but there is no useful catalog to authorize against. The widget must never ask for a VK password and must never hold an access token. PKCE remains `UNKNOWN` and was not implemented.

### 28.B Music catalog availability

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| B1. The current official VK API method catalog has no Audio section. It lists sections such as Account, Ads, Apps, Docs, Friends, Groups, Messages, Photos, Podcasts, Video, Wall and Widgets, but no `audio.get`, `audio.search`, audio playlist or audio stream method. | `https://vk.com/dev/methods`, read 2026-11-28. | Official VK API documentation, current at verification date. | `UNSUPPORTED` for a third-party client on this target | Direct official method-list fetch and keyword review. | Absence from the published catalog is decisive for a documented third-party implementation, but it is not a statement about VK's private client internals. | If VK publishes a new official music API, re-check the exact method list and required scopes before any implementation. |
| B2. The legacy audio method documentation pages are gone/404 in this pass. | `https://vk.com/dev/audio.get` → 404; `https://vk.com/dev/audio.search` → 404; `https://dev.vk.com/ru/api/audio/get` → 404, read 2026-11-28. | Official VK developer site. | `UNSUPPORTED` as usable documentation | Direct HTTP fetch. | A 404 is not proof that a hidden endpoint cannot be called; it is proof that there is no current public contract to implement safely. | Do not reconstruct an API from memory or third-party snippets. Only an official, current method contract could change this status. |
| B3. Calling `api.vk.com/method/audio.get` with an invalid token returns `error_code 5`, but this does not establish method availability. | `https://api.vk.com/method/audio.get?access_token=invalid&v=5.131` → `{"error":{"error_code":5,"error_msg":"User authorization failed: invalid access_token (4)."}}`, read 2026-11-28. | Public VK API endpoint. | `UNKNOWN` as availability evidence | Direct read-only GET with an invalid token. | Token validation happens before any meaningful capability check. No user token was used and no real request was made. | Only a user-authorized official method call could confirm behavior; none is justified while B1/B2 hold. |
| B4. Search, user audio list, playlists, metadata, covers and playback source are therefore not available through a documented official interface for this application. | Same sources as B1–B3; no official method for `audio.search`, `audio.get`, playlist listing or user-audio stream URL was found. | Third-party app on UE32ES6307 with local companion. | `UNSUPPORTED` | Official catalog review plus explicit 501 design in `companion/vk_music_companion.py` for `/api/music/*`. | The internal API of the official VK Music client is out of policy: no access-control, subscription, DRM or geo/account restriction may be bypassed, and no protected content may be downloaded or redistributed. | Stop Stage 1/2 unless the user can point to a current official VK API that grants these capabilities to their own application. |
| B5. The companion service returns explicit, non-fake errors for every music endpoint. | `companion/vk_music_companion.py`: `/api/music/search`, `/api/music/library`, `/api/music/playlists`, `/api/music/tracks`, `/api/music/tracks/{id}/stream` all match `/api/music/*` and return `501 CATALOG_UNAVAILABLE` with `vkRequestSent:false`. | Stage 0 local service. | `CONFIRMED_IN_CODE` | Python unit test `test_auth_and_music_endpoints_are_explicitly_unsupported`. | This is a limitation report, not a catalog implementation. The service must not be changed to return simulated data in production mode. | No further test needed for Stage 0; any future catalog requires a new official source and new tests. |

Direction 28.B conclusion: there is no legal, technically acceptable catalog source for a third-party VK Music client in this project. The internal API of the official client was not investigated for use, because using it would risk bypassing access controls or subscription/DRM rules. This is the blocking Stage 0 finding.

### 28.C Audio playback on Orsay

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| C1. HTML5 Audio is the only playback path implemented in the Stage 0 page. Native AVPlay / Player plugin paths were not used. | `tv/shell/orsay/audio-test.html:70` `<audio id="audio-player" preload="none">`; `tv/shell/orsay/js/audio-test.js`: `AudioTest.playTrack`, `play`, `pause`, `stop`, `seek`. | Target UE32ES6307 / MST10; local ES5 widget code. | `CONFIRMED_IN_CODE` for implementation; device support `UNKNOWN` | Source review and local browser QA. | Existence of an `<audio>` element does not prove codec support, audible output, Range support or navigation-safe playback on the TV. | User must run the physical test page and report sound plus on-screen status. |
| C2. Official Legacy documentation found AVPlay as a native video API for content not supported in HTML5, but no explicit MST10 audio codec matrix was found in this pass. | `/tmp/opencode/orsay-docs/txtall/media__av-funtion__AVPlay_148.txt:3–4`; keyword sweep over `/tmp/opencode/orsay-docs/txtall` and `/tmp/opencode/legacy-api` for `audio`, `MP3`, `AAC`, `WAV`, `HLS`, `Range`, `HTML5`. | Legacy SDK corpus 2.5–5.1 / 2010–2014; target UE32ES6307. | `DOCUMENTED_MST10` for the AVPlay statement; `UNKNOWN` for target audio formats | PDF/text corpus search. | The AVPlay text concerns video and newer webapi generation; it is not a promise that HTML5 `<audio>` works with MP3/AAC/WAV on this set. | Do not claim format support before the physical test. Use the generated files and report each format separately. |
| C3. Three rights-cleared test tones were generated locally; they are sine waves, not music and not VK content. | `tv/shell/orsay/assets/audio/tone-wav.wav` (PCM s16le, 44.1 kHz, 6 s); `tone-mp3.mp3` (128 kbps, 44.1 kHz, 6 s); `tone-aac.m4a` (AAC in MP4, 128 kbps, 44.1 kHz, 6 s); generated with local `ffmpeg` on 2026-11-28. | Local test assets. | `CONFIRMED_IN_CODE` | `ffprobe` output: `pcm_s16le`, `mp3`, `aac`; duration 6.000000 each. | No copyright material was used. A successful file load is not treated as playback confirmation. | PC QA already passed; physical TV test still required. |
| C4. The local PC browser QA observed real playback events and advancing time for all three generated formats — WAV, MP3 and AAC/MP4 — not merely successful downloads. | `tv/shell/orsay/tests/visual-qa/vk-music-stage0-qa.js`; artifact `tv/shell/orsay/tests/visual-qa/artifacts/vkmusic-stage0-qa-20261128-report.json`; result `passed:9, total:9, failures:[], consoleErrors:[], pageErrors:[]`. Checks for rows 0–2: `currentTime > 0.1`, row status `ЗВУК ИДЁТ`, footer `ВОСПРОИЗВЕДЕНИЕ ПОДТВЕРЖДЕНО`. | Local Chromium 960×540, 2026-11-28. | `CONFIRMED_IN_CODE` for local QA only | Playwright with stubbed Samsung scripts and harness-served audio. | This is not the UE32ES6307 browser. Chromium codec support does not prove TV codec support or audible TV speakers. | Repeat the same three rows on the TV and report exact status text and whether sound is heard. |
| C5. HTTP Range is implemented in the Stage 0 companion and verified locally; widget-origin Range behavior on the TV is untested. | `companion/vk_music_companion.py`: `RANGE_RE`, single-range `206` with `Content-Range`; Python test `test_audio_range_returns_206_with_content_range` passed; widget probe `AudioTest.probeRange()` sends `Range: bytes=0-1023` only after ENTER. | Local companion plus local browser QA. | `CONFIRMED_IN_CODE`; TV result `PRESENT_UNTESTED` with `PENDING_USER_TEST` | Python unittest and Playwright QA (`RANGE 206 · bytes 0-1023/529278`). | A `200` response or a CORS failure on the TV would be a real result, not a reason to claim unsupported playback in general. | User runs the `HTTP Range` row on the TV and reports the exact footer text. |
| C6. Audio stops on RETURN/EXIT and page unload; no playback starts on page load. | `tv/shell/orsay/js/audio-test.js`: `AudioTest.onKey` RETURN/EXIT call `stop()`; `window.onbeforeunload` pauses, clears `src` and calls `load()`; QA confirmed empty `src`, `paused === true`, zero XHR on load. | Local ES5 widget code. | `CONFIRMED_IN_CODE`; physical return behavior `PRESENT_UNTESTED` | Source review and Playwright QA. | Browser teardown semantics can differ on Orsay WebKit. | User must confirm that sound stops before returning to the Svyatogor section and that no sound continues after leaving. |
| C7. PLAY, PAUSE, STOP and ±5 s seek are routed through the existing InputManager, not a second remote handler. | `tv/shell/orsay/js/runtime/input-manager.js:16–29` generic fallback codes for PC P/O/S; `tv/shell/orsay/js/audio-test.js`: `installMockKeys`, `onKey`, `play`, `pause`, `stop`, `seek`; runtime `input.on("input:key", AudioTest.onKey)`. | Local ES5 Runtime. | `CONFIRMED_IN_CODE`; physical TV key mapping `PRESENT_UNTESTED` | Source review and `node --check`. | PC keys are QA translations only. TVKeyValue names for PLAY/PAUSE/STOP must be observed on the real remote. | User presses PLAY, PAUSE, STOP and LEFT/RIGHT on the TV and reports whether the footer state changes as expected. |

Direction 28.C conclusion: PC playback is confirmed for all three locally generated formats (WAV, MP3, AAC/MP4) with real playback events. HTTP progressive streaming, Range from widget origin, navigation-safe playback and speaker output on UE32ES6307 remain `PRESENT_UNTESTED` with `PENDING_USER_TEST`. No format may be claimed as TV-supported until the user hears it.

### 28.D Companion architecture and limits

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| D1. A minimal local companion service exists using only the Python standard library. | `companion/vk_music_companion.py`; `ThreadingHTTPServer`, `BaseHTTPRequestHandler`, `urlsplit`. | Python 3.14 local test environment; intended for LAN host use. | `CONFIRMED_IN_CODE` | `python3 -m py_compile` and 7/7 unittest run. | It is Stage 0 only; it is not a VK client and has no catalog implementation. | User starts it with the documented command and confirms `/api/health` from a browser/TV. |
| D2. The proposed endpoints exist only as explicit status/limitation responses. | `companion/README.md`; `companion/vk_music_companion.py`: `/api/health`, `/api/auth/status`, `/api/auth/login`, `/api/auth/callback`, `/api/auth/logout`, `/api/music/*`, `/audio/<name>`. | Stage 0 service. | `CONFIRMED_IN_CODE` | Source review and unit tests. | `/api/auth/login` and `/api/auth/callback` are `501`; no redirect, no code exchange, no session. `/api/music/*` is `501`. | No production use until an official catalog exists. |
| D3. CORS is restricted to an explicit origin allow-list; health and audio responses echo an allowed `Origin`, others receive `403`. | `companion/vk_music_companion.py`: `VK_MUSIC_ALLOWED_ORIGINS`, default local origins plus literal `null`; `_origin()`; `Vary: Origin`; `OPTIONS` preflight. | Stage 0 service. | `CONFIRMED_IN_CODE` | Python tests `test_allowed_origin_is_echoed` and `test_disallowed_origin_is_rejected` passed. | A request without `Origin` is allowed for local health/curl checks. The literal `null` permits a `file:` widget origin and can be removed by configuration; it must not be interpreted as authentication. | Before LAN use, set `VK_MUSIC_ALLOWED_ORIGINS` deliberately. User should confirm TV-origin requests are accepted only when intended. |
| D4. Request logging cannot leak an OAuth `code` because the full query is never logged. | `companion/vk_music_companion.py`: `log_message()` suppressed; `_record()` emits `METHOD urlsplit(path).path -> status`. | Stage 0 service. | `CONFIRMED_IN_CODE` | Unit test used `/api/auth/callback?code=secret-value`; console log showed only `/api/auth/callback -> 501`. | No token exists to log, but the design must be preserved if auth is ever added. | Re-audit logs after any future auth change. |
| D5. The TV widget has a configurable companion base URL but no secret. | `tv/shell/orsay/js/vk-music-config.js`: `baseUrl: ""`; `tv/shell/orsay/js/vk-music-service.js`: `readOverride()` reads `?companion=...`, `audioUrl()`, `get()`; no request on load. | Local ES5 widget. | `CONFIRMED_IN_CODE` | Source review and Playwright QA. | Empty `baseUrl` disables companion network probes. The TV user must edit the file before build or use a query string in QA. | User sets the LAN address before installing the Stage 0 build, then runs the ENTER-gated health probe. |
| D6. No VK endpoint is contacted by the widget or companion in Stage 0. | `companion/vk_music_companion.py` contains no `vk.com` request; Playwright QA asserted every captured XHR URL lacks `vk.com`. | Local widget and companion. | `CONFIRMED_IN_CODE` | Source review plus QA `xhrCalls` assertions. | This is intentional. Any future VK request requires official API confirmation and new security review. | No physical test needed beyond confirming health/Range URLs point only to the companion address. |

Direction 28.D conclusion: the companion is a transport and limitation-reporting service, not a VK integration. It can be used to verify local reachability and audio streaming; it cannot supply a music catalog.

### 28.E Application Registry and Runtime integration

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| E1. VK Music is registered in the existing Application Registry and launched through the existing ApplicationRuntime. | `tv/shell/orsay/js/runtime/svyatogor-apps.js`: descriptor id `vk-music`, entry `vk-music.html`, controller metadata `VkMusic`, `vkCatalog:"UNSUPPORTED"`; `tv/shell/orsay/js/runtime/runtime.js:195–200` registers built-in apps. | Local ES5 Runtime. | `CONFIRMED_IN_CODE` | Source review and runtime visibility in Playwright QA. | The descriptor is a Stage 0 status screen, not a music client. Lifecycle hooks are intentionally omitted as elsewhere in the registry. | User opens Applications and confirms the VK Music internal card opens `vk-music.html`. |
| E2. A visible VK Music section uses the existing section/navigation system; no parallel app system or second InputManager was added. | `tv/shell/orsay/js/navigation.js`: `vkmusic` in `SECTIONS` and `SECTION_ORDER`; `tv/shell/orsay/js/sections.js`: `CONFIG.vkmusic`; `tv/shell/orsay/section-vkmusic.html`; `tv/shell/orsay/js/main.js`: Home card replaced the disabled TV card with a `vkmusic` section card. | Local ES5 Runtime, 960×540. | `CONFIRMED_IN_CODE` | Playwright QA: Home card label `VK Music`, selected section `vkmusic`, section lists exactly two Stage 0 tools. | The Home card order changed because a sixth card would not fit the confirmed single-row layout; the disabled TV placeholder was replaced, not hidden functionality. | User verifies LEFT/RIGHT/ENTER/RETURN on TV. |
| E3. The two Stage 0 pages are dedicated and read-only: status page and audio transport page. | `tv/shell/orsay/vk-music.html`; `tv/shell/orsay/js/vk-music.js`; `tv/shell/orsay/audio-test.html`; `tv/shell/orsay/js/audio-test.js`; `tv/shell/orsay/css/vk-music.css`. | Local ES5 widget pages. | `CONFIRMED_IN_CODE` | Source review and Playwright QA. | No search, library, playlist or player UI was built because B4 blocks the data source. No button is rendered without an implemented action. | User reports any missing/extra row or unlabeled control. |
| E4. Mock Mode never touches Samsung APIs, VK, audio source or network on page load. | `VkMusic.detectMockMode`, `AudioTest.detectMockMode`, `VkMusicService.get` only called from ENTER actions; QA asserted `xhrCalls.length === 0` and empty/paused audio on load. | Local ES5 widget. | `CONFIRMED_IN_CODE` | Playwright QA with stubbed `$MANAGER_WIDGET/Common/**` scripts. | Explicit ENTER actions may contact only the configured local companion; this is not a TV API call. VK remains unreachable. | User confirms no sound or request appears merely by opening the section or pages. |

Direction 28.E conclusion: the Stage 0 screen is embedded in the existing registry/runtime/navigation and uses the existing Input Manager. It does not create a second application system.

### 28.F Local verification results

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| F1. Python companion syntax and 7 unit tests passed. | `python3 -m py_compile companion/vk_music_companion.py`; `python3 -m unittest discover -s tests/companion -v` → `Ran 7 tests ... OK`. | Python 3.14.10 local. | `CONFIRMED_IN_CODE` | Direct command output on 2026-11-28. | Local tests use the real HTTP handler on loopback, not the TV network or widget sandbox. | User starts the service and reads `/api/health` from the TV browser/widget. |
| F2. All changed/new ES5 JavaScript files passed `node --check`. | `js/vk-music-config.js`, `js/vk-music-service.js`, `js/vk-music.js`, `js/audio-test.js`, modified `js/sections.js`, `js/main.js`, `js/navigation.js`, `js/runtime/svyatogor-apps.js`, `js/runtime/input-manager.js`. | Node v26.13.1 syntax check. | `CONFIRMED_IN_CODE` | Command loop exited 0. | Syntax validity is not runtime compatibility on Orsay WebKit. | Physical TV run remains required. |
| F3. ES5 scan found no `let`, `const`, arrow function, `class` declaration, `Promise`, `async` or `await` in the new widget files. | Target files: `js/vk-music-config.js`, `js/vk-music-service.js`, `js/vk-music.js`, `js/audio-test.js`. Only HTML class attributes and a comment mentioning `Promise` matched the raw scan. | Local source scan. | `CONFIRMED_IN_CODE` | `rg` scan plus manual review of matches. | A scan is not a full ES5 parser for the old WebKit engine. | User tests on the physical TV; if any page fails to parse, capture the exact error. |
| F4. Isolated visual QA passed 9/9 with zero console/page errors. | `tv/shell/orsay/tests/visual-qa/vk-music-stage0-qa.js`; artifact `tv/shell/orsay/tests/visual-qa/artifacts/vkmusic-stage0-qa-20261128-report.json`; output `passed:9,total:9,failures:[],consoleErrors:[],pageErrors:[]`. | Local Chromium 960×540. | `CONFIRMED_IN_CODE` | Playwright with stubbed Samsung scripts and local audio/health endpoints. | Stubbed companion responses and generated tones are not VK content and not TV proof. | User runs the same visible rows on the TV and reports statuses/sound. |
| F5. A Stage 0 ZIP was built and inspected without modifying `widgetlist.xml`. | `tv/shell/orsay/Widget/Svyatogor_1_11_0_vkmusic_stage0_Europe_20261128.zip`; created with `sh tv/shell/orsay/build-zip.sh 1_11_0_vkmusic_stage0`; `unzip -l` listing. | Local build artifact, 2026-11-28. | `CONFIRMED_IN_CODE` | Build output plus archive listing. | Build presence is not deployment proof; the TV still has whatever widget was previously installed. | Only the user installs the ZIP through the normal widget mechanism. |

Direction 28.F conclusion: all local checks pass, but they are code/browser-level evidence only. No result in §28.F may be promoted to `CONFIRMED_ON_DEVICE`.

### 28.G Physical tests still required on UE32ES6307

1. Install `Svyatogor_1_11_0_vkmusic_stage0_Europe_20261128.zip` through the TV's normal widget mechanism. The assistant did not install or sync anything and did not edit `widgetlist.xml`.
2. Open Svyatogor → VK Music. Confirm the Stage 0 status page opens without network activity or sound.
3. If LAN testing is intended, set `js/vk-music-config.js` `baseUrl` to the companion host before building, or use a query override for QA. Start `python3 companion/vk_music_companion.py` with `VK_MUSIC_HOST=0.0.0.0` on the LAN host.
4. On the status page press ENTER on `Проверка Companion`; expect `COMPANION OK · STAGE 0 · VK НЕ ВЫЗЫВАЛСЯ` when reachable. Report any CORS/network error exactly.
5. Open `Тест аудио`. With nothing selected, confirm `src` is not set, no sound is heard and no request is made.
6. Press ENTER on WAV, MP3 and AAC one at a time. For each, report the exact footer text, row status, progress, whether `ВОСПРОИЗВЕДЕНИЕ ПОДТВЕРЖДЕНО` appears, and critically whether sound is actually heard through the TV speakers.
7. Press PLAY, PAUSE and STOP on the Samsung remote (or P/O/S in PC QA). Report whether status changes and whether STOP releases the source.
8. Press LEFT/RIGHT during playback and report whether seek works or is explicitly rejected.
9. Press ENTER on `HTTP Range` and report the exact footer text (`206`, `200 ignored`, or error). Do not treat a failure as a claim about all playback formats.
10. Press RETURN from the player and confirm sound stops and the previous Svyatogor screen is restored with its state intact.
11. Do not use the browser card to open VK, do not enter VK credentials on the TV and do not test any unofficial catalog endpoint.

### 28.H Stage 0 decision and limits

- Chosen integration: **none beyond Stage 0**. A native VK Music client with search, library, playlists and playback would require a lawful catalog source. No documented official VK API provides it to this third-party application, so Stage 1 and Stage 2 are stopped rather than built on a guessed/internal API.
- Authorization: conceptually movable to a companion, but not implemented because there is no catalog to authorize against. PKCE is `UNKNOWN`; no password, token or secret is stored in the widget or Git.
- Catalog: `UNSUPPORTED`. Internal VK Music API, DRM/subscription bypass, protected-content download and redistribution remain excluded.
- Playback: local PC tone playback is confirmed with real events for WAV, MP3 and AAC/MP4; TV format support is `PRESENT_UNTESTED` with `PENDING_USER_TEST` for the same three formats, progressive HTTP and Range.
- Architecture: a Python stdlib companion exists for Stage 0 health and audio transport only; it returns explicit `501` responses for auth and music endpoints and contacts no VK service.
- The existing Application Registry, Runtime, navigation, `Sections` and single InputManager are reused. No iframe, second input handler, npm runtime dependency, modern JS syntax, automatic playback, automatic install, `widgetlist.xml` edit or TV system change was introduced.

### 29. USB MP3 access on UE32ES6307 / MST10

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| U1. A Legacy widget can ask the TV to show a native USB file browser and receive selected file paths. | `/tmp/opencode/legacy/text/api/api-references/application/storage/SF.SERVICE.USB.txt:9–63`: `sf.service.USB.show({fileType:'music', callback:function(result){...}})`; callback contract is an array whose items are selected file paths. Required script `$MANAGER_WIDGET/Common/af/2.0.0/loader.js`. | Legacy SDK 2.5–5.1, 2010–2014 models; target UE32ES6307. | `DOCUMENTED_MST10` for the API; `PRESENT_UNTESTED` on the target | Local Legacy API corpus review. | The doc does not define cancel semantics, multiple-selection controls, or whether a returned path is usable as an HTML5 Audio source. Emulator support is `N`. | User opens the USB Music page, presses ENTER and reports whether the native picker opens and whether a selected MP3 produces audible sound. |
| U2. A Legacy widget can list USB directory metadata, not file bytes. | `/tmp/opencode/legacy/text/api/api-references/file/readDir.txt:11–37`: `new FileSystem().readDir('$USB_DIR' + mountPath)` returns entries with `name`, `isDir`, `size`, `atime`, `mtime`, `ctime`, and works only for USB directories. `/tmp/opencode/orsay-docs/txt/cm_CImageViewer_Module.txt:115–156` shows `$USB_DIR/` + mount path construction and `ImageViewer.play()` for JPEGs. | Legacy SDK corpus; target-class documented. | `DOCUMENTED_MST10`; target behavior `PRESENT_UNTESTED` | Local API corpus review. | No documented byte read, range read or ID3 access. Mount path discovery references a `Storage` plugin (`GetUSBDeviceID`, `GetUSBMountPath`) but the corpus gives no plugin object declaration for it. | Do not use `readDir` as proof of audio access; only use it if a real mount path is available on the TV. |
| U3. There is no documented FileReader/Blob/file-input path from USB to widget JavaScript in this corpus. | Corpus sweep of `/tmp/opencode/legacy-api`, `/tmp/opencode/orsay-docs`, `/tmp/opencode/research-text` for `FileReader`, `readAsArrayBuffer`, `readAsDataURL`, `createObjectURL`, `webkitdirectory`, `<input type="file">`: no matches. `Blob` appears only in CAPH DAL docs, not in the USB/File API docs. | Legacy SDK corpus; target UE32ES6307. | `UNSUPPORTED` as an assumed capability; `UNKNOWN` if a future device probe shows otherwise | Targeted local corpus search. | Absence from documentation is not proof that an engine-private API cannot exist, but it is not a safe implementation contract. | No broad guessing. A future read-only device probe may record actual globals; it must not be treated as support without a working byte read. |
| U4. Documented TV key constants include `KEY_RW` and `KEY_FF`, but no `KEY_PREVIOUS`/`KEY_NEXT`. | `/tmp/opencode/legacy/text/api/api-references/common-modules/TVKeyValue Object.txt:60–68`; `/home/proudrykar/Develop/TV_proshivka/tv/shell/orsay/js/runtime/api-registry.js:24–40`. | Legacy SDK corpus; local Runtime. | `DOCUMENTED_MST10` for RW/FF; PC aliases `CONFIRMED_IN_CODE` only | Corpus and source review. | Physical remote key mapping on UE32ES6307 remains untested. PC Q/W aliases exist only in InputManager fallback for QA. | User presses RW/FF during playback and reports whether the track changes. |
| U5. The implemented USB Music app uses the picker path and an ES5 folder tree; ID3/APIC parsing is local-QA-only. | `tv/shell/orsay/js/usb-music.js`; `tv/shell/orsay/js/id3.js`; `tv/shell/orsay/usb-music.html`; `tv/shell/orsay/css/usb-music.css`. | Local ES5 widget code, 960×540. | `CONFIRMED_IN_CODE` for implementation; playback on TV `PRESENT_UNTESTED`; ID3 on TV `UNSUPPORTED` | Source review, `node --check`, parser unit tests and local Playwright QA. | No tag bytes are available from the documented USB picker; the TV UI says this explicitly and shows filename metadata instead of faking tags. Cover art is shown only in Mock Mode from locally supplied fixture bytes. | User confirms picker playback and audio control on TV. If byte access appears in a future probe, feed the existing parser with those bytes rather than inventing metadata. |

Direction 29 conclusion: the nearest realistic direct-TV mechanism is `sf.service.USB.show()` plus HTML5 Audio. It preserves folder structure from returned paths and needs no companion, but it cannot deliver MP3 bytes, so mandatory ID3/APIC support is impossible to confirm or honestly provide on this device through documented APIs. The blocking reason is the absence of a documented widget USB byte/range reader, not a missing parser: the parser is implemented and passes local fixture tests.

## 30. Native Samsung Player API experiment — diagnostic screen (2026-11-28)

This section records the targeted Legacy Player API research and the isolated diagnostic screen. It does not replace §29 and it does not change the existing USB Music player. The screen exists only to prove or disprove, on the physical TV, whether a path returned by `sf.service.USB.show()` is accepted by the documented Player plugin. No native playback is claimed before that physical test.

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| N1. The documented Player object is an SEF plugin, not a guessed CLSID. Exact HTML: `<object id="plugin" classid="clsid:SAMSUNG-INFOLINK-SEF" style="width:0px; height:0px;"></object>`. JS acquisition: `document.getElementById("plugin")`; `plugin.Open('Player', '1.112', 'Player')`; calls go through `plugin.Execute(method, ...)`. | `/tmp/opencode/legacy/text/api/api-references/media/player/PLAYER_172.txt:6-8,13-19`; duplicate local copy `/tmp/opencode/research-text/player-172.txt:8,17` | Legacy Player plugin, SDK corpus 2010-2014; target UE32ES6307 | `DOCUMENTED_MST10` for the contract; target behavior `PRESENT_UNTESTED` | Exact document text review, no attribute invented | `PLAYER_172` is the available Player API reference. The guides `Player Specification` and `Play Audio and Video` are referenced at `/tmp/opencode/legacy/text/guides/getting-started/Introduction to Smart TV Platform.txt:55-57` but are not present in the local corpus. | User opens the diagnostic screen on the TV and reports the on-screen `ОБЪЕКТ / PLAYER / OPEN` state. |
| N2. Documented methods are `InitPlayer`, `StartPlayback`, `Play`, `Stop`, `Pause`, `Resume`, `JumpForward`, `JumpBackward`, `SetPlaybackSpeed`, `GetDuration`, `GetVideoResolution`, `GetAvailableBitrates`, `GetCurrentBitrates`, `GetPlayerVersion`. Documented listeners are `OnConnectionFailed`, `OnAuthenticationFailed`, `OnStreamNotFound`, `OnNetworkDisconnected`, `OnRenderError`, `OnRenderingComplete`, `OnStreamInfoReady`, `OnBufferingStart`, `OnBufferingComplete`, `OnBufferingProgress`, `OnCurrentPlayTime`. | `/tmp/opencode/legacy/text/api/api-references/media/player/PLAYER_172.txt:25-46,67-247,249-479` | PLAYER_172 | `DOCUMENTED_MST10` | Document method/listener index and examples | `SetDisplayArea` and `SetInitialBufferSize` appear in examples but are not in the method index; the diagnostic screen does not call them. Listener example syntax assigns to the global `Player` object after `Open`; the screen binds all listed events that way. | User reports whether events appear and which `Execute(...)` return values are shown. |
| N3. Two documented launch paths exist. `Play(url)` is one step and returns Boolean. `InitPlayer(url)` always initializes and returns Boolean `true`; it does not start playback. `StartPlayback()` has no parameters and starts the initialized content, returning Boolean. Only `StartPlayback` completes the second path. | `/tmp/opencode/legacy/text/api/api-references/media/player/PLAYER_172.txt:249-313` (`InitPlayer`, `StartPlayback`, `Play`) | PLAYER_172 | `DOCUMENTED_MST10` | Direct comparison of the three method contracts | The document does not define a timeout, a cancel path or a required order beyond the shown example. The screen offers both paths as separate buttons. | User selects one MP3, runs `PLAY(ПУТЬ)`, then `INIT + START`, and reports both status panels and events. |
| N4. `sf.service.USB.show({fileType:'music', callback})` returns an Array whose items are selected file paths. The document does not define the device-specific prefix, whether the path is `file:`-style, or whether Player accepts it. No normalization is done in the experiment. | `/tmp/opencode/legacy/text/api/api-references/application/storage/SF.SERVICE.USB.txt:9-63`; code `tv/shell/orsay/js/usb-native-player.js` `onUsbResult`, `playUrl`, `initStart` | Legacy SDK; target UE32ES6307 | `DOCUMENTED_MST10` for the callback shape; path compatibility `UNKNOWN` before physical test | Documentation plus raw-path display in the diagnostic screen | Emulator support for `USB.show` is `N`. The screen displays the raw value and its JavaScript type instead of assuming a mount prefix. | On TV, select an MP3 in the native picker, report the exact displayed path, then report the `Play(path)` result and events. |
| N5. Player API metadata is limited to stream/playback information. No documented title, artist, album, genre or album-art method exists in PLAYER_172; `GetDuration`, `GetVideoResolution`, bitrate getters and `GetPlayerVersion` are the available informational calls. `OnStreamInfoReady` is the documented signal that duration/resolution become valid. | `/tmp/opencode/legacy/text/api/api-references/media/player/PLAYER_172.txt:156-175,433-479`; diagnostic text `tv/shell/orsay/usb-native-player.html` `#native-metadata` | PLAYER_172 | `DOCUMENTED_MST10` for absence in this API; target runtime `PRESENT_UNTESTED` | Method/listener review; no method for ID3/APIC was invented | This is about the Player API only. It does not change §29: documented USB File API still cannot read MP3 bytes, so ID3 remains unavailable on TV. | User confirms that no title/artist/cover appears and reports whether any other metadata method exists in Runtime. |
| N6. The existing Runtime already distinguishes read-only device probing from playback. `MediaManager.getCapabilities()` reports `playbackControlExposed:false`; `SystemAppsProvider` only checks presence of `window.Player`/`sf.service.VideoPlayer`/`webapis.avplay`; `APIRegistry` registers the SEF object but `probeSEF:false` and `allowSEFReads:false` remain in all screens. | `tv/shell/orsay/js/runtime/media-manager.js:53-61`; `tv/shell/orsay/js/runtime/system-apps-provider.js:82-96,160-175`; `tv/shell/orsay/js/runtime/api-registry.js:205-211`; all screen `Runtime.init` calls | Local ES5 Runtime, 960x540 | `CONFIRMED_IN_CODE` | Source review | The diagnostic screen deliberately uses the documented Player plugin object directly, but only for the requested Player experiment; it does not call TV/NNavi/AppCommon, does not change sources and does not enable Runtime SEF probing. | User confirms the screen does not affect other Svyatogor screens. |
| N7. Minimal diagnostic screen was added without rewriting USB Music. It is a second tool in the existing USB Music section and reuses the Runtime InputManager, navigation, CSS patterns and existing `sf.service.USB.show()` call. It has no `<audio>`, no FileReader/Blob/file input, no network request, no Companion and no automatic call on load. | `tv/shell/orsay/usb-native-player.html`; `tv/shell/orsay/js/usb-native-player.js`; `tv/shell/orsay/css/usb-native-player.css`; `tv/shell/orsay/js/sections.js` `CONFIG.usbmusic`; `tv/shell/orsay/js/navigation.js` unchanged | Local ES5 widget code | `CONFIRMED_IN_CODE` | Source review, `node --check`, Playwright QA | Mock Mode substitutes a labeled local stub for the plugin; it must never be read as TV playback. USB Music's HTML5 Audio implementation remains intact. | User opens Svyatogor → «Музыка» → «Нативный Player API» and follows the on-screen actions. |
| N8. Local QA passed 11/11 for the new screen and 10/10 for the existing USB Music regression, with zero console/page errors. QA verified no audio element, no XHR, no call on load, raw string path, both launch paths, Pause/Resume/Stop, GetDuration, event log and InputManager transport keys. | `tv/shell/orsay/tests/visual-qa/usb-native-player-qa.js`; artifacts `usb-native-player-qa-20261128-report.json` and `-native-player.png`; `tv/shell/orsay/tests/visual-qa/usb-music-stage0-qa.js` | Local Chromium 960x540, 2026-11-28 | `CONFIRMED_IN_CODE` for local QA only | Playwright with stubbed Samsung scripts and stub Player plugin | Stub `Execute` returns `true`/`12`; this is not TV playback and not evidence that path acceptance or sound works Orsay. | Physical TV run remains required; report exact on-screen values. |
| N9. A local ZIP was built with the diagnostic page/JS/CSS. `widgetlist.xml` was not modified and no TV was contacted or installed to. | `tv/shell/orsay/Widget/Svyatogor_1_13_0_native_player_stage0_Europe_20261128.zip`; `sh tv/shell/orsay/build-zip.sh 1_13_0_native_player_stage0` | Local build artifact, 2026-11-28 | `CONFIRMED_IN_CODE` | Build command and archive listing | Build presence is not deployment proof. | User manually installs the ZIP through the normal widget mechanism. |

Direction 30 conclusion: the documentation confirms the exact SEF Player object, the raw `Play(url)` and `InitPlayer(url)` + `StartPlayback()` paths, the event list and the absence of ID3/APIC methods. The diagnostic screen is ready, but path compatibility, audible output and event delivery on UE32ES6307 are `PRESENT_UNTESTED` with `PENDING_USER_TEST`. Native playback must not be declared working until the user reports the physical result.

## 31. USB picker initialization failure and in-app FileSystem browser (2026-11-28)

Physical test on UE32ES6307 produced `ERROR: USB picker: TypeError: undefined is not an object (evaluating r.lang.SID_USB)` when ENTER was pressed on `ВЫБРАТЬ MP3`. This section records the local investigation and the minimal diagnostic-screen change. It does not change the existing USB Music app, Player API calls, firmware, `widgetlist.xml` or any system file.

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| P1. `sf.service.USB` is an Apps Framework 2.0.0 service. The documented HTML bootstrap is only `$MANAGER_WIDGET/Common/af/2.0.0/loader.js`, but a real Apps Framework application also requires `app.json`, `init.js` with `onStart()`/`sf.scene.show()`, scene files, and optional language resources in `lang/[language].js`. `app.json.languages` controls which language files are included during application initialization. | `/tmp/opencode/legacy/text/api/api-references/application/storage/SF.SERVICE.USB.txt:9-13`; `/tmp/opencode/legacy/text/guides/getting-started/Coding Your AppsFramework Application.txt:22-77` | Legacy SDK Apps Framework 2.0.0, 2012-2014 models; target UE32ES6307 | `DOCUMENTED_MST10` for the bootstrap contract | Exact guide text review | The local corpus does not contain the Samsung SDK language resource defining `SID_USB`; its exact value was not available. No invented translation was added. | If the native picker is required, rebuild the screen as a genuine Apps Framework application with the SDK's real language resources, not a hand-written `lang` object. |
| P2. Svyatogor is a plain Legacy widget, not an Apps Framework application. The diagnostic page loads `Widget.js`, `TVKeyValue.js` and `af/2.0.0/loader.js`, but has no `app.json`, no `init.js`/`onStart`, no scenes and no `lang/*.js`. Therefore the service module can be loaded while its internal language object is never initialized. | `tv/shell/orsay/usb-native-player.html:7-9`; no `app.json`/`init.js`/`lang` in `tv/shell/orsay/` (local source review); Runtime config at `tv/shell/orsay/js/usb-native-player.js` `Runtime.init` | Local ES5 widget on target-class firmware | `CONFIRMED_IN_CODE` plus user's physical error string | Source review and reported TV error | The minified variable name `r.lang` cannot be mapped to source without firmware JS, but the required AF initialization is documented and absent. `sf.core.getEnvValue('lang')` is only an environment reader (`/tmp/opencode/legacy/text/api/api-references/application/framework/SF.CORE.txt:80-101`), not a substitute for AF language loading. | Do not claim the picker is fixed until a full AF bootstrap with real SDK resources is tested on the TV. |
| P3. The Apps Framework picker was not patched with a fake `lang` object and was not declared fixed. The diagnostic screen now reports its failure explicitly and points to the FileSystem browser. | `tv/shell/orsay/js/usb-native-player.js` `openUsbPicker()` catch branch | Local ES5 widget | `CONFIRMED_IN_CODE` | Source review and Playwright QA | The picker may still work inside a properly initialized Apps Framework app; this experiment intentionally keeps it separate. | User may compare against a genuine SDK AF sample if native picker UI is mandatory. |
| P4. `FileSystem.readDir()` is documented to list USB directory entries (`name`, `isDir`, `size`, times) with paths beginning `$USB_DIR`. The document and CImageViewer guide construct the root as `$USB_DIR` + mount path; mount path discovery references a `Storage` plugin, but the corpus has no plugin object declaration. | `/tmp/opencode/legacy/text/api/api-references/file/readDir.txt:11-37`; `/tmp/opencode/orsay-docs/txt/cm_CImageViewer_Module.txt:115-156`; §29 U2 | Legacy SDK corpus; target UE32ES6307 | `DOCUMENTED_MST10`; target behavior `PRESENT_UNTESTED` | Corpus review and source review | No documented byte/range reader, no ID3 access from `readDir`, no guessed mount path. | User opens `USB FILES` on the TV and reports whether a catalog appears. |
| P5. The in-app browser detects, but never creates, an existing `pluginObjectStorage` and uses `GetUSBDeviceID(0)`/`GetUSBMountPath(deviceId, 0)` only when that documented object already exists. If absent or failing, it probes `$USB_DIR` and `$USB_DIR/` only. It does not add `file://`, `$WIDGET` or a guessed `sda1` mount. | `tv/shell/orsay/js/usb-native-player.js` `detectUsbRoot()`, `tryReadDir()`, `readBrowserEntries()` | Local ES5 widget | `CONFIRMED_IN_CODE`; TV root `PRESENT_UNTESTED` | Source review and local QA | A Storage plugin object with unknown CLSID was deliberately not injected; `$USB_DIR` may or may not enumerate mount points on the target. | User reports the exact `BROWSER · ROOT ...` log line and the selected full path. |
| P6. The browser supports directory navigation, parent return, MP3-only file rows, ENTER selection and full raw-path display. It reuses the existing Runtime InputManager; no second key handler was added. Selected paths are passed unchanged to `plugin.Execute("Play", path)` and `InitPlayer(path)`. | `tv/shell/orsay/js/usb-native-player.js` `onKey`, `selectBrowser`, `activateBrowser`, `goBack`, `playUrl`, `initStart`; `tv/shell/orsay/usb-native-player.html` `#native-browser`; `tv/shell/orsay/css/usb-native-player.css` `.native-entry` | Local ES5 widget, 960x540 | `CONFIRMED_IN_CODE`; Player acceptance `PRESENT_UNTESTED` | Source review, `node --check`, Playwright QA | Mock Mode uses a labeled `$USB_DIR/Music/Artist/native-selection.mp3` tree; it is not a USB device and its `Play(...)` result is a stub. | User selects a real MP3, reports the displayed path and whether `Play(path)` produces events and sound. |
| P7. Local QA passed 13/13 for the native Player screen with the new browser tests and 10/10 for the USB Music regression, with zero console/page errors. | `tv/shell/orsay/tests/visual-qa/usb-native-player-qa.js`; artifact `usb-native-player-qa-20261128-b-report.json`; `tv/shell/orsay/tests/visual-qa/usb-music-stage0-qa.js`; artifact `usbmusic-stage0-qa-20261128-b-report.json` | Local Chromium 960x540, 2026-11-28 | `CONFIRMED_IN_CODE` for local QA only | Playwright with stubbed Samsung scripts and stub Player plugin | QA cannot prove that `FileSystem.readDir`, `$USB_DIR` or Player accepts a real USB file on the TV. It verifies UI, navigation, raw path preservation and no audio/XHR. | Physical test remains required. |
| P8. A new local ZIP was built after the browser change; `widgetlist.xml` was not modified and no TV action was performed. | `tv/shell/orsay/Widget/Svyatogor_1_13_1_usb_browser_stage0_Europe_20261128.zip`; `sh tv/shell/orsay/build-zip.sh 1_13_1_usb_browser_stage0` | Local build artifact, 2026-11-28 | `CONFIRMED_IN_CODE` | Build command and archive listing | Build presence is not deployment proof. | User manually installs the ZIP if desired. |

Direction 31 conclusion: `r.lang.SID_USB` is consistent with loading an Apps Framework service outside the Apps Framework initialization that supplies its language resources. The picker was **not** faked and is **not** declared fixed. Instead, the diagnostic screen now has an in-app `FileSystem.readDir()` browser that uses only documented `$USB_DIR` paths and passes the selected path unchanged to the existing Player API. Root discovery, real path shape, Player acceptance and audible output remain `PRESENT_UNTESTED` on UE32ES6307.

## 32. Full Orsay filesystem research index (2026-11-28)

A separate research-only report was created: `docs/research/ORSAY_FULL_FILESYSTEM_RESEARCH.md`. It inventories the Legacy Browser File API, Apps Framework services, example-only `pluginObjectStorage` usage, WebAPI/DeviceAPI filesystem pages, CAPH/Pepper later-platform APIs, SEF plugin host, system-app capabilities, native logs, prior REA evidence and the current Svyatogor Runtime boundary. No application, Player API, USB Music screen, Native Player screen, `widgetlist.xml`, firmware, ZIP or TV state was changed.

| Finding | Source / exact path or API | Platform / version | Status | Verification method | Limitations | Next confirmation method |
|---|---|---|---|---|---|---|
| F1. The Browser `FileSystem` is documented for 2010–2014 models, but it is text-only. `new FileSystem()` exposes `readDir` for USB directories and app/common-area text methods; `Filesystem.txt` explicitly says "Binary format file is not supported". | `/tmp/opencode/legacy/text/api/api-references/file/Filesystem.txt:2-3,11-36`; `File API.txt:2-12`; `readDir.txt:11-31`; `openFile.txt:11-27` | Legacy SDK; 2012 target class | `DOCUMENTED` for metadata/text; `UNSUPPORTED` for binary in this API | Full text-page review and negative keyword sweep | `readDir` returns only `name`, `isDir`, `size`, `atime`, `mtime`, `ctime`. `openFile()` is limited to `$WIDGET`. | User runs the read-only TV probe proposed in the report and records exact types/errors. |
| F2. `pluginObjectStorage` appears only as an example lookup with `GetUSBDeviceID(0)` and `GetUSBMountPath(deviceId, 0)`; no `<object>` declaration, CLSID, full method list, events or error contract exists in the corpus. | `/tmp/opencode/legacy/text/api/api-references/common-modules/CImageViewer Module.txt:115-156`; `Plugin Objects.txt:72-82`; no `SAMSUNG-INFOLINK-STORAGE` in any corpus | Legacy SDK; 2012 target class | `DOCUMENTED USAGE ONLY`; declaration `UNCONFIRMED` | Corpus and PDF text review | Do not create a guessed plugin object. An already-existing object may only be inspected on the TV. | Report whether `document.getElementById('pluginObjectStorage')` exists on UE32ES6307. |
| F3. `webapis.filesystem.resolve()` and `deviceapis.filesystem.file.*` are discovered pages with async handles and create/delete/copy/move, but they are not tied by local evidence to UE32ES6307 and do not document byte reading. | `/tmp/opencode/legacy/text/api/api-references/application/tv-control/FILESYSTEM.txt:4-61`; `FILESYSTEM.FILE.txt:6-242` | Undated WebAPI corpus | `DISCOVERED`, not target-confirmed | Direct page review | No year/SDK compatibility header; no `readAsArrayBuffer`/byte reader in these pages. | Do not use in implementation without target proof. |
| F4. CAPH binary/blob/cache APIs and Pepper `PPB_FileIO`/`PPB_VarArrayBuffer` exist only in 2013/2014 documents; `caph.platform.dtv.Device.plugin()` names `Storage` and `FileSystem`, but this is not the 2012 Browser File API. | `/tmp/opencode/legacy/text/guides/getting-started/CAPH Framework Overview.txt:2`; `CAPH.PLATFORM.DTV.DEVICE.txt:189-239`; `CAPH.DAL.LOCALSTORAGECACHE.txt:51-251`; `Pepper API reference 2013.txt:32-40,101` | 2013/2014 SDK | `DISCOVERED` for later platforms; not applicable to target | Version-header and method-list review | Caches consume app-provided data; they do not read USB. | Exclude from UE32ES6307 implementation. |
| F5. The TV manual confirms AllShare Play can browse/play USB photos, music and movies, but the widget-facing side has no documented media-app launch, content-list or byte API. `runSearchWidget` is device-confirmed only for the exact browser scenario. | `/tmp/opencode/manuals/XTDVBEUE-ENG-1109.txt:8643-8712,9931-10010`; `widget-object.txt:6-27`; `external-apps-provider.js:28-42,164-165`; `apps-manager.js:3-11,54-121` | 2012 e-Manual and project source | TV capability `DOCUMENTED`; widget access `UNSUPPORTED` in documented context | Manual, source and prior device-confirmed record review | Community appIDs such as `36_allshare` are unverified and launch-disabled. | Do not infer widget access from TV UI capability. |
| F6. Native FileSystem, StorageManager, USB module loading and Scanner `GetFileInfo` appear only in UART/SmartHub logs identified as `T-MST14DEUC-2600.4` / `UE50H6400`; prior REA evidence JSONs add no new filesystem contract. | `/tmp/opencode/uart.txt:1234,2508-2509,3392`; `smarthub-debug.txt:5147,5150,5242,5564,5593-5594,5643,18221`; `svyatogor-rea-evidence-20261128*.json` | MST14 / H6400 logs, not target | `DISCOVERED` on other platform; not UE32ES6307 proof | Log identity and targeted string counts | Internal native components are not widget APIs. | No transfer to MST10 without a target-specific probe. |
| F7. Legacy `PLAYER_172` accepts a generic String `url` for `Play`/`InitPlayer`; it does not document `file://`, `$USB_DIR`, `$WIDGET` or Storage paths, and has no ID3/APIC methods. | `/tmp/opencode/legacy/text/api/api-references/media/player/PLAYER_172.txt:6-19,23-50,249-313,433-536` | Legacy SEF Player, 2012 target class | Method contract `DOCUMENTED`; local-path acceptance `UNCONFIRMED` | Direct method/listener review | `SetDisplayArea`/`SetInitialBufferSize` are example-only. No dedicated unsupported-local-path error is documented. | Physical path test with exact raw path, events and audible result. |
| F8. No documented target-class widget API provides USB byte/range/stream reads, `ArrayBuffer`, `Blob`, `FileReader`, `seek`, `offset`, mount/unmount or ID3 access. | Negative sweep over `/tmp/opencode/legacy`, `/tmp/opencode/legacy-api`, `/tmp/opencode/orsay-docs`, `/tmp/opencode/orsay-research`, `/tmp/opencode/research-text`, `/tmp/opencode/manuals` | Legacy corpus; target class | `UNSUPPORTED` in documented widget context | Bounded keyword sweep plus API method review | Absence from corpus is not proof about hidden firmware internals; those are not widget contracts. | New official API or target-specific read-only probe required. |

Direction 32 conclusion: full binary MP3/ID3/APIC access from a documented UE32ES6307 widget is `UNSUPPORTED`. The only realistic widget-side capabilities are path discovery/metadata via `FileSystem.readDir()` and passing a raw path to Native Player for playback-only experiments. All richer file/blob interfaces found locally belong to later or undated platforms, and all system-app media capabilities remain TV features, not widget APIs. See `docs/research/ORSAY_FULL_FILESYSTEM_RESEARCH.md` for the full map, signatures, source lines, capability matrix and minimal next experiment.

## 33. Private API REA follow-up (2026-11-29)

A separate read-only firmware REA report was added: `docs/research/ORSAY_PRIVATE_API_REA_FINDINGS.md`. It examines the unpacked `T-MST10PDEUC` WidgetEngine plugins, WebKit CLSID strings, decoded Apps Framework/CMK JavaScript, `libSefLegacyEmp.so`, `WidgetEngine`, `exeDSP`, Stagecraft, `libSStorage.so` and `libusb.so`. It labels findings `CONFIRMED`, `REA-VERIFIED`, `DISCOVERED`, `DOCUMENTED`, `UNCONFIRMED` and `UNSUPPORTED`.

| # | New finding | Status in the new report | Impact on this KB |
|---:|---|---|---|
| R1 | NPAPI `FileSystem` and SEF `FileSystem` expose path/metadata/copy operations, but no byte reader, fd, seek or tell. `ReadBase64` is only `b64_decode` of caller-provided data. | `REA-VERIFIED` / `UNSUPPORTED` for byte access | Strengthens §27 and §32: absence of byte access is now also a native-artifact result, not only a documentation gap. |
| R2 | `Storage` plugin really exports USB device/mount enumeration methods; decoded system Apps Framework JS uses them with `$USB_DIR` + mount path and `FileSystem.readDir`. | `REA-VERIFIED` in artifacts; ordinary-widget runtime `UNCONFIRMED` | Explains the documented `$USB_DIR` pattern without claiming that a third-party widget can instantiate the plugin here. |
| R3 | `Player.Play(url)` forwards a raw URL through SEF `"Play"` to `CMediaPlayer`/`CMediaManager`/`exeDSP URL`; no fd or scheme parsing occurs in the plugin. | `REA-VERIFIED` per step; wrapper→backend binding `DISCOVERED` | Complements §29/§30/§31: path shape and accepted schemes remain runtime `UNKNOWN`. |
| R4 | A private SEF `ContentsMgr` dispatcher exists with device, `GetMountPath`, metadata and thumbnail commands and no widget privilege check inside `Execute`. | `REA-VERIFIED` statically; runtime `UNCONFIRMED` | Adds a concrete hidden-API candidate for future read-only diagnostics; do not treat it as available until tested on the TV. |
| R5 | Decoded `Common/core.js` `plugin2()` creates `clsid:SAMSUNG-INFOLINK-SEF` and calls `Open(name,"1.000",name)` without an allowlist. | `DOCUMENTED` in decoded system JS; ordinary-widget runtime `UNCONFIRMED` | Shows a structurally possible generic SEF route, but keeps the existing runtime boundary intact. |

Direction 33 conclusion: this KB is **not** rewritten. Documented widget capabilities remain unchanged: no binary/byte USB read, no APIC/ID3 from file bytes, and no TV control or system-file changes. The new report only records that private native APIs exist in the firmware image and that their availability from an ordinary widget is still unproven.

## 34. ContentsMgr Stage 1 device enumeration (2026-11-29)

A separate read-only Stage 1 report was added: `docs/research/CONTENTSMGR_STAGE1_DEVICE_ENUMERATION.md`. It records dispatcher/task signatures for 11 private `ContentsMgr` commands, the required device-index vs partition-key distinction, and the implementation of a dedicated ENTER-gated enumeration screen.

| # | New finding | Status | Impact on this KB |
|---:|---|---|---|
| C1 | The user confirmed from an ordinary Widget that `Open("ContentsMgr","1.000","ContentsMgr")` returned `1` and `Execute("GetDeviceListNum")` returned `2`. | `CONFIRMED` | Upgrades R4 from artifact-only to realTV-reachable for the host and count command; it does not prove any other command. |
| C2 | Dispatcher/task signatures for device, partition and mount commands are now mapped: device-level methods take a device index; partition-level metadata methods take a partition key; `GetMountPath` takes device index + partition index. | `REA-VERIFIED` (Ghidra headless) | Makes a safe read-only enumeration sequence possible without guessed IDs. |
| C3 | `GetPartitionKey(deviceIndex, partitionIndex)` is required before partition-key metadata; its partition index is not re-validated inside the task, so only `0..GetPartitionNum-1` may be used. | `DISCOVERED` / `REA-VERIFIED` | Adds a strict gate; no random index or key is ever generated. |
| C4 | `GetTotalSize`/`GetAvailSize` return ASCII decimal via signed `"%ld"` over a 32-bit value; `GetDeviceName`, vendor and mount path return ASCII strings; device/partition keys, type and filesystem return integers. | `REA-VERIFIED` | Prevents misclassification of size values as reliable JS numbers; raw strings are preserved. |
| C5 | The separate `ContentsMgr Device Enumeration` screen reuses the Stage 0 SEF object/Open path, writes results to the diagnostic log, and never runs on page load. PC Mock and QA stubs are explicitly separated. | `CONFIRMED_IN_CODE` | Extends diagnostics without changing existing diagnostic screens; no playback/browser stage is started. |

Direction 34 conclusion: this KB remains unchanged in its documented-widget conclusions. Stage 1 is a read-only private-API diagnostic only; real device names, partitions and mount paths are still `UNCONFIRMED` until the new ZIP is manually installed and the staged screen is run on UE32ES6307.

## 35. ContentsMgr Stage 2 USB browser and native Player (2026-11-29)

A separate report was added and then completed: `docs/research/CONTENTSMGR_STAGE2_USB_MEDIA_BROWSER.md`.

| # | New finding | Status | Impact on this KB |
|---:|---|---|---|
| S1 | The user confirmed Stage 1 on the TV: `Open("ContentsMgr","1.000","ContentsMgr")` → `1`, `GetDeviceListNum` → `2`, USB deviceIndex `1` / key `3` / `UDisk`, partitionIndex `0` / key `24`, vendor `General`, filesystem `1`, mount `/dtv/usb/sda`. They also confirmed `Open("FileSystem","1.000","FileSystem")` → `1` but `GetListFiles("/dtv/usb/sda")` → `entries:0`, `raw:-4`. | `CONFIRMED` | Upgrades Stage 1 real-device facts from unconfirmed to observed; Stage 2 uses this mount path directly without re-enumeration. The observed `-4` is a real call result, not a path/typo assumption. |
| S2 | `CEmpTaskFileSystem` constructor `0x8e924` leaves `*(this+0x31a0)=0`; `MakeSafePath` `0x909bc` returns `0xfffffffc` (`-4`) before validation and before `opendir`. `GetListFiles` dispatcher/task are `0x8c984`/`0x91564`. | `REA-VERIFIED (static)` | Definitively explains `raw=-4`: the generic SEF `FileSystem` task mode is uninitialised. USB presence, path spelling and directory scan are not the cause. |
| S3 | `SetWidgetInfo(int,char*)` `0x8dd74` can write the task mode, but the NPAPI plugin calls it with `"1"` only for its own SEF client. It was not used as a bypass. | `REA-VERIFIED (static)` / `BLOCKED` | No write-side-effect workaround was introduced; `Copy`, `Move`, `Delete`, `WriteBase64`, thumbnails and system writes remain excluded. |
| S4 | `WidgetEngine` SHA-256 `55b21c44ba3cfd5f0dc74660a9e4ec0bfac582e3e239dbe38a61ac1a27b6cb91` calls `JSContextGetGlobalObject` + `JSObjectSetProperty` with the literal `"FileSystem"` (`jxInitializeJSExtensions 0x4b278` → `jxInitFileSystemPrototype 0x4c674`, method table `0x93354`). This registers a bare JS global, but does not prove that it is mirrored as `window.FileSystem`. `readDir` (`jxFileSystemReadDir 0x4cbc8`) expands `$USB_DIR` → `/dtv/usb/`, explicitly permits `/dtv/usb/`, `/mtd_down/common` and `/mtd_rwcommon/common`, and returns native `File` fields `name`, `isDir`, `size`, `atime`, `mtime`, `ctime`. | `REA-VERIFIED (static)`; mirroring `UNCONFIRMED` | Replaces the broken generic SEF route. An ordinary Widget should use bare `new FileSystem().readDir("/dtv/usb/sda")`, not a `window.FileSystem` assumption. |
| S5 | The shipped screen uses only `name`, `isDir` and `size` from native `File` objects; it derives `isFile` from `isDir`, filters `.mp3` case-insensitively, caps listings at 256 entries, preserves long names and navigates directories non-recursively. | `CONFIRMED_IN_CODE` | No entry, type or path is invented; a selected MP3 path is passed to Player unchanged. |
| S6 | `GetMetadataFieldCount`/`GetMetadataField`/`GetValue` signatures are confirmed, but `CreateBrowser(int,int,int)` has no path argument. No confirmed command binds a selected MP3 path to the ContentsMgr browser. | `REA-VERIFIED (static)` / binding `UNCONFIRMED` | Raw field IDs/values are shown with an `UNBOUND` warning; no title/artist/album/genre attribution is allowed without TV correlation. |
| S7 | `ThumbnailRequest` and `GetThumbnailPath` have confirmed signatures but create/remove/save thumbnail files. | `REA-VERIFIED (static)` / `BLOCKED` | Both are excluded from the read-only Stage 2 screen. |
| S8 | Native `Play`, `InitPlayer`, `StartPlayback`, `Pause`, `Resume`, `Stop`, `GetDuration` signatures and event IDs are confirmed; raw URLs are passed unchanged. | `REA-VERIFIED (static)` | Stage 2 offers two separate gated Player probes; no `file://` or `$USB_DIR` rewrite and no HTML5 audio. |
| S9 | Stage 2 uses one Runtime `input:key` route, clamped selection, manual `#diag-content` translation, 10-line YELLOW/BLUE/PAGE scroll, ES5 and inert PC Mock. Local checks: `node --check` passed, audit `41/41`, stub QA `24/24` with no console/page errors; regression audits/QA also passed. | `CONFIRMED_IN_CODE` | Extends diagnostics without touching earlier screens or installing anything automatically. QA is explicitly a stub, not TV proof. |
| S10 | On the first real TV run of the previous Stage 2 build, action 02 halted with `window.FileSystem is not a function. No SEF Object was created and no readDir was made.` | `CONFIRMED` (TV negative) | Removed the false `window` assumption; action 02 now probes bare `FileSystem`, then `window.FileSystem`, `self.FileSystem` and `top.FileSystem`. |
| S11 | On the second real TV run, every probed alias reported `typeof ... === "object"`, not `"function"`: `typeof FileSystem=object`, `typeof window.FileSystem=object`, `typeof self.FileSystem=object`, `typeof top.FileSystem=object`. The `typeof === "function"` gate was therefore still too strict. A JSC host object may expose `[[Construct]]` without ordinary `[[Call]]`, or the global may already be an instance. Action 02 now accepts object candidates, checks for a direct `readDir` method, tries guarded `new`, and prints every attempt plus `source=`, `mode=` and candidate types before listing. | `CONFIRMED` (TV type); fix `CONFIRMED_IN_CODE`; callable shape `UNCONFIRMED` | No SEF object or `readDir` call occurs until a usable `readDir` is proven. Whether direct-object or constructed mode succeeds on UE32ES6307 remains `UNCONFIRMED` until the patched ZIP is re-run. |

Direction 35 conclusion: the `raw=-4` failure is statically resolved. Real TV runs have `CONFIRMED`
that the native global is not mirrored as `window.FileSystem` and reports `typeof ... === "object"`
for every probed alias. A patched ordinary-Widget route now accepts object candidates, proves a
`readDir` method directly or after guarded construction, and reports all attempts before any path
is listed. The ZIP was rebuilt from current sources at
`tv/shell/orsay/Widget/Svyatogor_contentsmgr_stage2_usb_browser_Europe_20261129.zip` with SHA-256
`0dd94d086d90e6e4d5fc97065bfe9a466747571a92b7c1728b10adf2abf8a48c`; the `widgetlist.xml` download
URL and ZIP name were unchanged, and only `compression size` was synchronized to `424936`. Real
`readDir` results, metadata field meaning and audible MP3 playback remain
`UNCONFIRMED` until the user runs the patched ZIP on UE32ES6307 and returns the `DIAGNOSTIC LOG`.

## 36. Player API registration discovery (2026-11-29)

A separate report was added: `docs/research/PLAYER_API_DISCOVERY.md`. It isolates a read-only registration probe in `player-api-discovery.html` and does not touch the working ContentsMgr browser or add playback.

| # | New finding | Status | Impact on this KB |
|---:|---|---|---|
| P1 | `WidgetEngine jxInitializeJSExtensions 0x4b278` registers `EXWindow`, Widget, ManagerWidget, WidgetEvent, WidgetWindow, `FileSystem` and `File` only. There is no global `Player` registration. The user confirmed on UE32ES6307 that `window.Player is unavailable`. | `REA-VERIFIED`; TV negative `CONFIRMED` | Searching for `window.Player` is the wrong entry point; §30's global-listener assumption must not be treated as confirmed on this firmware. |
| P2 | Decoded Apps Framework `core.js:382-405` `plugin2()` creates a generic `<OBJECT classid="clsid:SAMSUNG-INFOLINK-SEF">` and calls `Open(name,"1.000",name)`. Decoded `service.videocore.js:764-775` selects this path when firmware contains `2011`/`2012`; API calls then use `ePlayer.Execute("InitPlayer",url)` and `ePlayer.Execute("StartPlayback",time)` on that same OBJECT. | `REA-VERIFIED` | For this 2012 model, the expected registration route is generic SEF + `Open("Player", ...)`, with `Execute` and events on the object. Direct methods exist only in the non-SEF branch. |
| P3 | Decoded `CPlayerController.js:582-592` shows the alternate direct NPAPI route `<OBJECT classid="clsid:SAMSUNG-INFOLINK-PLAYER">` with `ePlayerPlugin.Play(url)`. The real TV run confirmed the OBJECT is creatable in an ordinary widget and exposes `Play`, `InitPlayer`, `StartPlayback`, `ResumePlay`, `Pause`, `Resume`, `Stop`, `GetDuration` as `function`. | `REA-VERIFIED`; surface `CONFIRMED_ON_TV`; command behavior `UNCONFIRMED` | Surface confirmed, but no method was called. Still not an assumed implementation path. |
| P4 | `libPlayerPlugin.so NPP_GetScriptableInstance @0x14d84` returns a scriptable object; `InitPlayer @0x14ef8`, `Play @0x1588c`, `GetDuration @0x19a3c`, and method-name strings are present. `libSefLegacyEmp.so CSefBase::Open @0x28244` retries `CSefPluginWrapper::Open` up to five times; `CSefBase::Execute @0x293cc` forwards named commands. | `REA-VERIFIED` | Confirms Player is exposed as an OBJECT API, not a JS constructor. |
| P5 | The isolated screen probes 11 ENTER-gated actions: globals, own properties, prototype shape, SEF factories, generic SEF creation, `Open("Player","1.112"/"1.000","Player")`, post-open surface, direct PLAYER OBJECT and diagnostic log. Every operation has an independent `try/catch`; no `Play`, `InitPlayer`, `StartPlayback`, `Pause`, `Resume`, `Stop` or `Execute` call is sent. PC Mock is inert. | `CONFIRMED_IN_CODE` | Extends diagnostics with exact `typeof` evidence and a session ID; the optional one-way Debug Bridge was added later in §37 and never invokes a Player command. |
| P6 | Local checks passed: `node --check`; PAD audit `29/29`; PAD QA `19/19` (`STUB_ONLY`, no console/page errors); related ContentsMgr, device enumeration, WidgetManager and native-read regressions. | `CONFIRMED_IN_CODE` | QA is a labelled stub, not TV proof. |
| P7 | The user confirmed `Open("Player","1.112"/"1.000","Player")` returned `1`, `window.Player` is unavailable, only `Common.API.Plugin` exists as a global factory, `$.sf.plugin`/`$.sf.plugin2` are undefined, and generic SEF exposes `Open`/`Execute` but not `HasMethod`. No playback command was sent. | `CONFIRMED_ON_TV` | Registration is confirmed; `Execute` command acceptance and playback remain `UNCONFIRMED`. |

Direction 36 conclusion: the chosen search path is narrowed to generic SEF `Open("Player", ...)` plus `Execute` on the same OBJECT, with a direct NPAPI OBJECT as the alternate. Both surfaces were observed on UE32ES6307; `Open()` returning `1` and the direct PLAYER method types are `CONFIRMED_ON_TV`. Actual command acceptance, events and playback remain `UNCONFIRMED` because no command was invoked. No playback implementation is added.

## 37. TV → PC Debug Bridge (2026-11-29)

Full architecture and operating instructions: `docs/architecture/DEBUG_BRIDGE.md`.

| # | New finding | Status | Impact on this KB |
|---:|---|---|---|
| D1 | The transport is one-way only. The PC Collector uses Python stdlib, binds `127.0.0.1` by default, requires a token on a LAN address, validates session IDs and event structure, adds `received_at_pc`, appends JSONL, writes a single report per session and never writes to a caller-supplied path. | `CONFIRMED_IN_CODE` (12 loopback HTTP tests) | Diagnostics can be collected on PC without manual copying from the TV; no command endpoint or remote control exists. |
| D2 | The TV module is ES5, uses guarded asynchronous `XMLHttpRequest`, keeps a bounded in-memory queue with bounded retries, and never sends a token in a URL/event. Missing XHR or `setTimeout` is reported and the screen keeps working. The real run showed `Bridge: ENABLED · READY · XMLHttpRequest` on UE32ES6307. | `CONFIRMED_IN_CODE`; Orsay runtime `CONFIRMED_ON_TV` for this endpoint/header | XHR POST and the token header work on this widget context; this does not generalize to arbitrary hosts or headers. |
| D3 | Player API Discovery emits `SESSION_START`, `ACTION_START`/`ACTION_RESULT` for all 11 actions, `GLOBAL_TYPES`, `OWN_PROPERTIES`, `PROTOTYPE_SHAPE`, `PLAYER_SURFACE`, `SESSION_END` and a final report. | `CONFIRMED_IN_CODE` (12 VM integration checks) | The full diagnostic sequence, not only the final result, is available to the collector. |
| D4 | Local checks: PAD audit `29/29`, PAD QA `19/19`, Bridge audit `24/24`, integration audit `12/12`, end-to-end pipeline audit `6/6` with a real Collector process, collector HTTP tests `12/12`. A subsequent real TV session independently confirmed reception. | `CONFIRMED_IN_CODE`; QA/VM parts `STUB_ONLY`; real session `CONFIRMED_ON_PC` | Local success alone was not treated as TV proof; the later real run supplied it. |
| D5 | No `Play`, `InitPlayer`, `StartPlayback`, `Pause`, `Resume`, `Stop` or `Execute` call was added. USB Media Browser modules were not changed. | `CONFIRMED_IN_CODE` | The safety boundary of §36 remains intact. |

Direction 37 conclusion: the infrastructure was ready and a real run on UE32ES6307 with the LAN Collector has now been completed. `CONFIRMED_ON_TV` for transport and `CONFIRMED_ON_PC` for reception are assigned in §38. Playback code is still not implemented.

## 38. Real TV Player surface and Debug Bridge run (2026-11-29)

Full report: `docs/research/PLAYER_API_DISCOVERY.md`, section 8. Session `PAD-20261129-233437-860096`.

| # | Finding | Status | Impact |
|---:|---|---|---|
| R1 | On UE32ES6307 the diagnostic screen reported `Bridge: ENABLED · READY · XMLHttpRequest`; the PC Collector received 28 ordered events and a separate report with `events_failed: 0`, `events_dropped: 0`. | `CONFIRMED_ON_TV` + `CONFIRMED_ON_PC` | One-way TV→PC transport and token header work on this endpoint; no manual log copying. |
| R2 | `window.Player`, `self.Player`, `top.Player`, `sf.service.VideoPlayer`, `webapis.avplay`, `$.sf.plugin`, `$.sf.plugin2` are `undefined`; only `Common.API.Plugin` is a function. | `CONFIRMED_ON_TV` | Global/factory shortcuts from other generations are not available here. |
| R3 | Generic `clsid:SAMSUNG-INFOLINK-SEF` OBJECT is created, `Open`/`Execute` are functions, `HasMethod`/`SefClientHasMethod` are undefined, and `Open("Player","1.112"/"1.000","Player")` returns `1`. | `CONFIRMED_ON_TV` | Registration route confirmed; `Execute` command acceptance is not. |
| R4 | After Open, the generic SEF object still exposes only `Open`/`Execute` as PLAYER-relevant functions; `Play`, `InitPlayer`, `StartPlayback` etc. are `undefined` on it. | `CONFIRMED_ON_TV` | Consistent with firmware calling named commands through `Execute`, not via typed properties. |
| R5 | Direct `clsid:SAMSUNG-INFOLINK-PLAYER` OBJECT is created and exposes `Play`, `InitPlayer`, `StartPlayback`, `ResumePlay`, `Pause`, `Resume`, `Stop`, `GetDuration` as functions; no method was called. | `CONFIRMED_ON_TV` (surface), behavior `UNCONFIRMED` | A concrete alternate surface exists, but playback is not enabled. |
| R6 | Final report states `status: CONFIRMED_ON_TV` and confirms no playback or state-changing Player command was sent; `firmware_version` is empty. | `CONFIRMED_ON_TV` | Safety boundary preserved; firmware version cannot be inferred from this field. |

Direction 38 conclusion: the diagnostic stage is complete. Player registration surfaces are observed on the physical TV and the full event sequence is confirmed on the PC. Command semantics, event delivery from Player, seek/pause/duration and local-path playback remain `UNCONFIRMED`; no playback implementation is added.

## 39. Native Player signatures and user-gated probe (2026-11-30)

Full report: `docs/research/PLAYER_API_DISCOVERY.md`, section 12. Bridge event documentation: `docs/architecture/DEBUG_BRIDGE.md`, section 11.

| # | Finding | Status | Impact |
|---:|---|---|---|
| N1 | `clsid:SAMSUNG-INFOLINK-PLAYER` is in the WebKit NPAPI CLSID registry table of `libwebkit2gtk-3.0.so.0.8.0`; `application/player` is present as its MIME type. `libPlayerPlugin.so` (SHA-256 `67aeb22e2f31386308c775e2809cb039da41473476689ba8b98bc08644b74549`) implements the scriptable methods. | `REA_VERIFIED` (Evidence `ev_f9fa41c78016492dfdbb317ff82845548699cfe74574aeda471f1d8f50586bdf`) | Confirms how the OBJECT from §36/§38 is registered and implemented; not a JS global. |
| N2 | Image-relative native addresses: `InitPlayer 0x4ef8`, `StartPlayback 0x53e4`, `Play 0x588c`, `Stop 0x5d18`, `Pause 0x61ac`, `Resume 0x6640`, `ResumePlay 0x6ad4`, `GetDuration 0x7d18`; Ghidra saved decompilation uses the same values `+0x10000`. This corrects §36 P4's `GetDuration @0x19a3c` to `0x17d18`. | `REA_VERIFIED` | Addresses are now consistent with the exported symbol table and decompilation. |
| N3 | NPAPI dispatcher accepts exactly one string for `Play`/`InitPlayer`; zero or one number for `StartPlayback` (zero-arg is a documented default of `time=0`); zero args for `Stop`/`Pause`/`Resume`; two args (string + int/double) for `ResumePlay`. The direct methods internally call `NSPlPlayer::CSefBase::Execute(name, arg, "", "", "")`, i.e. direct NPAPI and generic SEF converge on the same backend. | `REA_VERIFIED` | No arbitrary argument shapes are permitted; Generic SEF `Execute` remains locked because command acceptance is still unconfirmed. |
| N4 | Firmware call sites `service.videocore.js:163/172/185/194/210/225/360/364` use `InitPlayer`, `StartPlayback`, `Play`, `ResumePlay`, `GetDuration` through both generations; `:769-806` selects SEF on 2011/2012 firmware; `:789` creates the direct OBJECT; `core.js:390/405` creates generic SEF and calls `Open(name,"1.000",name)`. | `CONFIRMED_IN_CODE` | Confirms exact argument counts and the generation split; SDK `PLAYER_172` independently documents `Open("Player","1.112","Player")`, `StartPlayback()` and `Stop()`. |
| N5 | Direct callback properties `OnConnectionFailed`, `OnAuthenticationFailed`, `OnStreamNotFound`, `OnNetworkDisconnected`, `OnRenderError`, `OnRenderingComplete`, `OnStreamInfoReady`, `OnBufferingStart`, `OnBufferingComplete`, `OnBufferingProgress`, `OnCurrentPlayTime`, `OnResolutionChanged` are present in firmware JS (`service.videocore.js:817-828`) and in `libPlayerPlugin.so` strings. | `REA_VERIFIED` / `CONFIRMED_IN_CODE` | The probe installs only this exact list; callback payload shape is still `UNCONFIRMED`. |
| N6 | `GetDuration` has conflicting conventions: SDK docs say numeric seconds / `-1`, while native wrapper is boolean + output `uint*`. Raw local-path acceptance on UE32ES6307 is also not proven. | `UNCONFIRMED` | The probe calls `GetDuration()` only as an optional read-only observation and never relies on its value. |
| N7 | A new isolated ES5 module adds a `PLAYER NATIVE PROBE` panel with exactly seven user-gated actions: inspect Direct Player, inspect Generic SEF, create Direct Player, initialize, short playback test, stop, export report. `RED` toggles panels; one `input:key` route and manual scrolling are retained. No automatic call, no arbitrary `Execute`, no USB writes and no external streams. | `CONFIRMED_IN_CODE` | Extends diagnostics without modifying USB Media Browser modules, Collector or Bridge. |
| N8 | File gate: `TEST_FILE = "/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3"` is verified via `ContentsMgrMedia.getSummary()` when available, otherwise one `FileSystem.readDir("/dtv/usb/sda/АнимациЯ")`; no other directory is scanned. Handlers are installed idempotently in the same gated step. Firmware convention is a string path such as `PlayerEvtListener.OnStreamInfoReady`; the probe now assigns exactly that string to the OBJECT and keeps the logging function in `window.PlayerEvtListener`. | `CONFIRMED_IN_CODE` | Prevents calling a Player with an unverified path; no broad USB enumeration was added. |
| N9 | Local checks: `player-native-probe-audit.js` 32/32, `player-native-probe-integration-audit.js` 10/10, PAD audit 29/29, visual QA 23/23 with no console/page errors, ES5 syntax and source scans passed, USB module SHA-256 unchanged. | `CONFIRMED_ON_PC`; mocks `STUB_ONLY` | Local harness success does not upgrade Player behavior to TV-confirmed. |
| N10 | First physical run `PAD-20261130-001239-937806` delivered 22 ordered events and `PROBE_REPORT` with `CONFIRMED_ON_TV · OBSERVATION ONLY`. All seven actions were reached; `InitPlayer`, `StartPlayback`, `GetDuration` and `Stop` were **not** called, no callbacks were received and no audio was played. | `CONFIRMED_ON_TV` (events and safety gate); `UNCONFIRMED` (all Player behavior) | The gate worked as designed; it did not prove that the file is absent from the USB stick. |
| N11 | That run exposed two probe-side defects: (a) file verification only tried `window.FileSystem` and only constructed when `typeof === "function"`, while Orsay reports the host object as `"object"`; (b) the OBJECT was created with `createElement` + `position:absolute` inside `display:none`, yielding an HTMLObjectElement with no Player methods. The already working USB Browser and PAD screens use four aliases plus guarded construction, and `innerHTML` insertion with `display:block` in a rendered zero-size container. | `CONFIRMED_ON_TV` (negative result); fixes `CONFIRMED_IN_CODE` | No USB module or Bridge was modified. The failures were in the new isolated probe. |
| N12 | The probe now mirrors those two proven algorithms and records every candidate attempt in `FILE_VERIFICATION.attempts`. A corrected ZIP was built: `Svyatogor_1_10_9_callback_contract_Europe_20261130.zip`, SHA-256 `b22850c53730759168f23fc4a53ba45817708984e32f951ba33e4789623db355`, size `459148`; `widgetlist.xml` points to it with matching size. Token unchanged because no replacement was supplied. | `CONFIRMED_ON_PC` (build artifact); TV result `UNCONFIRMED` | Rotate token before wide distribution. |

| N13 | Second physical run `PAD-20261130-002514-575354` confirmed the OBJECT insertion fix on TV: `style="width:0px;height:0px;display:block;"`, `typeof=function`, and `InitPlayer`, `Play`, `StartPlayback`, `ResumePlay`, `Pause` were functions. The user reported that pressing step 04 hard-killed Svyatogor: the «Запуск» state appeared for a few seconds and the TV returned to channels/Smart TV. `ACTION_START` for `initialize` and `FILE_VERIFICATION` never reached Collector. | `CONFIRMED_ON_TV` (user observation + object surface); `UNCONFIRMED` (why the process died) | This was not a JS exception; the Bridge queue died with the widget. |
| N14 | Firmware `service.videocore.js:817-828` assigns direct OBJECT callback properties as **strings** (`PlayerEvtListener.OnXxx`), but the probe assigned JS functions. That incompatible contract is the leading explanation for the hard-kill during callback binding / `InitPlayer`. The probe now creates `window.PlayerEvtListener`, assigns only string paths, and flushes the Bridge before `ACTION_START`, `FILE_VERIFICATION_START`, `CALLBACKS_INSTALL_START` and each `METHOD_CALL_START`. | `CONFIRMED_ON_TV` | Session `PAD-20261130-003627-667901` delivered all 12 string-path callbacks without a hard-kill and played local MP3; no further callback-isolation step is needed. |

Direction 39 conclusion: Direct Player is `CONFIRMED_ON_TV` on UE32ES6307. Session `PAD-20261130-003627-667901` confirmed the string callback contract, `InitPlayer(local MP3) → 1`, `StartPlayback() → 1`, callback delivery (`OnStreamInfoReady`, buffering, `OnCurrentPlayTime`) and audible playback; the earlier hard-kill disappeared. The user additionally confirmed the complete `InitPlayer → StartPlayback → Stop → reinitialize` lifecycle manually, including Pause/Resume. `GetDuration()` returned `0` and remains convention-`UNCONFIRMED`; Generic SEF `Execute` remains locked and `UNCONFIRMED`.

