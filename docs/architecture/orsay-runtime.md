# Svyatogor TV OS — Orsay Runtime (уровень абстракции)

**Платформа:** Samsung Orsay / MST10, E-series 2012, UE32ES6307  
**Цель:** дать Svyatogor TV OS устойчивый ES5-слой между UI и системными интерфейсами телевизора, не зависящий от наличия конкретного Common API на устройстве.

---

## 1. Принципы

1. **Только ES5**, без npm runtime dependencies, без TypeScript/React/Vue, без async/await, без Node.js API внутри виджета.
2. **Graceful degradation:** отсутствующий API ≠ падение приложения. Каждый модуль создаётся в `try/catch`, ошибка пишется в лог, остальные модули продолжают работать.
3. **Read-only по умолчанию:** `probeSEF=false`, `allowSEFReads=false`. Runtime не открывает SEF-плагины и не выполняет `Execute()`, пока это явно не включено конфигурацией.
4. **Никаких KEY_***: InputManager только слушает DOM `keydown`; Legacy Remote handshake и команды управления не используются.
5. **Никаких SOAP Set\*, DIAL /run, Service Menu, прошивки, root, WOL.**
6. **Не выдавать непроверенное за подтверждённое:** наличие API фиксируется как `runtime-detected` только после реального обнаружения на телевизоре; остальное помечается `documented` / `not-probed`.

---

## 2. Архитектурная схема

```
                         ┌──────────────────────────────┐
                         │  UI (index.html / main.js)   │
                         │  Diagnostics.html            │
                         └──────────────┬───────────────┘
                                        │ on(event), getStatus()
                                        ▼
              ┌─────────────────────────────────────────────────────┐
              │                  Runtime (runtime.js)               │
              │  init / state / event bus / log / capabilities       │
              └──┬────────┬────────┬────────┬────────┬──────────────┘
                 │        │        │        │        │
                 ▼        ▼        ▼        ▼        ▼
           APIRegistry InputManager TVManager SystemManager MediaManager
              │            │          │          │          │
              │            │          │          │          │
   Common.API.* detection  DOM      read-only   App info    provider-based
   SEF object detection    keydown   providers  SEF reads   AVTransport
   webapis.* detection              (opt-in)   (opt-in)     state
              │
              ▼
   ┌─────────────────────────── Samsung Orsay ──────────────────────────┐
   │ $MANAGER_WIDGET/Common/API/{Widget,TVKeyValue,Plugin}.js          │
   │ <object clsid:SAMSUNG-INFOLINK-SEF> → TV / NNavi / AppCommon       │
   │ $MANAGER_WIDGET/Common/webapi/1.0/webapis.js → tv.channel, tv.info │
   └────────────────────────────────────────────────────────────────────┘
```

### Модули

| Файл | Ответственность |
|---|---|
| `js/runtime/runtime.js` | Инициализация, состояние, шина событий `on/off/emit`, логи, `getStatus()`, `getCapabilities()`, безопасная запись HTML через `putInnerHTML()` |
| `js/runtime/api-registry.js` | Обнаружение Common API, SEF-хоста, SEF-плагинов и webapis; регистрация классов, режимов `verifiedBy`, read-only/state-changing методов |
| `js/runtime/input-manager.js` | Централизованная обработка `keydown`, преобразование `keyCode` в имя через `TVKeyValue`, события `input:key` / `input:key:<NAME>`, история нажатий |
| `js/runtime/tv-manager.js` | Абстракция каналов/источников через провайдеры; опциональный async `getCurrentChannelAsync()` и `readSEF()`; **без tune/setChannel/setSource** |
| `js/runtime/system-manager.js` | Информация о приложении, видимость, опциональные read-only `NNavi.GetFirmware/GetModel/GetModelCode`, `TV.GetProductCode`; `notifyWidgetReady()` / `requestExit()` |
| `js/runtime/media-manager.js` | Provider-based AVTransport/protocolInfo/program state; **без Play/Pause/Stop** |
| `js/runtime/diagnostics.js` | Контроллер экрана Diagnostics; только чтение состояния Runtime |
| `js/runtime/native-read-provider.js` | Явно регистрируемый read-only провайдер поверх документированных `webapis.tv.info` / `webapis.tv.channel`; без SOAP и без state-changing вызовов |
| `js/runtime/apps-manager.js` | Честный read-only facade каталога приложений; сообщает `UNSUPPORTED`, если штатный инвентарь/запуск не найден |
| `js/runtime/application-registry.js`, `js/runtime/application-runtime.js`, `js/runtime/svyatogor-apps.js` | Защищённый реестр и централизованный жизненный цикл внутренних приложений Svyatogor |

---

## 3. Последовательность инициализации

1. `Svyatogor.Runtime.init(config)` создаёт `Runtime` и вызывает `start()`.
2. `APIRegistry.detect()` обходит известные API и заполняет таблицу:
   - `Common.API.Widget`, `Common.API.TVKeyValue`, `Common.API.Plugin`, `Common.API.CImageViewer`;
   - `<object id="pluginSef" classid="clsid:SAMSUNG-INFOLINK-SEF">`;
   - `NNavi`, `AppCommon`, `TV` (только при `probeSEF=true` вызывается `Open()`);
   - `window.webapis.tv.channel`, `window.webapis.tv.info`.
3. Создаются InputManager/TVManager/SystemManager/MediaManager — каждый в отдельном `try/catch`.
4. Если задан `inputTarget`, InputManager подключается к элементу.
5. Если `notifyWidgetReady=true`, вызывается `widgetAPI.sendReadyEvent()`.
6. Состояние становится `ready`, генерируется `runtime:ready`.

### Конфигурация (значения по умолчанию)

```js
{
    appName: "Svyatogor TV OS",
    appVersion: "1.0.0",
    sefObjectId: "pluginSef",
    probeSEF: false,        // не вызывать SEF Open()
    allowSEFReads: false,   // не вызывать Execute()/webapis
    notifyWidgetReady: false,
    inputTarget: null,
    logLimit: 50,
    eventHistoryLimit: 30,
    keyHistoryLimit: 20
}
```

---

## 4. События

| Событие | Когда | Данные |
|---|---|---|
| `apis:detected` | после сканирования API | summary с массивом `entries` |
| `input:key` | каждое нажатие пульта | `{code, name, source, time}` |
| `input:key:<NAME>` | то же, адресное событие | та же запись |
| `tv:provider-registered`, `tv:channel` | подключение провайдера / асинхронный канал | имя / канал |
| `media:provider-registered` | подключение медиа-провайдера | `{name}` |
| `runtime:error` | ошибка модуля/обработчика | запись лога |
| `runtime:ready` | успешная инициализация | `getStatus()` |

Подписка: `runtime.on("input:key", function (data, record) { ... });`.  
Обработчики изолированы: исключение в одном обработчике не ломает остальные и попадает в лог.

---

## 5. Реализованные функции

- ✅ Инициализация Runtime и координация модулей.
- ✅ Регистрация/обнаружение Samsung API с атрибутом достоверности.
- ✅ Обнаружение отсутствующих API без падения (`available:false`, `note`).
- ✅ Централизованная обработка кнопок пульта + имена из TVKeyValue + generic fallback.
- ✅ Шина событий Runtime ↔ UI.
- ✅ Ограниченный лог ошибок и история событий/клавиш.
- ✅ `getStatus()` / `getCapabilities()` для UI и диагностики.
- ✅ Provider-based доступ к TV/media состоянию без фабрикации данных.
- ✅ Экран Diagnostics с read-only проверками.
- ✅ Сборка ZIP отдельным скриптом без изменения рабочего 1.0-пакета.

---

## 6. Подключение Runtime к текущему index.html

Файл `index.html` уже обновлён. Порядок скриптов **важен**:

```html
<script src="$MANAGER_WIDGET/Common/API/Widget.js"></script>
<script src="$MANAGER_WIDGET/Common/API/TVKeyValue.js"></script>
<script src="$MANAGER_WIDGET/Common/API/Plugin.js"></script>

<script src="js/runtime/api-registry.js"></script>
<script src="js/runtime/input-manager.js"></script>
<script src="js/runtime/tv-manager.js"></script>
<script src="js/runtime/system-manager.js"></script>
<script src="js/runtime/media-manager.js"></script>
<script src="js/runtime/runtime.js"></script>
<!-- viewport.js удалён в 1.4: интерфейс изначально спроектирован под 960x540 и не масштабируется -->

<script src="js/main.js"></script>
```

В `Main.onLoad()` Runtime создаётся с `notifyWidgetReady:false` (старый код сам вызывает `sendReadyEvent()`), `probeSEF:false`, `allowSEFReads:false`. В `Main.keyDown()` вызывается `Main.runtime.input.handle(e)` — только для логирования; существует исходная обработка меню. Пункт меню **Diagnostics** ведёт на `diagnostics.html`.

Если нужно подключить реальные данные:

```js
Main.runtime.tv.registerProvider("currentChannel", function () {
    return window.myUpnpBridge.currentChannel; // только read-only GET
});
Main.runtime.media.registerProvider("avTransportState", function () {
    return window.myUpnpBridge.avTransportState;
});
```

Провайдеры должны возвращать `null`, если значение неизвестно; Runtime не подставляет выдуманные значения.

---

## 7. Экран Diagnostics

Файлы: `diagnostics.html`, `js/runtime/diagnostics.js`, `css/diagnostics.css`.

Отображает:

- Runtime status и версию приложения;
- доступность Common API / SEF / webapis с колонкой `Verified by` (`runtime-detected`, `runtime-probed`, `not-probed`);
- наличие Widget API, TVKeyValue и остальных обнаруженных API;
- последнюю клавишу пульта и последнее событие Runtime;
- таблицу **DISPLAY DIAGNOSTICS** (`js/runtime/display-diagnostics.js`): `screen`, `window`, `documentElement`, `devicePixelRatio`, CSS- и фактический размер `#app`, модель/Product Code через `webapis.tv.info`, а также явные пометки о viewport, предполагаемом видеовыходе и неподтверждённом разрешении матрицы;
- последние ошибки Runtime.

Управление: `GREEN` — обновить, `RETURN` — вернуться в `index.html`, `EXIT` — штатный `sendExitEvent()`.  
Все проверки локальны: `probeSEF=false` и `allowSEFReads=false`, поэтому `Open()`/`Execute()`/`getCurrentChannel()` не вызываются.

---

## 8. Сборка ZIP

Сборка 1.4 **не изменяла** `widgetlist.xml` и старые ZIP. На момент подготовки `widgetlist.xml` указывал на `Svyatogor_1.3_display_diag_Europe_20261128.zip` (`compression size=24314`).

```sh
cd tv/shell/orsay
sh build-zip.sh 1.4-native-960x540
# создаётся Widget/Svyatogor_1.4-native-960x540_Europe_YYYYMMDD.zip
```

Внутри архива: `config.xml`, `widget.info`, `index.html`, `diagnostics.html`, `css/`, `js/`; `js/runtime/viewport.js` в 1.4 удалён. Старые ZIP-файлы в архив не попадают. Исправленная сборка имеет отдельное имя версии и **не** заменяет прежние ZIP-файлы.

**Перед реальным развёртыванием вручную**: обновить `<ver>` в `config.xml`, `<compression size=...>` и `<download>` в `widgetlist.xml`, после чего только по явному решению запускать синхронизацию приложений на телевизоре. Этот этап в текущей работе НЕ выполнялся.

---

## 9. Что обязательно проверить на физическом телевизоре

