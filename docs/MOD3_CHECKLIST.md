# Чек-лист Mod-3: корпуса, калибры, сдвоенный магазин

Статус: **проверено в игре 24.12.2026** (выдержка лога — `docs/research/mod3/console-excerpt-2026-12-24.txt`).
Границы этапа — [`PLAN.md`](PLAN.md) §8, [`MODIFICATIONS.md`](MODIFICATIONS.md) §4, §6, §9, RULES §1–§5.

## 1. Что реализовано

### Корпуса (смена корпуса)

- `IgstrelBodies` (4 корпуса: `IgstrelBodyPistolStd`, `IgstrelBodyPistolDual`, `IgstrelBodyRifleStd`, `IgstrelBodyRifleDual`) — параметры: платформа, калибры, `dualMagazine`, `allowRemoveLoadedMag`, ветки; добавлены `nameKey` для UI/логов.
- Тело оружия — физический `WeaponPart` в слоте `IgstrelBody` (`PartType = IgstrelBody`); при смене корпуса старый корпус возвращается в инвентарь (для стартового «неявного» корпуса создаётся его предмет), новый предмет корпуса изымается из инвентаря и прикрепляется.
- `IgstrelInstall.canSwapBody(weapon, bodyId, mode, player)` — проверки: корпус существует, та же платформа, не совпадает с текущим, режим `station`/`electrical` (станция пока в debug-режиме до Mod-4), текущий калибр поддерживается корпусом, установленные моды совместимы с новым корпусом/калибром, при переходе на корпус без сдвоенного магазина доп. магазин (`IgstrelMag2`) должен быть снят (`secondary_magazine_installed`).
- `IgstrelInstall.swapBody(player, weapon, bodyItem, mode)` — серверное исполнение; при снятии сдвоенного корпуса `dualMode` сбрасывается в `first`.
- Контекстное меню оружия: «Сменить корпус» → список подходящих корпусов из инвентаря (с причиной недоступности); debug-пункт «Igstrel: выдать корпус (тест)» (Std/Dual нужной платформы).
- Серверная команда `swapBody` (`weaponId`, `bodyItemId`, `mode`), `debugGiveBody` (`bodyId`); в лог: `swapBody weapon=... body=... caliber=... mode=...`.

### Калибры винтовки (ветка калибров)

- `IgstrelCalibers`: добавлены `RifleB` (N=3, магазин `IgstrelMagRifleB`, ёмкость 3) и `RifleC` (N=4, `IgstrelMagRifleC`, ёмкость 3); `MAG_TO_CALIBER` обновлён.
- Новые предметы: магазины `IgstrelMagRifleB`/`IgstrelMagRifleC` (`base:weaponpart`, `PartType=IgstrelMag`, `MountOn` винтовка), патроны `IgstrelAmmoRifleB*`/`IgstrelAmmoRifleC*` (4 типа × 2 калибра, `base:normal`), предметы модов `IgstrelModCaliberRifleB/C`; переводы `ItemName` RU/EN (40 предметов).
- Моды ветки `caliber`: `IgstrelModCaliberRifleB` (требует корпус `RifleStd`/`RifleDual`, конфликтует с `RifleC`, только станция/электрика), `IgstrelModCaliberRifleC` (только `RifleDual`, конфликт с `RifleB`); `exclusiveGroup = "caliber"`, `caliberId = "RifleB"|"RifleC"`, `hotSwap = false`; иконки 32×32 (`Item_IgstrelModCaliberRifleB/C.png`).
- `IgstrelInstall.install` для мода-калибра выставляет `state.caliberId` и возвращает в инвентарь магазины старого калибра из обоих слотов (`IgstrelInstall.applyCaliber`); `remove` возвращает калибр по умолчанию корпуса (`RifleA`) и также снимает неподходящие магазины. `IgstrelState.normalize` поддерживает согласованность `caliberId` ↔ установленный мод-калибр ↔ поддерживаемые корпусом калибры (неподдерживаемый мод-калибр снимается).
- Пистолетный калибр фиксирован (`Pistol`), смена недоступна.
- Окно модов показывает моды калибров в ветке «Калибры» с предпросмотром `Калибр: A -> B`; `canSwapBody` учитывает совместимость модов с новым корпусом.

### Сдвоенный магазин и три режима

