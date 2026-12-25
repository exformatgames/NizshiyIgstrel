# igstrel-pack

Компилятор контент-паков для «Низший: Игстрел» (Project Zomboid Build 42.23+).
Ядро — чистые ESM-модули Node.js без внешних зависимостей; генерация
детерминированная (без времени сборки), поэтому одинаковый `pack.json` даёт
байт-в-байт одинаковые файлы.

**Статус:** шаг 2 — работает тип детали `mod` (моды и навесное). Остальные типы,
`--dry-run`, чистка устаревших файлов по манифесту, `--base` и GUI появятся на
следующих шагах. Поля `price` и `loot` пока намеренно считаются ошибкой
`unsupported_field`, чтобы не игнорироваться молча.

## Быстрый старт

Из корня репозитория (нужен Node.js 20+):

```powershell
node tools/igstrel-pack/src/cli/index.js validate tools/igstrel-pack/examples/coil-balanced/pack.json
node tools/igstrel-pack/src/cli/index.js compile tools/igstrel-pack/examples/coil-balanced/pack.json
```

`compile` без `--out` ищет `Contents/mods` вверх от папки `pack.json` и собирает
пак в `Contents/mods/<PackId>/`. Для примера это `Contents/mods/IgstrelPackCoils/`.
Можно задать корень мода явно:

```powershell
node tools/igstrel-pack/src/cli/index.js compile path\to\pack.json --out path\to\Contents\mods\MyPack
```

`--out` — это папка мода (та, внутри которой лежат `42.23/` и `common/`).
После сборки включите в игре базовый мод `NizshiyIgstrel` и новый пак; пак
объявляет зависимость `require=NizshiyIgstrel`.

Коды выхода CLI: `0` — успех (предупреждения не мешают), `1` — ошибки
валидации/чтения, `2` — ошибка аргументов. При ошибках валидации `compile`
не записывает ни одного файла. `--json` выводит машиночитаемый результат.

```text
validate <pack.json> [--json]
compile  <pack.json> [--out <папка мода>] [--json]
list-types [--json]
```

## `pack.json` (schemaVersion 2)

Пример — [`examples/coil-balanced/pack.json`](examples/coil-balanced/pack.json).

```json
{
  "schemaVersion": 2,
  "pack": {
    "id": "IgstrelPackCoils",
    "name": { "ru": "Игстрел: контуры", "en": "Igstrel: Coils" },
    "description": { "ru": "Описание пака", "en": "Pack description" },
    "author": "exformat",
    "version": "0.1.0"
  },
  "items": [
    {
      "type": "mod",
      "id": "IgstrelModCoilBalanced",
      "name": { "ru": "Мод игстрела: балансир контура", "en": "Igstrel Mod: Balanced Coil" },
      "desc": { "ru": "Стоимость выстрела C −5%.", "en": "Shot cost C −5%." },
      "params": {
        "branch": "coil",
        "weight": 0.15,
        "modifiers": { "energyPercent": -5 }
      }
    }
  ]
}
```

Обязательные данные:

- `schemaVersion` ровно `2`;
- `pack.id` по правилам ID (`A-Za-z0-9`, одиночные разделители `. _ -`);
- `pack.name.ru` и `pack.name.en` — непустые строки;
- у каждой детали — `type`, `id`, `name.ru`, `name.en`, `desc.ru`, `desc.en`
  (для `mod` описание обязательно) и `params.branch`, `params.weight`.

Опции `pack`:

- `description` — если задан, нужны оба языка; попадает в `mod.info` двумя
  строками `description=` (RU, затем EN);
- `author` — необязателен, одна строка;
- `version` — необязателен, по умолчанию `0.1.0`, формат `X.Y.Z` с суффиксом
  после `-`/`+`.

Поле `pack.name` в `mod.info` записывается по-русски (как у базового мода);
оба языка лежат в переводах.

### Параметры `mod`

Неизвестные поля и опечатки — ошибки, а не тихий пропуск.

