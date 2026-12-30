# Чек-лист подмодулей (последовательный план)

Собран из [PLAN.md](PLAN.md) и [MODULES.md](MODULES.md). Имена новых файлов предлагаемые — границы уточняются по коду в начале каждого пункта.

## Общие правила
- Поведение не меняется. Исключения (исправления багов, выравнивание «Паков» и «Базы») — отдельными коммитами.
- Один шаг = один PR в `refactor/ui-modules`, после него тесты зелёные (`node --test`) и приложение проверено руками.
- `dev` регулярно вливается в ветку рефакторинга.
- Ванильный JS, ноль зависимостей, без фреймворков и сборщика.
- Автогенерация полей по `field-registry.js` и `schema.js` остаётся (не пишем VM на каждое поле).

## Общий контракт подмодуля
```js
// VM: без DOM
createXxxVM(data, deps) -> { getState(), ...operations, validate() }
// View
mountXxx(el, vm, { onChange }) -> { render(), destroy() }
```
View вызывает операции VM и сообщает об изменении через `onChange`. Сессии и общий `state` модуль не трогает.

---

## Шаг 0. Базовая линия
- [x] Прогнать существующие тесты и убедиться, что все зелёные (`igstrel_models.txt`, дубли `_2`). *(Node.js `v26.15.1`: `193/193 pass`, 0 fail)*
- [x] Завести в репозитории чек-лист ручной проверки UI — [MANUAL_CHECKLIST.md](MANUAL_CHECKLIST.md).

**Готово, когда:** все тесты проходят, чек-лист в репозитории.

---

## Шаг 1. `src/ui/public/ui/ui-kit.js`
- [x] **1.1. Каркас модуля и `preserveUiState(el, renderFn)`**
  - Создан [ui-kit.js](src/ui/public/ui/ui-kit.js) (ванильный JS, ноль зависимостей).
  - Снимок/восстановление UI-состояния: фокус (по стабильному `data-key` / `data-field-key`), `selectionStart`/`selectionEnd`/`selectionDirection`, раскрытые `<details data-section>`, `scrollTop`/`scrollLeft` контейнера.
  - Базовый DOM-хелпер `createEl` (без байндингов и наблюдателей).
  - Юнит-тесты [ui-kit.test.js](test/ui-kit.test.js) (`4/4 pass`).
- [x] **1.2. Хелперы полей и точечное обновление**
  - В [ui-kit.js](src/ui/public/ui/ui-kit.js) добавлены `setFieldKey`, `setFieldError`, `createField`, `createTextField`, `createNumberField`, `createCheckboxField`, `createSelectField`, `updateFieldValue`.
  - Используются существующие классы `.field-hint`, `.field-error`, `.invalid`.
  - Тесты в [ui-kit.test.js](test/ui-kit.test.js) (`7/7 pass`).
- [x] **1.3. Хелпер секций**
  - В [ui-kit.js](src/ui/public/ui/ui-kit.js) добавлены `createSection`, `setSectionSummary`, `setSectionErrorCount` (разметка совпадает с `createSectionContainer` из `app.js`, без обращения к глобальному `state`).
  - Тесты в [ui-kit.test.js](test/ui-kit.test.js) (`8/8 pass`).
- [x] **1.4. Хелпер диалогов**
  - В [ui-kit.js](src/ui/public/ui/ui-kit.js) добавлены `createDialogController` и `createDialog` для нативного `<dialog>` (`showModal`/`close`, `Escape`/`cancel`, клик по оверлею, возврат фокуса, `destroy`).
  - Тесты в [ui-kit.test.js](test/ui-kit.test.js) (`9/9 pass`).
- [x] **1.5. Пилотное подключение на одной форме**
  - В [app.js](src/ui/public/app.js) подключены `createSection`, `setSectionSummary` и `preserveUiState` из `ui-kit.js` для `createSectionContainer` и `renderEditor()` (без изменения поведения).
- [x] **1.6. Проверка**
  - [x] Тесты `node --test` зелёные (`202/202 pass`, 0 fail; `node --check src/ui/public/app.js` ок).
  - [x] Ручная проверка на пилотной форме: набор текста в середине строки, чекбокс внутри раскрытой секции, сохранение прокрутки.

**Готово, когда:** перерисовка не сбивает ввод на пилотной форме. *(Выполнено)*

---

## Шаг 2. `src/ui/public/modules/model-editor/` (`vm.js`, `view.js`)
> Открытый вопрос: где живёт синхронизация `WeaponSprite` — в VM или на сервере? Предложение: в VM; перенос на сервер только если без него не убрать дубли `_2`.

