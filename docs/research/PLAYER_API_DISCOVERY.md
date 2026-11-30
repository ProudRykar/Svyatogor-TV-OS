# Samsung Orsay — Player API Discovery (UE32ES6307)

Изолированный этап исследования: как нативный Player API регистрируется и становится доступным в widget context. Воспроизведение **не реализуется** до получения результатов с ТВ.

Статусы:

- `CONFIRMED_ON_TV` — непосредственно наблюдалось на UE32ES6307.
- `CONFIRMED_ON_PC` — принято PC Collector от телевизора в реальной сессии.
- `REA_VERIFIED` — подтверждено статическим reverse engineering shipped-артефактов.
- `CONFIRMED_IN_CODE` — реализовано и проверено в исходниках/тестах.
- `STUB_ONLY` — проверено только в PC/QA-окружении.
- `UNCONFIRMED` — гипотеза без прямого доказательства.

## 1. Исследованные файлы и артефакты

| Артефакт | SHA-256 | Роль |
|---|---|---|
| `mst10_research/eu_work/T-MST10PDEUC/extracted/exe/InfoLink/lib/WidgetEngine` | `55b21c44ba3cfd5f0dc74660a9e4ec0bfac582e3e239dbe38a61ac1a27b6cb91` | JS extensions, widget context, `jxInitializeJSExtensions` |
| `mst10_research/eu_work/T-MST10PDEUC/extracted/appext/WidgetEngine/Plugins/libPlayerPlugin.so` | `67aeb22e2f31386308c775e2809cb039da41473476689ba8b98bc08644b74549` | NPAPI Player plugin, scriptable object, `InitPlayer`/`Play`/`GetDuration` |
| `mst10_research/eu_work/T-MST10PDEUC/extracted/exe/InfoLink/lib/libSefLegacyEmp.so` | `a893c3213cadbd6ce1614480bf5b395b80637ba8834617aa6a0b837b76663ae0` | SEF backend target names, `CSefBase::Open`/`Execute` |
| `/tmp/opencode/cmk_ghidra/all_decoded/appext/infolink/manager/Common/core.js` | `357528735d2a8b8c6d95e84e19d0811a481395093b94955c05ea9284a3d9b220` | decoded Apps Framework factories `plugin()` / `plugin2()` |
| `/tmp/opencode/cmk_ghidra/all_decoded/appext/infolink/manager/Common/service.videocore.js` | `c9deabe5c0ce5995f50aa80d0424df9c0897783cf82b9afd1668e34a4f30082c` | decoded 2011/2012 SEF-vs-direct branch and `Execute` call shapes |
| `/tmp/opencode/cmk_ghidra/decoded_CPlayerController.js` | `ca1f6b5b1da19bee928a4d81c4e15189784d866f22b3c46bc737b6c741a02661` | decoded direct `clsid:SAMSUNG-INFOLINK-PLAYER` usage |
| `/tmp/opencode/cmk_ghidra/all_decoded/appext/infolink/manager/Common/service.imagecore.js` | `54f9077b920a18fc4e16a8c34a6d43abff23cbd77ff9a65aee706715fe81487b` | decoded `plugin2("Player", ...)` reuse for SEF image viewer |

Логи декомпиляции: `/tmp/opencode/widgetengine_jsext_decompile.log`, `/tmp/opencode/player_plugin_stage2_decomp2.txt`, `/tmp/opencode/scopeC/player_decomp3.txt`. Для `libSefLegacyEmp.so` и `libPlayerPlugin.so` Ghidra использует image base `+0x10000`; ниже указаны оба адреса, где это важно.

## 2. Player-related функции и таблицы регистрации

### 2.1. WidgetEngine не регистрирует глобальный `Player`

`jxInitializeJSExtensions(ExecState*, void*, char*)` по адресу `0x4b278` вызывает только `jxInitEXWindow`, `jxInitWidgetPrototype`, `jxInitManagerWidgetPrototype`, `jxInitWidgetEventPrototype`, `jxInitWidgetWindowPrototype`, `jxInitFileSystemPrototype` (`0x4c674`) и `jxInitFilePrototype`. Глобального `Player` в списке нет.

Это объясняет подтверждённый на ТВ результат `window.Player is unavailable` и означает, что поиск `window.Player` не является корректной точкой входа. Статус: `REA_VERIFIED`; отсутствие `window.Player` на ТВ — `CONFIRMED_ON_TV`.

### 2.2. Прямой NPAPI OBJECT

Decoded `CPlayerController.js:582-592` создаёт `<OBJECT id='pluginObjectPlayer' classid='clsid:SAMSUNG-INFOLINK-PLAYER' ...>` и затем (`decoded_CPlayerController.js:195`) вызывает `ePlayerPlugin.Play(tUrl)`. Фабрика `Common/core.js:323-336` (`plugin(name)`) строит OBJECT с `classid="clsid:SAMSUNG-INFOLINK-" + name`, где `PLAYER` входит в `arrPluginList` (`core.js:498-502`).

Статус маршрута: `REA_VERIFIED`. Реальный прогон действия 10 подтвердил, что ordinary widget на UE32ES6307 создаёт такой OBJECT и что `Play`, `InitPlayer`, `StartPlayback`, `ResumePlay`, `Pause`, `Resume`, `Stop`, `GetDuration` имеют `typeof=function` — `CONFIRMED_ON_TV`. Работоспособность самих команд, событий и путей URL остаётся `UNCONFIRMED`: ни один метод не вызывался.

### 2.3. SEF OBJECT и 2012-ветка прошивки

Decoded `service.videocore.js:762-775`: если firmware version содержит `2011` или `2012`, firmware устанавливает `bSEFPlugin = true` и получает `ePlayer = $.sf.plugin2('Player', options)`; иначе используется `$.sf.plugin('PLAYER', options)`.

`$.sf.plugin2()` (`core.js:382-405`) создаёт generic SEF OBJECT:

```html
<OBJECT id="_sef_id_Player" classid="clsid:SAMSUNG-INFOLINK-SEF" ...></OBJECT>
```

и вызывает `plugin.Open(name, "1.000", name)`. При `bSEFPlugin === true` decoded firmware **не** вызывает `ePlayer.InitPlayer()` как обычный метод. Она вызывает `ePlayer.Execute("InitPlayer", url)` (`service.videocore.js:163`) и `ePlayer.Execute("StartPlayback", time)` (`service.videocore.js:185`), а события связывает с тем же OBJECT (`ePlayer.OnEvent = ...`), не с `window.Player`.

