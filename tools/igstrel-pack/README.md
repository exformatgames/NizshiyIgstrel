# igstrel-pack

Компилятор контент-паков для «Низший: Игстрел» (Project Zomboid Build 42.23+).
Ядро — чистые ESM-модули Node.js без внешних зависимостей; генерация
детерминированная (без времени сборки), поэтому одинаковый `pack.json` даёт
байт-в-байт одинаковые файлы.

**Статус:** шаг 6 — поддержаны все типы данных (`mod`, `body`, `battery`,
`magazine`, `caliber`, `ammoType`), `price`/`loot`, безопасная пересборка по
манифесту с удалением устаревших сгенерированных файлов, `--dry-run`,
опциональная сверка коллизий с реальными файлами базы (`--base`) и локальный
веб-редактор (`ui`: список деталей, формы по типам, иконки с превью, живая
валидация, diff, кнопка «Собрать»). Руководство пользователя —
[`docs/PACK_AUTHORING.md`](../../docs/PACK_AUTHORING.md).

## Быстрый старт

Из корня репозитория (нужен Node.js 20+):

```powershell
node tools/igstrel-pack/src/cli/index.js validate tools/igstrel-pack/examples/rifle-kit/pack.json
node tools/igstrel-pack/src/cli/index.js compile tools/igstrel-pack/examples/rifle-kit/pack.json
node tools/igstrel-pack/src/cli/index.js compile tools/igstrel-pack/examples/rifle-kit/pack.json --dry-run
```

`compile` без `--out` ищет `Contents/mods` вверх от папки `pack.json` и собирает
пак в `Contents/mods/<PackId>/`. Для примера `rifle-kit` это
`Contents/mods/IgstrelPackRifleD/`. Можно задать корень мода явно:

```powershell
node tools/igstrel-pack/src/cli/index.js compile path\to\pack.json --out path\to\Contents\mods\MyPack
```

`--out` — это папка мода (та, внутри которой лежат `42.23/` и `common/`).
После сборки включите в игре базовый мод `NizshiyIgstrel` и новый пак; пак
объявляет зависимость `require=NizshiyIgstrel`.

Коды выхода CLI: `0` — успех (предупреждения не мешают), `1` — ошибки
валидации/чтения, `2` — ошибка аргументов. При ошибках валидации `compile`
не записывает ни одного файла. `--json` выводит машиночитаемый результат.

```text
validate <pack.json> [--base <dir>] [--json]
compile  <pack.json> [--out <папка мода>] [--dry-run] [--base <dir>] [--json]
list-types [--json]
ui       <pack.json> [--out <папка мода>] [--port <номер>] [--projects-dir <папка проектов>]
```

## Локальный GUI (`ui`)

```powershell
node tools/igstrel-pack/src/cli/index.js ui tools/igstrel-pack/examples/rifle-kit/pack.json
# http://127.0.0.1:4731/
```

Веб-интерфейс на `node:http` и статических ES-модулях (`src/ui/public/`): без
сборки и фреймворков, слушает только `127.0.0.1`. Умеет: переключаться между
проектами (`packs/<id>/pack.json`, примеры — отдельной группой) и создавать новый
проект (`+ Новый проект`, с префиксами ID по типам), редактировать пак и детали
(формы строятся из описаний схемы в `src/core/schema.js` и сгруппированы в
сворачиваемые секции), виджеты калибров (выпадающий список известных калибров
для магазина/мода; список ссылок с `+`/«Удалить» для корпуса и модов), слотов
(`−`/`+`), правил и веток (чекбоксы), модификаторов и разрешений (чекбокс +
значение), префиксные ID деталей (плашка префикса + суффикс, каскадный переимен
ссылок), выбирать иконку (заглушка / reuse базы / файл пака / библиотека
`assets/icons/` с копированием в `icons/` проекта / путь), показывать превью
48×48, валидировать на лету с путём до поля JSON и раскрытием нужной секции по
клику на ошибку, показывать файлы сборки, их содержимое и diff
(`added/changed/removed`), сохранять `pack.json` атомарно и собирать пак тем же
`compilePack`, что и CLI. Незнакомые поля `pack.json` не теряются; чистые
операции редактирования — в `src/ui/model-ops.js`. Подробности и частые ошибки —
[`docs/PACK_AUTHORING.md`](../../docs/PACK_AUTHORING.md).

