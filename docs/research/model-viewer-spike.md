# Спайк вкладки «Модель»: форматы и математика привязки

Рабочие заметки этапа 0 (см. `docs/MODEL_VIEWER_PLAN.md`). Здесь фиксируются факты, проверенные по установленной игре и ассетам репозитория; по мере проверки парсерами и сценой-прототипом заметки дополняются.

Пути к игре ниже сокращены: `PZ = C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid\media`.

## 1. Формат `.x` Project Zomboid

- В `PZ/models_X`, `PZ/anims_X` и модах все 4017 файлов `.x` — **текстовые** DirectX, заголовок `xof 0303txt 0032`. Бинарный `.x` (`0303bin`) не встречается, поддерживать его не нужно.
- Синтаксис: после заголовка идут объявления `template <Имя> { <guid> ... }`, затем данные (`Material`, `Frame`, `Mesh`, `SkinWeights`, `AnimationSet` и т.д.). Числа разделяются `;`, элементы массивов — `,`, вложенность — `{ ... }`. Комментарии `//` и `/* */` в файлах не замечены, но парсер должен их пропускать.
- `Mesh <имя> { nVertices; x;y;z;, ... nFaces; n;i0,i1,...;, ... }`. В `M16_Rifle.x` — 1495 вершин и 1056 треугольников (все грани по 3 индекса, индексы 0-based). Встречаются `MeshNormals` и `MeshTextureCoords` с квалификаторами вроде `MeshTextureCoords c1 {` — имя узла необязательно.
- `MeshNormals { nNormals; vectors...; nFaceNormals; n;i0,i1,i2;,... }` — нормали заданы **на углы граней** (индексы в массив нормалей), а не на вершины. Для `Mesh` без `MeshNormals` нормали считаем геометрически.
- `MeshTextureCoords { n; u;v;, ... }` — по одной UV на вершину, в том же порядке, что и вершины.
- `MeshMaterialList { nMaterials; nFaceIndexes; faceIndexes...; Material <имя> { ... } ... }` — ссылки на материалы по индексу; `TextureFilename { "file.png"; }` лежит внутри `Material`.
   - У `M16_Rifle.x`: материал `Mat_M16_Rifle` → `"M16_Rifle.png"`. Файл текстуры в игре лежит в `PZ/textures/weapons/firearm/M16_Rifle.png`, то есть путь текстуры ищется не рядом с `.x`, а по дереву `media/textures`.
- `Frame <имя> { FrameTransformMatrix { 16 float;; } ...вложенные Frame/Mesh... }`. Матрица — **row-major**, вектор-строка, трансляция в 4-й строке (`m[12..14]`): `v' = v * M`. Это подтверждено на `Dummy01` (`PZ/models_X/Skinned/MaleBody.x`): матрица `1,0,0,0, 0,0,-1,0, 0,1,0,0, 0,0,0,1` — поворот −90° вокруг X.
- `SkinWeights { "Bone"; n; индексы вершин; веса; matrixOffset (16 float);; }`. `matrixOffset` — обратная bind-матрица кости (перевод из пространства меша в пространство кости). В `MaleBody.x` 617 вершин, 916 треугольников и 28 блоков `SkinWeights`; они лежат **внутри блока `Mesh`** (после `MeshTextureCoords`, рядом с `XSkinMeshHeader`). Кости `Bip01_Prop1`/`Bip01_Prop2` — дочерние у `Bip01` (не у кистей).
- Анимации (`PZ/anims_X/Bob/*.x`): `AnimTicksPerSecond { ... }`, затем `AnimationSet <Имя> { Animation { { FrameName } AnimationKey R/S/T { type; nKeys; time;n;values...; ... } } ... }`.
   - `R` — 4 float кватерниона **`(w, x, y, z)`**; проверено на `Bip01` в `Bob_IdleAimRifle.x`: матрица из кватерниона `(-0.301121, 0.405545, 0.582970, 0.636401)` совпадает с `FrameTransformMatrix` этого кадра (с точностью округления 6 знаков) при row-vector формуле
     `R = [[1-2(y²+z²), 2(xy+wz), 2(xz-wy)], [2(xy-wz), 1-2(x²+z²), 2(yz+wx)], [2(xz+wy), 2(yz-wx), 1-2(x²+y²)]]`.
   - `S` — 3 float масштаба, `T` — 3 float смещения (в 4-ю строку).
   - В `Bob_IdleAimRifle.x` 45 анимируемых узлов, у каждого по 2 ключа (0 и 3200 тиков). Нужен только **первый кадр**; статические `FrameTransformMatrix` в том же файле уже совпадают с первым кадром.
   - Локальная матрица узла = `S * R * T` (порядок применения к вектору-строке: масштаб → поворот → перенос). Мировая = локальная, умноженная на мировую родителя справа: `W_child = L_child * W_parent`.
