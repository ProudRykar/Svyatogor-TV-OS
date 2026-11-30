# Svyatogor Debug Bridge — TV → PC диагностический транспорт

Односторонний transport: телевизор отправляет события, ПК их принимает и сохраняет. Обратного канала нет: Collector не выполняет команды, не запускает JavaScript и не управляет ТВ.

Статусы (используются во всём документе):

- `CONFIRMED_ON_TV` — наблюдалось на UE32ES6307.
- `CONFIRMED_ON_PC` — наблюдалось в PC Collector при реальном приёме от ТВ.
- `CONFIRMED_IN_CODE` — проверено в исходниках и локальных тестах.
- `STUB_ONLY` — проверено только в VM/QA-заглушках.
- `REA_VERIFIED` — подтверждено статическим reverse engineering.
- `UNCONFIRMED` — требует проверки на UE32ES6307.

## 1. Архитектура

```text
Samsung UE32ES6307 (Orsay, legacy WebKit)
  player-api-discovery.html
    └─ player-api-discovery-screen.js
         ├─ Svyatogor.Runtime.init({...})   // один input:key маршрут
         └─ js/runtime/debug-bridge.js      // ES5, in-memory queue
                │ async XMLHttpRequest POST (JSON)
                │ X-Svyatogor-Token (только если задан)
                v
PC: debug/svyatogor_debug_collector.py (stdlib only)
  ├─ POST /api/events  → sessions/<id>/events.jsonl
  ├─ POST /api/report  → sessions/<id>/report.json
  ├─ первое событие    → sessions/<id>/metadata.json
  └─ ошибки приёма     → debug/sessions/errors.log + stdout
```

Collector сам генерирует имена каталогов и файлов из проверенного session ID. Клиент не может передать путь, команду или произвольное имя файла.

## 2. Файлы

Новые:

- `debug/svyatogor_debug_collector.py` — HTTP-сервис приёма.
- `tests/debug/test_debug_collector.py` — 12 локальных HTTP-тестов Collector.
- `tv/shell/orsay/js/runtime/debug-bridge.js` — ES5-мост на ТВ.
- `tv/shell/orsay/js/debug-bridge-config.js` — локальная конфигурация (по умолчанию отключён).
- `tv/shell/orsay/tests/audit/debug-bridge-audit.js` — 24 проверки Bridge.
- `tv/shell/orsay/tests/audit/debug-bridge-integration-audit.js` — 12 проверок интеграции.
- `tv/shell/orsay/tests/audit/debug-bridge-end-to-end-audit.js` — 6 проверок сквозного приёма с реальным Collector-процессом.
- `docs/architecture/DEBUG_BRIDGE.md` — этот документ.

Изменённые:

- `tv/shell/orsay/js/runtime/player-api-discovery.js` — события действий, структурированные наблюдения, `SESSION_START`/`SESSION_END`, итоговый report.
- `tv/shell/orsay/js/runtime/player-api-discovery-screen.js` — инициализация Bridge, cards `DEBUG BRIDGE`,fallback без транспорта.
- `tv/shell/orsay/player-api-discovery.html` — два новых script-тега и карточка Bridge.
- `tv/shell/orsay/tests/visual-qa/player-api-discovery-qa.js` — проверки inert-режима Bridge (19 QA-stub проверок).
- `docs/research/PLAYER_API_DISCOVERY.md`, `docs/research/SVYATOGOR_REVERSE_ENGINEERING_KNOWLEDGE_BASE.md` — обновление статусов.
- `tv/shell/orsay/build-zip.sh`, `tv/shell/orsay/widgetlist.xml` — только при сборке нового deployable ZIP.

Рабочие модули USB Media Browser (`contentsmgr-media.js`, `contentsmgr-media-screen.js`) не изменялись.

## 3. Запуск Collector

Одна команда (только loopback, без токена):

```bash
python3 debug/svyatogor_debug_collector.py
```

Для приёма с ТВ нужен LAN-интерфейс и токен:

```bash
SVYATOGOR_DEBUG_TOKEN='local-token-here' python3 debug/svyatogor_debug_collector.py --lan
```