Decoded `service.imagecore.js:610-613` подтверждает ту же схему: `eIVPlugin.Open('Player','1.000','Player')` на generic SEF OBJECT. UE32ES6307 — 2012-модель, поэтому этот путь является ожидаемой архитектурой. Статус архитектуры: `REA_VERIFIED`. На ТВ подтверждены создание generic SEF OBJECT, типы `Open`/`Execute` как `function` и возвращаемое значение `1` для `Open("Player","1.112"/"1.000","Player")` — `CONFIRMED_ON_TV`. `HasMethod`/`SefClientHasMethod` и PLAYER-методы на этом OBJECT не экспонируются как own properties; это не опровергает вызов команд через строковые аргументы `Execute`, но принятие конкретных команд остаётся `UNCONFIRMED`.

### 2.4. Нативный Player plugin и SEF backend

`libPlayerPlugin.so`: `NPP_GetScriptableInstance @0x14d84` → `CPlugin::GetScriptableObject()`; API предоставляется как scriptable NPAPI OBJECT, а не как глобальный JS-конструктор. Методы: `CPlPlayer::InitPlayer @0x14ef8` (raw `0x4ef8`), `CPlPlayer::Play @0x1588c` (raw `0x588c`), `CPlPlayer::GetDuration @0x19a3c` (raw `0x9a3c`). Строки имён: `Play` @`0x1a99c`/`0x1ab40`/`0x1abe0`, `GetDuration` @`0x1aaec`/`0x1ac3c`, `StartPlayback` @`0x1ab48`/`0x1abd0`, `InitPlayer` @`0x1ab58`/`0x1abc4`, `ResumePlay` @`0x1ac00`, `Open` @`0x1afd4`.

`libSefLegacyEmp.so`: `NSPlPlayer::CSefBase::Open @0x28244` (raw `0x18244`) до 5 раз вызывает `sef::CSefPluginWrapper::Open(this, name, version, target)`; `NSPlPlayer::CSefBase::Execute @0x293cc` (raw `0x193cc`) пересылает именованную команду в backend. Target `Player` зарегистрирован в таблице имён SEF рядом с `ContentsMgr`, `FileSystem`, `Storage`. Статус: `REA_VERIFIED`.

Успешный `Open()` на ТВ (`CONFIRMED_ON_TV`) означает только регистрацию плагина, а не работоспособность команд.

## 3. Предполагаемая архитектура Player API

```text
widget context (legacy WebKit)
  ├─ window.Player / self.Player / top.Player   → НЕ создаётся WidgetEngine
  ├─ sf.service.VideoPlayer / webapis.avplay    → API других поколений, не этот путь
  └─ <OBJECT> scriptable NPAPI/SEF
       ├─ clsid:SAMSUNG-INFOLINK-PLAYER         → прямой plugin (Play/InitPlayer/...)
       └─ clsid:SAMSUNG-INFOLINK-SEF
            └─ Open("Player", "1.000"/"1.112", "Player")
                 └─ Execute("InitPlayer"|"StartPlayback"|...)
                 └─ OnEvent / OnRenderError / ... на том же OBJECT
```

Вывод: на 2012-прошивке практический путь — generic SEF OBJECT, `Open("Player", ...)`, затем `Execute` на этом же OBJECT. `window.Player` не является частью архитектуры. Статус архитектурного вывода: `REA_VERIFIED`. На UE32ES6307 подтверждены отсутствие `window.Player`, наличие generic SEF OBJECT и обоих `Open()`-вызовов (`CONFIRMED_ON_TV`); acceptance команд `Execute("InitPlayer"|...)` и события остаются `UNCONFIRMED`, пока команды не были вызваны.

## 4. Связь с ContentsMgr

Оба API (`ContentsMgr` и `Player`) — SEF target names, открываемые через тот же generic SEF OBJECT (`plugin2`). ContentsMgr подтверждён на ТВ; для Player подтверждено, что `Open()` возвращает `1` для версий `1.112` и `1.000`. В widget context нет `$.sf.plugin`/`$.sf.plugin2`, поэтому OBJECT создаётся напрямую, без вызова фабрики. Общая фабрика `plugin2` не делает allowlist-проверок (`core.js:384`), но это не доказывает реальные права widget на Player-команды. Статус связи: `REA_VERIFIED` на уровне кода, `CONFIRMED_ON_TV` для `Open()`, `UNCONFIRMED` на уровне прав на команды.

## 5. Изолированный диагностический этап

Новый экран `player-api-discovery.html` отделён от рабочего USB Browser; его модуль не импортирует и не изменяет `contentsmgr-media.js` / `contentsmgr-media-screen.js`.

| Действие | Что делает | Что НЕ делает |
|---|---|---|
| 01 | создаёт `sessionId=PAD-YYYYMMDD-HHMMSS-NNNNNN` | не вызывает API |
| 02 | `typeof` для `Player`, `window.Player`, `self.Player`, `top.Player`, `sf.service.VideoPlayer`, `webapis.avplay`, `Common.API.Plugin`, `$.sf.plugin`, `$.sf.plugin2` | не вызывает найденные функции |
| 03 | enumerates own properties & types present candidates | не читает значения геттеров вне `typeof` guard |
| 04 | inspects `prototype` / `__proto__` в независимых guard | не предполагает поддержку modern JS |
| 05 | типы SEF factories | не вызывает `plugin()` / `plugin2()` |
| 06 | создаёт `<OBJECT classid="clsid:SAMSUNG-INFOLINK-SEF">` | не делает `Open`, `Execute` |
| 07 | `Open("Player","1.112","Player")` | `Execute` и playback-команды не отправляются |
| 08 | отдельный OBJECT + `Open("Player","1.000","Player")` | то же ограничение |
| 09 | enumerates surface opened SEF: `Open`, `Execute`, `HasMethod`, `Play`, `InitPlayer`, `StartPlayback`, `Pause`, `Resume`, `Stop`, `GetDuration`, `OnEvent`, event names | только `typeof`; ни один метод не вызывается |
| 10 | создаёт `<OBJECT classid="clsid:SAMSUNG-INFOLINK-PLAYER">` и инспектирует surface | `Open`/`Execute`/playback не вызываются |
| 11 | пишет полный лог через `runtime.log` и на экран; при включённом Bridge завершает сессию и отправляет итоговый report | не вызывает playback-команды; при недоступном Collector остаётся локальным |

