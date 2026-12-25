# План: разделение магазина и калибра

Статус: **выполнено и проверено в игре 25.12.2026, влито в `dev` (`570dd00`); ветка `feature/magazine-caliber-split` (база — `dev` после слияния `feature/flexible-slots`)**.
Цель: магазин становится отдельной сущностью данных; калибр больше не задаёт магазин 1:1. В одном калибре может быть сколько угодно магазинов разной ёмкости/веса/цены/иконки, а калибр отвечает только за патрон (пробитие, вес патрона, префикс предметов патронов).

## 1. Проблема сейчас

- В `IgstrelCalibers.LIST[caliber].magazineType` у калибра ровно один магазин.
- `IgstrelCalibers.MAG_TO_CALIBER`, `MAG_CAPACITY`, `MAG_BASE_WEIGHT` — три карты, привязанные к предмету магазина, но лежат в модуле калибров.
- `IgstrelContent.validate` требует `caliber.magazineType` и обратное соответствие `MAG_TO_CALIBER`, то есть не даёт завести второй магазин на тот же калибр.
- `debugGiveMag` выбирает единственный `caliber.magazineType`.
- Из-за этого непонятно, как добавить магазин другой ёмкости и как назначить ему отдельную иконку.

## 2. Решения

### 2.1. Данные

Новый модуль **`shared/Igstrel/IgstrelMagazineTypes.lua`** — единственный источник данных о магазинах:

```lua
IgstrelMagazineTypes.ORDER = { "IgstrelMagPistol", ... }
IgstrelMagazineTypes.LIST = {
    IgstrelMagPistolExt = {
        id = "IgstrelMagPistolExt",
        itemType = "NizshiyIgstrel.IgstrelMagPistolExt", -- предмет в igstrel_items.txt
        caliberId = "Pistol",                            -- к какому калибру подходит
        capacity = 8,                                    -- патронов
        baseWeight = 0.45,                               -- кг без патронов
    },
}
```

- `id` = ключ в `LIST`; `itemType` = полный тип предмета (`NizshiyIgstrel.<Id>`), уникален.
- `caliberId` ссылается на `IgstrelCalibers.LIST[caliberId]`.
- `capacity` — целое > 0 (патронов), `baseWeight` — число > 0 (кг; вес с патронами считается как `baseWeight + ammo * weightPerRound` калибра).
- Название предмета — как обычно, в `ItemName.json` по `itemType` (в названии магазина имеет смысл указывать калибр/тип и ёмкость: «Магазин игстрела (пистолет, 8)»).
- Иконка — как у любого предмета: `Icon = <IconName>` в скрипте предмета + `common/media/textures/Item_<IconName>.png` 32×32. Если своей иконки пока нет — можно временно использовать общую `Icon = IgstrelMag` (файл `Item_IgstrelMag.png` уже есть).
- Хелперы: `get(id)`, `getByItemType(fullType)`, `list()`, `listByCaliber(caliberId)`, `orderIndex(id)`.

`IgstrelCalibers.lua` после разделения:
- в `LIST[caliber]` остаются `id`, `nameKey`, `piercingN`, `weightPerRound`, `ammoPrefix`;
- `magazineType`, `MAG_TO_CALIBER`, `MAG_CAPACITY`, `MAG_BASE_WEIGHT`, `forMagazine` **удаляются**;
- калибры и патроны по-прежнему связаны через `ammoPrefix` (`IgstrelAmmo.getItemType`).

`IgstrelMagazines.lua` (рантайм) читает определения из `IgstrelMagazineTypes`:
- `isMagazine(item)` / `getCaliber(item)` / `normalize` / `defaultData` — по `getByItemType(fullType)`;
- остальной API слотов/смены/веса не меняется.

Инварианты (проверяет `IgstrelContent.validate`):
- у каждого магазина `id` совпадает с ключом, `itemType` уникален и существует в скриптах (с `Icon` и `ItemName`);
- `caliberId` существует; `capacity` — целое > 0; `baseWeight` > 0;
- у каждого калибра есть минимум один магазин (`listByCaliber(caliberId)` не пуст);
- `ORDER` и `LIST` согласованы; удалённых/неизвестных ссылок нет.

### 2.2. Совместимость и сохранения

- Схема состояния оружия v2 не меняется: установленный магазин хранит в `item:getModData().Igstrel` `caliberId/ammoType/ammo/capacity/baseWeight`, которые при `normalize` берутся из `IgstrelMagazineTypes` по `itemType`.
- Тестовые предметы магазинов сохраняют прежние `itemType` (`IgstrelMagPistol`, `IgstrelMagRifleA`, `IgstrelMagRifleB`, `IgstrelMagRifleC`) и ёмкости/вес (5/0.3, 3/0.4, 3/0.4, 3/0.4), поэтому существующие сохранения v2 продолжают работать; данные просто переносятся в новый модуль.

