# Шаблоны для добавления контента

Заготовки для копирования при добавлении модов, калибров, магазинов, патронов, АКБ и корпусов.
Полное описание полей и логики — в [`../CONTENT_GUIDE.md`](../CONTENT_GUIDE.md).
После правок запустите в игре debug-пункт **«Igstrel: проверить контент»** (или смотрите
`[Igstrel] contentCheck ...` в `console.txt` при загрузке) — автопроверка сверит данные,
предметы, иконки и переводы.

## Файлы шаблонов

| Файл | Что внутри | Куда копировать |
|---|---|---|
| `mod_entry.lua` | запись нового мода/навесного | `shared/Igstrel/IgstrelMods.lua` (`ORDER` + `LIST`) |
| `caliber_entry.lua` | новый калибр (патрон) + мод-калибр | `IgstrelCalibers.lua`, `IgstrelBodies.lua`, `IgstrelMods.lua` |
| `magazine_entry.lua` | новый магазин (в т.ч. второй магазин того же калибра) | `shared/Igstrel/IgstrelMagazineTypes.lua` (`ORDER` + `LIST`) |
| `ammo_entry.lua` | новый тип патрона (`extends` + `effects`: урон, броня, поджог, взрыв…) | `shared/Igstrel/IgstrelAmmo.lua` (`ORDER` + `TYPES` или `defineType`) |
| `body_entry.lua` | новый корпус | `IgstrelBodies.lua` |
| `item_scripts.txt` | скрипты предметов (мод, магазин, патроны, АКБ, корпус, станция) | `42.23/media/scripts/igstrel_items.txt` |
| `translations.txt` | ключи переводов RU/EN | `shared/Translate/{RU,EN}/ItemName.json` и `IG_UI.json` |

## Порядок работы (кратко)

1. Замените плейсхолдеры `<Name>`, `<mod_id>`, `<id>`, `<Имя>` и т.п. на свои значения
   (ID — только `A-Za-z0-9_.-`, строчные имена файлов).
2. Вставьте блоки данных в соответствующие Lua-файлы (см. таблицу).
3. Добавьте скрипты предметов в `igstrel_items.txt` (важно: `base:weaponpart` + верные
   `PartType` / `MountOn` для магазинов, АКБ и корпусов).
4. Положите иконки `Item_<Icon>.png` (32×32) в `common/media/textures/`.
5. Добавьте переводы в RU и EN (`ItemName.json` — ключ = полный тип, `IG_UI.json` — `IGUI_Igstrel_*`).
6. При необходимости добавьте цены в `IgstrelEconomy.CATALOG` и лут в
   `server/Items/NizshiyIgstrel_Distributions.lua`.
7. Загрузите игру, проверьте `contentCheck` в логе и новый контент в debug-спавне/окнах.

## Плейсхолдеры

- `<Name>` — имя в CamelCase без пробелов (например, `CoilBalanced`).
- `<id>` — ID предмета/мода (например, `igstrelmodcoilbalanced` не подходит для модов — используйте `IgstrelModCoilBalanced`; для предметов — `Igstrel...`).
- `<mod_id>` — ID мода (`IgstrelMod<Name>`).
- `<Имя>` / `<Name text>` — отображаемое имя для переводов.
- `<branch>` — ветка: `emitter`, `coil`, `power`, `stabilizer`, `caliber`, `muzzle`, `scope`, `stock`.
- `slotType` — тип слота мода/навесного: `mod` (универсальный), `muzzle`, `scope`, `stock` и т.п.; лимит берётся из `body.slots[slotType]`.
- `<TargetC>` — калибр, на который переводит мод-калибр (`RifleB`, `RifleC`, `RifleD`, …).
