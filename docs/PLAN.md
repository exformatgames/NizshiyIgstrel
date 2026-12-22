# План мода «Низший: Игстрел»

Спецификация MVP и зафиксированные договорённости. Статус: **согласовано, реализация не начата**.

## 1. Цель и рамки

- **Игра:** Project Zomboid Build 42, целевая версия **42.23+** (на машине установлена 42.23.0). Структура мода: `common/` + `42.23/`.
- **Тема:** оружие по мотивам цикла Дема Михайлова «Низший».
- **Первая версия (MVP):** два ствола и боеприпас к ним на **ванильной механике огнестрела**:
  - `base:weapon` с `Ranged = true`, кассетой-магазином (`MagazineType`) и кастомным типом боеприпаса (`AmmoType`);
  - собственные предметы, отображаемые имена, иконки (на старте допустимы временные), лут и один рецепт;
  - **без** собственного Lua-кода стрельбы, перезарядки, энергоячейки, перегрева и т.п. — это следующие этапы.
- **Без зависимостей** от других модов и библиотек.
- **Языки:** русский (основной) + английский.

## 2. Зафиксированные решения

| Что | Значение |
|---|---|
| Папка-репозиторий (= Workshop-репозиторий) | `C:\Users\exformat\Zomboid\Workshop\NizshiyIgstrel` |
| Название RU / EN | «Низший: Игстрел» / Nizshiy: Igstrel |
| Mod ID | `NizshiyIgstrel` |
| Папка мода | `Contents\mods\NizshiyIgstrel\` |
| Script module / imports | `NizshiyIgstrel`, `imports { Base }` |
| Версия | `42.23/`, `versionMin=42.23.0` |
| Формат оружия | лёгкий одноручный «Игстрел» + тяжёлый двуручный «Игстрел Mk2» |
| Механика | ванильный огнестрел, минимум Lua |

## 3. Концепт и лор

- Каноничного описания «игстрела» из книг в открытых источниках найти не удалось (поисковики недоступны, текст книг не найден). До появления цитат от заказчика используем рабочую трактовку:
  - **Игстрел** — компактный носимый рельсотрон (электромагнитный ускоритель), стреляющий металлическими иглами.
  - Эстетика мира «Низшего»: утилитарный тёмный металл, потёртости, маркировка, технологии «из-под Системы» — без глянца и декоративной роскоши.
  - **Игстрел** (лёгкий) — одноручный, короткий, для ближнего боя.
  - **Игстрел Mk2** (тяжёлый) — двуручный карабин с более длинной направляющей и отдельной ёмкой кассетой.
- Если заказчик пришлёт каноничные детали (внешний вид, принцип работы, как называются кассеты/заряд, кто выдаёт), правим тексты, лорные описания, иконки и звуки; ID предметов желательно сохранить.

## 4. Нейминг

Правило: ID предметов и mod ID — только `A-Za-z0-9` и одиночные разделители `-`, `.`, `_` (требование ModStorage с 42.23); без пробелов и кириллицы. Отображаемые имена живут в переводах.

| Полный ID | RU | EN | Назначение |
|---|---|---|---|
| `NizshiyIgstrel.Igstrel` | Игстрел | Igstrel | лёгкий одноручный пистолет-рельсотрон |
| `NizshiyIgstrel.IgstrelMk2` | Игстрел Mk2 | Igstrel Mk2 | тяжёлый двуручный игстрел |
| `NizshiyIgstrel.IgstrelNeedles` | Иглы для игстрела | Igstrel needles | боеприпас (стак) |
| `NizshiyIgstrel.IgstrelCassette` | Кассета игл | Needle cassette | магазин лёгкого игстрела |
| `NizshiyIgstrel.IgstrelCassetteMk2` | Кассета игл Mk2 | Needle cassette Mk2 | магазин тяжёлого игстрела |

Производные имена:

- **AmmoType:** `NizshiyIgstrel.IgstrelNeedles` (строка-ссылка на предмет игл; схема как у AuthenticZ: `AmmoType = AuthenticZClothing.Flare12GaugeShot`).
- **Иконки (`Icon`):** `Igstrel`, `IgstrelMk2`, `IgstrelNeedles`, `IgstrelCassette`, `IgstrelCassetteMk2` → файлы `common/media/textures/Item_<Icon>.png` (32×32).
- **Спрайты в руках (`WeaponSprite`):** `Igstrel`, `IgstrelMk2` (точный путь и имя файла сверить по рабочему B42-моду при реализации).
- **Звуковые события:** префикс `Igstrel_` (например, `Igstrel_Shoot`, `Igstrel_InsertAmmo`, `Igstrel_EjectAmmo`, `Igstrel_Rack`).
- **Рецепт:** `CraftIgstrelNeedles`.
- **Lua-файл лута:** `NizshiyIgstrel_Distributions.lua`.

## 5. Структура мода (план)

```text
Zomboid\Workshop\NizshiyIgstrel\             # корень репозитория = Workshop-папка
├─ workshop.txt                              # описание для Steam Workshop (этап публикации)
├─ preview.png                               # превью 512×512, 8-бит
├─ README.md, docs/, .gitignore, .git/       # локальное, в Workshop не уходит
└─ Contents\mods\NizshiyIgstrel\
   ├─ common\media\
   │  ├─ textures\
   │  │  ├─ Item_Igstrel.png
   │  │  ├─ Item_IgstrelMk2.png
   │  │  ├─ Item_IgstrelNeedles.png
   │  │  ├─ Item_IgstrelCassette.png
   │  │  ├─ Item_IgstrelCassetteMk2.png
   │  │  └─ weapons\...                      # спрайты стволов (позже)
   │  ├─ models_X\                           # 3D-модели (позже, опционально)
   │  └─ sound\                              # .ogg/.wav (позже)
   └─ 42.23\
      ├─ mod.info
      ├─ poster.png
      └─ media\
         ├─ scripts\
         │  ├─ NizshiyIgstrel_items.txt     # иглы, кассеты
         │  ├─ NizshiyIgstrel_weapons.txt   # Igstrel, IgstrelMk2
         │  ├─ NizshiyIgstrel_recipes.txt   # craftRecipe
         │  ├─ NizshiyIgstrel_models.txt    # позже, опционально
         │  └─ NizshiyIgstrel_sounds.txt    # позже, опционально
         └─ lua\
            ├─ shared\Translate\RU\{ItemName,Recipes,IG_UI,Tooltip}.json
            ├─ shared\Translate\EN\{ItemName,Recipes,IG_UI,Tooltip}.json
            └─ server\Items\NizshiyIgstrel_Distributions.lua
