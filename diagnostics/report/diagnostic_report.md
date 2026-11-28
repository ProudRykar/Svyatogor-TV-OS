# Svyatogor TV OS — этап 2: проверка read-only UPnP SOAP API

**Устройство:** Samsung UE32ES6307 (Orsay / Legacy Smart TV, Y2012), `192.168.88.249`, MAC `F4:7B:5E:14:F5:1D`
**Дата обследования:** 2026-11-27
**Режим:** строго read-only. Ни одно состояние телевизора не изменилось.

---

## 1. Что делалось и границы

Выполнена проверка фактической работоспособности 30 разрешённых SOAP-actions из четырёх сервисов Samsung UPnP. Все действия прошли предварительную классификацию по SCPD: действие отправлялось только если оно входило в явный allow-list, присутствовало в SCPD, не совпадало с запрещёнными паттернами (`Set*`, `Send*`, `Run*`, `Play`, `Stop`, `Seek`, `Delete*`, `CheckPIN`, `EnforceAKE` и т. д.) и его входные аргументы были заранее определены как read-only селекторы (`InstanceID`, `Channel`, `ConnectionID`).

**Отправлялось только:**
- HTTP GET: 10 XML-файлов (4 device description + 6 SCPD) и 3 бинарных/blob-URL, полученных из SOAP-ответов;
- HTTP POST: 30 уникальных read-only SOAP actions (34 фактические POST-передачи с учётом 4 повторов при сетевых ошибках).

**Не отправлялось:** `SetMainTVChannel`, `SetMainTVSource`, `SetVolume`, `SetMute`, `SendKeyCode`, `RunBrowser`, `SendBrowserCommand`, `Play`, `Stop`, `Pause`, `Seek`, `Next`, `Previous`, `StartInstantRecording`, `DeleteSchedule`, `CheckPIN`, `EnforceAKE`, любые 다른 actions вне списка,произвольные SOAP-actions «на пробу», POST на порт 80, авторизация/обходы/эксплойты, WOL, KEY_* и перезагрузка.

**Параметры запросов:** SOAP 1.1, точный `SOAPAction` из `<serviceType>` device description (не угадывался), timeout 5 с, только последовательные запросы, интервал ≥0.5 с, не более одного повтора только при сетевой ошибке, автоматические retry-адаптеры отключены. XML разбирался до отправки; SOAP Fault не игнорировался; пароли/PIN/токены не сохранялись.

### Важное расхождение с условием задачи

В задании control URL и description URL указаны без порта (`http://192.168.88.249/smp_2_` и т. д.). Проверка показала:

| Проверка | Результат |
|---|---|
| `GET http://192.168.88.249:80/smp_2_` | `HTTP/1.1 403 Forbidden`, `Server: Swift1.0` |
| `GET http://192.168.88.249:7676/smp_2_` | `HTTP/1.1 200 OK`, `SERVER: SHP, UPnP/1.0, Samsung UPnP SDK/1.0` |

Все SOAP-запросы поэтому отправлялись на **порт 7676** — адрес из SSDP `LOCATION`, который телевизор сам анонсирует. Это не обход ошибки: использован единственный задокументированный устройством endpoint. Попыток POST на порт 80 не было.

---

## 2. Подготовка: XML и точные serviceType

Файлы сохранены в `device/descriptions/` и `device/scpd/`:

| Desc | SCPD | Сервис | serviceType (из XML) | Control URL |
|---|---|---|---|---|
| `smp_10_` | `smp_11_` | MainTVAgent2 | `urn:samsung.com:service:MainTVAgent2:1` | `/smp_12_` |
| `smp_18_` | `smp_19_` | RenderingControl | `urn:schemas-upnp-org:service:RenderingControl:1` | `/smp_20_` |
| `smp_18_` | `smp_22_` | ConnectionManager | `urn:schemas-upnp-org:service:ConnectionManager:1` | `/smp_23_` |
| `smp_18_` | `smp_25_` | AVTransport | `urn:schemas-upnp-org:service:AVTransport:1` | `/smp_26_` |

Все 10 XML загрузились с HTTP 200 и разобрались корректно. В SCPD Samsung **нет** элемента `<serviceType>` — он взят из device description, как и требулось. В SCPD найдено 61 / 18 / 5 / 16 actions соответственно. Детальный разбор аргументов (direction, relatedStateVariable, dataType, allowedValueList) сохранён в `device/scpd_argument_inspection.txt`.

