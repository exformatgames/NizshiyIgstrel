# Чек-лист Mod-2: система модификаций

Статус: **проверено в игре 24.12.2026** (выдержка лога — `docs/research/mod2/console-excerpt-2026-12-24.txt`).
Границы этапа — [`PLAN.md`](PLAN.md) §8, [`MODIFICATIONS.md`](MODIFICATIONS.md) §3–§5, §9.

## 1. Что реализовано

### Данные дерева модов (`shared/Igstrel/IgstrelMods.lua`)

- 9 стартовых модов (`ORDER`, `LIST`): ветки `emitter` (Tuned / Eco / AP), `coil` (Efficient / Overdrive), `power` (BatteryHolder / BatteryHolderII / BatteryHotSwap), `stabilizer` (Stabilizer).
- Поля: `requiresAll`, `requiresAny`, `conflicts`, `exclusiveGroup`, `compatibleBodies` (EmitterAP — только винтовочные корпуса), `hotSwap`, `fieldTool`, `costModifierPercent`, `batterySlot`, `allowBatterySwapInCombat`, `descriptionKey`, `branchKey`.
- `IgstrelEnergy`: `getCostModifiersFromMods`, `getShotCostWithMods` (для предпросмотра `C`), `getShotCost` учитывает установленные моды.

### Установка/снятие (`shared/Igstrel/IgstrelInstall.lua`)

- Режимы:
  - `station` — любые совместимые моды; пока (до Mod-4) доступен в debug-режиме (`STATION_ACCESS_DEBUG`) как «Станция (тест)»; при отключённом debug — `station_required`;
  - `field` — только `hotSwap = true`; при `fieldTool = "screwdriver"` нужна не сломанная отвёртка (тег `ItemTag.SCREWDRIVER`, проверка через `getFirstTagEvalRecurse`);
  - `electrical` — при `Perks.Electricity >= 5` (настраивается `ELECTRICAL_LEVEL_THRESHOLD`, отключается `ELECTRICAL_MODE_ENABLED`) доступны любые операции как на станции, без отвёртки и hot-swap.
- Проверки: платформа/корпус/калибр, зависимости (`requiresAll`, `requiresAny`), конфликты и `exclusiveGroup`; снятие блокируется, если от мода зависят другие установленные моды (`dependency`).
- `canSwapBody` — валидация смены корпуса для будущего Mod-3 (корпус существует, та же платформа, калибр и установленные моды совместимы, режим station/electrical).
- Контракты продублированы на `IgstrelMods.canInstall/install/canRemove/remove/canSwapBody` и `IgstrelEnergy.canSwapBattery` (MODIFICATIONS §3, §5).

### Батарейные держатели и АКБ

- `IgstrelBattery15/30/45` переведены в `base:weaponpart` (`PartType = IgstrelBattery`, `MountOn` на оба ствола). Слоты: `IgstrelBattery` (BatteryHolder), `IgstrelBattery2` (BatteryHolderII); перед attach в слот 2 предмету выставляется `PartType` слота (`setPartType`).
- Состояние АКБ — `modData.Igstrel = { version = 1, capacity, charge }` в сотых (3000 = 30 ед.); заряд тратится в `IgstrelEnergy.applyShot`, читается в `getSources`/`readBattery`.
- `canSwapBattery(weapon, holderId, inCombat, player)`: держатель установлен; в бою замена разрешена только с `IgstrelModBatteryHotSwap`. «В бою» — эвристика: `isAttacking()` / `isAttackStarted()` / `isAiming()` (открытый вопрос MODIFICATIONS §11.5).
- `attachBattery` / `detachBattery`: АКБ изымается из инвентаря при установке и возвращается при снятии; снятие заряженной АКБ сохраняет её заряд; при снятии мода-держателя АКБ из его слота возвращается в инвентарь.
- `getSources` уже отдаёт встроенную АКБ + все заряженные АКБ в установленных держателях; выстрел делит `C` между ними (например, `alloc={builtin:50,IgstrelBattery:50}`).

### Серверные команды (D3)

- `installMod`, `removeMod` (`weaponId`, `modId`, `mode`), `attachBattery`, `detachBattery` (`weaponId`, `slot`, `batteryId`), `debugGiveBattery` (`capacity`), плюс `debugGiveMag`/`debugFillMag`; валидация на сервере, снимок `state` + `batteries` уходит клиенту (`onServerState` обновляет локальные `modData` и окно модов).

### UI