Каждая операция обёрнута в независимый `try/catch`; отсутствие `Object.keys`, `__proto__`, `self`, `top`, `sf`, `webapis` или `$` фиксируется как наблюдение, а не как прерванное действие. PC Mock Mode не вставляет OBJECT и не вызывает `Open`. Во время real TV mode результат помечается `CONFIRMED_ON_TV`, в QA — `STUB_ONLY`.

Теперь реализован односторонний Debug Bridge (`docs/architecture/DEBUG_BRIDGE.md`). Он выключен по умолчанию и включается только явной конфигурацией или параметром `?collector=http://<PC-IP>:8766`. Каждое действие 01…11 отправляет `ACTION_START` и `ACTION_RESULT`; действия 02/03/04/09 дополнительно отправляют структурированные `GLOBAL_TYPES`, `OWN_PROPERTIES`, `PROTOTYPE_SHAPE` и `PLAYER_SURFACE`; действие 11 завершает сессию `SESSION_END` и отправляет `report.json`. Ошибки или недоступность Collector не прерывают диагностику: события остаются в памяти в пределах лимита очереди, экран продолжает работать. Никакие Play/InitPlayer/StartPlayback/Pause/Resume/Stop/Execute не вызываются.

## 6. Изменённые файлы

- `tv/shell/orsay/player-api-discovery.html` — новый отдельный экран.
- `tv/shell/orsay/css/player-api-discovery.css` — 960×540, manual scroll, без `overflow:auto`.
- `tv/shell/orsay/js/runtime/player-api-discovery.js` — изолированная модель диагностики.
- `tv/shell/orsay/js/runtime/player-api-discovery-screen.js` — единственный `input:key` controller.
- `tv/shell/orsay/js/sections.js` — пункт меню `player-api-discovery` в группе `Состояние`.
- `tv/shell/orsay/build-zip.sh` — новый HTML включён в ZIP.
- `tv/shell/orsay/tests/audit/player-api-discovery-audit.js` — 29 static/VM проверок.
- `tv/shell/orsay/tests/visual-qa/player-api-discovery-qa.js` — 19 QA-stub проверок (включая inert-режим Bridge).
- `tv/shell/orsay/js/runtime/debug-bridge.js` — ES5 one-way transport.
- `tv/shell/orsay/js/debug-bridge-config.js` — конфигурация Collector (по умолчанию отключён).
- `debug/svyatogor_debug_collector.py` — PC Collector, stdlib only.
- `tests/debug/test_debug_collector.py` — 12 HTTP-тестов Collector.
- `tv/shell/orsay/tests/audit/debug-bridge-audit.js` — 23 проверки Bridge.
- `tv/shell/orsay/tests/audit/debug-bridge-integration-audit.js` — 12 проверок интеграции.
- `tv/shell/orsay/tests/audit/debug-bridge-end-to-end-audit.js` — 6 проверок сквозного приёма реальным Collector.
- `docs/architecture/DEBUG_BRIDGE.md` — архитектура, запуск, форматы, безопасность.
- `docs/research/PLAYER_API_DISCOVERY.md` — этот отчёт.

Рабочие модули Stage 2 (`contentsmgr-media.js`, `contentsmgr-media-screen.js`) не изменялись. Безопасный USB Browser, FileSystem, MP3-фильтр и input handlers сохранены.

Собранный артефакт: `tv/shell/orsay/Widget/Svyatogor_1_10_6_debug_bridge_configured_Europe_20261129.zip`, размер `446799`, SHA-256 `499a4ca42f9c59a4a032afc6ad7b128e659b505dad857d6a8cff7333d0d19571`. В ZIP присутствуют HTML/CSS discovery, `js/runtime/debug-bridge.js`, `js/debug-bridge-config.js`, оба JS-модуля discovery, обновлённый `js/sections.js` с пунктом меню `player-api-discovery` (`group=1`, `item=4`) и неизменные Stage 2 модули. `widgetlist.xml` обновлён только потому, что для установки нового этапа TV должен скачать новый ZIP: URL и `compression size` синхронизированы с артефактом. В этом ZIP конфиг уже включён (`enabled: true`, `http://192.168.88.254:8766`, токен только в заголовке); если конфиг правится в исходниках, ZIP нужно пересобирать заново. Токен в ZIP не коммитить и не публиковать.

## 7. Результаты тестов (PC)

| Проверка | Результат |
|---|---|
| `node --check` всех новых JS, `sh -n build-zip.sh` | PASS |
| `player-api-discovery-audit.js` | 29/29 |
| `player-api-discovery-qa.js` | 19/19, `stubOnly=true`, 0 console/page errors |
| `debug-bridge-audit.js` | 24/24, VM+fake XHR, `STUB_ONLY` |
| `debug-bridge-integration-audit.js` | 12/12, VM+fake XHR, `STUB_ONLY` |
| `debug-bridge-end-to-end-audit.js` | 6/6, реальный Collector + VM widget, `CONFIRMED_IN_CODE` |
| `python3 -m unittest discover -s tests/debug` | 12/12, реальный loopback HTTP, `CONFIRMED_IN_CODE` |
| `contentsmgr-media-audit.js` | 41/41 |
| `contentsmgr-media-qa.js` | 24/24 |
| `contentsmgr-probe-audit.js` | 14/14 |
| `contentsmgr-device-enum-audit.js` | 19/19 |
| `contentsmgr-device-enum-qa.js` | 20/20 |
| `widget-manager-diagnostics-audit.js` | 10/10 |
| `widget-manager-diagnostics-qa.js` | 5/5 |
| `native-read-audit.js` | 15/15 |

QA-факстуры и VM/fake-XHR успех имеют статус `STUB_ONLY`; локальный HTTP-приём через `127.0.0.1` имеет статус `CONFIRMED_IN_CODE`. Реальный прогон на UE32ES6307 (сессия `PAD-20261129-233437-860096`) подтвердил XHR-транспорт на ТВ и приём Collector: `CONFIRMED_ON_TV` / `CONFIRMED_ON_PC`, подробности — раздел 8. Известные незавершённые проверки `application-runtime-audit.js` (15/17) и `sections-qa.js` (waitForFunction timeout) являются пре-existing и к этому этапу отношения не имеют.

