# План: эффекты патронов (универсальные параметры)

Статус: **реализовано в ветке `feature/ammo-effects` (шаги 1–7) и влито в `dev` (`59ac5e7`, 26.12.2026); проверка/отладка в игре — по [`AMMO_CHECKLIST.md`](AMMO_CHECKLIST.md) (баги правятся отдельно)**.
Цель: весь функционал эффектов доступен **любому** типу патрона, но по умолчанию выключен (0 / `false` / `armorDamageScale = 1`). Конкретный тип патрона включает/настраивает нужные параметры в данных; новый тип может наследоваться от существующего (`extends`) и менять только часть полей (урон, шанс поджога и т.п.) без правки кода.

## 1. Параметры эффектов (`IgstrelAmmo.EFFECT_DEFAULTS`)

Все поля необязательны в `effects` типа патрона; `IgstrelAmmo.getEffects(typeId)` возвращает полный набор (дефолты → `extends` → `effects` типа).

| Параметр | По умолч. | Диапазон | Назначение |
|---|---|---|---|
| `damagePercent` | `0` | -90..500 | % к урону оружия на этот выстрел (временно, только на выстрел) |
| `pierceTargets` | `0` | 0..10 | 0 = как обычно (1 цель); >0 = пробить до N целей (`PiercingBullets` + `MaxHitCount = N` на выстрел) |
| `pierceFromCaliber` | `false` | bool | если `true` и `pierceTargets = 0` — N берётся из `IgstrelCalibers.LIST[caliber].piercingN` |
| `armorIgnorePercent` | `0` | 0..100 | игнорирование брони цели (компенсация ванильного снижения урона) |
| `armorDamageScale` | `1` | 0..5 | множитель урона при **нулевой** броне; линейно убывает к `1` при 100% брони: `mult = 1 + (scale - 1) * (1 - armorEff/100)`. `1` = выключено, `2` = экспансивные (×2 по голой цели, ×1 по полной броне) |
| `knockdownPercent` | `0` | -90..500 | % к `KnockdownMod` оружия на выстрел |
| `pushBackPercent` | `0` | -90..500 | % к `PushBackMod` оружия на выстрел |
| `alwaysKnockdown` | `false` | bool | принудительное сбивание цели при попадании (на выстрел) |
| `stickChance` | `0` | 0..100 | % шанс застрять в цели |
| `stickSurviveChance` | `0` | 0..100 | % что застрявший патрон уцелеет и попадёт в лут трупа (при `stickChance`) |
| `igniteChance` | `0` | 0..100 | % шанс поджечь цель (`SetOnFire`) |
| `ignitePartBurn` | `false` | bool | при поджоге также жечь часть тела (`setBurned`) |
| `groundFireChance` | `0` | 0..100 | % шанс огня на клетке цели (`IsoFireManager.StartFire`) |
| `explosionRadius` | `0` | 0..15 | 0 = взрыв выключен; >0 = радиус AoE в клетках |
| `explosionDamagePercent` | `0` | 0..500 | % урона оружия по каждой цели в радиусе (falloff к краю) |
| `explosionFalloff` | `true` | bool | падение урона от центра к краю радиуса |
| `explosionKnockdownPercent` | `0` | 0..100 | шанс сбить (`knockDown`) цель взрывом |
| `explosionFireChance` | `0` | 0..100 | % шанс поджечь каждую цель в радиусе |
| `explosionSound` | `""` | string | звук взрыва (имя звука PZ; пусто = `explode`) |

Значения по умолчанию для встроенных типов (черновой баланс, правится в `IgstrelAmmo.lua`):

- **Simple**: `stickChance = 60`, `stickSurviveChance = 35`.
- **Explosive**: `damagePercent = 10`, `stickChance = 100`, `stickSurviveChance = 50`, `explosionRadius = 2`, `explosionDamagePercent = 45`, `explosionKnockdownPercent = 80`, `explosionFireChance = 25`.
- **Incendiary**: `damagePercent = 10`, `igniteChance = 50`.
- **ArmorPiercing**: `damagePercent = -20`, `armorIgnorePercent = 100`, `pierceFromCaliber = true`.

## 2. API данных (`IgstrelAmmo.lua`)

