# План: компилятор мод-паков из конфига (для v2)

Статус: **черновик архитектуры (25.12.2026), код ещё не начат.** Целевая модель данных — v2
([`SLOT_SYSTEM_PLAN.md`](SLOT_SYSTEM_PLAN.md)): корпус-слоты, физические предметы модов/навесного,
магазины с ёмкостью/весом, `rules`/`modifiers`/`grants`, `fireModes`.
Текущая ветка v1 остаётся как есть; инструмент делается под новую ветку (`feature/flexible-slots`).

> **Актуальный рабочий план:** [`PACK_COMPILER_STEPS.md`](PACK_COMPILER_STEPS.md) — сверка
> черновика с фактическим кодом v2, уточнённый контракт `IgstrelPacks` и порядок шагов.
> Раздел 10 ниже — исторические открытые вопросы; решения по ним зафиксированы в новом файле.

## 0. Решения (зафиксированы 25.12.2026)

| Вопрос | Решение |
|---|---|
| Куда компилировать | **Отдельный мод-пак** (`Contents/mods/<PackId>/...`), зависящий от `NizshiyIgstrel`. Файлы базового мода не перезаписываются. |
| Что генерируем | **Только новый контент.** Старые моды/калибры/корпуса/патроны не трогаем и в конфиг не переносим. |
| Язык/стек | **Node.js**, ядро — чистые ESM-модули (JS + JSDoc-типы, без сборки и без тяжёлых зависимостей), чтобы потом встроить в более крупную тулзу/GUI. |
| Этапы | `core` → `CLI` → `GUI`. |
| Схема данных | Сразу целимся в **v2** (слоты, `rules`, `modifiers`, `grants`, магазины с ёмкостью/весом). |
| Иконки | Если файл не выбран через файл-пикер — генерируется **заглушка** 32×32 PNG (цвет по типу детали + буквы из ID). |

Не-цели инструмента:
- не генерирует игровую логику (`IgstrelInstall`/`IgstrelShoot`/UI и т.п.) — новая механика по-прежнему пишется руками в базе;
- не мигрирует и не пересобирает существующий контент базы;
- не заменяет проверку в игре: `contentCheck` и ручной чек-лист остаются.

## 1. Общая архитектура

```
pack.json + библиотека иконок
        │
        ▼
  core (чистые функции, без fs)
    loadPack → validate → compilePack
        │  возвращает виртуальную карту файлов: path → string | Buffer
        ▼
  адаптеры записи: CLI (fs) / будущий GUI (preview, diff, export)
```

- `core` не знает про файловую систему и ОС: принимает распарсенный конфиг и ассеты (буферы/пути), возвращает список файлов + диагностику.
- Это даёт бесплатно `--dry-run`, diff, тесты на снапшотах и превью в будущем GUI без переписывания.
- Внешние зависимости минимальны: PNG-заглушки кодируются встроенным `zlib` (без `pngjs`/`canvas`); JSON-схема валидируется своим кодом; CLI — на `node:util.parseArgs`.

## 2. Контракт пака (как пак видит база)

Пак — обычный PZ-мод B42, зависящий от базового. Его содержимое:

```
Contents/mods/<PackId>/
  mod.info                          id=<PackId>, require=NizshiyIgstrel
  poster.png                        (генерируется заглушкой, если не задан)
  42.23/media/scripts/<PackId>_items.txt
  42.23/media/lua/shared/IgstrelPacks/<PackId>.lua      ← регистрация данных для базы
  42.23/media/lua/shared/Translate/RU/ItemName.json
  42.23/media/lua/shared/Translate/EN/ItemName.json
  42.23/media/lua/shared/Translate/RU/IG_UI.json
  42.23/media/lua/shared/Translate/EN/IG_UI.json
  common/media/textures/Item_<Icon>.png                  (выбранные или заглушки)
  pack.manifest.json                                     (служебный, не для игры)
```

### 2.1. Загрузчик в базе (единственная правка базы)