## 8. Реальный прогон на UE32ES6307

Сессия `PAD-20261129-233437-860096`, запущена 2026-11-29 23:34:37 +03:00. Collector принял полную последовательность:

- `debug/sessions/PAD-20261129-233437-860096/events.jsonl` — 28 событий, sequence 1…28.
- `debug/sessions/PAD-20261129-233437-860096/report.json` — финальный `status: CONFIRMED_ON_TV`, `safety: no playback or state-changing Player command was sent`, `event_count: 28`.
- `metadata.json` создан при первом событии; `errors.log` без ошибок приёма. Счётчики моста: `events_failed: 0`, `events_dropped: 0`, `events_accepted: 25`, `events_queued: 27`; `report.json` записан отдельным POST `/api/report`.
- `Bridge: ENABLED · READY · XMLHttpRequest` на экране ТВ; `timestamp_tv` сохранён, `received_at_pc` добавлен Collector.
- Статус XHR+POST+заголовок токена на этом endpoint: `CONFIRMED_ON_TV`; статус приёма и файлов на ПК: `CONFIRMED_ON_PC`.
- `firmware_version` в отчёте пустой: значение недоступно этому диагностическому экрану; модель 2012 года не выводится из этого поля.

Подтверждённые на ТВ наблюдения (`CONFIRMED_ON_TV`):

- `Player`, `window.Player`, `self.Player`, `top.Player`, `sf.service.VideoPlayer`, `webapis.avplay`, `$.sf.plugin`, `$.sf.plugin2` — `typeof=undefined`; доступен только `Common.API.Plugin` (`function`).
- Generic SEF OBJECT `clsid:SAMSUNG-INFOLINK-SEF` создаётся; `Open` и `Execute` — `function`; `HasMethod`/`SefClientHasMethod` — `undefined`.
- `Open("Player","1.112","Player")` и `Open("Player","1.000","Player")` вернули `1`, без исключения; `Execute` не вызывался.
- После Open surface generic SEF OBJECT не изменился: PLAYER-методы не экспонируются как own properties.
- Direct OBJECT `clsid:SAMSUNG-INFOLINK-PLAYER` создаётся (`typeof=function`, 32 own DOM-свойства); `Play`, `InitPlayer`, `StartPlayback`, `ResumePlay`, `Pause`, `Resume`, `Stop`, `GetDuration` — `function`. Ни один не вызван.
- Safety-строка отчёта подтверждает: ни один playback/state-changing Player-команда не отправлена.

Оставшиеся `UNCONFIRMED` гипотезы:

- Принятие `Execute("InitPlayer"|"StartPlayback"|...)` generic SEF OBJECT и события `OnEvent`/`OnRenderingComplete` на нём.
- Работоспособность direct OBJECT методов с реальным URL: playback, seek, pause, duration, events, stream opening.
- Соответствие `GetMetadataFieldCount raw=-1` какому-либо Player/ContentsMgr API; метаданные пока не работают и не являются доказательством отсутствия API.
- Любая версионная политика `1.000` против `1.112` помимо факта, что оба `Open()` вернули `1`.

Playback-код по-прежнему не добавляется: подтверждён только surface, а не поведение команд.

## 9. Инструкция для UE32ES6307

1. На ПК запустить Collector: `SVYATOGOR_DEBUG_TOKEN='local-token-here' python3 debug/svyatogor_debug_collector.py --lan`. Запомнить напечатанные LAN IP, port и путь данных.
2. Установить собранный ZIP обычным способом.
3. Открыть `section-system.html?group=1&item=4&collector=http://<PC-IP>:8766` (пункт **Player API Discovery**) или выбрать пункт меню вручную. Токен в URL не указывать: он задаётся в `js/debug-bridge-config.js` или переменной окружения Collector.
4. Убедиться, что `MODE = UE32ES6307 · TV`, а не `PC MOCK`, и `DEBUG BRIDGE = ENABLED · READY`.
5. Нажимать ENTER на строках 01…11 **по порядку**. UP/DOWN двигают выбор, YELLOW/BLUE листают по 10 строк.
6. Проверить на ПК `sessions/<session-id>/events.jsonl` и `report.json`; вернуть в чат оба: session ID и полный DIAGNOSTIC LOG с экрана.

Никакая команда воспроизведения в панели `DISCOVERY` не отправляется. Если `Open()` не сработает или OBJECT не создастся, экран покажет `BLOCKED`, `OPEN THREW` или `OBJECT NOT CREATED`, и это будет полезный результат. Если Bridge недоступен, экран покажет `DISABLED · NO_TRANSPORT` и диагностика продолжится локально; сетевой результат останется `UNCONFIRMED`.

## 10. Точные строки лога, которые нужно вернуть с ТВ

Минимально необходимые строки (всё, что начинается с `SESSION`, `MODE`, `SAFETY`, `CLASSIFICATION`, а также блоки `[globals]`, `[own-props]`, `[prototype]`, `[factories]`, `[create-sef]`, `[open-doc]`, `[open-fw]`, `[post-open]`, `[direct-object]`, `[log]`):

```text
SESSION PAD-YYYYMMDD-HHMMSS-NNNNNN
MODE UE32ES6307 TV
BRIDGE ENABLED · READY · XMLHttpRequest · queued=N · sent=N
SAFETY no Play / InitPlayer / StartPlayback / Pause / Resume / Stop / Execute call was sent
CLASSIFICATION TV observations=CONFIRMED_ON_TV; static findings=REA_VERIFIED; source checks=CONFIRMED_IN_CODE; PC harness=STUB_ONLY; hypotheses=UNCONFIRMED
[session] CONFIRMED_ON_TV · SESSION
[globals] CONFIRMED_ON_TV · GLOBALS ENUMERATED
Player=typeof=undefined
window.Player=typeof=undefined
self.Player=typeof=...
top.Player=typeof=...
sf.service.VideoPlayer=typeof=...
webapis.avplay=typeof=...
Common.API.Plugin=typeof=...
$.sf.plugin=typeof=...
$.sf.plugin2=typeof=...
[own-props] CONFIRMED_ON_TV · OWN PROPERTIES ENUMERATED
[prototype] CONFIRMED_ON_TV · PROTOTYPE SHAPE ENUMERATED
[factories] CONFIRMED_ON_TV · FACTORY SHAPE ENUMERATED
[create-sef] CONFIRMED_ON_TV · OBJECT CREATED · NOTHING OPENED
[open-doc] CONFIRMED_ON_TV · OPEN RETURNED · NO PLAYBACK COMMAND
[open-fw] CONFIRMED_ON_TV · OPEN RETURNED · NO PLAYBACK COMMAND
[post-open] CONFIRMED_ON_TV · POST-OPEN SURFACE ENUMERATED
Open=function
Execute=function
HasMethod=function
Play=function/undefined
InitPlayer=function/undefined
StartPlayback=function/undefined
Pause=function/undefined
Stop=function/undefined
GetDuration=function/undefined
OnEvent=object/function/undefined
[direct-object] CONFIRMED_ON_TV · OBJECT CREATED · NOTHING OPENED
[log] CONFIRMED_ON_TV · DIAGNOSTIC LOG WRITTEN
```