- Слоты: `IgstrelMag` (основной) и `IgstrelMag2` (дополнительный, только при `body.dualMagazine = true`); перед attach магазину выставляется `PartType` слота (`setPartType`), при снятии возвращается `IgstrelMag`. `attachFromInventory`/`detachToInventory`/`getSlot`/`consumeRound` принимают слот.
- `state.dualMode` = `first` / `second` / `alternate` (+ `dualNext` = `primary`/`secondary` для поочерёдности; нормализуется в `IgstrelState`). Переключение — контекстное меню «Режим сдвоенного магазина» (только для сдвоенного корпуса), серверная команда `setDualMode` (`first|second|alternate`); при смене режима `dualNext` сбрасывается в `primary`.
- Выбор магазина на выстрел (`IgstrelMagazines.getActive`): `first` — только основной; `second` — только дополнительный (если пуст/отсутствует — выстрела нет); `alternate` — по `dualNext`, при пустом/отсутствующем выбранном берётся другой; после выстрела в `alternate` `dualNext` переключается на другой слот. `C` от режима не зависит.
- Снятие/замена магазина (`IgstrelMagazines.canDetachFromSlot`, `swapMag`/`removeMag` с параметром `slot`):
  - пустой магазин снимается всегда;
  - непустой снимается только на корпусе со `dualMagazine` и `allowRemoveLoadedMag = true` и только когда установлены оба магазина (основной и дополнительный); иначе `magazine_not_empty`;
  - снятый/заменённый магазин уходит в инвентарь с остатком патронов.
- Контекстное меню оружия: для сдвоенного корпуса — отдельные подменю «Основной магазин» и «Доп. магазин» (вставка/замена/снятие), для обычного — «Сменить магазин» как раньше; в режиме `second` магазины другого калибра не подходят (список по текущему калибру).
- Тултип оружия: для сдвоенного корпуса — строки «Осн. магазин», «Доп. магазин» и «Режим магазинов»; готовность к выстрелу считается по активному магазину (`getActive`) и `planShot`.
- Снимок состояния (`buildSnapshot`) содержит `mag`, `mag2`, `activeSlot`, `canFire`/`reason`; `onServerState` обновляет оба слота магазинов на клиенте.
- Лог выстрела: `shot weapon=... slot=IgstrelMag|IgstrelMag2 ... dualMode=... dualNext=...`.

### Переводы и UI

- `IG_UI.json` RU/EN: 149 ключей (калибры RifleB/C, ветка «Калибры», моды калибров и описания, названия корпусов, сдвоенный режим, слоты магазинов, смена корпуса, причины `dual_not_supported`, `secondary_magazine_installed`, `body_not_in_inventory`, `wrong_slot`, `caliber_not_supported`).
- `ItemName.json` RU/EN: 40 предметов.

## 2. Как проверить в игре

Подготовка: `NizshiyIgstrel.Igstrel` и/или `NizshiyIgstrel.IgstrelMk2` в инвентаре; для магазинов/АКБ удобны debug-пункты контекстного меню.

