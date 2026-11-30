# Orsay private API REA findings — USB / файлы / мультимедиа из обычного Widget

Дата: 2026-11-29.  
Цель: ответить на вопрос, может ли обычный Widget Samsung Orsay на UE32ES6307 (MST10, `T-MST10PDEUC`) получить приватный доступ к USB, файловой системе и мультимедиа через внутренние плагины/SEF, минуя документированный API.

**Важно:** это исследование только распакованных образов и локальных аналитических копий. Прошивка не изменялась, системные файлы/разделы не трогались, телевизор не подключался и никакие команды на нём не выполнялись. Первоначальный анализ не создавал ZIP и не менял приложение Svyatogor; после завершения статического исследования в рамках отдельного Stage 2 был создан локальный ZIP для ручной установки. После реальных прогонов на ТВ выявились отсутствие `window.FileSystem` и `typeof FileSystem === "object"` вместо ожидаемого `"function"`; исправленный ZIP пересобран, а в `widgetlist.xml` синхронизирован только `compression size` при неизменных имени ZIP и URL загрузки. Все временные декодированные `.cmk`, копии ELF, логи Ghidra и скрипты находятся в `/tmp/opencode`.

---

## 1. Цель, границы и словарь статусов

### 1.1. Финальный ответ коротко

**STATIC / REA-VERIFIED:** в образе существуют приватные нативные возможности, которых нет в публичном документированном Widget API:

- `Storage`-плагин умеет перечислять USB-устройства, разделы, mount path, вендора/модель и размеры.
- SEF `FileSystem` умеет `GetListFiles`, `GetProperty`, `Copy`, `WriteBase64`, но **не имеет побайтового чтения**, `open/fd/seek/tell` в plugin surface нет.
- SEF `ReadBase64` — это только `b64_decode` уже переданной строки, а не чтение файла.
- `Player.Play(url)` передаёт raw `char*` в SEF `"Play"`; никакого fd, `$USB_DIR`, схемного парсинга или чтения байтов в плагине нет.
- В `libSefLegacyEmp.so` найден отдельный приватный SEF-движок `ContentsMgr` с командами `GetMountPath`, `GetMetadataFieldCount`, `GetMetadataField`, `GetValue`, `ThumbnailRequest`, `GetThumbnailPath` и device/partition enumeration. Его dispatcher не содержит проверок прав или allowlist.
- В decoded Apps Framework JS есть generic SEF-фабрика `plugin2()`, которая создаёт `<OBJECT classid='clsid:SAMSUNG-INFOLINK-SEF'>` и вызывает `plugin.Open(name, "1.000", name)` без проверки имени.
- **Причина `raw=-4` найдена (`REA-VERIFIED`):** `CEmpTaskFileSystem` constructor (`0x8e924`, Ghidra `0x9e924`) оставляет `*(this+0x31a0)=0`; `MakeSafePath` (`0x909bc`) немедленно возвращает `0xfffffffc` (`-4`) до проверки пути и до `opendir`.Delegated generic SEF `Open("FileSystem","1.000","FileSystem")` therefore cannot list `/dtv/usb/sda`; problem is uninitialised SEF task mode, not USB absence, OCR/path typo, or directory scan.
- **Найден безопасный widget-доступ (`REA-VERIFIED`):** `WidgetEngine` sets global `FileSystem` constructor/`FileSystemPrototype` on every widget JS context (`jxInitializeJSExtensions @0x4b278` → `jxInitFileSystemPrototype @0x4c674`; method table `0x93354`). `FileSystem.readDir` (`jxFileSystemReadDir @0x4cbc8`) expands `$USB_DIR` → `/dtv/usb/`, explicitly permits `/dtv/usb/`, `/mtd_down/common`, `/mtd_rwcommon/common`, calls `opendir`/`readdir_r` and returns native `File` objects with `name`, `isDir`, `size`, `atime`, `mtime`, `ctime`. No SEF OBJECT, no `Open`, no write methods are needed.
- **CONFIRMED на UE32ES6307:** global доступен, но не как `window.FileSystem`, и все проверенные псевдонимы имеют `typeof ... === "object"`. JSC host-объект может иметь `[[Construct]]` без обычного `[[Call]]`, поэтому проверка `typeof === "function"` не является надёжным признаком пригодности. Текущий Stage 2 принимает object-кандидаты: сначала проверяет прямой `readDir`, затем делает `new` в защищённом блоке.

**UNCONFIRMED:** фактический результат вызова `readDir("/dtv/usb/sda")` и Player/metadata на этом физическом телевизоре. Статический анализ доказывает, что global `FileSystem` устанавливается в ordinary widget context, но не заменяет TV-прогон.

**UNSUPPORTED как позитивное утверждение:** «обычный Widget может прочитать байты USB-файла через documented FileSystem API». Побайтового read-метода в найденном NPAPI/SEF FileSystem нет, а `ReadBase64` не читает файл.

### 1.2. Статусы, используемые в документе

| Статус | Значение |
|---|---|
| `CONFIRMED` | Прямо наблюдается в локальных артефактах или их хэшах; без интерпретации поведения. |
| `REA-VERIFIED` | Прямо установлено статическим анализом ELF/JS (`readelf`, `nm`, `objdump`, `strings`, Ghidra headless). Не означает execution на ТВ. |
| `DISCOVERED` | Уверенная связь между артефактами по имени/команде/сигнатуре, но прямой xref не найден. |
| `DOCUMENTED` | Есть в декодированном системном JS или документации; не подтверждено на целевом ТВ. |
| `UNCONFIRMED` | Гипотеза не доказана; нужен runtime-тест или дополнительный статический xref. |
| `UNSUPPORTED` | Положительное утверждение не подтверждено или опровергнуто найденным кодом в границах поиска. |

### 1.3. Ограничение REA MCP

Native REA-провайдер для ARM-артефактов в этой сессии недоступен:

- `ghidra`: `unsupported_version` — REA требует Ghidra ≥ 12.2, установлена 12.1.2;
- `hopper`: `executable_missing`;
- `ida`: `not_configured`;
- `kuna`: `not_configured`.

Поэтому все конкретные утверждения по бинарникам помечены `REA-VERIFIED` на основе binutils + Ghidra headless, а не как «REA MCP runtime analysis». Target-free REA exports были получены и сохранены в `/tmp/opencode/rea_orsay_private_api_bundle.json` (14 records). После завершения анализа вызваны `close_binary` и `reset_investigation` с сохранением bundle.

---

## 2. Артефакты и окружение

### 2.1. Корень образа

```text
$EXTRACT = /home/proudrykar/Develop/TV_proshivka/mst10_research/eu_work/T-MST10PDEUC/extracted
```