- Все `.x` в игре — left-handed DirectX (row-vector). В three.js (right-handed, column-vector) матрицы нужно транспонировать; вопрос выбора преобразования координат (см. п. 3) решается на прототипе сцены.

### Эталон `M16_Rifle.x` (ванильный `AssaultRifle`)

- `Frame M16_Rifle` — единичная матрица; bbox меша: `x [-0.0211, 0.0185]`, `y [-0.1462, 0.3997]`, `z [-0.0806, 0.0595]`. Длина оружия ~0.55 находится по **+Y** (ось ствола), `attachment muzzle` из `models_weapons.txt` — `offset = 0.0 0.3993 0.0237`, `rotate = -90 0 -180` (y совпадает с дульным срезом).
- `attachment world` у `AssaultRifle`: `offset = 0.02 0.13 0.0`, `rotate = 180 0 180`.

## 2. Бинарный FBX (фикстура и модели пака)

- `test/fixtures/models/igstrel_base_rifle.fbx` — бинарный FBX 7400 (`Kaydara FBX Binary  \x00\x1a\x00`, version 7400), сделан Blender FBX IO. Внутри — `FBXHeaderExtension`, `GlobalSettings`, `Documents`, `Definitions`, `Objects`, `Connections`.
- В текущем `Contents/mods/NizshiyIgstrel/common/media/models_X/NizshiyIgstrel/` лежат `piggi.fbx`, `igstrel_base_rifle.fbx`, `igstrel_base_rifle_v0_8.fbx`; текстуры — в `.../media/textures/NizshiyIgstrel/`.
- Парсер FBX 7.4: заголовок 27 байт (23 сигнатуры + uint32 version), записи `EndOffset:uint32, NumProperties:uint32, PropertyListLen:uint32, NameLen:uint8, Name`, свойства (типы `Y,C,I,F,D,L,S,R` и массивы с zlib через `node:zlib`), вложенные узлы; для версий <7500 — сентинел из 13 нулей после свойств, для >=7500 — 25 нулей. Нужны только статические меши: `Geometry` (`Vertices`, `PolygonVertexIndex`, `LayerElementNormal`, `LayerElementUV`), `Model` (Lcl Translation/Rotation/Scaling или `GeometricRotation/Scaling`), `Material`/`Texture`, `Connections`.
- Важно: в FBX не гарантируется, что полигоны — треугольники; отрицательный индекс в `PolygonVertexIndex` закрывает полигон (`~index`), треугольники режем веером. Нормали/UV — по `MappingInformationType` (`ByVertice`/`ByPolygonVertex`/`ByPolygon`/`AllSame`) и `ReferenceInformationType` (`Direct`/`IndexToDirect`).
- Фикстура `igstrel_base_rifle.fbx` устроена так: `Model Body1` (Lcl Translation `(33.5234, ~0, 1.7395)`, Lcl Scaling `10`) и `Model Body3` (пустая геометрия) — оба под `Null`-родителем `IgstrelBaseRifleFront v4` с Lcl Scaling `0.1`. У `Geometry Body1`: 77 контрольных вершин (`Vertices` 231), 154 треугольника (`PolygonVertexIndex` 462), нормали `ByPolygonVertex`/`IndexToDirect` (540 значений + 462 индекса), UV `ByPolygonVertex`/`IndexToDirect` (360 значений + 462 индекса), материал `AllSame` → `Steel - Satin`, текстура `base_color_texture` → `RelativeFilename = igstrel_rifle_base.png`. После композиции Model-иерархии масштаб Body1 равен 1, трансляция `(3.3523, 0, 0.174)`; bbox `x [-66.015, 44.032]`, `y [-3.024, 3.763]`, `z [38.829, 56.692]`. `Body3` пустая и пропускается с предупреждением.
- **Система координат FBX → PZ (исправлено в 3.5):** сначала предполагалось, что PZ переводит FBX в свои координаты обменом Y↔Z (`pz = (x, z, y)`). Проверка по байткоду `FileTask_LoadMesh.loadFBX` и пробам с настоящим Assimp показала другое: `loadX`/`loadFBX`/`loadGLTF` используют один набор флагов, включая **`MAKE_LEFT_HANDED`**; для `.x` (уже левосторонний) это ничего не меняет (`M16_Rifle.x` bbox `x [-0.0211, 0.0185] y [-0.1462, 0.3997] z [-0.0806, 0.0595]`, ствол +Y, совпадает с Assimp), а для FBX Assimp зеркалит Z. Сверка на `igstrel_base_rifle_v0_8.fbx`: сырой мировой FBX (после Model-матриц, масштаб ×100 из узла `Body1`) `x [-0.3344, 1.1909] y [-3.3265, 5.3993] z [-14.6129, 39.9795]`, а Assimp/PZ-мир: `x [-0.3344, 1.1909] y [-3.3265, 5.3993] z [-39.9795, 14.6129]` — ровно зеркало Z, без обмена Y/Z. Значит, в PZ ствол этого FBX направлен вдоль **−Z** (при `scale = 0.01` это −0.3998), и именно это видит игра; редактор, показывавший +Y, расходился с игрой на 90°. В парсере это `parseFbx(buffer, { pzAxes: true })`: мировая матрица FBX умножается на `diag(1, 1, -1, 1)` (`PZ_MIRROR_Z`), нормали зеркалятся по Z. Узел `ModelMesh.transform` в PZ (`postMultiplyMeshTransform`) содержит ту же Model-матрицу и применяется в конце цепочки перед `scale`; наши меши уже запекают Model-матрицу с зеркалом Z. Проверки: `test/fbx.test.js` (bbox фикстуры и реальной модели v0_8) и матричный тест `test/attachment-math.test.js` (ствол −Z + `Bip01_Prop1 rotate 90 0 0` → +Y, как у `.x`; прежний обмен Y↔Z давал +Z — те самые 90°).