```

Разбиение скриптов на файлы — предложение; можно объединять. Имена файлов — строчными буквами (важно для Linux/macOS).

## 6. Предметы и стартовые характеристики

### 6.1 Оружие

Стартовые значения — от ванильных `Pistol` и `AssaultRifle` (42.23), не финальный баланс: тюнить после первых тестов в игре.

| Параметр | `Igstrel` (лёгкий) | `IgstrelMk2` (тяжёлый) |
|---|---|---|
| `ItemType` / `DisplayCategory` | `base:weapon` / `Weapon` | `base:weapon` / `Weapon` |
| `SubCategory` | `Firearm` | `Firearm` |
| Вес (`Weight`) | 1.8 | 4.2 |
| Хват | одноручный | двуручный: `TwoHandWeapon=true`, `RequiresEquippedBothHands=true` |
| Анимации | `SwingAnim=Handgun`, `RunAnim=Run_Weapon2`, `IdleAnim=Idle_Weapon2` | `SwingAnim=Rifle`, `RunAnim=Run_Weapon2`, `IdleAnim=Idle_Weapon2` |
| `AttachmentType` | `Holster` | `Rifle` |
| `AmmoType` | `NizshiyIgstrel.IgstrelNeedles` | `NizshiyIgstrel.IgstrelNeedles` |
| `MagazineType` | `NizshiyIgstrel.IgstrelCassette` | `NizshiyIgstrel.IgstrelCassetteMk2` |
| `MaxAmmo` | 12 | 24 |
| `FireMode` / `FireModePossibilities` | `Single` / `Single` | `Single` / `Single` |
| `WeaponReloadType` | `handgun` | `boltaction` (как у ванильного `AssaultRifle` с магазином; проверить в игре) |
| `chamberRoundType` | `LoadChamberHandgun` | `LoadChamberRifle` (проверить анимацию досылания) |
| `Ranged` / `IsAimedFirearm` | `true` / `true` | `true` / `true` |
| `MinDamage`–`MaxDamage` | 0.7–1.1 | 1.2–1.9 |
| `CriticalChance` / `CritDmgMultiplier` | 20 / 4.0 | 25 / 4.0 |
| `HitChance` | 50 | 45 |
| `AimingPerkCritModifier` / `HitChanceModifier` / `MinAngleModifier` / `RangeModifier` | 6 / 4 / 0.05 / 0 | 6 / 4 / 0.03 / 0 |
| `AimingTime` | 25 | 40 |
| `RecoilDelay` | 10 | 22 |
| `ReloadTime` | 25 | 35 |
| `MaxRange` / `MinRange` | 16 / 0.61 | 28 / 0.61 |
| `MaxHitcount` | 2 | 4 |
| `PiercingBullets` | `true` | `true` |
| `KnockdownMod` / `StopPower` / `PushBackMod` | 1.5 / 4.0 / 0.3 | 4.0 / 2.0 / 0.4 |
| `KnockBackOnNoDeath` | `true` | `true` |
| `JamGunChance` | 0 | 0 |
| `ConditionMax` / `ConditionLowerChanceOneIn` | 12 / 250 | 14 / 200 |
| `SoundRadius` / `SoundVolume` / `SoundGain` | 70 / 25 / 1.5 | 130 / 35 / 2.0 |
| `MetalValue` | 35 | 60 |
| `Tags` | `base:hasmetal;base:firearm` | `base:hasmetal;base:firearm` |
| Звуки | временно ванильные `M9*` (заменить своими) | временно ванильные `M16*` (заменить своими) |
| Иконка / спрайт | `Icon=Igstrel`, `WeaponSprite=Igstrel` (на старте можно ванильный спрайт) | `Icon=IgstrelMk2`, `WeaponSprite=IgstrelMk2` (на старте можно ванильный спрайт) |

Замысел: лёгкий — быстрый, относительно тихий, для ближнего боя, иглы прошивают до 2 целей; тяжёлый — дальше, больнее, громче, медленнее, прошивает до 4 целей. Кастомные обвесы (`ModelWeaponPart`) в MVP не подключаем.

### 6.2 Боеприпас и кассеты

| Поле | `IgstrelNeedles` | `IgstrelCassette` | `IgstrelCassetteMk2` |
|---|---|---|---|
| `DisplayCategory` / `ItemType` | `Ammo` / `base:normal` | `Ammo` / `base:normal` | `Ammo` / `base:normal` |
| `Weight` | 0.02 | 0.2 | 0.35 |
| `Icon` | `IgstrelNeedles` | `IgstrelCassette` | `IgstrelCassetteMk2` |
| `AmmoType` | — | `NizshiyIgstrel.IgstrelNeedles` | `NizshiyIgstrel.IgstrelNeedles` |
| `GunType` | — | `NizshiyIgstrel.Igstrel` | `NizshiyIgstrel.IgstrelMk2` |
| `MaxAmmo` | — | 12 | 24 |
| `count` (игл в одном предмете) | 10 | — | — |
| `CanStack` | да (по умолчанию) | `false` | `false` |
| `Tags` | `base:ammo` | `base:hasmetal;base:pistolmagazine` | `base:hasmetal;base:riflemagazine` |
| `MetalValue` | 1.0 | — | — |
| `StaticModel` / `WorldStaticModel` | временно ванильные (например, `9mmRounds`), позже своя модель | временно `GunMagazine` / `Gun_Pistol_Magazine` | временно `GunMagazine` / `gun_magazine_new` |

Заметки:

- `AmmoType` — полный ID предмета-игл; по этому ID игра ищет патроны при заполнении кассеты и перезарядке (схема рабочего мода AuthenticZ). Проверить в игре; при необходимости — вариант без модуля для предметов своего модуля.
- Иглы — общие для обоих стволов; кассеты разные (`MaxAmmo` и `MagazineType` у каждого ствола свои).
- Заполнение кассет иглами и перезарядка — штатная механика B42 (контекстное меню / радиальное меню перезарядки), отдельный рецепт для этого не нужен. Проверить в игре.

### 6.3 Иконки, спрайты, модели, звуки

- **Иконки:** `Icon = <Name>` → `common/media/textures/Item_<Name>.png`, 32×32 PNG (так устроено у рабочих модов Tactical Weapons и Firearms). В MVP — нарисовать простые читаемые пиксель-арт иконки для всех 5 предметов.
- **Спрайты в руках:** для первого билда можно взять ванильные (`Handgun03` / `AssaultRifle`) и заменить своими 2D-спрайтами до полировки; точное имя/путь спрайта сверить по рабочему B42-моду.
- **3D-модели:** не обязательны для MVP; на старте — ванильные `StaticModel`/`WorldStaticModel` как заглушки, позже собственные модели в `common/media/models_X`.
- **Звуки:** на старте — ванильные заглушки; позже собственные выстрелы/щелчки в `.ogg`/`.wav` в `common/media/sound` (`.bank` из модов не загружается). Для рельсотрона: резкий щелчок разряда + короткий свист иглы; перезарядка — тихие механические щелчки.

### 6.4 Лут

Файл `42.23/media/lua/server/Items/NizshiyIgstrel_Distributions.lua` по образцу `TW_ProDistributions01.lua` (Tactical Weapons):

```lua
require "Items/ProceduralDistributions"