Ключевые файлы:

| Артефакт | Роль | Статус |
|---|---|---|
| `$EXTRACT/appext/WidgetEngine/Plugins/libFileSystemPlugin.so` | NPAPI `FileSystem`; scriptable serialization + SEF client | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/appext/WidgetEngine/Plugins/libStoragePlugin.so` | NPAPI `Storage`; USB enumeration/mount metadata | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/appext/WidgetEngine/Plugins/libPlayerPlugin.so` | NPAPI `Player`; `Play/InitPlayer/...` | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/appext/WidgetEngine/Plugins/libSefPlugin.so` | generic SEF NPAPI object (`SefClient*`) | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/exe/InfoLink/lib/libSefLegacyEmp.so` | backend `FileSystem`, `Player`, `Storage`, `ContentsMgr` | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/exe/InfoLink/lib/WidgetEngine` | `$USB_DIR`/`$TEMP`/`$SHARE` macro expansion, `.cmk` crypto | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/exe/exeDSP` | `CMediaManager`, `URL::URL`, container factory | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/appext/WidgetEngine/libwebkit2gtk-3.0.so.0.8.0` | CLSID strings for plugin objects | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/appext/stagecraft/libIFileSystem.so`, `.../stagecraft20/libIFileSystem.so` | alternative native byte APIs | `CONFIRMED`, `REA-VERIFIED` |
| `$EXTRACT/exe/Comp_LIB/libSStorage.so`, `.../libusb.so` | secure storage / USB native libs | `CONFIRMED`, `REA-VERIFIED` |

Все WidgetEngine plugins: `ELF 32-bit LSB shared object, ARM, EABI5`, dynamically linked, not stripped. `libSefLegacyEmp.so`, Stagecraft, `libSStorage.so`, `libusb.so` — stripped, но dynamic symbol table сохраняет имена/адреса.

### 2.2. Локальные копии и логи

```text
/tmp/opencode/sef_copy.so             # копия libSefLegacyEmp.so
/tmp/opencode/sef_fs_decompile.log    # Ghidra-декомпиляция FileSystem SEF
/tmp/opencode/contentsmgr_decompile.log
/tmp/opencode/cm_cmd_refs.log         # xrefs на dispatcher-литералы ContentsMgr
/tmp/opencode/cm_refs.log             # xrefs на command/debug строки ContentsMgr
/tmp/opencode/webkit_clsid_refs.log
/tmp/opencode/scopeC/scope_c_report.md
/tmp/opencode/cmk_ghidra/all_decoded/ # все декодированные .cmk
/tmp/opencode/rea_orsay_private_api_bundle.json
```

Target-free REA evidence IDs:

| Плагин | Evidence ID |
|---|---|
| Storage plugin exports | `ev_5d4cee87f610eaba83c748882cb4205da20f081f853679d5a856f827163884f2` |
| FileSystem plugin exports | `ev_dad6e702d900a2121e1d711befe0dcb31ebf9092fd15af7ddf5069f832fe3649` |
| Player plugin exports | `ev_f9fa41c78016492dfdbb317ff82845548699cfe74574aeda471f1d8f50586bdf` |
| Sef plugin exports | `ev_7ee4f31dc7525410000f41d01786df8fcaf3c689cc1d9c1af66a2568fadb165f` |

---

## 3. Метод и воспроизводимые команды

### 3.1. Инвентаризация ELF

```bash
cd "$EXTRACT"
file appext/WidgetEngine/Plugins/*.so
readelf -h appext/WidgetEngine/Plugins/libFileSystemPlugin.so
readelf -d appext/WidgetEngine/Plugins/libFileSystemPlugin.so
readelf --dyn-syms -W appext/WidgetEngine/Plugins/libFileSystemPlugin.so
nm -C appext/WidgetEngine/Plugins/libFileSystemPlugin.so
strings -a -t x appext/WidgetEngine/Plugins/libFileSystemPlugin.so
md5sum appext/WidgetEngine/Plugins/libFileSystemPlugin.so
```

### 3.2. Восстановление `.cmk`

Формат: AES-128-CBC, длина кратна 16, `DecryptWithCommonKey_noPad`, `CMK_to_membuf`, `NoPadLen`.

Ключи, восстановленные из `$EXTRACT/exe/InfoLink/lib/WidgetEngine`:

```text
wrapped 6acec8a5b8629a77d43db47dc87f6fa678f3fc720393022691138ce255a516c0
master  aabb59954449f6ccd4823b55f7913902dda76de2a0cc55c0dbcceda772006811
common  b1d5f122e75d757c79f48886d42f8e1abfe932f9273dc2a0dfc93f0b8e7ac7c2
```

Команды:

```bash
python3 /tmp/opencode/cmk_ghidra/decode_cmk.py \
  "$EXTRACT/appext/infolink/..."/*.cmk
python3 /tmp/opencode/cmk_ghidra/decode_all.py
```

`decode_all.py` декодировал **754** `.cmk` в `/tmp/opencode/cmk_ghidra/all_decoded/`. Исходные `.cmk` не изменялись.

### 3.3. Ghidra headless

Важно: для `libSefLegacyEmp.so` Ghidra грузит shared object с image base `+0x10000`. Для native address `A` нужно передавать `A + 0x10000`.

```bash
mkdir -p /tmp/opencode/sef_proj /tmp/opencode/cm_proj /tmp/opencode/wk_proj

JAVA_HOME=/opt/android-studio/jbr \
/opt/ghidra/support/analyzeHeadless /tmp/opencode/sef_proj SEFPROJ \
  -import /tmp/opencode/sef_copy.so \
  -scriptPath /tmp/opencode/scopeC \
  -postScript DecompileAddrs.java \
    0x9c984 0xa2080 0xa1564 0xa26f8 0x9e7b8 0xa09bc 0x9de44 \
  -deleteProject > /tmp/opencode/sef_fs_decompile.log 2>&1

JAVA_HOME=/opt/android-studio/jbr \
/opt/ghidra/support/analyzeHeadless /tmp/opencode/cm_proj CMPROJ \
  -import /tmp/opencode/sef_copy.so \
  -scriptPath /tmp/opencode/scopeC \
  -postScript DecompileAddrs.java \
    0x7df30 0x7fe70 0x8a514 0x8de6c \
  -deleteProject > /tmp/opencode/contentsmgr_decompile.log 2>&1

JAVA_HOME=/opt/android-studio/jbr \
/opt/ghidra/support/analyzeHeadless /tmp/opencode/cm_proj CMPROJ \
  -import /tmp/opencode/sef_copy.so \
  -scriptPath /tmp/opencode/scopeC \
  -postScript ListRefs.java \
    0x1679ec 0x167a00 0x167a10 0x167a2c 0x167a3c 0x167a5c \
    0x167abc 0x167acc 0x167ae0 0x167b10 0x167bb8 0x167c8c \
    0x167ca4 0x167cb8 0x167d64 0x167d78 0x167dfc \
  -deleteProject > /tmp/opencode/cm_cmd_refs.log 2>&1
```