`--lan` выбирает LAN IP ПК автоматически (в текущей сети — `192.168.88.254`) и отказывается стартовать без токена. При запуске печатаются LAN IP, адрес привязки, endpoint'ы, состояние, счётчики, активные сессии и путь данных. Для явной привязки: `--host <ip> --port <port>`; не-loopback адрес также требует токен.

Узнать IP отдельно:

```bash
python3 debug/svyatogor_debug_collector.py lan-ip
python3 debug/svyatogor_debug_collector.py sessions
python3 debug/svyatogor_debug_collector.py events --limit 30
python3 debug/svyatogor_debug_collector.py events --session PAD-20261129-224500-000001
```

Опции: `--data-dir`, `--port`, `--max-body` (по умолчанию 262144), `--allowed-origin` (повторяется), `--token`. Переменная окружения `SVYATOGOR_DEBUG_TOKEN` читается автоматически. Значение токена никогда не печатается, не пишется в логи и не попадает в события.

## 4. Настройка виджета

Способ без пересборки: открыть экран с параметром collector:

```text
section-system.html?group=1&item=4&collector=http://192.168.88.254:8766
```

`?collector=...` явно включает мост. `?bridge=0` принудительно выключает его. Токен в URL **не принимается** — это защита от утечки через историю и логи.

Постоянная конфигурация — `tv/shell/orsay/js/debug-bridge-config.js` перед сборкой ZIP:

```javascript
var SvyatogorDebugBridgeConfig = {
    enabled: true,
    endpoint: "http://192.168.88.254:8766",
    token: "local-token-here" // только заголовок X-Svyatogor-Token
};
```

`endpoint` можно задать как `http://192.168.88.254:8766` или просто `192.168.88.254:8766` — Bridge сам добавит `http://`. Произвольные URL-пути и значения без порта отклоняются.

По умолчанию `enabled: false`, `endpoint: ""`, `token: ""`: мост не отправляет ничего. PC Mock Mode (`?mock=1` или отсутствие Common API) всегда выключает мост.

Транспорт: асинхронный POST через первый доступный legacy-конструктор: `window.XMLHttpRequest`, глобальный `XMLHttpRequest`, `ActiveXObject("Microsoft.XMLHTTP")`, `Common.API.XMLHttpRequest`. Проверка объекта и всех методов (`open`, `setRequestHeader`, `send`) защищена. Если ни один конструктор не работает, причина `NO_TRANSPORT · XHR=...,GLOBAL=...,ACTIVEX=...,COMMON=...` отображается на экране, а диагностика продолжается локально. `fetch`, Promises, async/await, WebSocket и chunked upload не используются.

Совместимость: `CONFIRMED_IN_CODE` для ES5-синтаксиса и guard-логики; XHR уже используется в других модулях проекта (`widget-manager-diagnostics.js`, `external-apps-provider.js`, `real-renderingcontrol-provider.js`) — `CONFIRMED_IN_CODE`. Реальный прогон на UE32ES6307 показал `Bridge: ENABLED · READY · XMLHttpRequest`, успешные POST на `http://192.168.88.254:8766` и заголовок `X-Svyatogor-Token`: `CONFIRMED_ON_TV`. Это подтверждает именно этот endpoint и конфигурацию, не произвольные CORS/заголовки на других хостах.

## 5. Форматы данных

Событие в `events.jsonl` (одна строка = одно событие, порядок сохранения = порядок приёма):

```json
{
  "category": "PLAYER_API_DISCOVERY",
  "event": "ACTION_START",
  "level": "INFO",
  "payload": {"action": "globals", "index": 1},
  "received_at_pc": "2026-11-29T22:45:12+03:00",
  "sequence": 12,
  "session_id": "PAD-20261129-224500-000001",
  "timestamp_tv": "2026-11-29T22:45:11"
}
```

`timestamp_tv` — время ТВ; `received_at_pc` добавляется Collector и никогда не перезаписывает время ТВ. Повторная отправка того же `(session_id, sequence)` не создаёт вторую строку.