Примеры:

- [`examples/coil-balanced/pack.json`](examples/coil-balanced/pack.json) — один мод;
- [`examples/rifle-kit/pack.json`](examples/rifle-kit/pack.json) — все шесть типов:
  АКБ 60 ед., корпус под Rifle D, отдельный магазин, калибр и его патроны, новый
  тип патрона и мод-калибр, плюс цены и лут.

## Общая структура `pack.json` (schemaVersion 2)

```json
{
  "schemaVersion": 2,
  "pack": {
    "id": "IgstrelPackCoils",
    "name": { "ru": "Игстрел: контуры", "en": "Igstrel: Coils" },
    "description": { "ru": "Описание пака", "en": "Pack description" },
    "author": "exformat",
    "version": "0.1.0"
  },
  "items": [
    {
      "type": "mod",
      "id": "IgstrelModCoilBalanced",
      "name": { "ru": "Мод игстрела: балансир контура", "en": "Igstrel Mod: Balanced Coil" },
      "desc": { "ru": "Стоимость выстрела C −5%.", "en": "Shot cost C −5%." },
      "params": { "branch": "coil", "weight": 0.15, "modifiers": { "energyPercent": -5 } }
    }
  ]
}
```

Обязательные данные:

- `schemaVersion` ровно `2`;
- `pack.id` по правилам ID: `A-Za-z0-9`, одиночные разделители `. _ -`;
- `pack.name.ru` и `pack.name.en` — непустые строки;
- у каждой детали — `type`, `id`, `name.ru`, `name.en` и `params`.

Опции `pack`:

- `description` — если задан, нужны оба языка; попадает в `mod.info` двумя
  строками `description=` (RU, затем EN);
- `author` — необязателен, одна строка;
- `version` — необязателен, `0.1.0` по умолчанию, формат `X.Y.Z` с суффиксом
  после `-`/`+`.

Поле `pack.name` в `mod.info` записывается по-русски (как у базового мода);
оба языка лежат в переводах. Неизвестные поля и опечатки — ошибки, а не тихий
пропуск.

Доступные поля верхнего уровня детали:

| Тип | `desc` | `icon` | `price` / `loot` |
|---|---|---|---|
| `mod` | обязателен | да | да |
| `body` | нет | да | да |
| `battery` | нет | да | да |
| `magazine` | нет | да | да |
| `caliber` | нет | нет (иконка — у магазина; патроны берут иконку типа/заглушку) | нет (цены/лут — у магазина и патронов) |
| `ammoType` | нет | да (для всех своих патронов) | да (для всех своих патронов) |

Все ID должны быть уникальны среди сущностей и типов предметов базы и пака.
Компилятор проверяет те же коллизии, что и загрузчик `IgstrelPacks`, поэтому
пак не будет молча пропущен в игре из-за совпадения ID, ёмкости АКБ или записи
каталога.

## Типы деталей

### `mod` — мод или навесное

| Параметр | По умолчанию | Примечание |
|---|---|---|
| `branch` | обязателен | `emitter`, `coil`, `power`, `stabilizer`, `caliber`, `muzzle`, `scope`, `stock` |
| `slotType` | `"mod"` | слот, который есть хотя бы у одного корпуса базы или пака |
| `weight` | обязателен | кг, `> 0`; синхронизируется с `Weight` скрипта |
| `hotSwap` | `false` | установка/снятие в поле |
| `fieldTool` | `"none"` | `"none"` или `"screwdriver"` |
| `stationPrice` | `0` | цена установки на станции |
| `modifiers` | `{}` | ключи `IgstrelStats.MODIFIER_KEYS`, значения — числа |
| `grants` | `{}` | пока только `batteryHotSwap: true/false` |
| `requiresAll`, `requiresAny`, `conflicts` | `[]` | ID модов базы или этого пака, без ссылки на себя |
| `exclusiveGroup` | нет | непустая строка |
| `platforms` | все | `pistol`, `rifle` |
| `compatibleBodies` | все | ID корпусов базы или пака |
| `compatibleCalibers` | все | ID калибров базы или пака |
| `caliberId` | нет | для мода-калибра; должен поддерживаться совместимым корпусом |