- **Окно модов** (`client/Igstrel/IgstrelModsUI.lua`): `ISCollapsableWindow` + `ISScrollingListBox` + `ISButton`; открывается из контекстного меню оружия «Модификации». Вверху переключатель режима («Поле» / «Станция (тест)» / «Электрика»), список модов с цветом и причиной недоступности, панель предпросмотра (режим, текущий `C`, суммарный заряд и число источников, описание мода, зависимости, конфликты, предпросмотр `C: было -> станет`, эффекты слота АКБ/hot-swap/отвёртки, доступность в выбранном режиме), кнопки «Установить», «Снять», «Обновить», «Закрыть».
- В режиме «Поле» установка/снятие выполняется коротким тайм-действием `ISIgstrelModAction` (`client/Igstrel/IgstrelActions.lua`, 25 тиков): перепроверяет `canInstall`/`canRemove` каждый тик (отвёртка, зависимости, оружие) и отменяется при изменении условий; `station`/`electrical` применяются сразу.
- **Контекстное меню оружия**: добавлены «Модификации», подменю «Доп. АКБ» (для установленных держателей: «Вставить АКБ» со списком АКБ из инвентаря / «Вынуть АКБ» с зарядом), debug-пункты «выдать АКБ (тест)» 15/30/45.
- **Тултип оружия**: добавлена строка «Моды: ...»; доп. АКБ и суммарный заряд показываются из `getSources`.
- **Иконки модов**: 9 отдельных заглушек 32×32 (`Item_IgstrelModEmitterTuned.png`, `…EmitterEco`, `…EmitterAP`, `…CoilEfficient`, `…CoilOverdrive`, `…BatteryHolder`, `…BatteryHolderII`, `…BatteryHotSwap`, `…Stabilizer`) с цветом и символом ветки; в скриптах `Icon` обновлён.
- **Переводы RU/EN**: 120 ключей `IG_UI.json` (ветки, описания модов, причины, режимы, UI, АКБ, отладка).

### Вне рамок Mod-2

- Физические предметы модов (ломать/тратить при установке) и экономика — открытый вопрос (MODIFICATIONS §11.7, Mod-4); в Mod-2 моды ставятся из дерева, «снятые моды не расходуются».
- Эффекты модов на урон/отдачу/стабилизацию (кроме `C` и слотов АКБ) — данные в `IgstrelMods`, применение к статам после баланса.
- Полноценная станция и её объект — Mod-4; сейчас `station`-режим доступен как «Станция (тест)» при `DEBUG`.

## 2. Как проверить в игре

Подготовка: в тестовом мире иметь `NizshiyIgstrel.Igstrel`; для полевых тестов — `Base.Screwdriver` в инвентаре (и вариант без него); для электрики — персонажа с `Perks.Electricity >= 5` (можно выдать навык в debug).