1. Открыть `diagnostics.html`: экран отображается, ошибок политик безопасного контента нет, `sendReadyEvent()` срабатывает.
2. Фактические значения колонки `Available` для `Widget`, `TVKeyValue`, `Plugin`, SEF, `tv.channel`, `tv.info`.
3. Имена кнопок пульта в строке `LAST REMOTE KEY` — совпадают ли с TVKeyValue; проверить RETURN/UP/DOWN/ENTER/GREEN.
4. Переход Diagnostics → index через RETURN и обратно через меню.
5. Отсутствие ошибок в `RECENT RUNTIME ERRORS` после 5–10 минут работы.
6. **Отдельно, с явным разрешением:** включить `probeSEF:true` и проверить `NNavi.GetFirmware` / `GetModel` / `TV.GetProductCode` — подтвердить прошивку `T-MST10PDEUC-2007.0` device-side.
7. **Отдельно:** проверить наличие `$MANAGER_WIDGET/Common/webapi/1.0/webapis.js` и поведение `webapis.tv.channel.getCurrentChannel()` (асинхронный callback) на 2012-м MST10.
8. Убедиться, что после всех проверок телевизор остался в исходном состоянии (источник, канал, громкость).

---

## 10. Ограничения

- Наличие `Common.API.Plugin` и webapis на UE32ES6307 **не подтверждено**; Runtime только обнаруживает их в рантайме.
- `webapis.tv.channel` описан вlegacy-документации, но совместимость с 2012 E-series требует проверки; `tune/tuneUp/tuneDown` намеренно не реализованы.
- SEF `GetDUID` требует MAC-адреса; Runtime не добывает и не хранит его.
- UPnP SOAP и Legacy Remote 55000 остаются внешними каналами; Runtime не открывает сетевые соединения самостоятельно.
- Текущий канал по-прежнему не возвращается UPnP MainTVAgent2; diagnostics это честно показывает как `null`/отсутствие провайдера, а не подставляет пример.

---

## 11. Созданные и изменённые файлы

**Созданы:**
- `tv/shell/orsay/js/runtime/runtime.js`
- `tv/shell/orsay/js/runtime/api-registry.js`
- `tv/shell/orsay/js/runtime/input-manager.js`
- `tv/shell/orsay/js/runtime/tv-manager.js`
- `tv/shell/orsay/js/runtime/system-manager.js`
- `tv/shell/orsay/js/runtime/media-manager.js`
- `tv/shell/orsay/js/runtime/diagnostics.js`
- `tv/shell/orsay/js/runtime/viewport.js` (удалён в 1.4 при переходе к нативному 960x540)
- `tv/shell/orsay/js/runtime/display-diagnostics.js`
- `tv/shell/orsay/diagnostics.html`
- `tv/shell/orsay/css/diagnostics.css`
- `tv/shell/orsay/build-zip.sh`
- `tv/shell/orsay/Widget/Svyatogor_1.1-runtime_Europe_20261128.zip` (тестовая сборка)
- `docs/architecture/orsay-runtime.md`
- `docs/architecture/orsay-api-matrix.md`

**Изменены:**
- `tv/shell/orsay/index.html` (подключены Runtime и Plugin.js, добавлен пункт Diagnostics)
- `tv/shell/orsay/js/main.js` (guard API, инициализация Runtime, централизованная обработка клавиш, переход в Diagnostics)

**Не изменены:** `widgetlist.xml`, `Widget/Svyatogor_1.0_Europe_20261128.zip`.

---

## 12. Масштабирование интерфейса (исправление 1.2)

**Причина:** официальный документ Samsung «Application screen resolutions» (совместим с SDK 2.5/3.5/4.5 и 2011–2013) указывает, что приложения 2012 года работают в разрешениях **960×540** или **1280×720**; `1920×1080` не является поддерживаемым разрешением приложения. Движок определяет разрешение по `<width>/<height>` в `config.xml`, а при нестандартном значении требует `widget.info`. В версии 1.1 было объявлено `<width>1920</width><height>1080</height>` без `widget.info`, при этом CSS жёстко использовал координаты 1920×1080. Возникло несоответствие design-space и реального viewport: часть макета обрезалась/перекрывалась, интерфейс занимал лишь часть экрана.

**Исправление:**
- `config.xml`: `<width>960</width><height>540</height>` (базовое разрешение 2012 года); `<fullwidget>y</fullwidget>` сохранён — приложение остаётся полноэкранным.
- Добавлен `widget.info` со строкой `Screen Resolution = 960x540`.
- Визуальный дизайн остался в координатах **1920×1080**; новый `js/runtime/viewport.js` измеряет реальный viewport (`clientWidth/clientHeight` → `innerWidth/innerHeight` → `screen.*`) и применяет **один** коэффициент `min(vw/1920, vh/1080)` к `#app` через `-webkit-transform: scale()` (fallback — `transform`, затем `zoom`).
- `#app` имеет фиксированный размер 1920×1080 и `transform-origin: 0 0`; `html/body` скрывают переполнение. Пропорции сохраняются, фокус и `keydown` на `#remote-focus` не затрагиваются.
- Диагностика: `Svyatogor.Runtime.Viewport.getInfo()` и секция **VIEWPORT / SCALING** на `diagnostics.html` показывают `screen`, `window`, `client`, выбранный viewport, коэффициент и итоговые размеры; в консоль пишется одна строка с теми же данными.
- В `diagnostics.css` исправлено реальное перекрытие карточек: ширина 400px + padding 16px давала 1796px на строку; установлено 380px (1716px суммарно), секции получили фиксированные высоты и `overflow:hidden`.

Точный численный viewport телевизора не может быть подтверждён без запуска обновлённого виджета; диагностический экран предназначен именно для его фиксации на устройстве. Механизм масштабирования корректно работает для 960×540, 1280×720 и 1920×1080 без ручной подгонки.

---

## 13. Установка и откат (выполняется вручную)

**Установка исправленной сборки (только после явного разрешения):**
1. Скопировать `Widget/Svyatogor_1.2-scaling_Europe_YYYYMMDD.zip` в каталог виджетов телевизора (обычно через USB или штатный сервисный механизм).
2. В `widgetlist.xml` заменить `<download>` и `<compression size=...>` на новый файл и его размер; `<ver>` в `config.xml` нового ZIP при необходимости скорректировать вручную (версия сборки уже отличается именем файла).
3. Запустить **User Application Synchronization** вручную. Автоматическая синхронизация этим проектом не выполняется.
4. Открыть Diagnostics и записать значения секции **VIEWPORT / SCALING**: `screen`, `window`, `client`, `scale`, `displayed`. Проверить, что интерфейс занимает весь экран, элементы не перекрываются, RETURN/GREEN работают, ошибок нет.

**Откат:**
1. Восстановить прежний `widgetlist.xml` (до установки 1.4 он ссылался на `Svyatogor_1.3_display_diag_Europe_20261128.zip`, `compression size=24314`) и прежний ZIP, если он был заменён. Если использовалась более ранняя сборка, вернуть её ссылку.
2. Повторно запустить **User Application Synchronization** вручную.
3. Убедиться, что виджет 1.0 запускается и работает как раньше.

Ни один из этих шагов не выполнялся автоматически: телевизор, `widgetlist.xml` и рабочий ZIP 1.0 остались без изменений.

---

## 14. Модуль диагностики дисплея (Runtime 1.1)

Модуль `js/runtime/display-diagnostics.js` подключается только на `diagnostics.html` и собирает строго read-only данные:

- `screen.width/height`, `window.innerWidth/innerHeight`, `document.documentElement.clientWidth/clientHeight`;
- `window.devicePixelRatio` — если WebKit его не поддерживает, явно выводится `NOT SUPPORTED`;
- CSS-размер `#app` через `getComputedStyle()` (fallback — inline style / `offsetWidth`);
- фактический отрисованный размер `#app` через `getBoundingClientRect()` после масштабирования (fallback — `Viewport.getInfo().displayed`);
- модель и Product Code — только через `webapis.tv.info.getModel()` / `getProduct()`, если API реально обнаружено реестром. `SEF Open()`/`Execute()` не вызываются, поэтому `NNavi`/`TV` не опрашиваются;
- тип панели и физическое разрешение матрицы помечаются как **недоступные**: единственный известный read-only метод `TV.GetDisplayPanelType` требует `SEF Open()`, что запрещено политикой диагностики.

Таблица выводит три колонки — `Parameter`, `Value`, `Source`. Отдельно под таблицей показаны:

- `VIEWPORT` — разрешение области приложения;
- `CSS` — размер корневого контейнера в CSS-пикселях;
- `RENDERED` — размер после масштабирования;
- `VIDEO OUT (assumed)` — предположение по viewport, **не** подтверждение матрицы;
- `PANEL` — явное сообщение, что физическое разрешение LCD программно не подтверждено.

Основной экран `index.html` и его стили в этой итерации не изменились. Новая сборка `Widget/Svyatogor_1.3-display-diag_Europe_YYYYMMDD.zip` подготовлена отдельно; `widgetlist.xml` не менялся и синхронизация с телевизором не запускалась.

---

## 15. Переход на нативное разрешение 960×540 (сборка 1.4)

Диагностика на физическом ТВ подтвердила: `screen`, `window.inner*` и `document.documentElement.client*` равны **960×540**, `devicePixelRatio = 1`. Это рабочее пространство Orsay Widget. **Физическое разрешение LCD-матрицы по-прежнему не подтверждено** и в интерфейсе помечено как `NOT CONFIRMED`.

Разделы 12–13 сохраняются как история сборки с масштабированием; в 1.4 они заменены описанным ниже подходом.

**Что изменилось:**
- `config.xml`: значения `<width>960</width>`, `<height>540</height>`, `<fullwidget>y</fullwidget>` и `widget.info` **не менялись** — они уже соответствовали целевому разрешению. Обновлён только поясняющий комментарий: неверно утверждать, что визуальный дизайн остаётся 1920×1080 и масштабируется.
- Удалён `js/runtime/viewport.js` и все вызовы `Viewport.install()`. Из `index.html` и `diagnostics.html` убраны соответствующие `<script>`.
- `css/main.css`: `#app` теперь `960×540` без `transform`/`zoom`/`transform-origin`. Все координаты, размеры, шрифты и отступы переписаны под 960×540 с сохранением палитры, иерархии и стиля; шрифты подобраны для читаемости на ТВ, а не механическим делением на два.
- `css/diagnostics.css`: карточки переложены в сетку 2×2; таблица Display Diagnostics и API-таблица идут в две колонки, ошибки — отдельной строкой внизу. Все размеры и fontSize заданы явно под 960×540.
- `js/main.js`: статус `SYSTEM INITIALIZED · 960x540`, обработка TVKeyValue и навигация не изменены.
- `js/runtime/display-diagnostics.js`: больше не зависит от Viewport. Строки `Interface transform = NONE (native 1:1)` и `Interface scale = 1.0000` явно фиксируют отсутствие масштабирования. Итоговые подписи сокращены для компактности; источники остаются в таблице.
- `js/runtime/diagnostics.js`: убран вызов масштабатора, блок выводов сгруппирован в три компактные строки.

**Установка 1.4 вручную:** скопировать `Widget/Svyatogor_1.4-native-960x540_Europe_YYYYMMDD.zip`, обновить `<download>` и `<compression size>` в `widgetlist.xml`, затем вручную запустить User Application Synchronization.

**Откат:** восстановить прежний `widgetlist.xml` (на момент подготовки сборки 1.4 он ссылался на `Svyatogor_1.3_display_diag_Europe_20261128.zip`, `size=24314`) и повторно запустить синхронизацию вручную.