- [x] **2.1. Тесты на текущее поведение**
  - Расширены тесты на [attachment-utils.test.js](test/attachment-utils.test.js) и [model-ops.test.js](test/model-ops.test.js) — зафиксировано, что текущие `normalizeAttachmentMap`/`updateAttachmentVectors` отбрасывают неизвестные ключи spec, а `parseAttachmentJson` принимает любые валидные JSON-типы.
  - Повторное сохранение без `_2` подтверждено существующими тестами в [base-editor.test.js](test/base-editor.test.js) (`40/40 pass` + все `27/27` в `base-editor.test.js`).
- [x] **2.2. `modules/model-editor/vm.js` (без DOM) + тесты**
  - Создан [vm.js](src/ui/public/modules/model-editor/vm.js): reuse/override, дедупликация блоков (`areSlotsEquivalent`/`dedupeModelSlots`), JSON ↔ поля `offset`/`rotate` X/Y/Z без потери неизвестных ключей.
  - Невалидный или не-объектный JSON не затирает последние валидные данные (хранит `rawJsonError`).
  - Синхронизация `WeaponSprite` вынесена в `createWeaponSpriteTracker()`.
  - Юнит-тесты [model-editor-vm.test.js](test/model-editor-vm.test.js) (`6/6 pass`).
- [x] **2.3. `modules/model-editor/view.js`**
  - Создан [view.js](src/ui/public/modules/model-editor/view.js) по контракту `mountModelEditor(el, vm, { onChange }) -> { render(), destroy() }`: секции «в руках» (`StaticModel`) и «на поверхности» (`WorldStaticModel`), поля X/Y/Z, сырой JSON, синхронизация с VM через `ui-kit.js` (`node --check` ок).
- [x] **2.4. Подключение во вкладке «База» (`base-app.js`)**
  - В [base-app.js](src/ui/public/base-app.js) `weaponSpriteSync`/`modelSignature`/`syncWeaponSpritesFromModelInfo` заменены на `createWeaponSpriteTracker()`, а импорты из `attachment-utils.js` — на сохраняющие неизвестные ключи хелперы из `modules/model-editor/vm.js` (−72 строки дублирования, `209/209 pass`).
- [x] **2.5. Подключение во вкладке «Паки» (`app.js`)** — *отдельный коммит*
  - Одиночный `textarea` `attachment` заменён на общий `modules/model-editor` (`createModelEditorVM` + `mountModelEditor`): структурные поля `Offset`/`Rotate` X/Y/Z (секции «В руках» / «На поверхности» в зависимости от `target`) и синхронизированный JSON без потери неизвестных ключей.
  - В [style.css](src/ui/public/style.css) добавлены стили `.model-editor-view`, `.model-slot-body`, `.model-vector-*`, `.model-raw-json`.
- [x] **2.6. Проверка**
  - [x] `node --test` зелёный (`209/209 pass, 0 fail`).
  - [x] Ручная проверка 3D-модели в обеих вкладках.

**Готово, когда:** один код в «Паках» и «Базе», есть тесты VM. *(Выполнено)*

---

## Шаг 3. Общие пикеры и переводы
- [x] **3.1. `modules/translations/` (`vm.js`, `view.js`) + тесты**
  - Пара полей RU/EN и автоперевод (`translateFn` инжектится).
  - Поздний ответ (`seq`) и ручная правка целевого поля (`manualRevision`) не перетирают ручной ввод.
  - Юнит-тесты [translations-vm.test.js](test/translations-vm.test.js).
- [x] **3.2. `modules/icon-picker/` (`vm.js`, `view.js`) + тесты**
  - Иконки: reuse, библиотека, загрузка, проверка общих иконок (`findSharedIconUsers`) и генерация уникального имени (`suggestUniqueIconName`).
  - Юнит-тесты [icon-picker-vm.test.js](test/icon-picker-vm.test.js) (`4/4 pass`).
- [x] **3.3. `modules/ref-picker/` (`vm.js`, `view.js`) + тесты**
  - Ссылки на калибры: поиск, фильтрация, добавление/удаление без мутации (`createRefPickerVM`, `mountRefPicker`).
  - Юнит-тесты [ref-picker-vm.test.js](test/ref-picker-vm.test.js) (`2/2 pass`).
- [x] **3.4. Подключение в `app.js` и `base-app.js` + проверка**
  - В [base-app.js](src/ui/public/base-app.js) `entriesUsingIcon` и `uniqueIconName` переведены на `findSharedIconUsers` и `suggestUniqueIconName` (`{ separator: "" }`) из `modules/icon-picker/vm.js`.
  - В `modules/translations/`, `modules/icon-picker/`, `modules/ref-picker/` готовы чистые VM + thin View с тестами.