table.insert(ProceduralDistributions.list["GunStorePistols"].items, "NizshiyIgstrel.Igstrel")
table.insert(ProceduralDistributions.list["GunStorePistols"].items, 0.5)
-- и так далее: сначала ID предмета, затем вес; список контейнеров и их веса — в таблице ниже
```

Черновые веса (доля в пуле контейнера; ключи и содержимое контейнеров сверены с `ProceduralDistributions.lua` 42.23; устаревшие `GunStoreDisplayCase`/`GunStoreCounter`/`GunStoreShelf` не используем):

| Контейнер | `Igstrel` | `IgstrelMk2` | `IgstrelCassette` | `IgstrelCassetteMk2` | `IgstrelNeedles` |
|---|---|---|---|---|---|
| `GunStorePistols` | 0.5 | — | 0.8 | — | — |
| `GunStoreRifles` | — | 0.05 | — | 0.2 | — |
| `GunStoreMagsAmmo` | — | — | 1.0 | 0.2 | 1.5 |
| `PoliceStorageGuns` | 0.2 | 0.1 | 0.4 | 0.2 | 0.8 |
| `ArmyStorageGuns` | 0.05 | 0.4 | 0.1 | 0.5 | 0.5 |
| `ArmyStorageAmmunition` | — | — | 0.2 | 0.4 | 1.0 |

- Игстрел — редкая экзотика: в обычном оружейном магазине чаще лежит лёгкий ствол (полка пистолетов), тяжёлый Mk2 — почти эксклюзив военных складов.
- Веса — стартовые; после тестов отбалансировать, чтобы стволы не вытесняли ванильные пистолеты/винтовки.
- Дистрибуция применяется к новым контейнерам/новым регионам; проверять на новом сохранении или через debug-спавн предметов.

### 6.5 Рецепт

Один рецепт в `NizshiyIgstrel_recipes.txt` (черновик; точные `category`, `Tags` и инструменты сверить с ванильными `recipes_ammunition.txt` / `recipes.txt`):

```text
module NizshiyIgstrel
{
    imports
    {
        Base,
    }