Синхронизация с телевизором, изменение `widgetlist.xml` и операции с прошивкой в этой работе не выполнялись.

---

## 16. Вертикальная Diagnostics с прокруткой (сборка 1.5)

Страница Diagnostics перестроена для нативного viewport 960×540 как одна вертикальная прокручиваемая область:

1. Runtime Status.
2. Display Diagnostics.
3. Samsung Common API Availability.
4. Runtime Capabilities.
5. Recent Runtime Events.
6. Recent Runtime Errors.

`#header` и `#footer` зафиксированы; прокручивается только `#diag-scroll`. Содержимое имеет естественную высоту, блоки идут в нормальном потоке и не накладываются. Таблицы используют `table-layout: fixed`, `width: 100%` и `word-wrap: break-word`, поэтому длинные значения переносятся, а не обрезаются. Для каждой таблицы заданы явные процентные ширины колонок.

Прокрутка использует единственный поток событий Runtime: `InputManager` → `runtime.emit("input:key")` → `Diagnostics.onKey`. Второго обработчика клавиш нет. `KEY_DOWN`/`KEY_UP` сдвигают `scrollTop` на 46 px с ограничением по `[0, max]`; удержание клавиши обрабатывается интервалом 70 мс. Позиция сбрасывается в начало при открытии и при обновлении зелёной клавишей. `KEY_RETURN` ведёт на `index.html`, `KEY_EXIT` использует существующий `system.requestExit()`.

Локальный Mock Mode включается явно через `?mock=1` / `#mock` и автоматически, если `Common.API` недоступен (обычный браузер). Он помечает все данные как `MOCK TEST DATA`, не вызывает SEF, webapis, SOAP или операции управления ТВ. Обычные клавиши браузера имитируют пульт: `↑`/`↓` (или `PageUp`/`PageDown`) — прокрутка, `Escape` — RETURN, `Backspace` — EXIT, `Enter` — ENTER. В Mock Mode `#app` центрируется, а `body` может прокручиваться, если окно браузера меньше 960×540; на телевизоре этот режим неактивен.

Локальный запуск:

```sh
cd tv/shell/orsay
python3 -m http.server 8000
# открыть http://127.0.0.1:8000/diagnostics.html?mock=1
```

Новая сборка: `Widget/Svyatogor_1.5-diag-scroll_Europe_YYYYMMDD.zip`. `widgetlist.xml` и синхронизация с телевизором не изменялись.

---

## 17. Полноценный Home Screen (сборка 1.6)

Стартовая страница перестроена в законченную домашнюю оболочку Smart TV на нативном viewport 960×540:

- верхняя панель: логотип Svyatogor, локальные дата/время, текущий источник (только если доступен) и версия Runtime;
- приветственный блок с крупным заголовком и состоянием текущего источника;
- горизонтальные разделы `ИСТОЧНИКИ`, `ПРИЛОЖЕНИЯ`, `СИСТЕМА` с крупными карточками;
- нижняя панель с подсказками пульта и версией Runtime;
- отдельная полоса деталей фокуса под разделами.

Источники отображаются в запрошенном составе: `TV`, `SCART`, `HDMI 1 / DVI`, `HDMI 2`, `HDMI 3`, `AV`, `COMPONENT`. Это только интерфейс выбора: переключение источников не выполняется, пока управляющая операция не исследована и не согласована. Если TVManager сообщает текущий источник, карточка выделяется; иначе показывается `НЕ ДОСТУПНО` без догадок.

Список приложений не выдумывается. На реальном ТВ, где надёжный read-only перечень приложений отсутствует, показывается аккуратное состояние `Нет доступных приложений`. В Mock Mode демонстрационные строки явно помечены `[MOCK]` и `DEMO DATA`.

Раздел `СИСТЕМА` показывает модель ТВ (только через `webapis.tv.info.getModel()`, если API обнаружено), версию Runtime, локальный viewport, сводку доступных API и переход в Diagnostics. Изменения прошивки, Service Menu, SOAP `Set*`, DIAL `POST /run` и SEF `Open()`/`Execute()` не используются.

Навигация проходит через единственный поток Runtime: `InputManager` → `runtime.emit("input:key")` → `Main.onRuntimeKey()`. Встроенный `onkeydown="Main.keyDown(event)"` удалён; двойной обработки нет. `↑/↓` переключают разделы, `←/→` — элементы внутри раздела, `ENTER` активирует карточку, `RETURN` остаётся на Home, `EXIT` использует прежний `Widget.sendExitEvent()`. Фокус выделяется фоном, рамкой и `outline`.

Для Chromium добавлен Mock Mode: `?mock=1` / `#mock` или автоматический fallback при отсутствии `Common.API`. Клавиатура имитирует пульт: стрелки, `Enter`, `Esc` (RETURN), `Backspace` (EXIT). Все недоступные в браузере данные помечены как тестовые; реальные операции с ТВ в Mock Mode не выполняются.

Новый стиль вынесен в `css/home.css` и подключается только в `index.html`. Файлы Diagnostics (`diagnostics.html`, `css/diagnostics.css`, `js/runtime/diagnostics.js`) не изменены. Старый `css/main.css` сохранён без правок.

Локальный запуск:

```sh
cd tv/shell/orsay
python3 -m http.server 8000
# открыть http://127.0.0.1:8000/index.html?mock=1
```

Новая сборка: `Widget/Svyatogor_1.6-home_Europe_YYYYMMDD.zip`. `widgetlist.xml` и синхронизация с телевизором не изменялись.
---

## 18. Визуальная проверка Playwright и исправление геометрии (сборка 1.7)

Статические проверки JS/CSS не выявили дефектов вёрстки, поэтому добавлен отдельный визуальный QA-стенд. Он не является частью телевизионного приложения и не попадает в ZIP: используется Playwright Core из изолированного dev-окружения, реальные HTML/CSS/JS проекта и локальный HTTP-сервер.

Скрипт: `tv/shell/orsay/tests/visual-qa/visual-qa.js`. Артефакты: `tv/shell/orsay/tests/visual-qa/artifacts/`.

### 18.1. Фактический viewport

При запрошенном viewport `960x540`, `deviceScaleFactor: 1` и zoom 100% браузер сообщил:

- `window.innerWidth x window.innerHeight = 960x540`;
- `document.documentElement.clientWidth/Height = 960x540`;
- `screen.width/height = 960x540`;
- `outerWidth/outerHeight = 960x540`;
- `devicePixelRatio = 1`.

Значения `980x551`, замеченные в предыдущем скриншоте, относятся к внешнему окну браузера/DevTools (`outer*`) или к области окна, а не к viewport. Диагностическая информация в интерфейсе не подменялась константами: Home Screen продолжает брать `window.innerWidth/innerHeight`, а QA-отчёт фиксирует все источники значений отдельно.

### 18.2. Обнаруженные до исправления пересечения

Отчёт `before-report.txt` (viewport 960x540) содержал 6 нарушений:

- `#sources-list` 860x116 выходил из `#section-sources` 860x72;
- `#apps-list` 860x58 выходил из `#section-apps` 860x72;
- `#system-list` 860x116 выходил из `#section-system` 860x72;
- `#logo` @ 50,26 210x23 пересекал `#clock` @ 50,35 860x18;
- `#logo` пересекал `#source-indicator` @ 50,24 280x11;
- `#focus-panel` @ 50,448 880x56 пересекал `#footer` @ 50,502 860x18.

Причины: отсутствовал `position:absolute` у `#clock` и `#source-indicator`; ширины карточек задавались как content-width без учёта `padding` и `border`; у последней карточки сохранялся `margin-right`; высота/ширина `#focus-panel` также не учитывали padding и border; подсказка в footer была длиннее отведённой области.

### 18.3. Исправления

- `#clock` и `#source-indicator` получили независимые абсолютные области в header.
- Ширины карточек пересчитаны с учётом 18px внешнего overhead (padding + border): источники 98+18, приложения 182+18, система 146+18.
- Высота карточки установлена как 30px content + 12px padding + 2px border = 44px.
- `margin-right` у последней карточки каждой сетки обнулён.
- `#focus-panel`: 838px content + 20px padding + 2px border = 860px, высота 30+8+2 = 40px.
- Footer: зоны project/status/keyhint разделены; подсказка сокращена до `MOCK ↑↓ РАЗДЕЛ · ←→ ЭЛЕМЕНТ · ENTER/ESC/BACKSPACE`.
- Самый длинный status (`COMPONENT`) проверен отдельно: status заканчивается на x=585, keyhint начинается на x=597, пересечения и обрезания нет.

### 18.4. Финальные проверки

`final-report.txt`:

- viewport 960x540: **0 нарушений**;
- viewport 1280x720: **0 нарушений**;
- `app scroll = 960x540`, горизонтального и случайного вертикального переполнения нет;
- ошибок JavaScript в консоли: 0;
- навигация: `ArrowDown` → раздел 1, `ArrowRight` → элемент 1, `Enter` на Diagnostics → переход;
- Diagnostics: `scrollTop` 0 → 46 при `max = 1032`, `Escape` возвращает на Home;
- OCR финального скриншота подтверждает ожидаемый порядок блоков: header, hero, три раздела, focus panel, footer.

Скриншоты: `before-home-960x540.png` (до исправления), `final-home-960x540.png` (после), `final-header.png`, `final-sources.png`, `final-apps.png`, `final-system.png`, `final-footer.png`, `final-diagnostics.png`.

Сборка: `Widget/Svyatogor_1.7-visual-qa_Europe_20261128.zip`. `widgetlist.xml` и синхронизация не изменялись.
---

## 19. Device Integration (сборка 1.8)

Home Screen переведён с демонстрационных данных на реальные данные телевизора. Новый модуль `js/runtime/device-data.js` собирает значения с явным указанием источника и достоверности; Runtime-менеджеры не дублируются и не изменяются.

### 19.1. Read-only операции с телевизором

Во время подготовки сборки выполнены только следующие операции:

| Операция | Назначение | Результат |
| --- | --- | --- |
| `GET http://192.168.88.249:7676/smp_10_` | UPnP-описание устройства | `200`, `modelName=UE32ES6307`, `manufacturer=Samsung Electronics` |
| `POST /smp_12_`, `MainTVAgent2.GetSourceList` | Текущий источник и список источников | `200`, `Result=OK`, `CurrentSourceType=TV`, `ID=0`, 7 источников |
| `POST /smp_26_`, `AVTransport.GetTransportInfo` | Медиасостояние | `200`, `NO_MEDIA_PRESENT`, `OK`, скорость `1` |

Соблюдались: 5-секундный timeout, последовательные запросы с интервалом 0.6 с, только whitelisted `Get*` действия, разбор SOAP Fault, никаких `Set*`, `SendKeyCode`, DIAL `POST /run`, SEF `Open()`/`Execute()`, Service Menu, WOL, прошивочных операций. Состояние телевизора не менялось. Время захвата: `2026-11-28T02:08:01+03:00`.

### 19.2. Таблица параметров

| Параметр | Источник | Статус | Достоверность |
| --- | --- | --- | --- |
| Модель ТВ | `UPnP /smp_10_ <modelName>`; при наличии — `webapis.tv.info.getModel()` | `UE32ES6307` | device-confirmed snapshot / live-device |
| Product Code | `webapis.tv.info.getProduct()`; SEF `TV.GetProductCode` запрещён | `НЕДОСТУПНО` | unavailable |
| Версия прошивки | `webapis.tv.info.getFirmware()`; SEF `NNavi.GetFirmware` запрещён | `НЕ ПОДТВЕРЖДЕНО` | unavailable |
| Текущий источник | `SOAP MainTVAgent2.GetSourceList` → `CurrentSourceType`, `ID` | `TV`, `ID 0` | device-confirmed snapshot |
| Список источников | `SOAP MainTVAgent2.GetSourceList` → `Source[]` | 7 источников с ID и флагом `Connected` | device-confirmed snapshot |
| Состояние API | `APIRegistry.getSummary()` | `3 / 10 ДОСТУПНО` в локальном запуске | live-device |
| Установленные приложения | надёжный read-only инвентарь на Orsay не найден | `Нет доступных приложений` | unavailable |
| Медиасостояние | `SOAP AVTransport.GetTransportInfo` | `NO_MEDIA_PRESENT`, `OK`, `1` | device-confirmed snapshot |