У мода обязателен `desc`. Если корпус пака задаёт новый слот (например
`slots.grip`), мод может использовать `slotType: "grip"`.

### `body` — корпус

`params`:

| Параметр | По умолчанию | Примечание |
|---|---|---|
| `platform` | обязателен | `pistol` или `rifle` |
| `calibers` | обязателен | непустой список ID калибров базы или пака |
| `slots` | все слоты базы = 0 | `{ magazine, battery, mod, muzzle, scope, stock }`; можно добавить свой слот, например `grip: 1` |
| `rules` | см. ниже | `allowLoadedMagSwap=false`, `batteryHotSwap=false`, `fireModes=["Single"]` |
| `modifiers` | `{}` | те же ключи, что у мода |
| `weight` | обязателен | кг, `> 0`; синхронизируется с `Weight` скрипта |
| `branches` | все ветки базы | список известных веток (описательное поле корпуса) |

`rules.fireModes` — непустой список из `"Single"` и/или `"Auto"`. Число слотов —
целое `>= 0`. Новый слот становится доступен модам только если значение `> 0`.
`desc`, `icon`, `price`, `loot` — на верхнем уровне детали (кроме `desc`).
Корпус генерирует `PartType = IgstrelBody`, `MountOn` по платформе; вес
корпуса в данных и в скрипте одинаковый. Каждый новый калибр должен быть
поддержан хотя бы одним корпусом базы или пака.

### `battery` — АКБ

`params`:

- `capacityUnits` — обязательное целое `>= 1`, ёмкость в единицах (1 ед. = 100
  сотых; в Lua попадёт `capacityUnits * 100`);
- `weight` — обязательный вес в кг, `> 0`; равен `Weight` скрипта;
- `mountOn` — необязательный список платформ (`pistol`, `rifle`), по умолчанию
  все; превращается в `MountOn` скрипта.

Генерируются обе записи `IgstrelConfig.BATTERY_CAPACITIES` /
`BATTERY_ITEM_BY_CAPACITY`, скрипт `base:weaponpart` с
`PartType = IgstrelBattery`, `ItemName`, иконка. Ёмкость должна быть уникальной
среди базы и пака.

### `magazine` — отдельный магазин (отдельная сущность, не часть калибра)

Магазин — самостоятельный тип детали: в базе это реестр `IgstrelMagazineTypes`
(`ORDER`, `LIST`), у одного калибра может быть сколько угодно магазинов
разной ёмкости/веса/цены/иконки. Калибр магазин больше не содержит.

`params`:

| Поле | Описание |
|---|---|
| `caliberId` | обязательный ID калибра из базы или пака; в GUI — выпадающий список всех известных калибров |
| `capacity` | обязательное целое `> 0` — патронов |
| `weight` | обязательный базовый вес без патронов, кг, `> 0`; пишется в `baseWeight` и `Weight` скрипта |
| `mountOn` | необязательный список платформ `pistol`/`rifle`; по умолчанию — платформы корпусов, поддерживающих калибр магазина |

Верхнеуровневые `icon`, `price`, `loot` применяются к предмету магазина.
Генерируются: запись в `magazines.LIST/ORDER` (`id`, `itemType`,
`caliberId`, `capacity`, `baseWeight`), скрипт `base:weaponpart` с
`PartType = IgstrelMag` и `MountOn`, перевод `ItemName`, иконка, каталог/лут.
Теги `base:pistolmagazine` / `base:riflemagazine` выбираются по `mountOn`.
Каждый калибр в итоговом наборе (база + пак) обязан иметь хотя бы один
магазин: новый калибр без магазина в паке — ошибка `caliber_has_no_magazine`.

### `caliber` — новый калибр и его патроны