`report.json` создаётся один раз:

```json
{
  "schema_version": 1,
  "session_id": "PAD-20261129-224500-000001",
  "received_at_pc": "...",
  "report": {
    "status": "CONFIRMED_ON_TV",
    "mode": "UE32ES6307_TV",
    "actions": [{"action": "session", "status": "CONFIRMED_ON_TV · SESSION"}],
    "safety": "no playback or state-changing Player command was sent",
    "classification": "TV observations=CONFIRMED_ON_TV; ...",
    "event_count": 28,
    "details": {"log": ["SESSION ...", "MODE ..."]}
  }
}
```

`metadata.json` — создаётся при первом событии и не перезаписывается; `errors.log` — ошибки приёма на ПК, включая некорректный JSON, превышение лимита размера, неизвестный путь и отсутствие токена (без значения токена).

## 6. События Player API Discovery на ПК

После выполнения действий 01…11 в `events.jsonl` должны появиться (в порядке):

1. `SESSION_START` — ID сессии из Bridge.
2. Для каждого действия: `ACTION_START`, затем специфические события и `ACTION_RESULT`:
   - 02: `GLOBAL_TYPES` (name/type/detail для каждого кандидата);
   - 03: `OWN_PROPERTIES` (own-имена и их typeof);
   - 04: `PROTOTYPE_SHAPE` (prototype/__proto__);
   - 05–08, 10: только `ACTION_START` + `ACTION_RESULT` (результат Open содержит возвращаемое значение и safety-описание);
   - 09: `PLAYER_SURFACE` (типы Open/Execute/Play/InitPlayer/...);
   - 11: `ACTION_RESULT` с полным локальным логом.
3. `SESSION_END` — последнее событие.
4. Отдельный POST `/api/report` с итоговым status, actions, safety, classification и логом.

Экран `DISCOVERY` не содержит команд воспроизведения: Bridge отправляет только наблюдения и строки лога. Отдельный ограниченный модуль `PLAYER NATIVE PROBE` может отправить `METHOD_CALL` с именем уже выполненного user-gated вызова (`InitPlayer`, `StartPlayback`, `GetDuration`, `Stop`) как наблюдение; `Execute()` в нём не вызывается ни при каких условиях.

## 7. Безопасность и ограничения

- По умолчанию bind только `127.0.0.1`; LAN требует `--lan` или явного `--host` плюс токен.
- Нет endpoint'ов для выполнения команд, записи произвольных файлов или чтения файлов ТВ.
- session ID проверяется regex; path separators и `..` отклоняются.
- Лимит тела запроса, отклонение chunked, обработка битых JSON и единичных ошибок без остановки сервера.
- Токен сравнивается через `hmac.compare_digest`, передаётся только в заголовке, не логируется.
- Очередь только в памяти: после перезапуска виджета неотправленные события теряются. Гарантии доставки после перезапуска нет.
- При недоступности ПК события хранятся в очереди до исчерпания `maxRetries` (по умолчанию 3); затем событие удаляется и учитывается в `failed`. Лимит очереди — 200, старые события вытесняются.
- Батч поддерживается Collector (`{"events":[...]}`, до 64), но Bridge по умолчанию отправляет по одному событию: это safest путь для старого WebKit.
- Collector сам по себе не является доказательством совместимости с Orsay: локальный HTTP-тест на ПК имеет статус `STUB_ONLY`/`CONFIRMED_IN_CODE`. Статусы `CONFIRMED_ON_TV` и `CONFIRMED_ON_PC` присвоены только после реального прогона на UE32ES6307.

## 8. Проверка на ТВ

1. Запустить Collector на ПК с `--lan` и токеном; запомнить напечатанный LAN IP и port.
2. Установить ZIP с этим экраном на UE32ES6307.
3. Открыть `section-system.html?group=1&item=4&collector=http://<PC-IP>:8766`.
4. Убедиться, что `MODE = UE32ES6307 · TV` и `DEBUG BRIDGE = ENABLED · READY`.
5. Нажимать ENTER на строках 01…11 по порядку.
6. На ПК проверить `events.jsonl` и `report.json`; статус приёма — `CONFIRMED_ON_PC`.
7. Если `DEBUG BRIDGE = DISABLED · NO_TRANSPORT` или события не приходят — записать точную строку и продолжить локально; статус остаётся `UNCONFIRMED`.