Значение прошивки `T-MST10PDEUC-2007.0`, предоставленное пользователем, намеренно **не показывается как device-confirmed**: разрешённый read-only API на устройстве его не вернул, а SEF-вызовы запрещены условиями этапа.

Серийный номер в UPnP-описаниях различался между захватами, поэтому он не используется в интерфейсе.

### 19.3. Интеграция в Home Screen

- Header `SOURCE` и Hero `CURRENT SOURCE` показывают реальный текущий источник `TV`.
- Карточки «Источников» построены по реальному списку из `GetSourceList`; короткая подпись содержит `ID` и `Connected`, полные данные и источник видны в полосе фокуса.
- Раздел «Система» расширен до 8 карточек: `Model`, `Product`, `Firmware`, `Source`, `API`, `Runtime`, `Viewport`, `Diagnostics`. Карточки остались в одной строке за счёт уменьшения ширины; полная информацию о происхождении показывается в полосе фокуса.
- Приложения на реальном ТВ остаются в корректном пустом состоянии; демо-приложения показываются только в Mock Mode с метками `[MOCK]`.

### 19.4. Проверки

Playwright-отчёт `tests/visual-qa/artifacts/stage7-report.txt`:

- Mock Mode `960x540`: 0 нарушений геометрии, 0 runtime-ошибок.
- Mock Mode `1280x720`: 0 нарушений.
- Симулированный real-device режим `960x540` (Common API stub, без webapis.tv.info): 0 нарушений, `model=UE32ES6307`, `currentSource=TV`, `sourceCount=7`, `productCode=НЕДОСТУПНО`, `firmware=НЕ ПОДТВЕРЖДЕНО`.
- Навигация, фокус, переход в Diagnostics и прокрутка Diagnostics работают.
- Ошибок JavaScript в консоли нет.

Проверка интерфейса непосредственно на физическом ТВ требует ручной установки сборки; автоматическая установка и изменение `widgetlist.xml` не выполнялись.

Сборка: `Widget/Svyatogor_1.8-device-integration_Europe_20261128.zip`.
---

## 20. TV Control Layer (сборка 1.9)

Этап 8 подготавливает архитектуру управления, но **не отправляет ни одной реальной команды телевизору**. Все операции проходят через `js/runtime/control-manager.js`; реальные провайдеры не зарегистрированы, а `allowTVControl: false` задан по умолчанию.

### 20.1. Исследование API

Наличие объявления в SCPD или документации не считается доказательством работоспособности на UE32ES6307 / MST10.

| API / интерфейс | Операция | Параметры | Ответ | Ограничения | Статус на UE32ES6307 |
| --- | --- | --- | --- | --- | --- |
| `MainTVAgent2` SCPD `/smp_11_`, `POST /smp_12_` | `SetMainTVSource` | `Source:string`, `ID:ui4`, `UiID:ui4` | `Result:string` | Изменяющее состояние действие; вызов запрещён | **API_DECLARED_ONLY**, write-совместимость не проверена |
| `RenderingControl` SCPD `/smp_19_`, `POST /smp_20_` | `SetVolume` | `InstanceID:ui4` (в захвате `0`), `Channel:string` (`Master`), `DesiredVolume:ui2` (`0..100`) | отдельного value-аргумента нет; успех = HTTP 200 без SOAP Fault | Изменяющее состояние действие; вызов запрещён | read-аналог подтверждён, write — **UNCONFIRMED** |
| `RenderingControl`, `POST /smp_20_` | `SetMute` | `InstanceID:ui4`, `Channel:string` (`Master`), `DesiredMute:boolean` | отдельного value-аргумента нет; успех = HTTP 200 без SOAP Fault | Изменяющее состояние действие; вызов запрещён | read-аналог подтверждён, write — **UNCONFIRMED** |
| `RenderingControl`, read-only SOAP | `GetVolume` / `GetMute` | `InstanceID=0`, `Channel=Master` | `CurrentVolume=0`, `CurrentMute=0` | Только чтение; значения из предыдущей диагностики | **READ_CONFIRMED** на устройстве |
| `Common.API.TVKeyValue` | `KEY_SOURCE`, `KEY_PANEL_SOURCE`, `KEY_PANEL_VOL_UP`, `KEY_PANEL_VOL_DOWN`, `KEY_MUTE` | константы, не методы | нет | Доставка ключа через Legacy Remote/Plugin не подтверждена и запрещена | **CONSTANTS_CONFIRMED_COMMAND_FORBIDDEN** |
| `MainTVAgent2` remote-сервисы `/smp_3_`, `/smp_7_` | `SendKeyCode` | `KeyCode`, `KeyDescription` | `Result` | SCPD объявляет действие; команды не отправлялись | **API_DECLARED_ONLY_COMMAND_FORBIDDEN** |
| `webapis.tv.channel` | `tune`, `tuneUp`, `tuneDown` | канал / специфические аргументы | success/error callbacks | Меняет канал, не внешний источник; документ 2014 года | **DOCUMENTED_UNCONFIRMED_OUT_OF_SCOPE** |
| SEF `TV` / `NNavi` | `Open()` / `Execute()` | plugin id, version, command | зависит от плагина | SEF запрещён заданием; read-методов громкости/источника не подтверждено | **NOT_USED** |
| DIAL | `POST /run` | app URL | изменяет состояние | Запрещено заданием | **NOT_USED** |

Ключевой вывод: интерфейсы для управления объявлены, но ни один write-вызов на этой модели не подтверждён. Поэтому ControlManager подготовлен как безопасный каркас, а не как рабочий пульт.

### 20.2. Архитектура ControlManager

- `js/runtime/control-manager.js` — единый интерфейс `selectSource(sourceId, label)`, `volumeUp()`, `volumeDown()`, `setMute(muted)`, `getState()`.
- Все вызовы идут через один `invoke()`: проверка whitelist операции, проверка активного провайдера, проверка политики.
- Провайдеры изолированы: `registerProvider(name, provider)` принимает реализацию, но не включает её. В этой сборке зарегистрирован только локальный `mock`.
- `enableProvider()` для реального провайдера требует одновременно `allowTVControl === true` и `controlMock === false`. В Mock Mode реальный провайдер остаётся заблокированным, даже если флаг `allowTVControl` изменить.
- `getState()` возвращает политику, активный провайдер, локальные демо-значения, счётчики `realInvocationCount` / `blockedInvocationCount` и `lastResult`.
- События: `control:state` и `control:error` через Runtime; ошибки не приводят к исключениям и не инициируют повторных команд.
- Нет XMLHttpRequest, WebSocket, SOAP-сериализации, Legacy TCP, SEF `Open()`/`Execute()` и DIAL POST.

### 20.3. UI

- New screen: `control.html`, `css/control.css`, `js/control.js`.
- Открывается с Home Screen через карточку System → `Control`; `Escape` возвращает на Home.
- 7 карточек источников: TV, SCART, HDMI 1 / DVI, HDMI 2, HDMI 3, AV, COMPONENT.
- 4 карточки звука: `VOLUME −`, `VOLUME +`, `MUTE`/`UNMUTE`, `LEVEL`.
- Значения громкости и mute — локальный демо-state, явно помеченный `MOCK`; это не readout телевизора.
- На реальном ТВ (без `?mock=1`) панель показывает `REAL TV CONTROL = BLOCKED`, локальный провайдер не включается.

### 20.4. Проверки

- `node --check`: все JS-файлы, включая ControlManager и Control UI.
- ES5- grep: `let`, `const`, `=>`, `class`, `async`, `await` отсутствуют.
- Home Screen Playwright: 0 нарушений при `960×540` и `1280×720`, навигация до Diagnostics работает после добавления 9-й системной карточки.
- Control Playwright (`960×540`, `deviceScaleFactor=1`): 11 карточек, ровно 1 в фокусе, 0 нарушений геометрии.
- Клавиатурная проверка: volumeUp → `13`, mute → `true`, selectSource → ID `68` (HDMI 2) — все в mock-провайдере.
- Safety guard: тестовый реальный провайдер с локальным счётчиком не был вызван (`called=0`), `realInvocationCount=0`, `enableProvider()` вернул `false`.
- Сетевой аудит: 17 запросов только к локальному HTTP-серверу, 0 POST, 0 SOAPAction, 0 запросов к `192.168.88.249`.
- Console/page/runtime errors: 0.

Отчёты: `tests/visual-qa/artifacts/final-stage8-home-report.txt`, `tests/visual-qa/artifacts/final-stage8-control-control-report.txt`.

Сборка: `Widget/Svyatogor_1.9_control_layer_Europe_20261128.zip`.

### 20.5. Безопасное тестирование

1. Запустите локальный статический сервер из каталога `tv/shell/orsay` и откройте `control.html?mock=1` в обычном Chromium.
2. Проверяйте команды только в этом режиме: карточки помечены `MOCK`, панель показывает `REAL TV CONTROL = MOCK ONLY`.
3. Не подключайте физический ТВ к тесту: не запускайте синхронизацию, не меняйте `widgetlist.xml`, не отправляйте SOAP `Set*`, Legacy `KEY_*`, SEF `Open()`/`Execute()` или DIAL `POST /run`.
4. Если позже будет дано отдельное согласование, включайте реальные провайдеры только после проверки конкретной операции на устройстве; текущая сборка такой проверки не содержит.
5. Откат — вернуть предыдущую сборку в `widgetlist.xml` вручную и выполнить синхронизацию только по вашему решению.

Автоматическая установка не выполнялась.
---

## 21. Control Layer Code Audit (1.9.1)

Проведён офлайн-аудит `control-manager.js` в изолированном Node VM. Реальные телевизионные команды не отправлялись; все тестовые провайдеры увеличивали только локальный счётчик.

### 21.1. Обнаруженные и устранённые проблемы

1. **Реестр провайдеров на обычном объекте.** Имя провайдера — внешняя строка; ключ `__proto__` мог изменить прототип объекта. Исправлено: `this.providers = Object.create(null)`.
2. **Поверхностное копирование состояния.** `getState()` и `getOperationDocs()` возвращали ссылки на вложенные объекты. Исправлено: рекурсивное копирование с null-prototype.

Остальные проверенные сценарии нарушений не показали.

### 21.2. Проверенные сценарии

Отчёт: `tests/audit/control-audit.js`, 11 сценариев, все `pass=true`:

- `allowTVControl` отсутствует → `allowTVControl=false`, реальный провайдер не включается;
- `allowTVControl=false` → `enableProvider()=false`;
- `allowTVControl=true` → реальный вызов возможен только после явной регистрации и включения провайдера; в приложении такого провайдера нет;
- `controlMock=true` → реальный провайдер заблокирован, mock-команды локальные;
- `controlMock=false` → mock-провайдер не включается;
- Mock Mode → `selectSource()` возвращает `simulated=true`;
- попытка включить реальный провайдер в Mock Mode → `REAL_CONTROL_DISABLED`, счётчик провайдера `0`;
- некорректные имена/объекты провайдеров → отклонены, `Object.prototype` не изменён;
- неизвестная операция → `UNKNOWN_OPERATION`, `control:error`;
- исключение провайдера → `PROVIDER_ERROR`, необработанного исключения нет, `control:error`;
- события: 2 × `control:state`, 1 × `control:error`.