Калибр описывает только патрон; магазины — отдельные детали типа `magazine`.
Верхнеуровневые `icon`, `price`, `loot`, `desc` не поддерживаются. `name` —
отображаемое название калибра (RU/EN). Вложенный `params.magazine` больше не
поддерживается (ошибка `unknown_field`) — это ошибка старого формата.

`params`:

| Поле | Описание |
|---|---|
| `piercingN` | обязательное целое `>= 1` |
| `weightPerRound` | обязательный вес одного патрона, кг, `> 0` |
| `ammoPrefix` | необязателен; по умолчанию равен `id`. ID патрона = `IgstrelAmmo<ammoPrefix><AmmoTypeId>` |
| `ammo` | необязательные настройки патронов и переопределения по типам |

`ammo`:

| Поле | Описание |
|---|---|
| `name` | шаблон названия патронов, обязан содержать `{ammo}`; доступен также `{caliber}` |
| `icon` | иконка по умолчанию для патронов **базовых** типов |
| `price` | цена по умолчанию для всех генерируемых патронов калибра |
| `loot` | лут по умолчанию для всех генерируемых патронов калибра |
| `types.<AmmoTypeId>` | переопределения для конкретного типа: `name`, `icon`, `price`, `loot` |

Для калибра создаётся магазин и патроны **для каждого типа** из итогового
`IgstrelAmmo.ORDER` (4 базовых + новые `ammoType` этого пака), имена по
умолчанию — шаблон `Иглы игстрела ({caliber}, {ammo})` /
`Igstrel Needles ({caliber}, {ammo})`. Подстановки локализованы: `{caliber}` —
`name` калибра, `{ammo}` — название типа патрона.

Приоритет свойств генерируемого патрона:

- имя: `ammo.types[T].name` → `ammo.name` → `ammoType.params.nameTemplate` →
  шаблон по умолчанию;
- иконка: `ammo.types[T].icon` → (если `T` — новый тип из пака) иконка его
  `ammoType` → (для базовых типов) `ammo.icon` → заглушка;
- цена: `ammo.types[T].price` → `price` нового `ammoType` → `ammo.price` → нет
  записи в каталоге;
- лут: `ammo.types[T].loot` заменяет всё; иначе складываются `loot` нового
  `ammoType` и `ammo.loot`.

Калибр обязан поддерживаться хотя бы одним корпусом базы или пака (обычно —
новым корпусом из этого же пака) и иметь хотя бы один магазин пака (см.
`magazine`).

### `ammoType` — новый тип патрона

`name` — короткая подпись типа (RU/EN), попадает в `IG_UI` и в подстановку
`{ammo}`. Верхнеуровневые `icon`, `price`, `loot` применяются ко всем патронам
этого типа во всех калибрах. `params.nameTemplate` — необязательный шаблон имени
предмета, обязан содержать `{caliber}` (доступен и `{ammo}`). По умолчанию —
`Иглы игстрела ({caliber}, {ammo})` / `Igstrel Needles ({caliber}, {ammo})`.

Компилятор создаёт предметы `IgstrelAmmo<ammoPrefix><TypeId>` для **каждого**
калибра базы и пака и добавляет тип в `TYPES` и `ORDER`. Для базовых типов
патронов такое расширение не генерируется: их предметы уже существуют.

`params`:

| Поле | Описание |
|---|---|
| `nameTemplate` | необязательный шаблон имени `{ru,en}`, обязан содержать `{caliber}` |
| `extends` | необязательный ID базового или своего типа патрона — откуда наследовать эффекты |
| `effects` | разреженные переопределения эффектов (`damagePercent`, `pierceTargets`, `alwaysKnockdown`, `explosionRadius`, `explosionSound` и т.д.) |

Эффекты компилируются в `IgstrelPacks/<PackId>.lua`:
`ammo.TYPES[id] = { id, nameKey, extends?, effects? }` (ключи `effects` —
в порядке контракта, независимо от порядка в JSON; пустой объект не пишется).
Допустимые ключи, значения по умолчанию и диапазоны — `BASE_CONTRACT`
(`ammoEffectDefaults`/`ammoEffectRanges`, синхронизированы с
`IgstrelAmmo.EFFECT_DEFAULTS`/`EFFECT_RANGES` в базе). Итоговые значения типа
считаются как `EFFECT_DEFAULTS` → `extends` (родитель → …) → свои `effects`.
Ошибки: `unknown_ammo_effect`, `unknown_ammo_type_reference`, `extends_cycle`,
`invalid_type`/`invalid_value`.