- `IgstrelAmmo.EFFECT_DEFAULTS` — таблица дефолтов (выше).
- `IgstrelAmmo.get(typeId)`, `getNameKey(typeId)` — как раньше.
- `IgstrelAmmo.getEffects(typeId)` — полная таблица эффектов (копия дефолтов + `extends` по цепочке + собственные `effects`). Возвращает таблицу всегда (для неизвестного типа — дефолты).
- `IgstrelAmmo.defineType(typeId, def)` — добавить тип: `{ nameKey = ..., extends = "Incendiary", effects = { ... } }`; автодобавление в `TYPES` и (опционально) в `ORDER` (`def.order = true/false` или позиция). Для совместимости можно по-прежнему писать запись прямо в `IgstrelAmmo.TYPES` — `getEffects` работает и для них.
- `TYPES[typeId].effects` — частичные переопределения (валидируются).
- `IgstrelAmmo.describeEffects(typeId)` — список включённых эффектов для UI/логов (использует те же данные).

## 3. Применение эффектов (`IgstrelImpact.lua`)

Новый shared-модуль; вся логика только на сервере/в SP (`isClient()` → выход; в MP клиент получает состояние снапшотом).

1. **Начало выстрела** (`IgstrelImpact.beginShot(player, weapon, ammoType, state)`), вызывается из `IgstrelShoot.performShot` после списания патрона/энергии:
   - сохраняет контекст `weapon:getModData().IgstrelShot = { ammoType, effects, state, started, hitTargets = {}, exploded = false, phase = "attack" }`;
   - временно меняет оружие: `MinDamage/MaxDamage` (`damagePercent`), `KnockdownMod` (`knockdownPercent`), `PushBackMod` (`pushBackPercent`), `AlwaysKnockdown` (`alwaysKnockdown`), `PiercingBullets` + `MaxHitCount` (`pierceTargets`/`pierceFromCaliber`);
   - ставит защиту от «зависшего» контекста (тайм-аут по тикам, `OnTick`).
2. **Попадание** (`IgstrelImpact.onHit(attacker, target, weapon, damage)` из `OnWeaponHitCharacter`):
   - если нет контекста или `context.phase ~= "attack"` или цель уже обработана — выход;
   - `OnHitZombie` запоминает часть тела (`target:getLastHitPart()`/событие) для расчёта брони;
   - броня: `armor = getBodyPartClothingDefense(bodyPart, false, true) * ZombiesArmorFactor` (0..100);
   - доп. урон: `armorDamageScale` (бонус `damage * (scale-1) * (1-armorEff/100)`), `armorIgnorePercent` (компенсация `damage * armor/100 * ignore/100`), применяется через `target:applyDamage(extra)` + лог;
   - `stickChance` → бросок и запись в `target:getModData().IgstrelStuck` (при смерти — предмет в труп, см. п. 4);
   - `igniteChance` → `target:SetOnFire()` (+ `setBurned` части тела при `ignitePartBurn`);
   - `explosionRadius > 0` и ещё не взрывали → `IgstrelImpact.explode(...)` (один раз на выстрел, с `phase = "blast"` для защиты от рекурсии), затем `phase = "attack"`.
3. **Конец выстрела** (`IgstrelImpact.endShot(player, weapon)` из `OnPlayerAttackFinished` или по тайм-ауту):
   - восстановить постоянные статы оружия: `IgstrelStats.apply(weapon, state)`;
   - очистить `IgstrelShot`.
4. **Застревание**: на `OnZombieDead` (или при обработке в `onHit`, если цель уже умерла) создать предмет патрона через инвентарь игрока (как `returnRoundToPlayer`), положить в `target:addItemToSpawnAtDeath(item)`; при `stickSurviveChance` — шанс, что патрон уцелел. Если нет зомби/предмет не создан — пропуск с логом.
5. **Взрыв**: радиус в клетках вокруг цели (по сетке клеток, как `IsoTrap.drawCircleExplosion`), проверка прямой видимости `LosUtil.lineClear` (по возможности), урон `explosionDamagePercent` с falloff `1 - dist/radius`, `target:Hit(weapon, attacker, dmg, false, 1.0)` в `phase = "blast"` (не запускает повторные эффекты), `explosionKnockdownPercent` → `target:knockDown(false)`, `explosionFireChance` → `SetOnFire()`, огонь на клетках при `groundFireChance`/`explosionFireChance` через `IsoFireManager.StartFire`, звук `explosionSound` или `explode`.
6. **OnTick/очистка**: если `IgstrelShot` старше ~60 тиков — принудительно `endShot` (страховка от незакрытого выстрела).