Скрипты: `/tmp/opencode/scopeC/DecompileAddrs.java`, `/tmp/opencode/scopeC/ListRefs.java`, `/tmp/opencode/scopeC/FindRefs.java`.

### 3.4. Дизассемблирование

```bash
arm-none-eabi-objdump -d --start-address=0x8e794 --stop-address=0x8e7d0 /tmp/opencode/sef_copy.so
arm-none-eabi-objdump -d --start-address=0x6e500 --stop-address=0x6e5c0 /tmp/opencode/sef_copy.so
readelf --dyn-syms -W /tmp/opencode/sef_copy.so | grep -E 'ContentsMgr|ReadBase64|MakeSafePath|validPath'
strings -a -t x /tmp/opencode/sef_copy.so | grep -E ...
```

---

## 4. JS/WebKit слой: CLSID и generic SEF-фабрика

### 4.1. CLSID-строки в WebKit

| Строка | Offset | Evidence |
|---|---:|---|
| `clsid:SAMSUNG-INFOLINK-FILESYSTEM` | `0xe6120c` | `/tmp/opencode/webkit_clsid_refs.log:235` |
| `clsid:SAMSUNG-INFOLINK-PLAYER` | `0xe613ac` | `/tmp/opencode/webkit_clsid_refs.log:235` |
| `clsid:SAMSUNG-INFOLINK-STORAGE` | `0xe61640` | `/tmp/opencode/webkit_clsid_refs.log:181` |
| `clsid:SAMSUNG-INFOLINK-SEF` | `0xe616a4` | `/tmp/opencode/webkit_clsid_refs.log:231` |

`FindRefs` нашёл только один reference на `STORAGE` — из `BEViewShow @0x262dcc`, по адресу `0x262e8c`. Decompiled `BEViewShow` не показывает использование CLSID; похоже на неоднозначный literal-pool/data reference. Для `-SEF`, `-PLAYER`, `-FILESYSTEM` прямых refs не найдено.

**Вывод:** `REA-VERIFIED` наличие строк; `DISCOVERED` соответствие CLSID plugin-объектам; `UNCONFIRMED` прямой WebKit binding и runtime-доступ из обычного widget.

### 4.2. Decoded Apps Framework `core.js`

Источник: `/tmp/opencode/cmk_ghidra/all_decoded/appext/infolink/manager/Common/core.js`.

| Фрагмент | Line | Что делает | Статус |
|---|---:|---|---|
| `plugin : function (name, options)` | 322–346 | По allowlist `arrPluginList` создаёт `<OBJECT classid='clsid:SAMSUNG-INFOLINK-'+name>` | `DOCUMENTED`, `REA-VERIFIED` |
| `arrPluginList` | 496–502 | Разрешает `TV`, `TVMW`, `PLAYER`, `STORAGE`, `NETWORK`, ... | `DOCUMENTED`, `REA-VERIFIED` |
| `plugin2 : function (name, options)` | 378–409 | Комментарий: «SEF는 어떤 이름이 올지 알 수 없으므로 check 하지 않는다»; создаёт generic `clsid:SAMSUNG-INFOLINK-SEF` | `DOCUMENTED`, `REA-VERIFIED` |
| `plugin.Open(name, "1.000", name)` | 405 | Имя SEF-движка полностью контролируется JS | `DOCUMENTED`, `REA-VERIFIED` |

Это сильный статический аргумент за то, что **системные Apps Framework скрипты** могут открывать произвольный SEF target. Он **не доказывает**, что обычный сторонний Widget может успешно создать `SAMSUNG-INFOLINK-SEF` на этом ТВ: runtime privilege gate не наблюдался.

### 4.3. Системные JS-потребители Storage/FileSystem

Источник: `/tmp/opencode/cmk_ghidra/decoded_service.usb.js`:

```text
124: sp = $.sf.plugin("Storage")
125: size = sp.GetUSBListSize()
128: var defaultID = sp.GetUSBDeviceID(i)
164: this.mountPath=sp.GetUSBMountPath(usbObject,i)
173: object = fs.readDir(fullPath)
635: defaultDir = '$usb_DIR' + '/' + mountPath
```

Источник: `/tmp/opencode/cmk_ghidra/decoded_service.mediabrowser.js`:

```text
147: sp = $.sf.plugin("Storage")
203: this.mountPath=sp.GetUSBMountPath(usbObject,i)
232: object = fs.readDir(fullPath)
1040: '$usb_DIR' + '/' + mountPath
1214-1239: callback { state:'ok', selectedMedia:[{filepath,type,source:'USB'}] }
```

Комментарий в `decoded_service.mediabrowser.js:46-57` документирует callback с `filepath`, `type` и `source: 'USB'`.

Это показывает реальный системный сценарий: Storage → mount path → `FileSystem.readDir` → callback с путями выбранных файлов. Это `DOCUMENTED`/`REA-VERIFIED` для системных JS; `UNCONFIRMED` как доступ ordinary widget и как источник байтов файла.

---

## 5. NPAPI plugin surface

### 5.1. FileSystem plugin

`$EXTRACT/appext/WidgetEngine/Plugins/libFileSystemPlugin.so`, `readelf --dyn-syms -W`:

| Symbol | Address | Статус |
|---|---:|---|
| `NSPlFileSystem::CPlFileSystem::Copy(_NPPluginObjInfo*, char*, char*)` | `0x5044` | `REA-VERIFIED` |
| `...::Unzip` | `0x4b00` | `REA-VERIFIED` |
| `...::Delete` | `0x5acc` | `REA-VERIFIED` |
| `...::IsExistedPath` | `0x5f94` | `REA-VERIFIED` |
| `...::GetItemType` | `0x644c` | `REA-VERIFIED` |
| `...::GetFolderSize` | `0x7784` | `REA-VERIFIED` |
| `...::SetWidgetInfo` | `0x4558` | `REA-VERIFIED` |
| `NSPlFileSystem::CSefBase::Execute(...)` | `0xc9a8` | `REA-VERIFIED` |
| `NSPlFileSystem::CSefBase::Open(...)` | `0xc7a4` | `REA-VERIFIED` |

