# Как собирать контент-паки: `igstrel-pack` (CLI и локальный GUI)

Практическое руководство по работе с компилятором контент-паков «Низший: Игстрел» (Build 42.23+, схема v2).
Инструмент лежит в `tools/igstrel-pack/`; примеры — в `tools/igstrel-pack/examples/`.
Основа: [PACK_COMPILER_PLAN.md](PACK_COMPILER_PLAN.md), [PACK_PROTOCOL.md](PACK_PROTOCOL.md), [PACK_COMPILER_STEPS.md](PACK_COMPILER_STEPS.md).

## 0. Что это и чего это не делает

- **Делает:** собирает отдельный мод-пак `Contents/mods/<PackId>/` из одного файла `pack.json` и иконок:
  данные для базы (`IgstrelPacks`), скрипты предметов, переводы RU/EN, иконки/заглушки, `mod.info`, постер, каталог/лут, манифест.
- **Не делает:** не генерирует игровую логику (моды, корпуса, калибры и патроны используют существующие механики базы),
  не меняет файлы базового мода `NizshiyIgstrel` и не трогает старый контент.
- **Типы деталей:** `mod`, `body`, `battery`, `magazine`, `caliber` (патрон и его предметы), `ammoType`.
  Магазины — отдельные сущности (`IgstrelMagazineTypes`), у калибра их может быть сколько угодно;
  калибр магазин больше не содержит. Платформы/оружие и межпаковые зависимости не поддерживаются.

Нужен Node.js 20+ (внешних зависимостей и сборки нет). Команды ниже — из корня репозитория; внутри
`tools/igstrel-pack` можно использовать `npm run validate|compile|ui|test`.

Раскладка исходников пака: `packs/<PackId>/pack.json` и `packs/<PackId>/icons/` (иконки можно
класть рядом с `pack.json` и ссылаться на них как `icons/name.png`). Сборка по умолчанию —
`Contents/mods/<PackId>/` (ищется вверх от `pack.json`), либо куда укажет `--out`.

## 1. Быстрый старт (CLI)

```powershell
# проверить конфиг и иконки (без записи)
node tools/igstrel-pack/src/cli/index.js validate tools/igstrel-pack/examples/rifle-kit/pack.json

# посмотреть, что изменится при сборке (ничего не пишет)
node tools/igstrel-pack/src/cli/index.js compile tools/igstrel-pack/examples/rifle-kit/pack.json --dry-run

# собрать пак (по умолчанию в Contents/mods/<PackId>)
node tools/igstrel-pack/src/cli/index.js compile tools/igstrel-pack/examples/rifle-kit/pack.json

# собрать в произвольную папку
node tools/igstrel-pack/src/cli/index.js compile packs/MyPack/pack.json --out Contents/mods/MyPack
```

Коды выхода CLI: `0` — успех (предупреждения не мешают), `1` — ошибки валидации/записи, `2` — ошибка аргументов.
`--json` печатает структурированный результат (`ok`, `summary`, `issues`, `files`, `added/changed/unchanged/removed`).

`--base <dir>` (необязательно) — дополнительная сверка коллизий с реальными файлами базы
(`Contents/mods/NizshiyIgstrel`): ID, типы предметов, иконки, ёмкости АКБ, каталог.

## 2. Локальный GUI (без интернета и сборки)

```powershell
node tools/igstrel-pack/src/cli/index.js ui packs/MyPack/pack.json
# или: npm run ui -- packs/MyPack/pack.json --port 4731
```

Открой `http://127.0.0.1:4731/`. Сервер слушает только `127.0.0.1`, не требует фреймворков и работает
с тем же ядром валидации/сборки, что и CLI.

Что умеет интерфейс:

