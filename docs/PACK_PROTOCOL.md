# Протокол данных мод-паков `IgstrelPacks` (v2)

Контракт между компилятором паков и загрузчиком базового мода
(`shared/Igstrel/IgstrelPacks.lua`). Пак кладёт в глобальный реестр одну таблицу:

```lua
IgstrelPacks = IgstrelPacks or {}
IgstrelPacks["<PackId>"] = {
    protocolVersion = 2,
    mods = { ORDER = { ... }, LIST = { ... } },
    bodies = { LIST = { ... } },
    calibers = { LIST = { ... } },
    magazines = { ORDER = { ... }, LIST = { ... } },
    ammo = { TYPES = { ... }, ORDER = { ... } },
    batteries = { CAPACITIES = { ... }, ITEM_BY_CAPACITY = { ... } },
    economy = { CATALOG = { { itemType = "...", price = 80, category = "mod" } } },
}
```

Секции необязательны; внутри записи — те же поля, что в таблицах базы. Лут в
этот файл не входит: для него будет отдельный
`server/Items/<PackId>_Distributions.lua`.

## Что с чем сливается

| Поле пака | Таблица базы |
|---|---|
| `mods.ORDER`, `mods.LIST` | `IgstrelMods.ORDER`, `IgstrelMods.LIST` |
| `bodies.LIST` | `IgstrelBodies.LIST` |
| `calibers.LIST` | `IgstrelCalibers.LIST` |
| `magazines.ORDER`, `magazines.LIST` | `IgstrelMagazineTypes.ORDER`, `IgstrelMagazineTypes.LIST` |
| `ammo.TYPES`, `ammo.ORDER` | `IgstrelAmmo.TYPES`, `IgstrelAmmo.ORDER` |
| `batteries.CAPACITIES` | `IgstrelConfig.BATTERY_CAPACITIES` |
| `batteries.ITEM_BY_CAPACITY` | `IgstrelConfig.BATTERY_ITEM_BY_CAPACITY` |
| `economy.CATALOG` | дописывается в `IgstrelEconomy.CATALOG` |

Магазины — отдельная сущность (`magazines`): запись `LIST[id]` = `{ id,
itemType, caliberId, capacity, baseWeight }`. Калибр больше не содержит
`magazineType`; устаревшие карты `MAG_TO_CALIBER` / `MAG_CAPACITY` /
`MAG_BASE_WEIGHT` не поддерживаются и не сливаются.

Ключи `CAPACITIES`, `ITEM_BY_CAPACITY` и значения `itemType` — полные типы
вида `NizshiyIgstrel.<Id>`. Ёмкости АКБ в Lua-таблицах — в **сотых долях
единицы**: `capacityUnits = 60` из `pack.json` → `6000`. Каталог экономики —
массив `{ itemType, price, category }`.

## Применение

- `IgstrelPacks.apply()` вызывает и `IgstrelClient.lua`, и `IgstrelServer.lua`
  после загрузки всех shared-файлов, до использования данных и до
  `IgstrelContent.report()`.
- Вызов идемпотентен; результат — `ok, report`, где
  `report = { ok, applied, skipped, issues }`. `IgstrelPacks.getReport()` —
  последний отчёт. `issues` имеют вид `{ severity, code, packId, message }`.
- Паки применяются в порядке сортировки `packId`, независимо от порядка
  загрузки файлов. Один и тот же `packId` должен быть зарегистрирован один раз.
- `protocolVersion` отсутствует или не равен `2` → предупреждение
  `unsupported_protocol`, пак пропускается.
- Коллизия с базой или уже принятым паком → ошибка, **весь пак пропускается**
  (ни одна секция не применяется). Проверяются:
  - ID сущностей: `mods.LIST`/`ORDER`, `bodies.LIST`, `calibers.LIST`,
    `magazines.LIST`/`ORDER`, `ammo.TYPES`/`ORDER`;
  - типы предметов: `itemType` модов, корпусов и магазинов, типы предметов АКБ,
    а также вычисленные типы патронов
    `NizshiyIgstrel.IgstrelAmmo<ammoPrefix><AmmoTypeId>` для новых калибров и
    новых типов патронов;
  - числовые ёмкости АКБ;
  - повторные записи `economy.CATALOG` по `itemType`.
- Битые контейнеры (не таблица/не массив, дыры в массиве, дубли в `ORDER`)
  дают ошибку `malformed_pack` или `duplicate_order_entry`; пак пропускается
  без изменения таблиц базы.

Помимо данных `IgstrelPacks`, компилятор генерирует для пакета с калибрами:
- `42.23/media/registries.lua` — `AmmoType.register("nizshiyigstrel:bullets_<ammoPrefix snake>", "NizshiyIgstrel.IgstrelAmmo<ammoPrefix>Simple")` для каждого калибра пака (один тип PZ на калибр; конкретные типы игл остаются в `IgstrelAmmo`);
- `42.23/media/scripts/<PackId>_physics.txt` — `physicsHitReaction` с тем же id (импульсы как у 9мм для пистолетных корпусов, как у 5.56 для винтовочных).

Загрузчик проверяет только структуру и коллизии. Смысловые правила (ссылки на
моды/корпуса/калибры, допустимые `modifiers`/`slotType`/`grant`, наличие
предметов и переводов, вес, цены) проверяются штатным
`IgstrelContent.validate()`, который выполняется уже после слияния.

Регрессионные тесты загрузчика — [`tools/igstrel-pack/test/lua/`](../tools/igstrel-pack/test/lua/README.md).