### 2.3. UI и команды

- **Тултип магазина** уже показывает калибр, `ammo/capacity`, тип патронов и вес — менять не нужно, кроме отображения названия предмета (единый `ItemName`).
- **Контекстное меню слота магазина** перечисляет все магазины инвентаря, подходящие по калибру (`getCaliber(item) == state.caliberId`) — автоматически увидит новые магазины.
- **R-смена** ищет замену по калибру и типу патронов — автоматически увидит новые магазины.
- **Debug-пункт «выдать магазин (тест)»** превращается в подменю: для текущего калибра оружия перечисляются все определения из `IgstrelMagazineTypes.listByCaliber(state.caliberId)` (название из `ItemName`), выбор отправляет `debugGiveMag { weaponId, magType = itemType }`. Сервер валидирует `getByItemType`; без `magType` берёт первый магазин калибра.
- **Станция/торговля/лут** работают по конкретным `itemType` из `IgstrelEconomy.CATALOG` и `NizshiyIgstrel_Distributions.lua` — достаточно добавить туда новые магазины.

### 2.4. Иконки магазинов

Правило простое: **иконка привязана к предмету магазина, а не к калибру**.
- В `igstrel_items.txt`: `Icon = IgstrelMagPistolExt` (или любое имя).
- Файл: `Contents/mods/NizshiyIgstrel/common/media/textures/Item_IgstrelMagPistolExt.png`, 32×32 ARGB.
- Если отдельная иконка не нужна — `Icon = IgstrelMag` (общая заглушка).
- Для новых магазинов в этой ветке делаем отдельные иконки: базовые 4 магазина получают свои (`IgstrelMagPistol`, `IgstrelMagRifleA`, `IgstrelMagRifleB`, `IgstrelMagRifleC`), демо-магазины — свои; форма/цвет кодируют калибр, ёмкость показывается числом «пуль»/полосок. Скрипт-генератор `tools/make_mag_icon.ps1` (PowerShell + System.Drawing) создаёт такую иконку по параметрам (имя, цвет, число делений), чтобы не рисовать каждый раз вручную.

### 2.5. Демо-контент (проверка «разной ёмкости в одном калибре»)

Добавляем по одному альтернативному магазину (черновой баланс, легко поменять/удалить):
- `IgstrelMagPistolExt` — калибр `Pistol`, ёмкость 8, вес 0.45 кг, цена 65 кр.; `Icon = IgstrelMagPistolExt`; лут в `GunStorePistols`/`GunStoreMagsAmmo`.
- `IgstrelMagRifleAExt` — калибр `RifleA`, ёмкость 5, вес 0.5 кг, цена 80 кр.; `Icon = IgstrelMagRifleAExt`; лут в `GunStoreRifles`/`GunStoreMagsAmmo`/`ArmyStorageGuns`.
- Добавить оба в `IgstrelMagazineTypes.LIST/ORDER`, `igstrel_items.txt`, `ItemName.json` RU/EN, `IgstrelEconomy.CATALOG`, `NizshiyIgstrel_Distributions.lua`.
- Проверка: на пистолете с корпусом `PistolStd` (1 слот) магазины `IgstrelMagPistol` (5) и `IgstrelMagPistolExt` (8) взаимозаменяемы, оба подходят по калибру `Pistol`, различаются ёмкостью, весом, иконкой и ценой; на винтовке `RifleA` — `IgstrelMagRifleA` (3) и `IgstrelMagRifleAExt` (5).

## 3. Изменения по файлам

| Файл | Что меняется |
|---|---|
| `shared/Igstrel/IgstrelMagazineTypes.lua` | **новый**: реестр магазинов (`ORDER`, `LIST`, хелперы) |
| `shared/Igstrel/IgstrelCalibers.lua` | убрать `magazineType`, `MAG_TO_CALIBER`, `MAG_CAPACITY`, `MAG_BASE_WEIGHT`, `forMagazine` |
| `shared/Igstrel/IgstrelMagazines.lua` | require `IgstrelMagazineTypes`; `isMagazine`/`getCaliber`/`defaultData` через реестр |
| `shared/Igstrel/IgstrelContent.lua` | проверки калибров без магазинов; новая секция проверки магазинов; require нового модуля |
| `server/Igstrel/IgstrelServer.lua` | `debugGiveMag` по `magType`/реестру, fallback на первый магазин калибра |
| `client/Igstrel/IgstrelClient.lua` | подменю debug-выдачи магазинов по текущему калибру |
| `shared/Igstrel/IgstrelEconomy.lua` | +2 демо-магазина в `CATALOG` |
| `server/Items/NizshiyIgstrel_Distributions.lua` | +2 демо-магазина в лут |
| `scripts/igstrel_items.txt` | +2 демо-магазина; `Icon` для 4 базовых + 2 новых магазинов |
| `common/media/textures/Item_IgstrelMag*.png` | новые иконки магазинов (4 базовых + 2 демо) |
| `Translate/{RU,EN}/ItemName.json` | названия магазинов с ёмкостью, +2 демо-магазина |
| `docs/CONTENT_GUIDE.md`, `docs/templates/` | раздел «Магазины» под новый реестр; новый шаблон `magazine_entry.lua`; правки `caliber_entry.lua`, `item_scripts.txt`, README шаблонов |
| `README.md`, `docs/PLAN.md`, `docs/SLOTS_CHECKLIST.md` | структура/статус/чек-лист под разделённые магазины |
| `tools/make_mag_icon.ps1` | **новый** генератор 32×32 иконок магазинов (имя/цвет/деления) |

