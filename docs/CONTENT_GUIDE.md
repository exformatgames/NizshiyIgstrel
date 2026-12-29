# Инструкция: как добавлять контент (моды, магазины, АКБ, корпуса, калибры, оружие)

Практическое руководство по добавлению навесного оборудования и предметов в мод «Низший: Игстрел».
Все данные лежат в `Contents/mods/NizshiyIgstrel/42.23/` и `common/`, логика — в Lua-модулях `shared/Igstrel/`.
Правила игры — в [`IGSTREL_RULES.md`](IGSTREL_RULES.md), общая техника — в [`MODIFICATIONS.md`](MODIFICATIONS.md).
Готовые заготовки для копирования — в [`templates/`](templates/README.md) (`mod_entry.lua`, `caliber_entry.lua`, `body_entry.lua`, `item_scripts.txt`, `translations.txt`).
Автопроверка контента — debug-пункт «Igstrel: проверить контент» на оружии или строки `[Igstrel] contentCheck ...` в `console.txt` при загрузке (см. §9.1).

## 0. Общие правила и где что лежит

| Что | Где | Формат |
|---|---|---|
| Предметы (скрипты) | `42.23/media/scripts/igstrel_items.txt` | `module NizshiyIgstrel { ... }` |
| Иконки | `common/media/textures/Item_<Icon>.png` | 32×32 PNG (ARGB) |
| Названия предметов | `42.23/media/lua/shared/Translate/RU/ItemName.json` и `EN/ItemName.json` | ключ = полный тип `NizshiyIgstrel.<ItemId>` |
| UI/строки/причины | `42.23/media/lua/shared/Translate/RU/IG_UI.json` и `EN/IG_UI.json` | ключи `IGUI_Igstrel_...` |
| Дерево модов | `42.23/media/lua/shared/Igstrel/IgstrelMods.lua` | `IgstrelMods.ORDER` + `IgstrelMods.LIST` |
| Калибры | `42.23/media/lua/shared/Igstrel/IgstrelCalibers.lua` | `IgstrelCalibers.LIST` (патрон: `piercingN`, `weightPerRound`, `ammoPrefix`) |
| Магазины | `42.23/media/lua/shared/Igstrel/IgstrelMagazineTypes.lua` | `IgstrelMagazineTypes.ORDER` + `LIST` (`itemType`, `caliberId`, `capacity`, `baseWeight`) |
| Типы патронов | `42.23/media/lua/shared/Igstrel/IgstrelAmmo.lua` | `TYPES`, `ORDER`, `getItemType` (схема ID) |
| Ванильный `AmmoType` на калибр | `42.23/media/registries.lua`, `42.23/media/scripts/igstrel_physics.txt` | `AmmoType.register("nizshiyigstrel:bullets_<snake>", "NizshiyIgstrel.IgstrelAmmo<Prefix>Simple")`, `physicsHitReaction` с тем же id |
| Корпуса (слоты/правила/модификаторы/вес) | `42.23/media/lua/shared/Igstrel/IgstrelBodies.lua` | `IgstrelBodies.LIST` |
| Платформы/оружие/АКБ | `42.23/media/lua/shared/Igstrel/IgstrelConfig.lua` | `PLATFORMS`, `WEAPON_TO_PLATFORM`, `BATTERY_CAPACITIES`, `PART_TYPE_*` |
| Цены и каталог станции | `42.23/media/lua/shared/Igstrel/IgstrelEconomy.lua` | `CATALOG`, константы цен, `PRICE_PER_CONDITION`, `getRepairCost` |
| Лут | `42.23/media/lua/server/Items/NizshiyIgstrel_Distributions.lua` | вызовы `addEntries`/`addItem` |
| Логика установки модов | `42.23/media/lua/shared/Igstrel/IgstrelInstall.lua` | обычно менять не нужно |
| Статы/вес/режим огня | `42.23/media/lua/shared/Igstrel/IgstrelStats.lua` | `PARAMS`, `MODIFIER_KEYS`, предпросмотр |
| Энергия/`C` | `42.23/media/lua/shared/Igstrel/IgstrelEnergy.lua` | `energyPercent`, `energyFlat`, источники по слотам корпуса |
| Выстрел | `42.23/media/lua/shared/Igstrel/IgstrelShoot.lua` | расход патрона/энергии |
| Окна (моды/станция) | `42.23/media/lua/client/Igstrel/IgstrelModsUI.lua`, `IgstrelStationUI.lua` | список модов строится из `IgstrelMods.ORDER` автоматически |

Соглашения:
- **ID предметов:** `A-Za-z0-9` и `_ - .`, без пробелов и кириллицы; полный тип — `NizshiyIgstrel.<Id>`. Имя файла иконки — `Item_<Icon>.png`, где `Icon` из скрипта.
- **Названия** не пишем в скрипт как единственный источник: для всех предметов добавляем ключи в `ItemName.json` (RU и EN) — игра покажет перевод по полному типу.
- **Строки UI** — только через `getText("IGUI_Igstrel_...")`; добавляем ключ в оба `IG_UI.json`.
- **Цифры баланса** (цены, `C`, шансы) держим в данных (`IgstrelEconomy`, `IgstrelMods`, `IgstrelConfig`), а не в коде логики.
- После любых правок JSON должен оставаться валидным (UTF-8, без висячих запятых), а игра — загружаться без ошибок в `console.txt`.