Значения входных аргументов выбраны по SCPD, а не наугад: `InstanceID=0` (стандартный первичный экземпляр UPnP; в SCPD нет allowedValueList), `Channel=Master` (единственное значение в allowedValueList SCPD), `ConnectionID=0` — только из ответа `GetCurrentConnectionIDs`.

---

## 3. Итоговая таблица результатов

Всего: **25 SUCCESS, 2 SOAP_FAULT, 3 TIMEOUT**. HTTP_ERROR, PARSE_ERROR и SKIPPED — 0.

| Service | Action | HTTP status | SOAP result | Значение | Статус |
|---|---|---|---|---|---|
| MainTVAgent2 | GetAvailableActions | — | нет ответа | 2 попытки по 5 с, `ReadTimeout` | TIMEOUT |
| MainTVAgent2 | GetCurrentMainTVChannel | — | нет ответа | 2 попытки по 5 с, `ReadTimeout` | TIMEOUT |
| MainTVAgent2 | GetCurrentExternalSource | — | нет ответа | 2 попытки по 5 с, `ReadTimeout` | TIMEOUT |
| MainTVAgent2 | GetSourceList | 200 | `Result=OK` | `CurrentSourceType=TV, ID=0`; 7 источников: TV(0,Yes), SCART(71,Yes), HDMI1/DVI(67,No), HDMI2(68,No), HDMI3(69,No), AV(55,No), COMPONENT(61,No) | SUCCESS |
| MainTVAgent2 | GetCurrentProgramInformationURL | 200 | `Result=OK` | `http://192.168.88.249:9090/BinaryBlob/1/CurrentProgInfo.dat`; GET → 200, 94 B, пустой XML `<CurrentProgramInformation/>` | SUCCESS |
| MainTVAgent2 | GetCurrentContentRecognition | 200 | `Result=NOTOK` | канал/программа не распознаны | SUCCESS |
| MainTVAgent2 | GetChannelListURL | 200 | `Result=OK` | version `249`, `ChannelListType=0x01`, Sort=Number, URL `.../BinaryBlob/2/ChannelList.dat`; GET → 200, 23 564 B, бинарный формат (видны названия каналов: Diva Universal, TV1000 Action, Fox Life, Eurosport и др.) | SUCCESS |
| MainTVAgent2 | GetScheduleListURL | 200 | `Result=OK` | `.../BinaryBlob/3/ScheduleList.dat`; GET → 200, 68 B, пустой XML `<ScheduleList/>` | SUCCESS |
| MainTVAgent2 | GetCurrentBrowserURL | 200 | `Result=NOTOK_OtherMode` | браузер не активен / режим не тот | SUCCESS |
| MainTVAgent2 | GetMBRDeviceList | 200 | `Result=OK` | `<MBRDeviceList/>` — пусто | SUCCESS |
| MainTVAgent2 | GetDTVInformation | 200 | `Result=OK` | `SupportTVVersion=2012`, `SupportDTV=Yes`, `SupportGetAvailableActions=Yes`, `SupportBluetooth=Yes`, `SupportPVR=Yes`, `NumberOfRecord=1`, `SupportAntMode=1,2,3`, `SupportRegionalVariant=No` | SUCCESS |
| MainTVAgent2 | GetAVOffStatus | 200 | `Result=NOTOK_NotSupport` | функция не поддерживается | SUCCESS |
| MainTVAgent2 | GetBannerInformation | 200 | `Result=NOTOK_NotSupport` | функция не поддерживается | SUCCESS |
| RenderingControl | GetVolume | 200 | response | `CurrentVolume=0` (InstanceID=0, Channel=Master) | SUCCESS |
| RenderingControl | GetMute | 200 | response | `CurrentMute=0` | SUCCESS |
| RenderingControl | GetBrightness | 200 | response | `CurrentBrightness=100` | SUCCESS |
| RenderingControl | GetContrast | 200 | response | `CurrentContrast=65` | SUCCESS |
| RenderingControl | GetSharpness | 200 | response | `CurrentSharpness=88` | SUCCESS |
| RenderingControl | GetColorTemperature | 200 | response | `CurrentColorTemperature=3` | SUCCESS |
| RenderingControl | X_GetAudioSelection | 500 | SOAP Fault | `s:Client / UPnPError`, `errorCode=501`, `Action Failed` | SOAP_FAULT |
| RenderingControl | X_GetVideoSelection | 500 | SOAP Fault | `s:Client / UPnPError`, `errorCode=501`, `Action Failed` | SOAP_FAULT |
| ConnectionManager | GetProtocolInfo | 200 | response | `Source=""`; `Sink` — 285 DLNA-профилей (LPCM, MP3, AAC, AC3, MPEG-2/4, AVC, WMV, JPEG/PNG и др.) | SUCCESS |
| ConnectionManager | GetCurrentConnectionIDs | 200 | response | `ConnectionIDs=0` | SUCCESS |
| ConnectionManager | GetCurrentConnectionInfo | 200 | response | `RcsID=0`, `AVTransportID=0`, `ProtocolInfo=""`, `PeerConnectionManager=""`, `PeerConnectionID=-1`, `Direction=Output`, `Status=Unknown` | SUCCESS |
| AVTransport | GetMediaInfo | 200 | response | `NrTracks=0`, `MediaDuration=0:00:00`, `CurrentURI=""`, `PlayMedium=NETWORK,NONE` | SUCCESS |
| AVTransport | GetTransportInfo | 200 | response | `CurrentTransportState=NO_MEDIA_PRESENT`, `CurrentTransportStatus=OK`, `CurrentSpeed=1` | SUCCESS |
| AVTransport | GetPositionInfo | 200 | response | `Track=0`, `TrackDuration=0:00:00`, `RelTime=0:00:00`, `TrackURI=""` | SUCCESS |
| AVTransport | GetDeviceCapabilities | 200 | response | `PlayMedia=NETWORK,NONE`, `RecMedia=NOT_IMPLEMENTED` | SUCCESS |
| AVTransport | GetTransportSettings | 200 | response | `PlayMode=NORMAL`, `RecQualityMode=NOT_IMPLEMENTED` | SUCCESS |
| AVTransport | GetCurrentTransportActions | 200 | response | `Actions=""` — пусто | SUCCESS |