1. **Загрузка.** `console.txt`: `client/server lua-load ok`, без ошибок Lua; старые предметы и новые (`IgstrelMagRifleB`, `IgstrelMagRifleC`, патроны RifleB/C, моды калибров) видны в debug-спавне, переводы и иконки на месте.
2. **Смена корпуса (пистолет).** ПКМ по `Игстрел` → «Igstrel: выдать корпус (тест)» → `Пистолет, сдвоенный магазин`. В инвентаре появится `IgstrelBodyPistolDual`; ПКМ по оружию → «Сменить корпус» → выбрать сдвоенный. В логе `swapBody weapon=NizshiyIgstrel.Igstrel body=IgstrelBodyPistolDual caliber=Pistol mode=station`; в инвентаре появился старый корпус `IgstrelBodyPistolStd`; тултип показывает «Осн. магазин», «Доп. магазин», «Режим магазинов: Только первый».
3. **Сдвоенный магазин.** Выдать/заполнить два магазина `IgstrelMagPistol` (например, разными типами патронов), вставить один в «Основной магазин», второй в «Доп. магазин». Тултип: `5/5 Простой` в основном и `5/5 Зажигательный` в дополнительном.
4. **Режимы.** «Режим сдвоенного магазина» → «Только второй»: выстрел идёт из дополнительного (`shot ... slot=IgstrelMag2`), основной не расходуется. Переключить на «Только первый» — стреляет основной. Переключить на «Поочерёдно» — выстрелы чередуются (`slot=IgstrelMag`, затем `slot=IgstrelMag2`, затем снова `slot=IgstrelMag`; в логе `dualNext` меняется). Если один магазин пуст, в «Поочерёдно» выстрелы идут из непустого; в режимах «Только первый/второй» при пустом целевом — `canShoot=false reason=empty_magazine`.
5. **Снятие/замена.** Пустой магазин снимается в любом режиме. Непустой при двух установленных на сдвоенном корпусе — снимается (пункт «Снять магазин» активен, магазин возвращается в инвентарь с остатком патронов). Непустой при одном установленном (или на обычном корпусе) — пункт заблокирован с причиной `magazine_not_empty`. На обычном корпусе `IgstrelBodyPistolStd` подменю «Доп. магазин» и «Режим сдвоенного магазина» отсутствуют.
6. **Возврат на обычный корпус.** При установленном доп. магазине «Сменить корпус» → `IgstrelBodyPistolStd` — пункт заблокирован `secondary_magazine_installed`. Снять доп. магазин (пустой или при двух установленных) → смена корпуса проходит, доп. магазин возвращается в инвентарь, `dualMode` сбрасывается в «Только первый».
7. **Калибры винтовки.** Для `IgstrelMk2`: выдать корпус `IgstrelBodyRifleDual` (debug), сменить корпус (старый `RifleStd` уйдёт в инвентарь). В окне модов ветка «Калибры»: `Калибр винтовки B` доступен на `RifleStd`/`RifleDual`, `Калибр винтовки C` — только на `RifleDual`; предпросмотр `Калибр: Винтовочный A -> Винтовочный B`. Установить `CaliberRifleB`: в логе `installMod ... mod=IgstrelModCaliberRifleB mode=station ...`, тултип/магазины: подходящие магазины теперь `IgstrelMagRifleB`; старые `IgstrelMagRifleA` (если были вставлены) вернулись в инвентарь и в списке «Сменить магазин» не показываются. Выдать/заполнить `IgstrelMagRifleB` (debug-пункт «выдать магазин» даёт магазин текущего калибра), вставить, выстрелить — `shot ... slot=IgstrelMag ...`.
8. **Смена калибра и обратно.** Снять `CaliberRifleB` → калибр `RifleA`, магазины B вернулись в инвентарь. Установить `CaliberRifleC` на `RifleDual` → калибр C (`IgstrelMagRifleC`). Попытка установить `CaliberRifleB` при установленном C — конфликт; `CaliberRifleB` на `RifleStd` доступен, `CaliberRifleC` на `RifleStd` — «не подходит корпус». На `IgstrelBodyRifleStd` с калибром C перейти нельзя (`incompatible_caliber`/`mods_incompatible`).
9. **Пистолет.** Для `Igstrel` моды калибров недоступны (`incompatible_body`), калибр всегда `Pistol`.
10. **Сдвоенный магазин + калибр (винтовка).** На `RifleDual` два магазина `IgstrelMagRifleC` (разные типы патронов), режим «Поочерёдно» → выстрелы чередуются по слотам, `C` и расход энергии прежние (с учётом модов).
11. **Сохранение/загрузка.** Сдвоенный корпус, два магазина, `dualMode`/`dualNext`, калибр и моды после save/load на месте; `selfTest passed 16/16`.

## 3. Результаты проверки (24.12.2026)

Подтверждено по `console.txt` (см. `docs/research/mod3/console-excerpt-2026-12-24.txt`), ошибок Lua/скриптов по моду нет:

- корпуса: `debugGiveBody` (`PistolDual`, `RifleDual`), `swapBody weapon=... body=IgstrelBodyPistolDual caliber=Pistol mode=station` и `... body=IgstrelBodyRifleDual caliber=RifleA`; старые корпуса возвращаются в инвентарь;
- сдвоенный магазин: `swapMag ... slot=IgstrelMag` и `slot=IgstrelMag2` (разные типы патронов), `removeMag ... slot=...`; `setDualMode ... mode=alternate|first`;
- выстрелы: в `alternate` чередуются `slot=IgstrelMag` ↔ `slot=IgstrelMag2` и `dualNext=secondary ↔ primary`; при пустом основном магазине выстрелы продолжаются из `IgstrelMag2` (fallback), затем `canShoot=false reason=empty_magazine`; на винтовке с двумя магазинами и модом `C=185` списание `alloc={builtin:93,IgstrelBattery:92}`;
- калибры: `installMod ... CaliberRifleB ... cost=185`, `removeMod ... CaliberRifleB ... cost=185`, `installMod ... CaliberRifleC ...`, `debugGiveMag type=NizshiyIgstrel.IgstrelMagRifleB/C`, выстрелы с `IgstrelMagRifleB`; после снятия мода магазины старого калибра возвращаются в инвентарь;
- `selfTest passed 16/16` после всех операции.

## 4. Известные ограничения Mod-3

- Корпуса/калибры/магазины новых калибров пока не добавляются в лут (лут и экономика — Mod-4; предметы доступны через debug-спавн и выдачу).
- Эффекты типов патронов (застревание, разрывной урон, поджог, пробитие N) по-прежнему не применяются — только расход патрона; значения `piercingN` в `IgstrelCalibers` — заготовка под баланс.
- Станция (`station`-режим) пока тестовая (debug); физические станции — Mod-4.
- Эффекты модов на статы (кроме `C`, слотов АКБ, калибров) — после баланса.
- MP-тест новых команд (`swapBody`, `setDualMode`, второй магазин) — Mod-4.