Быстрый чек-лист для нового предмета:
1. `item <Id> { ... }` в `igstrel_items.txt`.
2. `Item_<Icon>.png` 32×32 в `common/media/textures/`.
3. Ключи `NizshiyIgstrel.<Id>` в `RU/ItemName.json` и `EN/ItemName.json`.
4. Если предмет продаётся/покупается — запись в `IgstrelEconomy.CATALOG`.
5. Если должен падать в луте — запись в `NizshiyIgstrel_Distributions.lua`.
6. Проверить в игре: debug-спавн, иконка, перевод, работа механики; лог `console.txt` без ошибок.

---

## 1. Моды и навесное (`IgstrelMods.lua`)

Моды и навесное — **физические предметы**: установка изымает предмет мода из инвентаря, снятие/смена корпуса возвращает предмет в инвентарь. Установленные моды хранятся в `state.mods[modId] = true`; тип слота берётся из описания мода.

### 1.1. Как устроена запись

Мод — запись в `IgstrelMods.LIST` + ID в `IgstrelMods.ORDER` (порядок в окне модов). Поля:

| Поле | Назначение |
|---|---|
| `id` | ID мода (совпадает с ключом в `LIST`, префикс `IgstrelMod...`) |
| `nameKey` | ключ названия в `IG_UI.json` (`IGUI_Igstrel_Mod_...`) |
| `descriptionKey` | ключ описания для окна модов (`IGUI_Igstrel_ModDesc_...`) |
| `itemType` | полный тип физического предмета мода (скрипт, иконка, `ItemName.json`); установка требует предмет в инвентаре |
| `slotType` | тип слота: `"mod"` (универсальный, по умолчанию), `"muzzle"`, `"scope"`, `"stock"` и т.п.; лимит = `body.slots[slotType]` |
| `weight` | вес (кг) для формулы веса оружия; совпадает с `Weight` скрипта предмета |
| `branch`, `branchKey` | ветка (`emitter`, `coil`, `power`, `stabilizer`, `caliber`, `muzzle`, `scope`, `stock`) и ключ её названия (`IGUI_Igstrel_Branch_...`) |
| `requiresAll` | список ID модов, которые должны быть установлены |
| `requiresAny` | список ID, хотя бы один из которых должен быть установлен (`{}` — не используется) |
| `conflicts` | список ID несовместимых модов |
| `exclusiveGroup` | строка: одновременно можно иметь только один мод этой группы (например, `"emitter"`, `"caliber"`) |
| `platforms` | `nil` = все; иначе список платформ, например `{ "rifle" }` |
| `compatibleBodies` | `nil` = все корпуса; иначе список ID корпусов (`{ "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" }`) |
| `compatibleCalibers` | `nil` = все калибры; иначе список ID калибров |
| `hotSwap` | `true` — можно ставить/снимать в поле; `false` — только станция/электрика |
| `fieldTool` | `"none"` или `"screwdriver"` (в поле нужна не сломанная отвёртка) |
| `modifiers` | таблица модификаторов параметров оружия (проценты со знаком, аддитивно; плоские — отдельные ключи): `damagePercent`, `recoilDelayPercent`, `aimingTimePercent`, `magSwapSpeedPercent`, `energyPercent`/`energyFlat`, `durabilityPercent`, `wearPercent`, `weightPercent`/`weightFlat`, `noisePercent`, `rangePercent`, `hitChancePercent`, `spreadPercent`, `critChancePercent`, `critDamagePercent`, `knockdownPercent` |
| `grants` | таблица разрешений; сейчас `batteryHotSwap = true` (замена АКБ в бою, как у `IgstrelModBatteryHotSwap`) |
| `caliberId` | для модов ветки калибров: калибр, на который переводится винтовка; при установке/снятии `IgstrelInstall.applyCaliber` меняет `state.caliberId` и возвращает магазины старого калибра в инвентарь |
| `stationPrice` | цена установки на станции в кредитах; если `0` — берётся `IgstrelEconomy.MOD_INSTALL_PRICE` |

Что работает **автоматически** из этих полей (без правки логики):
- проверки зависимостей/конфликтов/корпусов/калибров/платформ в `canInstall`/`canRemove`;
- проверка наличия физического предмета мода в инвентаре (`missing_item`) и изъятие/возврат предмета;
- лимиты слотов по типам из корпуса (`slot_full`), группировка и счётчики слотов в окне модов;
- режимы `station` (на станции или в debug), `field` (`hotSwap` + отвёртка), `electrical` (`Perks.Electricity >= 5`);
- блокировка снятия, если от мода зависят другие установленные моды;
- пересчёт статов (`IgstrelStats`), `C`, веса и предпросмотр `было -> станет` в окне модов;
- источники энергии и расход в `IgstrelEnergy` по слотам АКБ корпуса;
- ветка калибров (`caliberId`), совместимость с корпусами, возврат старых магазинов;
- установка/снятие на станции за кредиты и в поле (тайм-действие `ISIgstrelModAction`);
- строка мода в окне модов, его статус/причина, зависимости/конфликты и эффекты в предпросмотре.

Эффекты патронов (застревание/урон/поджог/пробитие) по-прежнему не подключены к выстрелу — если нужны, логика добавляется в `IgstrelShoot`/`IgstrelHooks` (`OnWeaponHitCharacter`).

### 1.2. Пример: новый мод «Балансир контура» (−5% к `C`, ставится в поле с отвёрткой)