### Примечания к статусам

- **SUCCESS** означает корректный SOAP response, а не обязательно полезные данные. `Result=NOTOK`, `NOTOK_OtherMode`, `NOTOK_NotSupport` — успешные ответы, сообщающие об отсутствии данных/функции.
- Первоначально два ответа с HTTP 500 были помечены как HTTP_ERROR; после разбора тела они переклассифицированы в **SOAP_FAULT** (UPnP часто возвращает Fault с кодом 500). Переклассификация выполнена офлайн по уже сохранённым телам ответов, без новых запросов.
- `GetCurrentConnectionInfo` в первом прогоне был пропущен из-за избыточно консервативной проверки аргумента `ConnectionID`. После исправления классификатора он отправлен **один раз** со значением `ConnectionID=0`, взятым из успешного `GetCurrentConnectionIDs`. Пропусков в финальных результатах нет.
- Три TIMEOUT-actions: запросы были корректны (сохранены в `soap/raw/*request.xml`), но ответа не было ни через 5 с, ни после одного повтора (≈10,5 с на действие). Те же три действия находятся на том же control URL `/smp_12_`, где 10 других actions успешно ответили — проблема специфична для самих actions, а не для доступности endpoint. Причина не установлена; альтернативные методы не применялись.

---

## 4. Ответы на вопросы

**1. Удаётся ли получить текущий телеканал?**
Нет. `GetCurrentMainTVChannel` дважды истёк по таймауту. Косвенных данных недостаточно: `CurrentProgInfo.dat` содержит пустой XML, `GetCurrentContentRecognition` вернул `NOTOK`. Список каналов доступен (23,5 КБ бинарных данных с именами каналов), но в нём нет надёжного маркера текущего канала. **Вывод: текущий номер/название канала через проверенные read-only SOAP-actions не получено.**

**2. Можно ли определить текущий источник сигнала?**
Да, косвенно и с высокой уверенностью: `GetSourceList` вернул `<CurrentSourceType>TV</CurrentSourceType><ID>0</ID>`, то есть сейчас активен TV-тюнер. Прямой `GetCurrentExternalSource` истёк по таймауту, поэтому «внешний источник» как таковой не подтверждён — но активный источник TV подтверждён из другого ответа.

**3. Возвращается ли список доступных источников?**
Да. 7 записей: TV (ID 0, Connected=Yes), SCART (71, Yes), HDMI1/DVI (67, No), HDMI2 (68, No), HDMI3 (69, No), AV (55, No), COMPONENT (61, No). Поля `Editable`, `Connected`, `SupportView` также присутствуют.