1. **Загрузка.** `console.txt`: `hooks installed`, `client/server lua-load ok`, без ошибок Lua. ПКМ по `Игстрел` → «Модификации (Игстрел)» — окно открывается, по умолчанию режим «Станция (тест)», в логе `[Igstrel] mods window open ...`.
2. **Предпросмотр и установка (станция).** Выбрать «Настроенный эмиттер»: в предпросмотре `C: 1.0 -> 1.2`, «доступен». «Установить» → в логе `installMod ... mod=IgstrelModEmitterTuned mode=station cost=120 ... installed=true`; тултип оружия: `C 1.2 ед.`, «Моды: Настроенный эмиттер»; в списке строка «установлен».
3. **Конфликты.** «Экономный эмиттер» при установленном Tuned: строка «недоступен: конфликт…», кнопка «Установить» неактивна. «Снять» Tuned → `removeMod ... installed=false`, `C` вернулся к `1.0`; установить Eco → `C 0.85`.
4. **Поле и отвёртка.** Режим «Поле»: Tuned (`fieldTool = none`) ставится без отвёртки (тайм-действие ~1 с, затем `installMod ... mode=field`); Eco без отвёртки — «нужна отвёртка»; с отвёрткой в инвентаре — тайм-действие и установка; выбросить отвёртку во время действия — действие отменяется. EmitterAP/CoilOverdrive/BatteryHolderII/BatteryHotSwap в поле — «только на станции».
5. **Электрика.** Без `Electricity 5+` кнопка «Электрика» неактивна. С навыком 5+ — активна; в режиме «Электрика» ставятся/снимаются любые моды (включая non-hotSwap и требующие отвёртку) без отвёртки.
6. **Корпус/калибр.** На пистолете `EmitterAP` — «не подходит корпус»; на `IgstrelMk2` при установленном Tuned — доступен (станция). CoilOverdrive без BatteryHolder — «не выполнены зависимости»; после установки BatteryHolder — устанавливается (Tuned + BatteryHolder); попытка снять Tuned или BatteryHolder при установленном Overdrive — «от него зависят другие моды» (сначала снять Overdrive).
7. **АКБ.** ПКМ по оружию → «Igstrel: выдать АКБ (тест)» → 30 (или 15/45); установить `BatteryHolder` (станция) → в контекстном меню появилось «Доп. АКБ» → «Вставить АКБ — Батарейный держатель» → выбрать АКБ 30. В логе `attachBattery ... charge=3000/3000 ... inCombat=false`. Тултип: встроенная `30.0/30.0`, доп. АКБ `30.0/30.0`, всего `60.0/60.0 (2)`.
8. **Выстрел с двумя источниками.** Зарядить/вставить магазин, выстрелить: в логе `shot ... cost=100 alloc={builtin:50,IgstrelBattery:50} builtin=2950/3000`; заряд АКБ в тултипе уменьшился до `29.5/30.0`. С Tuned (`C=120`) — `alloc={builtin:60,IgstrelBattery:60}`; с Eco (`C=85`) — `alloc={builtin:43,IgstrelBattery:42}`.
9. **Снятие/замена АКБ.** «Вынуть АКБ» → АКБ в инвентаре с остатком заряда (тултип), слот пуст, источников снова 1. Установить `BatteryHolderII` (станция, при установленном BatteryHolder) → в меню два слота; вставить две АКБ → 3 источника, `alloc` на 3 доли (`{builtin:34,IgstrelBattery:33,IgstrelBattery2:33}` при `C=100`). Снять `BatteryHolder` с вставленной АКБ → АКБ вернулась в инвентарь.
10. **Бой.** В состоянии атаки/прицеливания (в бою) без `BatteryHotSwap` вставка/изъятие АКБ отклоняется (`battery_in_combat`, пункты меню неактивны). Установить `BatteryHotSwap` (станция, требует BatteryHolder) → замена АКБ в бою проходит (`inCombat=true`).
11. **Сохранение/загрузка.** После установки модов и АКБ сохранить/выйти/загрузить: установленные моды, `C`, заряд встроенной и доп. АКБ сохранились; окно модов и тултипы показывают то же состояние.
12. **Повторный самотест энергии.** ПКМ → «Igstrel: самотест энергии» → `selfTest passed 16/16`.

## 3. Результаты проверки (24.12.2026)

Подтверждено по `console.txt` (см. `docs/research/mod2/console-excerpt-2026-12-24.txt`), ошибок Lua/скриптов по моду нет:

- окно модов открывается для `Igstrel` и `IgstrelMk2` (`mods window open ... mode=station width=680 height=560`);
- установка/снятие меняют `C`: `installMod EmitterTuned ... cost=120`, `removeMod EmitterTuned ... cost=100`, `installMod EmitterEco ... cost=85`, `removeMod EmitterEco ... cost=100`; устанавливаются `BatteryHolder` (100), `BatteryHolderII`, `BatteryHotSwap`, `Stabilizer` (120), `CoilOverdrive` (160), `EmitterAP` (185) — зависимости и конфликты отработали (Eco снят перед Tuned);
- АКБ: `attachBattery ... IgstrelBattery45 charge=4500/4500 inCombat=false` в слоты `IgstrelBattery` и `IgstrelBattery2`, `detachBattery` возвращает АКБ;
- выстрел с тремя источниками: `shot ... cost=185 alloc={builtin:62,IgstrelBattery:62,IgstrelBattery2:61}` (детерминированный остаток первому источнику), `builtin` уменьшается на 62 за выстрел; магазин `ammoLeft` 3→0, затем `canShoot=false reason=empty_magazine`;
- `selfTest passed 16/16` после всех изменений.

## 4. Известные ограничения Mod-2

- `station`-режим доступен только как «Станция (тест)» при `DEBUG` (до Mod-4).
- Эффекты модов на урон/отдачу/стабилизацию не применяются к ванильным статам — только `C` и слоты АКБ (остальное — после баланса).
- «В бою» — эвристика по состоянию атаки/прицеливания; уточнение — в Mod-4.
- Смена корпуса только валидируется (`canSwapBody`), исполнение и предметы корпусов — Mod-3.
- MP-синхронизация новых команд проверяется на втором клиенте в Mod-4.
