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

### Запуск 6 — 22.12.2026, этап 3 (хранение состояния)

- Лог: `%UserProfile%\Zomboid\console.txt` (22397 строк, игра закрыта); выдержка — [`console-excerpt-2026-12-22-run6.txt`](console-excerpt-2026-12-22-run6.txt). Три подпрогона в одном логе (строки 4297 / 11736 / 22172).
- `write Igstrel state` / `print`: `modData.Igstrel` (`version=1`, `counter`, `energy=42`, `nested.count=7`, `nested.flag=true`, `nested.text=abc`, `nested.list={10,20,30}`) записан и прочитан в той же сессии; `counter` увеличился 1→2 при повторной записи (строки 22206, 22250, 22362, 22381).
- `customShot=true` при `ammo=0 chambered=false`: 3 выстрела прошли (`customAmmo 3→2→1→0`, `OnWeaponSwingHitPoint custom onShoot ... vanillaUnchanged{... ammo=0 chambered=false ...}`), 4-й — `result=false` (строки 22364–22379). Повторяет запуск 5.
- `part attach/detach`: `part spawn ... id=...`, `part attach canAttach=true attached=true part=IgstrelProbe.ProbePart id=... getWeaponPart=IgstrelProbe.ProbePart parts=1 clip=true`; `part detach part=... id=... parts=0 getWeaponPart=nil` (строки 22384–22392). `canAttach` работает с собственным `PartType = IgstrelPart` и `MountOn = IgstrelProbe.ProbeGun`.
- `print inventory probe items`: `inventory ProbeGun fullType=IgstrelProbe.ProbeGun id=1316162377 clip=true ammo=0 parts=1 [IgstrelPart]`, `inventory ProbePart fullType=IgstrelProbe.ProbePart id=1911006806 modData.Igstrel=nil`, `inventory primary=IgstrelProbe.ProbeGun guns=1 parts=1`; ID-поиск `getItemById`/`getItemWithID`/`getItemWithIDRecursiv` = true (строки 22387–22390, 22394–22397).
- **Save/load — ключевой факт:** после перезагрузки мира (подпрогон 3, строка 22172) `OnGameStart probe item fullType=IgstrelProbe.ProbeGun id=603929930 clip=false ammo=0 parts=0 [] modData.Igstrel=nil` (строка 22175). `modData.Igstrel` **не пережил** save/load. При этом `PreGun` в этом подпрогоне другой (id=603929930, а не 1316162377) — возможно, предмет с записанным `modData` не был сохранён/загружен в этом прогоне, либо Kahlua `modData` не сериализуется в `players.db` при данном сценарии. Проверено только для `PreGun` в инвентаре; drop/pickup, контейнер и сумка — не проверялись.
- Статически (Java): `InventoryItem.save/load` сериализует `table` (KahluaTable) через `KahluaTable.save/load`; `KahluaTableImpl.save` сериализует только `String`/`Double`/`Boolean`/вложенные `KahluaTableImpl` (ключи — `String`/`Double`; `canSave` проверяет `getKeyByte`/`getValueByte`). Функции/таблицы Lua с нерегулярными ключами не сериализуются; числа — `Double`. Вывод: `modData.Igstrel` в принципе сериализуема, но конкретно в этом прогоне не сохранилась — нужен повторный тест с явным сохранением и проверкой того же предмета.

### Запуск 7 — 23.12.2026, этап 3 (save/load подтверждён; выдержка — [`console-excerpt-2026-12-23-run7.txt`](console-excerpt-2026-12-23-run7.txt))

- Лог: `%UserProfile%\Zomboid\console.txt` (примерно 4299 строк, запись 23.12.2026 00:41–00:44; игра запущена), плюс `logs\logs_2026-12-23_00-28\2026-12-22_20-38_DebugLog.txt` (там же подпрогон от 00:28 с записью/attach).
- `write Igstrel state` / `print`: `hasModData=true modDataEmpty=noMethod modData.Igstrel version=1 counter=1 energy=42 nested.count=7 nested.flag=true nested.text=abc nested.list={10,20,30}`; `part attach canAttach=true attached=true part=IgstrelProbe.ProbePart id=1409314201 ... parts=1 clip=true`.
- **Save/load — подтверждено:** после перезагрузки мира (строки 4288–4293) `OnGameStart probe item fullType=IgstrelProbe.ProbeGun id=1649334417 clip=true ammo=15 parts=1 [IgstrelPart] hasModData=true modDataEmpty=noMethod modData.Igstrel version=1 counter=1 energy=42 nested.count=7 nested.flag=true nested.text=abc nested.list={10,20,30}` и `ProbePart id=1409314201 ... modData.Igstrel=nil`. Совпали и ID оружия/части, и `modData.Igstrel` (все поля, включая вложенный список), и `clip=true`, и приаттаченная часть.
- Вывод: вариант C (хранение данных в `modData` предмета) рабочий в части сериализации; вариант A (`attachWeaponPart` с собственным `PartType`) переживает save/load; ID предмета переживает save/load. Ошибка `isEmpty()` была только в пробнике (`modDataEmpty=noMethod` — метод не обёрнут в Kahlua, для продукта не использовать).
- Исправление `data:isEmpty()` в пробнике было синхронизировано в рабочую копию до запуска (хэши файлов совпадали).