1) `IgstrelMods.lua`:
```lua
-- в ORDER (в нужное место списка):
"IgstrelModCoilBalanced",

-- в LIST:
IgstrelModCoilBalanced = {
    id = "IgstrelModCoilBalanced",
    nameKey = "IGUI_Igstrel_Mod_CoilBalanced",
    descriptionKey = "IGUI_Igstrel_ModDesc_CoilBalanced",
    itemType = "NizshiyIgstrel.IgstrelModCoilBalanced",
    slotType = "mod",
    weight = 0.15,
    branch = "coil",
    branchKey = "IGUI_Igstrel_Branch_Coil",
    requiresAll = { "IgstrelModCoilEfficient" },
    requiresAny = {},
    conflicts = { "IgstrelModCoilOverdrive" },
    exclusiveGroup = "coilTune",
    hotSwap = true,
    fieldTool = "screwdriver",
    modifiers = { energyPercent = -5 },
    grants = {},
    stationPrice = 80,
},
```
2) `igstrel_items.txt` (физический предмет мода, `Weight` = `weight`):
```text
item IgstrelModCoilBalanced
{
    DisplayName = Igstrel Mod: Balanced Coil,
    DisplayCategory = WeaponPart,
    ItemType = base:normal,
    Weight = 0.15,
    Icon = IgstrelModCoilBalanced,
    MetalValue = 6.0,
    Tags = base:hasmetal,
}
```
3) Иконка `Item_IgstrelModCoilBalanced.png` 32×32 в `common/media/textures/`.
4) Переводы: `ItemName.json` (RU/EN) — `"NizshiyIgstrel.IgstrelModCoilBalanced": "Мод игстрела: балансир контура"` / `"Igstrel Mod: Balanced Coil"`; `IG_UI.json` (RU/EN) — `IGUI_Igstrel_Mod_CoilBalanced` (название) и `IGUI_Igstrel_ModDesc_CoilBalanced` (описание, например «Контур: C −5%. Требует экономный контур. Нужна отвёртка (поле)»).
5) При желании: `IgstrelEconomy.CATALOG` (`{ itemType = "NizshiyIgstrel.IgstrelModCoilBalanced", price = 80, category = "mod" }`) и лут в `NizshiyIgstrel_Distributions.lua`.

Всё остальное (окно модов, проверки, установка, `C`, цена станции) подхватится само.

### 1.3. Навесное, особые эффекты, АКБ

- **Навесное** — те же моды, только с `slotType`: `"muzzle"`, `"scope"`, `"stock"` (тестовые экземпляры: `IgstrelModMuzzle` +5% урона, `IgstrelModScope` −10% время прицеливания, `IgstrelModStock` −15% отдача и вес 0.3 кг). Новый тип слота (например, `"grip"`) добавляется ключом в `body.slots` нужных корпусов; лимит берётся оттуда.
- **Держателей АКБ больше нет**: число слотов АКБ задаёт корпус (`body.slots.battery`), слоты — `IgstrelBattery1..M`.
- **Разрешение замены АКБ в бою**: `grants = { batteryHotSwap = true }` (как у `IgstrelModBatteryHotSwap`) либо `body.rules.batteryHotSwap = true`.
- **Мод-калибр**: задай `caliberId = "RifleB"`, `compatibleBodies`, `hotSwap = false`, `exclusiveGroup = "caliber"`, `conflicts` с другими калибрами (как `IgstrelModCaliberRifleB/C`).
- Если мод должен менять статы: добавь ключ в `modifiers` — пересчёт и предпросмотр `было -> станет` подхватятся автоматически (`IgstrelStats`). Новый ключ модификатора добавляется в `IgstrelStats.PARAMS`/`MODIFIER_KEYS` и в подписи `IGUI_Igstrel_Stat_*` (и в `IgstrelModsUI.lua` для строки предпросмотра).

---

## 2. Магазины и патроны (калибры)

Магазин — **отдельная сущность** (реестр `IgstrelMagazineTypes`): физический предмет `base:weaponpart` с `PartType = IgstrelMag` в инвентаре; на оружии слоты динамические: `IgstrelMag1..N` (N = `body.slots.magazine`), `PartType` слота назначается кодом при установке. Калибр задаёт только патрон (`piercingN`, `weightPerRound`, `ammoPrefix`), а магазин — к какому калибру подходит, ёмкость и базовый вес. **В одном калибре может быть сколько угодно магазинов разной ёмкости/веса/цены/иконки.** Вес магазина в инвентаре = `baseWeight + ammo × weightPerRound` (динамически через `setWeight`/`setActualWeight`).

### 2.1. Новый калибр (например, `RifleD`)