В GUI у `ammoType` есть секция «Эффекты патрона» (открыта по умолчанию):
`extends` — выпадающий список базовых и своих типов (сам тип и его потомки
исключены, чтобы нельзя было создать цикл); остальные параметры — строками
(название + ключ): булевы — галочка (показывает **текущее** значение:
унаследованное или своё; изменение создаёт своё значение, возврат к
унаследованному убирает переопределение), числа и `explosionSound` — поле
ввода (пусто = наследовать, placeholder = унаследованное значение; диапазон и
целочисленность проверяются сразу и дополнительно сервером). Строки с
переопределением подсвечиваются, в заголовке секции — сводка вида
`от Explosive · своих: 2` / `по умолчанию`. Ошибки сервера
(`params.extends`, `params.effects.<key>`) подсвечивают точное поле и секцию.

## `icon`, `price`, `loot`

Поле `icon` необязательно (у `mod`, `body`, `battery`, `magazine`, `ammoType`):

- нет или `null` — детерминированная заглушка 32×32 (цвет по типу детали +
  1–3 буквы из ID); имя иконки в скрипте — `id` предмета. У `ammoType`
  заглушка создаётся для каждого порождённого предмета-патрона;
- `{ "file": "icons/coil_balanced.png" }` — путь относительно папки
  `pack.json`; PNG копируется в `common/media/textures/Item_<id>.png`;
  размер не 32×32 — предупреждение, не ошибка;
- `{ "reuse": "IgstrelModMuzzle" }` — имя иконки базы или иконки, которую
  генерирует другая деталь пака; файл не создаётся.

Пути с `..`, абсолютные пути, отсутствующий или битый PNG — ошибки.

`price` (число `> 0`) добавляет предмет в `IgstrelEconomy.CATALOG`; категория
выводится из типа: `mod` (или `attachment` для `slotType != "mod"`), `body`,
`battery`, `magazine`, `ammo`. У `caliber` цены задаются для магазина (в его
детали `magazine`) и для патронов (`params.ammo.price` / `types`).

`loot` — массив `{ "container": "<имя ProceduralDistributions>", "weight": число > 0 }`.
Неизвестный контейнер — предупреждение, повтор контейнера в одном списке —
ошибка. Если лут есть хотя бы у одного предмета, создаётся
`42.23/media/lua/server/Items/<PackId>_Distributions.lua`; иначе файла нет.

## Переводы

Генератор сам создаёт ключи:

- `ItemName`: `NizshiyIgstrel.<id>` для каждого физического предмета (моды,
  корпуса, АКБ, магазины, патроны); общих UI-ключей у `magazine` нет — имя
  предмета берётся из `ItemName`;
- `IG_UI`:
  - `mod`: `IGUI_IgstrelPack_<PackId>_<id>_Name` и `..._Desc`;
  - `body`: `IGUI_IgstrelPack_<PackId>_<id>_Name`;
  - `caliber`: `IGUI_IgstrelPack_<PackId>_Caliber_<id>`;
  - `ammoType`: `IGUI_IgstrelPack_<PackId>_Ammo_<id>`;
  - ветка использует существующий ключ базы (`IGUI_Igstrel_Branch_Coil` и т.п.).

`%` в тексте пишите как обычно (`−5%`): генератор запишет `%%` для `getText`.
Уже удвоенный `%%` сохраняется как есть. Файлы лежат в `Translate/RU/` и
`Translate/EN/` пака под стандартными именами `ItemName.json` и `IG_UI.json`
(другие имена PZ не загружает) и содержат только ключи пака.

## Что генерируется