## 3. Привязка к персонажу и `scale = 1.5`

Lua-эталоны (`PZ/lua/client/DebugUIs/AttachmentEditorUI.lua`, `SpriteModelEditor.lua`) — тонкие обёртки над Java-сценой, точную формулу из них вычитать нельзя. Они подтверждают:

- В `SpriteModelEditor.lua` (строки 12–15): `-- UI3DScene doesn't draw models scaled by 1.5 like it does for character models. -- When a model is attached to a character model, it gets scaled by the character's 1.5 scale (in the attachment editor)`. В коде редактора при этом константа `ONE_POINT_FIVE = 1.0` — исторически масштаб уже учтён в сцене, делить/умножать на 1.5 нужно согласованно для персонажа и оружия.
- `AttachmentEditorUI.lua` умеет: `createModel`, `setObjectParent(child, childAttachment, parent, parentAttachment)`, `setAttachmentToOrigin(object, "world", weaponRotationHack)` — для `world` есть флаг «Apply HandWeapon Rotation Hack» (влияет на ориентацию оружия на поверхности).
- `models_characters.txt` (в `PZ/scripts/generated/`): у `FemaleBody` оба `Bip01_Prop1/Prop2` с `offset = 0 0 0`; у `MaleBody` `Bip01_Prop1` — `0 0 0`, а **`Bip01_Prop2` — `offset = -0.0032 0.0 0.0`**, `rotate = 0 0 0`. Брать из скрипта, не хардкодить.
- `attachment Bip01_Prop1/2` у модели оружия (например, `Handgun03` → `Bip01_Prop2` с `offset/rotate`; `IgstrelBase_IgstrelMk2` → `Bip01_Prop1 { rotate = 90 0 0 }`) — это attachment'ы модели оружия с теми же именами, что и точки персонажа.