1) `IgstrelCalibers.lua` (только патрон, без магазина):
```lua
IgstrelCalibers.LIST.RifleD = {
    id = "RifleD",
    nameKey = "IGUI_Igstrel_Caliber_RifleD",
    piercingN = 5,
    weightPerRound = 0.03,
    ammoPrefix = "RifleD",
},
```
Ванильный `AmmoType` для калибра строится из `ammoPrefix` автоматически: `nizshiyigstrel:bullets_<ammoPrefix в snake_case>` (`RifleA` → `nizshiyigstrel:bullets_rifle_a`). Его нужно зарегистрировать в `42.23/media/registries.lua` до загрузки скриптов (предмет-ключ — `NizshiyIgstrel.IgstrelAmmo<Prefix>Simple`) и добавить `physicsHitReaction` с тем же id в `42.23/media/scripts/igstrel_physics.txt` (для пакетов это генерируется компилятором, см. §PACK_PROTOCOL):
```lua
AmmoType.register("nizshiyigstrel:bullets_rifle_d", "NizshiyIgstrel.IgstrelAmmoRifleDSimple")
```
Один `AmmoType` представляет калибр целиком; конкретные типы игл (`Simple`/`Explosive`/`Incendiary`/`ArmorPiercing`) остаются в `IgstrelAmmo`. При смене корпуса/калибра `IgstrelStats.applyAmmoType` обновляет `AmmoType` оружия.
2) Разреши калибр корпусу в `IgstrelBodies.lua` (например, `IgstrelBodyRifleDual.calibers` добавить `"RifleD"`).
3) Патроны: 8 предметов по схеме `IgstrelAmmoRifleD<Type>` (`Simple`, `Explosive`, `Incendiary`, `ArmorPiercing`):
```text
item IgstrelAmmoRifleDSimple
{
    DisplayCategory = Ammo,
    ItemType = base:normal,
    Weight = 0.03,
    Icon = IgstrelAmmoSimple,
    MetalValue = 1.5,
    Tags = base:ammo;base:hasmetal,
}
```
(остальные три типа — с иконками `IgstrelAmmoExplosive`, `IgstrelAmmoIncendiary`, `IgstrelAmmoArmorPiercing`; `IgstrelAmmo.getItemType` собирает имя как `"NizshiyIgstrel.IgstrelAmmo" .. ammoPrefix .. typeId`, поэтому ID должны точно совпадать).
4) Магазин для нового калибра (минимум один) — см. §2.3: запись в `IgstrelMagazineTypes`, скрипт предмета, иконка, `ItemName`.
5) Переводы `ItemName.json` (RU/EN) для магазина и всех 8 патронов; `IG_UI.json` — `IGUI_Igstrel_Caliber_RifleD`.
6) Если калибр должен переключаться модом — добавь мод-калибр (`caliberId = "RifleD"`, `compatibleBodies`, конфликты/группа `caliber`) и его предмет/иконку/переводы (см. §1).
7) Каталог станции и лут — по желанию (`IgstrelEconomy.CATALOG`, `NizshiyIgstrel_Distributions.lua`).

### 2.2. Новый тип патрона (для всех калибров)

`IgstrelAmmo.TYPES` + `ORDER` (запись с `nameKey` и, при необходимости, `extends` и `effects`), перевод `IGUI_Igstrel_Ammo_<Type>`, предметы `IgstrelAmmo<Prefix><Type>` для каждого калибра (или только нужных), переводы `ItemName`.

**Эффекты патронов — универсальные параметры** (`IgstrelAmmo.EFFECT_DEFAULTS`, полный список и формулы — [`AMMO_EFFECTS_PLAN.md`](AMMO_EFFECTS_PLAN.md)): у любого типа доступны все поля, по умолчанию выключенные/нейтральные (`0`, `false`, `armorDamageScale = 1`). Тип включает только нужные:

```lua
IgstrelAmmo.TYPES.IncendiaryHeavy = {
    id = "IncendiaryHeavy",
    nameKey = "IGUI_Igstrel_Ammo_IncendiaryHeavy",
    extends = "Incendiary",           -- наследовать эффекты другого типа (опционально)
    effects = {
        damagePercent = 15,           -- % к урону оружия на этот выстрел
        igniteChance = 65,            -- % шанс поджога цели
        groundFireChance = 10,        -- % шанс огня на клетке
    },
}
```

Все параметры: `damagePercent`, `pierceTargets`/`pierceFromCaliber`, `armorIgnorePercent`, `armorDamageScale` (экспансивные: множитель урона при 0 брони, линейно к 1 при 100% брони), `knockdownPercent`, `pushBackPercent`, `alwaysKnockdown`, `stickChance`/`stickSurviveChance`, `igniteChance`/`ignitePartBurn`/`groundFireChance`, `explosionRadius`/`explosionDamagePercent`/`explosionFalloff`/`explosionKnockdownPercent`/`explosionFireChance`/`explosionSound`. Можно использовать `IgstrelAmmo.defineType(id, { ... })`; шаблон — `docs/templates/ammo_entry.lua`. `IgstrelContent` проверяет ключи, типы и диапазоны (`IgstrelAmmo.EFFECT_RANGES`), `extends` без циклов; тултип патрона/магазина показывает включённые эффекты (`IgstrelAmmo.describeEffects`).

### 2.3. Новый магазин (в т.ч. второй магазин того же калибра)

