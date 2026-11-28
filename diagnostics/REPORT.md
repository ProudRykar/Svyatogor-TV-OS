# Samsung UE32ES6307 — Diagnostic Report

Дата диагностики: 2026-11-27, 23:21–23:34 (UTC+03:00).
Цель: пассивная, read-only диагностика телевизора `192.168.88.249` для проекта Svyatogor TV OS.
Хост диагностики: `192.168.88.254/24` (интерфейс `eno2`), шлюз `192.168.88.1`.

**Обозначения достоверности:**

| Метка | Значение |
|---|---|
| **Подтверждено** | Прямо наблюдалось в ходе этой диагностики. |
| **Высокая** | Наблюдение + независимая документация либо несколько совпадающих признаков. |
| **Средняя** | Один косвенный признак или документация без проверки на устройстве. |
| **Гипотеза** | Предположение; на устройстве не проверялось. |

**Соблюдение ограничений:** изменений прошивки, не было установок ПО, рутинга, эксплойтов, записи в ФС телевизора, перезапусков, управляющих команд (KEY_*), UPnP POST-запросов, WOL, смены сети, DoS/flood. Все активные проверки направлены только на `192.168.88.249`; SSDP M-SEARCH выполнен с MX=2 и минимальной частотой (2 запроса/пакета). Полный TCP-скан выполнялся с `--max-rate 1000`, без aggressive-таймингов.

---

## 1. Device Identification

### 1.1 Производитель сетевого интерфейса

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `grep -i F47B5E /usr/share/nmap/nmap-mac-prefixes` | `F47B5E Samsung Electronics` | OUI MAC-адреса указывает на Samsung Electronics. | **Подтверждено** |
| `grep -i F47B5E /usr/share/hwdata/oui.txt` | `F4-7B-5E (hex) Samsung Electronics Co.,Ltd`, `F47B5E (base 16) ...` | Второе независимое подтверждение вендора. | **Подтверждено** |
| `ip neigh show 192.168.88.249` | `lladdr f4:7b:5e:14:f5:1d REACHABLE` | MAC, заявленный пользователем, совпадает с观察到 ARP-записью. | **Подтверждено** |

### 1.2 Модель — ключевое уточнение

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `curl/raw GET http://192.168.88.249:7676/smp_2_`, `/smp_6_`, `/smp_10_`, `/smp_18_` | Во всех четырёх XML: `<friendlyName>[TV]UE32ES6307</friendlyName>`, `<modelName>UE32ES6307</modelName>` | **Модель подтверждена как UE32ES6307** — это данные самого устройства, а не сетевая сигнатура. | **Подтверждено** |
| `nmap -sV ...` | `9090/tcp ... Samsung UE55D7000 TV http config`, `cpe:/h:samsung:ue55d7000` | Ложное срабатывание. В `/usr/share/nmap/nmap-service-probes` (~строка 9673) существует точное совпадение заголовков `HTTP/1.0 200 OK` + `Content-type: application/octet-stream` + `Cache-Control: no-cache`, которое помечается как UE55D7000. Порт 9090 отдаёт именно такой ответ на **любой** путь, поэтому Nmap не определял модель — он сопоставил шаблон ответа. | **Подтверждено (ложная сигнатура)** |
| `UPnP UDN` | `uuid:0c845880-00d2-1000-9130-f47b5e14f51d`, `0b532b80-...-f47b5e14f51d`, `0d1cef00-...-f47b5e14f51d`, `0ee6b280-...-f47b5e14f51d` | Суффикс UDN совпадает с MAC `f47b5e14f51d` — дополнительное подтверждение, что все четыре UPnP-устройства принадлежат одному ТВ. | **Подтверждено** |
| `sec:deviceID` | `7XCJEJIY7FJ4U` во всех четырёх описаниях | Единый device ID телевизора. | **Подтверждено** |

**Вывод:** UE55D7000 не следует считать моделью. Подтверждённая модель — **Samsung UE32ES6307**, что совпадает с предположением пользователя.

### 1.3 Платформа и ОС