- панель пака: ID, название/описание RU/EN, автор, версия;
- список деталей с поиском, фильтром по типу и счётчиком ошибок у детали; добавление (`+`), дублирование и удаление;
- форма выбранной детали: поля строятся из описаний схемы (`src/core/schema.js`, `FIELD_DESCRIPTORS`/`TYPE_FIELD_DESCRIPTORS`)
  и сгруппированы в сворачиваемые секции (`<details>`): «Основное», «Калибры», «Слоты», «Правила», «Модификаторы»,
  «Ветки»/«Разрешения» и «Параметры» (прочие поля). По умолчанию «Калибры» и «Слоты» открыты, «Правила»,
  «Модификаторы» и «Ветки» свёрнуты; состояние секций запоминается на сессию. В заголовке секции — сводка
  (`Калибры: 4`, `Слоты: magazine 2 · mod 4`, `режимы Single/Auto`) и красный бейдж с числом ошибок;
  клик по ошибке раскрывает нужную секцию. Виджеты:
  - `stringList` (калибры, а также списки ID у модов): поле ввода + кнопка `+` (Enter тоже добавляет), справа
    список добавленных с кнопкой «Удалить»; пустое значение, пробелы и дубли отклоняются с сообщением;
    подсказки — калибры базы и пака;
  - `slotCounts` (слоты корпуса): строка на каждый тип слота (`magazine`, `battery`, `mod`, `muzzle`, `scope`,
    `stock` + нестандартные ключи из JSON), кнопки `−` / `+` и текущее число; `−` на нуле неактивна,
    отрицательных значений не бывает;
  - `select` с `dynamicOptions` (калибр у магазина и у мода-калибра): выпадающий список **всех известных
    калибров** — база + калибры текущего пака; для магазина обязателен (без пустого пункта), у мода можно
    очистить. Секция «Калибры» у магазина/мода показывает выбранный калибр в заголовке;
  - `bodyRules` (правила корпуса): чекбоксы `allowLoadedMagSwap`, `batteryHotSwap`, `Single`, `Auto`;
    режим огня нельзя выключить, если он последний — чекбокс блокируется с подсказкой, а при попытке
    показывается сообщение «Нужно выбрать хотя бы один режим огня»; постоянно видимая подсказка об этом
    выводится рядом;
  - `modifiers` (модификаторы; используется и у корпуса, и у мода): строка на каждый ключ из `MODIFIER_KEYS`
    (плюс незнакомые ключи из JSON) — чекбокс, числовое поле, единица измерения и имя ключа; выключение
    удаляет ключ, включение добавляет его со значением `0`; русские подписи и единицы — `MODIFIER_INFO`;
  - `checkList` (ветки корпуса): чекбоксы по всем веткам; если `branches` в JSON нет — включены все
    (как трактует валидатор), первое изменение записывает явный список; можно снять все;
  - `grants` (разрешения мода): чекбоксы по известным `grants` (сейчас `batteryHotSwap`);
  - JSON-поля с проверкой синтаксиса остаются для `magazine`, `ammo`, `nameTemplate`, `loot` и т.п.;
  - при смене типа детали несовместимые поля не попадают в JSON (хранятся только в памяти сессии и
    возвращаются при переключении обратно);
- иконка: заглушка (генерируется), иконка базы (reuse), файл из папки пака, файл из библиотеки `assets/icons/`
  или произвольный путь; превью 48×48;
- живая валидация через 180 мс после правки: ошибки с путём до поля (`items[2].params.magazine.capacity`),
  клик по ошибке переводит к нужной детали/полю и подсвечивает его;
- список файлов сборки с размером и статусом (`+`/`~`), предпросмотр содержимого сгенерированного файла;
- блок «Изменения» (added/changed/removed) относительно прошлой сборки;
- кнопки: **Сохранить** (только `pack.json`, атомарно), **Проверить** (dry-run, ничего не пишется),
  **Собрать** (сохраняет `pack.json` и запускает ту же сборку, что `compile`);
- поле «Папка мода (--out)»: по умолчанию `Contents/mods/<PackId>`; можно изменить или зафиксировать флагом `--out` при запуске.

Незнакомые поля `pack.json` при сохранении не теряются (показываются в блоке «Дополнительные и незнакомые поля»).
GUI не умеет: переименовывать/удалять файлы иконок, собирать в несколько папок одновременно, работать по сети.

## 3. Структура `pack.json` (schemaVersion 2)

