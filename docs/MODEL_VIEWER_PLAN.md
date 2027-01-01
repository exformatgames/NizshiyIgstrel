# План: 3D-просмотрщик и редактор модели оружия (вкладка «Модель»)

Статус: **v1 выполнен в ветке `feature/model-viewer` (ответвлена от `dev` @ `441bd26`): этапы 0–4 и доработки 3.1–3.6 сделаны.** Сравнение двух моделей, 3D-гизмо и экспорт PNG закрыты как «не требуется».

## Цель

Дать в браузерном GUI `igstrel-pack` визуальный 3D-вьюпорт (WebGL) для проверки и настройки моделей оружия:
- само оружие (крупно, точка origin / хвата, дочерние attachment'ы);
- персонаж (`MaleBody` / `FemaleBody`) в выбранной позе, держащий оружие (проверка масштаба, ориентации и хвата);
- живое обновление сцены при правке `scale`, `offset`, `rotate` (и JSON `attachment`) без перезапуска Project Zomboid.

Ассеты Project Zomboid читаются **по требованию из установленной игры** и не копируются в репозиторий.

---

## 1. Фактическое состояние репозитория и окружения (проверено)

| Что | Факт |
|---|---|
| Ветка и git | `feature/model-viewer` создана от чистого `dev` (`441bd26`, `ahead 1` от `origin/dev`). Незакоммиченных правок нет. |
| Рефакторинг UI | **Уже в `dev`** (`441bd26 refactor(ui): модульная архитектура UI (refactor/ui-modules, шаги 0–6)`). В `src/ui/public/` уже есть `ui/ui-kit.js`, `modules/model-editor/{vm,view}.js`, `modules/icon-picker/`, `modules/ref-picker/`, `modules/translations/`, `modules/folder-tree/`, `sessions/{pack,base}-session.js`, `base/groups/*` (12 групп). |
| Связь с `model-editor` | `app.js` («Паки») монтирует `mountModelEditor` поверх `createModelEditorVM`. `base-app.js` («База») использует чистые хелперы из `modules/model-editor/vm.js` (включая `createWeaponSpriteTracker`, `normalizeAttachmentMapPreserveUnknown`, `updateAttachmentVectorsPreserveUnknown`), но свою форму 3D-модели пока рисует сам. |
| Сессии и индикатор | `packSession` и `baseSession` уже разделены; общий бейдж `#dirtyMark` использует `formatDirtyIndicator` и показывает, какие вкладки не сохранены. |
| Стек и тесты | Ванильный ESM JS, 0 npm-зависимостей, без сборщика. Node в окружении `v26.15.1` (`package.json`: `>=20`). Тесты: `node --test` (229/229 на `441bd26`). |
| Эталон `IgstrelMk2` | В `igstrel_items.txt` сейчас **одна** модель для обоих слотов: `StaticModel = IgstrelBase_IgstrelMk2`, `WorldStaticModel = IgstrelBase_IgstrelMk2`, `WeaponSprite = NizshiyIgstrel.IgstrelBase_IgstrelMk2`. В `igstrel_models.txt`: `mesh = NizshiyIgstrel/igstrel_base_rifle`, `texture = NizshiyIgstrel/igstrel_rifle_base`, `scale = 1`, `attachment world { offset = 0.02 0.13 0, rotate = 180 0 180 }`. |
| Фикстуры моделей | `tools/igstrel-pack/test/fixtures/models/` содержит `igstrel_base_rifle.fbx` и `igstrel_rifle_base.png`. |
| Путь к PZ | Найден: `C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid\media` (Steam `InstallPath` в реестре: `C:\Program Files (x86)\Steam`). |
| Ванильное оружие | `media/scripts/generated/models_weapons.txt` (напр., `AssaultRifle` → `mesh = weapons/firearm/M16_Rifle`, attachment'ы `muzzle`, `scope`, `scope2`, `recoilpad`, `reddot`, `laser`, `world`). |
| Тела и кости PZ | `media/models_X/Skinned/MaleBody.x` (194 КБ) и `FemaleBody.x` (201 КБ). В `models_characters.txt`: у `FemaleBody` `Bip01_Prop1`/`Bip01_Prop2` с `offset = 0.0 0.0 0.0`; у `MaleBody` `Bip01_Prop1` с `0.0 0.0 0.0`, а **`Bip01_Prop2` с `offset = -0.0032 -0.0 0.0`**. |
| Позы PZ | `media/anims_X/Bob/Bob_Idle*.x` (подтверждены `Bob_Idle.x`, `Bob_Idle2H_Heavy.x`, `Bob_IdleAimRifle.x`, `Bob_IdleAimHandgun.x`, и др. — грузить строго выбранный файл). |
| Нюанс scale 1.5 | Подтверждён комментарием в `media/lua/client/DebugUIs/SpriteModelEditor.lua` (строки 13–14): при креплении модели к персонажу она масштабируется вместе с персонажем (`1.5`). |
| Эталон в игре | `media/lua/client/DebugUIs/AttachmentEditorUI.lua` — встроенный редактор PZ с персонажем, анимацией и гизмо; используем как эталон для сверки. |

> [!NOTE]
> В исходном черновике были указаны незакоммиченные правки, предстоящий рефакторинг `refactor/ui-modules` и `StaticModel = IgstrelBase_IgstrelMk2_2`. На момент создания ветки всё это уже неактуально — рефакторинг влит в `dev` (`441bd26`), дерево чистое, `IgstrelMk2` ссылается на `IgstrelBase_IgstrelMk2` в обоих слотах.

---

## 2. Целевая архитектура

### 2.1. Вкладка и интеграция с существующим UI
- **Решение (утверждено):** отдельная третья вкладка **«Модель»** (`#tabModel`) в шапке `index.html` рядом с «Паки» и «База».
- Новый модуль `tools/igstrel-pack/src/ui/public/modules/model-preview/` по принятому в репо контракту (`MODULES.md`):
  - `vm.js` — чистая логика без DOM: выбранный источник (`game` / `base` / `pack`), режим сцены, пол, поза, слот (`static` / `world`), локальные параметры отображения, диагностика;
  - `view.js` — вьюпорт, камера, сетка/оси, рендер оружия/персонажа, привязка к контролам;
  - `scene.js` — тонкая обёртка над `three.js` (вендорится как ESM-файл, MIT, без npm и сборщика, оффлайн — **утверждено**).
- **Решение (утверждено):** во вкладке «Модель» редактируются **те же поля**, что и в «Базе» / «Паках» (`scale`, `offset`, `rotate`, JSON `attachment`, автосинхронизация `WeaponSprite`) **через существующий `modules/model-editor/vm.js`** и общие сессии (`baseSession` / `packSession`), с одним общим `Save` / `diff`.
- Общий индикатор `#dirtyMark` продолжает работать через `formatDirtyIndicator`.

### 2.2. Бэкенд и резолвер игровых ассетов
Новые серверные модули в `tools/igstrel-pack/src/preview/`:
- `game-dir.js` — резолвинг каталога `ProjectZomboid/media`: явный `--game <dir>` (добавить в `OPTION_DEFINITIONS` в `src/cli/index.js` и прокинуть в `runUi` / `createUiServer`) → автопоиск стандартных путей Steam и реестра Windows. Возвращает `{ found, mediaDir, source, reason }`.
- `x-model.js` — парсер текстового DirectX `.x`:
  - `Frame` + `FrameTransformMatrix` (иерархия костей);
  - `Mesh`, `MeshNormals`, `MeshTextureCoords`, `MeshMaterialList`;
  - `SkinWeights` (с `matrixOffset` / bind-pose);
  - `AnimationSet` (первый кадр или набор ключевых кадров для выбранной позы).
- `fbx.js` — парсер бинарного FBX 7.4 (статические меши: вершины, полигоны/триангуляция, нормали, UV, имя материала/текстуры; `zlib` встроен в `node:zlib`). Для неподдерживаемых/анимированных FBX — честная ошибка с подсказкой экспортировать как статический меш.
- `model-source.js` — единый резолвер источников `game` | `base` | `pack`:
  - безопасная проверка границ папок (`isInside`), запрет path traversal;
  - кэш в памяти с инвалидацией по `mtimeMs`;
  - разрешение текстуры (`.png` из пака, базы или `<PZ>/media/textures`).

Новые HTTP-эндпоинты в `src/ui/server.js` (отдельный модуль `src/ui/preview-handlers.js` по аналогии с `src/ui/base-handlers.js`, чтобы не раздувать `server.js`):
- `GET /api/preview/status` — статус `game media` (найден / не найден, путь, источник, доступные тела/позы).
- `GET /api/model3d?source=game|base|pack&id=...` — JSON с геометрией (позиции, нормали, UV, индексы), URL текстуры, `scale`, картой `attachment`, bbox и списком предупреждений.
- `GET /api/model3d/texture?source=game|base|pack&path=...` — безопасная отдача PNG-текстуры с `isInside`-проверкой.
- `GET /api/character3d?sex=M|F&pose=<name>` — геометрия тела, скиннинг, матрица `Bip01_Prop1`/`Bip01_Prop2` (с учётом смещения `MaleBody.Bip01_Prop2` из `models_characters.txt`) и поза на выбранном кадре.

### 2.3. Математика привязки (главный предмет верификации спайка)
Нужно точно повторить семантику движка PZ (сверить с `AttachmentEditorUI.lua` и в игре):
1. Порядок умножения матриц: `boneWorld(Bip01_PropX) × charAttachment(Bip01_PropX) × weaponAttachment(Bip01_PropX) × weaponScale`.
2. Порядок осей Эйлера (`rotate = X Y Z` в градусах) и система координат `.x` (left-handed) ↔ `three.js` (right-handed) ↔ FBX.
3. Поведение при отсутствии `attachment Bip01_Prop1/2` на модели оружия (нулевое смещение в точке `PropX` + предупреждение в UI).
4. Поведение масштаба персонажа `1.5` (подтверждён в `SpriteModelEditor.lua`) — проверить, как он влияет на `offset` attachment'а и отображаемую длину оружия.
5. Слот `world` («на поверхности») — отображение на сетке `y = 0` с применением `attachment world`.

---

## 3. Этапы работ

| Этап | Задачи | Критерий готовности | Оценка |
|---|---|---|---|
| **0. Спайк (парсеры + формула)** | Вендоринг `three.js` в `src/ui/public/vendor/`; минимальные парсеры `.x` (меш + `Frame` + `SkinWeights` + `AnimationSet`) и бинарного FBX 7.4; прототип сцены для `M16_Rifle.x` и `igstrel_base_rifle.fbx`; сверка координат, осей Эйлера, `Prop1`/`Prop2` и `scale = 1.5` с `AttachmentEditorUI.lua` / Blender | Оба формата отображаются без вывернутых нормалей/UV; формула привязки и пересчёт координат подтверждены и зафиксированы в заметках/тестах | 1–2 дня |
| **1. Серверные парсеры и API** | `src/preview/{game-dir,x-model,fbx,model-source}.js`, `src/ui/preview-handlers.js`, флаг `--game <dir>` в `src/cli/index.js`; кэш; строгая проверка `isInside`; unit-тесты на фикстуре `test/fixtures/models/igstrel_base_rifle.fbx` (+ skip-условные тесты на PZ, если игра найдена) | Все `/api/preview/*`, `/api/model3d*` работают для `game`/`base`/`pack`; понятные ошибки/fallback при отсутствии игры или текстуры; тесты зелёные | 1–2 дня |
| **2. Персонаж и позы** | Скиннинг `MaleBody.x`/`FemaleBody.x`, загрузка позы из `anims_X/Bob/<Pose>.x`, `/api/character3d`, применение `charAttachment(PropX)` (включая `-0.0032` у `MaleBody.Bip01_Prop2`); сверка на `AssaultRifle` и `IgstrelMk2` | Персонаж в `Bob_IdleAimRifle` / `Bob_IdleAimHandgun` держит оружие в правильной руке, масштаб и угол совпадают с игрой | 1–2 дня |
| **3. Вкладка «Модель» в UI** | Третья вкладка `#tabModel` в `index.html`, стили в `style.css`, модуль `modules/model-preview/{vm,view,scene}.js`; режимы «Оружие» / «Персонаж» / «Оба», сетка 1×1, оси, линейка масштаба / bbox, wireframe-режим, маркеры дочерних точек (`muzzle`, `scope`, `world`); переключатели модели/пола (M/F)/позы (статика)/слота; статус `Game media`; живая правка `offset`/`rotate`/`scale` (числовые поля X/Y/Z + слайдеры) и JSON через `model-editor/vm.js` и общие сессии (`Save` / `diff`) | Можно выбрать `IgstrelMk2` (или элемент пака), покрутить трансформ, увидеть результат в руках и на полу, сохранить и увидеть то же положение в игре | 2–3 дня |
| **4. Полировка и документация** | Диагностика («нет текстуры», «нет Prop-аттачмента», «FBX не статический»), обновление `README.md` и `MANUAL_CHECKLIST.md`, прогон всех тестов + ручной чек-лист | Все тесты зелёные, чек-лист пройден, документация актуальна | 1 день |
| **5. Не требуется** | 3D-гизмо (стрелки перемещения/вращения во вьюпорте), экспорт скриншота PNG, сравнение двух моделей рядом — закрыты как **не требуются** (в v1 не делаются) | — | — |

---

## 4. Риски и митигация

| Риск | Митигация |
|---|---|
| Расхождение системы координат (`.x` LH, FBX, `three.js` RH) и порядка вращения `rotate` в PZ | Закрывается спайком этапа 0 с визуальной сверкой по `AssaultRifle` и `IgstrelMk2` в `AttachmentEditorUI.lua`; фиксируется тестами на матрицы. |
| Смещение `MaleBody.Bip01_Prop2` (`-0.0032`) и общий scale персонажа `1.5` | Читать `charAttachment` из `models_characters.txt` (не хардкодить нули) и подтвердить применение `1.5` на этапе 0. |
| Нестандартные / скелетные / ASCII FBX | Поддерживать бинарный FBX 7.4 для статических мешей; на остальных выдавать явную ошибку «конвертируйте в статический binary FBX 7.4 (например, через Blender)». Blender не становится обязательной зависимостью. |
| Зависимость `three.js` (политика «0 npm-зависимостей») | Согласовано: вендорим один ESM-бандл `three.module.js` (MIT) в `src/ui/public/vendor/` без npm/сборщика и с оффлайн-работой. |
| Разрастание `src/ui/server.js` | Вынести новые маршруты в `src/ui/preview-handlers.js` по аналогии с `base-handlers.js`. |
| Производительность парсинга | Ленивая загрузка только выбранной модели/позы + кэш в памяти с ключом `(path, mtimeMs)`. |

---

## 5. План проверки

- **Автотесты (`node --test`)**:
  - парсер бинарного FBX на `test/fixtures/models/igstrel_base_rifle.fbx` (число вершин/треугольников, UV, имя текстуры);
  - парсер `.x` на компактной синтетической фикстуре (без коммита PZ-ассетов) + опциональный интеграционный тест, если игра установлена;
  - тесты безопасности путей (`isInside`, отклонение `..` и абсолютных путей);
  - тесты `modules/model-preview/vm.js` (переключение режимов, диагностика отсутствующего `Prop`-аттачмента, синхронизация с `model-editor/vm.js`).
- **Ручная проверка (добавить секцию в `MANUAL_CHECKLIST.md`)**:
  - открытие без установленной игры (работают только `base`/`pack`, честный статус «Game media не найден»);
  - проверка эталонов `IgstrelMk2` и ванильного `AssaultRifle` (`M16_Rifle`) в режимах «Оружие», «Персонаж», «Оба», слотах «в руках» / «на поверхности», для M и F;
  - правка `offset`/`rotate`/`scale` во вкладке «Модель» → проверка синхронизации с «Базой» и индикатора `#dirtyMark` → сохранение → проверка в игре.

---

## 6. Принятые решения

Все вопросы v1 закрыты:

1. **Место вкладки:** отдельная третья вкладка «Модель» (`#tabModel`) в шапке рядом с «Паки» / «База».
2. **Объём редактирования:** во вкладке «Модель» правятся те же поля (`scale`, `offset`, `rotate`, JSON `attachment`, автосинхронизация `WeaponSprite`) через общий `modules/model-editor/vm.js` и общие сессии (`baseSession`/`packSession`, общий `Save` / `diff`).
3. **3D-движок:** добавляем `three.js` (вендоринг ESM-файла, MIT, в `src/ui/public/vendor/`, без npm/сборщика, оффлайн).
4. **Позы и пол в v1:** набор `Bob_Idle`, `Bob_IdleAimRifle`, `Bob_IdleAimHandgun`, `Bob_IdleNoAimRifle`, `Bob_Idle2H_Heavy`, оба пола (M/F), **статика** (первый кадр, без проигрывания анимации).
5. **Источники моделей:** все три — `game` (`.x`), `base` и `pack` (статический бинарный FBX 7.4).
6. **Управление трансформом:** в v1 — числовые поля X/Y/Z + слайдеры с живым обновлением (ввод без Enter с дебаунсом ~0.3 с и применением на `blur`, колесо мыши меняет ±1 последнюю видимую цифру, страница не прокручивается); **3D-гизмо (стрелки) — не требуется**.
7. **Визуал и оверлеи в v1:** сразу всё — сетка 1×1, оси, линейка масштаба / bbox, wireframe-режим и маркеры дочерних точек (`muzzle`, `scope`, `world`).
8. **Экспорт PNG и сравнение двух моделей рядом:** **не требуются**, в v1 не делаются.
9. **Эталонный кейс для проверки:** `IgstrelMk2` (`IgstrelBase_IgstrelMk2`) + ванильный `AssaultRifle` (`M16_Rifle`), дополнительно можно проверять `Igstrel` (`Handgun03`) на `Bob_IdleAimHandgun`.
10. **Поиск PZ:** автопоиск Steam (включая реестр Windows) + флаг `--game <dir>` и честный статус «Game media не найден» в UI.

---

## 7. Доработки v1 (подшаги 3.1–3.6)

- **3.1 (`cce970a`)** — `flipY` по V для новых FBX (base/pack), переключатель «V текстуры: авто / flip / normal»; `.x` игры не переворачиваются.
- **3.2 (`04c93bd`)** — живой ввод чисел без Enter (дебаунс 320 мс, применение на `blur`/Enter, без ошибок на временно невалидном вводе) и колесо мыши ±1 по последней видимой цифре для всех числовых полей (`offset`/`rotate`/`scale`/`characterScale`); страница не прокручивается.
- **3.3 (`62755b8`)** — персонаж отзеркален по X относительно игры; зеркало наследует только надетое на него оружие; оружие отдельно и `attachment world` не зеркалятся.
- **3.4 (`e762ae0`)** — режим «Оружие на спине»: back/holster-локации из `models_characters.txt` (`rifle_back` по умолчанию, `holster_*`, `ShoulderHolster` и др.) + переключатель «Сумкой» (`<локация>_bag`); предупреждения в диагностике при отсутствии attachment у оружия/персонажа.
- **3.5 (`1ebd7b1`)** — ориентация FBX как в PZ: `pzAxes` в `parseFbx` = зеркало Z (Assimp `MAKE_LEFT_HANDED`), а не обмен Y↔Z; редактор больше не показывает FBX повёрнутым на 90° относительно игры; матричный тест 90° и проверка bbox реальной модели по Assimp; `.x` не тронуты.
- **3.6** — документация (`README.md`, `MANUAL_CHECKLIST.md`, `docs/research/model-viewer-spike.md`, этот план); сравнение моделей, 3D-гизмо и экспорт PNG отмечены как «не требуется».
- **3.7** — динамический список точек спины/кобур по `AttachmentType` оружия: пистолет — кобуры (`holster_*`, `ShoulderHolster`, у `HolsterSmall` + `AnkleHolster`), винтовка — `rifle_back`, ближний бой — свои точки (`big_w_back`, `axe_back`, `blade_back`, `crowbar_back`, `shovel_back` и т.д.); «Сумкой» только для локаций с `_bag`-вариантом (включая `blade_back` → `big_blade_back_bag`); неизвестный тип — универсальный список.