### Запуск 7 (первая попытка) — 22.12.2026, ошибка пробника

Ошибка `Object tried to call nil in pcall` в `modDataState` при `data:isEmpty()` — подробности в [`console-excerpt-2026-12-22-run7-error.txt`](console-excerpt-2026-12-22-run7-error.txt). Исправлено до успешного запуска.

### Порядок теста для запуска 7 (сохранён для истории)

Доработки пробника (исходник и рабочая копия синхронизированы):

- `write Igstrel state` — печатает и `getModData():isEmpty()`/`hasModData()` и `getRegistry_id()` предмета (для сверки, тот ли предмет); `getModData()` может вернуть `nil`/пустую таблицу до записи — проверяем через `hasModData()` и `getModData()` отдельно.
- `OnGameStart` — печатает все `ProbeGun`/`ProbePart` и их `modData` (уже есть).
- `save+exit` — **не реализован** (API автосохранения не найден в Probe; используем ручной Save через меню игры).

Порядок теста (перезапустить игру; тот же тестовый мир, `-debug`):

1. ПКМ по инвентарю → `IGSTREL_PROBE: add+equip ProbeGun`, подождать экипировку.
2. ПКМ → `IGSTREL_PROBE: write Igstrel state`. В логе `write ... counter=... hasModData=true modDataEmpty=... ...` и `print ...`. (Ранее `modDataEmpty=isEmptyErr` — это была ошибка пробника: `KahluaTableImpl.isEmpty` не вызывался через `data:isEmpty()` из-за ограничения Kahlua на Java-методы; исправлено на `data.isEmpty and tostring(data:isEmpty())`.) Запомнить/списать `id=` предмета из строки `inventory ProbeGun ... id=...` (пункт `print inventory probe items`).
3. **Сохраниться вручную:** Esc → Save (дождаться сохранения), затем Main Menu → Load → этот же мир (или закрыть игру и запустить заново с этим миром).
4. При загрузке мира в логе `OnGameStart probe item fullType=IgstrelProbe.ProbeGun id=<тот же> ... modData.Igstrel version=1 counter=... energy=42 nested.count=7 nested.flag=true ...` — это и есть проверка save/load. Если `modData.Igstrel=nil` при том же `id` — значит Kahlua `modData` не переживает save/load для предмета в инвентаре, и вариант C (виртуальное хранилище в `modData`) не работает без внешнего хранилища (тогда выбираем A: `attachWeaponPart`).
5. Сообщить результат (id до/после, есть ли `modData.Igstrel` после загрузки).

После каждого запуска `console.txt` перезаписывается; сохранять выдержку в `docs/research/mod0/` (`.txt`).

Заполняется по мере проверок (лог/скриншот — в эту папку, без `*.log` из `.gitignore`; можно `.txt`).

### Запуск 8 — подготовлено 23.12.2026 (этапы 3–6: остатки хранения, сеть, инструменты/электрика, UI/станция)