В symbol/dynsym таблицах нет `Read`, `ReadBytes`, `open`, `fd`, `seek`, `tell`, `readFile`. Это `UNSUPPORTED` как положительное утверждение о публичном plugin API; граница поиска — dynsym + symbol table конкретного ELF.

### 5.2. Storage plugin

`$EXTRACT/appext/WidgetEngine/Plugins/libStoragePlugin.so`:

| Symbol | Address | Статус |
|---|---:|---|
| `CPlStorage::GetUSBMountPath(_NPPluginObjInfo*, char*, int, int)` | `0x4d78` | `REA-VERIFIED` |
| `CPlStorage::GetUSBDeviceID(...)` | `0x5da4` | `REA-VERIFIED` |
| `CPlStorage::GetUSBListSize(...)` | `0x5b58` | `REA-VERIFIED` |
| `CPlStorage::GetUSBPartitionNum(...)` | `0x5468` | `REA-VERIFIED` |
| `CPlStorage::GetUSBVendorName(...)` | `0x4fc8` | `REA-VERIFIED` |
| `CPlStorage::GetUSBModelName(...)` | `0x5218` | `REA-VERIFIED` |
| `CPlStorage::GetUSBAvailSize(...)` | `0x56b8` | `REA-VERIFIED` |
| `CPlStorage::GetUSBTotalSize(...)` | `0x5908` | `REA-VERIFIED` |

Это объясняет, почему системный JS может строить `$USB_DIR/<mountPath>`: mount path реально предоставляется отдельным plugin API.

### 5.3. Player plugin

`$EXTRACT/appext/WidgetEngine/Plugins/libPlayerPlugin.so`:

| Symbol | Address | Статус |
|---|---:|---|
| `NSPlPlayer::CPlPlayer::Play(_NPPluginObjInfo*, char*)` | `0x588c` | `REA-VERIFIED` |
| `CSefBase::Open(...)` | `0x18244` | `REA-VERIFIED` |
| `CSefBase::Execute(...)` | `0x193cc` | `REA-VERIFIED` |
| `CPlPlayer::InitPlayer` | `0x4ef8` | `REA-VERIFIED` |
| `CPlPlayer::Stop` | `0x5d18` | `REA-VERIFIED` |
| `CPlPlayer::Pause` | `0x61ac` | `REA-VERIFIED` |
| `CPlPlayer::Resume` | `0x6640` | `REA-VERIFIED` |
| `CPlPlayer::ResumePlay` | `0x6ad4` | `REA-VERIFIED` |
| `CPlPlayer::GetDuration` | `0x7d18` | `REA-VERIFIED` |

### 5.4. Generic SEF plugin

`$EXTRACT/appext/WidgetEngine/Plugins/libSefPlugin.so`, `nm -C`:

| Symbol | Address | Статус |
|---|---:|---|
| `SefClientAllocate` | `0x71a0` | `REA-VERIFIED` |
| `SefClientHasMethod` | `0x7440` | `REA-VERIFIED` |
| `SefClientInvoke` | `0x7508` | `REA-VERIFIED` |
| `SefClientGetProperty` | `0x99a8` | `REA-VERIFIED` |
| `SefClientSetProperty` | `0x9aac` | `REA-VERIFIED` |

Вызовы `Open`/`Execute` принимают widget-controlled target/command строки; в bounded search allowlist в самом плагине не найдена. `DISCOVERED`/`UNCONFIRMED` для host-side runtime gate.

---

## 6. FileSystem: exports, SEF dispatch,(byte access)

### 6.1. SEF backend dispatch

`$EXTRACT/exe/InfoLink/lib/libSefLegacyEmp.so`.

| Symbol | Native addr | Ghidra addr | Доказательство | Статус |
|---|---:|---:|---|---|
| `sef::CEmpEngineFileSystem::Execute` | `0x8c984` | `0x9c984` | `/tmp/opencode/sef_fs_decompile.log:387` | `REA-VERIFIED` |
| `sef::CEmpTaskFileSystem::GetListFiles` | `0x91564` | `0xa1564` | `opendir` + `readdir_r`, log:1000 | `REA-VERIFIED` |
| `sef::CEmpTaskFileSystem::GetProperty` | `0x926f8` | `0xa26f8` | `PCFile::Stat`, log:1078 | `REA-VERIFIED` |
| `sef::CEmpTaskFileSystem::Copy` | `0x92080` | `0xa2080` | `MakeSafePath` + `SystemCall`, log:865 | `REA-VERIFIED` |
| `sef::CEmpTaskFileSystem::MakeSafePath` | `0x909bc` | `0xa09bc` | log:1358 | `REA-VERIFIED` |
| `sef::CEmpTaskFileSystem::validPath` | `0x8de44` | `0x9de44` | log:1542 | `REA-VERIFIED` |

### 6.2. `ReadBase64` не читает файл

`readelf --dyn-syms -W /tmp/opencode/sef_copy.so`:

```text
0008e794 36 FUNC _ZN3sef18CEmpTaskFileSystem10ReadBase64EPcPiS1_S2_
0008e7b8 36 FUNC _ZN3sef18CEmpTaskFileSystem11WriteBase64EPcPiS1_S2_
```

Дизассемблирование:

```text
8e794 <...ReadBase64...>:
 8e79c: mov r0, r1
 8e7a0: ldr r1, [r2]
 8e7a4: mov r2, r3
 8e7a8: ldr r3, [fp, #4]
 8e7ac: bl 5963c <b64_decode@plt>
 8e7b0: mov r0, #1
```

Интерпретация: функция получает уже существующие buffer/length и только вызывает `b64_decode`. Ни `open`, ни `read`, ни `stat` здесь нет.

**Вывод:** `REA-VERIFIED`; `UNSUPPORTED` как «ReadBase64 читает файл».

### 6.3. Что реально даёт FileSystem

- `GetListFiles`: `MakeSafePath` → `opendir` → `readdir_r`; результат — metadata каталога (`name`, `isDir`, size/times), не байты.
- `GetProperty`: `PCFile::Stat`, то есть stat/metadata.
- `Copy`, `Move`, `Delete`, `Unzip`: операции над путями через `MakeSafePath`/`SystemCall`, не потоковое чтение в JS.
- `WriteBase64`: `b64_encode` caller-provided buffer; `ReadBase64`: `b64_decode` caller-provided строки.

Побайтовый доступ из NPAPI `FileSystem` в образе не найден. Это не означает, что нативный backend вообще не умеет читать файлы — а значит найденный scriptable surface не предоставляет такой метод ordinary widget.

---

## 7. Ограничения путей: `validPath` и `MakeSafePath`

### 7.1. `validPath`