## 4. Этапы (шаги)

### Шаг 1. Реестр магазинов и калибры без магазинов
- Создать `IgstrelMagazineTypes.lua` с 4 базовыми магазинами.
- Убрать магазинные поля/карты из `IgstrelCalibers.lua`.
- Перевести `IgstrelMagazines.lua` на реестр (`isMagazine`, `getCaliber`, `defaultData`).
- Проверка: офлайн-компилятор Lua (`failures=0`); поиск по коду не находит ссылок на старые поля/карты.
- Коммит.

### Шаг 2. Сервер, клиент и автопроверка
- `debugGiveMag` + подменю в `IgstrelClient`.
- `IgstrelContent.validate`: калибры без `magazineType`; секция магазинов (ORDER/LIST, itemType уникален, предмет+Icon+ItemName, caliberId, capacity, baseWeight, у каждого калибра есть магазин).
- Проверка: офлайн-компилятор; ручная сверка, что `contentCheck` не ругается на 4 базовых магазина.
- Коммит.

### Шаг 3. Демо-магазины и иконки
- Сгенерировать иконки: 4 базовых магазина получают `Icon = IgstrelMagPistol/RifleA/RifleB/RifleC`; добавить `tools/make_mag_icon.ps1`.
- Добавить `IgstrelMagPistolExt` (Pistol, 8, 0.45) и `IgstrelMagRifleAExt` (RifleA, 5, 0.5) в реестр, скрипты, иконки, `ItemName`, каталог, лут.
- Проверка: офлайн-компилятор; сверка 1:1 `item` ↔ `ItemName` ↔ иконки.
- Коммит.

### Шаг 4. Документация и шаблоны
- Обновить `CONTENT_GUIDE.md` §2 (магазин как отдельная запись, несколько магазинов на калибр, иконки, вес/ёмкость, пример добавления второго магазина).
- Добавить `docs/templates/magazine_entry.lua`; обновить `caliber_entry.lua`, `item_scripts.txt`, `templates/README.md`.
- Обновить `README.md`, `docs/PLAN.md`, `docs/SLOTS_CHECKLIST.md`.
- Коммит.

### Шаг 5. Проверка в игре и приёмка
- Новый мир (или существующий тестовый v2 — данные магазинов должны нормализоваться).
- В логе: `contentCheck OK errors=0 warnings=0`; ошибок Lua нет.
- Проверить:
  - выдача магазинов через debug-подменю (видны `Pistol 5` и `Pistol 8` / `RifleA 3` и `RifleA 5`);
  - оба магазина Pistol вставляются в `PistolStd`/`PistolDual`, стрельба, R-смена и fallback работают между магазинами разной ёмкости;
  - `IgstrelMagPistolExt` снаряжается на станции до 8, вес в инвентаре = `0.45 + ammo * 0.02`, тултип/название/иконка различаются;
  - RifleA: оба магазина в `RifleStd`/`RifleDual`, `contentCheck` проходит;
  - старые магазины `RifleB`/`RifleC` работают как раньше, при смене калибра возвращаются в инвентарь;
  - save/load: магазины разной ёмкости сохраняют ёмкость/патроны/вес.
- После проверки — merge в `dev` (выполнено: `570dd00`; по логу проверки `contentCheck OK errors=0 warnings=0`, выданы `IgstrelMagRifleA` и `IgstrelMagRifleAExt`, загрузка на станции 5 и 3 патр., выстрелы, R-смена/снятие).

## 5. Риски и примечания

- Ветка `feature/pack-compiler` (отдельная) содержит загрузчик паков `IgstrelPacks.lua`, который тоже знает про `MAG_TO_CALIBER`/`MAG_CAPACITY`/`MAG_BASE_WEIGHT` и `caliber.magazineType`. Её нужно будет обновить под `IgstrelMagazineTypes` после слияния этой ветки в `dev`.
- Старые сохранения v1 не поддерживаются; v2-сохранения с прежними четырьмя магазинами продолжают работать, т.к. их `itemType` и параметры сохранены.
- Балансные числа демо-магазинов (8 патронов / 0.45 кг / 65 кр.; 5 патронов / 0.5 кг / 80 кр.) — черновые, меняются в данных без правки кода.