1) `IgstrelMagazineTypes.lua` — добавь ID в `ORDER` и запись в `LIST` (пример — расширенный магазин на 8 патронов для `Pistol`):
```lua
IgstrelMagazineTypes.ORDER = { ..., "IgstrelMagPistolExt", ... }
IgstrelMagazineTypes.LIST.IgstrelMagPistolExt = {
    id = "IgstrelMagPistolExt",
    itemType = "NizshiyIgstrel.IgstrelMagPistolExt",
    caliberId = "Pistol",      -- к какому калибру подходит
    capacity = 8,              -- патронов
    baseWeight = 0.45,         -- кг без патронов
},
```
2) Скрипт предмета в `igstrel_items.txt` (`Weight` = `baseWeight`, `Icon` — имя своей иконки):
```text
item IgstrelMagPistolExt
{
    DisplayName = Igstrel Magazine (Pistol, Extended),
    DisplayCategory = WeaponPart,
    ItemType = base:weaponpart,
    Weight = 0.45,
    Icon = IgstrelMagPistolExt,
    MetalValue = 5.0,
    PartType = IgstrelMag,
    MountOn = NizshiyIgstrel.Igstrel,
    Tags = base:hasmetal;base:pistolmagazine,
}
```
3) Иконка: `common/media/textures/Item_IgstrelMagPistolExt.png`, 32×32 ARGB. Можно сгенерировать готовую иконку (цвет калибра, деления = ёмкость):
   `powershell -ExecutionPolicy Bypass -File tools/make_mag_icon.ps1 -Name IgstrelMagPistolExt -Color '#F0B450' -Capacity 8 -Style ext`
   Либо временно поставить `Icon = IgstrelMag` (общая иконка `Item_IgstrelMag.png`).
4) Переводы `ItemName.json` (RU/EN) для `NizshiyIgstrel.IgstrelMagPistolExt` (в названии удобно указывать калибр и ёмкость: «Магазин игстрела (пистолет, 8)»).
5) По желанию: `IgstrelEconomy.CATALOG` (цена), `NizshiyIgstrel_Distributions.lua` (лут), debug-подменю «выдать магазин (тест)» подхватит магазин автоматически по калибру.

### 2.4. Изменение ёмкости/веса магазина

Ёмкость и базовый вес задаются записью магазина в `IgstrelMagazineTypes.LIST` (`capacity`, `baseWeight`). Поменяй значение (например, 3 → 5) — новые и существующие магазины нормализуются под новую ёмкость при следующем `IgstrelMagazines.normalize` (патроны сверх ёмкости обрезаются). Для магазина другой ёмкости в том же калибре заведи **отдельную запись** магазина и отдельный предмет (см. §2.3) — калибр трогать не нужно. Старые карты `IgstrelCalibers.MAG_TO_CALIBER` / `MAG_CAPACITY` / `MAG_BASE_WEIGHT` и поле `caliber.magazineType` удалены (их наличие — ошибка `contentCheck`).

---

## 3. Аккумуляторы (АКБ)

1) Скрипт предмета (обязательно `base:weaponpart`, чтобы крепиться в слот АКБ корпуса; слоты `IgstrelBattery1..M` задаёт `body.slots.battery`):
```text
item IgstrelBattery60
{
    DisplayName = Igstrel Battery (60),
    DisplayCategory = WeaponPart,
    ItemType = base:weaponpart,
    Weight = 0.6,
    Icon = IgstrelBattery,
    MetalValue = 15.0,
    PartType = IgstrelBattery,
    MountOn = NizshiyIgstrel.Igstrel;NizshiyIgstrel.IgstrelMk2,
    Tags = base:hasmetal,
}
```
2) `IgstrelConfig.lua`:
```lua
IgstrelConfig.BATTERY_CAPACITIES["NizshiyIgstrel.IgstrelBattery60"] = 6000          -- 60 ед. = 6000 сотых
IgstrelConfig.BATTERY_ITEM_BY_CAPACITY[6000] = "NizshiyIgstrel.IgstrelBattery60"  -- для debug-выдачи
```
3) Иконка `Item_IgstrelBattery.png` (или своя) уже есть/добавь `Item_<Icon>.png`.
4) Переводы `ItemName.json` (RU/EN), при желании `IGUI_Igstrel_...` не нужно — тултип АКБ строится из `BATTERY_CAPACITIES` и `readBattery`.
5) `IgstrelEconomy.CATALOG` — цена покупки; `NizshiyIgstrel_Distributions.lua` — лут; в `IgstrelClient` debug-подменю «выдать АКБ (тест)» список ёмкостей `{ 15, 30, 45 }` — при желании добавь `60` (и `BATTERY_ITEM_BY_CAPACITY`).
6) Заряд в сотых (`1 ед. = 100`), хранится в `item:getModData().Igstrel = { version = 1, capacity, charge }`; `IgstrelInstall.normalizeBattery` заполняет при первом обращении. Зарядка на станции и расход в `IgstrelEnergy` работают автоматически для любого предмета из `BATTERY_CAPACITIES`.

---

## 4. Корпуса

1) `IgstrelBodies.lua`:
```lua
IgstrelBodyRifleLight = {
    id = "IgstrelBodyRifleLight",
    nameKey = "IGUI_Igstrel_Body_RifleLight",
    itemType = "NizshiyIgstrel.IgstrelBodyRifleLight",
    platform = "rifle",
    calibers = { "RifleA", "RifleB" },
    slots = {
        magazine = 1,                                   -- число слотов магазинов (IgstrelMag1..N)
        battery = 1,                                    -- число слотов доп. АКБ (IgstrelBattery1..M)
        mod = 3,                                        -- общий лимит универсальных модов
        muzzle = 1, scope = 1, stock = 1,               -- типизированные слоты навесного (0 = нет)
    },
    rules = {
        allowLoadedMagSwap = false,                     -- true = можно снимать/менять непустой магазин
        batteryHotSwap = false,                         -- true = замена АКБ в бою без мода
        fireModes = { "Single" },                       -- { "Single" } или { "Single", "Auto" }
    },
    modifiers = {                                       -- те же ключи, что у модов (проценты со знаком)
        recoilDelayPercent = -5,
        weightPercent = -5,
    },
    weight = 0.6,                                       -- вес корпуса (кг) для формулы веса оружия (из данных)
    branches = { "emitter", "coil", "power", "stabilizer", "caliber" },
},
```
2) Скрипт в `igstrel_items.txt`:
```text
item IgstrelBodyRifleLight
{
    DisplayName = Igstrel Body (Rifle Light),
    DisplayCategory = WeaponPart,
    ItemType = base:weaponpart,
    Weight = 0.6,
    Icon = IgstrelBody,
    MetalValue = 12.0,
    PartType = IgstrelBody,
    MountOn = NizshiyIgstrel.IgstrelMk2,
    Tags = base:hasmetal,
}
```
3) Переводы `ItemName.json` (`NizshiyIgstrel.IgstrelBodyRifleLight`) и `IG_UI.json` (`IGUI_Igstrel_Body_RifleLight` для меню/лога).
4) Иконка (можно общую `IgstrelBody`).
5) При желании: `IgstrelEconomy.CATALOG` (цена), лут в `NizshiyIgstrel_Distributions.lua`.