`sef::CEmpTaskFileSystem::validPath(char const*)`, native `0x8de44` / Ghidra `0x9de44`:

- отвергает строки длиннее `0x12d` (301);
- проверяет префиксы `/mtd_rwarea` (11), `/mtd_down` (9), `/mtd_rwcommon` (13), `/dtv` (4);
- для принятого префикса дополнительно вызывает `realpath(path, NULL)` и повторно проверяет уже канонический путь;
- если `realpath` указывает вне whitelist — возвращает 0.

**Статус:** `REA-VERIFIED` в декомпиляции; точные префиксы подтверждены разбором PC-relative literal pool и association с ранее найденными строками.

### 7.2. `MakeSafePath`

`sef::CEmpTaskFileSystem::MakeSafePath(char*, std::string&)`, native `0x909bc` / Ghidra `0xa09bc`.

Режим widget mode дополнительно ограничивает абсолютные пути:

- widget root;
- `/mtd_down/common/`;
- `/dtv/temp`.

`/dtv/usb/...` в widget mode отклоняется. Это важное отличие от системных Apps Framework скриптов: они получают `$USB_DIR` → `/dtv/usb/`, но generic SEF FileSystem в widget context может не принять этот путь.

Прямая причина наблюдаемого `GetListFiles → raw=-4`: constructor оставляет mode `0`, и `MakeSafePath` возвращает `-4` сразу, **до** вызовов `IsSafeSystemPath`/`IsSafeSystemString`/`validPath` и до `opendir`. `SetWidgetInfo(int,char*)` (`0x8dd74`) может записать mode, но NPAPI plugin вызывает его с `1` и пустым widget path только для своего собственного SEF-клиента; безопасный обход через `Execute("SetWidgetInfo",...)` не применялся.

Вместо generic SEF выбран **global WidgetEngine `FileSystem.readDir`**: он не использует `CEmpTaskFileSystem`, явно разрешает `/dtv/usb/` и уже используется системными Apps Framework скриптами. Статус: `REA-VERIFIED` statically; TV runtime result remains `UNCONFIRMED`.

### 7.3. WidgetEngine macros

`WidgetEngine::WM_MakeAbsoluteUrl`, native `0x29ad4`:

| Macro | Строка | Expansion | Offset |
|---|---|---|---:|
| `USB_DIR/` | `0x6ff50` | `/dtv/usb/` | `0x6ff5c` |
| `STD_WRITE/` | `0x6ff68` | `file:///mtd_down/common/` | `0x6ff74` |
| `SHARE/` | `0x6ff90` | `/mtd_down/common/` | `0x6ff98` |
| `TEMP/` | `0x6ffac` | `/dtv/temp/` | `0x6ffb4` |

`WM_GetAbsoluteFilePath` (`0x2a118`) вызывает `WM_MakeAbsoluteUrl` только если первый символ `$`. `jx_GetFullPath` (`0x4c4fc`) использует `realpath` и **не** вызывает macro expansion.

**Статус:** `REA-VERIFIED`; `UNCONFIRMED`, что эти макросы достигаются из `Player.Play(url)`.

---

## 8. Storage / USB: что именно доступно

### 8.1. Путь системного сценария

```text
decoded_service.usb.js
  $.sf.plugin("Storage")
  GetUSBListSize()
  GetUSBDeviceID(i)
  GetUSBVendorName / GetUSBModelName / GetUSBPartitionNum
  GetUSBMountPath(deviceId, partitionIndex)
  '$usb_DIR' + '/' + mountPath
  new FileSystem().readDir(fullPath)
```

`decoded_service.mediabrowser.js` добавляет callback:

```text
{state:'ok', selectedMedia:[{filepath, type, source:'USB'}]}
```

### 8.2. Оценка приватности

- По сравнению с document Legacy SDK API это приватный plugin surface: в документированном corpus нет `<object>` declaration для Storage plugin CLSID; это подтверждает previous report `ORSAY_FULL_FILESYSTEM_RESEARCH.md`.
- Statически plugin реально существует и экспортирует mount/device enumeration methods.
- Полученный `filepath` — путь/имя, а не content bytes.
- Если обычный widget сможет создать `clsid:SAMSUNG-INFOLINK-STORAGE` или generic SEF `Storage`, он потенциально сможет получить mount path. Runtime-разрешение этого на UE32ES6307 не установлено.

**Итог:** `REA-VERIFIED` для plugin API и системных JS; `DISCOVERED` для приватности/доступности через CLSID; `UNCONFIRMED` для ordinary widget runtime.

---

## 9. Player / Media: raw URL и отсутствие fd

### 9.1. Decoded JS

`/tmp/opencode/cmk_ghidra/decoded_CPlayerController.js`:

```text
187: this.play = function(pUrl){
195:   return ePlayerPlugin.Play(tUrl);
198: this.resumePlay = function(pUrl, pTime){
583: <OBJECT ... classid='clsid:SAMSUNG-INFOLINK-PLAYER' ...>
```

`pUrl` проходит только `replace(/&amp;/g, "&")`, затем raw string уходит в `Play`.

### 9.2. NPAPI → SEF

`NSPlPlayer::CPlPlayer::Play(_NPPluginObjInfo*, char*)`, native `0x588c`:

```c
std::string::string(..., "Play");
std::string::string(..., param_2);   // raw URL
std::string::string(..., "");        // 3 empty params
CSefBase::Execute("Play", url, "", "", "");
```

Нет `open`, `fopen`, `URL`, `strtok`, fd-параметров, `$USB_DIR` expansion. `CSefBase::Execute` (`0x193cc`) копирует и forwarding string без трансформации.

### 9.3. SEF backend → exeDSP

`CEmpEnginePlayer::Execute`, native `0xa058c`:

```c
if (param_2 == "Play") {
  uVar4 = strtol(param_4, 0, 10);  // пустая строка -> 0
  CMediaPlayer::Play(this+0x28, *(char**)param_3, uVar4);
}
```

`CMediaPlayer::Play` native `0xac514`:

- если плеер не инициализирован → `InitPlayer(url)` → `CMediaManager::GetStreamMedia(url, ...)`;
- если уже играет → URL не используется, меняется только скорость/состояние.

`CMediaPlayer::InitPlayer` native `0xabccc` → `CMediaManager::GetStreamMedia(char const*, ...)`.

В `exe/exeDSP`:

- `CMediaManager::GetStreamMedia` `0x2f823a0`;
- `URL::URL(char*)` `0x2f84cc8`;
- `URL::GetProtocol()` `0x2f84518`;
- `CPlayerCoreLibrary::CreateContainer` `0x2f85648`.

