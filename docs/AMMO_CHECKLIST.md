# Чек-лист проверки: эффекты патронов / универсальные параметры

Ветка `feature/ammo-effects` (поверх `dev` после разделения магазина и калибра). Отладка: `IgstrelConfig.DEBUG = true`; лог `C:\Users\exformat\Zomboid\console.txt`, строки `[Igstrel] impact ...` и `[Igstrel] shot ...`.
Черновые числа профилей — в `docs/AMMO_EFFECTS_PLAN.md` §1; их можно менять в `IgstrelAmmo.TYPES[*].effects` без правки кода.

## 0. Загрузка и контент

1. Новый мир/существующий v2; в логе нет Lua-ошибок, `contentCheck OK errors=0 warnings=0`.
2. Тултип патронов/магазина: строка «Эффекты: ...» показывает только включённые параметры (Simple — застревание 60%, Explosive — урон +10%, застревание 100%, взрыв радиус 2; Incendiary — урон +10%, поджог 50%; AP — урон -20%, игнор брони 100%, пробитие по калибру).
3. `IgstrelAmmo.defineType("TestExt", { nameKey = ..., extends = "Incendiary", effects = { damagePercent = 20, igniteChance = 80 } })`: тип появляется в `ORDER`, `getEffects` возвращает урон 20/поджог 80 при прочих полях от `Incendiary` (застревание/взрыв выключены); `contentCheck` не ругается.
4. `IgstrelContent` ловит: неизвестный ключ `effects`, значение вне диапазона (`igniteChance = 150`, `explosionRadius = 20`, `armorDamageScale = 9`), `extends` на несуществующий тип/цикл.

## 1. Каркас выстрела (`IgstrelImpact`)

1. Выстрел любым патроном: в логе `impact begin weapon=... ammo=... damagePercent=... pierce=...` → `shot ...` → `hit ...` → `impact end weapon=... hits=...`.
2. После выстрела (в т.ч. без попадания и по `OnPlayerAttackFinished`/тайм-ауту 240 тиков) статы оружия равны постоянным (`statsTest`/тултип: урон/`KnockdownMod`/`PushBackMod` вернулись, `PiercingBullets`/`MaxHitCount` не остались).
3. Simple: `damagePercent=0`, `pierce=0` — временные поля не меняются; лог `impact hit` только по факту попадания.

## 2. Урон и пробитие

1. **Урон**: `damagePercent` временно меняет Min/MaxDamage на выстрел (`Incendiary +10%`, `Explosive +10%`, `AP -20%`); после — восстановление.
2. **Пробитие (AP)**: `pierceFromCaliber = true` → `pierce = caliber.piercingN` (Pistol 1, RifleA 2, RifleB 3, RifleC 4); выстрел по линии из нескольких зомби пробивает до N целей (`hitCount` в логе). У Simple/Explosive/Incendiary `pierce=0` (1 цель).
3. **Явное `pierceTargets = N`**: временно ставит `PiercingBullets=true` и `MaxHitCount=N` на выстрел (проверить на новом типе/правкой эффектов).

## 3. Броня и экспансивные (`armorIgnorePercent`, `armorDamageScale`)

1. **AP**: `armorIgnorePercent = 100` — урон по защищённой цели не режется бронёй: в логе `impact armor ... armor=... armorEff=0.0 ... extra=...`; при попадании в незащищённую часть `extra=0`.
2. **Экспансивные** (временно добавить тестовый тип или поменять эффекты, например `armorDamageScale = 2, damagePercent = -10`):
   - по цели без брони (`armor=0`): `armorEff=0`, `desired = raw * 2`, `extra = raw` (итого ×2);
   - по цели с бронёй (`armor=50`): `remaining=0.5`, `desired = raw * 0.5 * 1.5 = 0.75 raw`, `vanilla = 0.5 raw`, `extra = 0.25 raw`;
   - по цели с полной бронёй (`armor=100`): `remaining=0`, `desired = 0`, `extra = -0.0` (или 0), урон как у обычной пули по броне (0);
   - комбинация с `armorIgnorePercent`: `armorEff = armor * (1 - ignore/100)`.