Смена корпуса работает через предмет корпуса в инвентаре: «Сменить корпус» в контекстном меню оружия (или станция → «Моды» → «Сменить корпус»). `platform` должен совпадать с платформой оружия; `calibers` — список допустимых калибров; `slots` задаёт число слотов магазинов/АКБ/модов и типизированных слотов навесного; `rules` — правила (`allowLoadedMagSwap`, `batteryHotSwap`, `fireModes`); `modifiers` — собственные модификаторы корпуса; `weight` — вес корпуса (кг) для формулы веса. При смене корпуса в инвентарь возвращаются старый корпус, все установленные моды/навесное, магазины и АКБ; на новый корпус ничего не вешается автоматически. Поле `branches` описательное (реальные ограничения модов задаются через `compatibleBodies`/`platforms`/`compatibleCalibers` у мода).

---

## 5. Оружие / новая платформа (сложнее)

Если нужно добавить ещё один ствол (например, `IgstrelCarbine`) или платформу:
1) `IgstrelConfig.PLATFORMS` — новая запись (`id`, `itemType`, `magazineSize`, `twoHanded`, `fixedCaliber`, `defaultBody`, `defaultCaliber`), и `WEAPON_TO_PLATFORM["NizshiyIgstrel.<ItemId>"] = "<platformId>"`.
2) `igstrel_items.txt` — предмет `base:weapon` (ориентир — `Igstrel`/`IgstrelMk2`, статы из `PLAN.md` §6.1; `AmmoType` — свой тип патронов калибра по умолчанию, `registry`/`physics` см. §2.1; `MaxAmmo` — заглушка для отображения, боезапас ведёт Lua).
3) `IgstrelBodies.lua` — хотя бы один корпус этой платформы (default), его предмет и переводы.
4) Иконка/спрайт (`Icon`, `WeaponSprite`), переводы `ItemName.json`.
5) Если платформа должна иметь свои калибры/магазины — см. §2; `MountOn` батарей, магазинов, корпусов и носителя веса (`IgstrelWeightCarrier`) должен включать новый тип оружия (`NizshiyIgstrel.<ItemId>` в списке `MountOn` через `;`).
6) `IgstrelEconomy.CATALOG` и `NizshiyIgstrel_Distributions.lua` — если продаётся/падает в луте.
7) Проверка: спавн оружия, тултип, магазин/выстрел/энергия/моды — см. чек-листы `MOD1_CHECKLIST.md`–`MOD4_CHECKLIST.md`.

---

## 6. Иконки

- Файл: `Contents/mods/NizshiyIgstrel/common/media/textures/Item_<Icon>.png`, где `<Icon>` — значение `Icon = ...` в скрипте предмета.
- Размер 32×32, PNG с альфа-каналом (`Format32bppArgb`), фон лучше тёмный — как у существующих заглушек.
- Один и тот же файл можно использовать несколькими предметами (например, `IgstrelMag`, `IgstrelAmmoSimple`), но для новых модов лучше отдельная иконка (`Icon = IgstrelMod<Name>`), как у `IgstrelModEmitterTuned` и т.д.
- Если иконки нет — в инвентаре будет «?». Проверить наличие всех иконок можно, сверив список `Icon = ...` в `igstrel_items.txt` с файлами `Item_*.png`.

## 7. Переводы

- `ItemName.json` (RU и EN): ключ — полный тип предмета, значение — отображаемое имя. Пример:
  ```json
  "NizshiyIgstrel.IgstrelModCoilBalanced": "Мод игстрела: балансир контура"
  ```
  Для магазинов/патронов/АКБ/корпусов/модов — обязательно, иначе игрок увидит техническое имя из скрипта.
- `IG_UI.json` (RU и EN): ключи с префиксом `IGUI_Igstrel_` — названия/описания модов, ветки, калибры, причины (`IGUI_Igstrel_Reason_<reason>`), строки окон и станции, подсказки. Если добавляешь новую причину отказа в логике — добавь `IGUI_Igstrel_Reason_<код>` в оба языка (иначе окно покажет `неизвестная причина`).
- Файлы — UTF-8, валидный JSON. Ключи не дублировать.
- **Символ `%` в строках переводов:** PZ прогоняет строки через `String.format`, поэтому одиночный `%` (например, `C +20%.`) даёт предупреждение `Translator... UnknownFormatConversionException` в логе. Пишите литеральный процент удвоенным: `C +20%%` (в окне/подсказке отобразится `C +20%`). Это же относится к шаблону `translations.txt`.