**Вывод:** `REA-VERIFIED` для каждого локального шага; `DISCOVERED` для end-to-end SEF wrapper→backend binding (по имени `"Player"`, version `"1.000"`, command `"Play"`); `UNCONFIRMED` для полного набора принимаемых URL-схем в `URL::URL(char*)`.

---

## 10. ContentsMgr: приватный media/metadata API

### 10.1. Обнаружение

В `libSefLegacyEmp.so` найдены:

| Symbol | Native addr | Ghidra addr | Статус |
|---|---:|---:|---|
| `sef::CEmpEngineContentsMgr::Execute` | `0x6df30` | `0x7df30` | `REA-VERIFIED` |
| `sef::CEmpEngineContentsMgr::ExecuteWithParamList` | `0x6fe70` | `0x7fe70` | `REA-VERIFIED` |
| `sef::CEmpTaskContentsMgr::GetMountPath` | `0x7a514` | `0x8a514` | `REA-VERIFIED` |
| `sef::CEmpTaskContentsMgr::GetMetadataFieldCount` | `0x72a94` | `0x82a94` | `REA-VERIFIED` |
| `sef::CEmpTaskContentsMgr::GetMetadataField` | `0x7280c` | `0x8280c` | `REA-VERIFIED` |
| `sef::CEmpTaskContentsMgr::GetValue` | `0x73e68` | `0x83e68` | `REA-VERIFIED` |
| `sef::CEmpTaskContentsMgr::ThumbnailRequest` | `0x7b270` | `0x8b270` | `REA-VERIFIED` |
| `sef::CEmpTaskContentsMgr::GetThumbnailPath` | `0x76d18` | `0x86d18` | `REA-VERIFIED` |
| `sef::CEmpTaskContentsMgr::CheckUserValidity` | `0x768c4` | `0x868c4` | `REA-VERIFIED` |

Имена target в `.data`: `FileSystem 0x1a0faa`, `Player 0x1a105e`, `Storage 0x1a10b8`, `ContentsMgr 0x1a127c`, `AllShare 0x1a1348` (native vaddr). Прямых xrefs на `ContentsMgr` в этих строках не найдено (`cm_refs.log refs=0`), поэтому factory-связь — `DISCOVERED`.

### 10.2. Dispatcher literals и xrefs

`ListRefs.java` доказал, что `CEmpEngineContentsMgr::Execute` сравнивает `param_2` со следующими command literals и вызывает соответствующие task methods:

| Command literal | Ghidra string addr | Ref from `Execute` | Статус |
|---|---:|---:|---|
| `GetDeviceListNum` | `0x1679ec` | `0x7dfbc` | `REA-VERIFIED` |
| `GetDevicekey` | `0x167a00` | `0x7e008` | `REA-VERIFIED` |
| `TypeConverter` | `0x167a10` | `0x7e064` | `REA-VERIFIED` |
| `GetDeviceName` | `0x167a2c` | `0x7e118` | `REA-VERIFIED` |
| `GetVenderNameWithPatitionKey` | `0x167a3c` | `0x7e130` | `REA-VERIFIED` |
| `GetDeviceTypeWithPatitionKey` | `0x167a5c` | `0x7e1e4` | `REA-VERIFIED` |
| `GetFileSystem` | `0x167abc` | `0x7e338` | `REA-VERIFIED` |
| `GetTotalSize` | `0x167acc` | `0x7e384` | `REA-VERIFIED` |
| `GetAvailSize` | `0x167ae0` | `0x7e410` | `REA-VERIFIED` |
| `GetMountPath` | `0x167b10` | `0x7e528` | `REA-VERIFIED` |
| `CreateBrowser` | `0x167bb8` | `0x7e71c` | `REA-VERIFIED` |
| `GetMetadataFieldCount` | `0x167c8c` | `0x7eba0` | `REA-VERIFIED` |
| `GetMetadataField` | `0x167ca4` | `0x7ebd4` | `REA-VERIFIED` |
| `GetValue` | `0x167cb8` | `0x7ec20` | `REA-VERIFIED` |
| `ThumbnailRequest` | `0x167d64` | `0x7f540` | `REA-VERIFIED` |
| `GetThumbnailPath` | `0x167d78` | `0x7f67c` | `REA-VERIFIED` |

`CheckUserValidity` (`0x167dfc`) встречается только в `ExecuteWithParamList`, ref `0x7ff2c`; это отдельная команда, а не проверка перед остальными командами.

Пример прямого звена для `GetMountPath`:

```text
167b10 "GetMountPath" referenced from 0x7e528 in CEmpEngineContentsMgr::Execute
0x6e528: ldr r1, [pc,#2500]  -> literal
0x6e52c: bl std::string::compare
0x6e588: bl CEmpTaskContentsMgr::GetMountPath(int,int,char*)
```

Между `compare` и вызовомются только `memset`/`strtol` для аргументов. Ни allowlist, ни проверки widget privilege в dispatcher не найдено.

### 10.3. `GetMountPath` внутри task

`CEmpTaskContentsMgr::GetMountPath(int deviceIndex, int partitionIndex, char* out)`, Ghidra `0x8a514`:

- `DeviceManager::GetInstance()`;
- проверка `deviceIndex` по размеру списка;
- dynamic cast к device interface;
- виртуальный вызов (`vtable + 0x2c`) получения mount path;
- `PCString::Copy(out, ..., 0x400)`.

Это обычная проверка границ индекса, **не** проверка прав widget.

### 10.4. Значение findViewById

ContentsMgr — самый важный найденный приватный интерфейс: он даёт не только mount path, но и metadata/thumbnail/value commands. При этом:

- `REA-VERIFIED`: dispatcher, command literals, task method bodies;
- `DISCOVERED`: что `plugin2("ContentsMgr")` → `Open("ContentsMgr","1.000","ContentsMgr")` → этот backend на целевом ТВ;
- `UNCONFIRMED`: runtime result, формат аргументов для `GetMetadataField`/`ThumbnailRequest`, estado device availability.

---

## 11. Альтернативные нативные стеки

### 11.1. Stagecraft v1/v2 `libIFileSystem.so`

В vtable `FileImpl` найдены:

```text
Open           0x54a4
ReadBytes      0x439c
WriteBytes     0x42b8
SeekToPosition 0x419c
EnumerateChildren 0x6008
```

Stagecraft v1 `libIIO.so` имеет `BufferedIOImpl::Read 0x2a00`, `Write 0x320c`, `BytesAvailable 0x2324`.