**4. Удаётся ли получить текущую громкость?**
Да: `CurrentVolume=0` при `InstanceID=0`, `Channel=Master`. Значение получено корректно; его семантика (0 = минимальное значение или «нет аудиовыхода») дополнительно не проверялась, так как изменение громкости запрещено.

**5. Можно ли определить состояние Mute?**
Да: `CurrentMute=0`, то есть по стандартной кодировке UPnP — не выключено. Уверенность высокая, но проверка «включено/выключено» на слух не проводилась.

**6. Доступны ли яркость и контрастность для чтения?**
Да: `CurrentBrightness=100`, `CurrentContrast=65`. Дополнительно доступны `CurrentSharpness=88` и `CurrentColorTemperature=3`.

**7. Возвращается ли информация о воспроизводимом медиаконтенте?**
Формально да, но содержимого нет: `GetMediaInfo` → `NrTracks=0`, `CurrentURI=""`; `GetPositionInfo` → `Track=0`, `0:00:00`, пустой `TrackURI`; `CurrentProgInfo.dat` — пустой XML. Активного медиафайла в момент проверки не было.

**8. Можно ли получить информацию о текущем состоянии медиаплеера?**
Да: `GetTransportInfo` → `NO_MEDIA_PRESENT` / `OK` / скорость `1`; `GetTransportSettings` → `PlayMode=NORMAL`; `GetCurrentTransportActions` → пусто. Состояние читается стабильно.

**9. Какие действия доступны без изменения состояния телевизора?**
Подтверждено 25 actions:
- **MainTVAgent2:** GetSourceList, GetCurrentProgramInformationURL, GetCurrentContentRecognition, GetChannelListURL, GetScheduleListURL, GetCurrentBrowserURL, GetMBRDeviceList, GetDTVInformation, GetAVOffStatus, GetBannerInformation.
- **RenderingControl:** GetVolume, GetMute, GetBrightness, GetContrast, GetSharpness, GetColorTemperature.
- **ConnectionManager:** GetProtocolInfo, GetCurrentConnectionIDs, GetCurrentConnectionInfo.
- **AVTransport:** все 6 Get* actions.

Кроме того, все 4 blob-URL доступны через GET. Не подтверждены (таймаут): GetAvailableActions, GetCurrentMainTVChannel, GetCurrentExternalSource. Не поддерживаются устройством: X_GetAudioSelection, X_GetVideoSelection (Fault 501); GetAVOffStatus/GetBannerInformation/GetCurrentBrowserURL/GetCurrentContentRecognition Return `NOTOK*`.

**10. Какие ограничения обнаружены?**
- Три ключевых action'а MainTVAgent2 не отвечают в пределах 5 с (даже после одного повтора) — текущий канал и прямой текущий внешний источник остаются неизвестными.
- Нет actions для текущего канала/программы сfta в читаемом виде: `CurrentProgInfo.dat` и `ScheduleList.dat` пусты; `ChannelList.dat` — проприетарный бинарный формат.
- Два X_Get* action'а RenderingControl возвращают `UPnPError 501`.
- Многие ответы — штатные `NOTOK*`, то есть API сообщает об отсутствии данных, а не об ошибке.
- AVTransport в момент проверки не имел медиаконтента (`NO_MEDIA_PRESENT`).
- Description/control доступны только на порту 7676; порт 80 отдаёт 403.
- Не проверялись: eventing/подписки, DIAL launch, TCP 55000 handshake, Set* actions — все вне разрешённого объёма.
- Точная прошивка `T-MST10PDEUC-2007.0` по сети не подтверждена (данные пользователя); в `GetDTVInformation` есть только `SupportTVVersion=2012`.

---

## 5. UPnP как основа Svyatogor TV Runtime

**Оценка: пригоден как слой телеметрии, но не как единственная основа runtime.**

Что можно взять за основу уже сейчас:
- надёжный набор read-only датчиков: активный источник (из GetSourceList), список источников с флагами подключения, громкость/mute, яркость/контраст/резкость/цветовая температура, состояние AVTransport, capabilities DMR (285 профилей Sink), версия/возможности DTV (Y2012, DTV/PVR/Bluetooth), URL на channel/schedule/program blobs;
- стабильный SOAP 1.1 на порту 7676 с корректными Fault-ответами — предсказуемый интерфейс;
- `NOTOK*` и пустые значения следует моделировать как нормальные состояния, а не как сбой.