Добавляется один новый модуль `shared/Igstrel/IgstrelPacks.lua` и вызов слияния на старте
(до `IgstrelContent.validate`). Сгенерированный файл пака только регистрирует данные:

```lua
IgstrelPacks = IgstrelPacks or {}
IgstrelPacks["<PackId>"] = {
    protocolVersion = 2,
    mods = {
        ORDER = { "IgstrelModCoilBalanced", ... },      -- порядок для UI
        LIST = {
            IgstrelModCoilBalanced = { ... },           -- поля v2
        },
    },
    bodies = { LIST = { ... } },
    calibers = { LIST = { ... }, MAG_TO_CALIBER = { ... } },
    magazines = { LIST = { ... } },
    ammo = { TYPES = { ... }, ORDER = { ... }, WEIGHT_PER_ROUND = { ... } },
    batteries = { CAPACITIES = { ... }, ITEM_BY_CAPACITY = { ... } },
    economy = { CATALOG = { { itemType = "...", price = 80, category = "mod" } } },
    loot = { ... },   -- либо отдельный <PackId>_Distributions.lua, решить при реализации
}
```

- Регистрация через глобальную таблицу не зависит от порядка загрузки Lua-файлов между модами: пак только кладёт данные, база забирает их сама.
- `IgstrelPacks.apply()` (вызывается базой до валидации/первого использования) мержит паки в `IgstrelMods.LIST/ORDER`, `IgstrelBodies.LIST`, `IgstrelCalibers.LIST/MAG_TO_CALIBER`, `IgstrelAmmo.TYPES/ORDER/WEIGHT_PER_ROUND`, `IgstrelConfig.BATTERY_*`, `IgstrelEconomy.CATALOG`.
- `IgstrelContent.validate` после слияния автоматически проверяет и пак (те же правила, что для базы).
- При коллизии ID с базой или другим паком — ошибка в логе, запись пака не применяется (детерминированно, по имени пака).
- Пустой/несовместимый `protocolVersion` — предупреждение и пропуск.

### 2.2. Что PZ подхватывает сам

- Скрипты предметов — из `<PackId>_items.txt` (отдельный файл, базу не трогаем).
- Иконки — из `common/media/textures/` пака (PZ грузит текстуры всех включённых модов); имена `Item_<Icon>.png` должны быть уникальны в рамках всех модов.
- Переводы — только стандартные имена `ItemName.json` / `IG_UI.json` в `Translate/<lang>/` своего пака: `Translator` в PZ читает строго фиксированный список имён файлов из папки каждого мода (другие имена игнорируются), а папки у модов разные, поэтому ключи пака и базы объединяются без перезаписи. В пак попадают только его ключи.
- `%` в переводах — генератор сам экранирует литеральный `%` в `%%`.

### 2.3. Правила ID и имён

- Пак не имеет своего префикса типов: предметы пака живут в общем типе `NizshiyIgstrel.<Id>` (как требует база), поэтому ID должны быть глобально уникальны.
- Компилятор проверяет уникальность внутри пака; коллизии с базой ловятся:
  - офлайн — опционально, если передан `--base <путь к Contents/mods/NizshiyIgstrel>` (читать таблицы базы);
  - в игре — загрузчиком `IgstrelPacks.apply()` (обязательная проверка).
- Соглашения ID — как в `CONTENT_GUIDE.md`: `A-Za-z0-9_.-`, без пробелов/кириллицы; ID мода `IgstrelMod...`, корпуса `IgstrelBody...`, магазина `IgstrelMag...`, патрона `IgstrelAmmo<ammoPrefix><Type>`, АКБ `IgstrelBattery<...>`.

## 3. Конфиг пака (`pack.json`)