Подтверждённая математика привязки (подшаг 0.5; Java-пробы `.tmp/probe/Probe2..7` + тесты `test/attachment-math.test.js`):

- Матрицы PZ/JOML/LWJGL — **row-vector** в печатной записи: строка `r` — поля `m<r>0..m<r>3`, трансляция в последней строке (`m30..m32`, плоские индексы 12..14), к точке применяется как `v_row * P`. Это совпадает с `FrameTransformMatrix` в `.x` и `mulMat4` в `fbx.js`. Тот же плоский массив, переданный в three.js `Matrix4.fromArray()`, даёт численно транспонированную (column-vector) матрицу — преобразование точки эквивалентно.
- `makeAttachmentTransform(att)` (`ModelInstanceRenderData`): `m.translation(offset); m.rotateXYZ(deg); m.scale(scale)` → printed `S * R * T`; к точке порядок применения — **масштаб → поворот XYZ → перенос**. `getAttachmentMatrix(att)` (`ModelInstance`) — то же без scale (`R * T`). Эталон (offset `1 3 3`, rotate `90 0 0`, scale `2`): `[[2,0,0,0],[0,0,2,0],[0,-2,0,0],[1,3,3,1]]`.
- `rotateXYZ(x, y, z)` = **`Rz_row * Ry_row * Rx_row`** (не `Rx*Ry*Rz`, как в `composeLocal` у `fbx.js`), где `Rx_row = [[1,0,0],[0,c,s],[0,-s,c]]`, `Ry_row = [[c,0,-s],[0,1,0],[s,0,c]]`, `Rz_row = [[c,s,0],[-s,c,0],[0,0,1]]`, углы — в градусах. Проверено: `rotateXYZ(90,45,30)` → строки `[0.6124,0.6124,0.5]`, `[-0.3536,-0.3536,0.8660]`, `[0.7071,-0.7071,0]`.
- Правило JOML `mul` (printed): `R.mul(A, D)` (receiver `R`, arg `A`, dest `D`) → `P_D = P_A * P_R`; single-arg `R.mul(A)` → `P_R ← P_A * P_R` (аргумент слева, receiver справа). `ShaderPropertyBlock`/`Shader` копируют поля матрицы как есть и загружают через `glUniformMatrix4fv(..., transpose=true)`.
- Формула цепочки для вьюпорта (row-vector, родитель справа):
  ```
  weaponWorld = S(weaponScale) * M(weaponAttachment) * M(characterAttachment) * boneWorld * S(characterScale)
  ```
  где `M(att)` = `attachmentMatrixRow(att)` (`S_att * R * T`), `weaponScale` — `scale` модели оружия (`0.01` у `IgstrelBase_IgstrelMk2`; у `AssaultRifle` — `1.035`), `weaponAttachment` — `attachment Bip01_PropX` модели оружия, `characterAttachment` — `attachment Bip01_PropX` из `models_characters.txt` (`MaleBody.Bip01_Prop2`: offset `-0.0032 0 0`, у `FemaleBody` нули), `boneWorld` — мировая матрица кости после позы, `characterScale` — масштаб персонажа в сцене (`1.5`; применяется последним и потому масштабирует и offset'ы attachment'ов, и длину оружия). Модуль: `tools/igstrel-pack/src/preview/attachment-math.js`; attachment'ы из скриптов достаёт `modelAttachmentsFromScript` (через `parseModelScript` из `src/base/item-scripts.js`).
- Если у оружия нет `attachment Bip01_PropX` — `resolveAttachmentMatrix` возвращает единичную матрицу (`identity4()`) и предупреждение для диагностики в UI.
- Остаётся визуально сверить цепочку (порядок `weaponScale`/`characterScale`, знаки и ориентацию) с игрой/`AttachmentEditorUI.lua` в 0.6 и этапе 2.

## 4. Расхождения плана с текущим состоянием (на момент спайка)