### 21.3. Почему enableProvider() возвращает false

`enableProvider(name)` возвращает `false`, если:
- провайдер не зарегистрирован или это `mock`;
- `allowTVControl !== true`;
- включён Mock Mode (`controlMock === true`);
- у провайдера нет `impl` или whitelist `operations`.

В текущем приложении не зарегистрирован ни один реальный провайдер, поэтому `enableProvider()` здесь всегда вернёт `false`. Это intentional fail-closed поведение.

Сборка: `Widget/Svyatogor_1.9_1_control_audit_Europe_20261128.zip`.
---

## 22. Real TV Provider Research (1.9.2)

### 22.1. Transport research

Проверки с хоста разработчика (НЕ из виджета):

- `http://127.0.0.1:7676/` → `curl (7) Failed to connect`. Это локальный адрес хоста, а не телевизора; для виджета `127.0.0.1` означал бы сам ТВ, но такой запуск не выполнялся.
- `http://192.168.88.249:7676/` → `HTTP/1.1 400 Bad Request`, заголовков CORS нет.
- `http://192.168.88.249:7676/smp_18_` → `HTTP 200`, `CONTENT-TYPE: text/xml; charset="utf-8"`, `SERVER: SHP, UPnP/1.0, Samsung UPnP SDK/1.0`, `Access-Control-Allow-Origin` отсутствует.
- `http://192.168.88.249:7676/smp_19_` → `HTTP 200`, `CONTENT-TYPE: text/xml; charset="utf-8"`, CORS-заголовков нет.
- `OPTIONS /smp_20_` с `Origin`, `Access-Control-Request-Method: POST`, `Access-Control-Request-Headers: content-type,soapaction` → timeout 5 с.

Вывод: SOAP с компьютера работает, но это **не доказательство** доступности из Orsay Widget. Widget выполняется в WebKit с origin вида `file://`/widget-scheme и подчиняется Same-Origin Policy. Сервер ТВ не возвращает CORS-заголовки и не отвечает на preflight, а `SOAPAction` — не простой заголовок для CORS. Прямой XHR SOAP из текущего виджета следует считать **неподтверждённым и вероятно заблокированным**.

Документация Samsung для Smart TV отдельно отмечает, что заголовок `Origin` для CORS на телевизорах не поддерживается; это не прямое доказательство для Orsay 2012, но согласуется с выводом.

### 22.2. Provider

Добавлен `js/runtime/real-renderingcontrol-provider.js`:

- read-only `getVolume()` / `getMute()` через `POST /smp_20_`;
- `SOAPAction: "urn:schemas-upnp-org:service:RenderingControl:1#GetVolume|GetMute"`;
- Body: `InstanceID=0`, `Channel=Master`;
- ES5 deferred-результаты обрабатываются через `ControlManager.invokeAsync()`;
- SOAP Fault, timeout, недоступность ТВ, HTTP error, parse error обрабатываются отдельно;
- логируются только action, статус и класс ошибки — без IP, XML и значений;
- интерфейсы `setVolume(value)` и `setMute(muted)` объявлены, но всегда возвращают `WRITE_BLOCKED` и не создают XHR;
- диапазон громкости проверяется как `0..100`; некорректные значения дают `INVALID_VOLUME`;
- провайдер не регистрируется автоматически; `enableRealRenderingControlProvider` в конфигурации приложения отсутствует.

### 22.3. Вариант при отсутствии прямого доступа

Если на устройстве подтвердится блокировка XHR, технически обоснованный путь — не включать прямой SOAP-провайдер, а добавить bridge с тем же origin, что и виджет: виджет должен загружаться с того же HTTP-источника, что и read-only relay. Альтернатива — использовать уже подтверждённый на устройстве Samsung API для чтения громкости. Любой такой вариант требует отдельного одобрения и device-side проверки. Текущая сборка остаётся в безопасном режиме.

Сборка: `Widget/Svyatogor_1.9_2_renderingcontrol_research_Europe_20261128.zip`.

---

## 23. Device-side SOAP read-only diagnostic (1.9.2.1)

### 23.1. Разделение разрешений

- `Runtime.DEFAULTS` содержит `allowTVRead:false`, `allowTVControl:false`, `controlMock:true`.
- `ControlManager` различает read-операции (`getVolume`, `getMute`) и state-changing операции. Read требует `allowTVRead` и не требует `allowTVControl`; write требует `allowTVControl`.
- `ControlManager.getState()` дополнительно показывает `allowTVRead`, `realReadAllowed` и политику `realReads`.
- Провайдер `RealRenderingControlProvider` проверяет `allowTVRead`, Mock Mode и только whitelist `GetVolume`/`GetMute`. Повторный запрос во время активного отклоняется как `REQUEST_IN_PROGRESS`.
- `setVolume()` / `setMute()` остаются заглушками и всегда возвращают `WRITE_BLOCKED`; SOAPAction для них не создаётся.

### 23.2. Диагностическая страница

Добавлены `soap-read.html`, `js/soap-read.js`, `css/soap-read.css`. Это отдельная страница с двумя карточками `GET VOLUME` и `GET MUTE`. Запрос создаётся только по ENTER на выбранной карточке; повторный ENTER во время запроса игнорируется. На загрузке XHR не создаётся, провайдер не регистрируется в `ControlManager` и не существует до первого ENTER.

На экране показываются endpoint, XHR state и preface-переходы `readyState`, HTTP status, результат, SOAP Fault, timeout, причина ошибки и CORS/network detail — только если браузер её сообщил. Если браузер скрывает причину сетевой ошибки, страница прямо указывает, что точная причина не раскрыта; предполагаемые причины не подставляются.

Mock Mode (`?mock=1`, `#mock` или отсутствие `Common.API`) возвращает `MOCK MODE · READ BLOCKED · NO XHR` до создания провайдера. Read-оптин страницы задаётся переходом из Home (`soap-read.html?read=1`) или `#read`; переключателя реального управления в UI нет.

### 23.3. Проверки

- `node --check`: все изменённые JS-файлы;
- ES5-скан: стрелочные функции, `let`, `const`, шаблонные строки и `async/await` в runtime-коде отсутствуют;
- `tests/audit/control-audit.js`: проверки 1.9.1 сохранены;
- `tests/audit/rendering-provider-audit.js`: 14 сценариев с fake XHR, включая разделение прав и запрет параллельных запросов;
- `tests/audit/device-soap-audit.js`: статический аудит отсутствия write-вызовов и единственного XHR-пути;
- `tests/visual-qa/provider-qa.js`: изолированный fake-XHR провайдер в Chromium;
- `tests/visual-qa/soap-read-qa.js`: успех, SOAP Fault, timeout/network error, ENTER-only, отсутствие параллельных запросов и отсутствие XHR/ложного успеха в Mock Mode;
- `tests/visual-qa/visual-qa.js`: Home Screen после добавления карточки SOAP RD.

Сборка: `Widget/Svyatogor_1.9_2_1_device_soap_readonly_Europe_20261128.zip`. `widgetlist.xml` не изменялся, синхронизация с телевизором не запускалась, состояние-changing операции не отправлялись.

---

## 24. Native Read Provider (1.9.2.2)

Прямой SOAP из виджета на UE32ES6307 подтверждён как доступный транспорт, но `GetVolume` / `GetMute` стабильно получают `401 Unautorised`. Поэтому в этой сборке прямой SOAP не используется как основной способ чтения. Добавлен отдельный `Native Read Provider`, работающий только с документированными read-only методами Samsung Legacy WebAPI.

### 24.1. Результаты исследования

| API | Метод | Назначение | UE32ES6307 | Плагин | Меняет состояние | Статус в провайдере |
|---|---|---|---|---|---|---|
| `Common.API.Widget` | `sendReadyEvent`, `putInnerHTML` | жизненный цикл и безопасная запись DOM | подтверждено на устройстве | нет, Common API script | нет | не используется для чтения состояния ТВ |
| `Common.API.TVKeyValue` | константы `KEY_*` | имена кодов пульта | подтверждено на устройстве | нет, Common API script | нет, если только читать константы | не используется для injections |
| `Common.API.Plugin` | `isViewerKey`; registration/watchdog/OSD методы | служебные функции плагина | документировано для 2012, на устройстве не подтверждено | `Plugin.js` | часть методов меняет состояние | не вызывается |
| `webapis.tv.info` | `getCountry`, `getLanguage`, `getDeviceID`, `getFirmware`, `getModel`, `getProduct`, `getVersion`, `getEpochTime`, `getTimeZone` | information read-only | документировано для Legacy WebAPI; требуется device-side проверка | `webapis.js`, без SEF-плагина | нет | реализовано; при отсутствии метода → `UNSUPPORTED` |
| `webapis.tv.channel` | `getCurrentChannel`, `getCurrentProgram` | текущий канал/программа, async callbacks | документировано для Legacy WebAPI; требуется device-side проверка | `webapis.js`, без SEF-плагина | нет | реализовано; при отсутствии метода → `UNSUPPORTED` |
| `webapis.tv.channel` | `getChannelList`, `findChannel`, `getProgramList`, `getNumOfAvailableTuner` | дополнительные channel reads | документировано, на устройстве не проверено | `webapis.js` | нет | не реализовано в этой целевой сборке |
| `webapis.tv.channel` | `tune`, `tuneUp`, `tuneDown` | переключение канала | документировано, но запрещено | `webapis.js` | да | исключено |
| Legacy/Common API | чтение громкости | громкость ТВ | документированный read-only метод не найден | — | — | `getVolume` → `UNSUPPORTED`, SOAP не используется |
| Legacy/Common API | чтение Mute | состояние звука | документированный read-only метод не найден | — | — | `getMute` → `UNSUPPORTED`, SOAP не используется |
| Legacy/Common API | чтение текущего input source | источник сигнала | `tv.channel` возвращает канал, не input source | — | — | `getCurrentSource` → `UNSUPPORTED` |

Tizen `TVAudioControl` и Samsung Product API не переносятся на Orsay 2012 и в провайдере не используются. Наличие `webapis.tv.info` / `webapis.tv.channel` не предполагается заранее: страница диагностики сообщит `SUCCESS` только после реального вызова на телевизоре; иначе метод помечается как `UNSUPPORTED` или `ERROR`.

### 24.2. Реализация

- `js/runtime/native-read-provider.js` расширяет `ControlManager` read-only операциями и использует только `webapis.tv.info` и `webapis.tv.channel`.
- `ControlManager` добавляет новые операции в whitelist; все они не входят в `WRITE_OPERATIONS`, поэтому требуют `allowTVRead` и не требуют `allowTVControl`.
- `NativeReadProvider` возвращает `SUCCESS` / `UNSUPPORTED` / `ERROR`, запоминает последнюю проверку через `getLastRead()` и не содержит write-методов.
- Провайдер не регистрируется автоматически. `native-read.html` создаёт и регистрирует его только по ENTER.
- Mock Mode возвращается до создания провайдера и не обращается к Samsung API.
- Отдельная страница `native-read.html`, контроллер `js/native-read.js` и стиль `css/native-read.css` добавляют карточки `GET VOLUME`, `GET MUTE`, `GET SOURCE`, `GET CHANNEL`, `GET MODEL`, `GET FIRMWARE`, `GET COUNTRY`, `GET TIME ZONE`. На загрузке запросов нет; ENTER выполняет одну проверку; UP/DOWN и LEFT/RIGHT перемещают выбор, RETURN — назад, BACKSPACE — выход.
- Переход из Home добавлен карточкой `NATIVE` в системный ряд. `widgetlist.xml` не менялся.

