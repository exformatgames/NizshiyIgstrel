# Mod-0 — материалы проверки API (PZ 42.23.0)

## Стенд

- Мод-пробник: `IgstrelProbe` (собственный ID, не публиковать, в `NizshiyIgstrel` не входит).
- Исходник в репозитории: `docs/research/mod0/probe-mod/Contents/mods/IgstrelProbe/`.
- Рабочая копия для игры: `%UserProfile%\Zomboid\Workshop\IgstrelProbe\Contents\mods\IgstrelProbe\` (локальный staged Workshop-репозиторий; игра сканирует `<cache>\Workshop\<repo>\Contents\mods\<mod>`).
- Содержимое: `42.23/mod.info`, `42.23/media/scripts/igstrelprobe_items.txt` (`IgstrelProbe.ProbeItem`, `IgstrelProbe.ProbeGun`, `IgstrelProbe.ProbePart`), `42.23/media/lua/client/igstrelprobe.lua`.
- Лог: `%UserProfile%\Zomboid\console.txt`, поиск по `IGSTREL_PROBE`.
- Тестовый мир — отдельный (Sandbox), только с включённым `IgstrelProbe`; мир из `Saves\Sandbox\2026-12-21_23-26-02` не использовать.

## Что должно появиться в логе

- `IGSTREL_PROBE lua-load ok` — Lua-файл пробника загружен.
- `IGSTREL_PROBE OnGameStart build=42.23.0 ... player=true` — мир загружен, событие сработало.
- `IGSTREL_PROBE instanceItem ProbeGun=true` и строка `ProbeGun ranged=true ...` — скрипт оружия распознан.
- `IGSTREL_PROBE spawn ...` — после выбора пункта контекстного меню пробника.

## Статическая сверка плана (22.12.2026, 42.23.0 bda9fe80f6)

- Все ссылки на строки в `media/lua` из приложения `MOD0_CHECKLIST.md` совпали.
- `ItemCodeOnTest.hasScrewdriver` в ванили отсутствует; рабочий вариант — `getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)` / `containsTagEvalRecurse(...)`.
- `attachWeaponPart` / `detachWeaponPart`: есть перегрузки `(part)`, `(part, boolean)`, `(character, part)`, `(character, part, boolean)`; ваниль использует `(character, part)`.
- `InventoryItem:getID()` → `int`; `ItemContainer`: `getItemById(long)`, `getItemWithID(int)`, `getItemWithIDRecursiv(int)`.
- События `OnWeaponSwingHitPoint`, `OnWeaponHitCharacter`, `OnPlayerGetDamage`, `OnWeaponHitXp`, `OnPlayerAttackFinished` зарегистрированы в `LuaEventManager`; `OnWeaponHitCharacter`/`OnPlayerGetDamage` есть в Java, но не используются ванильным Lua.
- `InventoryItem:getType()` возвращает **короткий** тип без модуля (для `IgstrelProbe.ProbeGun` → `"ProbeGun"`), а `getFullType()` — полный (`"IgstrelProbe.ProbeGun"`). Сравнивать предметы по типу нужно через `getFullType()` (или учитывать модуль), иначе проверки молча не срабатывают.
- В SP `OnWeaponHitXp` на попадание не приходит (в логе запуска 4 ни разу, хотя `OnWeaponHitCharacter` был); в Java он триггерится в `CombatManager.attackCollisionCheck`/`Hit` под сетевыми проверками. Для SP использовать `OnWeaponHitCharacter` (есть цель и урон); `OnWeaponHitXp` проверять в MP.
- `Hook.Attack`: `IsoLivingCharacter.AttemptAttack` вызывает `TriggerHook("Attack", this, chargeDelta, weapon)`; `Event.trigger` возвращает `true` при любом непустом списке колбэков (возврат Lua-функций не учитывается), а ванильный `attackHook` сам вызывает `DoAttack`. Проверить в игре точки запрета выстрела.

## Результаты запусков

### Запуск 1 — 22.12.2026, этап 1 (стенд)

- Сборка: `42.23.0 bda9fe80f6` (`version.txt`; строки 60–61 `console.txt`).
- Запуск: вручную, с `-debug` (со слов пользователя).
- Тестовый мир: `Saves\Sandbox\2026-12-22_18-38-56` (Sandbox, создан 22.12.2026 18:38; `mods.txt` — только `IgstrelProbe`).
- Лог: `%UserProfile%\Zomboid\console.txt` (16178 строк, последняя запись 22.12.2026 18:46:55, игра завершена — `GameThread exited.`).
- Выдержка: [`console-excerpt-2026-12-22.txt`](console-excerpt-2026-12-22.txt).

Подтверждено в игре:

- `loading IgstrelProbe`, `IGSTREL_PROBE lua-load ok` (строки 15466, 15493) — мод и Lua-файл загружены.
- `IGSTREL_PROBE OnGameStart build=42.23.0 bda9fe80f6 player=true` (16053) — `Events.OnGameStart` сработал, игрок есть.
- `IGSTREL_PROBE instanceItem ProbeGun=true`, `ProbeGun ranged=true maxAmmo=15 magazineType=true` (16054–16055) — скрипт `ProbeGun` распознан, `instanceItem` работает.
- Пункты контекстного меню пробника: `spawn IgstrelProbe.ProbeGun ok=true id=2043030171`, `spawn IgstrelProbe.ProbeItem ok=true id=170333553` (16056–16057) — `OnFillInventoryObjectContextMenu` и `AddItem` работают, `getID()` возвращает int.
- Ошибок Lua/загрузки, связанных с `IgstrelProbe`, в логе нет.

Наблюдения и ограничения:

- Debug-спавн предметов через UI в игре не подтверждён: пользователь не нашёл, как его открыть. По исходникам 42.23.0 путь такой: кнопка DEBUG в развёрнутой панели `ISEquippedItem` (`client/ISUI/ISEquippedItem.lua` 458–463, 887–900) → `ISDebugMenu` → вкладка MAIN → Items (`client/DebugUIs/DebugMenu/ISDebugMenu.lua:23`) → `ISItemsListViewer`/`ISItemsListTable` (двойной клик по строке или кнопки ×1/×2/×5/×N; `client/ISUI/AdminPanel/ISItemsListTable.lua:96,188–199`). Для стенда использован проверенный спавн из контекстного меню пробника; кнопку DEBUG проверить при следующем запуске.
- `Missing: ProbeItem` в конце загрузки (строка 16170; всего `total missing: 113/5095`). На спавн не повлияло; причина не выяснена (вероятно, отсутствие иконки/модели у тестового предмета). Записано как факт.

### Запуск 2 — 22.12.2026, этап 2 (первая попытка)

- Лог: `%UserProfile%\Zomboid\console.txt` (4205 строк, 19:25:50, игра завершена); выдержка — [`console-excerpt-2026-12-22-run2.txt`](console-excerpt-2026-12-22-run2.txt).
- Подтверждено: `add ProbeGun` заряжает оружие (`load ProbeGun ok=true ... ammo=15 chambered=true ...`), `spawn ProbeItem` работает, `block shot` переключается (`true` → `false` → `true`).
- Факт: в логе нет ни одной строки `Hook.Attack` / `canShoot` / `OnWeaponSwingHitPoint` / `OnPlayerAttackFinished` — выстрел (или атака) в этом запуске не зафиксированы. Ошибок Lua нет. Вероятная причина: `ProbeGun` не был взят в руки (или не было самой попытки выстрела: зажать ПКМ для прицеливания, затем ЛКМ). Пробник доработан (см. запуск 3).

### Запуск 3 — 22.12.2026, этап 2 (попытка 2)

- Лог: `%UserProfile%\Zomboid\console.txt` (на момент чтения 4268 строк, игра ещё была запущена); выдержка — [`console-excerpt-2026-12-22-run3.txt`](console-excerpt-2026-12-22-run3.txt).
- Подтверждено: `add+equip ProbeGun` работает (`equip ProbeGun queued=true`, далее `menu primary=ProbeGun`); выстрелы идут, в логе на каждый выстрел: `canShoot weapon=ProbeGun vanilla=true ... result=true` → `Hook.Attack ... chargeDelta=... attackStarted=true` → `OnPlayerAttackFinished`; `chargeDelta` ~27–81.
- **Найден баг пробника:** `InventoryItem:getType()` вернул `"ProbeGun"` (без модуля), а `isProbeGun()` сравнивал с `"IgstrelProbe.ProbeGun"` → всегда `false`. Поэтому: `blockShot` не применялся в `canShoot` (оба выстрела с флагом и без шли), детальные логи/события для `ProbeGun` отфильтровывались, в логе было `isProbeGun=false`. Это не поведение игры, а ошибка проверки в пробнике.
- Исправлено: `isProbeGun()` использует `weapon:getFullType()` (`"IgstrelProbe.ProbeGun"`), лог `weapon=` и `menu primary=` показывает полный тип; `blockShot=` в `canShoot` логируется отдельно от `isProbeGun`.

### Запуск 4 — 22.12.2026, этап 2 (попытка 3, после исправления `getFullType`)

- Лог: `%UserProfile%\Zomboid\console.txt` (на момент чтения 4341 строка, игра ещё запущена); выдержка — [`console-excerpt-2026-12-22-run4.txt`](console-excerpt-2026-12-22-run4.txt).
- Обычные выстрелы (4 шт.): `canShoot weapon=IgstrelProbe.ProbeGun isProbeGun=true vanilla=true blockShot=false result=true` → `Hook.Attack ... isProbeGun=true chargeDelta=... attackStarted=true` → `OnWeaponSwingHitPoint` (через 1 кадр; `ammo` 14, 13, 12, 11) → при попадании `OnWeaponHitCharacter` (цель `IsoZombie` ID 121, `damage` 0.967 и 1.824) → `OnPlayerAttackFinished` (через ~10–15 кадров). Подтверждено: `Hook.Attack` вызывается 1 раз на попытку; порядок — ванильный `attackHook` (внутри `canShoot`) → наш `Hook.Attack` → `OnWeaponSwingHitPoint` → `OnWeaponHitCharacter` (в том же кадре) → `OnPlayerAttackFinished`.
- Заблокированные попытки (6 шт.): `canShoot ... blockShot=true result=false` → `Hook.Attack ... ammo=11 chambered=true` → **нет** `OnWeaponSwingHitPoint`, **нет** `OnWeaponHitCharacter`, **нет** `OnPlayerAttackFinished`; патроны остаются 11. Пользователь подтвердил: оружие перестаёт стрелять. `DoAttack`/звук/отдача при этом не проверялись инструментально (по логу событий выстрела/попадания нет).
- `OnWeaponHitXp` в SP-логе **не появился ни разу** (хотя `OnWeaponHitCharacter` был). `OnPlayerGetDamage` не проверялся — игрок не получал урон. Статически `OnWeaponHitXp` триггерится в `CombatManager.attackCollisionCheck` / `Hit` (network); в SP, вероятно, отключён проверками `GameClient.client`/`GameServer.server`. Проверить в MP или использовать `OnWeaponHitCharacter` (даёт цель и урон).
- Вывод: обёртка `ISReloadWeaponAction.canShoot` для своего оружия — рабочий способ запрета выстрела без снятия ванильного `Hook.Attack`. `OnWeaponHitCharacter(attacker, target, weapon, damage)` приходит в SP и даёт цель/урон; `OnWeaponHitXp` в SP недоступен.

Остаётся по этапу 2: проверить `OnPlayerGetDamage` и `OnWeaponHitXp` в MP/при уроне игроку; подмену/снятие `Events.OnWeaponSwingHitPoint` (или `ISReloadWeaponAction.onShoot`) только для своего оружия; ванильные меню перезарядки (контекстное и радиальное) для `ProbeGun`; тестовое оружие без ванильного расхода патронов; выбрать архитектуру выстрела (D1).

### Запуск 5 — 22.12.2026, этап 2 (попытка 4)

- Лог: `%UserProfile%\Zomboid\console.txt` (18170 строк, игра закрыта); выдержка — [`console-excerpt-2026-12-22-run5.txt`](console-excerpt-2026-12-22-run5.txt). В этом же логе старый прогон (строки 4297–4341) и новый (строки 18045–18170), игрок ID:316.
- `OnPlayerGetDamage`: подтверждён — игрок получил урон (строка 11739+), в логе много событий `type=BLEEDING damage=...` (кадры 456–…); персонаж в итоге умер. Событие работает в SP.
- `OnWeaponHitXp`: в этом запуске **приходил** (например, строка 18071: `damage=2.74 hitCount=1`), в отличие от запуска 4. Похоже, в запуске 4 он не срабатывал из-за `damageSplit`/сетевых условий или другой ситуации; для продукта можно опираться на `OnWeaponHitCharacter` (всегда) и `OnWeaponHitXp` как источник `hitCount`/XP в подходящих случаях.
- `blockShot=true` (строки 18143–18146): `canShoot result=false`, `Hook.Attack` есть, но нет `OnWeaponSwingHitPoint`/`OnWeaponHitCharacter`/`OnPlayerAttackFinished`, `ammo=15` — запрет работает.
- Обычные выстрелы (`customShot=false`): `canShoot vanilla=true result=true` → `Hook.Attack` → `OnWeaponSwingHitPoint vanilla onShoot before{ammo=N} after{ammo=N-1}` → `OnWeaponHitCharacter`/`OnWeaponHitXp` → `OnPlayerAttackFinished`. При `ammo=0 chambered=false` `canShoot vanilla=false result=false` — ванильная проверка пустого оружия работает.
- `customShot=true` при `ammo=0 chambered=false` (строки 18153–18169): `canShoot vanilla=false customShot=true reason=customAmmo result=true`; три выстрела прошли (`customAmmo 3→2→1→0`), `OnWeaponSwingHitPoint custom onShoot`, ванильный `onShoot` **не** тратит `ammo/chambered`; 4-й выстрел — `result=false`. Это и есть «тестовое оружие без ванильного расхода патронов»: замена диспетчером `Events.OnWeaponSwingHitPoint` + гейт `canShoot` по `customAmmo`.
- `hideReload=true`: `vanilla reload context menu ProbeGun suppressed`, `vanilla reload radial menu ProbeGun suppressed` (строки 18152, 18170). Ванильный контекстный лог для `ProbeGun` (count=2): два пункта (в логе текст частично повреждён из-за кодировки, судя по ванильному коду — Insert/EjectMagazine и Rack). Радиальный меню для `ProbeGun` подавлен.

### Запуск 6 — подготовлено 22.12.2026 (этап 3, ожидает проверки в игре)

Доработки пробника (исходник и рабочая копия синхронизированы):

- пункт `IGSTREL_PROBE: write Igstrel state`: в `weapon:getModData().Igstrel` пишет `version=1`, `counter`, `energy=42`, `nested={count=7, flag=true, text="abc", list={10,20,30}}`, затем печатает `print ...` с теми же значениями; на `ProbeGun` ещё `setContainsClip(true)` (чтобы ванильные меню перезарядки для `ProbeGun` были в состоянии «магазин вставлен»);
- пункт `IGSTREL_PROBE: print Igstrel state`: читает и печатает `modData` (`version`, `counter`, `energy`, вложенные поля, `list`);
- пункт `IGSTREL_PROBE: attach/detach part`: спавнит `IgstrelProbe.ProbePart` (`ItemType = base:weaponpart`, `PartType = IgstrelPart`, `MountOn = IgstrelProbe.ProbeGun`) в инвентарь, `canAttach`, `attachWeaponPart(playerObj, part)`, `getWeaponPart(IgstrelPart)`, печатает `getAllWeaponParts()`; повторное нажатие снимает часть (`detachWeaponPart`) и печатает результат;
- пункт `IGSTREL_PROBE: print inventory probe items`: печатает все `IgstrelProbe.ProbeGun`/`ProbePart` в инвентаре (id, части, `clip`, `ammo`, `modData`) и ищет `ProbeGun` по ID через `getItemById`/`getItemWithID`/`getItemWithIDRecursiv`;
- `OnGameStart`: после загрузки печатает состояние всех `ProbeGun`/`ProbePart` в инвентаре и их `modData.Igstrel` (для проверки переживания save/load);
- `blockShot`, `customShot`, `hideReload` и лог `Hook.Attack`/`canShoot`/`OnWeaponSwingHitPoint` оставлены для повторных проверок.

Порядок теста (перезапустить игру; тот же тестовый мир, `-debug`):

1. ПКМ по инвентарю → `IGSTREL_PROBE: add+equip ProbeGun`, подождать экипировку.
2. ПКМ по инвентарю/`ProbeGun` → `IGSTREL_PROBE: write Igstrel state`. В логе ожидаются `write Igstrel state ok=true ... version=1 counter=... energy=42 nested.count=7 nested.flag=true ...` и `print ...` с теми же значениями.
3. Выстрелить 1–2 раза (ПКМ+ЛКМ) — обычный `canShoot`/`Hook.Attack`/`OnWeaponSwingHitPoint`/`OnWeaponHitCharacter`/`OnPlayerAttackFinished`; `ammo` уменьшается.
4. ПКМ → `IGSTREL_PROBE: attach/detach part` (первый клик): в логе ожидаются `part spawn ... id=...`, `part attach canAttach=true attached=true ... getWeaponPart=IgstrelProbe.ProbePart parts=1 ...`. Повторить ещё раз (второй клик) — expected `part detach part=... id=... parts=0 getWeaponPart=nil`.
5. ПКМ → `IGSTREL_PROBE: print inventory probe items` — проверить, что `ProbeGun` и `ProbePart` в инвентаре, ID/поиск работают (`getItemById`/`getItemWithID`/`getItemWithIDRecursiv`).
6. Сохраниться/выйти в меню и загрузить тот же мир (или закрыть игру и запустить заново с этим миром). В логе при загрузке ожидаются строки `OnGameStart probe item fullType=IgstrelProbe.ProbeGun id=... parts=... clip=... ammo=...` и `... modData.Igstrel version=1 counter=... energy=42 nested.count=7 nested.flag=true ...` — это проверка, что `modData.Igstrel` пережил save/load (при attach/detach — что части тоже сохранились).
7. Сообщить результат; я зафиксирую выводы по хранению (этап 3) и журнал решений D2.

После каждого запуска `console.txt` перезаписывается; сохранять выдержку в `docs/research/mod0/` (`.txt`).

Заполняется по мере проверок (лог/скриншот — в эту папку, без `*.log` из `.gitignore`; можно `.txt`).