    craftRecipe CraftIgstrelNeedles
    {
        timedAction = Making,
        time = 60,
        category = Weaponry,
        inputs
        {
            item 1 Base.ScrapMetal,
            item 1 tags[base:pliers] mode:keep,
        }
        outputs
        {
            item 10 NizshiyIgstrel.IgstrelNeedles,
        }
    }
}
```

- 1 × металлолом + плоскогубцы (остаются у игрока) → 10 игл.
- Рецепт изготовления кассет — не в MVP (кассеты только в луте).

## 7. Технические заметки (42.23)

- **Скрипты предметов:** `module NizshiyIgstrel { imports { Base, } item ... }`; файлы в `42.23/media/scripts/`. Ванильные образцы: `...\ProjectZomboid\media\scripts\generated\items\weapon.txt`, `normal.txt`, `...\generated\recipes\recipes.txt`.
- **`42.23/mod.info`** (черновик):

  ```ini
  name=Низший: Игстрел
  id=NizshiyIgstrel
  author=exformat
  modversion=0.1.0
  versionMin=42.23.0
  description=Компактный носимый рельсотрон и тяжёлый Игстрел Mk2.
  description=Оружие, кассеты и иглы для Project Zomboid Build 42.23+.
  poster=poster.png
  ```

  `mod.info` — только строчными буквами, без скрытого `.txt`. `id` — без пробелов/кириллицы.
- **Переводы (42.15+):** JSON в `media/lua/shared/Translate/<LANG>/`.
  - `ItemName.json`: ключ — полный тип, `"NizshiyIgstrel.Igstrel": "Игстрел"`.
  - `Recipes.json`: ключ — ID рецепта, `"CraftIgstrelNeedles": "Изготовить иглы для игстрела"`.
  - `IG_UI.json`, `Tooltip.json` — по необходимости (лорные описания и подсказки).
  - Формат ключей сверен с рабочими модами (AliceMod, 42.15+). Файлы — UTF-8.
- **Локальный запуск:** `Zomboid\Workshop\NizshiyIgstrel` игра видит как локальный Workshop-репозиторий; не дублировать в `Zomboid\mods`. Логи — `Zomboid\console.txt` и `Zomboid\logs\`.
- **`workshop.txt`** (в корне Workshop-папки, для публикации): `version=1`, `title=Низший: Игстрел`, многострочное `description=`, `tags=`, `visibility=public` (шаблон — `Zomboid\Workshop\ModTemplate\workshop.txt`). `preview.png` — до 512×512, 8-бит.

## 8. Этапы работ

- [x] **M0. Исследование и договорённости** — изучены структура B42, ванильные скрипты и моды-образцы; зафиксированы место, версия, имена, объём MVP; создан репозиторий с документацией.
- [ ] **M1. Каркас мода** — структура `Contents\mods\NizshiyIgstrel\...`, `42.23/mod.info`, `workshop.txt`, заглушки `poster.png`/`preview.png`, пустые скрипты; мод виден в списке модов и загружается без ошибок.
- [ ] **M2. Лёгкий «Игстрел»** — скрипты игл, кассеты и ствола; переводы RU/EN; временные иконки/спрайты/звуки; проверка в игре: выдача предметов, заполнение кассеты иглами, вставка кассеты, стрельба, извлечение кассеты.
- [ ] **M3. Тяжёлый «Игстрел Mk2»** — вторая кассета и ствол; проверка тех же сценариев; первичная балансировка.
- [ ] **M4. Лут и крафт** — `NizshiyIgstrel_Distributions.lua`, рецепт `CraftIgstrelNeedles`; проверка на новом мире/контейнерах и в меню крафта.
- [ ] **M5. Полировка и публикация** — собственные иконки и спрайты, собственные звуки, тултипы/лорные описания, `poster.png`/`preview.png`, финальная проверка логов, заполнение `workshop.txt`; публикация — вручную через игру.

## 9. Чек-лист проверки в игре (42.23.0)

- [ ] Мод `NizshiyIgstrel` отображается в списке модов, включается, игра загружается без ошибок в `console.txt`.
- [ ] Все 5 предметов находятся через debug-спавн/поиск по ID; названия на RU и EN корректны; иконки отображаются (не «?»).
- [ ] Оба ствола стреляют, тратят боеприпас, наносят урон, ломаются со временем; нет ошибок Lua.
- [ ] Кассета заполняется иглами, вставляется в свой ствол, извлекается; чужая кассета не подходит.
- [ ] Лут появляется в целевых контейнерах нового мира; рецепт игл виден и работает.
- [ ] После правок — чистая загрузка без дублей мода (нет копии в `Zomboid\mods` или подписки на свою Workshop-версию).

## 10. Открытые вопросы

1. **Канон «игстрела»** из книги: внешний вид, принцип работы, кто выдаёт/производит, как называются боеприпасы и кассеты. Пока — наша трактовка (рельсотрон под иглы).
2. **Визуал и звук:** делаем ли собственные 3D-модели и анимации (или достаточно 2D-спрайтов) и нужны ли уникальные звуки выстрела/перезарядки, или на первое время оставить ванильные.
3. **Следующий этап после MVP:** энергоячейка/заряд, пробитие с эффектами, перегрев, автоогонь, кастомные обвесы — что интересно в первую очередь.
4. **Публикация в Steam Workshop:** аккаунт/название страницы, теги, описание — ближе к M5.