| Параметр | Значение по умолчанию | Примечание |
|---|---|---|
| `branch` | обязателен | `emitter`, `coil`, `power`, `stabilizer`, `caliber`, `muzzle`, `scope`, `stock` |
| `slotType` | `"mod"` | `mod`, `muzzle`, `scope`, `stock`, `magazine`, `battery` |
| `weight` | обязателен | кг, `> 0`; синхронизируется с `Weight` скрипта предмета |
| `hotSwap` | `false` | установка/снятие в поле |
| `fieldTool` | `"none"` | `"none"` или `"screwdriver"` |
| `stationPrice` | `0` | цена установки на станции, кредиты |
| `modifiers` | `{}` | известные ключи `IgstrelStats.MODIFIER_KEYS`, значения — числа |
| `grants` | `{}` | пока только `batteryHotSwap: true/false` |
| `requiresAll` | `[]` | ID модов из базы или этого пака |
| `requiresAny` | `[]` | то же |
| `conflicts` | `[]` | то же, без ссылки на себя |
| `exclusiveGroup` | не задан | непустая строка |
| `platforms` | все | `pistol`, `rifle` |
| `compatibleBodies` | все | ID корпусов базы |
| `compatibleCalibers` | все | ID калибров базы |
| `caliberId` | не задан | для мода-калибра; должен поддерживаться совместимым корпусом |

Значения таблицы модификаторов и допустимые ветки/слоты проверяются по
снимку контракта базы в [`src/core/base-contract.js`](src/core/base-contract.js).
При изменении этих данных в базе снимок нужно обновлять; окончательная
проверка всё равно происходит в игре (`IgstrelContent.validate`).

### Иконка

Поле `icon` у детали необязательно:

- нет или `null` — генерируется детерминированная заглушка 32×32 (цвет по типу
  детали + 1–3 буквы из ID); имя иконки в скрипте — `id` детали;
- `{ "file": "icons/coil_balanced.png" }` — путь относительно папки
  `pack.json`; PNG копируется в `common/media/textures/Item_<id>.png`.
  Если размер не 32×32 — предупреждение, не ошибка;
- `{ "reuse": "IgstrelModMuzzle" }` — имя существующей иконки базы или иконки,
  которую генерирует другая деталь пака; файл не создаётся.

Пути с `..`, абсолютные пути, отсутствующий или битый PNG — ошибки.

### Переводы

Генератор сам создаёт ключи:

- `ItemName`: `NizshiyIgstrel.<id>` для каждого мода;
- `IG_UI`: `IGUI_IgstrelPack_<PackId>_<id>_Name` и `..._Desc`;
- ветка использует существующий ключ базы (`IGUI_Igstrel_Branch_Coil` и т.п.).

`%` в тексте пишите как обычно (`−5%`): генератор запишет `%%` для `getText`.
Уже удвоенный `%%` сохраняется как есть. Файлы переводов лежат в
`Translate/RU/` и `Translate/EN/` с префиксом `<PackId>_`.

## Что генерируется

Для пака с одним модом — 10 файлов в папке мода:

```text
pack.manifest.json
42.23/mod.info
42.23/poster.png
42.23/media/scripts/<PackId>_items.txt
42.23/media/lua/shared/IgstrelPacks/<PackId>.lua
42.23/media/lua/shared/Translate/RU/<PackId>_ItemName.json
42.23/media/lua/shared/Translate/RU/<PackId>_IG_UI.json
42.23/media/lua/shared/Translate/EN/<PackId>_ItemName.json
42.23/media/lua/shared/Translate/EN/<PackId>_IG_UI.json
common/media/textures/Item_<id>.png
```

`mod.info` и `poster.png` лежат внутри `42.23/` — так же, как у базового мода
Build 42. `pack.manifest.json` — служебный: версия генератора, `packId` и
список файлов с `sha256`/`size`; сам манифест в список не входит.

Пока пересборка только перезаписывает одноимённые файлы. Удаление устаревших
файлов по прошлому манифесту и `--dry-run` — следующий этап.

## Тесты

```powershell
cd tools\igstrel-pack
node --test
```

Тесты покрывают валидацию `pack.json`, эмиттеры, манифест, детерминизм,
заглушки PNG, пользовательские и переиспользуемые иконки и CLI. Сгенерированный
`IgstrelPackCoils.lua` дополнительно проверен офлайн-загрузчиком базы на
Kahlua из `projectzomboid.jar` (см. [`test/lua/README.md`](test/lua/README.md)):
`apply()` применяет пак, `IgstrelContent.validate()` возвращает 0 ошибок и
0 предупреждений. Запуск самой игры в этот шаг не входил.