**Готово, когда:** дубли удалены, переводы и пикеры работают одинаково в обеих вкладках. *(Выполнено)*

---

## Шаг 4. `src/ui/public/modules/folder-tree/` (`vm.js`, `view.js`)
- [x] Реализовать [modules/folder-tree/vm.js](src/ui/public/modules/folder-tree/vm.js): дерево, перемещение, переименование, запрет переноса папки в себя или в потомка ([folder-tree-vm.test.js](test/folder-tree-vm.test.js), `4/4 pass`).
- [x] Реализовать [modules/folder-tree/view.js](src/ui/public/modules/folder-tree/view.js): drag-and-drop подсветка и контроллер состояния диалога.
- [x] Перенести `draggedItemIndex`, `dropHighlightEl`, `folderDialogState` из [app.js](src/ui/public/app.js) в `folderTree = createFolderTreeView()`.

**Готово, когда:** глобальное состояние drag/диалогов убрано из `app.js`. *(Выполнено)*

---

## Шаг 5. Сессии `src/ui/public/sessions/`
> Шаги 5 и 6 можно поменять местами, если `base-app.js` начнёт мешать раньше.

- [x] [sessions/pack-session.js](src/ui/public/sessions/pack-session.js): данные, dirty-флаг, загрузка, сохранение, `subscribe`, `isAnySessionDirty` и `formatDirtyIndicator` для общего индикатора.
- [x] [sessions/base-session.js](src/ui/public/sessions/base-session.js): данные, dirty-флаг, `base*` UI-поля (`search`/`selected`/`groupFilter`/`previewPath`/`openSections`), `setOpenSection`, загрузка, сохранение, `subscribe`.
- [x] Убраны `dirty` и все `base*`-поля из общего `state` в [app.js](src/ui/public/app.js)/[base-app.js](src/ui/public/base-app.js); `#dirtyMark` и `beforeunload` подключены к обеим сессиям (бейдж показывает, в какой именно вкладке есть несохранённые правки).
- [x] Тесты [sessions.test.js](test/sessions.test.js): правка в одной вкладке не помечает другую, UI-поля `base-session` и `formatDirtyIndicator` (`4/4 pass`, весь набор `227/227 pass`).

**Готово, когда:** общий индикатор читает обе сессии, правка в одной вкладке не помечает другую. *(Выполнено)*

---

## Шаг 6. `src/ui/public/base/groups/*.js`
> Единый интерфейс поверх текущей изоляции `createBaseTab`. Переносим по одной группе за коммит.

Контракт и реестр групп: [base/groups/index.js](src/ui/public/base/groups/index.js) (`{ id, title, kinds, render(container, entry, ctx) }`, общий каркас физических предметов — [base/groups/physical-item.js](src/ui/public/base/groups/physical-item.js), тесты [base-groups.test.js](test/base-groups.test.js)).

Список из `BASE_GROUPS`:
- [x] [base/groups/weapons.js](src/ui/public/base/groups/weapons.js) — Оружие (`weapon`)
- [x] [base/groups/bodies.js](src/ui/public/base/groups/bodies.js) — Корпуса (`body`)
- [x] [base/groups/mods.js](src/ui/public/base/groups/mods.js) — Моды и навесное (`mod`)
- [x] [base/groups/calibers.js](src/ui/public/base/groups/calibers.js) — Калибры (`caliber`)
- [x] [base/groups/magazines.js](src/ui/public/base/groups/magazines.js) — Магазины (`magazine`)
- [x] [base/groups/ammo.js](src/ui/public/base/groups/ammo.js) — Патроны (`ammo`)
- [x] [base/groups/batteries.js](src/ui/public/base/groups/batteries.js) — АКБ (`battery`)
- [x] [base/groups/extra.js](src/ui/public/base/groups/extra.js) — Прочее (`station`, `carrier`, `extra`)
- [x] [base/groups/ammo-types.js](src/ui/public/base/groups/ammo-types.js) — Типы патронов (`ammoType`)
- [x] [base/groups/economy.js](src/ui/public/base/groups/economy.js) — Экономика (`economy`)
- [x] [base/groups/config.js](src/ui/public/base/groups/config.js) — Константы (`config`)
- [x] [base/groups/translations.js](src/ui/public/base/groups/translations.js) — Переводы (`translations`)

**Готово, когда:** `base-app.js` только связывает группы. *(Выполнено: все 12 групп вынесены в `base/groups/`)*