Если какая-то строка отличается (например `OPEN THREW`, `BLOCKED · OPEN ABSENT`, `OBJECT NOT CREATED`), вернуть именно её. Не нужно отправлять скриншот вместо текста: важен каждый `typeof` и session ID.

При включённом Bridge на ПК дополнительно проверяется последовательность в `events.jsonl`: `SESSION_START`, 11 пар `ACTION_START`/`ACTION_RESULT`, события `GLOBAL_TYPES`, `OWN_PROPERTIES`, `PROTOTYPE_SHAPE`, `PLAYER_SURFACE`, финальное `SESSION_END` и отдельный POST `/api/report`. Точный список и форматы — в `docs/architecture/DEBUG_BRIDGE.md`, раздел 6. Наличие всех этих событий на ПК после реального запуска на UE32ES6307 даёт статус `CONFIRMED_ON_PC`.

## 11. Критерий завершения

Критерий этапа выполнен: на UE32ES6307 подтверждены Registration-поверхность (generic SEF `Open` → `1`; direct NPAPI OBJECT с PLAYER-методами) и полная последовательность диагностических событий, принятая Collector без ручного копирования лога (`CONFIRMED_ON_PC`). Отдельно остаются `UNCONFIRMED` принятие команд `Execute(...)` и поведение direct-методов с реальным медиа: один только не выбросивший исключение `Open()` доказательством работоспособности не является. Playback-код на этом этапе не добавлялся; ограниченный пользователь-gated probe появился отдельно в §12.

## 12. Нативная реализация Player и экспериментальный `PLAYER NATIVE PROBE`

### 12.1 Что удалось установить статически

Все адреса ниже — из прошивки `T-MST10PDEUC` для этого поколения Orsay. Адреса с префиксом `0x1xxxx` — те же функции в сохранённой декомпиляции Ghidra (`image base + 0x10000`); в скобках указан image-relative адрес из dynamic symbol table.

| Факт | Статус | Доказательство |
| --- | --- | --- |
| CLSID `clsid:SAMSUNG-INFOLINK-PLAYER` регистрируется в WebKit NPAPI-слое | `REA_VERIFIED` | `appext/WidgetEngine/libwebkit2gtk-3.0.so.0.8.0`, строки registry table около `strings -n 4830…4880`: `clsid:SAMSUNG-INFOLINK-NNAVI`, `clsid:SAMSUNG-INFOLINK-PLAYER`, `clsid:SAMSUNG-INFOLINK-SCREEN`; MIME `application/player` там же около строки 3373 |
| Реализация direct-методов находится в `libPlayerPlugin.so` | `REA_VERIFIED` | REA `inspect_native_exports`: Evidence `ev_f9fa41c78016492dfdbb317ff82845548699cfe74574aeda471f1d8f50586bdf`, summary `ev_de1b2d414d8ee0beef575a688dfef35b0e0d2da58ec35c401f32f10be8c1cc17`, SHA-256 `67aeb22e2f31386308c775e2809cb039da41473476689ba8b98bc08644b74549`, ARM ELF32, 161 export; локальный `nm -D -C` даёт те же символы |
| Generic SEF реализован через `libSefPlugin.so` + `libSefClient.so` | `REA_VERIFIED` | `nm -D -C`: `libSefClient.so`: `sef::CSefPluginWrapper::Open` @`0x193ac`, `Execute(5 string)` @`0x1961c`, `Execute(11 string)` @`0x1999c`; `libSefPlugin.so` имеет `sef::CSefPluginImpl::getProperty/setProperty/OnEvent` и не Определяет Player-методы |
| Direct Player внутри себя тоже выходит в SEF-_backend | `REA_VERIFIED` | `/tmp/opencode/player_plugin_stage2_decomp2.txt:133-183`: `CPlPlayer::InitPlayer` собирает `CSefBase::Execute("InitPlayer", url, "", "", "")`; в `libPlayerPlugin.so` есть `NSPlPlayer::CSefBase::Open/Execute/GetInteger` |

Сигнатуры, установленные из декомпиляции и firmware JS (не из одного только SDK):

| JS-вызов | Нативная функция | SEF-кортеж | Аргументы и возврат |
| --- | --- | --- | --- |
| `InitPlayer(url)` | `NSPlPlayer::CPlPlayer::InitPlayer(_NPPluginObjInfo*, char*)` @`0x14ef8` (`0x4ef8`) | `("InitPlayer", url, "", "", "")` | Одна строка `url`; `true`, если `GetInteger(...) == 1`. Только инициализация, без старта воспроизведения |
| `StartPlayback([time])` | `CPlPlayer::StartPlayback(_NPPluginObjInfo*, int)` @`0x153e4` (`0x53e4`) | `("StartPlayback", decimal time, "", "", "")` | Ноль аргументов разрешено dispatcher’ом и означает `time = 0`; number converts to int. Возвращает boolean |
| `Play(url)` | `CPlPlayer::Play(_NPPluginObjInfo*, char*)` @`0x1588c` (`0x588c`) | `("Play", url, "", "", "")` | Одна строка `url`; boolean из integer |
| `Stop()` | `CPlPlayer::Stop(_NPPluginObjInfo*)` @`0x15d18` (`0x5d18`) | `("Stop", "", "", "", "")` | Ноль аргументов; boolean. Документация требует `Stop` перед выходом |
| `Pause()` / `Resume()` | @`0x161ac` / `0x16640` (`0x61ac` / `0x6640`) | `("Pause"/"Resume", "", "", "", "")` | Ноль аргументов; boolean |
| `ResumePlay(url[, time])` | @`0x16ad4` (`0x6ad4`) | SEF-команда не подтверждена | Dispatcher требует 2 NP-аргумента: string + int/double. В документе `PLAYER_172` отсутствует |
| `GetDuration()` | @`0x17d18` (`0x7d18`) | `("GetDuration", "", "", "", "")` | Документация: number seconds, `-1` при ошибке. Нативная обёртка: boolean + output `uint*`; расхождение остаётся `UNCONFIRMED` |