```json
{
  "schemaVersion": 2,
  "pack": {
    "id": "IgstrelPackCoils",
    "name": { "ru": "Игстрел: контуры", "en": "Igstrel: Coils" },
    "description": { "ru": "...", "en": "..." },
    "author": "exformat",
    "version": "0.1.0"
  },
  "items": [ { "type": "mod", "...": "..." } ]
}
```

Обязательны `schemaVersion = 2`, `pack.id`, `pack.name.ru/en`; у детали — `type`, `id`, `name.ru/en`, `params`.
`desc` обязателен только у `mod`. Неизвестные поля — ошибка (чтобы опечатка не меняла контент молча).
ID — `A-Za-z0-9` и одиночные разделители `. _ -`, без пробелов и кириллицы.

`icon` у детали:

- `null` или отсутствует — сгенерировать заглушку 32×32;
- `{ "file": "icons/my.png" }` — файл относительно папки `pack.json` (PNG, лучше 32×32; другой размер — предупреждение);
- `{ "reuse": "IgstrelBattery" }` — использовать иконку базы или иконку, сгенерированную другой деталью пака.

`price` (`> 0`) добавляет предмет в каталог станции, `loot` — массив `{ "container": "GunStoreRifles", "weight": 2 }`
(контейнеры `ProceduralDistributions`; неизвестный контейнер — предупреждение). Всё это необязательно.

### `mod` — мод / навесное / мод-калибр

Обязательные поля: `desc`, `params.branch`, `params.weight` (`> 0`).

| Поле `params` | По умолчанию | Описание |
|---|---|---|
| `branch` | — | ветка: `emitter`, `coil`, `power`, `stabilizer`, `caliber`, `muzzle`, `scope`, `stock` |
| `slotType` | `"mod"` | тип слота; `muzzle`/`scope`/`stock` — навесное |
| `weight` | — | вес предмета, кг |
| `hotSwap` | `false` | можно ставить/снимать в поле |
| `fieldTool` | `"none"` | `"none"` или `"screwdriver"` |
| `stationPrice` | `0` | цена установки на станции (0 — цена по умолчанию базы) |
| `modifiers` | `{}` | `{ "energyPercent": -5, "weightFlat": 0.1, ... }` — ключи из `IgstrelStats.MODIFIER_KEYS` |
| `grants` | `{}` | `{ "batteryHotSwap": true }` |
| `requiresAll` / `requiresAny` / `conflicts` | `[]` | ID модов базы или пака |
| `exclusiveGroup` | — | строка группы взаимоисключения |
| `platforms` | все | список `pistol`/`rifle` |
| `compatibleBodies` / `compatibleCalibers` | все | списки ID |
| `caliberId` | — | мод-калибр: калибр, на который переключается оружие (должен поддерживаться совместимым корпусом) |

Мод-держатель АКБ в v2 не нужен: слоты АКБ даёт корпус.

### `body` — корпус

Обязательные поля: `params.platform`, `params.calibers` (непустой список), `params.weight`.

```json
"params": {
  "platform": "rifle",
  "calibers": ["RifleA", "RifleB", "RifleC", "RifleD"],
  "slots": { "magazine": 2, "battery": 1, "mod": 4, "muzzle": 1, "scope": 1, "stock": 1 },
  "rules": { "allowLoadedMagSwap": true, "batteryHotSwap": false, "fireModes": ["Single", "Auto"] },
  "modifiers": { "aimingTimePercent": -5, "rangePercent": 5 },
  "weight": 0.9,
  "branches": ["emitter", "coil", "power", "stabilizer", "caliber", "muzzle", "scope", "stock"]
}
```

- `slots` — целые `>= 0` по типам слотов; отсутствующие заполняются нулями.
- `rules.fireModes` — подмножество `["Single", "Auto"]`.
- `branches` по умолчанию — все ветки базы.
- Новый калибр в паке обязан поддерживаться хотя бы одним корпусом (своим или базовым).

### `battery` — аккумулятор

