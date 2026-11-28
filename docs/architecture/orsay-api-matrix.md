# Матрица Samsung Orsay API — Svyatogor TV OS

**Цель:** зафиксировать, какие API реально существуют наlegacy-платформе Samsung (SDK 2.5–5.1, 2011–2014), как они подключаются и что можно считать подтверждённым для UE32ES6307.

## Источники

1. **Официальный архив Samsung** [`Legacy-API_References.zip`](https://d3unf4s5rp9dfh.cloudfront.net/SmartTV_Legacy/Legacy-API_References.zip), страница [API References](https://developer.samsung.com/smarttv/legacy/api-references.html). Использованные PDF:
   - `api-references/common-modules/Widget Object.pdf`
   - `api-references/common-modules/TVKeyValue Object.pdf`
   - `api-references/common-modules/Plugin Objects.pdf`
   - `api-references/common-modules/CImageViewer Module.pdf`, `IME Module.pdf`, `IMECN Module.pdf`, `Common popup IME.pdf`, `SSO Module.pdf`, `Effect Object.pdf`, `Transition Effects.pdf`
   - `api-references/application/tv-control/TV.pdf`, `TV.CHANNEL.pdf`, `TV.INFO.pdf`, `APPCOMMON.pdf`, `NNAVI.pdf`, `TASKMANAGER.pdf`
   - `api-references/application/web-apis/WebAPIs.pdf`
2. **Рабочий виджет проекта**: `tv/shell/orsay/index.html`, `js/main.js` — подтверждает реальную загрузку `Widget.js` и `TVKeyValue.js` на UE32ES6307.
3. **Диагностика этапа 2/3** (`diagnostics/`) — UPnP SOAP 7676 и Legacy handshake 55000; это **внешние сетевые каналы**, не Orsay Common API.

### Условные обозначения достоверности

| Метка | Значение |
|---|---|
| **A — подтверждено на устройстве** | Наблюдалось в рабочем виджете UE32ES6307 |
| **B — документировано для 2012** | Есть в официальномlegacy API, совместимом с 2011/2012; на этом ТВ не проверено |
| **C — документировано, совместимость с 2012 не подтверждена** | WebAPIs и др.; требуется проверка на устройстве |
| **D — не проверялось** | Нет данных |

> Tizen API (`tizen.*`, `webapis.productinfo`, Samsung Product API) **на Orsay не переносились и не используются**.

---

## Сводная таблица

| API / модуль | Подключение | Ключевые методы (read-only) | Изменяющие состояние | Назначение | UE32ES6307 |
|---|---|---|---|---|---|
| `Common.API.Widget` | `<script src="$MANAGER_WIDGET/Common/API/Widget.js">`, `new Common.API.Widget()` | `sendReadyEvent`, `putInnerHTML` | `sendExitEvent`, `sendReturnEvent`, `blockNavigation` (только приложение) | Жизненный цикл приложения, память DOM | **A** |
| `Common.API.TVKeyValue` | `$MANAGER_WIDGET/Common/API/TVKeyValue.js`, `new Common.API.TVKeyValue()` | константы `KEY_*` (методов нет) | нет | Имена кодов кнопок пульта | **A** |
| `Common.API.Plugin` | `$MANAGER_WIDGET/Common/API/Plugin.js`, `new Common.API.Plugin()` | `isViewerKey`, `SetBannerState` (OSD) | `registKey`, `unregistKey`, `registAllKey`, `setOnWatchDog`, `setOffIdleEvent`, `setOnScreenSaver`, `ShowTools`, `setOnFullScreen` и др. | Регистрация клавиш, watchdog, OSD, idle/screensaver | **B** |
| `Common.API.CImageViewer` | `$MANAGER_WIDGET/Common/API/CImageViewer.js` | методы просмотра изображений (см. PDF) | зависит от вызова | Просмотр изображений внутри виджета | **B/D** |
| SEF-хост `SAMSUNG-INFOLINK-SEF` | `<object id="pluginSef" classid="clsid:SAMSUNG-INFOLINK-SEF">` | `Open(...)`, `Execute(...)` | `Open` загружает плагин | Транспорт для Application API | **D** |
| `NNavi` (SEF) | `plugin.Open("NNavi","1.016","NNavi")`, `Execute("GetFirmware")` | `GetFirmware`, `GetModel`, `GetModelCode`, `GetSystemVersion`, `GetServerType`, `GetAppKey`, `GetDUID(MAC)` | `SetBannerState` | Прошивка, модель, DUID, сервер | **B/D** |
| `AppCommon` (SEF) | `Open("AppCommon","1.001","AppCommon")` | `SubscribeEvent` / `UnsubscribeEvent` (подписка приложения) | нет TV-состояния | События активности/сна/изменения часового пояса, Input Occur | **B/D** |
| `TV` (SEF) — **не `Common.API.TV`** | `Open("TV","1.001","TV")` | `FlagStreamDST`, `GetDST`, `GetTimeZone`, `GetTimeZone_Offset`, `GetDisplayPanelType`, `GetProductType`, `GetProductCode(region)` | нет | Тип панели/продукта, DST/timezone | **B/D** |
| `webapis.tv.channel` | `$MANAGER_WIDGET/Common/webapi/1.0/webapis.js` | `getCurrentChannel`, `getCurrentProgram`, `getChannelList`, `findChannel`, `getNumOfAvailableTuner`, `getProgramList` | `tune`, `tuneUp`, `tuneDown` — **исключены** | Каналы/программы (async callbacks) | **C** |
| `webapis.tv.info` | тот же `webapis.js` | `getCountry`, `getLanguage`, `getDeviceID`, `getFirmware`, `getModel`, `getProduct`, `getVersion`, `getEpochTime`, `getTimeZone` | нет | Информация об устройстве | **C** |
| IME / IMECN / Common popup IME | Common-модули, подробности в PDF | ввод текста | ввод текста | IME для полей ввода | **B/D** |
| SSO Module | Common-модуль, подробности в PDF | single sign-on | авторизация | SSO аккаунтов | **B/D** |
| Effect Object / Transition Effects | Common-модули | визуальные эффекты | UI | Анимации переходов | **B/D** |

> `Common.API.TV` как Common Module в официальном списке **отсутствует**. TV — это SEF-плагин (`clsid:SAMSUNG-INFOLINK-SEF`, `Open('TV', ...)`), а не `$MANAGER_WIDGET/Common/API/TV.js`. Runtime registers its availability under id `TV` with layer `sef-plugin`.

---

## Детали по модулям

### 1. Common.API.Widget — A

- **Назначение:** уведомление Application Manager о готовности приложения, завершение, защита от форсированного RETURN/EXIT, замена `innerHTML` для снижения проблем с памятью.
- **Методы:** `sendReadyEvent()`, `sendExitEvent()`, `sendReturnEvent()`, `blockNavigation(keyEvent)`, `putInnerHTML(div, contents)`.
- **События:** нет собственных; работает через Application Manager.
- **Подключение:** `$MANAGER_WIDGET/Common/API/Widget.js`; `new Common.API.Widget()`.
- **Ограничения:** `Since Samsung Smart TV version 2.265`; `blockNavigation` предотвращает принудительное закрытие по KEY_RETURN/KEY_EXIT — Runtime его не вызывает.
- **Статус:** `sendReadyEvent()` используется в рабочем `Main.onLoad()`; `putInnerHTML()` применяется в Diagnostics.

### 2. Common.API.TVKeyValue — A

- **Назначение:** только константы кодов пульта; **методов нет**.
- **Документированные константы:** `KEY_TOOLS`, `KEY_MUTE`, `KEY_RETURN`, `KEY_UP`, `KEY_DOWN`, `KEY_LEFT`, `KEY_RIGHT`, `KEY_WHEELDOWN`, `KEY_WHEELUP`, `KEY_ENTER`, `KEY_INFO`, `KEY_EXIT`, `KEY_RED`, `KEY_GREEN`, `KEY_YELLOW`, `KEY_BLUE`, `KEY_INFOLINK`, `KEY_RW`, `KEY_PAUSE`, `KEY_FF`, `KEY_PLAY`, `KEY_STOP`, `KEY_0`–`KEY_9`, `KEY_EMPTY`, `KEY_PRECH`, `KEY_SOURCE`, `KEY_CHLIST`, `KEY_MENU`, `KEY_WLINK`, `KEY_CC`, `KEY_CONTENT`, `KEY_FAVCH`, `KEY_REC`, `KEY_EMODE`, `KEY_DMA`, `KEY_PANEL_CH_UP`, `KEY_PANEL_CH_DOWN`, `KEY_PANEL_VOL_UP`, `KEY_PANEL_VOL_DOWN`, `KEY_PANEL_ENTER`, `KEY_PANEL_SOURCE`, `KEY_PANEL_MENU`, `KEY_PANEL_POWER`.
- **Статус:** управление пультом через TVKeyValue в working widget подтверждено пользователем. InputManager строит обратную таблицу `code → name` из этого объекта.

### 3. Common.API.Plugin — B

- **Назначение:** wrapper Application Manager для регистрации клавиш и системных режимов.
- **Методы (документированные):** `setOnWatchDog`, `setOffWatchDog`, `setOnOSDState(l,t,w,h)`, `setOffOSDState(l,t,w,h)`, `registKey(code)`, `unregistKey(code)`, `registIMEKey`, `unregistIMEKey`, `registAllKey`, `unregistAllKey`, `registFullWidgetKey`, `registPartWidgetKey`, `SetBannerState(nState)`, `ShowTools(nTool)`, `setOnIdleEvent`, `setOffIdleEvent`, `setOnScreenSaver`, `setOffScreenSaver`, `isViewerKey(code)`, `setOnFullScreen`, `setOffFullScreen`.
- **События:** через `curWidget.onWidgetEvent` (например, закрытие popup `ShowTools`).
- **Ограничения:** регистрация/снятие клавиш — только после `window.onshow`; `SetBannerState` требует зарегистрированных VOL/CH клавиш; `setOnFullScreen` не нужен при `<fullwidget>y</fullwidget>`.
- **Статус:** Runtime только обнаруживает конструктор; **не вызывает** изменяющие методы. Plugin.js добавлен в `index.html` и `diagnostics.html`; на UE32ES6307 наличие не подтверждено.

### 4. SEF Application API — B/D

Подключение универсально:

```html
<object id="pluginSef" classid="clsid:SAMSUNG-INFOLINK-SEF" style="width:0;height:0"></object>
```
```js
var sef = document.getElementById("pluginSef");
sef.Open("NNavi", "1.016", "NNavi");
var firmware = sef.Execute("GetFirmware");
```

| Плагин | Read-only методы | Ограничения |
|---|---|---|
| NNavi | `GetServerType`, `GetFirmware`, `GetAppKey`, `GetDUID(MAC)`, `GetModel`, `GetModelCode`, `GetSystemVersion` | `GetDUID` требует MAC; `SetBannerState` исключён; версия Open `1.016` |
| AppCommon | `SubscribeEvent(msg)`, `UnsubscribeEvent(msg)` | События `PL_APPCOMMON_MESSAGE_*` (0–45), в т.ч. `APP_ACTIVE/DEACTIVE`, `NOTIFY_POWER_OFF`, `INPUT_OCCUR`; подписка меняет только состояние приложения |
| TV | `FlagStreamDST`, `GetDST`, `GetTimeZone`, `GetTimeZone_Offset`, `GetDisplayPanelType`, `GetProductType`, `GetProductCode(0\|1)` | `GetProductCode(1)` добавляет регион; версия Open `1.001` |

Runtime держит эти плагины в `verifiedBy:"not-probed"` до явного включения `probeSEF:true`.

### 5. webapis.tv.* — C

- **Подключение:** `<script src="$MANAGER_WIDGET/Common/webapi/1.0/webapis.js">`; `webapis.tv.channel`, `webapis.tv.info`.
- **Методы чтения каналов:** `getCurrentChannel(success, error)` и `getCurrentProgram(...)` — **асинхронные**, возвращают результат в callback; `getChannelList(success, error, mode, start, size)`.
- **Ограничения:** документы 2014 года; на 2012 E-series MST10 наличие не подтверждено. Методы `tune`, `tuneUp`, `tuneDown` меняют канал и **не реализованы**.
- **Runtime:** `TVManager.getCurrentChannelAsync()` — тонкая обёртка, вызывается только при `allowSEFReads:true`.

### 6. Прочие Common-модули — B/D

`CImageViewer Module`, `IME Module`, `IMECN Module`, `Common popup IME`, `SSO Module`, `Effect Object`, `Transition Effects` существуют в официальном архивеlegacy API. В текущем Runtime они **не вызываются** и не включены в активные скрипты; их доступность будет определена только при целевом тестировании на телевизоре.

---

## Что НЕ переносится с Tizen

| Tizen/новое | Почему исключено |
|---|---|
| `tizen.*`, `webapis.productinfo`, SmartThings API | Tizen-only, на Orsay 2012 отсутствует |
| WebSocket remote 8000/8001/8002 | Другое поколение телевизоров |
| DIAL POST `/run` | Запрещено заданием; меняет состояние |
| Legacy `KEY_*` через TCP 55000 | Запрещено заданием; handshake проверен отдельно, но команды не отправлялись |
| SOAP `Set*` (7676) | Запрещено заданием |
| Service Menu / root / прошивка | Запрещено заданием |

---

## Итоговая оценка пригодности

- **Готово к использованию в Runtime:** Widget и TVKeyValue (A) — уже работают на UE32ES6307.
- **Можно подключить после проверки на ТВ:** Plugin, SEF Application API, webapis.tv.* (B/C).
- **Не проверялось и не используется:** IME, SSO, эффекты, CImageViewer (D).
- **Принцип Runtime:** если API отсутствует → интерфейс остаётся доступным, но метод возвращает `null`/`{available:false}` и пишет событие `runtime:error`, а не выбрасывает исключение.
---

## 7. Управление (этап 8)

Полная таблица параметров и статусов находится в `docs/architecture/orsay-runtime.md`, раздел 20. Кратко:

| Интерфейс | Read/Write | Параметры | Подтверждение на UE32ES6307 |
| --- | --- | --- | --- |
| `MainTVAgent2.SetMainTVSource` (`/smp_12_`) | write | `Source`, `ID`, `UiID` | объявление в SCPD; вызов не производился и запрещён |
| `RenderingControl.SetVolume` (`/smp_20_`) | write | `InstanceID`, `Channel=Master`, `DesiredVolume:ui2 0..100` | `GetVolume` прочитан; write не проверен и запрещён |
| `RenderingControl.SetMute` (`/smp_20_`) | write | `InstanceID`, `Channel=Master`, `DesiredMute:boolean` | `GetMute` прочитан; write не проверен и запрещён |
| `Common.API.TVKeyValue` | константы | `KEY_SOURCE`, `KEY_PANEL_SOURCE`, `KEY_PANEL_VOL_UP/DOWN`, `KEY_MUTE` | константы подтверждены; отправка KEY_* запрещена |
| `webapis.tv.channel.tune*` | write | канал | документировано для более поздних API; на MST10 не подтверждено, не используется |
| SEF `Open()`/`Execute()` | write/transport | plugin-specific | запрещено заданием |

ControlManager изолирует эти кандидатов за провайдерами. В текущей сборке реальный провайдер не зарегистрирован, `allowTVControl:false`, команды выполняются только в локальном Mock Mode.