Dispatcher NPAPI в декомпиляции (`/tmp/opencode/player_plugin_stage2_decomp2.txt:1514-1700`) показывает TypeScript-независимые ограничения: `Play`/`InitPlayer` принимают ровно один NPVariant строки (`type 5`), `StartPlayback` принимает 0 или 1 number (`type 3`/`4`), `Stop`/`Pause`/`Resume` требуют 0 аргументов, `ResumePlay` — 2. Произвольные аргументы не отправляются.

Реальные вызовы в firmware JS (`CONFIRMED_IN_CODE`):

- `Common/service.videocore.js:163` — `ePlayer.Execute("InitPlayer", url)`; `:172` — `ePlayer.InitPlayer(url)`.
- `:185` / `:194` — `Execute("StartPlayback", time)` / `StartPlayback(time)`.
- `:210` — `ePlayer.Play(url)`; `:225` — `ResumePlay(url, sec)`.
- `:360` / `:364` — `GetDuration` через SEF и напрямую.
- `:769-806` — выбор generational route: 2011/2012 → `$.sf.plugin2("Player", options)` (SEF), старые ветки → direct OBJECT.
- `:789` — создание `clsid:SAMSUNG-INFOLINK-PLAYER`; `Common/core.js:390` и `:405` — создание SEF OBJECT и `plugin.Open(name, "1.000", name)`.
- `:817-828` — event properties direct object; `VideoCore.SEF_EventType` в `:17-38`: `RENDER_ERROR=6`, `RENDERING_COMPLETE=8`, `STREAM_INFO_READY=9`, `CURRENT_DISPLAY_TIME=14`, `RESOLUTION_CHANGED=17`.
- Строки callback-свойств в `libPlayerPlugin.so`: `OnAuthenticationFailed`, `OnBufferingComplete`, `OnBufferingProgress`, `OnBufferingStart`, `OnConnectionFailed`, `OnCurrentPlayTime`, `OnNetworkDisconnected`, `OnRenderError`, `OnRenderingComplete`, `OnResolutionChanged`, `OnStreamInfoReady`, `OnStreamNotFound` (и дополнительные ad/bitrate/subtitle).

Документация `PLAYER_172` (`DOCUMENTED_MST10`, PDF из official CloudFront, не локальный файл) подтверждает `Open("Player","1.112","Player")`, `Execute("Play", url)`, `InitPlayer(url)` → always `true`, `StartPlayback()` без параметров и `Stop()` перед выходом. Для UE32ES6307 версии `1.112` и `1.000` обе дали `Open → 1` физически, но различие в поведении остаётся `UNCONFIRMED`. Принятие конкретного локального пути `/dtv/usb/sda/...` также остаётся `UNCONFIRMED`: обёртка только заменяет `&amp;` на `&`, native слой не делает `file://`/`$USB_DIR`-преобразований.

### 12.2 Что добавлено в проект

- `tv/shell/orsay/js/runtime/player-native-probe.js` — отдельный ES5-модуль с семью action rows в панели `PLAYER NATIVE PROBE`.
- `player-api-discovery.html` — подключение модуля, скрытый контейнер OBJECT создаётся динамически, новая секция и карточка `PANEL`.
- `player-api-discovery-screen.js` — один и тот же `input:key` маршрут; `RED` переключает `DISCOVERY`/`NATIVE PROBE`; GREEN остаётся refresh; YELLOW/BLUE — ручная прокрутка по 10 строк; CSS `overflow:auto` не используется.
- `css/player-api-discovery.css` — ширины колонок и логирование для обеих панелей.
- Новые аудиты: `player-native-probe-audit.js` (29 проверок) и `player-native-probe-integration-audit.js` (10 проверок).
- `player-api-discovery-qa.js` расширен до 23 проверок, включая панель probe и PC Mock.

Безопасность в коде:

1. Ни один Player-метод не вызывается при загрузке страницы или при переключении панели.
2. `InitPlayer`, `StartPlayback`, `GetDuration`, `Stop` находятся в `SIGNATURE_PLANS`; каждый план содержит точный `method`, точный `args` и источник. Нет ветки «вызвать с тем, что есть».
3. До `InitPlayer` и до `StartPlayback` выполняется проверка одного ожидаемого файла: сначала через `ContentsMgrMedia.getSummary()` (если USB Media Browser уже загружен), иначе одним `FileSystem.readDir("/dtv/usb/sda/АнимациЯ")`; сканируются только эта директория и только имя `АнимациЯ - Ильич.mp3`.
4. Callback-и назначаются только из подтверждённого списка event properties firmware и только внутри user-gated `InitPlayer`; каждое событие пишется в `CALLBACK EVENTS RECEIVED` и отправляется в Bridge как `PLAYER_EVENT`.
5. `Execute()` не вызывается ни в одном плане и ни в одной ветке кода. Generic SEF в действии 02 только перечисляет `typeof`.
6. PC Mock остаётся инертным: `STUB_ONLY`, без OBJECT, без вызовов и без чтения USB.

### 12.3 Что уже проверено на ПК и что ещё предстоит на UE32ES6307

`CONFIRMED_ON_PC` (только harness): ES5-синтаксис, 7 actions, lifecycle OBJECT, блокировка неподтверждённых сигнатур, точные аргументы `InitPlayer`, zero-arg `StartPlayback`, optional `GetDuration`, `Stop` после старта, сбор callback-ов, исключения, отсутствие `Execute`, отсутствие изменений в `contentsmgr-media.js` / `contentsmgr-media-screen.js`, полная цепочка Bridge → `/api/events` с токеном только в `X-Svyatogor-Token`.