Исходник и рабочая копия `%UserProfile%\Zomboid\Workshop\IgstrelProbe\Contents\mods\IgstrelProbe\` синхронизированы (хэши совпадают). Изменения пробника:

- скрипты: добавлен `IgstrelProbe.ProbePartB` (`ItemType = base:weaponpart`, `PartType = IgstrelPartB`, `MountOn = IgstrelProbe.ProbeGun`) — для проверки двух разных слотов частей на одном оружии;
- новые пункты в контекстном меню инвентаря (при наличии `ProbeGun`/сумки в руках или в выделении):
  - `attach/detach partB` — то же для второго слота `IgstrelPartB` (лог `partB attach ... parts=2 [IgstrelPartA,IgstrelPartB] A=<id> B=<id>`);
  - `attached part state` — печатает `container`, `inInventory`, ID-поиск и `modData` приаттаченной части (`shell state ...`);
  - `clear parts` — снимает все части и возвращает их в инвентарь (`parts clear count=... addedBack=... parts=0`);
  - `move ProbeGun to bag` / `return ProbeGun from bag` — перенос оружия в `Base.Bag_Schoolbag` (`bagContainer:AddItem`) и обратно, с логом ID-поиска, состояния и `modData`; сумка спавнится, если её нет;
  - `drop ProbeGun` / `pickup ProbeGun` — выброс на текущий квадрат (`inventory:Remove` + `square:AddWorldInventoryItem`) и подбор с квадрата (`square:transmitRemoveItemFromSquare`, `removeFromWorld/removeFromSquare/setSquare(nil)`, `inventory:AddItem`), с логом ID и `modData` до/после;
  - `tool + electricity test` — `getPerkLevel(Perks.Electricity)`, чтение sandbox-опции (`Zombies` как контроль API; `IgstrelElectricityThreshold` → `noOption`), поиск целой/сломанной (`setCondition(0)`) отвёртки через `getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)` и `containsTagEvalRecurse`, поиск отвёртки в сумке. **Внимание:** если в инвентаре уже есть целая отвёртка, после спавна сломанной `foundByTagNotBroken=true` будет из-за неё — смотреть `foundId` (id найденной) и `isBroken=true` у сломанной; для чистой проверки положить/выбросить все отвёртки из инвентаря или свериться с `foundId`;
  - `open station stub UI` — открывает прототип окна станции;
  - `net self test` — в MP-клиенте шлёт `sendClientCommand(player, "IgstrelProbe", "probe", {text="hello-from-client", value=7})`, печатает `net self isClient=... isServer=...`;
- новое `42.23/media/lua/server/igstrelprobeserver.lua` — `Events.OnClientCommand` (модуль `IgstrelProbe`) → `net server got client command ...` → `sendServerCommand(player, "IgstrelProbe", "probeReply", {text="reply-from-server", value=...})`; клиентская сторона (`Events.OnServerCommand` в `igstrelprobe.lua`) печатает `net client got server command ...`;
- `OnGameStart`: после списка инвентаря печатает рекурсивный поиск `ProbeGun` (`getFirstTypeRecurse`) и оружие на полу текущего квадрата (`OnGameStart probe recursive gun ...`, `OnGameStart floor ProbeGun ...`);
- прототип окна `IgstrelProbeStationWindow` (`ISCollapsableWindow:derive`, `ISScrollingListBox` с 3 строками, `ISButton` `PROBE OK`); закрытие — через крестик (`removeFromUIManager`), лог `station ui close`;
- `Events.OnFillWorldObjectContextMenu`: лог `world menu playerNum=... worldObjects=... floorItems=...` и пункт `IGSTREL_PROBE: open station stub` (открывает то же окно).

Порядок проверки в игре (тот же мир, перезапустить игру; перед запуском можно не удалять старое оружие — в инвентаре окажутся два `ProbeGun`):

1. **Хранение:**
   - `add+equip ProbeGun` (новое оружие), `write Igstrel state` (записать `counter=1`), `attach/detach part` (один клик — приаттачить, в логе `parts=1`), `attach/detach partB` (в логе `parts=2 [IgstrelPart,IgstrelPartB]`, `canAttach=true`), `attached part state` (проверить `container`/`inInventory` — часть после attach + `Remove` должна быть вне инвентаря), `clear parts` (вернуть части в инвентарь).
   - `attach/detach part` ещё раз (приаттачить), затем `move ProbeGun to bag` → `print inventory probe items` (в логе `print ...` не покажет оружие в сумке в списке инвентаря, но `bag move to bag inBag=true` и `modData` должны быть на месте); `return ProbeGun from bag` → снова в инвентаре, `modData` и ID те же.
   - `drop ProbeGun` → лог `drop result ... containerType=floor inInventory=false`; `pickup ProbeGun` → лог `pickup before ... modData ...`, `pickup after ... found=true ... modData` (проверить, что тот же ID и `modData`).
   - `attach/detach part` (приаттачить оружие с частью) → **сохраниться** (Esc → Save) → выйти в меню/перезапустить и загрузить мир → в `OnGameStart` должны быть `OnGameStart probe item ...`/`OnGameStart probe recursive gun ...` с тем же ID, `modData` и `parts=...`; если оружие осталось на полу — `OnGameStart floor ProbeGun ...` (проверка, что часть и `modData` пережили save/load в сумке/на полу).
2. **UI/мировое меню:** `open station stub UI` из инвентаря — окно открывается, список из 3 строк, кнопка `PROBE OK` (клик → `station ui button click listCount=3`), скролл/закрытие крестиком (`station ui close`), ошибок Lua нет. ПКМ по земле рядом → `world menu ...` и `IGSTREL_PROBE: open station stub` → то же окно.
3. **Инструменты/электрика:** `tool + electricity test` — ожидается `perkLevel=...`, `sandboxOption=noOption`, `sandboxExistingOption=<число>`, отвёртка находится, сломанная — `isBroken=true` и не находится (если другой целой отвёртки ещё нет), после спавна целой — находится; в сумке — `recursiveFound=true`.
4. **Сеть (если поднимаете MP):** главное меню → Host → Start Server (или выделенный сервер с модом `IgstrelProbe`), зайти этим же клиентом в свой мир → `net self test` → в логе `net self isClient=true ...`, `net server got client command=probe ... text=hello-from-client value=7`, `net server sent reply ...`, `net client got server command=probeReply ... text=reply-from-server value=7`. Если MP поднять нельзя — записать «не проверено».

После запуска прислать выдержку `console.txt` (или строки `IGSTREL_PROBE`), я обновлю чек-лист, журнал решений (D2/D3/D4) и `MODIFICATIONS.md`.

### Запуск 8 — 23.12.2026 (частично; выдержка — [`console-excerpt-2026-12-23-run8.txt`](console-excerpt-2026-12-23-run8.txt))

Лог: `%UserProfile%\Zomboid\Logs\logs_2026-12-23_08-44\2026-12-23_00-41_DebugLog.txt` (накопительный, строки 8381–18882).

Подтверждено в игре:
- **Повторный save/load:** `ProbeGun id=1649334417` после загрузки снова с `modData.Igstrel` (все поля), `clip=true`, `parts=1 [IgstrelPart]`; `OnGameStart probe recursive gun ... container=none`, `floor probe guns=0`.
- **Мировое меню:** `world menu playerNum=0 worldObjects=1 floorItems=0` — событие приходит, пункт добавляется.
- **Окно станции:** `station ui open=true ... listCount=3 button=true`; клики `station ui button click listCount=3 selected=2`; закрытие `station ui close`; ошибок Lua нет.
- **Сумка:** `bag spawn Base.Bag_Schoolbag id=1090200465`; `bag move to bag added=true id=411487532 inBag=true inInventoryRecursive=true`; `bag return added=true ... getId=true inBag=false`. ID сохраняется при переносе туда-обратно. На этом оружии `modData` не писались (`hasModData=false`), поэтому перенос `modData` этой проверкой не покрыт.
- **Пол:** `drop result worldItem=true itemWorldItem=true containerType=nil inInventory=false`; `pickup after added=true found=true` (ID тот же, для двух экземпляров: 411487532 и 457692694). `modData` на них тоже не писались.
- **Инструменты/электрика:** `perkLevel=0`, `sandboxOption=noOption` (нашей опции нет — ожидаемо), `sandboxExistingOption=4` (API чтения опций работает); `Base.Screwdriver` `hasTag=true`; целая отвёртка находится через `getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)`; сломанная (`setCondition(0)`, `isBroken=true`) не находится, пока нет другой целой. Поиск в сумке отдельно не проверен (`tool bag absent` — сумки тогда ещё не было).
- **Сеть в SP:** `net self isClient=false isServer=false sendClientCommand=true sendServerCommand=true` → skipped.

Не проверялось в запуске 8 (логов нет): `attach/detach partB` (два `PartType`), `attached part state`, `clear parts`, `write Igstrel state` на новом оружии, save/load после сумки/пола с `modData` и частью, отвёртка в сумке, MP-roundtrip.

**Почему не поднялся MP (это не про наш мод):**
- При подключении клиента к серверу (`Host` из игры, `Mods=IgstrelProbe`) сервер кикает хоста:
  `connections.txt`: `force-disconnect checksum-File doesn't exist on the server: media/scripts/alicemodattachmentpoints.txt ... \AliceMod\42.15\media\scripts\AliceModAttachmentPoints.txt`;
  `DebugLog-server`: `user ex format will be kicked in 60000ms because Lua/script checksums do not match.`
  Причина: у клиента в профиле включены его обычные моды (AliceMod и др.) — при подключении клиент сверяет контрольные суммы **всех** активных модов, а на сервере только `IgstrelProbe`. Это классическое несовпадение набора модов клиент/сервер, а не проблема `IgstrelProbe`.
