# Mod-0 — проверка API и прототип (PZ 42.23.0)

Статус: **в работе: этапы 1–2 закрыты (выстрел/запрет/подмена/хиты подтверждены в запусках 4–5), подготовлен этап 3 (хранение состояния, запуск 6)**. Цель — за 3–7 рабочих дней получить ответы на критические технические вопросы и зафиксировать решения до Mod-1. Это исследовательский этап: код прототипа одноразовый, в продуктовую архитектуру попадают выводы и минимальные проверенные заготовки.

- **Сборка:** 42.23.0 (bda9fe80f6) — см. `%UserProfile%\Zomboid\version.txt`.
- **Исходники для сверки:** `C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid\media\lua\`.
- **Нормативная база:** [`MODIFICATIONS.md`](MODIFICATIONS.md) §9 (Mod-0), [`PLAN.md`](PLAN.md) §8, [`IGSTREL_RULES.md`](IGSTREL_RULES.md) v1.1.
- **Стенд:** отдельный тестовый мир; временный мод-пробник с собственным ID (например, `IgstrelProbe`), чтобы не засорять `NizshiyIgstrel`. Мод-пробник не публиковать.
- **Логи:** `%UserProfile%\Zomboid\console.txt`; искать по метке `IGSTREL_PROBE`.
- **Результаты:** отмечать пункты здесь, заполнить журнал решений в конце. Логи и скриншоты складывать в `docs/research/mod0/` (создать при первом тесте).

> Правило: неожиданный результат — это тоже результат. Записываем факт и меняем план, а не обходим молча. После Mod-0 пересмотреть оценку в [`COMPLEXITY.md`](COMPLEXITY.md) и, если нужно, решения в [`MODIFICATIONS.md`](MODIFICATIONS.md).

## 1. Стенд (0,5 дня)

Подготовлено и проверено в игре 22.12.2026 (подробности — [`docs/research/mod0/README.md`](research/mod0/README.md), выдержка лога — [`console-excerpt-2026-12-22.txt`](research/mod0/console-excerpt-2026-12-22.txt)):

- исходник пробника в репозитории: `docs/research/mod0/probe-mod/Contents/mods/IgstrelProbe/` (ID `IgstrelProbe`, `42.23/mod.info`, скрипты `igstrelprobe_items.txt` с `ProbeItem`/`ProbeGun`, Lua `client/igstrelprobe.lua`);
- рабочая копия для игры: `%UserProfile%\Zomboid\Workshop\IgstrelProbe\Contents\mods\IgstrelProbe\` (локальный staged Workshop-репозиторий, не публиковать);
- `Events.OnGameStart` печатает `IGSTREL_PROBE lua-load ok` и `IGSTREL_PROBE OnGameStart build=... player=...`, затем проверяет `instanceItem("IgstrelProbe.ProbeGun")`;
- в меню предмета (ПКМ по инвентарю) пробник добавляет пункты `IGSTREL_PROBE: add ProbeGun` / `add ProbeItem` — запасной способ спавна без debug-режима и ранняя проверка `OnFillInventoryObjectContextMenu`;
- `mod.info` лежит в `42.23/` — заодно подтвердит, что версионная раскладка подхватывается в 42.23.0 (по коду `ZomboidFileSystem.getModVersionDirName` каталог `42.23` допустим).

- [x] Создать мод-пробник: `mod.info`, тестовый предмет/оружие, Lua-файл с `Events.OnGameStart` и `print("IGSTREL_PROBE ...")`. — выполнено, см. выше.
- [x] Убедиться, что метка появляется в `console.txt`; записать путь к логу. — `%UserProfile%\Zomboid\console.txt`: `IGSTREL_PROBE lua-load ok` (15493), `IGSTREL_PROBE OnGameStart build=42.23.0 bda9fe80f6 player=true` (16053), `spawn ... ok=true` (16056–16057); выдержка в `docs/research/mod0/`.
- [ ] Проверить доступ к debug-спавну предметов и тестовому миру. — тестовый мир проверен: `Saves\Sandbox\2026-12-22_18-38-56`, в `mods.txt` только `IgstrelProbe`; debug-спавн через UI не подтверждён (пользователь не нашёл, как открыть). Путь по исходникам 42.23.0: кнопка DEBUG в развёрнутой панели `ISEquippedItem` (`client/ISUI/ISEquippedItem.lua` 458–463, 887–900) → `ISDebugMenu` → MAIN → Items (`client/DebugUIs/DebugMenu/ISDebugMenu.lua:23`) → `ISItemsListViewer` / `ISItemsListTable` (двойной клик по строке или кнопки ×1/×2/×5/×N; `client/ISUI/AdminPanel/ISItemsListTable.lua:96,188–199`). Для спавна использовано контекстное меню пробника (работает); проверить кнопку DEBUG при следующем запуске. Наблюдение: `Missing: ProbeItem` в логе (строка 16170), на спавн не повлияло.
- [x] Зафиксировать сборку игры и список включённых модов стенда. — сборка `42.23.0 bda9fe80f6`; мир `2026-12-22_18-38-56`, `mods.txt`: только `IgstrelProbe`; `console.txt`: `loading IgstrelProbe` (15466).

## 2. Выстрел: перехват и списание (критично; 1,5–2 дня)

Что уже видно в исходниках 42.23.0 (`shared/TimedActions/ISReloadWeaponAction.lua`):

- ваниль решает, стрелять ли, в `attackHook`, подключённом через `Hook.Attack` (435–474, регистрация 552);
- `canShoot` (416–431) проверяет `Safe`, заклинивание, патрон в патроннике/счётчик;
- списание патрона идёт в `onShoot` по `Events.OnWeaponSwingHitPoint` (478–536, регистрация 550); списание на клиенте отключено через `if not isClient()`;
- `OnPlayerAttackFinished` (538–546, 551) передёргивает оружие после выстрела;
- `getBestMagazine`, `isContainsClip`, `getCurrentAmmoCount` и т.п. используются ванильной перезарядкой (322–377).

Проверки:

Запуск 2 (22.12.2026): спавн/зарядка `ProbeGun` и переключатель `block shot` в логе подтверждены, но вызовов `Hook.Attack`/`canShoot`/событий атаки нет — выстрел не зафиксирован (пистолет не был взят в руки). Запуск 3: выстрелы зафиксированы (`canShoot` → `Hook.Attack` → `OnPlayerAttackFinished`), но `blockShot` не срабатывал из-за ошибки пробника: `getType()` возвращает `"ProbeGun"` без модуля. Исправлено на `getFullType()`. Запуск 4 (22.12.2026): подтверждено в игре — `canShoot` с `blockShot=true result=false` реально запрещает выстрел (нет `OnWeaponSwingHitPoint`/попадания, патроны не тратятся), обычный выстрел работает (`canShoot` → `Hook.Attack` → `OnWeaponSwingHitPoint` → `OnWeaponHitCharacter` → `OnPlayerAttackFinished`); `OnWeaponHitXp` в SP не приходит, `OnPlayerGetDamage` не проверялся. Инструкция и лог — [`docs/research/mod0/README.md`](research/mod0/README.md). Вывод для продукта: типы предметов сравнивать по `getFullType()`; запрет через `ISReloadWeaponAction.canShoot` рабочий.

- [ ] Добавить свой `Hook.Attack`-обработчик: печатать игрока, оружие, `chargeDelta`. Убедиться, что он вызывается для тестового оружия, и понять, как часто (нажатие/удержание). — подтверждено (запуск 4): вызывается 1 раз на попытку, `chargeDelta` ~3–82, `attackStarted=true`.
- [ ] Выяснить семантику `Hook.Attack`: допускает ли несколько подписчиков, важен ли возврат, можно ли не допустить `DoAttack`. Статически (22.12.2026, `projectzomboid.jar`): `IsoLivingCharacter.AttemptAttack` вызывает `TriggerHook("Attack", this, chargeDelta, weapon)`; `LuaHookManager.TriggerHook` использует `Event.trigger`, который возвращает `true` при **любом** непустом списке колбэков и не смотрит на возврат Lua-функций; ванильный `attackHook` сам вызывает `character:DoAttack(0)`/`DoAttack(chargeDelta)`. Значит, второй колбэк вызывается, но запретить выстрел возвратом нельзя; проверено в игре: запрет через обёртку `ISReloadWeaponAction.canShoot` рабочий (запуск 4).
- [ ] Проверить порядок вызовов: наш `Hook.Attack` → ванильный `Hook.Attack` → `OnWeaponSwingHitPoint` → `OnPlayerAttackFinished`. Записать последовательность. (Порядок колбэков — порядок `.Add`; ваниль регистрирует `attackHook` при загрузке `ISReloadWeaponAction.lua`, свой колбэк добавится позже.) — фактически (запуск 4): ванильный `attackHook` (внутри `canShoot`) → наш `Hook.Attack` → `OnWeaponSwingHitPoint` → `OnWeaponHitCharacter` (если попадание, тот же кадр) → `OnPlayerAttackFinished`.
- [ ] **Запрет выстрела:** выставить в тестовом состоянии флаг «стрелять нельзя» и убедиться, что нет выстрела, расхода ванильных патронов, звука, отдачи, XP. Зафиксировать, что именно удалось/не удалось заблокировать. — запуск 5: `canShoot result=false` → нет `OnWeaponSwingHitPoint`/попадания/`OnPlayerAttackFinished`, патроны 15 остаются; пользователь подтвердил «оружие перестаёт стрелять»; звук/отдача/`DoAttack(0)` инструментально не проверены.
- [ ] Сделать тестовое оружие, у которого ванильный `onShoot` не тратит наши патроны/энергию. Проверить, что ванильные проверки (`isJammed`, `isRoundChambered`, `getCurrentAmmoCount` в `canShoot`) не блокируют выстрел и не считают оружие пустым. — запуск 5: `customShot=true` при `ammo=0/chambered=false` даёт `canShoot result=true` (гейт `customAmmo>0`), три выстрела прошли, `OnWeaponSwingHitPoint custom onShoot` не тратит ванильные `ammo/chambered`; 4-й — `result=false`. Ванильный `onShoot` (после `OnWeaponSwingHitPoint`) при `ammo=0/chambered=false` в `canShoot vanilla=false result=false` — пустое оружие блокируется ванильно.
- [ ] Проверить альтернативу: подмена/снятие обработчика `Events.OnWeaponSwingHitPoint` только для наших стволов (или точечная подмена `ISReloadWeaponAction.onShoot`). Работает ли и не ломает ли ванильное оружие. Записать как запасной путь. — запуск 5: диспетчер `Events.OnWeaponSwingHitPoint.Remove(vanillaOnShoot)` + свой обработчик; для `ProbeGun` списывает `probeCustomAmmo`, для остального оружия делегирует ванильному `onShoot` (в запуске 5 только `ProbeGun`; ванильное оружие на этом стенде не проверялось).
- [ ] Проверить, какие Lua-события доступны при попадании (`OnWeaponHitXp`, `OnWeaponHitCharacter` и др.): можно ли узнать цель, урон, число поражённых. Без этого пробитие `N` и застревание патронов потребуют собственного контроллера/расчёта. Статически (22.12.2026): события существуют — `OnWeaponHitCharacter(attacker, target, weapon, damage)` (`IsoGameCharacter.Hit`), `OnWeaponHitXp(owner, weapon, hitObject, damage, hitCount)` (`XpUpdate.lua:50`), `OnPlayerGetDamage(character, damageType, damage)`; нужна проверка в игре, приходит ли каждое и с какими значениями для игстрела. — запуски 4-5: `OnWeaponHitCharacter` приходит в SP (цель `IsoZombie`, `damage`, по одному на выстрел); `OnWeaponHitXp` в запуске 4 не пришёл, в запуске 5 пришёл (`damage`/`hitCount=1`) — для продукта надёжнее `OnWeaponHitCharacter` (всегда) + `OnWeaponHitXp` для `hitCount`/XP; `OnPlayerGetDamage` приходит в SP (`type=BLEEDING`, кадры 456+).
- [ ] Перезарядка: посмотреть, как для нашего оружия выглядят ванильные меню перезарядки (контекстное и радиальное), где добавляются пункты, можно ли скрыть/подменить их только для игстрела. Файлы для сверки: `ISInventoryPaneContextMenu.lua` (`doReloadMenuForWeapon` ~1876–1912, `doReloadMenuForMagazine` ~1844–1855), `ISReloadWeaponAction.lua`, `client/ISUI/ISFirearmRadialMenu.lua` (`CInsertMagazine`, `CEjectMagazine`, ...). — статически: контекстные пункты добавляются в `ISInventoryPaneContextMenu` (вызовы в 844/850), радиальные — команды `ISFirearmRadialMenu` (22–304); подготовлено к запуску 5 (пункт `hide reload` подавляет `doReloadMenuForWeapon` и `ISFirearmRadialMenu.fillMenu` для `ProbeGun`, иначе логирует пункты/срезы).
- [ ] **Вывод:** выбрать архитектуру выстрела — (A) ванильный выстрел + наш контроль через хуки, (B) собственный контроллер выстрела, (C) гибрид/точечная подмена. Записать в журнал решений. — данные запусков 4–5: вариант A рабочий (`canShoot`-обёртка для запрета + `OnWeaponSwingHitPoint`-диспетчер для нашего списания, ванильное оружие не ломается); для игстрела (свой расход `C`, блокировка при нуле энергии) — гибрид A/C: ванильная стрельба как транспорт + `canShoot`/`OnWeaponSwingHitPoint`/`OnWeaponHitCharacter` для нашего состояния; собственная Ballistika/`N` — в `OnWeaponHitCharacter`/`OnWeaponHitXp`. Окончательное решение — журнал D1 после этапа 3.

## 3. Хранение и сохранение состояния (критично; 1–1,5 дня)

Подготовлено к запуску 6 (22.12.2026, ещё не проверено в игре; инструкция — [`docs/research/mod0/README.md`](research/mod0/README.md)): в пробник добавлены `write/print Igstrel state` (modData + `setContainsClip`), `attach/detach part` (собственный `IgstrelPart`), `print inventory probe items` (ID-поиск `getItemById`/`getItemWithID`/`getItemWithIDRecursiv`), лог `OnGameStart` про `ProbeGun`/`ProbePart` и их `modData` (save/load).

- [ ] `weapon:getModData().Igstrel = { version = 1, ... }`: вложенные таблицы, массивы, числа, строки, флаги. Проверить сохранение/выход/загрузку, выброс/подбор, перенос в контейнер и обратно, перенос между контейнерами, ношение в сумке.
- [ ] Проверить, что `modData` не теряется при перемещении предмета и не размножается при копировании/разделении стака (если применимо).
- [ ] Проверить ссылки по ID: `ItemContainer:getItemById(long-id)` / `getItemWithID(int)` / `getItemWithIDRecursiv(int)` существуют; `InventoryItem:getID()` возвращает `int`, `setID(int)` (см. `ISReloadWeaponAction.lua:7`, `ServerCommands.lua:11–12`). Уникален ли ID, переживает ли сохранение/загрузку, как найти предмет в другом контейнере или на земле.
- [ ] **Вариант A:** `attachWeaponPart(part, true)` или `attachWeaponPart(character, part)` с собственным `PartType`. Можно ли повесить два магазина (разные слоты/типы)? Что возвращает `getWeaponPart`? Не показываются ли служебные части в ванильном UI? Переживают ли сохранение/загрузку и MP? `getWeaponPart`/`attachWeaponPart`/`detachWeaponPart` есть — см. `ISUpgradeWeapon.lua:56` (`attachWeaponPart(character, part)`), `ISRemoveWeaponUpgrade.lua:39–40` (`detachWeaponPart(character, part)`), `ISInventoryPaneContextMenu.lua:770`.
- [ ] **Вариант C (виртуальное хранилище):** сохранение описания предмета в `modData` и восстановление через фабрику предметов. Достаточно ли полей (тип, количество, состояние, собственный `modData`), чтобы не терять данные магазина/АКБ.
- [ ] Сравнить A/B/C по критериям: нет потерь после save/load, нет дюпов, работает в MP, поддерживает несколько предметов (два магазина), сложность кода. Выбрать и записать.
- [ ] Записать структуру состояния v1 и правило миграций.

## 4. Сеть и авторитет сервера (1–1,5 дня; допустимо частично отложить)

- [ ] Поднять локальную мультиплеер-сессию (хост + второй клиент), если есть возможность. Если нет — записать «не проверено» и заложить риск.
- [ ] Roundtrip: клиент `sendClientCommand(player, "Igstrel", "probe", args)` → сервер `Events.OnClientCommand` → сервер меняет состояние → `sendServerCommand(player, ...)` → клиент `Events.OnServerCommand`. Убедиться, что сообщения доходят и печатаются в логах.
- [ ] Проверить, что изменённый на сервере `weapon:getModData().Igstrel` виден клиенту; нужен ли явный payload или передача `modData`. Проверить наличие метода передачи modData у предмета (например, `transmitModData`).
- [ ] Проверить, что выстрел/списание энергии выполняются один раз и на нужной стороне (в SP и MP). В ванильном `onShoot` списание идёт только у не-клиента — учесть.
- [ ] Проверить поведение при быстрых повторных запросах (два действия подряд): нет ли двойного списания/дюпов. Достаточно грубой проверки; глубокие тесты — в Mod-1.
- [ ] **Вывод:** схема команд/ответов, кто владеет истиной, объём MP-тестов на Mod-1.

## 5. Инструменты и электрика (0,5 дня)

- [ ] `player:getPerkLevel(Perks.Electricity)` возвращает уровень. Проверить, как читать порог из sandbox-настройки (если он настраиваемый).
- [ ] `player:getInventory():getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)` находит обычную отвёртку, в том числе в сумке; сломанную — не находит. Проверить `containsTagEvalRecurse`.
- [ ] Убедиться, что тег `base:screwdriver` соответствует `ItemTag.SCREWDRIVER` в 42.23.0. (`Perks.Electricity` — правильное имя, не `Electrical`.)

## 6. UI и взаимодействие со станцией (0,5–1 день)

- [ ] Окно: `ISCollapsableWindow:derive(...)` со `ISScrollingListBox` и кнопкой; открыть из контекстного меню предмета, закрыть, проверить клики/скролл; ошибок в `console.txt` нет.
- [ ] Контекстное меню предмета: `Events.OnFillInventoryObjectContextMenu` (или `OnPreFill...`) — добавить пункт только для наших предметов; остальные не затронуты.
- [ ] Мировое меню: `Events.OnFillWorldObjectContextMenu` — добавить пункт для выбранного объекта-станции/заглушки. Найти минимальный способ разместить стационарный объект станции в 42.23.0 (существующий объект или собственный `IsoObject`) и открыть по нему окно.
- [ ] Проверить, как в ванильном `ISInventoryPaneContextMenu` устроены пункты перезарядки оружия (`transferIfNeeded`, `getBestMagazine` и т.п.), чтобы понимать, что скрывать/заменять у наших стволов.
- [ ] **Вывод:** прототип UI-окна и точки входа; решение о станционном объекте.

## 7. Итог Mod-0

- [ ] Все критические пункты имеют явный статус; неясные вынесены в риски.
- [ ] Заполнен журнал решений ниже.
- [ ] Обновлены `MODIFICATIONS.md` (§8–9, если решения меняют технику/этапы), `PLAN.md` (если меняются этапы/архитектура) и `COMPLEXITY.md` (оценка после Mod-0).

**Go / No-go:**

- есть надёжный способ не допустить выстрел без энергии/патрона и списывать ровно один раз → можно начинать Mod-1;
- нет → пересматриваем архитектуру (собственный контроллер выстрела/тайм-действие) и оценку; **не** начинаем Mod-1 по старому плану;
- хранение съёмных предметов не решается без потерь/дюпов → не начинаем Mod-1, меняем схему или ограничения.

## Журнал решений

Заполнить по итогам проверок.

| № | Вопрос | Решение | Основание (тест/файл/лог) | Дата |
|---|---|---|---|---|
| D1 | Точка перехвата и запрета выстрела; архитектура выстрела | Ванильная стрельба как транспорт + `ISReloadWeaponAction.canShoot` (запрет) и диспетчер `Events.OnWeaponSwingHitPoint` (наше списание `C`); блокировка при нуле энергии через `canShoot`; попадания/`N` — `OnWeaponHitCharacter`/`OnWeaponHitXp` | запуски 4–5 (`console-excerpt-2026-12-22-run4.txt`, `run5.txt`): blockShot/customShot подтверждены; `OnWeaponHitCharacter` всегда, `OnWeaponHitXp` с `hitCount` (не всегда в SP) | 22.12.2026 |
| D2 | Схема хранения магазинов/АКБ/корпусов (A/B/C) | | | |
| D3 | Схема синхронизации и авторитета | | | |
| D4 | Станционный объект и UI | | | |
| D5 | Границы Mod-1 после полученных данных | | | |
| D6 | Нужен ли MP в первом релизе (если проверки меняют картину) | | | |

## Приложение. Зацепки в исходниках 42.23.0

Корень: `C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid\media\lua\`. Номера строк — для сборки 42.23.0 (bda9fe80f6); при обновлении игры проверить заново.

| Что | Где |
|---|---|
| `canShoot` (проверка готовности оружия) | `shared/TimedActions/ISReloadWeaponAction.lua` 416–431 |
| `attackHook` (решение стрелять; `Hook.Attack`) | `shared/TimedActions/ISReloadWeaponAction.lua` 435–474, регистрация 552 |
| `Hook.Attack`: вызов из `AttemptAttack`, возврат `Event.trigger` | `projectzomboid.jar`: `IsoLivingCharacter.AttemptAttack`, `LuaHookManager.TriggerHook`, `Lua.Event.trigger` |
| События `OnWeaponHitCharacter` / `OnPlayerGetDamage` / `OnWeaponSwingHitPoint` | `IsoGameCharacter.Hit`, `PlayerHitPacket.processServer`; `LuaEventManager` (все три зарегистрированы) |
| Отвёртка: `ItemCodeOnTest.hasScrewdriver` в ванили отсутствует | использовать `getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)` / `containsTagEvalRecurse` (`client/ISUI/ISWorldObjectContextMenu.lua` 1250, 1375; `client/ISUI/ISInventoryPaneContextMenu.lua` 3783, 3794) |
| ID предмета: `getID()`/`setID`, поиск в контейнере | `InventoryItem`, `ItemContainer` (`getItemById(long)`, `getItemWithID(int)`, `getItemWithIDRecursiv(int)`); `ISReloadWeaponAction.lua` 7 |
| Радиальное меню оружия | `client/ISUI/ISFirearmRadialMenu.lua` (`CInsertMagazine`, `CEjectMagazine`, ...) |
| Сверка раскладки `Zomboid\Workshop\<repo>\Contents\mods\<id>\...` | `projectzomboid.jar`: `SteamWorkshop.getStageFolders`, `ZomboidFileSystem.getStagedItemModsFolders`, `getAllModFoldersAux` |
| `onShoot` (списание патрона по `OnWeaponSwingHitPoint`) | `shared/TimedActions/ISReloadWeaponAction.lua` 478–536, регистрация 550 |
| `OnPlayerAttackFinished` (передёргивание после выстрела) | `shared/TimedActions/ISReloadWeaponAction.lua` 538–546, регистрация 551 |
| Ванильный поток перезарядки через `getBestMagazine`/`isContainsClip` | `shared/TimedActions/ISReloadWeaponAction.lua` 322–377 |
| `Perks.Electricity` (не `Electrical`) | `shared/TimedActions/ISFixGenerator.lua` 84 |
| Отвёртка: `ItemTag.SCREWDRIVER` + `predicateNotBroken` | `client/Vehicles/ISUI/ISVehicleMechanics.lua` 1567–1568; `client/ISUI/ISInventoryPaneContextMenu.lua` 3783, 3794 |
| Части оружия: `getWeaponPart` / `attachWeaponPart` / `detachWeaponPart` | `client/ISUI/ISInventoryPaneContextMenu.lua` 770; `shared/TimedActions/ISUpgradeWeapon.lua` 56; `shared/TimedActions/ISRemoveWeaponUpgrade.lua` 39–40 |
| `getItemById` / `getItemWithID` | например, `shared/TimedActions/ISReloadWeaponAction.lua` 7; `client/ServerCommands.lua` 11–12 |
| `sendClientCommand` / `Events.OnClientCommand` | `server/ClientCommands.lua` 1347 (и множество вызовов `sendClientCommand` в `client/`) |
| `sendServerCommand` / `Events.OnServerCommand` | `client/ServerCommands.lua` 225 |
| Контекстные меню | `client/ISUI/ISInventoryPaneContextMenu.lua` 374, 935; `client/ISUI/ISWorldObjectContextMenu.lua` 213 |
| UI: `ISCollapsableWindow`, `ISScrollingListBox`, `ISTextEntryBox`, `ISModalDialog` | `client/ISUI/` |
| Debug-спавн предметов через UI (кнопка DEBUG → MAIN → Items) | `client/ISUI/ISEquippedItem.lua` 458–463, 887–900; `client/DebugUIs/DebugMenu/ISDebugMenu.lua` 23; `client/ISUI/AdminPanel/ISItemsListViewer.lua`; `client/ISUI/AdminPanel/ISItemsListTable.lua` 96, 188–199 |