Обязательные: `params.capacityUnits` (целое `> 0`, в целых единицах; в Lua пишется ×100) и `params.weight`.
Опционально `params.mountOn` — платформы (по умолчанию все). Ёмкость должна быть уникальной среди базы и пака.
Пример: `{ "capacityUnits": 60, "weight": 0.6, "mountOn": ["pistol", "rifle"] }`.

### `magazine` — отдельный магазин

Магазин — самостоятельный тип детали (в базе реестр `IgstrelMagazineTypes`); у одного калибра может быть
несколько магазинов разной ёмкости/веса/цены/иконки.

- `params.caliberId` — обязательный ID калибра из базы или пака (в GUI — выпадающий список всех известных калибров);
- `params.capacity` — целое `> 0`, патронов;
- `params.weight` — базовый вес без патронов, кг (`> 0`); пишется в `baseWeight` и `Weight` скрипта;
- `params.mountOn` — необязательный список платформ (`pistol`/`rifle`); по умолчанию — платформы корпусов,
  поддерживающих калибр магазина;
- свои `icon`, `price`, `loot`.

Пример: `{ "caliberId": "RifleD", "capacity": 4, "weight": 0.4, "mountOn": ["rifle"] }`.
Скрипт предмета — `base:weaponpart`, `PartType = IgstrelMag`, `MountOn` по платформам, теги
`base:pistolmagazine`/`base:riflemagazine`. Каждый калибр в итоговом наборе обязан иметь хотя бы один магазин:
новый калибр без магазина в паке — ошибка `caliber_has_no_magazine`.

### `caliber` — новый калибр и его патроны

Своих `desc`/`icon`/`price`/`loot` у калибра нет. Вложенный `params.magazine` больше не поддерживается
(ошибка `unknown_field`) — магазин задаётся отдельной деталью `magazine`.

- `params.piercingN` — целое `>= 1` (пробитие);
- `params.weightPerRound` — вес одного патрона, кг;
- `params.ammoPrefix` — префикс ID патронов, по умолчанию равен `id` калибра;
- `params.ammo` — необязательные настройки патронов: `name` (шаблон с `{ammo}`), `icon`, `price`, `loot`,
  `types` — переопределения по типам патронов (`{ "Simple": { "icon": ..., "price": ..., "loot": ... } }`).

Патроны генерируются для всех типов из `IgstrelAmmo.ORDER` (базовые + новые типы пака), ID — `IgstrelAmmo<ammoPrefix><Type>`.
По умолчанию имя патрона — `Иглы игстрела ({caliber}, {ammo})` / `Igstrel Needles ({caliber}, {ammo})`.
Новый калибр должен поддерживаться хотя бы одним корпусом (своим или базовым) и иметь хотя бы один магазин пака.

### `ammoType` — новый тип патрона

- `params.nameTemplate` — необязательный шаблон имени (объект `{ru,en}` с `{caliber}` и `{ammo}`);
- собственные `icon`, `price`, `loot`;
- генерирует предметы патронов для **всех** калибров (база + пак). Новой боевой механики тип патрона не добавляет
  (эффекты типов пока не подключены в базе) — это только данные и предметы.

## 4. Что генерируется в паке

```text
pack.manifest.json
42.23/mod.info
42.23/poster.png
42.23/media/scripts/<PackId>_items.txt
42.23/media/lua/shared/IgstrelPacks/<PackId>.lua
42.23/media/lua/shared/Translate/RU/ItemName.json
42.23/media/lua/shared/Translate/RU/IG_UI.json
42.23/media/lua/shared/Translate/EN/ItemName.json
42.23/media/lua/shared/Translate/EN/IG_UI.json
42.23/media/lua/server/Items/<PackId>_Distributions.lua   (только если есть loot)
common/media/textures/Item_<id>.png                       (для не-reuse иконок)
```

- Переводы лежат под **стандартными** именами `ItemName.json`/`IG_UI.json` в папке перевода пака:
  PZ загружает только эти имена, а папки у модов разные, поэтому ключи пака и базы объединяются.
- Заголовок скрипта предметов — в `/* ... */` (PZ не понимает `//`-комментарии в скриптах).
- `%` в текстах пишите как обычно (`-5%`): генератор запишет `%%` для `getText`.
- Пак зависит от базы: `require=NizshiyIgstrel`; иконки `Item_<id>.png` не должны совпадать с именами иконок базы
  (свои иконки с уникальным `id` безопасны; `reuse` просто ссылается на имя).