| Команда / источник | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `cat upnp/smp_*.body.xml` | `<sec:ProductCap>...Y2012...</sec:ProductCap>` в трёх_description; DMR: `Y2012,WebURIPlayable,SeekTRACK_NR` | Поколение 2012 года подтверждено самим устройством (E-series). | **Подтверждено** |
| Samsung Developers, Legacy Platform overview | WebKit для 2012–2014; SDK Emulator 3.5 для платформы 2012; минимальный набор `index.html` + `config.xml` | Платформа — **Samsung Legacy Smart TV (Orsay)**, не Tizen. | **Высокая** |
| SamyGO / community (Frida issue #2883) | Платформа Samsung Orsay — Linux on ARM | Название «Orsay» — community-термин для этого поколения; вендор называет её Legacy Platform. | **Средняя** |
| `nmap -sV` → `OS: Bada`, `cpe:/o:samsung:bada:1.2` | Строка из `/usr/share/nmap/nmap-service-probes` (~11826): ответ UPnP 400 с пустым Content-Type → `p/AllShare UPnP/ o/Bada/` | **Ложное срабатывание Nmap.** Bada — мобильная ОС Samsung; TV-движок её не использует. Не использовать этот результат. | **Подтверждено (ложная сигнатура)** |
| `nmap -Pn -O ...` | `TCP/IP fingerprinting (for OS scan) requires root privileges. QUITTING!` | Определение ОС через Nmap не выполнено — ошибка честно фиксируется. TTL=64 и X11 «Unix» косвенно указывают на Linux-подобную систему. | **Гипотеза** (точная ОС/ядро не определены) |

### 1.4 Версия прошивки и сетевое имя

| Проверка | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| Пользовательские данные | `T-MST10PDEUC-2007.0` | Единственный источник версии прошивки. По сети подтвердить не удалось: служебные пути `/config`, `/config.xml` на порту 80 отвечают 403. | **Не подтверждено сетью** |
| Softpedia: firmware `T-MST10PDEUC-1030.0` для UE37ES6300U | Префикс `T-MST10PDEUC` встречается у ES6xxx | Форматное совпадение с E-series/MST10; косвенное подтверждение формата строки. | **Средняя** |
| DIAL GET `/ws/app/` | `<version>3.24903</version>` | Версия DIAL-сервиса, наблюдаемая по сети; **не** версия прошивки ТВ. | **Подтверждено** (как версия DIAL) |
| DHCP hostname | Отсутствует (данные пользователя) | DHCP-имя не объявлено. | **Подтверждено пользователем** |
| `dig -x 192.168.88.249 @192.168.88.1 +short`, `dig -x ... +short`, `host ...` | `communications error ... connection refused`, `no servers could be reached` | **Неудачная проверка:** reverse DNS недоступен (DNS-серверы refusal), сетевое имя через DNS получить нельзя. | **Подтверждено (отказ)** |
| UPnP `friendlyName` | `[TV]UE32ES6307` | Единственное наблюдаемое «сетевое имя» устройства. | **Подтверждено** |

### 1.5 UPnP-идентификаторы

| Устройство | UDN | deviceType | modelNumber |
|---|---|---|---|
| `/smp_2_` | `uuid:0c845880-00d2-1000-9130-f47b5e14f51d` | `urn:samsung.com:device:RemoteControlReceiver:1` | `1.0` |
| `/smp_6_` | `uuid:0b532b80-00be-1000-9e09-f47b5e14f51d` | `urn:dial-multiscreen-org:device:dialreceiver:1` | `1.0` |
| `/smp_10_` | `uuid:0d1cef00-00dc-1000-b16f-f47b5e14f51d` | `urn:samsung.com:device:MainTVServer2:1` | `1.0` |
| `/smp_18_` | `uuid:0ee6b280-00fa-1000-aaaf-f47b5e14f51d` | `urn:schemas-upnp-org:device:MediaRenderer:1` | `AllShare1.0` |

Источник: `upnp/ssdp_discovery.txt`, `upnp/smp_*.body.xml`. Достоверность: **Подтверждено**.

---

## 2. Network Configuration

| Проверка | Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|---|
| Ping | `ping -c 4 -W 2 192.168.88.249` | 4/4, 0% loss, min/avg/max 1.444/1.454/1.465 мс, TTL=64 | ТВ активен, в одном L2-сегменте. | **Подтверждено** |
| ARP/neighbor | `ip neigh show 192.168.88.249` | `dev eno2 lladdr f4:7b:5e:14:f5:1d REACHABLE` | MAC совпадает с ожидаемым. | **Подтверждено** |
| Traceroute | `traceroute -n -m 3 -w 1 192.168.88.249` | 1 hop, 0.286–0.394 мс | Прямое соединение без маршрутизаторов. | **Подтверждено** |
| Локальная сеть | `ip -br addr`, `ip route get 192.168.88.249` | `eno2 192.168.88.254/24`, маршрут `dev eno2 src 192.168.88.254` | Диагностический хост в той же подсети `192.168.88.0/24`. | **Подтверждено** |
| DHCP | данные пользователя | IP `192.168.88.249`, MAC `F4:7B:5E:14:F5:1D`, hostname отсутствует | Совпадает с ARP. | **Подтверждено** |
| Reverse DNS | `dig -x ...`, `host ...` | connection refused | Неудачная проверка; имя через DNS недоступно. | **Подтверждено (отказ)** |
| UPnP Date-заголовки | SSDP и HTTP ответы | `Date: Thu, 01 Jan 1970 00:15:xx GMT` | Внутренние часы ТВ не синхронизированы (1970); это может мешать TLS/логированию/авторизации. | **Подтверждено** |

---

## 3. Open Ports and Services

### 3.1 Сканирование

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `nmap -sT -Pn --top-ports 1000 -oA nmap/nmap_top1000 192.168.88.249` | 5 открытых: 80, 443, 6000, 7676, 9090; 995 closed | Базовый набор. 55000 и 3697 не входят в top-1000 и были бы пропущены. | **Подтверждено** |
| `nmap -sT -Pn -p1-65535 --max-rate 1000 --max-retries 1 -oA nmap/nmap_fulltcp 192.168.88.249` | 8 открытых: 80, 443, 3697, 6000, 7676, 9090, 55000, 55001; 65527 closed; 66.07 с | Полный диапазон подтверждён; сканирование с ограничением скорости, без flood. | **Подтверждено** |
| `nmap ... -sV --version-all` (все 8 портов сразу) | **Таймаут 300 с**,_output пустой, процесс завершён | **Неудачная проверка.** Причина — LONG-probe на «молчащих» портах. Перезапущено по одному порту с `--host-timeout`. | **Подтверждено (ошибка)** |
| `nmap -sT -Pn -p80,443,3697,7676,9090 -sV --version-intensity 4 --host-timeout 100s` | 80/443 `Samsung Swift httpd 1.0`; 3697 `nw-license?`; 7676 `upnp AllShare UPnP`; 9090 `Samsung UE55D7000 TV http config`; Service Info OS Bada | Версии сервисов получены; `UE55D7000`/`Bada` — ложные сигнатуры (см. §1). | **Подтверждено** |
| `nmap -sT -Pn -p6000 -sV --version-intensity 3 --host-timeout 35s` | `6000/tcp open X11 (access denied)`, `Service Info: OS: Unix` | X11 доступен, но авторизация запрещена. Unix — слабый косвенный признак ОС. | **Подтверждено** |
| `nmap -sT -Pn -p55000 -sV ...` | `55000/tcp open unknown` | Nmap не смог идентифицировать протокол без handshake. | **Подтверждено** |
| `nmap -sT -Pn -p55001 -sV ...` | `55001/tcp open tcpwrapped` | Сервис принял и закрыл соединение без данных; тип не определён. | **Подтверждено** |
| `nmap -sT -Pn -p3697 -sV ... --host-timeout 35s` | `Skipping host ... due to host timeout`, 39.21 с | **Неудачная проверка:** версию сервиса 3697 определить не удалось. | **Подтверждено (ошибка)** |

### 3.2 Таблица портов

| Порт | Состояние | Наблюдаемое поведение | Интерпретация | Достоверность |
|---|---|---|---|---|
| 80/tcp | open | `Server: Swift1.0`, 404/403/400, OPTIONS `Allow: OPTIONS, GET, HEAD, POST`; `/ws/app/` → DIAL XML | Samsung Swift httpd; DIAL-сервис. | **Подтверждено** |
| 443/tcp | open | TLS handshake отвергнут (`unsupported protocol`), plain HTTP → empty reply | Не является рабочим HTTPS; назначение не установлено. | **Подтверждено** |
| 3697/tcp | open | TCP connect OK, баннера нет, 5 с тишины | Nmap: `nw-license?` (низкая уверенность). Возможна внутренняя лицензионная служба — **гипотеза**. | **Подтверждено (факт порта)** |
| 6000/tcp | open | X11 access denied | Стандартный X11 на встраиваемой системе; управление через него невозможно без авторизации. | **Подтверждено** |
| 7676/tcp | open | `SERVER: SHP, UPnP/1.0, Samsung UPnP SDK/1.0`, 4 device description, 6 SCPD | AllShare/Samsung UPnP SDK. | **Подтверждено** |
| 9090/tcp | open | `HTTP/1.0 200 OK`, `Content-type: application/octet-stream`, `Cache-Control: no-cache`, тело 0 байт на любом пути | Legacy-заглушка; не документированный API. Источник ложной сигнатуры UE55D7000. | **Подтверждено** |
| 55000/tcp | open | TCP connect OK, баннера нет, пассивное чтение — таймаут | Соответствует Legacy Remote Control API (SamyGO, openHAB), но handshake **не отправлялся**. | **Высокая** |
| 55001/tcp | open | TCP connect OK, тишина; `tcpwrapped` | Дополнительный порт удалённого управления встречается в SamyGO-примерах; назначение на этом ТВ **не подтверждено**. | **Средняя** |
| 8000, 8001, 8080, 8081, 5000, 5001 | closed | full TCP scan | Tizen WebSocket (8000/8001/8002) отсутствует — ещё одно подтверждение, что это не Tizen. | **Подтверждено** |

---

## 4. HTTP/HTTPS Analysis

Скрипт: `scripts/http_probe.sh`; результаты: `http/index.tsv`, `http/port_80/`, `http/port_9090/`, `http/port_7676/`, `https/port_443/`. Заголовки и тела сохранены **в разные файлы** (`*.headers`, `*.body`).

### 4.1 Порт 80

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `curl -i http://192.168.88.249/` (GET) | `HTTP/1.1 404 Not Found`, `Content-Type: text/html`, `Content-Length: 345`, `Date: Thu, 01 Jan 1970...`, `Server: Swift1.0`; тело — XHTML-страница «404 - Not Found» | Корень не содержит оболочки; стандартный ответ Swift httpd. | **Подтверждено** |
| `curl -I http://192.168.88.249/` (HEAD) | 404, `Content-Length: 345`, тело пустое | GET и HEAD согласованы. | **Подтверждено** |
| `curl -X OPTIONS http://192.168.88.249/` | `200 OK`, `Allow: OPTIONS, GET, HEAD, POST`, `Content-Length: 0`, `Server: Swift1.0` | POST объявлен, но **не использовался** (ограничения). | **Подтверждено** |
| GET `/description.xml`, `/rootDesc.xml`, `/dmr.xml`, `/upnp/description.xml`, `/smp_2_`, `/smp_4_`, `/smp_6_`, `/smp_10_`, `/smp_18_`, `/nservice/`, `/config`, `/config.xml` | `403 Forbidden`, 345-байтовая страница Swift | Служебные XML на 80 недоступны; UPnP живёт на 7676. | **Подтверждено** |
| GET `/api/`, GET `/ws/` | `400 Bad Request`, `Content-Length: 0` | Отличается от 403 — вероятно, другой обработчик. | **Подтверждено** |
| GET `/ws/app/` (raw socket, из `Application-URL` UPnP) | `200 OK`, `Content-type: text/html`, `Version: 1.0`, `Transfer-Encoding: chunked`, `Server: Swift1.0`; тело: `<service xmlns="urn:dial-multiscreen-org:schemas:dial"><name>START Фильмы и сериалы 4К</name><options allowStop="true"/><state>stopped</state><version>3.24903</version><atom:link rel="run" href="run"/></service>` | DIAL-статус приложения прочитан по GET. Ссылка `run` — POST, **не вызывалась**. | **Подтверждено** |
| GET `/ws/app` (без завершающего слеша) | `404 Not Found`, `Content-Length: 0` | Точный путь — `/ws/app/`. | **Подтверждено** |

### 4.2 Порт 9090

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `curl -i/-I/-X OPTIONS http://192.168.88.249:9090/` | Всегда `HTTP/1.0 200 OK`, `Content-type: application/octet-stream`, `Cache-Control: no-cache`, тело 0 байт; нет `Date`/`Server` | Один и тот же ответ на GET, HEAD, OPTIONS. | **Подтверждено** |
| GET на 14 стандартных путей (`/description.xml`, `/config`, `/api/`, `/ws/`, `/smp_*` и др.) | Идентичный ответ 200/octet-stream/0 байт | Порт не различает пути — это не REST API, а заглушка/старый диагностический интерфейс. | **Подтверждено** |
| Raw socket `GET / HTTP/1.0` | `b'HTTP/1.0 200 OK\r\nContent-type: application/octet-stream\r\nCache-Control: no-cache\r\n\r\n'` (84 байта) | Точные байты ответа совпадают с шаблоном Nmap → причина ложного UE55D7000. | **Подтверждено** |

### 4.3 Порт 443 и TLS

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `curl -k -i -m 6 https://192.168.88.249/` | `curl: (35) TLS connect error: error:0A000102:SSL routines::unsupported protocol` | TLS не установлен. | **Подтверждено** |
| `openssl s_client -connect ...:443 -tls1_2` | `error:0A000102:ssl_choose_client_version:unsupported protocol`; handshake read 62 bytes, written 223; `no peer certificate available`; Cipher (NONE) | Сервер не отвечает корректным TLS ServerHello; сертификат недоступен. | **Подтверждено** |
| `openssl s_client -connect ...:443` (default) | Аналогично, read 58 bytes, Protocol TLSv1.3, Cipher (NONE), `no peer certificate available` | Ни TLS 1.2, ни TLS 1.3 не работают. | **Подтверждено** |
| `curl -i http://192.168.88.249:443/` | `curl: (52) Empty reply from server` для всех 15 проверок | Порт не говорит и plain HTTP. | **Подтверждено** |
| Raw socket `GET / HTTP/1.0` и `HTTP/1.1` на 443 | `recv 0 bytes` в обоих случаях | Соединение принимается, данные не отдаются. стресс-тест не проводился. | **Подтверждено** |
| Попытка перебора TLS 1.0/1.1 и cipher suites | **Не выполнялась** | Исходя из limitations: анализ TLS разрешён, но попытка подобрать устаревшие протоколы не требуется для задачи и может повысить риск; отмечено как непроверенное. | **Не проверялось** |

**Вывод:** 443 — не HTTPS. Не следует использовать его для оболочки или HA.

### 4.4 Порт 7676 (HTTP-аспект)

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `curl http://...:7676/smp_2_` в первом проходе | `HTTP/1.1 401 Unauthorised`, `Content-Type:`, `Content-Length: 0`, `Connection: close` | Первый проход дал 401 для `/smp_2_`, `/smp_6_`, `/smp_10_`, `/smp_18_`. | **Подтверждено (сбой)** |
| `curl -v http://...:7676/smp_2_` повторно | `200 OK`, 1211 байт XML, те же самые заголовки запроса | **Тот же запрос теперь успешен.** Причина 401 не установлена; гипотеза — временное состояние UPnP-стека/TV после активного цикла запросов. Попыток обхода аутентификации не производилось. | **Подтверждено (нестабильность)** |
| Raw socket с разными User-Agent (curl/8.22.0, пустой, без UA, HTTP/1.0) | Все `200 OK` | User-Agent не является причиной 401. | **Подтверждено** |
| GET `/smp_4_` (один раз curl -m 6, затем один раз raw HTTP/1.0 с таймаутом 5 с) | Оба раза `TimeoutError` / `(28) Operation timed out`, 0 байт | `/smp_4_` — controlURL (SOAP POST); GET на нём не завершается. Additional повторов не делалось. | **Подтверждено (две неудачи)** |
| GET `/`, `/description.xml`, `/rootDesc.xml`, `/dmr.xml`, `/upnp/description.xml`, `/nservice/`, `/config`, `/api/`, `/ws/` на 7676 | `400 Bad Request`, `Content-Length: 0` | UPnP-сервер принимает только `/smp_N_` path'ы. | **Подтверждено** |

---

## 5. UPnP and AllShare

### 5.1 SSDP

| Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|
| `python3 scripts/ssdp_discover.py`: `M-SEARCH * HTTP/1.1`, `MAN: "ssdp:discover"`, `MX: 2`, `ST: ssdp:all` и `ST: upnp:rootdevice`, multicast `239.255.255.250:1900` + unicast на ТВ | 44 ответа от `192.168.88.249` (дубли из-за multicast+unicast и повторных объявлений) | Обнаружены 4 root device и их сервисы. | **Подтверждено** |
| Заголовки ответов | `SERVER: SHP, UPnP/1.0, Samsung UPnP SDK/1.0`, `CACHE-CONTROL: max-age= 1800`, `EXT:`, `LOCATION: http://192.168.88.249:7676/smp_N_`, `ST`, `USN`, `Content-Length: 0`, `Date: 1970` | Стандартный SSDP от Samsung UPnP SDK 1.0. | **Подтверждено** |

Обнаруженные ST (типы устройств/сервисов):

- `upnp:rootdevice` (4 UDN), `uuid:<UDN>` (4)
- `urn:samsung.com:device:RemoteControlReceiver:1` + `urn:samsung.com:service:MultiScreenService:1`
- `urn:dial-multiscreen-org:device:dialreceiver:1` + `urn:dial-multiscreen-org:service:dial:1`
- `urn:samsung.com:device:MainTVServer2:1` + `urn:samsung.com:service:MainTVAgent2:1`
- `urn:schemas-upnp-org:device:MediaRenderer:1`, `RenderingControl:1`, `ConnectionManager:1`, `AVTransport:1`

### 5.2 Device descriptions

| LOCATION | Manufacturer | modelName | FriendlyName | Сервисы (serviceType → SCPDURL / controlURL) | PresentationURL |
|---|---|---|---|---|---|
| `/smp_2_` | Samsung Electronics | UE32ES6307 | `[TV]UE32ES6307` | `urn:samsung.com:service:MultiScreenService:1` → `/smp_3_` / `/smp_4_` | пустой |
| `/smp_6_` | Samsung Electronics | UE32ES6307 | `[TV]UE32ES6307` | `urn:dial-multiscreen-org:service:dial:1` → `/smp_7_` / `/smp_8_` | пустой |
| `/smp_10_` | Samsung Electronics | UE32ES6307 | `[TV]UE32ES6307` | `urn:samsung.com:service:MainTVAgent2:1` → `/smp_11_` / `/smp_12_` | пустой |
| `/smp_18_` | Samsung Electronics | UE32ES6307 (`AllShare1.0`) | `[TV]UE32ES6307` | RenderingControl `/smp_19_`/`/smp_20_`; ConnectionManager `/smp_22_`/`/smp_23_`; AVTransport `/smp_25_`/`/smp_26_` | пустой |

Дополнительно: `manufacturerURL` = `http://www.samsung.com/sec`, `modelDescription` = `Samsung TV RCR` / `Samsung TV NS` / `Samsung TV MainTVServer2` / `Samsung TV DMR`; `serialNumber` = `20090804RCR` (RCR/NS), `20100621` (MainTVServer2), `20110517DMR` (DMR); `sec:deviceID` = `7XCJEJIY7FJ4U`; `dlna:X_DLNADOC = DMR-1.50`; DMR `X_deviceCategory = Display.TV.LCD Multimedia.DMR`; иконки `/dmr/icon_SML.jpg`, `/dmr/icon_LRG.jpg`, `.png`.

Все значения: **Подтверждено** (`upnp/smp_*.body.xml`, `upnp/parsed_summary.txt`).
`modelNumber` — `1.0` для трёх устройств и `AllShare1.0` для DMR; это **не** версия прошивки.

### 5.3 SCPD и actions

| SCPD | Размер | Ключевые actions (из XML) | Состояние проверки |
|---|---|---|---|
| `/smp_3_` | 1142 B | `SendKeyCode(in: KeyCode, KeyDescription)` | Прочитано; **не вызывалось** |
| `/smp_7_` | 1142 B | `SendKeyCode(in: KeyCode, KeyDescription)` | Прочитано; **не вызывалось** |
| `/smp_11_` | 42942 B | ~60 действий. Read-only: `GetAvailableActions`, `GetCurrentMainTVChannel`, `GetCurrentExternalSource`, `GetSourceList`, `GetCurrentProgramInformationURL`, `GetCurrentContentRecognition`, `GetChannelListURL`, `GetScheduleListURL`, `GetCurrentBrowserURL`, `GetMBRDeviceList`, `GetDTVInformation`, `GetAVOffStatus`, `GetBannerInformation` и др. Изменяющие: `SetMainTVChannel`, `SetMainTVSource`, `SendKeyCode`-аналоги (`RunBrowser`, `SendBrowserCommand`, `SetVolume`-подобные через DMR), `StartInstantRecording`, `DeleteSchedule`, `EnforceAKE`, `CheckPIN` и др. | Прочитано; **ни одно действие не вызывалось** |
| `/smp_19_` | 13331 B | `GetVolume`, `GetMute`, `GetBrightness`, `GetContrast`, `GetSharpness`, `GetColorTemperature`, `X_GetAudioSelection`, `X_GetVideoSelection`; изменяющие: `SetVolume`, `SetMute`, `SelectPreset`, `SetBrightness` и др. | Прочитано; **не вызывалось** |
| `/smp_22_` | 6342 B | `GetProtocolInfo`, `GetCurrentConnectionIDs`, `GetCurrentConnectionInfo`; изменяющие: `PrepareForConnection`, `ConnectionComplete` | Прочитано; **не вызывалось** |
| `/smp_25_` | 19056 B | `GetMediaInfo`, `GetTransportInfo`, `GetPositionInfo`, `GetDeviceCapabilities`, `GetTransportSettings`, `GetCurrentTransportActions`, `X_DLNA_GetBytePositionInfo`, `X_GetStoppedReason`; изменяющие: `Play`, `Stop`, `Pause`, `Seek`, `SetAVTransportURI`, `Next`, `Previous` | Прочитано; **не вызывалось** |

Источник: `upnp/scpd_smp_*.body.xml`, `upnp/parsed_summary.txt`. Достоверность наличия actions: **Подтверждено**. Достоверность того, что они работают на этом ТВ: **Гипотеза** (SOAP POST не отправлялся).

### 5.4 DIAL

- Заголовок `Application-URL: http://192.168.88.249:80/ws/app/` в `/smp_2_` → **Подтверждено**.
- GET `/ws/app/` вернул `<name>START Фильмы и сериалы 4К</name>`, `<state>stopped</state>`, `<options allowStop="true"/>`, `<version>3.24903</version>`, `<atom:link rel="run" href="run"/>` → **Подтверждено**.
- Запуск приложения (`POST .../run`) **не выполнялся**.

---

## 6. Samsung Remote Control API

| Проверка | Команда | Результат | Интерпретация | Достоверность |
|---|---|---|---|---|
| TCP 55000 | `nmap -sT -Pn -p55000` + `/dev/tcp` connect |ported open, connect OK; пассивное чтение 4 с — `TimeoutError`, 0 байт | Сервис ждёт клиентский handshake, баннер не шлёт. | **Подтверждено** |
| Протокол | SamyGO Wiki + openHAB + samsungtvws | Порт 55000 — Legacy Remote Control API; handshake — бинарные датаграммы с base64-полями (IP, ID, имя), ТВ отвечает granted/denied/waiting; доступ только в рамках текущего TCP-сеанса; затем — KEY_* датаграммы | Соответствует наблюдаемому «молчанию» до handshake. | **Высокая** |
| Отправка handshake | — | **Не выполнялась** (это установление сеанса управления; разрешено только passive-анализ) | Протокол не подтверждён активно на этом ТВ. | **Ограничение диагностики** |
| KEY_* команды | — | **Не отправлялись** | Каналы/громкость/питание не переключались. | **Соблюдено** |
| Порт 55001 | nmap `-sV`, raw connect | open, `tcpwrapped`, тишина | Документация SamyGO упоминает 55001 как дополнительный открытый порт на Samsung TV; функция не установлена. | **Средняя (гипотеза)** |
| Требование подтверждения на ТВ | Home Assistant / openHAB docs | Для legacy-подключения нужно принять всплывающее разрешение на экране ТВ (у openHAB — 30 с); PIN характерен для H/J-серий | Для E-series ожидается popup, а не PIN. | **Средняя** |

**Вывод:** интерфейс 55000 доступен на сетевом уровне и с высокой вероятностью является Legacy Remote Control API, но функционально не проверен.

---

## 7. Firmware and Platform Identification

| Аспект | Утверждение | Источник / доказательство | Достоверность |
|---|---|---|---|
| Поколение | 2012 (E-series) | `sec:ProductCap ... Y2012` в 4 UPnP-описаниях | **Подтверждено** |
| Платформа | Samsung Legacy Smart TV / Orsay, WebKit, не Tizen | Samsung Legacy docs (WebKit 2012–2014, SDK 3.5); закрытые порты 8000/8001; community-название Orsay | **Высокая** |
| Оболочка | Smart Hub, виджеты на HTML/CSS/JS, `index.html` + `config.xml` | Samsung Legacy overview | **Высокая** |
| Прошивка | `T-MST10PDEUC-2007.0` | Только данные пользователя; по сети не подтверждено. Префикс `T-MST10PDEUC` встречается у ES6xxx (Softpedia) | **Средняя** |
| DIAL version | `3.24903` | GET `/ws/app/` | **Подтверждено** |
| serNumbers | `20090804RCR`, `20100621`, `20110517DMR` | UPnP XML | **Подтверждено** (но это не прошивка) |
| Ложные сигнатуры Nmap | `UE55D7000`, `Bada 1.2` | `/usr/share/nmap/nmap-service-probes`, строки ~9673 и ~11826 | **Подтверждено как ложные** |
| Tizen API | Не применим | Tizen — 2016+ (HA docs); на ТВ нет 8000/8001 | **Подтверждено** |

---

## 8. Home Assistant Compatibility

| Вариант | Подтверждено диагностикой | Предполагаемые возможности | Ограничения / что проверить отдельно | Достоверность |
|---|---|---|---|---|
| Samsung TV integration (Legacy, порт 55000) | Порт 55000 открыт; TCP connect работает | Управление питанием, громкостью, каналами, источниками, KEY_* через legacy remote (HA docs) | Требуется принять popup на ТВ; ни одна KEY_* команда не отправлялась; полная работоспособность не проверена. Текущие HA-доки акцентируют Tizen/WebSocket, но openHAB и samsungtvws явно описывают legacy <2014 на 55000. | **Высокая (предпосылка) / не проверено (функции)** |
| Samsung Smart TV Legacy API (HTTP/DIAL) | `GET /ws/app/` работает; 80/9090 — заглушки | Чтение статуса DIAL-приложения; потенциальный запуск приложения через `POST /ws/app/run` | POST запрещён условиями диагностики. Документированного HTTP API для каналов/громкости на 80/9090 не найдено. | **Подтверждено (чтение) / гипотеза (запуск)** |
| UPnP / DLNA (7676) | 4 устройства, 6 SCPD, полный список actions | Громкость/mute (RenderingControl), каналы/источники/программы (MainTVAgent2), плеер (AVTransport), DIAL | HA docs: volume/mute могут приходить через UPnP-события, если ТВ поддерживает UPnP. Подписка (SUBSCRIBE) и SOAP POST не выполнялись. Нужна проверка read-only `Get*` action с отдельного разрешения. | **Высокая (интерфейс) / гипотеза (значения)** |
| Wake-on-LAN | MAC известен; порт 1883 закрыт (брокера на ТВ нет) | HA пытается WOL при `turn_on`, если знает MAC | openHAB прямо указывает: WOL не работает на ТВ <2016; HA — «must be enabled on the TV». Магический пакет **не отправлялся** (запрещённая команда включения). Для E-series маловероятно. | **Средняя (негативная)** |
| HDMI-CEC / Anynet+ | Сетевых признаков нет | Управление источниками/питанием по HDMI | Чисто документационный уровень; требует HDMI-кабель и настройку в меню ТВ. По IP не реализовано. | **Гипотеза** |
| HTTP API | 80: Swift httpd 403/404; 9090: заглушка | Только DIAL-статус по GET | Нет подтверждённого документированного HTTP-API управления. | **Подтверждено (отрицательно)** |
| MQTT | Порт 1883 закрыт (full scan) | MQTT-брокер нужен на NAS/HA; ТВ — клиент или через мост | Интеграция «из коробки» на ТВ отсутствует. | **Подтверждено (отрицательно)** |

---

## 9. Svyatogor TV OS Feasibility

| # | Возможность | Статус | Обоснование и ограничения | Достоверность |
|---|---|---|---|---|
| 1 | Собственная HTML5-оболочка как Orsay-виджет | **Технически предусмотрено платформой** | Samsung Legacy docs: приложение = `index.html` + `config.xml`, WebKit 2012–2014, SDK 3.5, USB-установка работает только на платформе 2012 (наш ТВ — 2012). На устройстве не устанавливалось (запрет на запись/установку). | **Высокая (документация) / не проверено на ТВ** |
| 2 | Штатный Widget Runtime | **Предполагается доступным** | Это тот же Legacy Smart Hub runtime; отдельного processes по сети не видно. | **Высокая** |
| 3 | Управление ТВ-функциями через Legacy API | **Интерфейсы объявлены, вызовы не производились** | UPnP `/smp_11_` содержит `SetMainTVChannel`, `SetMainTVSource`, `GetCurrentMainTVChannel`, `GetSourceList`; `/smp_19_` — `GetVolume/SetVolume`; `/smp_3_`,`/smp_7_` — `SendKeyCode`. Samsung Application API из виджета позволяет громкость/каналы (docs). Все изменяющие действия запрещены условиями. | **Высокая (наличие API) / гипотеза (работа)** |
| 4 | Автозапуск виджета при старте Smart Hub | **Не подтверждено** | Публично описанный механизм автозапуска SamyGO («Repair AutoStart») относится к firmware-стороне; это требует модификации прошивки — прямо запрещено. Штатного сетевого способа сделать виджет стартовым не найдено. | **Гипотеза, высокий риск** |
| 5 | Информация о каналах/источниках/громкости | **Actions объявлены** | `GetCurrentMainTVChannel`, `GetCurrentExternalSource`, `GetSourceList`, `GetCurrentContentRecognition`, `GetVolume`, `GetMute`, `GetTransportInfo` и др. Нужны read-only SOAP-запросы (POST) — в эту диагностику не входили. | **Подтверждено наличие / гипотеза значений** |
| 6 | Backend на NAS | **Архитектурно возможно** | SamyGO описывает `widgetlist.xml` + HTTP-сервер в LAN для синхронизации виджетов; NAS может размещать статику и API. Требуется проверка доступности с ТВ и корректного developer-аккаунта. | **Средняя** |
| 7 | MQTT + Home Assistant | **Только через внешний мост** | MQTT-брокера на ТВ нет; HA legacy-интеграция через 55000 возможна после подтверждения на экране. Мост: HA/MQTT ↔ UPnP/Legacy ↔ виджет. | **Средняя** |
| 8 | Заменить Smart Hub / перенаправить запуск | **Не подтверждено, вероятно требует прошивки** | DIAL позволяет запустить только уже установленное приложение (`POST /run`), а не сделать его «стартовым». Замена Smart Hub — модификация прошивки/Service Menu, что запрещено и нежелательна. | **Гипотеза (негативная)** |

**Tizen API не рассматривались и не предлагаются** — противоречило бы платформе Orsay.

---

## 10. Security and Recovery Considerations

1. **Изменений не вносилось.** Ни одна команда не меняла состояние ТВ: нет POST, KEY_*, WOL, перезапусков, записи в ФС, смены настроек, прошивки.
2. **Уязвимые интерфейсы обнаружены, но не эксплуатировались:** UPnP `RunBrowser`, `SetMainTVChannel`, `SendKeyCode`, DIAL `POST /run`, Legacy `KEY_*`. Публикация о DNS-rebinding на Samsung UPnP (gabriel.urdhr.fr) показывает, что эти action'ы достижимы из браузера — держите ТВ в отдельном IoT-VLAN и без доступа из интернета.
3. **Замеченная нестабильность:** первичные `401` на `/smp_*` и два таймаута GET `/smp_4_` — вероятно, чувствительность UPnP-стека к частоте запросов. Избегайте плотных или спонтанных повторов в интеграции.
4. **Некорректные часы (1970):** могут ломать TLS/логи/сроки действия авторизации. Проверить можно только в меню ТВ (без network-изменений).
5. **Восстановление не требуется**: состояние ТВ совпадает с исходным; если ТВ перестанет отвечать по своим причинам — физическая перезагрузка вручную пользователем, не диагностическим скриптом.
6. **Рекомендация по доступу:** при реальной интеграции использовать отдельного пользователя/хоста в той же подсети и явно подтверждать подключение на экране ТВ; не хранить PIN/токены в репозитории проекта.

---

## 11. Confirmed Capabilities

1. Модель **UE32ES6307** (4 UPnP-описания, `friendlyName`/`modelName`).
2. Производитель MAC — **Samsung Electronics** (две OUI-базы).
3. Поколение **2012 / E-series** (`ProductCap ... Y2012`).
4. 8 открытых TCP-портов: **80, 443, 3697, 6000, 7676, 9090, 55000, 55001**;端口 8000/8001/8080/8081/5000/5001 закрыты.
5. HTTP на 80: **Swift httpd 1.0**, OPTIONS → `Allow: OPTIONS, GET, HEAD, POST`; корень 404, служебные пути 403/400.
6. **DIAL** на 80: `/ws/app/` reads status (state=stopped, version=3.24903, allowStop=true).
7. 9090 — стабильная пустая заглушка `HTTP/1.0 200 OK / application/octet-stream`.
8. 443 **не** является рабочим TLS/HTTPS.
9. 6000 — X11 с `access denied`.
10. **UPnP/AllShare**: 4 root device, 6 SCPD, ~90 actions, включая read-only `GetVolume`, `GetMute`, `GetCurrentMainTVChannel`, `GetSourceList`, `GetCurrentExternalSource`, `GetTransportInfo`.
11. `55000` и `55001` принимают TCP-соединения; 55000 не раскрывает баннер (ожидает handshake).
12. Nmap-сигнатуры `UE55D7000` и `Bada` **доказательно ложные**.
13. Сетевые часы ТВ установлены в 1970; reverse DNS не работает.

---

## 12. Unconfirmed Hypotheses

| Гипотеза | Почему не подтверждено | Достоверность |
|---|---|---|
| 55000 = Legacy Remote Control API (SamyGO-протокол с base64-handshake) | Handshake не отправлялся; открытость порта + документация совпадают, но это не активное подтверждение | **Высокая** |
| 55001 — второй порт remote control | Только открытость + пример из SamyGO; `tcpwrapped` | **Средняя** |
| 3697 — внутренняя лицензионная служба (`nw-license?`) | Версионный probe завершился по таймауту, баннеров нет | **Низкая** |
| Read-only UPnP `Get*` actions реально возвращают каналы/громкость | SOAP POST запрещён; прочитаны только SCPD-описания. Публичный пример ответа `GetCurrentMainTVChannel` есть у gabriel.urdhr.fr | **Средняя** |
| HA `samsungtv` legacy-интеграция заработает | Требуется popup-подтверждение на ТВ и реальная отправка KEY_* | **Высокая предпосылка / средняя гарантия** |
| Wake-on-LAN работает | openHAB указывает, что WOL не работает до 2016;magic packet не отправлялся | **Низкая** |
| HDMI-CEC/Anynet+ доступно | Нет сетевых доказательств; только документация | **Низкая** |
| Возможна установка Orsay-виджета (HTML/CSS/JS) | Документация Samsung подтверждает платформу; установка на ТВ не производилась | **Высокая документальная / средняя практическая** |
| Автозапуск оболочки вместо Smart Hub | Публичного сетевого способа не найдено; SamyGO-автозапуск связан с прошивкой | **Низкая, высокий риск** |
| Прошивка Exactly `T-MST10PDEUC-2007.0` | Данные пользователя; по сети inaccessible | **Средняя** |
| Точная ОС — Linux/ARM Orsay | Nmap -O не запустился (нет root); Bada — ложная сигнатура | **Средняя** |

---

## 13. Recommended Next Steps

Все шаги требуют отдельного явного разрешения; в этой диагностике они **не выполнялись**.

1. **Самое полезное (read-only, но SOAP POST):** запросить `GetAvailableActions` → `GetCurrentMainTVChannel`, `GetCurrentExternalSource`, `GetSourceList`, `GetVolume`, `GetMute`, `GetTransportInfo`, `GetCurrentContentRecognition` через controlURL `/smp_12_`, `/smp_20_`, `/smp_26_`. Это даст фактические значения каналов/источника/громкости. Требует разрешения на POST.
2. **Подтвердить Legacy Remote API:** выполнить только handshake на 55000 (без KEY_*), приняв popup на экране ТВ; зафиксировать ответ granted/denied. Затем — отдельно — тест одной безвредной клавиши, если пользователь разрешит.
3. **Уточнить прошивку:** прочитать меню «Информация» на самом ТВ (без сети), сверить с `T-MST10PDEUC-2007.0`.
4. **Проверить WOL-настройку** в меню ТВ, не отправляя magic packet.
5. **DIAL:** при разрешении — получить список приложений/запуск тестового виджета; не запускать штатные приложения вслепую.
6. **Собрать минимальный Orsay-виджет** (`index.html` + `config.xml`) и развернуть через USB/developer-аккаунт в отдельное окно обслуживания; проверить доступ к Samsung Application API изнутри виджета.
7. **Проверить hostname/lease на MikroTik** (`/ip dhcp-server lease print`) — это не трогает ТВ и может дать имя, которое DHCP не объявил.
8. **При необходимости** — онлайн-проверка OUI в IEEE registry и сверка `Device ID 7XCJEJIY7FJ4U` с документацией модели.
9. **Избегать:** прошивки, Service Menu, рутинга, эксплойтов, плотных повторов UPnP-запросов, POST к изменяющим action'ам без явного разрешения.

---

## 14. Raw Command Outputs

Все файлы сохранены в `/home/proudrykar/Develop/TV_proshivka/diagnostics/`. Полный перечень и источники — в `SOURCES.md`.

### 14.1 Карта файлов

```
diagnostics/
├── REPORT.md                     <- этот отчёт
├── SOURCES.md                    <- источники
├── scripts/
│   ├── http_probe.sh             <- воспроизводимый HTTP-опрос
│   ├── ssdp_discover.py          <- SSDP M-SEARCH
│   └── fetch_upnp.py             <- загрузка/парсинг device + SCPD XML
├── raw/
│   ├── 00_environment.txt
│   ├── 01_ping_arp.txt
│   ├── raw_banners.txt
│   ├── raw_socket_probes.txt
│   └── dns_and_404body.txt
├── nmap/
│   ├── nmap_top1000.{nmap,xml,gnmap,stdout.txt}
│   ├── nmap_fulltcp.{nmap,xml,gnmap,stdout.txt}
│   ├── nmap_versions_known.{nmap,xml,gnmap,stdout.txt}
│   ├── nmap_versions_special.txt
│   └── nmap_os.stdout.txt
├── http/
│   ├── index.tsv
│   ├── http_probe_console.txt
│   └── port_80|9090|7676/<GET|HEAD|OPTIONS>_<path>.headers|.body
├── https/port_443/
├── upnp/
│   ├── ssdp_discovery.txt
│   ├── smp_2|6|10|18.headers.txt / .body.xml
│   ├── scpd_smp_3|7|11|19|22|25.body.xml
│   ├── parsed_summary.txt
│   ├── device_bodies_full.txt
│   ├── user_agent_test.txt
│   ├── curl_401_debug.txt
│   ├── dial_wsApp.txt
│   └── smp4_get_retry.txt
```

### 14.2 Ключевые выводы (дословно)

**Ping / ARP**
```
64 bytes from 192.168.88.249: icmp_seq=1 ttl=64 time=1.47 ms
4 packets transmitted, 4 received, 0% packet loss
192.168.88.249 dev eno2 lladdr f4:7b:5e:14:f5:1d REACHABLE
```

**Nmap full TCP**
```
Not shown: 65527 closed tcp ports (conn-refused)
PORT      STATE SERVICE
80/tcp    open  http
443/tcp   open  https
3697/tcp  open  nw-license
6000/tcp  open  X11
7676/tcp  open  imqbrokerd
9090/tcp  open  zeus-admin
55000/tcp open  unknown
55001/tcp open  unknown
Nmap done: 1 IP address (1 host up) scanned in 66.07 seconds
```

**Nmap versions**
```
80/tcp   open http     Samsung Swift httpd 1.0
443/tcp  open ssl/http Samsung Swift httpd 1.0
3697/tcp open nw-license?
7676/tcp open upnp     AllShare UPnP
9090/tcp open http     Samsung UE55D7000 TV http config
Service Info: OS: Bada; Device: media device; CPE: cpe:/o:samsung:bada:1.2, cpe:/h:samsung:ue55d7000
6000/tcp open X11 (access denied); Service Info: OS: Unix
55000/tcp open unknown
55001/tcp open tcpwrapped
```

**SSDP (один из 44 ответов)**
```
HTTP/1.1 200 OK
CACHE-CONTROL: max-age= 1800
Date: Thu, 01 Jan 1970 00:15:22 GMT
EXT:
LOCATION: http://192.168.88.249:7676/smp_10_
SERVER: SHP, UPnP/1.0, Samsung UPnP SDK/1.0
ST: urn:samsung.com:device:MainTVServer2:1
USN: uuid:0d1cef00-00dc-1000-b16f-f47b5e14f51d::urn:samsung.com:device:MainTVServer2:1
Content-Length: 0
```

**Device description (фрагмент `/smp_10_`)**
```xml
<deviceType>urn:samsung.com:device:MainTVServer2:1</deviceType>
<friendlyName>[TV]UE32ES6307</friendlyName>
<manufacturer>Samsung Electronics</manufacturer>
<modelName>UE32ES6307</modelName>
<modelNumber>1.0</modelNumber>
<sec:deviceID>7XCJEJIY7FJ4U</sec:deviceID>
<sec:ProductCap>Browser,Y2012</sec:ProductCap>
<serviceType>urn:samsung.com:service:MainTVAgent2:1</serviceType>
<controlURL>/smp_12_</controlURL><SCPDURL>/smp_11_</SCPDURL>
```

**HTTP 80**
```
HTTP/1.1 404 Not Found
Content-Type: text/html
Content-Length: 345
Date: Thu, 01 Jan 1970 00:15:45 GMT
Server: Swift1.0

HTTP/1.1 200 OK
Allow: OPTIONS, GET, HEAD, POST
Content-Length: 0
Server: Swift1.0
```

**HTTP 9090 (raw)**
```
b'HTTP/1.0 200 OK\r\nContent-type: application/octet-stream\r\nCache-Control: no-cache\r\n\r\n'
```

**DIAL `/ws/app/`**
```
HTTP/1.1 200 OK
Content-type: text/html
Version: 1.0
Transfer-Encoding: chunked
Server: Swift1.0

<?xml version="1.0" encoding="UTF-8"?><service xmlns="urn:dial-multiscreen-org:schemas:dial"
xmlns:atom="http://www.w3.org/2005/Atom"><name>START Фильмы и сериалы 4К</name>
<options allowStop="true"/><state>stopped</state><version>3.24903</version>
<atom:link rel="run" href="run"/></service>
```

**TLS 443 (failures)**
```
curl: (35) TLS connect error: error:0A000102:SSL routines::unsupported protocol
openssl: error:0A000102:SSL routines:ssl_choose_client_version:unsupported protocol
no peer certificate available; Cipher is (NONE)
curl: (52) Empty reply from server   (plain HTTP)
raw socket: recv 0 bytes
```

**Зафиксированные ошибки / неудачи**
```
nmap -sV --version-all (8 портов): Command exceeded timeout 300000 ms; output пустой
nmap -Pn -O: TCP/IP fingerprinting requires root privileges. QUITTING!
nmap -sV -p3697: Skipping host 192.168.88.249 due to host timeout
dig -x 192.168.88.249 @192.168.88.1: communications error ... connection refused
GET /smp_4_ (curl -m 6): (28) Operation timed out
GET /smp_4_ (raw, 5 s): TimeoutError timed out
7676 /smp_2_ в первом проходе: HTTP/1.1 401 Unauthorised; повтор: 200 OK (причина не установлена)
```

---

## Краткое резюме

**Что удалось узнать.** Модель достоверно определена как **Samsung UE32ES6307** — по четырём UPnP-описаниям; версия Nmap `UE55D7000` и `Bada` доказательно ложные (шаблоны ответов в `nmap-service-probes`). Подтверждено поколение **2012 / E-series** (`ProductCap ... Y2012`), вендор MAC — Samsung Electronics, платформа — Legacy Smart TV / Orsay (WebKit), не Tizen. Прошивка `T-MST10PDEUC-2007.0` остаётся данными пользователя, по сети не подтверждена; наблюдаемая версия DIAL — `3.24903`. Часы ТВ установлены в 1970.

**Доступные интерфейсы.** 8 открытых TCP-портов: HTTP `80` (Swift httpd + DIAL), `443` (не TLS/не HTTP), `3697` (неизвестный), `6000` (X11 access denied), `7676` (Samsung UPnP SDK: 4 root device, 6 SCPD), `9090` (пустая заглушка), `55000` и `55001` (пассивно молчат; 55000 с высокой вероятностью — Legacy Remote Control API). Порты Tizen WebSocket 8000/8001 закрыты.

**Что подтверждено.** Чтение UPnP-описаний и SCPD (включая actions для каналов, источников, громкости и плеера), DIAL-статус по GET, OPTIONS/GET/HEAD поведение HTTP, отказ TLS, MAC/OUI, модель и поколение. Ни одного изменяющего действия не выполнялось.

**Что неизвестно.** Фактические значения канала/источника/громкости (нужны read-only SOAP POST), работоспособность 55000-handshake и KEY_* команд, точная версия прошивки, природа 3697 и 55001, возможность WOL на этой модели, метод штатного автозапуска виджета вместо Smart Hub, установка Orsay-виджета на устройстве.

**Наиболее полезные следующие шаги:** (1) read-only SOAP `Get*` через `/smp_12_`, `/smp_20_`, `/smp_26_` — после разрешения на POST; (2) handshake на 55000 с подтверждением на экране ТВ, без KEY_*; (3) сверка версии прошивки в меню ТВ; (4) сборка минимального `index.html` + `config.xml` виджета и тест в отдельное окно обслуживания. Это даст максимум новых фактов при минимальном риске.