- В `Contents/mods/NizshiyIgstrel/42.23/media/scripts/igstrel_models.txt` сейчас:
  - `IgstrelBase_IgstrelMk2`: `mesh = NizshiyIgstrel/igstrel_base_rifle_v0_8`, `texture = NizshiyIgstrel/igstrel_rifle_base`, `scale = 0.01` (не 1), `attachment muzzle`, `attachment Bip01_Prop1 { rotate = 90 0 0 }`, `attachment world { rotate = 0 0 -90 }`.
  - `IgstrelBase_Igstrel`: `mesh = NizshiyIgstrel/piggi`, `texture = NizshiyIgstrel/igstrel_pistol_base`, `scale = 0.0007`, `attachment Bip01_Prop1 { offset = 0.005 0.01 0, rotate = 90 -90 180 }`.
- `test/fixtures/models/igstrel_base_rifle.fbx` — старая версия меша для тестов парсера; боевая модель пака — `igstrel_base_rifle_v0_8.fbx`.

## 5. Что подтверждено на этапе 0

- [x] 0.1 — three.js r170 (ESM, MIT) вендорен в `tools/igstrel-pack/src/ui/public/vendor/`.
- [x] 0.3 — парсер `.x` (`tools/igstrel-pack/src/preview/x-model.js`: Frame/Mesh/Normals/UV/Material/SkinWeights/AnimationSet first frame, `expandXMesh` для three.js) + тесты `test/x-model.test.js` (синтетика + интеграция на `M16_Rifle.x`/`MaleBody.x`/`Bob_IdleAimRifle.x`, если игра найдена).
- [x] 0.4 — парсер бинарного FBX 7.x (`tools/igstrel-pack/src/preview/fbx.js`: `Vertices`/`PolygonVertexIndex`, нормали/UV/материалы, иерархия Model, Material/Texture по `Connections`, zlib, опция `pzAxes`) + тесты `test/fbx.test.js` на `igstrel_base_rifle.fbx`.
- [x] 0.5 — модуль матриц/привязки (`tools/igstrel-pack/src/preview/attachment-math.js`: `attachmentMatrixRow` = `S*R*T`, `rotationXYZRow` = `Rz*Ry*Rx`, `composeAttachmentChain`, `resolveAttachmentMatrix` с предупреждением при отсутствии attachment, `modelAttachmentsFromScript`) + тесты `test/attachment-math.test.js` (эталон Probe6, порядок Эйлера, `Prop1/Prop2`, скрипты пака и игры, `scale 1.5`, эквивалентность three.js `Matrix4.fromArray`).
- [x] 0.6 — прототип сцены (`tools/igstrel-pack/src/preview/prototype/`): `M16_Rifle.x`, `igstrel_base_rifle.fbx` (фикстура) и `igstrel_base_rifle_v0_8.fbx` (модель пака) на вендоренном three.js r170, с переключателями масштаба, `pzAxes`, материала (текстура/без света/нормали), каркаса, `DoubleSide` и `UV flipY`; тесты `test/preview-prototype.test.js`. Визуальная проверка нормалей/UV/осей — за пользователем.

## 6. Прототип сцены 0.6: запуск и что проверять

Запуск (из `tools/igstrel-pack`):
```
node src/preview/prototype/server.js [--port 4740] [--host 127.0.0.1] [--game <ProjectZomboid/media>]
```
- `--game` можно не указывать: сервер сам ищет `media` в `IGSTREL_PZ_MEDIA` и стандартных путях Steam. Без игры доступны только FBX из пака/фикстуры (`.x` из PZ не читается в репозиторий — только на лету).
- Страница: `http://127.0.0.1:4740/`. Модели переключаются в тулбаре; масштаб по умолчанию берётся из скрипта (`AssaultRifle` — `1.035`, `IgstrelBase_IgstrelMk2` — `0.01`, фикстура — `1`).
- Управление: ЛКМ — вращение, ПКМ/Shift+ЛКМ — панорама, колесо — зум, «Сбросить камеру» — вернуть вид.
- Сервер: `GET /api/prototype/models` (список доступных моделей), `GET /api/prototype/model/<id>[?pzAxes=0]` (геометрия + bbox), `GET /api/prototype/texture/<id>`; статика `/`, `/client.js`, `/orbit.js`, `/vendor/three.module.js`.