- Второй случай (08:59, отдельный запуск сервера): `IsoWorld.getAttachmentsHandler() is null at IsoWorld.loadedTileDefinitions(IsoWorld.java:1668)` → `Server Terminated`; мир `Saves\Multiplayer\servertest` на тот момент отсутствовал. Падение на загрузке тайлов до Lua-модов — тоже не про `IgstrelProbe`; проще использовать in-game `Host` (кооп), который в 08:47–08:53 доходил до `Server is listening on port 16261`.

Как обойти для MP-roundtrip (любой из вариантов):
1. **Чистый профиль модов у клиента:** главное меню → Mods → отключить все моды, оставить только `IgstrelProbe` → Host → Start Server → зайти этим же клиентом → пункт `net self test` в инвентаре. Ожидаем в логе `net self isClient=true ...`, `net server got client command=probe ...` (в `DebugLog-server.txt`), `net client got server command=probeReply ...`.
2. Либо в `servertest.ini` прописать `Mods=IgstrelProbe;...` со всем набором клиента и `WorkshopItems=...` (долго и не нужно для Mod-0).
3. Либо в `servertest.ini` попробовать `DoLuaChecksum=false` (не гарантируется, что уберёт проверку файлов; пробовать в последнюю очередь).

### Запуск 9 — 23.12.2026 (MP-roundtrip, два `PartType`, drop/pickup с `modData`; выдержка — [`console-excerpt-2026-12-23-run9.txt`](console-excerpt-2026-12-23-run9.txt))

