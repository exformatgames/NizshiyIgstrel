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
| Калибры | `42.23/media/lua/shared/Igstrel/IgstrelCalibers.lua` | `IgstrelCalibers.LIST` + `MAG_TO_CALIBER` |
| Типы патронов | `42.23/media/lua/shared/Igstrel/IgstrelAmmo.lua` | `TYPES`, `ORDER`, `getItemType` (схема ID) |
| Корпуса | `42.23/media/lua/shared/Igstrel/IgstrelBodies.lua` | `IgstrelBodies.LIST` |
| Платформы/оружие/слоты/АКБ | `42.23/media/lua/shared/Igstrel/IgstrelConfig.lua` | `PLATFORMS`, `WEAPON_TO_PLATFORM`, `BATTERY_SLOTS`, `BATTERY_CAPACITIES`, `PART_TYPE_*` |
| Цены и каталог станции | `42.23/media/lua/shared/Igstrel/IgstrelEconomy.lua` | `CATALOG`, константы цен |
| Лут | `42.23/media/lua/server/Items/NizshiyIgstrel_Distributions.lua` | вызовы `addEntries`/`addItem` |
| Логика установки модов | `42.23/media/lua/shared/Igstrel/IgstrelInstall.lua` | обычно менять не нужно |
| Энергия/`C` | `42.23/media/lua/shared/Igstrel/IgstrelEnergy.lua` | `costModifierPercent`, `costModifierFlat` |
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

## 1. Моды (`IgstrelMods.lua`)

### 1.1. Как устроена запись

Мод — запись в `IgstrelMods.LIST` + ID в `IgstrelMods.ORDER` (порядок в окне модов). Поля:

| Поле | Назначение |
|---|---|
| `id` | ID мода (совпадает с ключом в `LIST`, префикс `IgstrelMod...`) |
| `nameKey` | ключ названия в `IG_UI.json` (`IGUI_Igstrel_Mod_...`) |
| `descriptionKey` | ключ описания для окна модов (`IGUI_Igstrel_ModDesc_...`) |
| `itemType` | полный тип предмета мода (для каталога/лута; в Mod-2 моды ставятся из дерева без расхода предмета) |
| `branch`, `branchKey` | ветка (`emitter`, `coil`, `power`, `stabilizer`, `caliber`) и ключ её названия (`IGUI_Igstrel_Branch_...`) |
| `requiresAll` | список ID модов, которые должны быть установлены |
| `requiresAny` | список ID, хотя бы один из которых должен быть установлен (`{}` — не используется) |
| `conflicts` | список ID несовместимых модов |
| `exclusiveGroup` | строка: одновременно можно иметь только один мод этой группы (например, `"emitter"`, `"caliber"`) |
| `platforms` | `nil` = все; иначе список платформ, например `{ "rifle" }` |
| `compatibleBodies` | `nil` = все корпуса; иначе список ID корпусов (`{ "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" }`) |
| `compatibleCalibers` | `nil` = все калибры; иначе список ID калибров |
| `hotSwap` | `true` — можно ставить/снимать в поле; `false` — только станция/электрика |
| `fieldTool` | `"none"` или `"screwdriver"` (в поле нужна не сломанная отвёртка) |
| `costModifierPercent` | аддитивный модификатор стоимости выстрела `C` в процентах (`+20` = `C × 1.2`) |
| `costModifierFlat` | (необязательно) фиксированная добавка к `C` в сотых (100 = 1.0 ед.) |
| `batterySlot` | для модов-держателей: имя слота АКБ (`"IgstrelBattery"`, `"IgstrelBattery2"`); при снятии мода АКБ из слота возвращается в инвентарь |
| `batterySlots` | (информативно) число слотов держателя |
| `allowBatterySwapInCombat` | `true` — разрешает вставку/изъятие АКБ в бою |
| `caliberId` | для модов ветки калибров: калибр, на который переводится винтовка; при установке/снятии `IgstrelInstall.applyCaliber` меняет `state.caliberId` и возвращает магазины старого калибра в инвентарь |
| `stationPrice` | цена установки на станции в кредитах; если `0` — берётся `IgstrelEconomy.MOD_INSTALL_PRICE` |