## 5. Пересборка, `--dry-run`, манифест

- Пак пересобирается в ту же папку повторным `compile` (или кнопкой «Собрать» в GUI).
- Удаляются только файлы из прошлого `pack.manifest.json`, которых нет в новой сборке и которые всё ещё
  совпадают с хэшем манифеста. Файл из манифеста, изменённый вручную, **не удаляется** (предупреждение
  `stale_file_modified`); чужие файлы не трогаются никогда.
- Изменённые файлы пишутся через временный файл + `rename`; манифест — последним.
- Битый/чужой манифест останавливает сборку без записи; путь с `..`/абсолютный/ссылка запрещены.
- `--dry-run` и кнопка «Проверить» показывают `+ / ~ / -` и ничего не пишут.

## 6. Частые ошибки

| Сообщение/ситуация | Причина и что делать |
|---|---|
| `item script not found` / `Couldn't find item` в игре | скрипт предметов не распарсился или устарел: пересобери пак, проверь `42.23/media/scripts/<PackId>_items.txt` |
| `missing translation key` в `contentCheck` | переводы пака не там: должны быть `Translate/<RU|EN>/ItemName.json` и `IG_UI.json` в папке пака |
| `packs applied=0 skipped=1` | загрузчик отклонил пак: смотри `contentCheck error`/`packs error` в `console.txt` (коллизия ID, битый `protocolVersion`, несовпадение типов) |
| `unknown_modifier` | опечатка в ключе `modifiers`; допустимые ключи — `IgstrelStats.MODIFIER_KEYS` (см. `base-contract.js`) |
| `caliber_not_supported_by_body` | новый калибр не добавлен в `calibers` ни одного корпуса базы/пака |
| `caliber_not_supported_by_compatible_body` | у мода-калибра `caliberId` не поддержан ни одним из его `compatibleBodies` |
| `battery_capacity_collision` | ёмкость АКБ уже занята (15/30/45 ед. в базе и т.д.) |
| `item_type_collision` / `entity_id_collision` | ID детали совпадает с базой или другой деталью пака |
| `unknown_reuse_icon` | `icon.reuse` ссылается на несуществующую иконку базы/пака |
| `caliber_has_no_magazine` | у нового калибра в паке нет ни одного магазина: добавьте деталь `type: "magazine"` с `caliberId` этого калибра |
| `unknown_field` на `...params.magazine` | старый формат: магазин теперь отдельная деталь `magazine`, а не поле калибра |
| `unknown_caliber_reference` на `magazine.params.caliberId` | калибр магазина не найден среди калибров базы и пака |
| `icon_size` | иконка не 32×32 — рекомендуется 32×32 (предупреждение, не ошибка) |
| `unknown_loot_container` | контейнер не из списка базы (см. `--base`/`base-contract.js`) |
| пак не виден в игре | включи в меню модов и базу `NizshiyIgstrel`, и пак; пак зависит от базы |

Полная проверка после сборки: запусти игру, включи базу и пак, открой `%UserProfile%\Zomboid\console.txt` —
должно быть `[Igstrel] packs applied=N skipped=0` и `contentCheck OK errors=0 warnings=0`.
Сценарии приёмки пака — в [PACK_COMPILER_STEPS.md](PACK_COMPILER_STEPS.md) (шаг 5).

## 7. Примеры и тесты

- `tools/igstrel-pack/examples/coil-balanced/pack.json` — минимальный пак из одного мода;
- `tools/igstrel-pack/examples/rifle-kit/pack.json` — все типы деталей: АКБ 60, корпус Rifle D, калибр с магазином и патронами, новый тип патрона, мод-калибр;
- тесты: `cd tools/igstrel-pack && node --test` (76 тестов: ядро, эмиттеры, CLI, пересборка, UI-сервер);
- офлайн-проверка Lua загрузчиком Kahlua: `tools/igstrel-pack/test/lua/README.md`.