Что проверить визуально:
1. Текстура не зеркальна/не перевёрнута (переключатель «UV flipY»).
2. Нормали в режиме «Нормали (цвет)» и блики в «Текстура + свет» (не вывернуты ли грани/нормали).
3. Обход граней с выключенным `DoubleSide` — лицевые стороны не должны пропадать.
4. У FBX переключатель `pzAxes` («FBX как в PZ», зеркало Z): `igstrel_base_rifle_v0_8.fbx` в осях PZ смотрит стволом вдоль −Z (так его видит игра; у ванильного `M16_Rifle.x` ствол вдоль +Y — оси `.x` не меняются).
5. Ориентация и масштаб `IgstrelMk2`: длина ~0.55 (=0.3998 − (−0.146) по оси ствола при scale 0.01), совпадает с `M16_Rifle.x` × 1.035.

## 7. Этап 1–2: серверный API и персонаж

Серверные модули (этап 1):
- `src/preview/game-dir.js` — `resolveGameDir({ explicit, env, platform, registryQuery, steamRoots })` ищет `ProjectZomboid/media` по `--game`, `IGSTREL_PZ_MEDIA`, записям реестра Windows (Steam App 108600 и `SteamPath`/`InstallPath` + `libraryfolders.vdf`) и стандартным путям Steam; возвращает `{ found, mediaDir, source, reason }`. `scanGameAssets()` отдаёт доступность тел (`MaleBody`, `FemaleBody`) и поз v1.
- `src/preview/model-source.js` — `createModelSource({ gameMediaDir, baseDir, packDir })` с источниками `game` (`.x`), `base`/`pack` (FBX 7.x), `reuse` (база → игра), `isInside`/`resolveInsidePath`, кэш по `mtimeMs`+размеру и резолвом текстур (явный `texture = ...` без `.png`, `Material .x`, FBX-ссылка, запасной поиск в `textures/`).
- `src/ui/preview-handlers.js` — `GET /api/preview/status`, `GET /api/model3d?source=game|base|pack&id=...`, `GET /api/model3d/texture?source=...&path=...` (только `.png` из каталога `textures` источника и `resolveInsidePath`), `GET /api/character3d?sex=M|F&pose=<name>[&characterScale=1.5]`. Ошибки: 400 (неверный source/id/путь/пол/поза), 404 (`game_not_found`, `model_not_found`, `pose_not_found`, `texture_not_found`), 422 (ошибка разбора/несовпадение скелета).
- CLI: `igstrel-pack ui <pack.json> --game <ProjectZomboid/media|ProjectZomboid>` (проброшено в `runUi` → `createUiServer` → `preview-handlers`).

Персонаж и позы (этап 2):
- `src/preview/character-model.js` — `createCharacterSource({ gameMediaDir })`, `resolveCharacter({ sex, pose, characterScale })`.
- Кватернион PZ `(w, x, y, z)` переводится в row-vector матрицу (эталон `Dummy01` из `Bob_IdleAimRifle.x`: `q=(0.707107,0.707107,0,0)` → `Rx(-90°)`). Локальная матрица кадра анимации = `S * R * T`: строки `R` умножаются на `S` (по строкам), `T` — в последнюю строку. Первый кадр `AnimationSet` совпадает с `FrameTransformMatrix` файла позы (проверено на всех 45 узлах `Bob_IdleAimRifle.x`, расхождение <2e-6).
- Мировая матрица кости: `W_child = L_child * W_parent`. Скиннинг: `v' = Σ w_i * (v * (matrixOffset_i * W_bone_i))`; нормали преобразуются линейной частью той же матрицы и нормализуются. Проверено на `Bob_Idle`: bbox деформированного меша `[-0.166..0.162, -0.002..0.981, -0.067..0.117]` (как у исходной сетки), кисти остаются у костей `Bip01_R_Hand`/`Bip01_L_Hand`.
- Attachment'ы персонажа берутся из `models_characters.txt`: `MaleBody.Bip01_Prop2.offset = -0.0032 0 0` (у `FemaleBody` — нули); `propWorld = attachmentMatrixRow(att) * W_bone(PropX)`. Для `Bob_IdleAimRifle` у `MaleBody`: `Prop1` ≈ `(-0.070, 0.741, -0.119)` (правая рука), `Prop2` ≈ `(-0.036, 0.722, -0.292)` (левая рука). Возвращаются также `attachmentMatrix`, `boneWorld`, `matrix`, `translation` для обоих Prop'ов.
- Запасная текстура тела: если `.x` ссылается на отсутствующий в `media/textures` файл (например, `FootballPants2.png` у `FemaleBody`), берётся `textures/Body/<Model>01.png` / `02.png` (`MaleBody02a.png`, `FemaleBody01.png`). Для `FemaleBody` в v1 используется `FemaleBody01.png`; фактический выбор скина персонажа в UI/этапе 3 можно уточнить.
## 8. Этап 3: вкладка «Модель» в UI