### 8.1. Подтверждённый прогон 2026-11-29

Сессия `PAD-20261129-233437-860096`: на UE32ES6307 экран показал `DEBUG BRIDGE = ENABLED · READY · XMLHttpRequest`. Collector принял `events.jsonl` (28 событий, sequence 1…28) и отдельный `/api/report`; `report.json` содержит `status: CONFIRMED_ON_TV`, `event_count: 28`, `events_failed: 0`, `events_dropped: 0`. Путь: `debug/sessions/PAD-20261129-233437-860096/`. `timestamp_tv` не перезаписан, `received_at_pc` добавлен. Токен передавался только в заголовке и не попал ни в события, ни в отчёт.

Статус: XHR-транспорт и заголовок на этом LAN endpoint — `CONFIRMED_ON_TV`; приём и файлы на ПК — `CONFIRMED_ON_PC`. Предыдущие VM/QA-проверки остаются `STUB_ONLY` и не подменяют этот результат.

## 9. Устранение проблем

- **События не приходят**: проверить, что Collector слушает LAN IP, а не loopback; что токен совпадает; что URL в `?collector=` содержит `http://` и port.
- **CORS/Preflight**: Collector разрешает origin `null`, `file:` и localhost; `OPTIONS` разрешает `Content-Type` и `X-Svyatogor-Token`. Если старый WebKit не отправляет `Origin`, запрос всё равно принимается.
- **413 BODY_TOO_LARGE**: уменьшить payload или поднять `--max-body`.
- **TOKEN_REQUIRED в errors.log**: токен передан в URL или не передан вовсе; передавать только заголовок.
- **События дублируются**: Collector дедуплицирует по `(session_id, sequence)`; повторная отправка после перезапуска Collector не дублирует строки, если `events.jsonl` сохранён.
- **report.json уже существует**: Collector не перезаписывает отчёт; для нового запуска нажать действие 01 (новая сессия).

## 10. Статус проверок

См. фактические результаты в разделе «Результаты тестов» отчёта (`docs/research/PLAYER_API_DISCOVERY.md`). Локальные HTTP/VM проверки не заменяют приём с физического ТВ.

## 11. Player Native Probe и Bridge (2026-11-30)

Bridge не изменялся. Добавлен только новый producer: `js/runtime/player-native-probe.js`. Он использует уже проверенный XHR POST `/api/events`, тот же session ID и заголовок `X-Svyatogor-Token`, но не вызывает `newSession()` и не отправляет второй `/api/report`.

Новые события:

| Event | Когда | Payload (сокращённо) |
| --- | --- | --- |
| `FILE_VERIFICATION_START` | перед перечислением одного USB-каталога | `path`, `dir`, `note` |
| `FILE_VERIFICATION` | перед `InitPlayer` и перед `StartPlayback` | `path`, `ok`, `via`, `attempts` |
| `CALLBACKS_INSTALL_START` | перед назначением callback-ов OBJECT | `listener`, `names` |
| `METHOD_CALL_START` | до каждого вызова NPAPI | `action`, `method`, `args`, `at` |
| `CALLBACKS_INSTALLED` | при user-gated `InitPlayer` | список назначенных event properties |
| `METHOD_CALL` | после реального вызова | `method`, `args`, `returned`, `returnedType`, `ok`, `error`, `at` |
| `PLAYER_EVENT` | firmware callback сработал | `callback`, `args`, `at` |
| `PROBE_REPORT` | действие 07 | `status`, `actions`, `callMethods`, `callbackNames`, `log` |

`PROBE_REPORT` дублирует полный лог в `DIAGNOSTIC LOG`, поэтому сетевой сбой не теряет диагностику. `callMethods` и `callbackNames` добавлены специально плоскими массивами: `safePayload(..., depth=3)` старого Bridge иначе превратил бы вложенные объекты в `<depth-limit>`.