3. Броня цели берётся по части тела (`OnHitZombie` → `recentParts`, `getBodyPartClothingDefense(часть, false/true, true) * ZombiesArmorFactor`, срез `zombiesMaxDefense`); проверить в шлеме/бронежилете и без.
4. Лог `impact armor ... raw=... desired=... extra=... applied=true/false`; мёртвая цель (`dead`) — `extra=0`, `applyDamage` не вызывается.

## 4. Поджог (`igniteChance`, `ignitePartBurn`, `groundFireChance`)

1. **Incendiary**: шанс 50% — часть выстрелов поджигает цель (`impact ignite ... lit=true`, цель горит, получает урон); при `lit` не повторно поджигает уже горящую.
2. `ignitePartBurn = true` (тестовый тип) — часть тела помечается `setBurned()`.
3. `groundFireChance > 0` — `impact groundFire ... started=true`, на клетке цели появляется огонь (`IsoFireManager.StartFire`); проверить, что не поджигается клетка стрелка и что огонь не распространяется бесконтрольно (песочница).
4. Simple/Explosive без `igniteChance`/`groundFireChance` — поджогов нет.

## 5. Застревание (`stickChance`, `stickSurviveChance`)

1. **Simple** (`stickChance=60`, `stickSurviveChance=35`): часть попаданий — `impact stick ... survive=true/false`; при `survive=true` патрон добавляется в труп (`addItemToSpawnAtDeath`), при убийстве зомби он выпадает в луте; при `survive=false` патрон потерян.
2. **Explosive** (`stickChance=100`, `stickSurviveChance=50`): застревает всегда, уцелевает примерно в половине случаев.
3. Не-зомби (игрок/PvP/животное) — застревание только лог, лут в труп не добавляется (нет `addItemToSpawnAtDeath`/`isZombie`).
4. В инвентаре/луте предмет патрона соответствует калибру (`IgstrelAmmo<Prefix><Type>`), не дублируется.

## 6. Взрыв (`explosionRadius`, `explosionDamagePercent`, `explosionFalloff`, `explosionKnockdownPercent`, `explosionFireChance`, `explosionSound`)

1. **Explosive** (`radius=2`, `damagePercent=45`, `falloff=true`, `knock=80`, `fire=25`):
   - при попадании в зомби в радиусе 2 клеток видны цели с `impact explosion target=... dist=... damage=...`; урон падает к краю (`dist=2` → ×0.25 от центра, `dist=1` → ×0.5, `dist=0` → ×1.0), `impact explosion done ... targets=N`;
   - стрелок и союзник-стрелок не задеты;
   - часть целей сбивается (`knockDown`), часть поджигается (`SetOnFire`), звук `explode`;
   - рекурсии нет: на целях взрыва нет повторных `impact hit`/`impact explosion` (фаза `blast`), а после взрыва фаза возвращается в `attack`;
   - взрыв срабатывает один раз на выстрел (`exploded=true`), даже если пуля пробила несколько целей.
2. `explosionFalloff = false` — урон одинаков по всему радиусу.
3. `explosionSound` не пустой (например `smallExplosion`) — используется он.
4. Без `explosionRadius > 0` (Simple/Incendiary/AP) — взрыва нет.
5. Цели на разных клетках по диагонали: `distance = sqrt(dx²+dy²) <= radius` (диагональ 2×2 = 2.83 > 2 — не задевается).

## 7. Сохранение/загрузка и стабильность

1. После выстрелов save/load: временные поля оружия не сохранились (статы/вес/режим огня применяются из состояния), `IgstrelShot` в `modData` отсутствует; `hits`/эффекты не влияют на following-выстрелы.
2. Прерванный выстрел (смерть/выход из игры/смена оружия) — по `OnTick` (240 тиков) статы восстанавливаются (`impact end ... reason=ttl`), следующий выстрел начинается с корректных статов (`reason=superseded`).
3. В MP (позже): эффекты применяются только на сервере; клиент не вызывает `SetOnFire`/`StartFire`; нет рассинхрона/дюпов.