- Разметка: третья вкладка `#tabModel` в шапке `index.html` и контейнер `#modelView.model-preview-host` рядом с `#baseView`/`#packsView`. Переключение вкладок — `setActiveTab` в `base-app.js` (`packs`/`base`/`model`), колбэк `onModelTab` вызывает `openModelTab()` из `app.js` (ленивая загрузка `/api/base` и обновление контекста VM).
- Модули `src/ui/public/modules/model-preview/`:
  - `transform.js` — браузерная копия row-vector математики (`attachmentMatrixRow` = S*R*T, `rotationXYZRow` = Rz*Ry*Rx, `composeAttachmentChain`); тест сверяет её с серверным `src/preview/attachment-math.js`.
  - `vm.js` — чистый ViewModel без DOM: выбор источника (пак → база → игра), списки моделей/слотов из `pack`/`base`, режимы `weapon`/`character`/`both`, пол/поза/кость/`characterScale` и флаги (сетка, оси, bbox, каркас, метки). Живая правка `scale`/`offset`/`rotate` и JSON идёт через `modules/model-editor/vm.js`; `onModelEdit` несёт `{ target, model, change }` для записи в `state.pack` или `baseSession`. Для base-слота перед правкой attachment исходный spec исходной модели копируется в override (`seedSpec`), чтобы не потерять `rotate`/`scale`/`bone`.
  - `scene.js` — обёртка three.js: меши из `/api/model3d`/`/api/character3d`, PNG-текстуры (`flipY`: `auto` — flip для новых FBX base/pack по `format === "fbx"`, без переворота для `.x` игры; ручные `flip`/`normal` — для любого формата; кэш `url|flip/normal` с общими текстурами), сетка 1×1 м с шагом 0.1 м, оси, bbox, линейка масштаба, каркас, подписи меток `muzzle`/`scope`/`world`/`Bip01_Prop1/2`, `OrbitController` (ЛКМ — вращение, ПКМ/Shift+ЛКМ — панорама, колесо — зум).
  - `view.js` — панели «Источник и модель», «Отображение», «Правка модели» (scale, offset/rotate X/Y/Z + слайдеры, JSON), «Диагностика» и «Сцена» (Game media, модель, масштаб, треугольники, текстура, персонаж).