## 8. Цены, торговля и лут

- `IgstrelEconomy.lua`: `CATALOG` — список `{ itemType, price, category }` (покупка на станции; продажа — `SELL_PRICE_PERCENT`% от цены). Константы цен (`MOD_INSTALL_PRICE`, `BODY_SWAP_PRICE`, `PRICE_PER_ENERGY_UNIT`, `PRICE_PER_ROUND_INVENTORY`, `PRICE_PER_ROUND_STATION`, `PRICE_PER_CONDITION`, `STARTING_CREDITS`) — там же. Цену установки конкретного мода можно задать в его `stationPrice`. Починка оружия на станции: `2 × (ед. недостающей прочности) × IgstrelTrust` (множитель в `player:getModData().IgstrelTrust`, по умолчанию 1), API — `IgstrelStation.canRepair(weapon, player)` / `repair(player, weapon)`; заглушка альтернативных условий — `IgstrelStation.REPAIR_ALTERNATIVES` / `getRepairConditions` / `canRepairByConditions`.
- `NizshiyIgstrel_Distributions.lua`: добавление в ванильные контейнеры (`GunStorePistols`, `GunStoreRifles`, `GunStoreMagsAmmo`, `PoliceStorageGuns`, `ArmyStorageGuns`, `ArmyStorageAmmunition`) через `addEntries(container, { { itemType, weight }, ... })` или `addItem(container, itemType, weight)`. Лут проверять на **новом мире**.

## 9. Проверка после добавления

### 9.1. Автопроверка контента (`IgstrelContent.validate`)

При загрузке серверного Lua (при `DEBUG = true`) и по команде из debug-меню **«Igstrel: проверить контент»** (ПКМ по оружию) запускается `shared/Igstrel/IgstrelContent.lua`:

- в логе: `[Igstrel] contentCheck OK errors=0 warnings=0 checkedItems=...`; при проблемах — `contentCheck FAILED ...` и строки `contentCheck error: ...` / `contentCheck warn: ...`;
- что проверяется:
  - `IgstrelMods.ORDER` ↔ `LIST` (дубли, пропуски, `id`), обязательные поля модов, ссылки `requiresAll`/`requiresAny`/`conflicts` на существующие моды, `exclusiveGroup`, `platforms`/`compatibleBodies`/`compatibleCalibers`, `caliberId` (существует и поддерживается хотя бы одним совместимым корпусом), `hotSwap`/`fieldTool`/`weight`/`stationPrice`, `slotType` (непустая строка; для типизированных слотов — обеспечивается хотя бы одним корпусом), ключи и числа `modifiers` (известные `IgstrelStats.MODIFIER_KEYS`), ключи/булевы значения `grants`, отсутствие удалённых держателей АКБ (`IgstrelModBatteryHolder`, `IgstrelModBatteryHolderII`);
  - калибры: `nameKey`, `weightPerRound`, `ammoPrefix`, отсутствие устаревших `magazineType`/`MAG_TO_CALIBER`/`MAG_CAPACITY`/`MAG_BASE_WEIGHT`, наличие всех 4 типов патронов по схеме `IgstrelAmmo<ammoPrefix><Type>`, поддержка каждого калибра хотя бы одним корпусом, минимум один магазин в `IgstrelMagazineTypes` для каждого калибра;
  - магазины (`IgstrelMagazineTypes`): `ORDER` ↔ `LIST` (дубли, пропуски, `id`), непустой `itemType` (уникальный среди магазинов, существует в скриптах и имеет `ItemName`), существующий `caliberId`, `capacity` — целое > 0, `baseWeight` > 0;
  - типы патронов: `TYPES` ↔ `ORDER`, `nameKey`, `extends` (существующий тип, без циклов), `effects` (только ключи из `IgstrelAmmo.EFFECT_DEFAULTS`, числа в диапазонах `IgstrelAmmo.EFFECT_RANGES`, булевы/строки — по типу);
  - корпуса: `nameKey`, `itemType`, платформа, калибры (существуют), `slots` (неотрицательные целые, обязательны `magazine`/`battery`/`mod`), `rules` (`allowLoadedMagSwap`/`batteryHotSwap` — булевы, `fireModes` — непустой список `Single`/`Auto`), `modifiers` (ключи/числа), `weight` > 0;
  - платформы: `itemType`, `WEAPON_TO_PLATFORM` ↔ `PLATFORMS`, `defaultBody` (существует, та же платформа), `defaultCaliber` поддерживается корпусом, `fixedCaliber`;
  - АКБ: `BATTERY_CAPACITIES` ↔ `BATTERY_ITEM_BY_CAPACITY` ↔ скрипты предметов, ёмкость кратна 100 (иначе предупреждение);
  - каталог станции: уникальность, существование предметов, положительная цена;
  - переводы (если в текущем контексте доступен `getText`): `nameKey`/`descriptionKey`/`branchKey` модов, названия калибров/патронов/корпусов, ключи `ItemName` для всех предметов каталога/модов/калибров/корпусов/АКБ/оружия;
  - у каждого предмета из проверяемых таблиц есть `Icon` в скрипте (наличие самого PNG-файла проверяется глазами/сверкой `Item_*.png`).