`UNCONFIRMED` (на физическом ТВ ещё не запускалось): сам вызов `InitPlayer`, запуск звука, получение реальных callback-ов, `GetDuration`, принятие локального пути и завершение через `Stop`. Статус `CONFIRMED_ON_TV` в коде означает «наблюдение на ТВ, если действие запущено на ТВ»; до физического прогона ни один playback-результат не повышается.

### 12.4 Повторение на UE32ES6307

1. Запустить Collector: `SVYATOGOR_DEBUG_TOKEN='<токен>' python3 debug/svyatogor_debug_collector.py --lan`.
2. Установить свежий ZIP `tv/shell/orsay/Widget/Svyatogor_1_10_9_callback_contract_Europe_20261130.zip` (SHA-256 `b22850c53730759168f23fc4a53ba45817708984e32f951ba33e4789623db355`, size `459148`); открыть diagnostic menu: `section-system.html?group=1&item=4` (Bridge включается конфигом или `?collector=http://<PC-IP>:8766`; токен в URL не писать).
3. В панели `DISCOVERY` выполнить 01–11 как раньше — получить session ID и зафиксировать surface.
4. Нажать `RED`; убедиться, что карточка `PANEL = NATIVE PROBE` и видны 7 строк. **Ничего не запускается автоматически.**
5. Нажимать ENTER строго по порядку 01→07. 01/02/03 — read-only/lifecycle. 04–06 — state-changing, каждая показывает точные аргументы до выполнения. Стоп при любом `BLOCKED` или нестабильности; не повторять автоматически.
6. 07 пишет полный probe report в `DIAGNOSTIC LOG` и отправляет `PROBE_REPORT` в тот же session Collector. Возвратить в чат session ID, полный лог обеих панелей и путь session на ПК.
7. Только после физического прогона статусы методов можно пересмотреть: `CONFIRMED_ON_TV` для реально принятых команд, `UNCONFIRMED` для неподтверждённых.

Если ТВ зависнет, перезагрузится или воспроизведение начнёт повторяться — прекратить эксперимент, не перезапускать actions 04–06 и зафиксировать последний экран/событие.

### 12.5 Собранный артефакт

- ZIP: `tv/shell/orsay/Widget/Svyatogor_1_10_9_callback_contract_Europe_20261130.zip`.
- SHA-256: `b22850c53730759168f23fc4a53ba45817708984e32f951ba33e4789623db355`.
- Размер: `459148` байт.
- `tv/shell/orsay/widgetlist.xml` обновлён: `compression size="459148"`, download URL указывает на архив `Svyatogor_1_10_9_callback_contract_Europe_20261130.zip`; description отмечен как `Player Native Probe callback contract`.
- Проверено: XML разбирается, объявленный размер совпадает с файлом, в архиве есть `js/runtime/player-native-probe.js`, `player-api-discovery.html`, `css/player-api-discovery.css`, `js/debug-bridge-config.js`; тесты в ZIP не включены.
- Токен в `js/debug-bridge-config.js` оставлен прежним: новый токен не был передан. Перед широким распространением его нужно заменить и пересобрать ZIP вместе с Collector-окружением.

### 12.6 Первый реальный прогон панели и исправления

Сессия `PAD-20261130-001239-937806` (22 события, sequence 1…22, `timestamp_tv` сохранён, `received_at_pc` добавлен) дала два важных отрицательных результата:

1. **Проверка файла не использовала рабочий USB-механизм.** Старый код смотрел только `window.FileSystem` и пытался `new` только если `typeof === "function"`. На UE32ES6307 host object сообщает `typeof === "object"`, поэтому construction не выполнялась и действие 04 вернуло `BLOCKED · TEST FILE UNAVAILABLE` с `FileSystem candidate has no usable readDir`. Ни `readDir`, ни `InitPlayer` не вызывались.
2. **OBJECT создавался не так, как в уже работающем экране `DISCOVERY`.** Старый код использовал `document.createElement("object")` + `position:absolute` внутри `display:none`-контейнера. Результат — `<object id="pnp-direct-player" ...>` с 40 own properties, но `InitPlayer`/`Play`/`StartPlayback`/`Stop` имели `typeof=undefined`. В предыдущей сессии `PAD-20261129-233437-860096` тот же CLSID, вставленный через `container.innerHTML` в видимый нулевой контейнер (`width:0;height:0;overflow:hidden` + `display:block`), дал эти методы как `function`.

Исправления в `player-native-probe.js` (USB Media Browser и Discovery не изменялись):

- `verifyTestFile()` теперь повторяет проверенный алгоритм `contentsmgr-media.js`: кандидаты `FileSystem`, `window.FileSystem`, `self.FileSystem`, `top.FileSystem`; сначала прямой `readDir`, затем guarded `new` **также для объектов**; все попытки пишутся в `FILE_VERIFICATION.attempts` и в текст действия.
- `createObject()` теперь вставляет `<OBJECT ... style="width:0px;height:0px;display:block;">` через `innerHTML` в контейнер с тем же стилем, что и рабочий экран.
- Архив `1_10_8_player_native_probe_fix_Europe_20261130.zip` был собран после этих исправлений, но затем заменён на `1_10_9_callback_contract_Europe_20261130.zip`.

Статусы по сессии `PAD-20261130-001239-937806`:

| Наблюдение | Статус |
| --- | --- |
| RED-панель открыта, 7 действий доступны, 22 события приняты Collector | `CONFIRMED_ON_TV` + `CONFIRMED_ON_PC` |
| DIRECT OBJECT создан, classid и `ownPropertyCount=40` | `CONFIRMED_ON_TV` (только для старого способа вставки) |
| `InitPlayer`, `StartPlayback`, `GetDuration`, `Stop` не вызывались | `CONFIRMED_ON_TV` (safety gate сработал) |
| Callback-и не устанавливались и не приходили | `CONFIRMED_ON_TV` (отсутствие), доставка `UNCONFIRMED` |
| Реальный звук/файл через Player | `UNCONFIRMED` |
| Новый способ acquisitions OBJECT и file gate | `UNCONFIRMED_ON_TV` — проверен только PC harness |