Что работает **автоматически** из этих полей (без правки логики):
- проверки зависимостей/конфликтов/корпусов/калибров/платформ в `canInstall`/`canRemove`;
- режимы `station` (на станции или в debug), `field` (`hotSwap` + отвёртка), `electrical` (`Perks.Electricity >= 5`);
- блокировка снятия, если от мода зависят другие установленные моды;
- пересчёт `C` и предпросмотр `C: было -> станет` в окне модов;
- слоты АКБ: источники энергии и расход в `IgstrelEnergy` (`BATTERY_SLOTS` + `batterySlot`), контекстное меню «Доп. АКБ»;
- ветка калибров (`caliberId`), совместимость с корпусами, возврат старых магазинов;
- установка/снятие на станции за кредиты и в поле (тайм-действие `ISIgstrelModAction`);
- строка мода в окне модов, его статус/причина, зависимости/конфликты и эффекты в предпросмотре.

Чего **пока нет автоматически**: эффектов на ванильные статы (урон, дальность, отдача, стабилизация) и на эффекты патронов. Если нужен такой эффект — это новая логика: точка применения `IgstrelShoot`/`IgstrelHooks` (выстрел/попадание), `IgstrelClient` (тултип/окно), `IgstrelShoot`/`IgstrelEnergy` (стоимость/источники). Пока в описаниях таких модов честно пиши «эффект позже» или реализуй хук отдельно.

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
    branch = "coil",
    branchKey = "IGUI_Igstrel_Branch_Coil",
    requiresAll = { "IgstrelModCoilEfficient" },
    requiresAny = {},
    conflicts = { "IgstrelModCoilOverdrive" },
    exclusiveGroup = "coilTune",
    hotSwap = true,
    fieldTool = "screwdriver",
    costModifierPercent = -5,
    stationPrice = 80,
},
```
2) `igstrel_items.txt` (если нужен предмет мода для каталога/лута):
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

### 1.3. Мод-держатель АКБ / особые эффекты

- Держатель АКБ: скопируй `IgstrelModBatteryHolder`: `hotSwap`, `fieldTool`, `batterySlot = "IgstrelBattery"`, `batterySlots = 1`. Для нового слота добавь запись в `IgstrelConfig.BATTERY_SLOTS` (`{ modId = "...", slot = "IgstrelBattery3" }`); слот должен быть уникальным именем `PartType` (магазины/АКБ выставляют `PartType` слота через `setPartType`).
- Разрешение замены АКБ в бою: `allowBatterySwapInCombat = true` (как у `IgstrelModBatteryHotSwap`).
- Мод-калибр: задай `caliberId = "RifleB"`, `compatibleBodies`, `hotSwap = false`, `exclusiveGroup = "caliber"`, `conflicts` с другими калибрами (как `IgstrelModCaliberRifleB/C`).
- Если мод должен менять не только `C`: сначала добавь данные эффекта в запись мода и место применения в логике (см. выше), затем при желании строку эффекта в `IgstrelModsUI.lua` (`refreshPreview`, блок `effectParts`).

---

## 2. Магазины и патроны (калибры)

Магазин в моде — физический предмет `base:weaponpart` с `PartType = IgstrelMag` (основной слот `IgstrelMag`, второй — `IgstrelMag2`, назначается кодом при установке в сдвоенный корпус). Магазин универсален в рамках калибра, ёмкость задаётся калибром (`IgstrelCalibers.LIST[caliber].capacity`), а не отдельным предметом.

### 2.1. Новый калибр (например, `RifleD`)

1) `IgstrelCalibers.lua`:
```lua
IgstrelCalibers.LIST.RifleD = {
    id = "RifleD",
    nameKey = "IGUI_Igstrel_Caliber_RifleD",
    piercingN = 5,
    magazineType = "NizshiyIgstrel.IgstrelMagRifleD",
    capacity = 3,
    ammoPrefix = "RifleD",
},
IgstrelCalibers.MAG_TO_CALIBER["NizshiyIgstrel.IgstrelMagRifleD"] = "RifleD",
```
2) Разреши калибр корпусу в `IgstrelBodies.lua` (например, `IgstrelBodyRifleDual.calibers` добавить `"RifleD"`).
3) Скрипты в `igstrel_items.txt`: магазин
```text
item IgstrelMagRifleD
{
    DisplayName = Igstrel Magazine (Rifle D),
    DisplayCategory = WeaponPart,
    ItemType = base:weaponpart,
    Weight = 0.4,
    Icon = IgstrelMag,
    MetalValue = 6.0,
    PartType = IgstrelMag,
    MountOn = NizshiyIgstrel.IgstrelMk2,
    Tags = base:hasmetal;base:riflemagazine,
}
```
и 8 патронов по схеме `IgstrelAmmoRifleD<Type>` (`Simple`, `Explosive`, `Incendiary`, `ArmorPiercing`):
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
4) Иконки: можно переиспользовать `IgstrelMag`, `IgstrelAmmo*`; если нужны свои — создай `Item_...png`.
5) Переводы `ItemName.json` (RU/EN) для магазина и всех 8 патронов; `IG_UI.json` — `IGUI_Igstrel_Caliber_RifleD`.
6) Если калибр должен переключаться модом — добавь мод-калибр (`caliberId = "RifleD"`, `compatibleBodies`, конфликты/группа `caliber`) и его предмет/иконку/переводы (см. §1).
7) Каталог станции и лут — по желанию (`IgstrelEconomy.CATALOG`, `NizshiyIgstrel_Distributions.lua`).

### 2.2. Новый тип патрона (для всех калибров)

`IgstrelAmmo.TYPES` + `ORDER` (добавить запись с `nameKey`), перевод `IGUI_Igstrel_Ammo_<Type>`, предметы `IgstrelAmmo<Prefix><Type>` для каждого калибра (или только нужных), переводы `ItemName`. Эффекты типов патронов (застревание/урон/поджог/пробитие) пока не подключены к выстрелу — если нужны, логика добавляется в `IgstrelShoot`/`IgstrelHooks` (`OnWeaponHitCharacter`).

### 2.3. Изменение ёмкости магазина

Сейчас ёмкость одна на калибр: `capacity` в `IgstrelCalibers.LIST[caliber]`. Поменяй там (например, 3 → 5) — новые и существующие магазины нормализуются под новую ёмкость при следующем `IgstrelMagazines.normalize` (патроны сверх ёмкости обрезаются). Отдельный «магазин повышенной ёмкости» в текущей схеме не предусмотрен.

---

## 3. Аккумуляторы (АКБ)

1) Скрипт предмета (обязательно `base:weaponpart`, чтобы крепиться в слот держателя):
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
    dualMagazine = false,
    allowRemoveLoadedMag = false,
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
5) При желании: `IgstrelEconomy.CATALOG` (цена), лут в `NizshiyIgstrel_Distributions.lua`, а также добавь ID корпуса в debug-список `IgstrelClient.lua` (поиск по `IgstrelBodyRifleDual` в `addMagazineMenu` — список для «выдать корпус (тест)»).

Смена корпуса работает через предмет корпуса в инвентаре: «Сменить корпус» в контекстном меню оружия (или станция → «Моды» → «Сменить корпус»). `platform` должен совпадать с платформой оружия; `calibers` — список допустимых калибров; `dualMagazine` открывает второй слот магазина (`IgstrelMag2`); `allowRemoveLoadedMag` разрешает снимать непустой магазин при двух установленных. Поле `branches` сейчас описательное (реальные ограничения модов задаются через `compatibleBodies`/`platforms`/`compatibleCalibers` у мода).

---

## 5. Оружие / новая платформа (сложнее)

Если нужно добавить ещё один ствол (например, `IgstrelCarbine`) или платформу:
1) `IgstrelConfig.PLATFORMS` — новая запись (`id`, `itemType`, `magazineSize`, `twoHanded`, `fixedCaliber`, `defaultBody`, `defaultCaliber`), и `WEAPON_TO_PLATFORM["NizshiyIgstrel.<ItemId>"] = "<platformId>"`.
2) `igstrel_items.txt` — предмет `base:weapon` (ориентир — `Igstrel`/`IgstrelMk2`, статы из `PLAN.md` §6.1; `AmmoType`/`MaxAmmo` — заглушки для отображения, боезапас ведёт Lua).
3) `IgstrelBodies.lua` — хотя бы один корпус этой платформы (default), его предмет и переводы.
4) Иконка/спрайт (`Icon`, `WeaponSprite`), переводы `ItemName.json`.
5) Если платформа должна иметь свои калибры/магазины — см. §2; если держатели АКБ — `MountOn` батарей и магазинов/корпусов должен включать новый тип оружия (`NizshiyIgstrel.<ItemId>` в списке `MountOn` через `;`).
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

- `IgstrelEconomy.lua`: `CATALOG` — список `{ itemType, price, category }` (покупка на станции; продажа — `SELL_PRICE_PERCENT`% от цены). Константы цен (`MOD_INSTALL_PRICE`, `BODY_SWAP_PRICE`, `PRICE_PER_ENERGY_UNIT`, `PRICE_PER_ROUND_INVENTORY`, `PRICE_PER_ROUND_STATION`, `STARTING_CREDITS`) — там же. Цену установки конкретного мода можно задать в его `stationPrice`.
- `NizshiyIgstrel_Distributions.lua`: добавление в ванильные контейнеры (`GunStorePistols`, `GunStoreRifles`, `GunStoreMagsAmmo`, `PoliceStorageGuns`, `ArmyStorageGuns`, `ArmyStorageAmmunition`) через `addEntries(container, { { itemType, weight }, ... })` или `addItem(container, itemType, weight)`. Лут проверять на **новом мире**.

## 9. Проверка после добавления

### 9.1. Автопроверка контента (`IgstrelContent.validate`)

При загрузке серверного Lua (при `DEBUG = true`) и по команде из debug-меню **«Igstrel: проверить контент»** (ПКМ по оружию) запускается `shared/Igstrel/IgstrelContent.lua`:

- в логе: `[Igstrel] contentCheck OK errors=0 warnings=0 checkedItems=...`; при проблемах — `contentCheck FAILED ...` и строки `contentCheck error: ...` / `contentCheck warn: ...`;
- что проверяется:
  - `IgstrelMods.ORDER` ↔ `LIST` (дубли, пропуски, `id`), обязательные поля модов, ссылки `requiresAll`/`requiresAny`/`conflicts` на существующие моды, `exclusiveGroup`, `platforms`/`compatibleBodies`/`compatibleCalibers`, `caliberId` (существует и поддерживается хотя бы одним совместимым корпусом), `batterySlot` (зарегистрирован в `IgstrelConfig.BATTERY_SLOTS` для этого мода), `hotSwap`/`fieldTool`/числовые поля/`stationPrice`;
  - калибры: `nameKey`, `capacity`, `ammoPrefix`, `magazineType` ↔ `MAG_TO_CALIBER`, существование предмета магазина, наличие всех 4 типов патронов по схеме `IgstrelAmmo<ammoPrefix><Type>`;
  - типы патронов: `TYPES` ↔ `ORDER`, `nameKey`;
  - корпуса: `nameKey`, `itemType`, платформа, калибры (существуют), `dualMagazine`/`allowRemoveLoadedMag`, предупреждение `allowRemoveLoadedMag` без `dualMagazine`;
  - платформы: `itemType`, `WEAPON_TO_PLATFORM` ↔ `PLATFORMS`, `defaultBody` (существует, та же платформа), `defaultCaliber` поддерживается корпусом, `fixedCaliber`;
  - АКБ: `BATTERY_CAPACITIES` ↔ `BATTERY_ITEM_BY_CAPACITY` ↔ скрипты предметов, ёмкость кратна 100 (иначе предупреждение), `BATTERY_SLOTS` ↔ `batterySlot` мода, уникальность слотов;
  - каталог станции: уникальность, существование предметов, положительная цена;
  - переводы (если в текущем контексте доступен `getText`): `nameKey`/`descriptionKey`/`branchKey` модов, названия калибров/патронов/корпусов, ключи `ItemName` для всех предметов каталога/модов/калибров/корпусов/АКБ/оружия;
  - у каждого предмета из проверяемых таблиц есть `Icon` в скрипте (наличие самого PNG-файла проверяется глазами/сверкой `Item_*.png`).
- Автопроверка не заменяет проверку в игре: она ловит ошибки данных/ссылок/скриптов/переводов, но не тестирует поведение (установку, выстрел, станцию) — см. чек-листы этапов.

### 9.2. Ручная проверка

1. Запустить игру с модом и открыть `%UserProfile%\Zomboid\console.txt`: не должно быть ошибок парсинга скриптов/JSON и Lua-ошибок по `NizshiyIgstrel`, а `contentCheck` должен быть `OK`.
2. Найти новый предмет в debug-спавне: иконка не «?», название переведено (RU/EN).
3. Для мода: ПКМ по оружию → «Модификации» — мод в списке, статус/причина корректны, предпросмотр `C` и эффектов; установить/снять (станция/поле/электрика), проверить зависимости/конфликты/цену, лог `installMod`/`stationModAction`.
4. Для магазина/патронов/калибра: выдать магазин, снарядить **только на станции**, вставить, выстрелить; проверить старые магазины после смены калибра.
5. Для АКБ: установить держатель, вставить АКБ, выстрелить (расход делится между источниками), снять/зарядить на станции.
6. Для корпуса: «Сменить корпус» (станция/электрика/debug), проверить слоты магазинов/калибры.
7. Для лута/торговли: новый мир → контейнеры; станция → «Торговля» (купить/продать, кредиты списываются/начисляются).

## 10. Частые ошибки

- Предмет объявлен `base:normal`, а должен быть `base:weaponpart` (магазины, АКБ, корпуса) — не прикрепится/не распознается как часть.
- У магазина/АКБ/корпуса неверный `PartType` (`IgstrelMag` / `IgstrelBattery` / `IgstrelBody`) или `MountOn` не включает нужный ствол (`NizshiyIgstrel.Igstrel`, `NizshiyIgstrel.IgstrelMk2`; несколько — через `;`).
- ID патронов не совпадает со схемой `NizshiyIgstrel.IgstrelAmmo<ammoPrefix><Type>` (для `RifleD` это `IgstrelAmmoRifleDSimple` и т.д.).
- Забыт ключ в `ItemName.json`/`IG_UI.json` для одного из языков или нет иконки `Item_<Icon>.png`.
- Мод добавлен в `LIST`, но не в `ORDER` — не появится в окне модов.
- Мод-калибр не имеет `compatibleBodies`/`caliberId`/`exclusiveGroup` — можно получить конфликт или недоступность на корпусе.
- Новый корпус/калибр не добавлен в `calibers` корпуса — калибр/мод будут недоступны (`incompatible_caliber`).
- Новый слот АКБ не добавлен в `IgstrelConfig.BATTERY_SLOTS` — энергия не увидит источник, меню «Доп. АКБ» не покажет слот.
- Цена/лут добавлены только в один язык/контейнер; лут не проверен на новом мире.

## 11. Шаблоны

В `docs/templates/` лежат готовые заготовки:
- `mod_entry.lua` — запись мода для `IgstrelMods.LIST` (+ напоминание про `ORDER`);
- `caliber_entry.lua` — калибр, маг/патроны и мод-калибр;
- `body_entry.lua` — корпус;
- `item_scripts.txt` — скрипты предметов (мод, магазин, патроны, АКБ, корпус);
- `translations.txt` — ключи `ItemName.json` и `IG_UI.json` для RU/EN;
- `templates/README.md` — порядок работы и список плейсхолдеров.

Скопируйте нужные блоки в файлы мода, замените `<...>`, запустите игру и проверьте `contentCheck`.