- Интеграция `app.js`: `createModelPreviewVM`/`mountModelPreview` создаются до `baseTab.bind`; `applyModelPreviewEdit` пишет правки в `state.pack` (`changed()` → `scheduleValidation`) или в `baseSession` (`markDirty` + `baseTab.refreshAfterExternalEdit()`); `#btnSave`/`#btnPreview` в активной вкладке «Модель» работают с той сессией, к которой относится источник (`base` — база, иначе пак); `#dirtyMark` общий (`packSession`/`baseSession`).
- Проверено вручную через `ui <pack> --game ... [--base ...]`: `AssaultRifle`/`Handgun03` (game), `Igstrel`/`IgstrelMk2` (base), pack-файл FBX и reuse (пак), режимы «Оружие»/«Персонаж»/«Оба», M/F, позы `Bob_Idle`/`Bob_IdleAimRifle`, `Prop1`/`Prop2`, слот `world`, правка scale/offset/JSON сохраняется в `pack.json`/`igstrel_models.txt`.
- Этап 4 (диагностика/документация): `parseFbx` помечает геометрии с `Deformer` (skin/риг) предупреждением «скиннированный FBX: показана в bind-позе без скелета» (тест `test/fbx.test.js` на синтетическом FBX 7.4); `view.js` показывает это предупреждение в панели «Диагностика»; обновлены `README.md` (раздел «Вкладка «Модель»» и строка `ui --game`) и `MANUAL_CHECKLIST.md` (раздел «Вкладка «Модель» (3D-просмотр)»).
- Тесты: `test/model-preview-vm.test.js` (transform.js ↔ attachment-math, коллекторы, выбор источника/модели, цепочки `computePreviewTransforms`, live-правка через `model-editor/vm.js`, флаги/режимы, диагностика) и расширение `test/ui.test.js` (разметка `#tabModel`/`#modelView` и доступность ESM-модулей `model-preview/*`).

## 9. Доработки v1 (подшаги 3.1–3.6)

- **3.1 — `flipY` по V и переключатель `V текстуры`:** для новых FBX (base/pack, `format === "fbx"`) в режиме «авто» текстура переворачивается по V (`resolveFlipY`), `.x` игры — нет; ручные режимы `flip`/`normal` в панели «Отображение» применяются к любому формату. Кэш текстур в `scene.js` — по ключу `url|flip/normal`, текстуры переиспользуются (`sharedTexture`).
- **3.2 — ввод без Enter и колесо мыши:** `attachLiveNumberField` в `view.js` применяет число на `input` с дебаунсом 320 мс и на `blur`/Enter; временно невалидный ввод не ругается до применения. Колесо над любым числовым полем (`offset`/`rotate`/`scale`/`characterScale`) меняет ±1 последнюю видимую цифру (`stepNumberText`: `0.0041` → `0.0042`), пустое поле → `0` + шаг, fallback-шаги: offset `0.001`, rotate `0.5`, scale `0.0001`, characterScale `0.05`; страница не прокручивается (`{ passive: false }`). Слайдеры не менялись.
- **3.3 — зеркало персонажа:** `mirrorXMatrix()` (отражение по X) добавлено в `transform.js`; `characterMatrix = S(characterScale) * MirrorX`, оружие на персонаже («Оба», «Оружие на спине») наследует то же отражение; оружие отдельно («Оружие») и `attachment world` не зеркалятся. Тест цепочки — в `test/model-preview-vm.test.js`.
- **3.4 — «Оружие на спине»:** `character-model.js` отдаёт все attachment'ы персонажа (65 у `MaleBody`) и мировые матрицы костей; в `vm.js` добавлен режим `back`, список back/holster-лок из `models_characters.txt` (`listBackLocations` сворачивает `_bag`-варианты, приоритет `rifle_back` → `rifle_back*` → `holster` → имя), чекбокс «Сумкой» (`resolveBackLocation` / `hasBagVariant`). Цепочка: `S(weaponScale) * M(weaponAtt) * M(charAtt) * boneWorld * S(characterScale) * MirrorX`. В «Диагностике» — предупреждения, если у оружия нет attachment для спины/кости или у персонажа нет локации/attachment.
- **3.5 — ориентация FBX как в PZ:** `pzAxes` в `parseFbx` теперь зеркало Z (`PZ_MIRROR_Z`, см. п. 2), а не обмен Y↔Z; тесты `fbx`/`model-source`/`preview-handlers`/`preview-prototype` обновлены, добавлен матричный тест 90° и проверка реальной модели v0_8 по эталону Assimp. Ручная проверка в игре — пункт «В игре (проверка ориентации 90°)» в `MANUAL_CHECKLIST.md`.
- **3.6 — документация и закрытые вопросы:** обновлены `README.md`, `MANUAL_CHECKLIST.md`, этот файл и `docs/MODEL_VIEWER_PLAN.md`. Сравнение двух моделей рядом, 3D-гизмо и экспорт PNG закрыты как «не требуется» и в v1 не реализуются.