Повтор после этого исправления: установить `1_10_9...`, заново открыть панель и выполнить 01→07 один раз. Если действие 04 снова заблокируется, вернуть `FILE_VERIFICATION.attempts` из events.jsonl; если surface снова покажет `InitPlayer=undefined`, вернуть точный `outerHTML` и сравнить со старой сессией.


### 12.7 Второй прогон: hard-kill на шаге 04

Сессия `PAD-20261130-002514-575354` (14 событий, sequence 1…14) подтвердила исправление OBJECT-вставки: `outerHTML=<object id="pnp-direct-player" classid="clsid:SAMSUNG-INFOLINK-PLAYER" style="width:0px;height:0px;display:block;">`, `typeof=function`, `InitPlayer`, `Play`, `StartPlayback`, `ResumePlay`, `Pause` — `function`. Шаги 01–03 отработали нормально.

Но при нажатии 04 (`initialize`, index 3) Svyatogor закрылся: в правом верхнем углу ТВ появилось состояние «Запуск» на пару секунд, после чего ТВ вернулся на каналы/Smart TV. `ACTION_START` для `initialize` и `FILE_VERIFICATION` до Collector не дошли — вероятно, Bridge-очередь погибла вместе с процессом. Далее в сессии есть только `playback` (index 4) с `BLOCKED · NOT INITIALIZED`: это уже состояние после перезапуска, а не результат шага 04.

Это похоже на hard-kill/abort в NPAPI, а не на обычное JS-исключение: JS-guard не закрывает виджет, а состояние «Запуск» означает перезапуск оболочки.

Причина, найденная по коду прошивки: `service.videocore.js:817-828` присваивает direct OBJECT **строковые пути** `PlayerEvtListener.OnStreamInfoReady`, а probe присваивал JS-функции. Такой несовместимый contract мог упасть при установке callback-ов/вызове `InitPlayer`.

Исправления в `player-native-probe.js`:

- `installCallbacks()` создаёт `window.PlayerEvtListener` и присваивает объекту только строки вида `PlayerEvtListener.OnXxx`; сами JS-функции живут в listener и пишут `PLAYER_EVENT`.
- Перед входом в нативный код события `ACTION_START`, `FILE_VERIFICATION_START`, `CALLBACKS_INSTALL_START` и `METHOD_CALL_START` теперь принудительно `flushBridge()`. Если виджет снова упадёт, Collector покажет последнюю фазу.
- Архив пересобран: `1_10_9_callback_contract_Europe_20261130.zip`; `widgetlist.xml` указывает на него.

Статусы:

| Наблюдение | Статус |
| --- | --- |
| Direct OBJECT methods are `function` after correct insertion | `CONFIRMED_ON_TV` |
| Hard-kill/«Запуск» на ENTER шага 04 | `CONFIRMED_ON_TV` (наблюдение пользователя) |
| `InitPlayer` принял файл или нет | `UNCONFIRMED` — выход до событий |
| Callback-строковый contract и flush-маркеры | `CONFIRMED_IN_CODE`; на ТВ `UNCONFIRMED` |
| `StartPlayback`, `GetDuration`, `Stop`, звук | `UNCONFIRMED` |

После падения не нажимать 05–07. Установить `1_10_9...`, снова выполнить 01→03, затем 04 один раз. Если «Запуск» появится снова — вернуть любые дошедшие события и подтвердить, что падение произошло именно на 04; следующим шагом отключим установку callback-ов полностью, чтобы проверить `InitPlayer` изолированно.


### 12.8 Успешный прогон Direct Player на UE32ES6307

Сессия `PAD-20261130-003627-667901` (98 событий до `ACTION_RESULT` для 07, затем playback-callback-и продолжали приходить) является первым полным подтверждением Direct NPAPI-пути на физическом ТВ.

Что реально принято и подтверждено:

- `FILE_VERIFICATION`: `FileSystem: typeof=object readDir=undefined` → `FileSystem: constructed readDir=function`; файл `/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3` найден в единственном ожидаемом каталоге через тот же native root, что и USB Media Browser. Статус: `CONFIRMED_ON_TV`.
- 12 callback-свойств назначены строками `PlayerEvtListener.OnXxx` и **не вызвали краша**. Статус контракта: `CONFIRMED_ON_TV`.
- `InitPlayer("/dtv/usb/sda/АнимациЯ/АнимациЯ - Ильич.mp3")` → `called=true`, `returned=1 (number)`, `ok=true`, результат `CONFIRMED_ON_TV · INITIALIZED`. Локальный путь принят на UE32ES6307 — `CONFIRMED_ON_TV`.
- `StartPlayback()` → `called=true`, `returned=1 (number)`, `ok=true`, результат `CONFIRMED_ON_TV · PLAYBACK TEST STARTED`.
- Callback-и пришли по назначенным строковым путям: `OnStreamInfoReady`, `OnBufferingStart`, `OnBufferingProgress(3)`, `OnBufferingComplete`,`OnCurrentPlayTime` с монотонно растущими значениями `1149 → 61648` (мс). Статус доставки: `CONFIRMED_ON_TV`.
- Пользователь подтвердил звук/воспроизведение музыки. Статус audible playback: `CONFIRMED_ON_TV` (наблюдение пользователя).
- Hard-kill на шаге 04 из предыдущей сессии больше не воспроизвёлся: исправление callback-контракта работает на ТВ.

Что осталось открытым:

- `GetDuration()` был вызван как read-only и вернул `0 (number)` сразу после старта. Противоречие между документацией (секунды/`-1`) и native wrapper (boolean + output `uint*`) **не разрешено**: статус `UNCONFIRMED`, значение не используется.
- Действие 06 (`Stop`) не выполнялось внутри Diagnostic Probe, но пользователь отдельно подтвердил вручную полный цикл `InitPlayer → StartPlayback → Stop → повторная инициализация`, а также `Pause`/`Resume`. Статус жизненного цикла: `CONFIRMED_ON_TV` (пользовательское наблюдение).
- Generic SEF `Execute` по-прежнему не вызывался и остаётся `UNCONFIRMED`.

Итог: Direct Player с CLSID `clsid:SAMSUNG-INFOLINK-PLAYER`, `InitPlayer(TEST_FILE)` → `StartPlayback()` работают, callback-и и звук подтверждены на UE32ES6307. Текущий ZIP `1_10_9_callback_contract_Europe_20261130.zip` можно считать рабочим для этого протокола; повторное воспроизведение без Stop не требуется.