Чего не хватает для полноценного runtime:
- **нет текущего канала** — ключевое состояние для TV-прошивки не читается;
- нет Packaging/telemetry eventing — подписки на события не проверялись, нужен собственный polling;
- channel list — проприетарный бинарный формат, требует отдельного парсера;
- часть action'ов нестабильна (таймауты) — нужен explicit timeout/fallback в архитектуре;
- UPnP не даёт управления (Set*, KEY_*) и не заменяет widget runtime / DIAL / локальный UI;
- модель данных Samsung (`Result`, вложенные XML-строки, `NOTOK_NotSupport`) требует адаптера, а не прямого проброса в UI.

**Рекомендация:** строить Svyatogor TV Runtime с UPnP как одного из источников состояния (adapter + local state model + graceful degradation), а не как единственного бэкенда. Управление и недостающую телеметрию нужно искать в других, отдельно авторизованных каналах (TCP 55000 с handshake и подтверждением на экране, DIAL, Orsay widget API) — в рамках данного задания они не трогались.

---

## 6. Что именно отправлено телевизору, что получено, что пропущено

**Отправлено (HTTP GET):** 10 XML-документов (`/smp_2_`, `/smp_3_`, `/smp_6_`, `/smp_7_`, `/smp_10_`, `/smp_11_`, `/smp_18_`, `/smp_19_`, `/smp_22_`, `/smp_25_` на порту 7676) и 3 blob-файла на порту 9090 (`CurrentProgInfo.dat`, `ChannelList.dat`, `ScheduleList.dat`).

**Отправлено (HTTP POST):** 30 уникальных read-only SOAP actions (34 передачи с учётом повторов): 13 MainTVAgent2, 8 RenderingControl, 3 ConnectionManager, 6 AVTransport. Каждый запрос содержал только разрешённые входные аргументы: `{}`, `InstanceID=0`, `Channel=Master` или `ConnectionID=0`. Запрещённых actions не отправлялось ни одного.

**Получено:** 25 корректных SOAP-ответов, 2 SOAP Fault (`UPnPError 501 Action Failed`), 3 таймаута без ответа. Все тела ответов, заголовки и запросы сохранены в `soap/raw/`; структурированные результаты — в `soap/parsed/` и `report/results.json`; ошибки — в `soap/errors/`.

**Пропущено:** в финальном прогоне — ничего из списка разрешённых. Первоначально `GetCurrentConnectionInfo` был пропущен из-за консервативной проверки, затем успешно выполнен с ConnectionID из предыдущего read. Все запрещённые actions (Set*/SendKeyCode/RunBrowser/Play/Stop/.../CheckPIN/EnforceAKE) пропущены намеренно и не отправлялись. Альтернативные методы обхода ошибок не применялись.

---

## 7. Файлы

```
diagnostics/
├── device/
│   ├── descriptions/        # smp_2_, smp_6_, smp_10_, smp_18_ (+ headers)
│   ├── scpd/                # smp_3_, smp_7_, smp_11_, smp_19_, smp_22_, smp_25_ (+ headers)
│   └── scpd_argument_inspection.txt
├── soap/
│   ├── raw/                 # *.request.xml, *.headers.txt, *.response.xml
│   ├── parsed/              # по JSON на каждый action
│   ├── errors/              # TIMEOUT / SOAP_FAULT детали
│   ├── blobs/               # 3 GET-ответа с :9090
│   ├── soap_diagnostic_console.txt
│   └── connection_info_continuation.txt
├── report/
│   ├── diagnostic_report.md # этот файл
│   └── results.json         # 30 записей со всеми требуемыми полями
└── scripts/
    └── upnp_readonly_diagnostic.py  # полный сценарий (режим full / connection-info-only)
```

---

## Краткий итог

Read-only UPnP API Samsung UE32ES6307 в основном работоспособен: 25 из 30 разрешённых actions вернули корректные данные. Надёжно читаются источник и его список, громкость/mute, параметры изображения, состояние медиаплеера, capabilities и URL на данные каналов/расписания. Три действия (текущий канал, прямой текущий источник, список доступных actions) не отвечают в пределах 5 с, два X_Get* не поддерживаются (Fault 501). Для Svyatogor TV OS UPnP пригоден как слой наблюдения/телеметрии, но не как единственный источник состояния: текущий канал нужно получать через другие, отдельно санкционированные каналы. Ни одно состояние телевизора не было изменено.