Для пака с одним модом — 10 файлов; полный пример `rifle-kit` — 15.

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
42.23/media/lua/server/Items/<PackId>_Distributions.lua   (если задан loot)
common/media/textures/Item_<id>.png                       (для не-reuse иконок)
```

`mod.info` и `poster.png` лежат внутри `42.23/` — так же, как у базового мода
Build 42. `pack.manifest.json` — служебный: версия генератора, `packId` и
список файлов с `sha256`/`size`; сам манифест в список не входит.

## Пересборка, `--dry-run` и манифест

При компиляции в папку мода планируются операции `added`, `changed`,
`unchanged` и `removed`:

- файлы из прошлого `pack.manifest.json`, которых нет в новой сборке,
  удаляются, только если их содержимое всё ещё совпадает с хэшем из манифеста;
  опустевшие после этого папки вычищаются до корня мода;
- файл из манифеста, изменённый вручную, **не удаляется** — выводится
  предупреждение `stale_file_modified`, новый манифест его уже не содержит;
- файлы, которых нет в манифесте, не читаются для удаления и не трогаются
  никогда; путь с `..`, абсолютный путь или ссылка не допускаются;
- изменённые файлы пишутся через временный файл в той же папке и `rename`;
  новый манифест записывается последним, после удаления устаревших файлов;
- битый/несовместимый манифест (`manifest_invalid`) или манифест другого пака
  (`manifest_pack_mismatch`) останавливают сборку без записи файлов. Если
  манифеста нет (первая сборка), устаревшие файлы не удаляются — только
  перезаписываются/добавляются нужные.

`--dry-run` показывает тот же план без единой записи: `+ путь` (добавить),
`~ путь` (изменить), `- путь` (удалить), итоговую строку и не создаёт папку
вывода, если её не было. В `--json` для `compile` доступны поля `dryRun`,
`fileCount`, числовые `added`, `changed`, `unchanged`, `removed`, а также
`files.added`, `files.changed`, `files.unchanged`, `files.removed`.

## `--base`: сверка с фактической базой

`--base <dir>` принимает папку `Contents/mods/NizshiyIgstrel` (также можно
передать корень Workshop-репозитория или `Contents/mods`). Инструмент читает
`IgstrelMods/Bodies/Calibers/Ammo.lua`, `IgstrelConfig.lua`,
`IgstrelEconomy.lua`, `igstrel_items.txt` и список `Item_*.png` и добавляет к
проверке коллизий реальные ID сущностей и типов предметов, имена иконок,
ёмкости АКБ и записи каталога. Это ловит, например, новый предмет или
занятую ёмкость, появившиеся в базе после обновления снимка.

Смысловые ссылки, ветки, слоты, шаблоны и генерация по-прежнему опираются на
снимок контракта [`src/core/base-contract.js`](src/core/base-contract.js):
при изменении этих данных в базе снимок нужно обновить. Финальная проверка —
`IgstrelContent.validate` в игре.

## Тесты

```powershell
cd tools\igstrel-pack
node --test
```

100 Node-тестов покрывают все шесть типов (включая отдельный `magazine`), валидацию и негативные случаи,
эмиттеры, манифест, детерминизм, PNG-заглушки, иконки, CLI, пересборку со
stale-файлами, `--dry-run`, защиту чужих/изменённых файлов, `--base`,
UI-сервер (`ui`: API pack/validate/compile/files/icons/placeholder, dry-run и
сборка в папку, защита путей; проекты — `/api/projects`, `create`, `open`,
`/api/icon-copy`), операции форм (`test/model-ops.test.js`: калибры, слоты,
правила/режимы огня, модификаторы, ветки, разрешения, префиксы ID,
`renameItemId`, `referenceChoices`, списки ссылок) и API проектов
(`test/projects.test.js`).
Сгенерированные
`IgstrelPackCoils.lua` и `IgstrelPackRifleD.lua` дополнительно проверены
офлайн-загрузчиком базы на Kahlua из `projectzomboid.jar`
(см. [`test/lua/README.md`](test/lua/README.md)): `apply()` применяет пак,
`IgstrelContent.validate()` возвращает 0 ошибок и 0 предупреждений, а
сгенерированный файл лута исполняется с подставным `ProceduralDistributions`.
В игре приёмочный пак проверен (SP; см. `docs/PACK_COMPILER_STEPS.md`, шаг 5).