### 24.3. Проверки

Целевые проверки этой сборки: `node --check` изменённых JS-файлов, ES5-скан runtime-кода, `tests/audit/native-read-audit.js`, `tests/visual-qa/native-read-qa.js` и локальная проверка Home после изменения системного ряда. Полный старый аудит повторно не запускался.

Сборка: `Widget/Svyatogor_1.9_2_2_native_read_api_Europe_20261128.zip`, 72977 байт, 32 файла, без `tests/`. `widgetlist.xml` не изменялся, установка на телевизор и state-changing операции не выполнялись.

---

## 25. Native Read Integration (1.9.2.3)

### 25.1. Интеграция в Runtime

Подтверждённые на UE32ES6307 чтения `webapis.tv.info` перенесены в общий Runtime:

`SystemManager.getNativeInfo() → Runtime.readNativeInfo() → NativeReadProvider.readInfo() → webapis.tv.info`

- Runtime создаёт внутренний `NativeReadProvider` только в реальном режиме, когда APIRegistry обнаружил `tv.info`. Провайдер **не регистрируется** в `ControlManager` и не предоставляет write-операции.
- Глобальные `allowTVRead` и `allowTVControl` остаются `false` по умолчанию; внутренний провайдер используется только для публичных идентификационных данных устройства.
- Mock Mode не создаёт провайдер и не обращается к Samsung API.
- `DeviceData.liveRead()` теперь использует `Runtime.readNativeInfo()` вместо прямого `DisplayDiagnostics.readWebApiString()`: duplicate path устранён.
- Добавлены sys-параметры: `Model`, `Firmware`, `Country`, `Time Zone`, `Language`, `Version`, `EpochTime`. Volume/Mute/Source остаются `UNSUPPORTED`.
- `SystemManager.getTVInfo()` (SEF) оставлен без изменений и по-прежнему требует явных `probeSEF` / `allowSEFReads`.

### 25.2. System UI

Добавлен отдельный вертикальный экран `system.html` с контроллером `js/system.js` и стилем `css/system.css`. Переход — карточка `SYS` в системном ряду Home.

- Строки: Model, Firmware, Region, Time Zone, Language, Platform, System Time, Get Channel, Volume/Mute/Source.
- Статусы `SUCCESS`, `UNSUPPORTED`, `ERROR` и `MOCK` отображаются явно; источник значения показывается в строке фокуса.
- Значения читаются один раз при открытии экрана; polling отсутствует.
- Навигация: UP/DOWN выбирает строку, ENTER показывает подробности, RETURN возвращает на Home, BACKSPACE запрашивает выход.
- В Mock Mode реальные значения не запрашиваются и не заменяются демонстрационными: отображается `—` со статусом `MOCK`.

### 25.3. Get Channel Error

По имеющимся данным:

- `webapis.tv.channel` на устройстве присутствует: иначе провайдер вернул бы `UNSUPPORTED`, а не `ERROR`.
- `getCurrentChannel` присутствует и вызывается с документированной сигнатурой `getCurrentChannel(success, error)`; callback-контракт: `success(value)` / `error(error)`.
- Фактический результат физического теста 8.2.2 — `ERROR`. Причина ошибки за пределами виджета (наличие приёмника/сигнала или внутреннее состояние TV API) из доступных данных не установлена.
- Провайдер теперь записывает диагностику: наличие API, тип и arity метода, сигнатуру, контракт callback, origin (`error-callback`, `throw`, `timeout`) и текст ошибки.
- System UI **не повторяет** вызов `getCurrentChannel`: строка показывает `ERROR` и зафиксированные диагностические данные.
- SEF `Open()`/`Execute()`, `tune`/`tuneUp`/`tuneDown` и любые state-changing операции не используются.

### 25.4. Проверки

Целевые проверки: `node --check` изменённых JS-файлов, ES5-скан runtime-кода, `tests/audit/native-integration-audit.js`, `tests/visual-qa/system-qa.js` и локальная проверка Home после добавления карточки `SYS`. Старые SOAP-тесты и пройденные Native Read тесты без изменения соответствующего кода не повторялись.

Сборка: `Widget/Svyatogor_1.9_2_3_native_integration_Europe_20261128.zip`, 81467 байт, 35 файлов, без `tests/`. `widgetlist.xml` не изменяется, установка на телевизор не выполняется.

---

## 26. Orsay Apps Manager (1.9.3)

### 26.1. Результаты исследования

Проверены официальный список Legacy API и локальная матрица API; каждый метод помечен по источнику:

| API / механизм | Назначение | UE32ES6307 | Инвентарь | Запуск | Изменяет состояние |
|---|---|---|---|---|---|
| `Common.API.Widget` | жизненный цикл текущего виджета и DOM | подтверждено на устройстве | нет | нет | `sendExitEvent` / `sendReturnEvent` влияют на текущее приложение |
| `Common.API.TVKeyValue` | только константы кодом пульта | подтверждено на устройстве | нет | нет | нет при чтении констант |
| `Common.API.Plugin` | key registration / OSD | документировано для 2012, не подтверждено | нет | нет | да, часть методов |
| `WidgetManager` / `widgetlist` API | гипотетический инвентарь виджетов | в официальном Legacy API не найден | нет | нет | нет |
| Tizen Application API (`getApps`, `launch`) | инвентарь и запуск на новых TV | неприменимо к Orsay 2012 | нет | нет | да |
| SEF `AppCommon` / Application plugin | уведомления активности | документировано, не подтверждено | нет | нет | требует `Open()`/`Execute()`, не используется |

Документированного read-only метода получения списка установленных виджетов и документированного штатного механизма запуска другого виджета для Orsay 2012 не найдено. `widgetlist.xml` проекта — это manifest развёртывания, а не список фактически установленных на телевизоре приложений, поэтому он не используется как каталог.

### 26.2. Реализация

- Добавлен `js/runtime/apps-manager.js` и регистрация модуля `apps` в Runtime.
- `AppsManager.getCatalog()` возвращает `UNSUPPORTED`, пустой список и явную таблицу кандидатов с назначением и ограничениями.
- `AppsManager.launch()` возвращает `UNSUPPORTED` и `stateChanged:false`; счётчик попыток служит только QA-трассировкой.
- Добавлена страница `apps.html`, контроллер `js/apps.js` и стиль `css/apps.css`; переход — карточка `APPS` на Home.
- В каталоге отображаются статус, пустой список, доступность метаданных (name/description/icon/widgetId) и причины отсутствия API. Вымышленные названия, иконки и идентификаторы не подставляются.
- Запуск вызывается только по ENTER на строке `Launch API`; автоматического запуска нет.
- Mock Mode не выполняет операций с приложениями и не формирует демо-каталог.

### 26.3. Проверки

Целевые проверки: `node --check` изменённых JS-файлов, ES5-скан runtime-кода, `tests/audit/apps-manager-audit.js`, `tests/visual-qa/apps-qa.js`, локальная проверка Home и навигации. Полный аудит и старые SOAP/Native Read тесты не повторялись.

Сборка: `Widget/Svyatogor_1_9_3_apps_manager_Europe_20261128.zip`, 89335 байт, 39 файлов, без `tests/`. `widgetlist.xml` не изменяется, установка на телевизор не выполняется.

---

## 27. Application Runtime (1.9.4)

### 27.1. API

- `Runtime.applicationRegistry` — `ApplicationRegistry`: `register()`, `unregister()`, `get()`, `list()`, `has()`, `count()`, `getDiagnostics()`. Идентификаторы проверяются регулярным выражением; служебные ключи (`__proto__`, `prototype`, `constructor` и др.) отклоняются, метаданные копируются в карту без прототипа.
- `Runtime.application` — `ApplicationRuntime`: `register()`, `unregister()`, `launch()`, `close()`, `switchTo()`, `getActive()`, `getState()`, `getEvents()`, `getSnapshot()`, `getCapabilities()`, `makeContext()`.
- Состояния: `REGISTERED`, `STARTING`, `RUNNING`, `STOPPING`, `STOPPED`, `ERROR`.
- Хуки `onLaunch(context)`, `onActivate(context)`, `onDeactivate(context)`, `onClose(context)` необязательны. Ошибка хука изолируется: приложение переводится в `ERROR`, публикуется `app:error`, остальной Runtime продолжает работать.
- Повторный `launch()` для `RUNNING`/`STARTING` возвращает `ALREADY_RUNNING` и не вызывает хуки; для активации другого приложения используется `switchTo()`.
- События публикуются только через существующий `Runtime.emit()`: `app:register`, `app:unregister`, `app:state`, `app:launch`, `app:launch-rejected`, `app:activate`, `app:deactivate`, `app:close`, `app:close-rejected`, `app:switch`, `app:switch-rejected`, `app:error`. Второго event bus нет.

### 27.2. Внутренние приложения

Зарегистрированы дескрипторы `home`, `system`, `diagnostics` с реальными `entry`-страницами `index.html`, `system.html`, `diagnostics.html` и метаданными, указывающими на существующие контроллеры. Функциональность этих страниц не дублируется и не инкапсулируется в iframe.

На Home строка «ПРИЛОЖЕНИЯ» показывает пустой честный статус Orsay-инвентаря и три зарегистрированных внутренних приложения. ENTER по внутренней карточке вызывает `Runtime.application.launch()`; карточка `RT` открывает демонстрационный экран `runtime-apps.html` со списком, активным приложением и журналом lifecycle-событий. LEFT/RIGHT на демо-экране вызывают `switchTo()` через Runtime API.

### 27.3. Проверки

Целевые проверки: `node --check` изменённых JS-файлов, ES5-скан runtime-кода, `tests/audit/application-runtime-audit.js`, `tests/visual-qa/application-runtime-qa.js`, а также существующие Home/Apps/System QA для проверки отсутствия регрессии. Mock Mode не выполняет сетевых запросов и Samsung API.

Сборка: `Widget/Svyatogor_1_9_4_application_runtime_Europe_20261128.zip`, 102769 байт, 45 файлов, без `tests/`. `widgetlist.xml` не изменяется, установка на телевизор не выполняется.

---

## 28. UI Organization & Navigation (1.9.5)

### 28.1. Новая иерархия

Home cards: logo, clock, system status, current source, крупные карточки разделов и строка внутренних приложений. Мелкие технические карточки (`Model`, `Product`, `Firmware`, `API`, `Runtime`, `Viewport`, `Control`, `Diag`, `SOAP Read`, `Native Read`, `SYS`, `APPS`, `RT`) убраны с главного экрана, но все они остались доступны внутри разделов.

Разделы: `section-diagnostics.html`, `section-system.html`, `section-control.html`, `section-applications.html`, `section-media.html`. Один ES5-контроллер `js/sections.js` отвечает за заголовок, описание, список инструментов и статусы; он не дублирует реализацию самих экранов. `sources.html` переносит read-only список источников с Home в раздел «Управление». Раздел «Настройки» не добавлен: настроек Svyatogor в проекте нет.

### 28.2. Навигация

`js/navigation.js` формирует локальные URL `Home -> section -> tool` и возвращает фокус на карточку раздела через `?section=...`. RETURN/BACKSPACE с инструмента возвращает в его раздел через `?from=...`; с раздела — на Home с восстановленным фокусом. LEFT/RIGHT в разделах переключают разделы, UP/DOWN выбирают инструмент, ENTER открывает существующую страницу. EXIT сохраняет прежнее поведение.