Один файл на пак + отдельная папка/библиотека иконок. Формат — JSON (UTF-8), `schemaVersion: 2`.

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
  "items": [
    {
      "type": "mod",
      "id": "IgstrelModCoilBalanced",
      "name": { "ru": "Мод игстрела: балансир контура", "en": "Igstrel Mod: Balanced Coil" },
      "desc": { "ru": "Контур: C −5%%. Нужна отвёртка.", "en": "Coil: C -5%%." },
      "params": {
        "branch": "coil",
        "slotType": "mod",
        "modifiers": { "energyPercent": -5 },
        "hotSwap": true,
        "fieldTool": "screwdriver",
        "requiresAll": ["IgstrelModCoilEfficient"],
        "conflicts": ["IgstrelModCoilOverdrive"],
        "stationPrice": 80,
        "weight": 0.15
      },
      "icon": { "file": "icons/coil_balanced.png" },
      "price": 80,
      "loot": [{ "container": "GunStoreRifles", "weight": 1 }]
    },
    {
      "type": "battery",
      "id": "IgstrelBattery60",
      "name": { "ru": "АКБ игстрела (60 ед.)", "en": "Igstrel Battery (60)" },
      "params": { "capacityUnits": 60, "weight": 0.6 },
      "icon": null
    }
  ]
}
```

Правила:
- Обязательны: `schemaVersion`, `pack.id`, `pack.name`, у детали — `type`, `id`, `name.ru`/`name.en` (EN можно опустить — с предупреждением и фолбэком на RU? нет: для v2 требуем оба, см. валидацию).
- `desc` — для модов/корпусов/калибров и т.п., где есть `descriptionKey`/UI-текст; для простых предметов (АКБ/патрон/магазин) не нужен.
- `params` — поля данных v2 **без служебных** (`id`, `nameKey`, `descriptionKey`, `itemType`), которые генератор выводит из `id` по соглашениям. Если нужно переопределить (например, `itemType` или `branchKey`) — можно указать явно.
- `icon`:
  - `{ "file": "..." }` — путь к PNG (относительно `pack.json` или папки иконок);
  - `{ "reuse": "IgstrelBattery" }` — переиспользовать существующую иконку по имени (без копирования файла; иконка должна быть у базы или у пака);
  - `null` / отсутствует — сгенерировать заглушку.
- `price` / `loot` — необязательные сахарные поля: генератор сам добавляет запись в `economy.CATALOG` и лут. Для деталей, состоящих из нескольких предметов (калибр → магазин + 4×2 патронов), задаются на уровне вложенных предметов или списком.
- `weight` — вес предмета в скрипте; для корпуса — также в `params.weight` (данные v2), генератор синхронизирует оба.

## 4. Типы деталей и что генерируется (v2)

| `type` | Артефакты |
|---|---|
| `mod` | запись `mods.LIST` + ID в `mods.ORDER`; скрипт предмета мода; `ItemName` (полный тип); `IG_UI` name/desc; иконка; опц. каталог/лут |
| `body` | запись `bodies.LIST` (`platform`, `calibers`, `slots`, `rules`, `modifiers`, `weight`); скрипт корпуса (`base:weaponpart`, `PartType=IgstrelBody`, `MountOn`); переводы; иконка; опц. каталог/лут |
| `caliber` | запись `calibers.LIST` (`piercingN`, `magazineType`, `ammoPrefix`; без `capacity` — она у магазина); `MAG_TO_CALIBER`; связанный `magazine` (если не задан явно — генерируется по соглашению); патроны для всех типов из `ammo.ORDER` (или только из `params.ammoTypes`); переводы; иконки |
| `magazine` | запись `magazines.LIST` (v2: `capacity`, `weight`, `caliberId`); скрипт (`base:weaponpart`, `PartType=IgstrelMag`, `MountOn`); `MAG_TO_CALIBER`; переводы; иконка |
| `ammoType` | запись `ammo.TYPES` + `ORDER` (`nameKey`, `weightPerRound`); перевод `IGUI_Igstrel_Ammo_<Type>`; при наличии калибров — генерация/валидация предметов `IgstrelAmmo<ammoPrefix><Type>` |
| `battery` | скрипт (`base:weaponpart`, `PartType=IgstrelBattery`); `batteries.CAPACITIES` + `ITEM_BY_CAPACITY`; `ItemName`; иконка; опц. каталог/лут |
| `platform` / `weapon` | (позже/сложнее) запись `PLATFORMS` + `WEAPON_TO_PLATFORM`, скрипт оружия. В первой версии не обязателен |

Шаблоны скриптов/полей — из `docs/templates/`, обновлённые под v2 (`CONTENT_GUIDE.md` v2).
Дефолты по типу (чтобы конфиг был коротким):
- `mod`: `slotType = "mod"`, `branchKey` по `branch`, `requiresAll/requiresAny/conflicts = {}`, `hotSwap = false`, `fieldTool = "none"`, `platforms/compatibleBodies/compatibleCalibers = nil` (все), `modifiers = {}`, `grants = {}`, `stationPrice = 0`.
- `body`: `slots` с нулями по известным типам (`magazine`, `battery`, `mod`, `muzzle`, `scope`, `stock`), `rules = { allowLoadedMagSwap = false, batteryHotSwap = false, fireModes = { "Single" } }`, `modifiers = {}`.
- `battery`: `PartType = IgstrelBattery`, `MountOn` — все стволы платформ (или явно из `params.mountOn`), `capacityUnits` кратно 1 ед. (=100 сотых).
- `magazine`: `PartType = IgstrelMag`, `MountOn` из платформы калибра/явно.
- UI-строки: генератор сам формирует `nameKey`/`descriptionKey` по ID (`IGUI_Igstrel_Mod_<Short>` и т.п.) и кладёт значения в `IG_UI.json`; `ItemName` — ключ ровно `NizshiyIgstrel.<Id>`.

## 5. Валидация (офлайн)

Повторяет и дополняет `IgstrelContent.validate` v2; ошибки блокируют сборку, предупреждения — нет:
- схема `pack.json` (типы полей, допустимые значения, неизвестные поля — ошибка/предупреждение);
- уникальность ID внутри пака и (при `--base`) против базы; формат ID;
- ссылки: `requiresAll`/`requiresAny`/`conflicts` → существуют (в паке, базе или явно разрешены как внешние); `compatibleBodies`/`compatibleCalibers`/`caliberId`/`caliberId` магазина; `platforms`;
- моды: `branch`/`branchKey`, `slotType` из известных, `modifiers` — только известные ключи с числовыми значениями, `grants` — известные флаги, `caliberId` поддерживается хотя бы одним совместимым корпусом, `exclusiveGroup` не конфликтует с группой другого мода-исключения без `conflicts`;
- корпуса: `platform`, `calibers` существуют, `slots` — неотрицательные целые, `rules.fireModes` ⊆ `{"Single","Auto"}`, `modifiers` валидны; `weight > 0`;
- калибры/магазины/патроны: связка `ammoPrefix`/`magazineType`/`MAG_TO_CALIBER`, наличие всех ожидаемых предметов, `capacity` целое > 0, `weightPerRound >= 0`;
- АКБ: `capacity` кратно 100 (иначе предупреждение, как в базе), `BATTERY_ITEM_BY_CAPACITY` без коллизий;
- переводы: оба языка для `name`/`desc`, непустые строки, `%` нормализуется в `%%`; отсутствие дублей ключей;
- иконки: файл существует/читается, PNG 32×32 (если не 32×32 — предупреждение), либо заглушка;
- экономика/лут: положительная цена, известные контейнеры (список из базы/`params`), уникальность записей каталога.

Формат диагностики: `{ severity: "error"|"warning", code, path, message }` — чтобы CLI/GUI показывали, где именно в `pack.json` проблема.

## 6. Иконки и заглушки

- Выбранный файл: проверка PNG/размера, копирование в `common/media/textures/Item_<Icon>.png`.
- Заглушка (32×32 RGBA PNG, генерируется через `node:zlib`):
  - фон — цвет по типу детали (mod/body/caliber/ammo/battery/magazine — фиксированная палитра);
  - поверх — 1–3 символа из ID (встроенный мини-шрифт 5×7) либо простая пиктограмма типа;
  - детерминированно от `id` (одинаковый ID → одинаковый файл).
- Библиотека иконок — папка `assets/icons/` (или указывается в конфиге); в будущем GUI — файл-пикер и превью 32×32/увеличенное.

## 7. Детерминизм, манифест, пересборка

- Генерация детерминированная: стабильный порядок записей (порядок из конфига / сортировка ключей JSON), одинаковые переводы/скрипты байт-в-байт.
- `pack.manifest.json` хранит список сгенерированных файлов и версию генератора.
- Пересборка в ту же папку: файлы из прошлого манифеста, которых нет в новой сборке, удаляются (только внутри папки пака и только помеченные манифестом); чужие файлы не трогаются.
- `--dry-run` показывает список файлов/изменений (добавлено/изменено/удалено) без записи.

## 8. Структура инструмента в репозитории

```
tools/igstrel-pack/
  package.json            type=module, bin: igstrel-pack, скрипты test
  src/
    core/
      schema.js           типы деталей, дефолты, валидация pack.json
      pack.js             сборка модели v2 + проверка ссылок
      compile.js          compilePack(pack, assets) → { files, issues }
      diagnostics.js
    emitters/
      lua-data.js         mods/bodies/calibers/magazines/ammo/batteries/economy
      item-scripts.js     <PackId>_items.txt
      translations.js     ItemName/IG_UI RU/EN
      mod-info.js         mod.info + poster
      manifest.js
      index.js            реестр: type → эмиттеры
    icons/
      png.js              RGBA → PNG (zlib), чтение/проверка PNG
      placeholder.js      генератор заглушек
    cli/
      index.js            compile / validate / list-types / --dry-run / --base / --out
  assets/icons/           библиотека пользовательских иконок (пустая на старте)
  test/                   юнит-тесты и снапшоты на фикстурах