- Автопроверка не заменяет проверку в игре: она ловит ошибки данных/ссылок/скриптов/переводов, но не тестирует поведение (установку, выстрел, станцию) — см. чек-листы этапов.

### 9.2. Ручная проверка

1. Запустить игру с модом и открыть `%UserProfile%\Zomboid\console.txt`: не должно быть ошибок парсинга скриптов/JSON и Lua-ошибок по `NizshiyIgstrel`, а `contentCheck` должен быть `OK`.
2. Найти новый предмет в debug-спавне: иконка не «?», название переведено (RU/EN).
3. Для мода/навесного: ПКМ по оружию → «Модификации» — группы по `slotType`, счётчики слотов, статус/причина (в т.ч. «нужен предмет мода в инвентаре»), предпросмотр `было -> станет` (статы, вес, `C`, слоты); установить (предмет изымается из инвентаря)/снять (предмет возвращается), проверить зависимости/конфликты/цену, лог `installMod`/`stationModAction`.
4. Для магазина/патронов/калибра: выдать магазин, снарядить **только на станции**, вставить в слот `IgstrelMag1..N`, выстрелить; проверить R-смену магазина (тайм-действие) и выбор `slot`/`alternate`, fallback при пустом слоте; старые магазины после смены калибра.
5. Для АКБ: проверить `body.slots.battery`, вставить АКБ в слот `IgstrelBattery1..M`, выстрелить (расход делится между источниками), снять/зарядить на станции; замена в бою — с учётом `body.rules.batteryHotSwap` или `grants.batteryHotSwap`.
6. Для корпуса: «Сменить корпус» (станция/электрика/debug) — всё снимается в инвентарь, на новый корпус ничего не вешается; проверить слоты и правила нового корпуса.
7. Для лута/торговли: новый мир → контейнеры; станция → «Торговля» (купить/продать, кредиты списываются/начисляются).
8. Для починки: станция → вкладка «Починка» — цена `2 × ед. × IgstrelTrust`, после починки `Condition = ConditionMax`, в предпросмотре — заглушка альтернативных условий.

## 10. Частые ошибки

- Предмет объявлен `base:normal`, а должен быть `base:weaponpart` (магазины, АКБ, корпуса) — не прикрепится/не распознается как часть.
- У магазина/АКБ/корпуса неверный `PartType` (`IgstrelMag` / `IgstrelBattery` / `IgstrelBody`) или `MountOn` не включает нужный ствол (`NizshiyIgstrel.Igstrel`, `NizshiyIgstrel.IgstrelMk2`; несколько — через `;`).
- ID патронов не совпадает со схемой `NizshiyIgstrel.IgstrelAmmo<ammoPrefix><Type>` (для `RifleD` это `IgstrelAmmoRifleDSimple` и т.д.).
- Забыт ключ в `ItemName.json`/`IG_UI.json` для одного из языков или нет иконки `Item_<Icon>.png`.
- Мод добавлен в `LIST`, но не в `ORDER` — не появится в окне модов.
- Мод-калибр не имеет `compatibleBodies`/`caliberId`/`exclusiveGroup` — можно получить конфликт или недоступность на корпусе.
- Новый корпус/калибр не добавлен в `calibers` корпуса — калибр/мод будут недоступны (`incompatible_caliber`).
- Новый типизированный слот навесного (`slotType`) не добавлен в `slots` ни одного корпуса — установка всегда `slot_full`, `contentCheck` выдаст ошибку.
- У мода нет физического предмета в инвентаре (или `itemType` не совпадает со скриптом) — установка блокируется `missing_item`.
- Вес в записи мода (`weight`) не совпадает с `Weight` скрипта предмета — формула веса оружия и инвентарь будут расходиться.
- Забыт `weightPerRound` у калибра или запись магазина в `IgstrelMagazineTypes` (`capacity`/`baseWeight`) — `contentCheck` выдаст ошибку, вес/ёмкость будут нулевыми.
- Магазин добавлен в `IgstrelMagazineTypes.LIST`, но не в `ORDER`, или наоборот — `contentCheck` выдаст ошибку/предупреждение; не появится в debug-подменю.
- Второй магазин того же калибра пытаются добавить через `IgstrelCalibers` — старые поля `magazineType`/`MAG_TO_CALIBER`/`MAG_CAPACITY`/`MAG_BASE_WEIGHT` удалены, магазины живут только в `IgstrelMagazineTypes`.
- Цена/лут добавлены только в один язык/контейнер; лут не проверен на новом мире.

## 11. Шаблоны

В `docs/templates/` лежат готовые заготовки:
- `mod_entry.lua` — запись мода для `IgstrelMods.LIST` (+ напоминание про `ORDER`);
- `caliber_entry.lua` — калибр, маг/патроны и мод-калибр;
- `body_entry.lua` — корпус;
- `magazine_entry.lua` — запись магазина для `IgstrelMagazineTypes` (+ скрипт/иконка/перевод);
- `ammo_entry.lua` — новый тип патрона с универсальными параметрами эффектов (`extends`, `effects`);
- `item_scripts.txt` — скрипты предметов (мод/навесное, магазин, патроны, АКБ, корпус, станция);
- `translations.txt` — ключи `ItemName.json` и `IG_UI.json` для RU/EN;
- `templates/README.md` — порядок работы и список плейсхолдеров.

Скопируйте нужные блоки в файлы мода, замените `<...>`, запустите игру и проверьте `contentCheck`.