### 28.3. Проверки

Целевые проверки: `node --check` изменённых JS-файлов, ES5-скан, audits, Home visual QA при 960×540 и QA разделов в Mock Mode. Реальные TV API не вызываются, состояние телевизора не изменяется. Версия Runtime — `1.9.5.0-ui-organization`; `<ver>` в `config.xml` и `size`/`download` в `widgetlist.xml` обновлены под новую сборку.

---

## 29. Orsay External Application Launcher research (1.9.5.1)

### 29.1. Источники и уровень доказательности

- Официальный архив Samsung Legacy API References, документ `Widget Object.pdf` (совместим с SDK 2.5/3.5/4.5/5.0/5.1 и моделями 2011–2014), перечисляет только `sendReadyEvent()`, `sendExitEvent()`, `sendReturnEvent()`, `blockNavigation()` и `putInnerHTML()`. Три исследуемых метода в официальном документе отсутствуют.
- Community-пример 2013 года показывает вызов `new Common.API.Widget().runSearchWidget('29_fullbrowser','http://www.google.com')`. Это доказательство существующего синтаксиса у сторонних приложений, но не доказательство работоспособности на UE32ES6307 / T-MST10PDEUC-2007.0.
- Community-сообщение 2014 года сообщает, что `getSearchWidgetListPath()` вернул путь `file://localhost/mtd_down/common/WidgetMgr/searchWidgetList.xml`, но содержимое XML было пустым/непригодным. Это не подтверждает ни полный инвентарь, ни метаданные установленных приложений.
- Публичных подтверждений `getChannelWidgetListPath()` для этой прошивки не найдено.

### 29.2. Подтверждённые и неподтверждённые возможности

Подтверждено только как «метод присутствует/отсутствует на конкретном объекте» диагностической страницей. Не подтверждены: фактический запуск, обработка неизвестного `appID`, обязательность предварительной регистрации, формат `extraInfo` для произвольных виджетов, полнота списков и доступность XML-файлов.

После завершения Stage 10.0 пользователь выполнил физический тест и подтвердил фактический запуск `29_fullbrowser` с `extraInfo = "http://www.google.com"`: Google открылся в Samsung Full Browser, а после закрытия браузера ТВ вернулся непосредственно в Svyatogor. Для этого `appID` статус изменён на `CONFIRMED_ON_DEVICE`; остальные перечисленные выше ограничения сохраняются.

`widgetlist.xml` остаётся deployment manifest и не используется как каталог установленных приложений.

### 29.3. Реализация

`js/runtime/external-apps-provider.js` — изолированный research provider. Он не регистрируется в `ControlManager` и не меняет Application Runtime. `inspect()` безопасно определяет `Common.API.Widget`, presence/тип методов и read-only вызывает только path-методы. `runSearchWidget()` пропускается с статусом `NOT_CALLED`. `prepareLaunch()` возвращает точный кандидат вызова и `REQUIRES_MANUAL_APPROVAL`.

Добавлен строго ограждённый `launch(scenarioId, options)`. Он выполняет вызов только при `options.confirmed === true`, `options.mockMode !== true`, наличии `Common.API.Widget`, наличии самого метода и подготовленном сценарии. Вызов идёт через `widget["runSearchWidget"](appId, extraInfo)`. Любой отказ возвращает `BLOCKED` / `UNSUPPORTED` / `ERROR` с `called: false`. Успешный путь возвращает `CALL_ACCEPTED` без претензии на подтверждение результата: контракт возвращаемого значения неизвестен, состояние ТВ проверяется вручную.

Страница `external-apps.html` показывает статусы, возвращённые пути, ограничения и подготовленный вызов. Порядок ручного теста: выбрать `Prepare manual launch` и ENTER → прочитать точный вызов → выбрать `Execute launch` и ENTER (`CONFIRM REQUIRED · PRESS ENTER AGAIN`) → второй ENTER выполняет вызов. Перевод фокуса сбрасывает подтверждение. В Mock Mode вторая попытка всё равно возвращает `BLOCKED / MOCK_MODE`. Автоматические QA используют только stub и не отправляют реальные команды запуска.

### 29.4. Ограничения платформы и ручной тест

Единственный публичный пример аргументов: `appID = "29_fullbrowser"`, `extraInfo = "http://www.google.com"`; источник — community answer, уровень достоверности `UNCONFIRMED_ON_THIS_FIRMWARE`. Для любого другого `appID` нужен подтверждённый идентификатор установленного виджета.

Перед физическим тестом требуется отдельное разрешение пользователя. Точный сценарий: `new Common.API.Widget().runSearchWidget("29_fullbrowser", "http://www.google.com");`. Вызов не выполняется до явного подтверждения.

Практический порядок на телевизоре: открыть `external-apps.html` из раздела `Приложения`, убедиться в статусе `OBJECT AVAILABLE` и `runSearchWidget(...): SUCCESS`, выбрать `Prepare manual launch`, прочитать показанный вызов, выбрать `Execute launch`, нажать ENTER для запроса подтверждения и ENTER второй раз для выполнения. Если метод отсутствует, тип не является функцией или включён Mock Mode, страница покажет `UNSUPPORTED` / `BLOCKED` и не выполнит вызов. Агент не выполняет физический тест на телевизоре; он только добавил ручной подтверждаемый путь и проверил его на stub-объекте.

Версия Runtime — `1.9.5.1-external-apps-research`; `<ver>` в `config.xml` — `1.9510`. `widgetlist.xml` не изменяется по требованию этапа.

---

## 30. Functional External Applications Launcher (1.10.1)

### 30.1. Что стало рабочей функцией

Physical test из раздела 29 подтвердил `runSearchWidget("29_fullbrowser", "http://www.google.com")`. Поэтому запуск браузера перенесён из диагностики в обычный интерфейс раздела `Приложения`. Первая карточка раздела — `Samsung Full Browser` с кратким описанием. ENTER на ней выполняет тот же подтверждённый вызов без второго подтверждения. Диагностическая страница `external-apps.html` сохранена как инструмент исследования, но больше не является обычным путём запуска.

### 30.2. Основа для следующих приложений

`ExternalAppsProvider.getLaunchables()` возвращает только записи с `confirmedOnDevice === true`. `Sections.addExternalLaunchables()` автоматически превращает такую запись в карточку раздела Приложения. Для добавления следующего реально подтверждённого внешнего приложения достаточно добавить descriptor в провайдер: контроллер и вёрстка переписываться не должны. Выдуманные `appID` в интерфейс не попадают.

### 30.3. Поведение и безопасность

- `getAvailability()` только проверяет `Common.API.Widget` и тип `runSearchWidget`, не вызывая его.
- `launch()` проверяет согласие пользователя (ENTER), Mock Mode, наличие API и метода, затем вызывает `widget["runSearchWidget"](appId, extraInfo)`.
- При ошибке показывается `ERROR · CALL_THREW` либо `API UNAVAILABLE` / `METHOD UNAVAILABLE`; Successful status не выдумывается.
- После вызова страница раздела не перенаправляется: браузер открывается поверх виджета, а после его закрытия платформа возвращает пользователя в Svyatogor. Подтверждённое поведение не изменяется и не добавляет повторный запуск оболочки.
- Mock Mode и автоматические QA показывают `MOCK · NO CALL` / `MOCK · EXTERNAL LAUNCH BLOCKED` и не вызывают Samsung API.

### 30.4. Проверки

Целевые проверки: `node --check`, ES5-скан, `external-apps-audit.js`, `external-apps-qa.js`, новый `external-launch-qa.js`, `sections-qa.js`, `visual-qa.js`, `provider-qa.js`, `apps-qa.js` и `application-runtime-qa.js`. В QA вызов выполнялся только на stub с точными аргументами `29_fullbrowser` / `http://www.google.com`; реальная команда на телевизоре не отправлялась.

Версия Runtime — `1.10.1-functional-launch`; `<ver>` в `config.xml` — `1.1010`. `widgetlist.xml` не изменяется без отдельного разрешения.

---

## 31. System Applications & Native Media Discovery (1.10.2)

### 31.1. Результаты по категориям

**CONFIRMED — физически на UE32ES6307 / T-MST10PDEUC-2007.0**

| Возможность | API / вызов | Аргументы | Ограничение |
|---|---|---|---|
| Samsung Full Browser | `new Common.API.Widget().runSearchWidget(...)` | `"29_fullbrowser"`, `"http://www.google.com"` | Подтверждено в Stage 10.1. Возврат в Svyatogor после закрытия браузера подтверждён пользователем. |

**DOCUMENTED — подтверждено документацией Samsung, но не проверено на этом ТВ**

| Возможность | API / метод | Аргументы | Ограничение |
|---|---|---|---|
| CImageViewer | `$MANAGER_WIDGET/Common/API/CImageViewer.js`, `new CImageViewer(name)` | `play(url, width, height)`, `setFrameArea(left, top, width, height)`, `show()`, `stop()`, `clearScreen()`, `hide()`, `destroy()` | `CImageViewer Module.pdf` совместим с SDK 2.5/3.5/4.5/5.0/5.1 и моделями 2011–2014. Требует источник TV = Media (`<srcctl>y</srcctl>` или TVMW `SetMediaSource`), что меняет состояние ТВ. |
| imageview | `webapis.imageview.getImageView(successCB, errorCB)` | callbacks | `imageview_151.pdf`; в документе нет доказательства доступности на 2012 MST10. |
| sf.service.ImageViewer | `sf.service.ImageViewer` | `InitPlayer`, `StartPlayback`, `Play`, `Stop`, `Pause`, `Resume`, `SetDisplayArea` | Документ относится к другому поколению Player API. Методы не вызывались, чтобы не смешивать API и не менять состояние. |
| Player plugin | `plugin.Open('Player','1.112','Player')`, `plugin.Execute(...)` | `InitPlayer(URL)`, `StartPlayback`, `Stop`, `Pause`, `Resume`, `SetDisplayArea` | `PLAYER_172.pdf` использует SEF `Open()`/`Execute()`, прямо запрещённые в этом этапе. Проверено только наличие объекта. |
| Display / TV Window / PIG | `webapis.tv.window`, `sf.service.PIG.show(divId)`, `SCREEN`, `DisplayControl` | divId / coordinating values | Документация описывает оверлеи и состояние экрана. Вызовы не выполнялись. |
| Встроенные функции | 2012 e-Manual | Media Play / AllShare Play / Videos / Photos / Music / Web Browser / e-Manual | Подтверждает наличие функций, но не публикует launchable appID. |

**UNVERIFIED — сторонние источники, требует проверки**

| Кандидат | appID | Источник | Ограничение |
|---|---|---|---|
| AllShare Play / Samsung Link | `36_allshare` | SamyGO thread 9306, пример реального `/mtd_rwcommon/common/WidgetMgr/info.xml` на D/E/F/H | Нет доказательства для UE32ES6307; нет подтверждения `runSearchWidget()`. В интерфейс добавлен только как information row, запуск отключён. |
| YouTube legacy | `111299001912` | openHAB Samsung TV binding, SamyGO D-series thread 11804 | Legacy-эра, но сервис мог быть отключён после 2017 года; на целевом ТВ не проверен. Запуск отключён. |
| runWebBrowser | method, не appID | StackOverflow answer 2014: undocumented member of `Common.API.Widget` | Official Legacy Widget Object перечисляет только `sendReadyEvent`, `sendExitEvent`, `sendReturnEvent`, `blockNavigation`, `putInnerHTML`. Не используется. |
| e-Manual | `20142100002` | H-series UART log (`UE50H6400`) | Исключён: чужая серия и прошивка. |
| Tizen IDs | `org.tizen.browser`, `320…` и др. | Современные Tizen-каталоги | Исключены: не Orsay 2012. |