Это действительно побайтовые native APIs, но **no direct call path** from NPAPI Widget/Player к ним не найден. Статус: `REA-VERIFIED` наличие API; `UNCONFIRMED` reachability; `UNSUPPORTED` как утверждение, что ordinary widget уже может их вызвать.

### 11.2. `libSStorage.so`

Экспорты:

```text
SStorageWrite  0x7a0
SStorageRead   0x7e4
SStorageCreate 0x8b8
SStorageDestroy 0x86c
```

Есть secure-resource credential provider. В деcompiled Player/SEF/media path вызовов `SStorage*` нет.

### 11.3. `libusb.so`

Экспорты (prelink base `0x428d0000`):

```text
libusb_init                 linked 0x428d3b2c
libusb_get_device_list      linked 0x428d3944
libusb_open                 linked 0x428d3e78
libusb_control_transfer     linked 0x428d59c8
```

Строки `/sys/bus/usb/devices`, `/dev/bus/usb`, `Permission denied` показывают низкоуровневый доступ. Прямого вызова из `Player.Play`, `CSefBase`, `CEmpEnginePlayer::Execute`, `CMediaPlayer::Play` не найдено.

### 11.4. Итог по альтернативам

Эти библиотеки объясняют, как телевизор в принципе работает с USB/файлами, но не превращают обычный Widget в нативный процесс. Для ordinary widget они остаются `UNCONFIRMED`/`UNSUPPORTED` без дополнительного bridge.

---

## 12. Capability matrix и ответы на приоритетные вопросы

### 12.1. Матрица

| Возможность | Статический факт | Ordinary Widget runtime | Итог |
|---|---|---|---|
| `FileSystem.readDir` USB metadata / `$USB_DIR` | `REA-VERIFIED`: WidgetEngine global installed for every widget; `/dtv/usb/` allowed; native `File` fields | `UNCONFIRMED` on UE32ES6307 | `REA-VERIFIED` statically reachable; TV listing result pending |
| Побайтовое чтение файла через Plugin/SEF FileSystem | метод не найден | `UNSUPPORTED` | `UNSUPPORTED` |
| `ReadBase64` как file reader | опровергнуто: `b64_decode` строки | `UNSUPPORTED` | `UNSUPPORTED` |
| Storage device/mount enumeration | `REA-VERIFIED` exports + JS usage | `UNCONFIRMED` | `DISCOVERED`/`UNCONFIRMED` |
| Player path → native playback | `REA-VERIFIED` raw URL chain | `PENDING` runtime | `REA-VERIFIED` static |
| fd / ArrayBuffer / Blob в Player | не найдено | `UNSUPPORTED` | `UNSUPPORTED` |
| SEF `ContentsMgr` mount/metadata/thumbnail | `REA-VERIFIED` dispatcher | `UNCONFIRMED` | `DISCOVERED` + `UNCONFIRMED` |
| Generic `SAMSUNG-INFOLINK-SEF` из JS | `DOCUMENTED` в decoded core.js | `UNCONFIRMED` | `DOCUMENTED`/`UNCONFIRMED` |
| Stagecraft `ReadBytes` | `REA-VERIFIED` в native lib | `UNCONFIRMED` reachability | `UNCONFIRMED` |
| libusb direct device access | `REA-VERIFIED` exports | `UNCONFIRMED` reachability | `UNCONFIRMED` |

### 12.2. Ответы на 10Questions

1. **Какие plugin-объекты реально есть в образе?**  
   `CONFIRMED`: каталог `appext/WidgetEngine/Plugins` содержит 27 NPAPI-библиотек; для этого исследования детально разобраны `FileSystem`, `Storage`, `Player`, `Sef`. WebKit содержит CLSID-строки для `FILESYSTEM`, `PLAYER`, `STORAGE`, `SEF`.

2. **Может ли FileSystem прочитать байты файла?**  
   `UNSUPPORTED`: в NPAPI exports и SEF backend нет `Read/open/fd/seek/tell`; `GetListFiles`/`GetProperty` дают только metadata.

3. **Что такое `SEF FileSystem.ReadBase64`?**  
   `REA-VERIFIED`: `CEmpTaskFileSystem::ReadBase64 @0x8e794` → `b64_decode @0x8e7ac`; это decode caller-provided данных, не 파일овый read.

4. **Какие пути разрешены SEF FileSystem и почему `GetListFiles` дал `-4`?**  
   `REA-VERIFIED`: `validPath` whitelist `/mtd_rwarea`, `/mtd_down`, `/mtd_rwcommon`, `/dtv` + `realpath` re-check; widget-mode `MakeSafePath` дополнительно ограничивает absolute paths widget root, `/mtd_down/common/`, `/dtv/temp`. Наблюдаемое `-4` возвращается из-за нулевого mode в `CEmpTaskFileSystem` constructor **до** валидации и `opendir`. Widget-достижимый обход — global `FileSystem.readDir`, явно разрешающий `/dtv/usb/`; его результат на ТВ остаётся `UNCONFIRMED`.

5. **Как системные приложения получают USB?**  
   `DOCUMENTED`/`REA-VERIFIED`: `$.sf.plugin("Storage")` → `GetUSBListSize/DeviceID/MountPath/PartitionNum/...` → `$usb_DIR/<mountPath>` → `FileSystem.readDir`.

6. **Что делает `Player.Play(url)`?**  
   `REA-VERIFIED`: raw `char*` → `std::string` → `CSefBase::Execute("Play", url, "", "", "")`; никаких fd, scheme parsing, `$USB_DIR` expansion в плагине.

7. **Куда уходит URL дальше?**  
   `REA-VERIFIED` по шагам: `CEmpEnginePlayer::Execute` → `CMediaPlayer::Play` → `InitPlayer` → `CMediaManager::GetStreamMedia` → `exeDSP URL::URL`/`GetProtocol`/`CreateContainer`. Связь wrapper→backend — `DISCOVERED`.

8. **Есть ли приватный multimedia/metadata API?**  
   Да: `ContentsMgr` с `GetMountPath`, `GetMetadataField*`, `GetValue`, `ThumbnailRequest`, `GetThumbnailPath`, device enumeration. `REA-VERIFIED` в `libSefLegacyEmp.so`; runtime `UNCONFIRMED`.

9. **Есть ли обход через Stagecraft/SStorage/libusb?**  
   Нативные byte APIs существуют, но прямой reachability path из ordinary NPAPI Widget не найден: `UNCONFIRMED`/`UNSUPPORTED` как позитивное утверждение.