Логи: `%UserProfile%\Zomboid\logs\2026-12-23_10-26_DebugLog-server.txt` (сервер кооп-хоста), `2026-12-23_10-24_DebugLog.txt` и `console.txt` (клиент/кооп-хост), `2026-12-23_10-26_connections.txt`/`_user.txt`.

Подтверждено в игре:
- **MP-roundtrip (кооп-хост, чистый профиль клиента):** `net self isClient=true isServer=false ...` → `net self sent client command module=IgstrelProbe command=probe` → сервер `net server got client command=probe player=IsoPlayer{ ID:47 } text=hello-from-client value=7` → `net server sent reply` → клиент `net client got server command=probeReply text=reply-from-server value=7`. Кика по checksum нет (`fully-connected` 11:30:05).
- **Два `PartType` на одном оружии:** `ProbePart` (`IgstrelPart`, id=1273613405) + `ProbePartB` (`IgstrelPartB`, id=917766294): `partB attach canAttach=true ... parts=2 [IgstrelPart,IgstrelPartB] A=1273613405 B=917766294`. После `attachWeaponPart` часть остаётся в инвентаре до явного `Remove`; после `Remove` — `container=nil`, `inInventory=false`, `getItemById=false` (искать через `getWeaponPart`).
- **Save/load с двумя частями и `modData`:** после перезагрузки `ProbeGun id=1772661855 clip=true ammo=15 parts=2 [IgstrelPart,IgstrelPartB] modData.Igstrel ... counter=2` (`OnGameStart` и рекурсивный поиск).
- **Drop/pickup с `modData` и частями:** `drop before ... modData.Igstrel counter=2` → `pickup after found=true ... parts=2 [IgstrelPart,IgstrelPartB] ... modData.Igstrel counter=2`. ID, `modData` и обе части сохраняются.
- **Инструменты/электрика (повтор):** `perkLevel=0`, `sandboxOption=noOption`, `sandboxExistingOption=4`, отвёртка находится по тегу, сломанная — нет (`tool bag absent` — сумка не спавнилась).
- **Окно/мировое меню (повтор):** `station ui open=true ... listCount=3`, клики по строкам 1/2/3, `station ui close`.

Не проверено в запуске 9: `detach`/`clear parts` (клики пришлись, когда оружие не было в руках — `skipped: primary is not ProbeGun`), перенос в сумку с `modData`, отвёртка в сумке, второй MP-клиент (отдельный процесс/машина), синхронизация `modData` предмета сервер→клиент при изменении на сервере.

Ошибка пробника: при `print inventory probe items` в лог сыпалось `Lua fail. Message: Tried to call nil` из `isProbeItemContainer` (`item:getItemContainer()` у предметов без такого метода; Kahlua логирует вызов отсутствующего Java-метода даже внутри `pcall`). На результат не влияло; исправлено проверкой `type(item.getItemContainer) ~= "function"`.