### 31.2. Widget list API

`ExternalAppsProvider.inspect()` по-прежнему только проверяет presence методов. `getSearchWidgetListPath()` и `getChannelWidgetListPath()` вызываются в read-only режиме и возвращают путь; содержимое файлов не приравнивается к каталогу всех приложений.

Добавлен `ExternalAppsProvider.readWidgetList(path, mockMode, callback)`: read-only `XMLHttpRequest GET`, без POST, без авторизации и без обхода ограничений. Он возвращает статус, первые 500 символов и до пяти найденных `widget id`. Если путь пуст или запрос заблокирован, показывается честный `NO_PATH` / `ERROR`, а не выдуманный список.

### 31.3. Реализация

`system-apps.html` — диагностическая страница с реальными найденными appID, источниками, ограничениями и read-only проверками нативных API. `js/runtime/system-apps-provider.js` хранит только подтверждённые источником кандидаты и выполняет проверки presence объектов/методов, не вызывая их. `js/system-apps.js` использует существующий `ExternalAppsProvider` для prepare/launch: двухшаговое подтверждение сохранено, автоматического запуска нет.

Для ручного ImageViewer-теста добавлен настоящий JPEG `assets/imageviewer-test.jpg`. Точный сценарий показан на странице, но не выполняется: он требует смены источника на Media и вызовов `play`/`show`/`destroy`, что выходит за рамки разрешённых read-only операций.

### 31.4. Проверки

Целевые проверки: `node --check`, ES5-скан, `external-apps-audit.js`, `system-apps-qa.js`, `external-launch-qa.js`, `sections-qa.js`, Home / Apps / Application Runtime / Provider QA. В QA все вызовы выполняются на stub с точными аргументами `29_fullbrowser` / `http://www.google.com`; физических команд телевизору не отправлялось.

Версия Runtime — `1.10.2-system-apps`; `<ver>` в `config.xml` — `1.1020`. `widgetlist.xml` не изменяется без отдельного разрешения.

---

## 32. CImageViewer Functional Test (1.10.3)

### 32.1. Назначение

`system-imageviewer.html` — отдельная диагностическая страница для пошагового ручного теста `CImageViewer`. Она не продолжает исследование и не добавляет абстрактный Provider: вызывается документированный API `new CImageViewer('SvyatogorTest')` и его методы.

### 32.2. Управление и безопасность

- При загрузке страницы конструктор и методы только проверяются на наличие; экземпляр не создаётся, ни один метод не вызывается.
- Каждое действие выполняется отдельным ENTER: `Initialize`, `Set Frame`, `Play Image`, `Show`, `Stop`, `Clear Screen`, `Hide`, `Destroy`.
- `Set Frame` использует `(0, 0, 960, 540)`.
- `Play Image` использует `$WIDGET/assets/imageviewer-test.jpg` с размером `(960, 540)`.
- `Show` добавлен отдельным действием, потому что документированный сценарий включает `show()` после `play()`.
- Источник телевизора не переключается. `webapis.tv.window`, SEF `Open()/Execute()`, Legacy KEY_*, DIAL POST и SOAP Set* не используются.
- На странице явно указано: пользователь сам выбирает Media пультом, запоминает текущий источник, после теста возвращается кнопкой SOURCE. Автовозврат отсутствует.

### 32.3. Диагностика

Для каждого действия показывается `NOT_TESTED`, `SUCCESS`, `ERROR`, `UNSUPPORTED` или `NOT_INITIALIZED`. Отсутствие конструктора даёт `UNSUPPORTED · CONSTRUCTOR_ABSENT`, отсутствие метода — `UNSUPPORTED · METHOD_ABSENT`. Исключения перехватываются отдельно и выводятся в строке статуса и панели деталей.

`SUCCESS` для `play()` и `show()` означает только отсутствие JavaScript-исключения. Визуальное подтверждение изображения пользователь выполняет на телевизоре самостоятельно.

### 32.4. Версия

Версия Runtime — `1.10.3-imageviewer-test`; `<ver>` в `config.xml` — `1.1030`. `widgetlist.xml` не изменяется.

---

## 33. Media Source Control & ImageViewer Integration (1.10.4)

### 33.1. Источники исследования

Использован официальный архив Samsung `Legacy-API_References.zip` (ссылка в `orsay-api-matrix.md`), в частности:

- `common-modules/CImageViewer Module.pdf`;
- `application/tv-control/TV.WINDOW.pdf`;
- `application/tv-control/WINDOW.pdf`;
- `application/tv-control/TV.pdf`, `TV.CHANNEL.pdf`;
- `application/web-apis/WebAPIs.pdf`;
- `common-modules/Plugin Objects.pdf`.

Дополнительно проверены исходники проекта и предыдущие device-confirmed QA-артефакты. Tizen API, H-series и более новые Samsung Product API не переносились.

### 33.2. Найденные API

| Кандидат | Документ Orsay | MST10 / UE32ES6307 | Чтение | Переключение на Media | Восстановление | Характер | Решение |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `Common.API.TV` | отсутствует в списке Common Modules; `TV` — SEF-плагин | не подтверждено как Common API | DST/timezone/product info | нет документированного метода | нет | SEF `Open()`/`Execute()` | **не используется** |
| `Common.API.Source` | в официальном архиве отсутствует | нет данных | — | — | — | — | **UNSUPPORTED** |
| `webapis.tv.window` | `TV.WINDOW.pdf`, подключение через `$MANAGER_WIDGET/Common/webapi/1.0/webapis.js`, `SDK Constraint: None` | `webapis.js` и `webapis.tv.channel.getCurrentChannel` уже подтверждены на устройстве; наличие `tv.window` проверяется страницей без вызова переключения | `getSource(windowID)` → `SourceInfo`, синхронно; `getAvailableWindow(success, error)` → список окон, асинхронно | `setSource(windowID, source)` → Boolean, синхронно | повторный `setSource(0, сохранённый source)` | sync | **реализовано с guard-проверками** |
| SEF `Window` plugin | `WINDOW.pdf`: `GetSource`, `SetSource(PL_WINDOW_SOURCE_MEDIA=43)`, `SetPreviousSource`, константы 0–45 | документировано для legacy SDK; на этом ТВ не проверялось | `GetSource()` | `SetSource(43)` | `SetPreviousSource()` или `SetSource(saved)` | sync | `Open()`/`Execute()` запрещены заданием; **не используется**. Число 43 взято как документированная константа `PL_WINDOW_SOURCE_MEDIA`. |
| `sf.service.TV` / `sf.service.Source` | в официальном архиве не найдены | нет данных | — | — | — | — | **UNSUPPORTED** |
| `sf.service.PIG` | `PIG.pdf` | документировано для legacy | overlay | не меняет source | нет | — | не используется для Media |
| `<srcctl>y</srcctl>` | `CImageViewer Module.pdf` | confluence-флаг конфигурации | — | меняет источник при запуске виджета | нет | автоматический | **не используется**: запрещено автоматическое переключение |
| TVMW `SetMediaSource()` | упомянуто в `CImageViewer Module.pdf`, но определение API в архиве отсутствует | нет данных | — | — | — | — | **UNVERIFIED**, не вызывается |
| SOAP `MainTVAgent2.GetSourceList` / `SetMainTVSource` | SCPD / read-only snapshot проекта | `GetSourceList` device-confirmed; `SetMainTVSource` только объявлен | `GetSourceList` | `SetMainTVSource` | depends on saved ID | async SOAP | write запрещён заданием; read остаётся отдельной диагностикой |
| Legacy `KEY_SOURCE` / `KEY_PANEL_SOURCE` | `TVKeyValue Object.pdf` | константы подтверждены | нет | через injection | через injection | — | команды KEY_* запрещены |

### 33.3. Фактическое состояние на UE32ES6307

- **CONFIRMED:** `webapis.js` загружается, `webapis.tv.channel.getCurrentChannel()` вернул реальный канал в предыдущих QA-артефактах.
- **DOCUMENTED, device probe pending:** `webapis.tv.window.getSource()` / `setSource()` описаны в официальном legacy API, но отдельный физический вызов в этом этапе не выполнялся.
- **UNVERIFIED:** TVMW `SetMediaSource()`, `Common.API.Source`, `sf.service.TV/Source`, Tizen-подобные source API.
- **FORBIDDEN:** SEF `Open()`/`Execute()`, Legacy KEY-инъекции, DIAL POST, SOAP `Set*`, изменение системных файлов и прошивки.

Текущий источник можно прочитать только после отдельного действия `Read Current Source`. При загрузке страницы не вызываются ни `getSource()`, ни `setSource()`. Список доступных источников через `webapis.tv.window` не предоставляется; в диагностике показывается `UNSUPPORTED · NO_ENUMERATION_API`.

### 33.4. Реализация

На странице `system-imageviewer.html` добавлен раздел `MEDIA SOURCE`: наличие `webapis.tv.window`, методы `getSource` / `setSource`, текущий источник, отсутствие enumeration API и признак возможности возврата. Если API или метод отсутствует, до начала теста показывается `RESTORE IMPOSSIBLE`.

Добавлены отдельные действия:

1. `Read Current Source` — `webapis.tv.window.getSource(0)`.
2. `Save Current Source` — сохраняет прочитанное значение один раз; повторный вызов не перезаписывает его.
3. `Switch to Media` — только после известного текущего и сохранённого источника; вызов `webapis.tv.window.setSource(0, 43)`.
4. `Restore Previous Source` — отдельный вызов `setSource(0, сохранённый источник)`.

`43` — документированная Legacy-константа `PL_WINDOW_SOURCE_MEDIA` из `WINDOW.pdf`. Возврат не выполняется автоматически при выходе со страницы или закрытии виджета. Если пользователь ушёл раньше, в предупреждении прямо указано, что ТВ может остаться на Media.

ImageViewer-сценарий теперь рекомендует порядок:
`Save Source → Switch to Media → Initialize → Set Frame → Play Image → Show`; после просмотра:
`Stop → Clear Screen → Hide → Destroy → Restore Previous Source`.
Каждое действие по отдельному ENTER. `SUCCESS` для `setSource` означает только принятый вызов; фактическую смену источника и изображение пользователь проверяет на телевизоре.

Если после `Switch to Media` пользователь пытается уйти с RETURN/EXIT, не выполнив `Restore Previous Source`, первый выход перехватывается и показывает предупреждение, что ТВ может остаться на Media. Повторный RETURN/EXIT выполняет переход; после успешного restore предупреждение сбрасывается.

### 33.5. Ограничения

- Возврат возможен только к источнику, который был реально прочитан и сохранён в этой сессии.
- Если `getSource()` вернул отрицательное значение/`null`, переключение блокируется.
- Если `setSource()` отсутствует, вернул `false` или выбросил исключение, страница показывает `UNSUPPORTED`/`ERROR` и продолжает работать.
- Mock Mode не вызывает `webapis` и не подменяет реальное состояние ТВ.
- Версия Runtime — `1.10.4-media-source`; `<ver>` в `config.xml` — `1.1040`. `widgetlist.xml` не изменяется.

Целевые проверки: `node --check`, ES5-скан, `system-imageviewer-qa.js`, новый `media-source-qa.js`, `provider-qa.js`, `sections-qa.js`, `external-launch-qa.js`, `system-apps-qa.js`, `external-apps-audit.js`. Физические вызовы на телевизоре не выполнялись.