Локальная проверка `player-native-probe-integration-audit.js` (10/10) подтверждает: 7 пар `ACTION_START`/`ACTION_RESULT`, 4 `METHOD_CALL`, `SESSION_START` не дублируется, второго `/api/report` нет, sequence непрерывный, `timestamp_tv` сохраняется, токен — только в заголовке, `Execute` не появляется. Статус этой проверки — `CONFIRMED_ON_PC` / `STUB_ONLY` для Player-методов.

Первый физический прогон панели выполнен: сессия `PAD-20261130-001239-937806` доставила 22 события (sequence 1…22) и `PROBE_REPORT` с `status: CONFIRMED_ON_TV · OBSERVATION ONLY`. Приняты `ACTION_START`/`ACTION_RESULT` для всех 7 действий, `DIRECT_INSPECT`, `DIRECT_CREATED`, `SEF_INSPECT`, `FILE_VERIFICATION` и `PROBE_REPORT`. `METHOD_CALL`, `CALLBACKS_INSTALLED` и `PLAYER_EVENT` не отправлялись: до `InitPlayer` файловый gate заблокировал действие 04.

`FILE_VERIFICATION.attempts` показал, что старый зонд не проходил construction для host object с `typeof FileSystem=object`. Исправление повторяет алгоритм USB Media Browser (4 aliases, direct `readDir`, затем guarded `new` для function и object) и добавляет `attempts` в payload/лог. OBJECT-вставка тоже приведена к рабочему варианту `DISCOVERY`: `innerHTML` + `display:block` в нулевом видимом контейнере. Оба исправления проверены только на ПК (`player-native-probe-audit.js` 32/32, integration 10/10, visual QA 23/23).

Статус первой сессии: доставка событий и safety gate — `CONFIRMED_ON_TV` + `CONFIRMED_ON_PC`; вызовы Player, callback-и и звук — `UNCONFIRMED`.

Вторая сессия `PAD-20261130-002514-575354` (14 событий) подтвердила на ТВ правильную вставку OBJECT: `InitPlayer`/`Play`/`StartPlayback` стали `function`. Нажатие 04 вызвало hard-kill виджета: состояние «Запуск» на пару секунд, затем выход в каналы/Smart TV. `ACTION_START` для `initialize` и `FILE_VERIFICATION` не дошли до Collector, поэтому Bridge-очередь добавила принудительный `flush()` перед ACTION_START, FILE_VERIFICATION_START, CALLBACKS_INSTALL_START и METHOD_CALL_START.

Причина, найденная в `service.videocore.js:817-828`: direct OBJECT ожидает строковые callback-пути (`PlayerEvtListener.OnXxx`), а probe назначал JS-функции. Теперь `installCallbacks()` создаёт `window.PlayerEvtListener`, присваивает только строки; обработчики в listener пишут `PLAYER_EVENT`. Статус фикса — `CONFIRMED_IN_CODE` / PC-tests `STUB_ONLY`; на ТВ `UNCONFIRMED`. Текущий архив: `Svyatogor_1_10_9_callback_contract_Europe_20261130.zip`, SHA-256 `b22850c53730759168f23fc4a53ba45817708984e32f951ba33e4789623db355`.

Финальный прогон `PAD-20261130-003627-667901` подтвердил весь Bridge-контракт на ТВ: `FILE_VERIFICATION_START` → `FILE_VERIFICATION` → `CALLBACKS_INSTALL_START` → `CALLBACKS_INSTALLED` (12 string assignments) → `METHOD_CALL_START`/`METHOD_CALL` для `InitPlayer` и `StartPlayback` → `PLAYBACK_RESULT` → 69+ `PLAYER_EVENT` → `PROBE_REPORT` → `ACTION_RESULT`. Hard-kill больше не происходил. `Stop` не был записан внутри этого сеанса Probe, но полный цикл с `Stop` и повторной инициализацией подтверждён пользователем отдельно.