```

Контракт ядра (черновой):
```js
compilePack(packJson, {
  assetsDir,          // откуда читать иконки (в core передаётся как resolver/буферы)
  baseIds,            // опционально: известные ID базы для проверки коллизий
}) → {
  files: [{ path, contents: string | Uint8Array }],
  issues: [{ severity, code, path, message }],
  manifest,
}
```
CLI:
```
igstrel-pack compile <pack.json> --out <dir> [--dry-run] [--base <dir>] [--json]
igstrel-pack validate <pack.json> [--base <dir>]
```

## 9. Этапы

1. **Контракт** — этот документ + финализация имён/структуры `IgstrelPacks` v2 вместе с базой.
2. **Ядро** — схема типов, дефолты, валидация, эмиттеры Lua/скриптов/переводов/mod.info, заглушки-иконки, тесты.
3. **CLI** — `compile`/`validate`/`--dry-run`/`--base`, манифест и чистка.
4. **Интеграция в базу (ветка v2)** — `IgstrelPacks.lua` + вызов `apply()` до `contentCheck`; проверка собранного пака в игре (иконка, переводы, `contentCheck`, установка/торговля/лут).
5. **GUI** — локальная веб-морда поверх ядра: выбор типа → параметры → иконка (файл-пикер/заглушка) → превью файлов → «Собрать» в выбранную папку.

## 10. Открытые вопросы (на потом)

- Точные имена полей v2 в `IgstrelPacks` (`magazines.LIST`, `ammo.WEIGHT_PER_ROUND` и т.п.) — зафиксировать вместе с реализацией v2 в базе.
- Формат `loot` в паке: через реестр или отдельный `<PackId>_Distributions.lua` (по образцу базы).
- Нужен ли `type: "platform"`/`"weapon"` в первой версии (скорее нет).
- Как быть с зависимостями пака от другого пака (сейчас — только от базы; при необходимости добавить `pack.requires` и порядок применения).
- Нужен ли автоматический поиск `baseIds` из репозитория по умолчанию (если `--base` не передан).