10. **Можно ли уже считать, что ordinary Widget получил приватный доступ?**  
    Частично — в sense widget-достижимого listing API. `REA-VERIFIED`: `WidgetEngine`устанавливает global `FileSystem` в каждый widget JS context, а `readDir` разрешает `/dtv/usb/`. Это устраняет причину `raw=-4` без generic SEF. Но результат на UE32ES6307, metadata binding и playback ещё не наблюдались: `UNCONFIRMED` runtime. Побайтовое чтение по-прежнему `UNSUPPORTED`.

---

## 13. Finding ledger, ограничения и следующий эксперимент

### 13.1. Главные открытия

1. **Приватный `ContentsMgr` реально существует и имеет dispatch table.** Это не просто строка: найдены xrefs от command literals к `CEmpEngineContentsMgr::Execute` и вызовы task methods (`GetMountPath`, metadata, thumbnails). В dispatcher нет проверки прав.  
   Статус: `REA-VERIFIED`; runtime: `UNCONFIRMED`.

2. **Побайтового Widget-access нет в ожидаемом месте, но каталог USB widget-достижим.** FileSystem plugin/SEF backend предоставляют metadata/path operations; `ReadBase64` — decode-only. Generic SEF `GetListFiles` возвращает `-4` из-за нулевого task mode; вместо него обычный Widget получает global `FileSystem.readDir` от `WidgetEngine`, который разрешает `/dtv/usb/` и возвращает `File` fields.  
   Статус: `REA-VERIFIED` для listing path; `UNSUPPORTED` для побайтового чтения; TV runtime listing `UNCONFIRMED`.

3. **Формально generic SEF object открывает имена без allowlist в decoded Apps Framework.** `plugin2()` создаёт `clsid:SAMSUNG-INFOLINK-SEF` и вызывает `Open(name,...)`. Это объясняет, почему `ContentsMgr` потенциально достижим; но WebKit/SEF host gate на ordinary widget не доказан.  
   Статус: `DOCUMENTED`/`DISCOVERED`; runtime: `UNCONFIRMED`.

### 13.2. Что подтверждено (`CONFIRMED`/`REA-VERIFIED`)

- Точные PATH/ELF identity и address/symbol таблицы всех исследованных компонентов.
- `.cmk` AES key chain и 754 успешно декодированных файла.
- Строки CLSID в WebKit.
- Методы Storage/FileSystem/Player/Sef plugin.
- SEF FileSystem dispatch, path validation, `ReadBase64` → `b64_decode`, причина `raw=-4`.
- WidgetEngine global `FileSystem` constructor, method table and `readDir` path whitelist incl. `/dtv/usb/`.
- Player raw-URL chain до `exeDSP`.
- ContentsMgr command dispatch и отсутствие privilege check внутри `Execute`/`ExecuteWithParamList`.

### 13.3. Что осталось неизвестным (`UNCONFIRMED`)

- Вернёт ли `new FileSystem().readDir("/dtv/usb/sda")` реальные записи на UE32ES6307 и в каком порядке.
- Можно ли обычным Widget на UE32ES6307 успешно создать `clsid:SAMSUNG-INFOLINK-SEF` и/или `clsid:SAMSUNG-INFOLINK-STORAGE`.
- Принимает ли `Open("ContentsMgr","1.000","ContentsMgr")` этот target в widget context.
- Точные аргументы и return shape для `GetMetadataField`, `GetValue`, `ThumbnailRequest`, `GetThumbnailPath`.
- Полный набор URL-схем, принимаемых `exeDSP URL::URL(char*)`.
- Прямой mediabrowser callback → `CPlayerController.play()` bridge в декодированном JS.
- APIC/ID3 bytes availability и прямой xref на APIC parsing в проанализированных player libraries.

### 13.4. Что считается опровергнутым/limited (`UNSUPPORTED`)

- «FileSystem plugin умеет читать байты файла» — нет такого symbol/method.
- «ReadBase64 читает файл» — нет, только `b64_decode`.
- «Player.Play принимает fd/ArrayBuffer/Blob» — signal signature `char*`.
- «Player.Play сам раскрывает `$USB_DIR`» — expansion есть в `WidgetEngine`, но не в Player path.
- «Stagecraft/libSStorage/libusb уже доступны ordinary widget через найденный bridge» — bridge не найден.

### 13.5. Следующий безопасный эксперимент (предложение, не выполнено)

Только read-only, user-run diagnostic на реальном ТВ, без изменения прошивки/файлов/системных настроек:

1. Создать минимальную страницу, которая **только при ENTER** делает:
   - `document.getElementById('probeSef') ||` insert `<OBJECT classid='clsid:SAMSUNG-INFOLINK-SEF'>`;
   - `typeof obj.Open`, `typeof obj.Execute`, `typeof obj.HasMethod`;
   - `obj.Open('ContentsMgr','1.000','ContentsMgr')`;
   - `Execute('GetDeviceListNum','',...)`;
   - при успехе `Execute('GetMountPath','0','0','')`;
   - опционально `Execute('GetMetadataFieldCount','',...)`, без записи/воспроизведения.
2. Записать только: existence/typeof, return value, exception text, raw returned strings.
3. Не вызывать `Copy`, `Delete`, `Unzip`, `WriteBase64`, `Play`, `OpenMediaForChaptering`, `ThumbnailRequest` с реальными данными до отдельного разрешения.
4. Не прошивать, не копировать файлы, не менять `widgetlist.xml`, не создавать install ZIP.

Это единственный способ перевести `UNCONFIRMED` runtime-доступ `ContentsMgr` в `CONFIRMED` или получить concrete negative result на целевом ТВ.

### 13.6. Связь с предыдущими отчётами

- `docs/research/ORSAY_FULL_FILESYSTEM_RESEARCH.md` остаётся корректным в части document APIs: публичный widget filesystem text-only, без byte access.
- Настоящий документ добавляет private/native слой, который в том отчёте был намеренно не доказан: Storage plugin, SEF FileSystem backend, Player raw URL chain, ContentsMgr dispatch.
- `docs/research/SVYATOGOR_REVERSE_ENGINEERING_KNOWLEDGE_BASE.md` получил только точечную ссылку на этот документ; старые разделы не переписаны.

---

### Итоговая формулировка

На UART/фirmware-уровне телевизор явно умеет enumerate USB, получать mount path, метаданные и thumbnails. Generic SEF `FileSystem.GetListFiles` на этом ТВ вернул `-4` не из-за USB, а из-за нулевого task mode в `CEmpTaskFileSystem`; безопасный widget-путь — global `FileSystem.readDir`, который `WidgetEngine` регистрирует в каждом widget context и который разрешает `/dtv/usb/`. Побайтового чтения через Widget API нет. Фактический результат listing/metadata/Player на UE32ES6307 остаётся `UNCONFIRMED` и требует безопасного TV-прогона.