## 4. Валидация (`IgstrelContent.validate`)

- `IgstrelAmmo.TYPES`: `nameKey`, `effects` — только известные ключи из `EFFECT_DEFAULTS`, числовые значения в диапазонах (таблица диапазонов в `IgstrelAmmo.EFFECT_RANGES`), булевы — bool, `extends` ссылается на существующий тип и без циклов.
- `getEffects(typeId)` не падает для любого типа из `ORDER`.
- Проверять наличие предметов патронов для каждого типа в `ORDER` (как сейчас).

## 5. UI / подсказки (первый проход)

- Тултип патрона/магазина: строка «Эффекты: ...» из `IgstrelAmmo.describeEffects(typeId)` (только включённые параметры; подписи — ключи `IGUI_Igstrel_Stat_*`/`IGUI_Igstrel_Effect_*` в `IG_UI.json` RU/EN).
- Окно станции/станок не меняются.

## 6. Шаги (с коммитом после каждого)

1. **План + правила v1.3**: `docs/AMMO_EFFECTS_PLAN.md`, `docs/IGSTREL_RULES.md` (v1.3: эффекты патронов, `armorDamageScale`, формулы), ветка `feature/ammo-effects`. — коммит.
2. **Данные**: `IgstrelAmmo` (`EFFECT_DEFAULTS`, `EFFECT_RANGES`, `defineType`, `getEffects`, `describeEffects`, эффекты 4 базовых типов), `IgstrelContent` (валидация эффектов), тултипы патронов/магазинов + переводы RU/EN. — коммит.
3. **Каркас `IgstrelImpact`**: контекст выстрела, временные поля оружия (`damagePercent`, `pierceTargets`/`pierceFromCaliber`, `knockdownPercent`, `pushBackPercent`, `alwaysKnockdown`), `beginShot/endShot`, хуки `OnPlayerAttackFinished`/`OnTick`, вызов из `IgstrelShoot.performShot`, лог `impact`. — коммит.
4. **Урон/броня**: `armorIgnorePercent`, `armorDamageScale` (экспансивные), расчёт брони по части тела (`OnHitZombie`/`getBodyPartClothingDefense`), `applyDamage` с защитой от смерти/рекурсии, лог. — коммит.
5. **Поджог и застревание**: `igniteChance`/`ignitePartBurn`/`groundFireChance`, `stickChance`/`stickSurviveChance` + лут в трупе (`addItemToSpawnAtDeath`/`OnZombieDead`). — коммит.
6. **Взрыв**: `explosionRadius`/`explosionDamagePercent`/`explosionFalloff`/`explosionKnockdownPercent`/`explosionFireChance`/`explosionSound`, защита от рекурсии, лог. — коммит.
7. **Документация/шаблоны/проверка в игре**: `CONTENT_GUIDE` §2.2 (параметры эффектов и примеры новых типов), `docs/templates/ammo_entry.lua`, `SLOTS_CHECKLIST`/новый `AMMO_CHECKLIST`, правка `IGSTREL_RULES` по итогам; проверка в игре (Simple/Explosive/Incendiary/AP, взрыв, поджог, броня, застревание, `Shift+X`/save-load), затем merge в `dev`.

## 7. Риски / нюансы

- В PZ Lua нет `math.random` — только `ZombRand`/`ZombRandFloat`; все шансы через хелпер.
- Временные поля оружия обязательно восстанавливать (`IgstrelStats.apply`) — на `OnPlayerAttackFinished`, по тайм-ауту и в начале следующего выстрела.
- `target:Hit` из взрыва внутри `OnWeaponHitCharacter` может рекурсивно вызвать те же события — защита `phase = "blast"` + `hitTargets`.
- В MP эффекты только на сервере; клиентские `StartFire`/`SetOnFire` не вызывать.
- `armorDamageScale` и `armorIgnorePercent` работают вместе: сначала учитывается игнор брони, затем масштаб по остаточной броне.
