/**
 * igstrel-pack local UI — single-page ES module, no framework/build.
 * Edits pack.json in memory, validates through /api/validate (same core as CLI),
 * saves pack.json and compiles through /api/compile.
 */

import {
    addCaliber,
    addFolder,
    addFolderPath,
    addListItem,
    adjustSlot,
    availableReferenceChoices,
    ammoEffectInputIssue,
    ammoEffectPlaceholder,
    ammoEffectsSummary,
    ammoExtendsChoices,
    buildProjectTree,
    composeId,
    declaredItemFolder,
    deleteFolder,
    effectiveBranches,
    fireModeDisabledReason,
    folderAfterDelete,
    folderBaseName,
    folderOptions,
    folderParent,
    hasPrefixes,
    isFolderInside,
    lootEditorRows,
    lootSummary,
    moveItemToFolder,
    normalizeRules,
    modelModeForUi,
    modelSummary,
    modelTargetForUi,
    prefixForType,
    prefixMapForPack,
    referenceChoices,
    remapFolderPath,
    removeCaliber,
    removeListItem,
    renameFolder,
    renameItemId,
    resolveAmmoInheritedEffects,
    setAmmoEffect,
    setLootWeight,
    setModifierValue,
    slotRows,
    slotsSummary,
    splitId,
    toggleAmmoBoolEffect,
    toggleBranch,
    toggleGrant,
    toggleModifier,
    toggleRule,
} from "/shared/model-ops.js";
import { createBaseTab } from "./base-app.js";
import { createSection, preserveUiState, setSectionSummary } from "./ui/ui-kit.js";
import { createModelEditorVM } from "./modules/model-editor/vm.js";
import { mountModelEditor } from "./modules/model-editor/view.js";
import { createModelPreviewVM } from "./modules/model-preview/vm.js";
import { mountModelPreview } from "./modules/model-preview/view.js";
import { createFolderTreeView } from "./modules/folder-tree/view.js";
import { createPackSession, formatDirtyIndicator, isAnySessionDirty } from "./sessions/pack-session.js";
import { createBaseSession } from "./sessions/base-session.js";
import { createWeaponBuilderVM } from "./modules/weapon-builder/vm.js";
import { mountWeaponBuilder } from "./modules/weapon-builder/view.js";
import {
    applyBuilderPacksPayload,
    baseEntryToEditing,
    editingEntityKey,
    packItemToEditing,
    packsCatalogRequest,
} from "./modules/weapon-builder/integrate.js";

const $ = (id) => document.getElementById(id);

const state = {
    openSections: {},
    typeStash: new WeakMap(),
    collapsedFolders: new Set(),
    filterCollapsedFolders: new Set(),
    filterWasActive: false,
    pack: null,
    packFile: "",
    describe: null,
    selectedIndex: -1,
    outDir: "",
    outDirTouched: false,
    validation: null,
    validationSeq: 0,
    validateTimer: null,
    iconLists: { pack: [], library: [], base: [] },
    modelLists: { pack: [], reuse: [], modelTextures: {} },
    textureLists: { pack: [] },
    previewPath: null,
    activeTab: "packs",
};
const packSession = createPackSession();
const baseSession = createBaseSession();
let baseTab = null;
let modelPreviewVM = null;
let modelPreviewView = null;

let packTranslation = null;
let localizedTranslationPairs = [];
let activeModelEditorView = null;
const folderTree = createFolderTreeView();

/* Weapon builder (WB-5): one VM/view pair shared by both editor tabs. */
let weaponBuilderVM = null;
let weaponBuilderView = null;
let weaponBuilderRefreshTimer = null;
let weaponBuilderEditingKey = "";
let weaponBuilderPacksSeq = 0;
const weaponBuilderExtraFetchAttempted = new Set();
const weaponBuilderExtraInFlight = new Set();

const LOCALE_PARENTS = new Set(["name", "desc", "description", "nameTemplate"]);
const LABELS = {
    name: "Название",
    desc: "Описание",
    description: "Описание",
    icon: "Иконка",
    model: "3D-модель",
    price: "Цена на станции, кр.",
    loot: "Лут (JSON)",
    type: "Тип детали",
    id: "ID детали",
    "ru": "RU",
    "en": "EN",
};

function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

async function api(method, url, body) {
    const init = { method, headers: {} };
    if (body !== undefined) {
        init.headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(body);
    }
    const response = await fetch(url, init);
    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error(`Сервер вернул не JSON (${response.status}).`);
    }
    if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
    }
    return payload;
}

function setFatal(message) {
    const box = $("fatal");
    if (!message) {
        box.classList.add("hidden");
        box.textContent = "";
        return;
    }
    box.textContent = message;
    box.classList.remove("hidden");
}

function setBuildStatus(text, kind = "") {
    const node = $("buildStatus");
    node.textContent = text;
    node.style.color = kind === "error" ? "#b91c1c" : kind === "ok" ? "#15803d" : "";
}

function syncDirtyIndicator() {
    const badge = $("dirtyMark");
    if (!badge) return;
    const info = formatDirtyIndicator([
        { label: "Паки", session: packSession },
        { label: "База", session: baseSession },
    ]);
    badge.classList.toggle("hidden", !info.dirty);
    badge.textContent = info.text;
    badge.title = info.title;
}

packSession.subscribe(syncDirtyIndicator);
baseSession.subscribe(syncDirtyIndicator);
packSession.subscribe(() => {
    if (weaponBuilderVM) notifyWeaponBuilderDataChanged();
});
baseSession.subscribe(() => {
    if (weaponBuilderVM) notifyWeaponBuilderDataChanged();
});

function markDirty(dirty = true) {
    if (state.activeTab === "base") {
        baseSession.markDirty(dirty);
        return;
    }
    packSession.markDirty(dirty);
}

function replaceObjectInPlace(target, next) {
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, JSON.parse(JSON.stringify(next)));
}

function modelPreviewContext() {
    const baseStateData = baseSession.getState().data;
    const baseMeta = baseStateData?.meta?.meta ?? {};
    return {
        pack: state.pack,
        base: baseStateData?.base ?? null,
        baseMeta,
        baseModelDefs: baseMeta.baseModelDefs ?? {},
        baseScriptModelDefs: baseMeta.baseScriptModelDefs ?? {},
    };
}

function syncModelPreviewContext() {
    if (!modelPreviewVM) return;
    modelPreviewVM.setContext(modelPreviewContext());
}

function applyModelPreviewEdit(edit) {
    if (!edit || !edit.target || !edit.model) return;
    const target = edit.target;
    if (target.kind === "pack-item") {
        const item = (state.pack?.items ?? []).find((entry) => entry.id === target.key);
        if (!item || !item.model) return;
        replaceObjectInPlace(item.model, edit.model);
        changed();
        return;
    }
    if (target.kind === "base-slot") {
        const base = baseSession.getState().data?.base;
        const entry = base?.physicalItems?.[target.key];
        const slot = entry?.model?.[target.slot];
        if (!slot) return;
        replaceObjectInPlace(slot, edit.model);
        baseSession.markDirty(true);
        syncDirtyIndicator();
        baseTab?.refreshAfterExternalEdit();
    }
}

async function openModelTab() {
    if (baseTab && !baseTab.hasState()) {
        try {
            await baseTab.loadBase();
        } catch {
            // База может быть недоступна — вкладка продолжит работать с паком/игрой.
        }
    }
    syncModelPreviewContext();
    if (modelPreviewView) await modelPreviewView.refresh();
}

function typeInfo(typeId) {
    return state.describe?.types.find((entry) => entry.id === typeId) ?? null;
}

function isLocalizedObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        && Object.keys(value).every((key) => key === "ru" || key === "en")
        && ("ru" in value || "en" in value);
}

function ensureLocalized(container, key) {
    if (!isLocalizedObject(container[key])) {
        container[key] = { ru: "", en: "" };
    }
    return container[key];
}

/* ------------------------- validation path helpers ------------------------- */

function parseIssuePath(issuePath) {
    if (!issuePath) {
        return null;
    }
    let match = /^items\[(\d+)\](?:\.(.+))?$/.exec(issuePath);
    if (match) {
        return { scope: "item", index: Number(match[1]), rest: match[2] ?? null, raw: issuePath };
    }
    match = /^pack\.(.+)$/.exec(issuePath);
    if (match) {
        return { scope: "pack", index: -1, rest: match[1], raw: issuePath };
    }
    return { scope: "root", index: -1, rest: issuePath, raw: issuePath };
}

function fieldKeyFromRest(rest) {
    if (!rest) {
        return null;
    }
    const parts = rest.split(".");
    // name.ru / desc.en -> the localized field control itself
    if (parts.length === 2 && LOCALE_PARENTS.has(parts[0])) {
        return parts[0];
    }
    return rest;
}

function fieldDomId(path) {
    return `field-${path.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

/* ------------------------------ form fields ------------------------------ */

function normalizePath(path) {
    return path.replace(/[^A-Za-z0-9_-]/g, "_");
}

function isComplexValue(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) && !isLocalizedObject(value);
}

/**
 * Renders a value into `container` (a <label> or a group). `path` is a stable
 * key for DOM ids/invalid marking; `onChange(value)` receives the new value.
 */
function renderValueField(container, { key, value, path, descriptor, onChange, onChangeLive }) {
    const labelled = document.createElement("label");
    container.append(labelled);
    const caption = document.createElement("span");
    const title = descriptor?.label || LABELS[key] || key;
    caption.textContent = descriptor?.required && descriptor?.kind !== "json" ? `${title} *` : title;
    labelled.append(caption);

    const control = document.createElement("div");
    control.className = "field-control";
    control.dataset.fieldKey = path;
    labelled.append(control);

    const applyInvalid = (message) => {
        control.querySelectorAll("input, textarea, select").forEach((node) => {
            node.classList.toggle("invalid", Boolean(message));
            node.title = message || "";
        });
    };

    const kind = descriptor?.kind;
    if (kind === "boolean") {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = value === true;
        input.addEventListener("change", () => onChange(input.checked));
        control.append(input);
        return;
    }
    if (kind === "select" && Array.isArray(descriptor.options)) {
        const select = document.createElement("select");
        const empty = document.createElement("option");
        empty.value = "";
        empty.textContent = "— не выбрано —";
        select.append(empty);
        for (const option of descriptor.options) {
            const node = document.createElement("option");
            node.value = option;
            node.textContent = option;
            select.append(node);
        }
        if (value !== undefined && value !== null && value !== "" && !descriptor.options.includes(value)) {
            const custom = document.createElement("option");
            custom.value = String(value);
            custom.textContent = String(value);
            select.append(custom);
        }
        select.value = value ?? "";
        select.addEventListener("change", () => onChange(select.value === "" ? undefined : select.value));
        control.append(select);
        return;
    }
    if (kind === "json" || (value !== undefined && value !== null && !isLocalizedObject(value)
        && typeof value === "object" && kind !== "localized")) {
        const textarea = document.createElement("textarea");
        textarea.spellcheck = false;
        const text = value === undefined ? "" : JSON.stringify(value, null, 2);
        textarea.value = text;
        textarea.rows = Math.min(10, Math.max(2, text.split("\n").length));
        if (descriptor?.hint && value === undefined) {
            textarea.placeholder = descriptor.hint;
        }
        let lastBroken = false;
        textarea.addEventListener("input", () => {
            const raw = textarea.value.trim();
            if (raw === "") {
                lastBroken = false;
                applyInvalid(null);
                onChange(undefined);
                return;
            }
            try {
                const parsed = JSON.parse(raw);
                lastBroken = false;
                applyInvalid(null);
                onChange(parsed);
            } catch (error) {
                lastBroken = true;
                applyInvalid(`Некорректный JSON: ${error.message}`);
                onChangeLive?.();
            }
        });
        control.append(textarea);
        if (descriptor?.hint) {
            const hint = document.createElement("span");
            hint.className = "field-hint";
            hint.textContent = descriptor.hint;
            labelled.append(hint);
        }
        if (lastBroken) {
            applyInvalid("Некорректный JSON.");
        }
        return;
    }
    if (typeof value === "boolean") {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = value;
        input.addEventListener("change", () => onChange(input.checked));
        control.append(input);
        return;
    }
    if (typeof value === "number" || (value === undefined && kind === "number")) {
        const input = document.createElement("input");
        input.type = "number";
        if (descriptor?.step !== undefined) input.step = String(descriptor.step);
        if (descriptor?.min !== undefined) input.min = String(descriptor.min);
        input.value = value === undefined || value === null ? "" : String(value);
        input.addEventListener("input", () => {
            const raw = input.value.trim();
            if (raw === "") {
                input.classList.remove("invalid");
                onChange(undefined);
                return;
            }
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) {
                input.classList.add("invalid");
                return;
            }
            if (descriptor?.integer && !Number.isInteger(parsed)) {
                input.classList.add("invalid");
                input.title = "Ожидается целое число.";
                return;
            }
            input.classList.remove("invalid");
            input.title = "";
            onChange(parsed);
        });
        control.append(input);
        return;
    }
    // Plain string (or undefined string field).
    if (value !== undefined && typeof value === "object") {
        // Object where a scalar was expected: keep editable as JSON.
        const textarea = document.createElement("textarea");
        textarea.value = JSON.stringify(value, null, 2);
        textarea.rows = 3;
        textarea.spellcheck = false;
        textarea.addEventListener("input", () => {
            try {
                onChange(JSON.parse(textarea.value));
                applyInvalid(null);
            } catch (error) {
                applyInvalid(`Некорректный JSON: ${error.message}`);
            }
        });
        control.append(textarea);
        return;
    }
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    input.value = value === undefined || value === null ? "" : String(value);
    if (descriptor?.placeholder) {
        input.placeholder = descriptor.placeholder;
    }
    input.addEventListener("input", () => {
        const raw = input.value;
        onChange(raw === "" && !descriptor?.required ? undefined : raw);
    });
    control.append(input);
}

/* -------------------- special widgets: lists / slots / rules -------------------- */

function renderStringListField(container, { key, value, path, descriptor, onChange }) {
    const list = Array.isArray(value) ? value.slice() : [];
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.required ? `${descriptor?.label || key} *` : (descriptor?.label || key);
    group.append(caption);

    const wrap = document.createElement("div");
    wrap.className = "list-editor";

    const addArea = document.createElement("div");
    addArea.className = "list-add";
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    input.placeholder = descriptor?.itemLabel ? `Название (${descriptor.itemLabel})` : "Название";
    const datalistId = `${fieldDomId(path)}-suggestions`;
    const datalist = document.createElement("datalist");
    datalist.id = datalistId;
    for (const suggestion of descriptor?.suggestionsData ?? []) {
        const option = document.createElement("option");
        option.value = suggestion;
        datalist.append(option);
    }
    input.setAttribute("list", datalistId);
    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "primary";
    addButton.textContent = "+";
    addButton.title = "Добавить";
    addArea.append(input, addButton, datalist);
    wrap.append(addArea);

    const message = document.createElement("div");
    message.className = "field-error hidden";
    wrap.append(message);

    const listBox = document.createElement("ul");
    listBox.className = "chip-list";
    listBox.dataset.fieldKey = path;
    listBox.dataset.listBox = "true";
    wrap.append(listBox);

    const setError = (text) => {
        if (text) {
            message.textContent = text;
            message.classList.remove("hidden");
            input.classList.add("invalid");
        } else {
            message.textContent = "";
            message.classList.add("hidden");
            input.classList.remove("invalid");
        }
    };

    const renderList = () => {
        listBox.innerHTML = "";
        if (list.length === 0) {
            const empty = document.createElement("li");
            empty.className = "muted small";
            empty.textContent = "Пока ничего не добавлено.";
            listBox.append(empty);
            return;
        }
        list.forEach((entry, index) => {
            const li = document.createElement("li");
            const name = document.createElement("span");
            name.className = "chip-name";
            name.textContent = entry;
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "danger chip-remove";
            remove.title = "Удалить";
            remove.textContent = "Удалить";
            remove.addEventListener("click", () => {
                const next = removeCaliber(list, index);
                list.length = 0;
                list.push(...next);
                setError(null);
                renderList();
                onChange(list.slice());
            });
            li.append(name, remove);
            listBox.append(li);
        });
    };

    const add = () => {
        const result = addCaliber(list, input.value);
        if (result.error) {
            setError(result.error);
            return;
        }
        list.length = 0;
        list.push(...result.list);
        input.value = "";
        setError(null);
        renderList();
        onChange(list.slice());
        input.focus();
    };
    addButton.addEventListener("click", add);
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            add();
        }
    });
    input.addEventListener("input", () => setError(null));

    renderList();
    group.append(wrap);
    container.append(group);
}

function renderRefListField(container, { key, value, path, descriptor, onChange, fieldKey }) {
    const refType = descriptor?.refType ?? "mod";
    const list = Array.isArray(value) ? value.slice() : [];
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.required ? `${descriptor?.label || key} *` : (descriptor?.label || key);
    group.append(caption);

    const wrap = document.createElement("div");
    wrap.className = "ref-picker";
    wrap.dataset.fieldKey = fieldKey ?? path;

    const addArea = document.createElement("div");
    addArea.className = "ref-add";
    const select = document.createElement("select");
    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "primary";
    addButton.textContent = "+";
    addButton.title = "Добавить";
    addArea.append(select, addButton);
    wrap.append(addArea);

    const listBox = document.createElement("ul");
    listBox.className = "ref-list";
    listBox.dataset.listBox = "true";
    wrap.append(listBox);
    group.append(wrap);
    container.append(group);

    const refreshOptions = () => {
        const available = availableReferenceChoices(state.describe, state.pack, refType, list);
        select.innerHTML = "";
        if (available.length === 0) {
            const empty = document.createElement("option");
            empty.value = "";
            empty.textContent = refType === "caliber" ? "— нет доступных калибров —" : "— нет доступных —";
            select.append(empty);
            addButton.disabled = true;
        } else {
            addButton.disabled = false;
            for (const entry of available) {
                const node = document.createElement("option");
                node.value = entry.id;
                node.textContent = entry.source === "pack" ? `${entry.id} — ${entry.label}` : entry.id;
                select.append(node);
            }
        }
    };

    const renderList = () => {
        listBox.innerHTML = "";
        if (list.length === 0) {
            const empty = document.createElement("li");
            empty.className = "muted small";
            empty.textContent = descriptor?.required ? "Список пуст — добавьте хотя бы один." : "Пусто (по умолчанию — все).";
            listBox.append(empty);
        }
        const choices = new Map(referenceChoices(state.describe, state.pack, refType).map((entry) => [entry.id, entry]));
        list.forEach((entry, index) => {
            const li = document.createElement("li");
            const text = document.createElement("span");
            text.className = "ref-text";
            const choice = choices.get(entry);
            text.textContent = choice && choice.source === "pack"
                ? `${entry} — ${choice.label}` : entry;
            if (!choice) {
                text.textContent = `${entry} (не найден)`;
            }
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "danger chip-remove";
            remove.textContent = "Удалить";
            remove.title = "Удалить";
            remove.addEventListener("click", () => {
                const next = removeListItem(list, index);
                list.length = 0;
                list.push(...next);
                renderList();
                refreshOptions();
                onChange(list.slice());
            });
            li.append(text, remove);
            listBox.append(li);
        });
    };

    addButton.addEventListener("click", () => {
        if (!select.value) {
            return;
        }
        const result = addListItem(list, select.value, "значение");
        if (result.error) {
            return;
        }
        list.length = 0;
        list.push(...result.list);
        renderList();
        refreshOptions();
        onChange(list.slice());
    });

    renderList();
    refreshOptions();
}

function renderLootField(container, { key, value, path, descriptor, onChange, fieldKey }) {
    const baseContainers = state.describe?.base?.lootContainers ?? [];
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.label || "Лут";
    group.append(caption);

    const wrap = document.createElement("div");
    wrap.className = "loot-editor";
    wrap.dataset.fieldKey = fieldKey ?? path;
    group.append(wrap);

    const hint = document.createElement("div");
    hint.className = "field-hint";
    hint.textContent = "Вес — относительный (не проценты): шанс предмета ≈ вес / сумма весов всех предметов контейнера. "
        + "Ориентир: 1–10 — как в базе, 10–20 — часто, меньше 1 — редко, больше 20 — очень часто. "
        + "Вес > 0 добавляет предмет в контейнер; пусто или 0 — убрать.";
    wrap.append(hint);

    const listBox = document.createElement("div");
    listBox.className = "loot-list";
    wrap.append(listBox);

    const weightTitle = "Относительный вес (не проценты): шанс ≈ вес / сумма весов контейнера. "
        + "Ориентир: 1–10 как в базе, 10–20 часто, <1 редко, >20 очень часто. Пусто или 0 — убрать.";
    const assignWeightHints = (input) => {
        input.title = weightTitle;
    };
    const extraRow = document.createElement("div");
    extraRow.className = "ref-add";
    const extraSelect = document.createElement("select");
    extraSelect.title = "Добавить другой контейнер";
    extraSelect.dataset.lootAdd = "container";
    const extraInput = document.createElement("input");
    extraInput.type = "number";
    extraInput.step = "any";
    extraInput.min = "0";
    extraInput.placeholder = "вес 1–10";
    extraInput.className = "loot-weight";
    extraInput.dataset.lootAdd = "weight";
    assignWeightHints(extraInput);
    extraRow.append(extraSelect, extraInput);
    wrap.append(extraRow);

    let rows = lootEditorRows(state.pack?.items?.[state.selectedIndex] ?? {}, baseContainers);
    const applyWeight = (container, rawText) => {
        const raw = String(rawText ?? "").trim();
        const weight = raw === "" ? NaN : Number(raw);
        const next = setLootWeight(state.pack?.items?.[state.selectedIndex]?.loot, container, weight);
        const item = state.pack?.items?.[state.selectedIndex];
        if (item) {
            if (next === undefined) delete item.loot;
            else item.loot = next;
        }
        onChange(next);
        const rowIndex = rows.findIndex((row) => row.container === container);
        if (rowIndex >= 0) {
            rows[rowIndex].weight = Number.isFinite(weight) && weight > 0 ? weight : null;
        }
    };

    const syncExtra = () => {
        const present = new Set(rows.map((row) => row.container));
        const previous = extraSelect.value;
        extraSelect.innerHTML = "";
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "— добавить контейнер —";
        extraSelect.append(placeholder);
        for (const container of baseContainers) {
            if (present.has(container)) continue;
            const option = document.createElement("option");
            option.value = container;
            option.textContent = container;
            extraSelect.append(option);
        }
        if (previous && !present.has(previous)) {
            extraSelect.value = previous;
        }
    };

    const renderRows = () => {
        listBox.innerHTML = "";
        for (const row of rows) {
            const line = document.createElement("div");
            line.className = "loot-row";
            line.dataset.container = row.container;
            const label = document.createElement("span");
            label.className = "loot-label";
            label.textContent = row.container;
            if (!baseContainers.includes(row.container)) {
                const unknown = document.createElement("span");
                unknown.className = "field-hint";
                unknown.textContent = " (не из базы)";
                label.append(unknown);
            }
            const input = document.createElement("input");
            input.type = "number";
            input.step = "any";
            input.min = "0";
            input.placeholder = "1–10";
            input.className = "loot-weight";
            input.dataset.lootContainer = row.container;
            input.title = weightTitle;
            input.value = row.weight === null ? "" : String(row.weight);
            input.addEventListener("input", () => {
                applyWeight(row.container, input.value);
            });
            line.append(label, input);
            listBox.append(line);
        }
        if (rows.length === 0) {
            const empty = document.createElement("div");
            empty.className = "muted small";
            empty.textContent = "Нет доступных контейнеров.";
            listBox.append(empty);
        }
        syncExtra();
    };

    extraSelect.addEventListener("change", () => {
        const container = extraSelect.value;
        if (!container) return;
        const weightText = extraInput.value.trim();
        const weight = weightText === "" ? 1 : Number(weightText);
        const valid = Number.isFinite(weight) && weight > 0 ? weight : 1;
        applyWeight(container, valid);
        if (!rows.some((row) => row.container === container)) {
            rows.push({ container, weight: valid, recommended: false });
        } else {
            rows.find((row) => row.container === container).weight = valid;
        }
        extraInput.value = "";
        renderRows();
    });

    renderRows();
    group.append(wrap);
    container.append(group);
}

function renderAmmoEffectsField(container, {
    path, descriptor, fieldKey, onEffectsChange, onExtendsChange,
}) {
    const groups = Array.isArray(descriptor?.groups) ? descriptor.groups : [];
    const currentItem = () => state.pack?.items?.[state.selectedIndex] ?? {};
    const currentEffects = () => {
        const effects = currentItem().params?.effects;
        return effects && typeof effects === "object" && !Array.isArray(effects) ? effects : {};
    };
    const inheritedNow = () => resolveAmmoInheritedEffects(state.describe, state.pack, currentItem());

    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.label || "Эффекты патрона";
    group.append(caption);

    const wrap = document.createElement("div");
    wrap.className = "ammo-effects-editor";
    wrap.dataset.fieldKey = fieldKey ?? path;
    group.append(wrap);

    const hint = document.createElement("div");
    hint.className = "field-hint";
    hint.textContent = "Пустое поле — значение наследуется от extends или берётся по умолчанию "
        + "(серый placeholder = унаследованное значение). Галочка = текущее булево значение: изменение создаёт "
        + "своё значение, возврат к унаследованному убирает переопределение.";
    wrap.append(hint);

    const extendsRow = document.createElement("div");
    extendsRow.className = "ammo-extends-row";
    const extendsLabel = document.createElement("span");
    extendsLabel.className = "ammo-effects-label";
    extendsLabel.textContent = "Наследовать эффекты (extends)";
    const extendsControl = document.createElement("div");
    extendsControl.className = "field-control";
    extendsControl.dataset.fieldKey = "params.extends";
    const extendsSelect = document.createElement("select");
    extendsSelect.dataset.ammoExtends = "true";
    extendsSelect.title = "Необязательно: взять эффекты базового или другого типа патрона как основу; "
        + "свои effects переопределяют унаследованные значения.";
    extendsControl.append(extendsSelect);
    extendsRow.append(extendsLabel, extendsControl);
    wrap.append(extendsRow);

    const refreshExtendsOptions = () => {
        const item = currentItem();
        const current = typeof item.params?.extends === "string" ? item.params.extends : "";
        const choices = ammoExtendsChoices(state.describe, state.pack, item.id);
        extendsSelect.innerHTML = "";
        const empty = document.createElement("option");
        empty.value = "";
        empty.textContent = "— не наследовать (базовые значения) —";
        extendsSelect.append(empty);
        for (const choice of choices) {
            const option = document.createElement("option");
            option.value = choice.id;
            option.textContent = choice.label;
            extendsSelect.append(option);
        }
        if (current !== "" && !choices.some((choice) => choice.id === current)) {
            const custom = document.createElement("option");
            custom.value = current;
            custom.textContent = `(нет в списке / цикл) ${current}`;
            extendsSelect.append(custom);
        }
        extendsSelect.value = current;
    };

    const markInvalid = (input, message) => {
        input.classList.toggle("invalid", Boolean(message));
        input.title = message || "";
    };

    const boxes = document.createElement("div");
    boxes.className = "ammo-effects-groups";
    wrap.append(boxes);

    const rows = [];
    for (const groupMeta of groups) {
        const groupBox = document.createElement("div");
        groupBox.className = "ammo-effect-group";
        const groupTitle = document.createElement("div");
        groupTitle.className = "ammo-effect-group-title";
        groupTitle.textContent = groupMeta.title;
        groupBox.append(groupTitle);

        for (const meta of groupMeta.items ?? []) {
            const row = document.createElement("div");
            row.className = "ammo-effect-row";
            row.dataset.effectKey = meta.key;
            const label = document.createElement("div");
            label.className = "ammo-effect-label";
            const labelText = document.createElement("span");
            labelText.textContent = meta.label;
            const keyName = document.createElement("code");
            keyName.className = "ammo-effect-key muted";
            keyName.textContent = meta.key;
            label.append(labelText, keyName);
            row.append(label);

            const control = document.createElement("div");
            control.className = "field-control ammo-effect-control";
            control.dataset.fieldKey = `${path}.${meta.key}`;

            if (meta.kind === "boolean") {
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.dataset.effectKey = meta.key;
                const stateText = document.createElement("span");
                stateText.className = "ammo-effect-state muted small";
                control.append(checkbox, stateText);
                const sync = (inherited) => {
                    const own = currentEffects();
                    const overridden = Object.hasOwn(own, meta.key);
                    const inheritedValue = inherited[meta.key] === true;
                    const effective = overridden && typeof own[meta.key] === "boolean"
                        ? own[meta.key] === true : inheritedValue;
                    checkbox.checked = effective;
                    row.classList.toggle("overridden", overridden);
                    stateText.textContent = overridden ? "своё значение" : "унаследовано";
                    checkbox.title = `${meta.hint || meta.label}. По умолчанию: ${meta.default ? "вкл" : "выкл"}; `
                        + `унаследовано: ${inheritedValue ? "вкл" : "выкл"}. Галочка = текущее значение.`;
                };
                checkbox.addEventListener("change", () => {
                    const inherited = inheritedNow();
                    const next = toggleAmmoBoolEffect(
                        currentEffects(), meta.key, checkbox.checked, inherited[meta.key] === true,
                    );
                    onEffectsChange(next);
                    sync(inherited);
                });
                rows.push({ sync });
            } else if (meta.kind === "string") {
                const input = document.createElement("input");
                input.type = "text";
                input.spellcheck = false;
                input.dataset.effectKey = meta.key;
                input.value = (() => {
                    const own = currentEffects();
                    return Object.hasOwn(own, meta.key) && typeof own[meta.key] === "string" ? own[meta.key] : "";
                })();
                control.append(input);
                const sync = (inherited) => {
                    const own = currentEffects();
                    const overridden = Object.hasOwn(own, meta.key);
                    const inheritedValue = typeof inherited[meta.key] === "string" ? inherited[meta.key] : "";
                    input.placeholder = ammoEffectPlaceholder(meta, inheritedValue);
                    row.classList.toggle("overridden", overridden);
                    input.title = `${meta.hint || meta.label}. `
                        + `Унаследовано: ${inheritedValue === "" ? "explode" : inheritedValue}.`;
                };
                input.addEventListener("input", () => {
                    const text = input.value.trim();
                    onEffectsChange(setAmmoEffect(currentEffects(), meta.key, text === "" ? undefined : text));
                    markInvalid(input, "");
                    sync(inheritedNow());
                });
                rows.push({ sync });
            } else {
                const input = document.createElement("input");
                input.type = "number";
                input.dataset.effectKey = meta.key;
                input.step = meta.integer ? "1"
                    : (meta.step === undefined || meta.step === "any" ? "any" : String(meta.step));
                if (typeof meta.min === "number" && Number.isFinite(meta.min)) {
                    input.min = String(meta.min);
                }
                if (typeof meta.max === "number" && Number.isFinite(meta.max)) {
                    input.max = String(meta.max);
                }
                if (meta.placeholder) {
                    input.placeholder = meta.placeholder;
                }
                {
                    const own = currentEffects();
                    input.value = Object.hasOwn(own, meta.key) && typeof own[meta.key] === "number"
                        ? String(own[meta.key]) : "";
                }
                control.append(input);
                const sync = (inherited) => {
                    const own = currentEffects();
                    const overridden = Object.hasOwn(own, meta.key);
                    input.placeholder = ammoEffectPlaceholder(meta, inherited[meta.key]);
                    row.classList.toggle("overridden", overridden);
                    const rangeText = Number.isFinite(meta.min) && Number.isFinite(meta.max)
                        ? ` Диапазон: ${meta.min}..${meta.max}${meta.integer ? " (целое)" : ""}.` : "";
                    input.title = `${meta.hint || meta.label}.${rangeText} Унаследовано: ${inherited[meta.key]}.`;
                };
                input.addEventListener("input", () => {
                    const text = input.value.trim();
                    if (text === "") {
                        onEffectsChange(setAmmoEffect(currentEffects(), meta.key, undefined));
                        markInvalid(input, "");
                        sync(inheritedNow());
                        return;
                    }
                    const parsed = Number(text);
                    if (!Number.isFinite(parsed)) {
                        markInvalid(input, "Ожидается число.");
                        return;
                    }
                    onEffectsChange(setAmmoEffect(currentEffects(), meta.key, parsed));
                    const issue = ammoEffectInputIssue(meta, parsed);
                    markInvalid(input, issue);
                    sync(inheritedNow());
                    if (issue) {
                        input.title = issue;
                    }
                });
                rows.push({ sync });
            }
            row.append(control);
            groupBox.append(row);
        }
        boxes.append(groupBox);
    }

    extendsSelect.addEventListener("change", () => {
        const next = extendsSelect.value === "" ? undefined : extendsSelect.value;
        onExtendsChange(next);
        refreshExtendsOptions();
        const inherited = inheritedNow();
        for (const row of rows) {
            row.sync(inherited);
        }
    });

    refreshExtendsOptions();
    const initialInherited = inheritedNow();
    for (const row of rows) {
        row.sync(initialInherited);
    }
    group.append(wrap);
    container.append(group);
}

function renderSelectField(container, { key, value, path, descriptor, onChange, fieldKey }) {
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.required ? `${descriptor?.label || key} *` : (descriptor?.label || key);
    group.append(caption);

    const control = document.createElement("div");
    control.className = "field-control";
    control.dataset.fieldKey = fieldKey ?? path;
    const select = document.createElement("select");
    const dynamicKey = descriptor?.dynamicOptions;
    let options = dynamicKey && Array.isArray(state.describe?.[dynamicKey])
        ? state.describe[dynamicKey]
        : (descriptor?.options ?? []);
    if (dynamicKey === "calibers") {
        // Known calibers = base + on-disk pack calibers + calibers added in memory.
        const memory = (state.pack?.items ?? [])
            .filter((entry) => entry?.type === "caliber" && typeof entry.id === "string" && entry.id !== "")
            .map((entry) => entry.id);
        options = [...new Set([...options, ...memory])].sort();
    }
    if (!descriptor?.required) {
        const empty = document.createElement("option");
        empty.value = "";
        empty.textContent = "— не выбрано —";
        select.append(empty);
    }
    for (const option of options) {
        const node = document.createElement("option");
        node.value = option;
        node.textContent = option;
        select.append(node);
    }
    if (value !== undefined && value !== null && value !== "" && !options.includes(value)) {
        const custom = document.createElement("option");
        custom.value = String(value);
        custom.textContent = `(нет в списке) ${value}`;
        select.append(custom);
    }
    select.value = value ?? "";
    select.addEventListener("change", () => onChange(select.value === "" ? undefined : select.value));
    control.append(select);
    group.append(control);
    const hint = descriptor?.hint
        ? (() => { const span = document.createElement("span"); span.className = "field-hint"; span.textContent = descriptor.hint; return span; })()
        : null;
    if (hint) group.append(hint);
    container.append(group);
}

function renderSlotCountsField(container, { key, value, path, descriptor, onChange }) {
    const knownSlots = state.describe?.base?.slotTypes ?? [];
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.label || key;
    group.append(caption);

    const wrap = document.createElement("div");
    wrap.className = "slot-editor";
    wrap.dataset.fieldKey = path;
    group.append(wrap);
    const summary = document.createElement("span");
    summary.className = "field-hint";
    group.append(summary);

    let current = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};

    const rowNodes = new Map();
    for (const row of slotRows(current, knownSlots)) {
        const line = document.createElement("div");
        line.className = "slot-row";
        line.dataset.slotKey = row.key;
        const label = document.createElement("span");
        label.className = "slot-label";
        label.textContent = row.key;
        const minus = document.createElement("button");
        minus.type = "button";
        minus.className = "step-btn";
        minus.textContent = "−";
        minus.title = "Уменьшить";
        const count = document.createElement("span");
        count.className = "slot-count";
        const plus = document.createElement("button");
        plus.type = "button";
        plus.className = "step-btn";
        plus.textContent = "+";
        plus.title = "Увеличить";
        const apply = (delta) => {
            current = adjustSlot(current, row.key, delta, knownSlots);
            sync();
            onChange({ ...current });
        };
        minus.addEventListener("click", () => apply(-1));
        plus.addEventListener("click", () => apply(1));
        line.append(label, minus, count, plus);
        wrap.append(line);
        rowNodes.set(row.key, { minus, count });
    }

    const sync = () => {
        const rows = slotRows(current, knownSlots);
        for (const row of rows) {
            const node = rowNodes.get(row.key);
            if (!node) continue;
            node.count.textContent = String(row.count);
            node.minus.disabled = row.count <= 0;
        }
        summary.textContent = slotsSummary(current, knownSlots) || "все слоты 0";
    };
    sync();
    container.append(group);
}

function renderBodyRulesField(container, { key, value, path, descriptor, onChange }) {
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.label || key;
    group.append(caption);
    const box = document.createElement("div");
    box.className = "checkbox-list";
    box.dataset.fieldKey = path;
    group.append(box);

    const message = document.createElement("div");
    message.className = "field-error hidden";
    group.append(message);
    const hint = document.createElement("div");
    hint.className = "field-hint rules-hint";
    hint.textContent = "Нужно выбрать хотя бы один режим огня: Single или Auto.";
    group.append(hint);
    const showMessage = (text) => {
        if (text) {
            message.textContent = text;
            message.classList.remove("hidden");
        } else {
            message.textContent = "";
            message.classList.add("hidden");
        }
    };

    let current = normalizeRules(value);
    const render = (errorText = null) => {
        box.innerHTML = "";
        const items = [
            { id: "allowLoadedMagSwap", label: "Разрешить снятие/замену непустого магазина (allowLoadedMagSwap)" },
            { id: "batteryHotSwap", label: "Горячая замена АКБ (batteryHotSwap)" },
            { id: "Single", label: "Режим огня Single (одиночный)" },
            { id: "Auto", label: "Режим огня Auto (автоматический)" },
        ];
        for (const item of items) {
            const isFireMode = item.id === "Single" || item.id === "Auto";
            const checked = isFireMode ? current.fireModes.includes(item.id) : current[item.id] === true;
            const label = document.createElement("label");
            label.className = "checkbox";
            const input = document.createElement("input");
            input.type = "checkbox";
            input.checked = checked;
            if (isFireMode) {
                input.dataset.fireMode = item.id;
                const reason = fireModeDisabledReason(current, item.id);
                if (reason) {
                    input.disabled = true;
                    input.title = reason;
                }
            } else {
                input.dataset.rule = item.id;
            }
            input.addEventListener("change", () => {
                const result = toggleRule(current, item.id, input.checked);
                current = result.rules;
                render(result.error ?? null);
                if (result.error) {
                    return;
                }
                onChange({ ...current });
            });
            const text = document.createElement("span");
            text.textContent = item.label;
            label.append(input, text);
            if (isFireMode) {
                const reason = fireModeDisabledReason(current, item.id);
                if (reason) {
                    text.title = reason;
                }
            }
            box.append(label);
        }
        if (errorText || current.fireModes.length === 0) {
            showMessage(errorText || "Нужно выбрать хотя бы один режим огня.");
        } else {
            showMessage(null);
        }
    };
    render();
    container.append(group);
}

function renderModifiersField(container, { key, value, path, descriptor, onChange }) {
    const modifierKeys = state.describe?.base?.modifiers ?? [];
    const infoMap = state.describe?.base?.modifierInfo ?? {};
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.label || key;
    group.append(caption);
    const listBox = document.createElement("div");
    listBox.className = "modifier-list";
    listBox.dataset.fieldKey = path;
    group.append(listBox);
    const summary = document.createElement("span");
    summary.className = "field-hint";
    group.append(summary);

    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    let current = { ...source };
    const extraKeys = Object.keys(source).filter((entry) => !modifierKeys.includes(entry));

    const render = () => {
        listBox.innerHTML = "";
        const knownKeys = modifierKeys.slice();
        const rows = [...knownKeys, ...extraKeys];
        for (const modifierKey of rows) {
            const effect = infoMap[modifierKey] ?? { label: modifierKey, unit: "" };
            const enabled = Object.hasOwn(current, modifierKey);
            const row = document.createElement("div");
            row.className = "modifier-row";
            row.dataset.modifierKey = modifierKey;
            const label = document.createElement("label");
            label.className = "checkbox modifier-check";
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = enabled;
            checkbox.addEventListener("change", () => {
                current = toggleModifier(current, modifierKey, checkbox.checked);
                render();
                onChange({ ...current });
            });
            const text = document.createElement("span");
            text.textContent = effect.label;
            text.title = modifierKey;
            label.append(checkbox, text);
            const input = document.createElement("input");
            input.type = "number";
            input.step = "any";
            input.className = "modifier-value";
            input.disabled = !enabled;
            input.value = enabled ? String(current[modifierKey] ?? 0) : "0";
            input.title = modifierKey;
            input.addEventListener("input", () => {
                const raw = input.value.trim();
                if (raw === "") {
                    input.classList.add("invalid");
                    return;
                }
                const parsed = Number(raw);
                if (!Number.isFinite(parsed)) {
                    input.classList.add("invalid");
                    return;
                }
                input.classList.remove("invalid");
                current = setModifierValue(current, modifierKey, parsed);
                onChange({ ...current });
            });
            const unit = document.createElement("span");
            unit.className = "modifier-unit muted small";
            unit.textContent = effect.unit ?? "";
            const keyName = document.createElement("code");
            keyName.className = "modifier-key muted";
            keyName.textContent = modifierKey;
            row.append(label, input, unit, keyName);
            listBox.append(row);
        }
        const count = Object.keys(current).length;
        summary.textContent = count > 0 ? `включено: ${count}` : "ничего не включено";
    };
    render();
    container.append(group);
}

function renderCheckListField(container, { key, value, path, descriptor, onChange, fieldKey }) {
    const options = descriptor?.options ?? [];
    const all = options;
    const implicitAll = descriptor?.implicitAllOnEmpty !== false;
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.label || key;
    group.append(caption);
    const box = document.createElement("div");
    box.className = "checkbox-list checkbox-list-wrap";
    box.dataset.fieldKey = fieldKey ?? path;
    group.append(box);
    if (descriptor?.hint) {
        const hint = document.createElement("span");
        hint.className = "field-hint";
        hint.textContent = descriptor.hint;
        group.append(hint);
    }
    let current = Array.isArray(value) ? value.slice() : null;

    const effectiveList = () => {
        if (!implicitAll && current === null) {
            return all.slice();
        }
        return effectiveBranches(current, all).list;
    };
    const render = () => {
        box.innerHTML = "";
        const active = effectiveList();
        for (const option of options) {
            const label = document.createElement("label");
            label.className = "checkbox";
            const input = document.createElement("input");
            input.type = "checkbox";
            input.checked = active.includes(option);
            input.dataset.checkValue = option;
            input.addEventListener("change", () => {
                const base = current === null
                    ? (implicitAll ? all.slice() : [])
                    : current.slice();
                const set = new Set(base);
                if (input.checked) set.add(option);
                else set.delete(option);
                current = all.filter((entry) => set.has(entry));
                render();
                onChange(current.slice());
            });
            const text = document.createElement("span");
            text.textContent = option;
            label.append(input, text);
            box.append(label);
        }
    };
    render();
    container.append(group);
}

function renderGrantsField(container, { key, value, path, descriptor, onChange }) {
    const options = descriptor?.options ?? state.describe?.base?.grants ?? [];
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.label || key;
    group.append(caption);
    const box = document.createElement("div");
    box.className = "checkbox-list";
    box.dataset.fieldKey = path;
    group.append(box);
    let current = { ...source };
    const labels = { batteryHotSwap: "Разрешает замену АКБ в бою (batteryHotSwap)" };
    const render = () => {
        box.innerHTML = "";
        for (const option of options) {
            const label = document.createElement("label");
            label.className = "checkbox";
            const input = document.createElement("input");
            input.type = "checkbox";
            input.checked = current[option] === true;
            input.dataset.grant = option;
            input.addEventListener("change", () => {
                current = toggleGrant(current, option, input.checked);
                render();
                onChange({ ...current });
            });
            const text = document.createElement("span");
            text.textContent = labels[option] ?? option;
            label.append(input, text);
            box.append(label);
        }
    };
    render();
    container.append(group);
}

/* ------------------------- autotranslation (free) ------------------------- */

const TRANSLATE_DEBOUNCE_MS = 650;
let editorRenderSeq = 0;

/**
 * Wires RU/EN controls as a translation pair:
 * - typing into one field (with the other still empty) requests a translation
 *   after a short debounce and offers it as a suggestion under the empty field;
 * - the small `RU→EN` / `EN→RU` button requests a suggestion on demand even
 *   when the target already has text (applying it replaces the text);
 * - nothing is written into the model until the user clicks the suggestion.
 */
function attachTranslationPair({ controls, hosts, buttons, onApplied, isActive }) {
    const languages = ["ru", "en"];
    const otherOf = (lang) => (lang === "ru" ? "en" : "ru");
    const targets = { ru: null, en: null };
    const updateButtons = () => {
        for (const lang of languages) {
            const button = buttons?.[lang];
            if (!button) continue;
            const source = controls?.[otherOf(lang)]?.value?.trim() ?? "";
            button.disabled = source === "";
        }
    };
    for (const lang of languages) {
        targets[lang] = { seq: 0, timer: null, suggestion: null, dismissedFor: null };
    }
    const hideSuggestion = (lang) => {
        const state = targets[lang];
        if (!state) return;
        state.suggestion = null;
        const host = hosts?.[lang];
        if (host) {
            host.classList.add("hidden");
            host.innerHTML = "";
        }
    };
    const cancel = (lang) => {
        const state = targets[lang];
        if (!state) return;
        state.seq += 1;
        clearTimeout(state.timer);
        state.timer = null;
    };
    const showError = (lang, message) => {
        const host = hosts?.[lang];
        if (!host) return;
        hideSuggestion(lang);
        const note = document.createElement("span");
        note.className = "translate-suggestion-error";
        note.textContent = message || "Переводчик недоступен.";
        host.append(note);
        host.classList.remove("hidden");
    };
    const showSuggestion = (lang, translation, sourceText) => {
        const host = hosts?.[lang];
        const target = controls?.[lang];
        const state = targets[lang];
        if (!host || !target || !state) return;
        hideSuggestion(lang);
        host.innerHTML = "";
        state.suggestion = { translation, sourceText };
        const label = document.createElement("span");
        label.className = "translate-suggestion-label";
        label.textContent = `Перевод ${lang.toUpperCase()}:`;
        const text = document.createElement("span");
        text.className = "translate-suggestion-text";
        text.textContent = translation;
        const apply = document.createElement("button");
        apply.type = "button";
        apply.className = "translate-apply";
        apply.title = "Подставить перевод в поле";
        apply.textContent = target.value.trim() === "" ? "Вставить" : "Заменить";
        apply.addEventListener("click", () => {
            target.value = translation;
            hideSuggestion(lang);
            updateButtons();
            onApplied?.(lang, translation);
        });
        const dismiss = document.createElement("button");
        dismiss.type = "button";
        dismiss.className = "translate-dismiss";
        dismiss.title = "Скрыть подсказку";
        dismiss.textContent = "×";
        dismiss.addEventListener("click", () => {
            state.dismissedFor = sourceText;
            hideSuggestion(lang);
        });
        host.append(label, text, apply, dismiss);
        host.classList.remove("hidden");
    };
    const request = async (lang, { force = false } = {}) => {
        const state = targets[lang];
        const sourceLang = otherOf(lang);
        const sourceControl = controls?.[sourceLang];
        const targetControl = controls?.[lang];
        if (!state || !sourceControl || !targetControl) return;
        const sourceText = sourceControl.value.trim();
        const targetText = targetControl.value.trim();
        if (sourceText === "") {
            cancel(lang);
            hideSuggestion(lang);
            return;
        }
        if (force) {
            state.dismissedFor = null;
        } else if (targetText !== "" || state.dismissedFor === sourceText) {
            return;
        }
        cancel(lang);
        const seq = state.seq;
        try {
            const payload = await api("POST", "/api/translate", { text: sourceText, from: sourceLang, to: lang });
            if (seq !== state.seq || (typeof isActive === "function" && !isActive())) return;
            if (sourceControl.value.trim() !== sourceText) return;
            if (!force && targetControl.value.trim() !== "") return;
            const translation = typeof payload?.translation === "string" ? payload.translation.trim() : "";
            if (translation === "" || translation === targetControl.value.trim()) {
                hideSuggestion(lang);
                return;
            }
            showSuggestion(lang, translation, sourceText);
        } catch (error) {
            if (seq !== state.seq || (typeof isActive === "function" && !isActive())) return;
            // Automatic suggestions fail silently (offline / free quota);
            // an explicit click explains why nothing appeared.
            if (force) {
                showError(lang, error?.message);
            }
        }
    };
    const schedule = (lang) => {
        const state = targets[lang];
        cancel(lang);
        hideSuggestion(lang);
        const sourceText = controls?.[otherOf(lang)]?.value?.trim() ?? "";
        if (sourceText === "" || (controls?.[lang]?.value?.trim() ?? "") !== "") return;
        if (state.dismissedFor === sourceText) return;
        state.timer = setTimeout(() => {
            state.timer = null;
            request(lang);
        }, TRANSLATE_DEBOUNCE_MS);
    };
    for (const lang of languages) {
        const control = controls?.[lang];
        if (!control) continue;
        control.addEventListener("input", () => {
            cancel(lang);
            hideSuggestion(lang);
            const opposite = otherOf(lang);
            cancel(opposite);
            hideSuggestion(opposite);
            if (targets[opposite]) targets[opposite].dismissedFor = null;
            updateButtons();
            schedule(opposite);
        });
        const button = buttons?.[lang];
        if (button) {
            button.addEventListener("click", () => {
                cancel(lang);
                request(lang, { force: true });
            });
        }
    }
    updateButtons();
    return {
        reset() {
            for (const lang of languages) {
                cancel(lang);
                hideSuggestion(lang);
                targets[lang].dismissedFor = null;
            }
            updateButtons();
        },
        dispose() {
            for (const lang of languages) {
                cancel(lang);
                hideSuggestion(lang);
            }
        },
    };
}

function renderLocalizedField(container, { key, value, path, descriptor, onChange }) {
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.required ? `${descriptor?.label || LABELS[key] || key} *` : (descriptor?.label || LABELS[key] || key);
    group.append(caption);
    const renderSeq = editorRenderSeq;
    const row = document.createElement("div");
    row.className = "row";
    const controls = {};
    const hosts = {};
    const buttons = {};
    // Keep the latest value locally: reading the closed-over `value` on every
    // keystroke would reset the other language back to what it was at render time.
    let current = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : null;
    const commit = (language, rawValue) => {
        const next = current ? { ...current } : { ru: "", en: "" };
        if (rawValue === "" && !descriptor?.required) {
            delete next[language];
        } else {
            next[language] = rawValue;
        }
        current = next;
        onChange(next);
    };
    for (const language of ["ru", "en"]) {
        const cell = document.createElement("div");
        cell.className = "field-control";
        cell.dataset.fieldKey = `${path}.${language}`;
        const labelRow = document.createElement("div");
        labelRow.className = "translate-label-row";
        const label = document.createElement("span");
        label.className = "field-hint";
        label.textContent = language.toUpperCase();
        const button = document.createElement("button");
        button.type = "button";
        button.className = "translate-btn";
        const sourceLabel = language === "ru" ? "EN" : "RU";
        button.textContent = `${sourceLabel}→${language.toUpperCase()}`;
        button.title = `Перевести из ${sourceLabel} в ${language.toUpperCase()}`;
        labelRow.append(label, button);
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.value = value?.[language] ?? "";
        const host = document.createElement("div");
        host.className = "translate-suggestion hidden";
        cell.append(labelRow, input, host);
        input.addEventListener("input", () => commit(language, input.value));
        controls[language] = input;
        hosts[language] = host;
        buttons[language] = button;
        row.append(cell);
    }
    localizedTranslationPairs.push(attachTranslationPair({
        controls,
        hosts,
        buttons,
        onApplied: (language, text) => commit(language, text),
        isActive: () => renderSeq === editorRenderSeq,
    }));
    group.append(row);
    container.append(group);
}

function renderObjectFields(container, object, descriptors, basePath, onChange) {
    for (const [key, descriptor] of Object.entries(descriptors)) {
        const path = `${basePath}.${key}`;
        const value = object?.[key];
        if (descriptor.kind === "localized") {
            renderLocalizedField(container, {
                key,
                value,
                path,
                descriptor,
                onChange: (next) => onChange(key, next),
            });
            continue;
        }
        if (isComplexValue(value) || (descriptor.kind === "json")) {
            const wrapper = document.createElement("div");
            wrapper.className = "span2";
            renderValueField(wrapper, {
                key,
                value,
                path,
                descriptor,
                onChange: (next) => onChange(key, next),
                onChangeLive: () => {},
            });
            container.append(wrapper);
            continue;
        }
        const wrapper = document.createElement("div");
        wrapper.className = "span2";
        renderValueField(wrapper, {
            key,
            value,
            path,
            descriptor,
            onChange: (next) => onChange(key, next),
            onChangeLive: () => {},
        });
        container.append(wrapper);
    }
}

function renderIdField(container, item) {
    const usesPrefixes = hasPrefixes(state.pack);
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = "ID детали *";
    group.append(caption);
    if (!usesPrefixes) {
        // Legacy / example packs without pack.prefixes: plain editable ID.
        const control = document.createElement("div");
        control.className = "field-control";
        control.dataset.fieldKey = "id";
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.value = item.id ?? "";
        input.addEventListener("input", () => {
            item.id = input.value;
            updateEditorTitle(item);
            renderItemList();
            changed();
        });
        control.append(input);
        group.append(control);
        container.append(group);
        return;
    }
    const prefix = prefixForType(state.pack, item.type);
    const row = document.createElement("div");
    row.className = "prefix-readonly";
    const pill = document.createElement("span");
    pill.className = "prefix-pill";
    pill.textContent = prefix || "(префикс не задан)";
    pill.title = "Начало ID = префикс типа из «Префиксы ID…»";
    const control = document.createElement("div");
    control.className = "field-control";
    control.dataset.fieldKey = "id";
    control.style.flex = "1";
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    input.className = "id-suffix-input";
    input.placeholder = "суффикс, напр. RifleH";
    input.required = true;
    const split = splitId(prefix, item.id ?? "");
    input.value = split.suffix;
    const selectedIndex = state.selectedIndex;
    // Renaming on every keystroke would break references while the suffix is
    // half-typed ("R" then "Ri"...), so the rename is committed on change/blur.
    const commitRename = () => {
        const node = state.pack.items[selectedIndex];
        if (!node) return;
        const suffix = input.value.trim();
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(suffix)) {
            const node = state.pack.items[selectedIndex];
            if (node) {
                input.value = splitId(prefix, node.id ?? "").suffix;
            }
            return;
        }
        const newId = composeId(prefix, suffix);
        const oldId = node.id ?? "";
        if (newId === oldId) {
            return;
        }
        // Empty suffix keeps the bare prefix as the ID; that also prevents
        // dropping the item id altogether and leaving it invalid.
        state.pack = renameItemId(state.pack, oldId, newId);
        markDirty(true);
        scheduleValidation();
        renderItemList();
        renderEditor();
    };
    input.addEventListener("change", commitRename);
    input.addEventListener("blur", commitRename);
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            input.blur();
        }
    });
    input.addEventListener("input", () => {
        markDirty(true);
    });
    control.append(input);
    row.append(pill, control);
    group.append(row);
    const hint = document.createElement("span");
    hint.className = "field-hint";
    hint.textContent = "Полный ID: префикс типа + суффикс (Enter или уход из поля). Ссылки на деталь внутри пака обновляются автоматически.";
    group.append(hint);
    container.append(group);
}

function renderItemFolderField(container, item) {
    const group = document.createElement("label");
    group.className = "span2 folder-field";
    const caption = document.createElement("span");
    caption.textContent = "Папка (виртуальный каталог)";
    group.append(caption);
    const control = document.createElement("div");
    control.className = "field-control";
    control.dataset.fieldKey = "folder";
    const select = document.createElement("select");
    const rootOption = document.createElement("option");
    rootOption.value = "";
    rootOption.textContent = "— корень проекта —";
    select.append(rootOption);
    const options = folderOptions(state.pack);
    for (const option of options) {
        const node = document.createElement("option");
        node.value = option.path;
        node.textContent = `${"\u00A0\u00A0".repeat(Math.max(0, option.depth - 1))}${option.path}`;
        select.append(node);
    }
    const current = typeof item.folder === "string" ? item.folder : "";
    if (current !== "" && !options.some((option) => option.path === current)) {
        const missing = document.createElement("option");
        missing.value = current;
        missing.textContent = `${current} (нет в folders)`;
        select.append(missing);
    }
    select.value = current;
    select.addEventListener("change", () => {
        const next = select.value;
        if (next === "") {
            delete item.folder;
        } else {
            item.folder = next;
            expandFolderPath(next);
        }
        changed();
        renderItemList();
        renderEditor();
    });
    control.append(select);
    group.append(control);
    const hint = document.createElement("span");
    hint.className = "field-hint";
    hint.textContent = "Только структура проекта в pack.json: физические папки не создаются, на сборку не влияет.";
    group.append(hint);
    container.append(group);
}

function updateEditorTitle(item) {
    const currentInfo = typeInfo(item.type);
    $("editorTitle").textContent = `${currentInfo?.title ?? item.type} · ${item.id || "(без id)"}`;
}

function renderBasicSection(container, item, info, index) {
    const topDescriptors = {
        type: state.describe.rootFields.type
            ? { ...state.describe.rootFields.type, options: state.describe.types.map((entry) => entry.id), label: "Тип детали" }
            : { kind: "select", label: "Тип детали", options: state.describe.types.map((entry) => entry.id), required: true },
        id: state.describe.rootFields.id ?? { kind: "string", label: "ID детали", required: true },
        folder: state.describe.rootFields.folder ?? { kind: "folder", label: "Папка" },
        name: state.describe.rootFields.name ?? { kind: "localized", label: "Название", required: true },
        desc: state.describe.rootFields.desc ?? { kind: "localized", label: "Описание" },
        price: state.describe.rootFields.price ?? { kind: "number", label: "Цена на станции, кр." },
        loot: state.describe.rootFields.loot ?? { kind: "json", label: "Лут (JSON)" },
    };
    const topKeys = info.topFields.filter((key) => key !== "icon" && key !== "model" && key !== "params" && key !== "loot" && topDescriptors[key]);
    for (const key of topKeys) {
        const descriptor = topDescriptors[key];
        if (key === "id") {
            renderIdField(container, item);
            continue;
        }
        if (key === "folder") {
            renderItemFolderField(container, item);
            continue;
        }
        if (descriptor.kind === "localized") {
            renderLocalizedField(container, {
                key,
                value: item[key],
                path: key,
                descriptor,
                onChange: (next) => {
                    item[key] = next;
                    changed();
                },
            });
            continue;
        }
        const wrapper = document.createElement("div");
        wrapper.className = key === "type" ? "" : "span2";
        const thisDescriptor = key === "type" ? { ...descriptor, options: state.describe.types.map((entry) => entry.id) } : descriptor;
        renderValueField(wrapper, {
            key,
            value: item[key],
            path: key,
            descriptor: thisDescriptor,
            onChange: (next) => {
                if (key === "type" && next && next !== item.type) {
                    const oldType = item.type;
                    const oldId = item.id ?? "";
                    const usesPrefixes = hasPrefixes(state.pack);
                    let suffix = "";
                    if (usesPrefixes) {
                        suffix = splitId(prefixForType(state.pack, oldType), oldId).suffix || "New";
                    }
                    convertItemType(item, next);
                    changed();
                    if (usesPrefixes) {
                        // Also moves every in-pack reference from the old ID to the new one.
                        const newId = composeId(prefixForType(state.pack, next), suffix);
                        state.pack = renameItemId(state.pack, oldId, newId);
                    }
                    renderEditor();
                    return;
                }
                if (next === undefined) {
                    delete item[key];
                } else {
                    item[key] = next;
                }
                if (key === "id" || key === "name") {
                    // Keep focus in the input: update title/list without rebuilding the form.
                    const currentInfo = typeInfo(item.type);
                    $("editorTitle").textContent = `${currentInfo?.title ?? item.type} · ${item.id || "(без id)"}`;
                    renderItemList();
                }
                changed();
            },
            onChangeLive: () => changed(),
        });
        container.append(wrapper);
    }
    if (info.topFields.includes("icon")) {
        renderIconEditor(container, item, info);
    }
}

function convertItemType(item, nextType) {
    const info = typeInfo(nextType);
    if (!info) {
        return;
    }
    // Fields that only make sense for some types are kept out of the JSON
    // entirely (the validator rejects unknown per-type fields), in memory only.
    const allowed = new Set(info.topFields);
    for (const key of Object.keys(item)) {
        if (key === "type" || key === "params") {
            continue;
        }
        if (allowed.has(key)) {
            continue;
        }
        const saved = state.typeStash.get(item) ?? {};
        saved[key] = item[key];
        state.typeStash.set(item, saved);
        delete item[key];
    }
    const stash = state.typeStash.get(item);
    if (stash) {
        for (const key of Object.keys(stash)) {
            if (allowed.has(key) && !Object.hasOwn(item, key)) {
                item[key] = stash[key];
                delete stash[key];
            }
        }
    }
    item.type = nextType;
}

/* ------------------------------ icon editor ------------------------------ */

function renderIconEditor(container, item, info) {
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = "Иконка";
    group.append(caption);

    const row = document.createElement("div");
    row.className = "icon-row";

    const preview = document.createElement("img");
    preview.className = "icon-preview";
    preview.alt = "";
    row.append(preview);

    const controls = document.createElement("div");
    controls.className = "icon-controls";
    const modeSelect = document.createElement("select");
    const modes = [
        ["placeholder", "Заглушка (генерируется)"],
        ["base", "Иконка базы (reuse)"],
        ["pack", "Файл в папке пака"],
        ["library", "Библиотека assets/icons"],
        ["file", "Путь к файлу вручную"],
    ];
    for (const [value, text] of modes) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text;
        modeSelect.append(option);
    }
    controls.append(modeSelect);
    const valueSelect = document.createElement("select");
    const customRow = document.createElement("div");
    customRow.className = "row";
    const textInput = document.createElement("input");
    textInput.type = "text";
    textInput.placeholder = "icons/my_icon.png";
    textInput.spellcheck = false;
    customRow.append(textInput);
    controls.append(valueSelect, customRow);
    row.append(controls);

    const icon = item.icon;
    let mode = "placeholder";
    if (icon && typeof icon === "object") {
        if (icon.reuse) {
            mode = state.iconLists.base.includes(icon.reuse) ? "base" : "base";
        } else if (icon.file) {
            if (state.iconLists.pack.includes(icon.file)) mode = "pack";
            else if (state.iconLists.library.includes(icon.file)) mode = "library";
            else mode = "file";
        }
    }
    modeSelect.value = mode;

    const updatePreview = () => {
        const current = item.icon;
        if (!current || typeof current !== "object") {
            preview.src = `/api/placeholder?type=${encodeURIComponent(item.type ?? "mod")}&id=${encodeURIComponent(item.id ?? "")}`;
            return;
        }
        if (current.reuse) {
            preview.src = `/api/base-icon?name=${encodeURIComponent(current.reuse)}`;
        } else if (current.file) {
            preview.src = `/api/icon?file=${encodeURIComponent(current.file)}`;
        } else {
            preview.src = `/api/placeholder?type=${encodeURIComponent(item.type ?? "mod")}&id=${encodeURIComponent(item.id ?? "")}`;
        }
    };

    const setIcon = (next) => {
        if (next === undefined) {
            delete item.icon;
        } else {
            item.icon = next;
        }
        updatePreview();
        changed();
    };

    // The library copy path reuses fillOptions before it is declared below;
    // declare it as a function declaration to keep hoisting deterministic.
    function fillOptions(options, selected) {
        valueSelect.innerHTML = "";
        if (options.length === 0) {
            const empty = document.createElement("option");
            empty.value = "";
            empty.textContent = "— нет доступных —";
            valueSelect.append(empty);
        }
        for (const option of options) {
            const node = document.createElement("option");
            node.value = option;
            node.textContent = option;
            valueSelect.append(node);
        }
        if (selected && !options.includes(selected)) {
            const node = document.createElement("option");
            node.value = selected;
            node.textContent = `(текущая) ${selected}`;
            valueSelect.append(node);
        }
        valueSelect.value = selected ?? "";
    }

    const refreshControls = () => {
        const current = item.icon;
        valueSelect.classList.toggle("hidden", mode === "placeholder" || mode === "file");
        customRow.classList.toggle("hidden", mode !== "file");
        if (mode === "base") {
            fillOptions(state.iconLists.base, current?.reuse);
        } else if (mode === "pack") {
            fillOptions(state.iconLists.pack, current?.file);
        } else if (mode === "library") {
            fillOptions(state.iconLists.library, "");
        } else if (mode === "file") {
            textInput.value = current?.file ?? "";
        }
        updatePreview();
    };

    // Library icons live outside pack.json's directory, so selecting one copies
    // the PNG into <project>/icons/ and stores a project-relative path.
    const libraryPicked = async (libraryFile) => {
        if (!libraryFile) {
            return;
        }
        try {
            const copied = await api("POST", "/api/icon-copy", { from: libraryFile });
            await refreshIconLists();
            mode = "pack";
            modeSelect.value = "pack";
            valueSelect.classList.remove("hidden");
            customRow.classList.add("hidden");
            fillOptions([...state.iconLists.pack], copied.file);
            setIcon({ file: copied.file });
            updateEditorTitle(item);
        } catch (error) {
            setFatal(`Не удалось скопировать иконку из библиотеки: ${error.message}`);
        }
    };

    modeSelect.addEventListener("change", () => {
        mode = modeSelect.value;
        if (mode === "placeholder") {
            setIcon(undefined);
        } else if (mode === "base") {
            setIcon({ reuse: state.iconLists.base[0] ?? "IgstrelMod" });
        } else if (mode === "pack") {
            setIcon({ file: state.iconLists.pack[0] ?? "" });
        } else if (mode === "library") {
            libraryPicked(state.iconLists.library[0] ?? "");
            return;
        } else {
            setIcon({ file: "" });
        }
        refreshControls();
    });
    valueSelect.addEventListener("change", () => {
        if (mode === "base") {
            setIcon({ reuse: valueSelect.value });
        } else if (mode === "pack") {
            setIcon({ file: valueSelect.value });
        } else if (mode === "library") {
            libraryPicked(valueSelect.value);
        }
    });
    textInput.addEventListener("input", () => {
        const value = textInput.value.trim();
        setIcon(value === "" ? undefined : { file: value });
    });

    refreshControls();
    group.append(row);
    container.append(group);
}

/* ------------------------------ model editor ------------------------------ */

async function importAssetFile(kind, file) {
    const endpoint = kind === "model" ? "/api/model-import" : "/api/texture-import";
    const response = await fetch(`${endpoint}?name=${encodeURIComponent(file.name)}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: await file.arrayBuffer(),
    });
    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error(`Сервер вернул не JSON (${response.status}).`);
    }
    if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
    }
    return payload;
}

function renderModelEditor(container, item, { onChanged } = {}) {
    const group = document.createElement("div");
    group.className = "span2 localized-group model-editor";
    group.dataset.fieldKey = "model";

    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = item.type === "ammoType" ? "3D-модель патронов" : "3D-модель";
    const captionHint = document.createElement("span");
    captionHint.className = "field-hint";
    captionHint.textContent = item.type === "ammoType"
        ? "Необязательно; применится ко всем предметам патронов этого типа. FBX — в models/, PNG — в textures/."
        : "Необязательно. FBX хранится в models/, PNG-текстура — в textures/ папки проекта.";
    caption.append(" ", captionHint);
    group.append(caption);

    const enableLabel = document.createElement("label");
    enableLabel.className = "checkbox model-enable";
    const enableInput = document.createElement("input");
    enableInput.type = "checkbox";
    enableLabel.append(enableInput, document.createTextNode(" Добавить 3D-модель"));
    group.append(enableLabel);

    const body = document.createElement("div");
    body.className = "model-body";
    group.append(body);

    const uploadError = document.createElement("div");
    uploadError.className = "model-error hidden";
    group.append(uploadError);

    const currentModel = () => {
        const value = item.model;
        return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
    };
    const showUploadError = (message) => {
        uploadError.textContent = message ?? "";
        uploadError.classList.toggle("hidden", !message);
    };
    // Если в модели указан файл, которого нет в models/ (например, проект
    // импортировали вручную), выбираем первый доступный FBX, чтобы не тащить
    // заведомо невалидный путь в pack.json.
    const syncMissingFile = () => {
        const model = currentModel();
        if (model === null || modelModeForUi(model) !== "file") return false;
        if (state.modelLists.pack.length === 0) return false;
        if (typeof model.file === "string" && state.modelLists.pack.includes(model.file)) return false;
        model.file = state.modelLists.pack[0];
        if (typeof model.texture === "string" && !state.textureLists.pack.includes(model.texture)) {
            delete model.texture;
        }
        return true;
    };
    const touch = () => {
        if (syncMissingFile()) {
            refreshControls();
        }
        if (typeof onChanged === "function") {
            onChanged();
        }
        changed();
    };

    // --- source mode + file/reuse rows ---
    const sourceRow = document.createElement("div");
    sourceRow.className = "model-row";
    sourceRow.dataset.fieldKey = "model";
    const sourceCaption = document.createElement("span");
    sourceCaption.className = "model-label";
    sourceCaption.textContent = "Источник";
    const modeSelect = document.createElement("select");
    for (const [value, text] of [
        ["file", "FBX-файл из папки models/ (новая модель)"],
        ["reuse", "Reuse: существующая модель игры или базы"],
    ]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text;
        modeSelect.append(option);
    }
    sourceRow.append(sourceCaption, modeSelect);
    body.append(sourceRow);

    const fileControls = document.createElement("div");
    fileControls.className = "model-row";
    fileControls.dataset.fieldKey = "model.file";
    const fileCaption = document.createElement("span");
    fileCaption.className = "model-label";
    fileCaption.textContent = "FBX-модель";
    const fileRow = document.createElement("div");
    fileRow.className = "row model-file-row";
    const fileSelect = document.createElement("select");
    const uploadModelButton = document.createElement("button");
    uploadModelButton.type = "button";
    uploadModelButton.textContent = "Загрузить FBX…";
    const uploadModelInput = document.createElement("input");
    uploadModelInput.type = "file";
    uploadModelInput.accept = ".fbx";
    uploadModelInput.className = "hidden";
    fileRow.append(fileSelect, uploadModelButton, uploadModelInput);
    const fileHint = document.createElement("span");
    fileHint.className = "field-hint model-file-hint";
    fileControls.append(fileCaption, fileRow, fileHint);
    body.append(fileControls);

    const reuseControls = document.createElement("div");
    reuseControls.className = "model-row";
    reuseControls.dataset.fieldKey = "model.reuse";
    const reuseCaption = document.createElement("span");
    reuseCaption.className = "model-label";
    reuseCaption.textContent = "Имя модели (reuse)";
    const reuseInput = document.createElement("input");
    reuseInput.type = "text";
    reuseInput.spellcheck = false;
    reuseInput.placeholder = "Например, Shotgun или IgstrelPack_Item";
    reuseInput.setAttribute("list", "modelReuseDatalist");
    const reuseDatalist = document.createElement("datalist");
    reuseDatalist.id = "modelReuseDatalist";
    let reuseDatalistFilled = false;
    const ensureReuseDatalist = () => {
        if (reuseDatalistFilled) return;
        reuseDatalistFilled = true;
        const fragment = document.createDocumentFragment();
        for (const name of state.modelLists.reuse) {
            const option = document.createElement("option");
            option.value = name;
            fragment.append(option);
        }
        reuseDatalist.append(fragment);
    };
    const reuseHint = document.createElement("span");
    reuseHint.className = "field-hint";
    reuseHint.textContent = "Модель из base game или базы (A-Za-z0-9_). Для reuse нельзя задать текстуру, scale и attachment.";
    reuseControls.append(reuseCaption, reuseInput, reuseDatalist, reuseHint);
    body.append(reuseControls);

    // --- target: StaticModel / WorldStaticModel ---
    const targetControls = document.createElement("div");
    targetControls.className = "model-row";
    targetControls.dataset.fieldKey = "model.target";
    const targetCaption = document.createElement("span");
    targetCaption.className = "model-label";
    targetCaption.textContent = "Привязка модели";
    const bothLabel = document.createElement("label");
    bothLabel.className = "checkbox";
    const bothInput = document.createElement("input");
    bothInput.type = "checkbox";
    bothLabel.append(bothInput, document.createTextNode(" использовать для обоих (StaticModel + WorldStaticModel)"));
    const targetRow = document.createElement("div");
    targetRow.className = "row";
    const targetSelectLabel = document.createElement("span");
    targetSelectLabel.className = "field-hint";
    targetSelectLabel.textContent = "Модель для:";
    const targetSelect = document.createElement("select");
    for (const [value, text] of [
        ["static", "StaticModel"],
        ["world", "WorldStaticModel"],
    ]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = text;
        targetSelect.append(option);
    }
    targetRow.append(targetSelectLabel, targetSelect);
    const targetHint = document.createElement("span");
    targetHint.className = "field-hint";
    targetHint.textContent = "StaticModel — статическая модель предмета, WorldStaticModel — модель предмета на земле/в мире.";
    targetControls.append(targetCaption, bothLabel, targetRow, targetHint);
    body.append(targetControls);

    // --- texture ---
    const textureControls = document.createElement("div");
    textureControls.className = "model-row";
    textureControls.dataset.fieldKey = "model.texture";
    const textureCaption = document.createElement("span");
    textureCaption.className = "model-label";
    textureCaption.textContent = "Текстура (PNG, необязательно)";
    const textureRow = document.createElement("div");
    textureRow.className = "row model-texture-row";
    const textureSelect = document.createElement("select");
    const uploadTextureButton = document.createElement("button");
    uploadTextureButton.type = "button";
    uploadTextureButton.textContent = "Загрузить PNG…";
    const uploadTextureInput = document.createElement("input");
    uploadTextureInput.type = "file";
    uploadTextureInput.accept = ".png,image/png";
    uploadTextureInput.className = "hidden";
    const clearTextureButton = document.createElement("button");
    clearTextureButton.type = "button";
    clearTextureButton.textContent = "Убрать";
    textureRow.append(textureSelect, uploadTextureButton, clearTextureButton, uploadTextureInput);
    const texturePreview = document.createElement("img");
    texturePreview.className = "texture-preview hidden";
    texturePreview.alt = "";
    const textureHint = document.createElement("span");
    textureHint.className = "field-hint";
    textureHint.textContent = "Если не выбрана, берётся PNG, на который ссылается FBX (при наличии в textures/), иначе — материал самой модели.";
    textureControls.append(textureCaption, textureRow, texturePreview, textureHint);
    body.append(textureControls);

    // --- scale ---
    const scaleControls = document.createElement("div");
    scaleControls.className = "model-row";
    scaleControls.dataset.fieldKey = "model.scale";
    const scaleCaption = document.createElement("span");
    scaleCaption.className = "model-label";
    scaleCaption.textContent = "Масштаб (scale)";
    const scaleInput = document.createElement("input");
    scaleInput.type = "number";
    scaleInput.step = "any";
    scaleInput.min = "0";
    scaleInput.placeholder = "например, 0.4";
    const scaleHint = document.createElement("span");
    scaleHint.className = "field-hint";
    scaleHint.textContent = "Пусто — масштаб самой модели/по умолчанию.";
    scaleControls.append(scaleCaption, scaleInput, scaleHint);
    body.append(scaleControls);

    // --- structured attachment editor (shared modules/model-editor) ---
    const attachmentControls = document.createElement("div");
    attachmentControls.className = "model-row";
    attachmentControls.dataset.fieldKey = "model.attachment";
    const attachmentCaption = document.createElement("span");
    attachmentCaption.className = "model-label";
    attachmentCaption.textContent = "Крепления (attachment)";
    const attachmentMount = document.createElement("div");
    const attachmentHint = document.createElement("span");
    attachmentHint.className = "field-hint";
    attachmentHint.textContent = "Поля X/Y/Z синхронизированы с JSON. Невалидный JSON не затирает последние валидные данные.";
    attachmentControls.append(attachmentCaption, attachmentMount, attachmentHint);
    body.append(attachmentControls);

    const modelEditorVM = createModelEditorVM(currentModel());
    let mountedTargetKey = null;

    function destroyAttachmentView() {
        if (activeModelEditorView) {
            activeModelEditorView.destroy();
            activeModelEditorView = null;
        }
        mountedTargetKey = null;
    }

    function syncAttachmentView(model, target) {
        const showHeldSection = target.both || target.target === "static";
        const showWorldSection = target.both || target.target === "world";
        const nextKey = `${showHeldSection}:${showWorldSection}`;
        modelEditorVM.setModel(model);
        if (activeModelEditorView && mountedTargetKey === nextKey) {
            activeModelEditorView.render();
            return;
        }
        destroyAttachmentView();
        mountedTargetKey = nextKey;
        activeModelEditorView = mountModelEditor(attachmentMount, modelEditorVM, {
            keyPrefix: "model",
            showHeldSection,
            showWorldSection,
            showRawJson: true,
            onChange: (nextState) => {
                const targetModel = currentModel();
                if (targetModel === null) return;
                if (nextState.model?.attachment === undefined) {
                    delete targetModel.attachment;
                } else {
                    targetModel.attachment = nextState.model.attachment;
                }
                touch();
            },
        });
    }

    function fillFileOptions(selected) {
        const files = state.modelLists.pack;
        fileSelect.innerHTML = "";
        if (files.length === 0) {
            const empty = document.createElement("option");
            empty.value = "";
            empty.textContent = "— в models/ пока нет FBX —";
            fileSelect.append(empty);
        }
        for (const file of files) {
            const option = document.createElement("option");
            option.value = file;
            option.textContent = file;
            fileSelect.append(option);
        }
        if (selected && !files.includes(selected)) {
            const option = document.createElement("option");
            option.value = selected;
            option.textContent = `(нет в models/) ${selected}`;
            fileSelect.append(option);
        }
        fileSelect.value = selected ?? "";
    }

    function updateFileHint() {
        const model = currentModel();
        const file = model?.file;
        if (typeof file !== "string" || file === "") {
            fileHint.textContent = "FBX не выбран: загрузите файл или выберите из models/.";
            return;
        }
        const names = state.modelLists.modelTextures[file] ?? [];
        if (names.length > 0) {
            fileHint.textContent = `FBX ссылается на текстуру: ${names.join(", ")}. Если PNG лежит в textures/ и текстура ниже не выбрана, она подключится автоматически.`;
        } else {
            fileHint.textContent = "FBX не содержит ссылки на PNG: можно оставить текстуру пустой или выбрать/загрузить PNG ниже.";
        }
    }

    function fillTextureOptions(selected) {
        textureSelect.innerHTML = "";
        const empty = document.createElement("option");
        empty.value = "";
        empty.textContent = "— автоматически (из FBX / без текстуры) —";
        textureSelect.append(empty);
        const files = state.textureLists.pack;
        for (const file of files) {
            const option = document.createElement("option");
            option.value = file;
            option.textContent = file;
            textureSelect.append(option);
        }
        if (selected && !files.includes(selected)) {
            const option = document.createElement("option");
            option.value = selected;
            option.textContent = `(нет в textures/) ${selected}`;
            textureSelect.append(option);
        }
        textureSelect.value = selected ?? "";
    }

    function updateTexturePreview() {
        const model = currentModel();
        const file = model?.texture;
        if (typeof file === "string" && file !== "") {
            texturePreview.src = `/api/icon?file=${encodeURIComponent(file)}`;
            texturePreview.classList.remove("hidden");
            clearTextureButton.disabled = false;
        } else {
            texturePreview.removeAttribute("src");
            texturePreview.classList.add("hidden");
            clearTextureButton.disabled = true;
        }
    }

    function refreshControls() {
        const model = currentModel();
        enableInput.checked = model !== null;
        body.classList.toggle("hidden", model === null);
        if (model === null) {
            return;
        }
        syncMissingFile();
        const mode = modelModeForUi(model);
        modeSelect.value = mode;
        fileControls.classList.toggle("hidden", mode !== "file");
        reuseControls.classList.toggle("hidden", mode !== "reuse");
        textureControls.classList.toggle("hidden", mode !== "file");
        scaleControls.classList.toggle("hidden", mode !== "file");
        attachmentControls.classList.toggle("hidden", mode !== "file");
        const target = modelTargetForUi(model);
        bothInput.checked = target.both;
        targetSelect.value = target.target;
        targetSelect.disabled = target.both;
        if (mode === "file") {
            fillFileOptions(model.file ?? "");
            updateFileHint();
            fillTextureOptions(model.texture ?? "");
            scaleInput.value = model.scale === undefined ? "" : String(model.scale);
            syncAttachmentView(model, target);
        } else {
            destroyAttachmentView();
            ensureReuseDatalist();
            reuseInput.value = model.reuse ?? "";
        }
        updateTexturePreview();
    }

    enableInput.addEventListener("change", () => {
        showUploadError(null);
        if (enableInput.checked) {
            item.model = { target: "both", file: state.modelLists.pack[0] ?? "" };
        } else {
            delete item.model;
        }
        refreshControls();
        touch();
    });

    modeSelect.addEventListener("change", () => {
        const model = currentModel();
        if (model === null) return;
        showUploadError(null);
        if (modeSelect.value === "reuse") {
            delete model.file;
            delete model.texture;
            delete model.scale;
            delete model.attachment;
            if (typeof model.reuse !== "string" || model.reuse === "") {
                model.reuse = state.modelLists.reuse[0] ?? "Shotgun";
            }
        } else {
            delete model.reuse;
            if (typeof model.file !== "string") {
                model.file = state.modelLists.pack[0] ?? "";
            }
        }
        destroyAttachmentView();
        refreshControls();
        touch();
    });

    fileSelect.addEventListener("change", () => {
        const model = currentModel();
        if (model === null) return;
        model.file = fileSelect.value;
        updateFileHint();
        touch();
    });

    uploadModelButton.addEventListener("click", () => {
        uploadModelInput.value = "";
        uploadModelInput.click();
    });
    uploadModelInput.addEventListener("change", async () => {
        const file = uploadModelInput.files?.[0];
        if (!file) return;
        showUploadError(null);
        uploadModelButton.disabled = true;
        uploadModelButton.textContent = "Загрузка…";
        try {
            const result = await importAssetFile("model", file);
            await refreshModelLists();
            const model = currentModel();
            if (model !== null) {
                model.file = result.file;
            }
            touch();
            renderEditor();
        } catch (error) {
            uploadModelButton.disabled = false;
            uploadModelButton.textContent = "Загрузить FBX…";
            showUploadError(`Не удалось загрузить FBX: ${error.message}`);
        }
    });

    reuseInput.addEventListener("input", () => {
        const model = currentModel();
        if (model === null) return;
        model.reuse = reuseInput.value.trim();
        touch();
    });

    bothInput.addEventListener("change", () => {
        const model = currentModel();
        if (model === null) return;
        model.target = bothInput.checked ? "both" : targetSelect.value;
        targetSelect.disabled = bothInput.checked;
        if (modelModeForUi(model) === "file") {
            syncAttachmentView(model, modelTargetForUi(model));
        }
        touch();
    });
    targetSelect.addEventListener("change", () => {
        const model = currentModel();
        if (model === null) return;
        if (!bothInput.checked) {
            model.target = targetSelect.value;
            if (modelModeForUi(model) === "file") {
                syncAttachmentView(model, modelTargetForUi(model));
            }
        }
        touch();
    });

    textureSelect.addEventListener("change", () => {
        const model = currentModel();
        if (model === null) return;
        if (textureSelect.value === "") {
            delete model.texture;
        } else {
            model.texture = textureSelect.value;
        }
        updateTexturePreview();
        touch();
    });
    clearTextureButton.addEventListener("click", () => {
        const model = currentModel();
        if (model === null) return;
        delete model.texture;
        fillTextureOptions("");
        updateTexturePreview();
        touch();
    });
    uploadTextureButton.addEventListener("click", () => {
        uploadTextureInput.value = "";
        uploadTextureInput.click();
    });
    uploadTextureInput.addEventListener("change", async () => {
        const file = uploadTextureInput.files?.[0];
        if (!file) return;
        showUploadError(null);
        uploadTextureButton.disabled = true;
        uploadTextureButton.textContent = "Загрузка…";
        try {
            const result = await importAssetFile("texture", file);
            await refreshModelLists();
            const model = currentModel();
            if (model !== null) {
                model.texture = result.file;
            }
            touch();
            renderEditor();
        } catch (error) {
            uploadTextureButton.disabled = false;
            uploadTextureButton.textContent = "Загрузить PNG…";
            showUploadError(`Не удалось загрузить PNG: ${error.message}`);
        }
    });

    scaleInput.addEventListener("input", () => {
        const model = currentModel();
        if (model === null) return;
        const text = scaleInput.value.trim();
        if (text === "") {
            delete model.scale;
        } else {
            const value = Number(text);
            model.scale = Number.isFinite(value) ? value : text;
        }
        touch();
    });

    refreshControls();
    container.append(group);
}

/* ------------------------------ list / render ------------------------------ */

function issueCountForItem(index) {
    if (!state.validation?.issues) {
        return 0;
    }
    return state.validation.issues.filter((issue) => {
        if (issue.severity !== "error") return false;
        const parsed = parseIssuePath(issue.path);
        return parsed && parsed.scope === "item" && parsed.index === index;
    }).length;
}

const PACK_PANEL_STORAGE_KEY = "igstrel-pack.packPanelOpen";

function storedPackPanelOpen() {
    try {
        return window.localStorage?.getItem(PACK_PANEL_STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

function applyPackPanelOpen(open, { remember = false } = {}) {
    $("packFields").classList.toggle("hidden", !open);
    const button = $("btnPackPanel");
    button.setAttribute("aria-expanded", open ? "true" : "false");
    button.title = open ? "Свернуть блок «Пак»" : "Развернуть блок «Пак»";
    $("packCaret").textContent = open ? "▾" : "▸";
    if (remember) {
        try {
            window.localStorage?.setItem(PACK_PANEL_STORAGE_KEY, open ? "1" : "0");
        } catch {
            // localStorage может быть недоступен — сворачивание всё равно работает
        }
    }
}

function renderPackPanel() {
    const pack = state.pack?.pack ?? {};
    $("packFile").textContent = state.packFile ?? "";
    $("packId").value = pack.id ?? "";
    $("packSummary").textContent = pack.id ?? "";
    // ID of an existing project is fixed: changing it would orphan the folder,
    // prefix IDs and the generated module.
    $("packId").readOnly = true;
    $("packId").title = "ID проекта задаётся при создании и не меняется";
    $("packNameRu").value = pack.name?.ru ?? "";
    $("packNameEn").value = pack.name?.en ?? "";
    $("packDescRu").value = pack.description?.ru ?? "";
    $("packDescEn").value = pack.description?.en ?? "";
    $("packAuthor").value = pack.author ?? "";
    $("packVersion").value = pack.version ?? "";
    packTranslation?.name.reset();
    packTranslation?.description.reset();
    renderPrefixesPanel();
}

function renderPrefixesPanel() {
    const box = $("prefixesBox");
    const fields = $("prefixesFields");
    if (!box || !fields) return;
    fields.innerHTML = "";
    if (!hasPrefixes(state.pack)) {
        const note = document.createElement("span");
        note.className = "field-hint";
        note.textContent = "В этом паке префиксы ID не используются (старый формат).";
        fields.append(note);
        return;
    }
    const map = prefixMapForPack(state.pack);
    for (const type of state.describe?.types ?? []) {
        const label = document.createElement("label");
        label.textContent = `${type.title} (${type.id})`;
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.value = map[type.id] ?? "";
        input.dataset.prefixType = type.id;
        input.addEventListener("input", () => {
            const value = input.value.trim();
            input.classList.toggle("invalid", value !== "" && !/^[A-Za-z0-9]+$/.test(value));
            if (value === "" || !/^[A-Za-z0-9]+$/.test(value)) {
                return;
            }
            if (!state.pack.pack.prefixes || typeof state.pack.pack.prefixes !== "object") {
                state.pack.pack.prefixes = {};
            }
            state.pack.pack.prefixes[type.id] = value;
            changed();
            renderEditor();
        });
        label.append(input);
        fields.append(label);
    }
}

function renderProjectSelect() {
    const select = $("projectSelect");
    if (!select) return;
    select.innerHTML = "";
    const addGroup = (label, entries) => {
        if (!entries || entries.length === 0) return;
        const group = document.createElement("optgroup");
        group.label = label;
        for (const entry of entries) {
            const option = document.createElement("option");
            option.value = `${entry.group}:${entry.packFile}`;
            option.textContent = `${entry.id}${entry.name?.ru ? ` — ${entry.name.ru}` : ""}${entry.active ? "  (открыт)" : ""}`;
            option.dataset.packFile = entry.packFile;
            option.dataset.group = entry.group;
            if (entry.active) option.selected = true;
            group.append(option);
        }
        select.append(group);
    };
    const listing = state.projects ?? { projects: [], examples: [], other: [] };
    addGroup("Проекты", listing.projects);
    addGroup("Примеры", listing.examples);
    addGroup("Другое", listing.other);
    if (select.options.length === 0) {
        const empty = document.createElement("option");
        empty.value = "";
        empty.textContent = "— нет проектов —";
        select.append(empty);
    }
}

async function refreshProjects() {
    try {
        const payload = await api("GET", "/api/projects");
        state.projects = {
            projects: payload.projects ?? [],
            examples: payload.examples ?? [],
            other: payload.other ?? [],
        };
        renderProjectSelect();
    } catch {
        // keep current list
    }
}

function bindPackPanel() {
    const bind = (id, handler) => {
        $(id).addEventListener("input", () => {
            if (!state.pack?.pack) return;
            if (id === "packId") return;
            handler($(id).value);
            changed();
        });
    };
    bind("packNameRu", (value) => { ensureLocalized(state.pack.pack, "name").ru = value; });
    bind("packNameEn", (value) => { ensureLocalized(state.pack.pack, "name").en = value; });
    bind("packDescRu", (value) => {
        if (value === "" && state.pack.pack.description === undefined) return;
        ensureLocalized(state.pack.pack, "description").ru = value;
    });
    bind("packDescEn", (value) => {
        if (value === "" && state.pack.pack.description === undefined) return;
        ensureLocalized(state.pack.pack, "description").en = value;
    });
    packTranslation = {
        name: attachTranslationPair({
            controls: { ru: $("packNameRu"), en: $("packNameEn") },
            hosts: { ru: $("packNameRuSuggestion"), en: $("packNameEnSuggestion") },
            buttons: { ru: $("packNameRuTranslate"), en: $("packNameEnTranslate") },
            onApplied: (language, text) => {
                if (!state.pack?.pack) return;
                ensureLocalized(state.pack.pack, "name")[language] = text;
                changed();
            },
        }),
        description: attachTranslationPair({
            controls: { ru: $("packDescRu"), en: $("packDescEn") },
            hosts: { ru: $("packDescRuSuggestion"), en: $("packDescEnSuggestion") },
            buttons: { ru: $("packDescRuTranslate"), en: $("packDescEnTranslate") },
            onApplied: (language, text) => {
                if (!state.pack?.pack) return;
                ensureLocalized(state.pack.pack, "description")[language] = text;
                changed();
            },
        }),
    };
    bind("packAuthor", (value) => {
        if (value === "") delete state.pack.pack.author;
        else state.pack.pack.author = value;
    });
    bind("packVersion", (value) => {
        if (value === "") delete state.pack.pack.version;
        else state.pack.pack.version = value;
    });
    $("btnPackPanel").addEventListener("click", () => {
        const collapsed = $("packFields").classList.contains("hidden");
        applyPackPanelOpen(collapsed, { remember: true });
    });
    applyPackPanelOpen(storedPackPanelOpen());
    $("btnPrefixes").addEventListener("click", () => {
        $("prefixesBox").classList.toggle("hidden");
    });
}

function renderTypeFilter() {
    const select = $("itemTypeFilter");
    const previous = select.value;
    select.innerHTML = "";
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "Все типы";
    select.append(all);
    for (const type of state.describe?.types ?? []) {
        const option = document.createElement("option");
        option.value = type.id;
        option.textContent = type.title;
        select.append(option);
    }
    select.value = [...select.options].some((option) => option.value === previous) ? previous : "";

    const addSelect = $("newItemType");
    const previousAdd = addSelect.value;
    addSelect.innerHTML = "";
    for (const type of state.describe?.types ?? []) {
        const option = document.createElement("option");
        option.value = type.id;
        option.textContent = `${type.id} — ${type.title}`;
        addSelect.append(option);
    }
    if ([...addSelect.options].some((option) => option.value === previousAdd)) {
        addSelect.value = previousAdd;
    }
}

function expandFolderPath(folderPath) {
    let current = typeof folderPath === "string" ? folderPath : "";
    while (current !== "") {
        state.collapsedFolders.delete(current);
        state.filterCollapsedFolders.delete(current);
        current = folderParent(current);
    }
}

function filterActiveNow() {
    return $("itemSearch").value.trim() !== "" || $("itemTypeFilter").value !== "";
}

function toggleFolderTree(folderPath) {
    const store = filterActiveNow() ? state.filterCollapsedFolders : state.collapsedFolders;
    if (store.has(folderPath)) {
        store.delete(folderPath);
    } else {
        store.add(folderPath);
    }
    renderItemList();
}

function treeActionButton(text, title, action, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tree-action";
    button.textContent = text;
    button.title = title;
    button.dataset.folderAction = action;
    button.addEventListener("click", (event) => {
        event?.stopPropagation?.();
        handler(event);
    });
    return button;
}

function declaredFoldersNow() {
    return Array.isArray(state.pack?.folders) ? state.pack.folders : [];
}

function setDraggingUi(active) {
    $("itemList").classList.toggle("dragging-item", active);
    $("rootDropHint").classList.toggle("hidden", !active);
}

function clearDropHighlight() {
    folderTree.clearDropHighlight();
}

function setDropHighlight(element) {
    folderTree.setDropHighlight(element);
}

function clearDragState() {
    folderTree.clearDrag(setDraggingUi);
}

function canDropDraggedItem(targetFolder) {
    const index = folderTree.getDraggedItemIndex();
    if (index < 0) return false;
    const item = state.pack?.items?.[index];
    if (!item) return false;
    if (targetFolder !== "" && !declaredFoldersNow().includes(targetFolder)) return false;
    const current = typeof item.folder === "string" ? item.folder : "";
    return current !== targetFolder;
}

function moveItemByDrop(index, targetFolder) {
    const item = state.pack?.items?.[index];
    if (!item) return false;
    const result = moveItemToFolder(item, targetFolder, declaredFoldersNow());
    if (result.error || !result.moved) return false;
    if (targetFolder !== "") {
        expandFolderPath(targetFolder);
    }
    changed();
    renderItemList();
    if (state.selectedIndex === index) {
        renderEditor();
    }
    return true;
}

/**
 * Makes an element a drop target for the dragged item. resolveFolder returns the target
 * folder path, "" for the project root, or null when the element cannot accept the drop.
 */
function bindDropTarget(element, resolveFolder) {
    const targetFolder = () => (typeof resolveFolder === "function" ? resolveFolder() : resolveFolder);
    element.addEventListener("dragover", (event) => {
        event.stopPropagation?.();
        const target = targetFolder();
        if (target === null || !canDropDraggedItem(target)) {
            folderTree.clearHighlightIf(element);
            return;
        }
        event.preventDefault?.();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = "move";
        }
        setDropHighlight(element);
    });
    element.addEventListener("dragleave", (event) => {
        event.stopPropagation?.();
        const related = event.relatedTarget;
        if (related && typeof element.contains === "function" && element.contains(related)) {
            return;
        }
        folderTree.clearHighlightIf(element);
    });
    element.addEventListener("drop", (event) => {
        event.stopPropagation?.();
        event.preventDefault?.();
        const target = targetFolder();
        const index = folderTree.getDraggedItemIndex();
        clearDropHighlight();
        if (target === null || index < 0 || !canDropDraggedItem(target)) {
            return;
        }
        folderTree.endDrag();
        setDraggingUi(false);
        moveItemByDrop(index, target);
    });
}

/** Makes an item row draggable and a drop target for the folder the item currently lives in. */
function bindItemDrag(li, index) {
    if (declaredFoldersNow().length === 0) return;
    li.setAttribute("draggable", "true");
    li.title = "Перетащите деталь в папку, на другую деталь или вниз списка, чтобы переместить";
    li.addEventListener("dragstart", (event) => {
        folderTree.startDrag(index);
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData?.("text/plain", String(index));
        }
        li.classList.add("dragging");
        setDraggingUi(true);
    });
    li.addEventListener("dragend", () => {
        li.classList.remove("dragging");
        clearDragState();
    });
    bindDropTarget(li, () => declaredItemFolder(state.pack?.items?.[index], declaredFoldersNow()));
}

function createTreeItemLi(index, item) {
    const li = document.createElement("li");
    li.className = "tree-item";
    li.dataset.itemIndex = String(index);
    if (index === state.selectedIndex) li.classList.add("selected");
    const top = document.createElement("div");
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = item.type ?? "?";
    top.append(tag);
    const idSpan = document.createElement("span");
    idSpan.className = "item-id";
    idSpan.textContent = item.id || "(без id)";
    top.append(idSpan);
    const errors = issueCountForItem(index);
    if (errors > 0) {
        const badge = document.createElement("span");
        badge.className = "tag";
        badge.style.background = "#fee2e2";
        badge.style.color = "#b91c1c";
        badge.textContent = `! ${errors}`;
        top.append(badge);
    }
    const name = document.createElement("div");
    name.className = "item-sub";
    name.textContent = item.name?.ru || item.name?.en || "—";
    li.append(top, name);
    li.addEventListener("click", () => selectItem(index));
    bindItemDrag(li, index);
    return li;
}

function buildFolderView(node, filter) {
    const items = filter.filtering
        ? node.items.filter((entry) => filter.matchesItem(entry.item))
        : node.items.slice();
    const children = [];
    for (const child of node.folders) {
        const view = buildFolderView(child, filter);
        if (view) children.push(view);
    }
    const folderNameMatches = filter.filtering && filter.query !== "" && !filter.typeFilter
        && node.path.toLowerCase().includes(filter.query);
    if (filter.filtering && items.length === 0 && children.length === 0 && !folderNameMatches) {
        return null;
    }
    return {
        node,
        items,
        children,
        open: filter.filtering
            ? !state.filterCollapsedFolders.has(node.path)
            : !state.collapsedFolders.has(node.path),
        count: items.length + children.reduce((sum, child) => sum + child.count, 0),
    };
}

function renderFolderLi(view) {
    const node = view.node;
    const li = document.createElement("li");
    li.className = node.declared ? "tree-folder" : "tree-folder undeclared";
    li.dataset.folderPath = node.path;
    const row = document.createElement("div");
    row.className = "tree-folder-row";
    row.addEventListener("click", (event) => {
        if (event?.target?.closest?.(".tree-folder-actions")) return;
        toggleFolderTree(node.path);
    });

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "tree-toggle";
    toggle.dataset.folderToggle = node.path;
    toggle.textContent = view.open ? "▾" : "▸";
    toggle.title = view.open ? "Свернуть папку" : "Развернуть папку";
    toggle.setAttribute("aria-expanded", view.open ? "true" : "false");
    toggle.addEventListener("click", (event) => {
        event?.stopPropagation?.();
        toggleFolderTree(node.path);
    });
    row.append(toggle);

    const label = document.createElement("span");
    label.className = "tree-folder-name";
    label.textContent = node.name;
    label.title = node.path;
    label.addEventListener("click", (event) => {
        event?.stopPropagation?.();
        toggleFolderTree(node.path);
    });
    row.append(label);

    const count = document.createElement("span");
    count.className = "tree-folder-count muted";
    count.textContent = String(view.count);
    count.title = "Деталей в папке с вложенными";
    row.append(count);

    if (node.declared) {
        const actions = document.createElement("span");
        actions.className = "tree-folder-actions";
        actions.append(
            treeActionButton("＋", "Добавить подпапку", "add",
                () => openFolderDialog({ mode: "add", parent: node.path })),
            treeActionButton("✎", "Переименовать папку", "rename",
                () => openFolderDialog({ mode: "rename", folder: node.path })),
            treeActionButton("×", "Удалить папку", "delete", () => deleteFolderByPath(node.path)),
        );
        row.append(actions);
    } else {
        const warn = document.createElement("span");
        warn.className = "tree-folder-warn";
        warn.textContent = "нет в folders";
        warn.title = "Папка указана у детали, но отсутствует в списке folders";
        row.append(warn);
    }
    li.append(row);
    if (node.declared) {
        bindDropTarget(li, node.path);
    }

    if (view.open) {
        const children = document.createElement("ul");
        children.className = "tree-children";
        for (const child of view.children) {
            children.append(renderFolderLi(child));
        }
        for (const entry of view.items) {
            children.append(createTreeItemLi(entry.index, entry.item));
        }
        li.append(children);
    }
    return li;
}

function renderItemList() {
    clearDragState();
    const list = $("itemList");
    const query = $("itemSearch").value.trim().toLowerCase();
    const typeFilter = $("itemTypeFilter").value;
    list.innerHTML = "";
    const items = state.pack?.items ?? [];
    $("itemsCount").textContent = `(${items.length})`;
    const filter = {
        query,
        typeFilter,
        filtering: query !== "" || typeFilter !== "",
        matchesItem(item) {
            if (!item) return false;
            if (typeFilter && item.type !== typeFilter) return false;
            if (query === "") return true;
            const haystack = `${item.id ?? ""} ${item.name?.ru ?? ""} ${item.name?.en ?? ""} ${item.type ?? ""}`.toLowerCase();
            return haystack.includes(query);
        },
    };
    if (!state.pack) {
        return;
    }
    if (!filter.filtering || !state.filterWasActive) {
        state.filterCollapsedFolders.clear();
    }
    state.filterWasActive = filter.filtering;
    const tree = buildProjectTree(state.pack);
    for (const root of tree.roots) {
        const view = buildFolderView(root, filter);
        if (view) list.append(renderFolderLi(view));
    }
    for (const entry of tree.rootItems) {
        if (filter.filtering && !filter.matchesItem(entry.item)) continue;
        list.append(createTreeItemLi(entry.index, entry.item));
    }
}

const SECTION_META = {
    basic: { title: "Основное" },
    model: { title: "3D-модель" },
    calibers: { title: "Калибры" },
    slots: { title: "Слоты" },
    rules: { title: "Правила" },
    modifiers: { title: "Модификаторы" },
    branches: { title: "Ветки" },
    grants: { title: "Разрешения" },
    loot: { title: "Лут" },
    ammoEffects: { title: "Эффекты патрона" },
    params: { title: "Параметры" },
};

const SPECIAL_KINDS = new Set(["stringList", "refList", "slotCounts", "bodyRules", "modifiers", "checkList", "grants", "loot"]);
// `select` with dynamicOptions and plain `checkList` (options inline, no
// optionsKey) are special widgets rendered through renderSpecialField too.
const SPECIAL_FIELD_TO_SECTION = {
    calibers: "calibers",
    slots: "slots",
    rules: "rules",
    modifiers: "modifiers",
    branches: "branches",
    grants: "grants",
    extends: "ammoEffects",
    effects: "ammoEffects",
};

function sectionKeyForPath(fieldPath) {
    if (fieldPath === "model" || fieldPath.startsWith("model.")) {
        return "model";
    }
    if (fieldPath === "loot" || fieldPath.startsWith("loot.") || fieldPath.startsWith("loot[")) {
        return "loot";
    }
    if (fieldPath.startsWith("params.")) {
        const rest = fieldPath.slice("params.".length);
        const root = rest.split(".")[0];
        if (SPECIAL_FIELD_TO_SECTION[root]) {
            return SPECIAL_FIELD_TO_SECTION[root];
        }
        // `caliberId` on a magazine/mod is edited in the "Калибры" section (dropdown).
        if (root === "caliberId") {
            return "calibers";
        }
        return "params";
    }
    return "basic";
}

function sectionKeyForField(fieldKey) {
    return sectionKeyForPath(fieldKey);
}

function sectionOpen(sectionKey, defaultOpen) {
    if (Object.hasOwn(state.openSections, sectionKey)) {
        return state.openSections[sectionKey];
    }
    return defaultOpen;
}

function sectionSummaryText(sectionKey, item, info) {
    const params = item.params ?? {};
    if (sectionKey === "model") {
        return modelSummary(item.model);
    }
    if (sectionKey === "calibers") {
        const pieces = [];
        if (item.params?.caliberId) {
            pieces.push(item.params.caliberId);
        }
        const list = Array.isArray(params.calibers) ? params.calibers : [];
        if (list.length > 0) {
            pieces.push(`${list.length}`);
        }
        return pieces.join(" · ") || "0";
    }
    if (sectionKey === "slots") {
        const summary = slotsSummary(params.slots, state.describe?.base?.slotTypes ?? []);
        return summary || "0";
    }
    if (sectionKey === "rules") {
        const rules = normalizeRules(params.rules);
        const modes = rules.fireModes.join("/");
        const extras = [
            rules.allowLoadedMagSwap ? "смена магазина" : null,
            rules.batteryHotSwap ? "hot-swap АКБ" : null,
        ].filter(Boolean);
        return [`режимы ${modes}`, ...extras].join(", ");
    }
    if (sectionKey === "modifiers") {
        const count = Object.keys(params.modifiers ?? {}).length;
        return count > 0 ? `включено ${count}` : "0";
    }
    if (sectionKey === "branches") {
        const branches = effectiveBranches(params.branches, Object.keys(state.describe?.base?.branches ?? {}));
        return `${branches.list.length}/${branches.list.length === 0 ? 0 : Object.keys(state.describe?.base?.branches ?? {}).length}`;
    }
    if (sectionKey === "grants") {
        const count = Object.keys(params.grants ?? {}).length;
        return count > 0 ? `включено ${count}` : "0";
    }
    if (sectionKey === "loot") {
        return lootSummary(item.loot);
    }
    if (sectionKey === "ammoEffects") {
        return ammoEffectsSummary(params);
    }
    return "";
}

function sectionErrorCount(sectionKey, item, index) {
    if (!state.validation?.issues) {
        return 0;
    }
    let count = 0;
    for (const issue of state.validation.issues) {
        if (issue.severity !== "error") continue;
        const parsed = parseIssuePath(issue.path);
        if (!parsed) continue;
        const path = parsed.rest ?? "";
        if (parsed.scope !== "item" || parsed.index !== index) continue;
        if (sectionKey === "loot") {
            if (path === "loot" || path.startsWith("loot.") || path.startsWith("loot[")) {
                count += 1;
            }
            continue;
        }
        if (sectionKey === "model") {
            if (path === "model" || path.startsWith("model.")) {
                count += 1;
            }
            continue;
        }
        if (sectionKey === "ammoEffects") {
            if (path === "params.extends" || path === "params.effects" || path.startsWith("params.effects.")) {
                count += 1;
            }
            continue;
        }
        if (path.startsWith(`params.${sectionKey}`) || path === `params.${sectionKey}`) {
            count += 1;
        } else if (sectionKey === "calibers" && (path === "params.caliberId" || path.startsWith("params.caliberId."))) {
            count += 1;
        }
    }
    return count;
}

function createSectionContainer(sectionKey, defaultOpen, { item = null, index = -1, summaryText = "" } = {}) {
    const errors = item ? sectionErrorCount(sectionKey, item, index) : 0;
    const { details, body } = createSection({
        sectionKey,
        title: SECTION_META[sectionKey]?.title ?? sectionKey,
        open: sectionOpen(sectionKey, defaultOpen),
        summaryText,
        errorCount: errors,
        onToggle: (open) => {
            state.openSections[sectionKey] = open;
        },
    });
    return { details, body };
}

function renderSpecialField(container, key, value, path, descriptor, onChange, fieldKey) {
    switch (descriptor.kind) {
        case "loot":
            renderLootField(container, { key, value, path, descriptor, onChange, fieldKey });
            break;
        case "refList":
            renderRefListField(container, { key, value, path, descriptor, onChange, fieldKey });
            break;
        case "select":
            renderSelectField(container, { key, value, path, descriptor, onChange, fieldKey });
            break;
        case "checkListFlat":
            renderCheckListField(container, { key, value, path, descriptor, onChange, fieldKey });
            break;
        case "stringList": {
            const desc = { ...descriptor };
            if (descriptor.suggestions === "calibers") {
                const packCalibers = (state.pack?.items ?? [])
                    .filter((item) => item?.type === "caliber" && typeof item.id === "string" && item.id !== "")
                    .map((item) => item.id);
                const baseCalibers = state.describe?.calibers ?? [];
                desc.suggestionsData = [...new Set([...baseCalibers, ...packCalibers])];
            }
            renderStringListField(container, { key, value, path, descriptor: desc, onChange });
            break;
        }
        case "slotCounts":
            renderSlotCountsField(container, { key, value, path, descriptor, onChange });
            break;
        case "bodyRules":
            renderBodyRulesField(container, { key, value, path, descriptor, onChange });
            break;
        case "modifiers":
            renderModifiersField(container, { key, value, path, descriptor, onChange });
            break;
        case "checkList":
            renderCheckListField(container, { key, value, path, descriptor, onChange });
            break;
        case "grants":
            renderGrantsField(container, { key, value, path, descriptor, onChange, fieldKey });
            break;
        default:
            return false;
    }
    return true;
}

function renderEditor() {
    editorRenderSeq += 1;
    for (const pair of localizedTranslationPairs) pair.dispose();
    localizedTranslationPairs = [];
    if (activeModelEditorView) {
        activeModelEditorView.destroy();
        activeModelEditorView = null;
    }
    const items = state.pack?.items ?? [];
    const item = items[state.selectedIndex];
    syncWeaponBuilderPackEditing();
    $("noSelection").classList.toggle("hidden", item !== undefined);
    $("itemEditor").classList.toggle("hidden", item === undefined);
    if (!item) {
        return;
    }
    const index = state.selectedIndex;
    const info = typeInfo(item.type);
    $("editorTitle").textContent = `${info?.title ?? item.type} · ${item.id || "(без id)"}`;
    const form = $("itemForm");
    preserveUiState(form, () => {
    form.innerHTML = "";
    form.className = "form-sections";
    if (!item.params || typeof item.params !== "object" || Array.isArray(item.params)) {
        item.params = {};
    }

    const basic = createSectionContainer("basic", true, { summaryText: info?.title ?? "" });
    form.append(basic.details);
    renderBasicSection(basic.body, item, info, index);

    const sections = new Map();
    const getSection = (sectionKey, defaultOpen) => {
        if (!sections.has(sectionKey)) {
            const summary = sectionSummaryText(sectionKey, item, info);
            const created = createSectionContainer(sectionKey, defaultOpen, { item, index, summaryText: summary });
            sections.set(sectionKey, created);
            form.append(created.details);
        }
        return sections.get(sectionKey).body;
    };
    const updateSummary = (sectionKey) => {
        const created = sections.get(sectionKey);
        if (!created) return;
        setSectionSummary(created.details, sectionSummaryText(sectionKey, item, info));
    };
    const defaultOpenBySection = {
        model: Boolean(item.model),
        calibers: true,
        slots: true,
        rules: false,
        modifiers: false,
        branches: false,
        grants: false,
        loot: false,
        ammoEffects: true,
        params: true,
    };

    if (info.topFields.includes("model")) {
        const modelBody = getSection("model", defaultOpenBySection.model);
        renderModelEditor(modelBody, item, {
            onChanged: () => updateSummary("model"),
        });
    }

    if (item.type === "ammoType") {
        const effectsBody = getSection("ammoEffects", defaultOpenBySection.ammoEffects);
        renderAmmoEffectsField(effectsBody, {
            path: "params.effects",
            fieldKey: "params.effects",
            descriptor: info.fields?.["params.effects"],
            onEffectsChange: (next) => {
                if (next === undefined) delete item.params.effects;
                else item.params.effects = next;
                updateSummary("ammoEffects");
                changed();
            },
            onExtendsChange: (next) => {
                if (next === undefined) delete item.params.extends;
                else item.params.extends = next;
                updateSummary("ammoEffects");
                changed();
            },
        });
    }

    if (info.topFields.includes("loot")) {
        const lootBody = getSection("loot", defaultOpenBySection.loot);
        const updateLootSummary = () => updateSummary("loot");
        renderLootField(lootBody, {
            key: "loot",
            value: item.loot,
            path: "loot",
            descriptor: { label: "Лут по контейнерам" },
            fieldKey: "loot",
            onChange: (next) => {
                if (next === undefined) delete item.loot;
                else item.loot = next;
                updateLootSummary();
                changed();
            },
        });
    }

    for (const [fullKey, descriptor] of Object.entries(info.fields ?? {})) {
        if (descriptor.hidden === true) {
            continue;
        }
        const key = fullKey.startsWith("params.") ? fullKey.slice("params.".length) : fullKey;
        const path = `params.${key}`;
        const sectionKey = sectionKeyForField(path, info);
        const body = getSection(sectionKey, defaultOpenBySection[sectionKey] ?? true);
        const wrapper = document.createElement("div");
        wrapper.className = "span2";
        const setValue = (next) => {
            if (next === undefined) delete item.params[key];
            else item.params[key] = next;
            updateSummary(sectionKey);
            changed();
        };
        if (SPECIAL_KINDS.has(descriptor.kind)
            || (descriptor.kind === "select" && typeof descriptor.dynamicOptions === "string")
            || (descriptor.kind === "checkList" && descriptor.options !== undefined && descriptor.optionsKey === undefined)) {
            renderSpecialField(body, key, item.params[key], path, descriptor, setValue, path);
            continue;
        }
        const isJsonLike = isComplexValue(item.params[key]) || descriptor.kind === "json";
        if (isJsonLike) {
            wrapper.className = "span2 localized-group";
            const caption = document.createElement("span");
            caption.className = "group-caption";
            caption.textContent = descriptor?.label || key;
            if (descriptor?.hint) {
                const hint = document.createElement("span");
                hint.className = "field-hint";
                hint.textContent = descriptor.hint;
                caption.append(" ", hint);
            }
            wrapper.append(caption);
        }
        renderValueField(wrapper, {
            key,
            value: item.params[key],
            path,
            descriptor,
            onChange: setValue,
            onChangeLive: () => changed(),
        });
        body.append(wrapper);
    }

    // Unknown fields are preserved and shown for transparency.
    const allowed = new Set(info.topFields);
    const paramsKeys = new Set(Object.keys(info.fields ?? {}).map((full) => full.replace(/^params\./, "")));
    const unknownTop = Object.keys(item).filter((key) => key !== "params" && !allowed.has(key));
    const unknownParams = Object.keys(item.params).filter((key) => !paramsKeys.has(key));
    const extra = $("extraFields");
    if (unknownTop.length > 0 || unknownParams.length > 0) {
        extra.classList.remove("hidden");
        $("extraFieldsText").textContent = JSON.stringify(
            {
                ...Object.fromEntries(unknownTop.map((key) => [key, item[key]])),
                ...(unknownParams.length > 0
                    ? { params: Object.fromEntries(unknownParams.map((key) => [key, item.params[key]])) }
                    : {}),
            }, null, 2);
    } else {
        extra.classList.add("hidden");
    }
    applyIssuesToFields();
    });
}

function applyIssuesToFields() {
    const selection = state.selectedIndex;
    document.querySelectorAll("[data-field-key]").forEach((node) => {
        node.querySelectorAll("input, textarea, select").forEach((input) => {
            input.classList.remove("invalid");
            input.title = "";
        });
    });
    if (!state.validation?.issues) {
        return;
    }
    const markSectionFor = (fieldKey) => {
        const sectionKey = sectionKeyForField(fieldKey);
        const details = document.querySelector(`#itemForm details[data-section="${CSS.escape(sectionKey)}"]`);
        if (details) {
            const summary = details.querySelector("summary");
            if (summary) {
                summary.classList.add("has-error");
            }
        }
    };
    for (const issue of state.validation.issues) {
        if (issue.severity !== "error") continue;
        const parsed = parseIssuePath(issue.path);
        if (!parsed) continue;
        if (parsed.scope === "pack") {
            const map = { id: "packId", "name.ru": "packNameRu", "name.en": "packNameEn" };
            const id = map[parsed.rest];
            if (id) {
                const node = $(id);
                node.classList.add("invalid");
                node.title = issue.message;
            }
            continue;
        }
        if (parsed.scope !== "item" || parsed.index !== selection || !parsed.rest) continue;
        const fieldKey = fieldKeyFromRest(parsed.rest);
        if (!fieldKey) continue;
        let control = document.querySelector(`#itemForm [data-field-key="${CSS.escape(fieldKey)}"]`);
        if (!control) {
            // For nested model paths (model.file, model.texture, ...) mark the
            // exact nested row rather than every control in the whole section.
            const rootKey = fieldKey.split(".")[0];
            if (rootKey === "model") {
                control = document.querySelector(`#itemForm .model-row[data-field-key="${CSS.escape(fieldKey)}"]`)
                    ?? document.querySelector(`#itemForm .model-editor[data-field-key="model"]`);
            }
        }
        if (!control) {
            // Field not rendered (e.g. nested path): mark closest known prefix.
            const rootKey = fieldKey.split(".")[0];
            control = document.querySelector(`#itemForm [data-field-key="${CSS.escape(rootKey)}"]`);
        }
        if (control) {
            markSectionFor(control.dataset.fieldKey || fieldKey);
            control.querySelectorAll("input, textarea, select").forEach((input) => {
                input.classList.add("invalid");
                input.title = issue.message;
            });
        } else {
            // Nested path (e.g. params.rules.fireModes): mark the containing section
            // and its widget so the collapsed summary shows the error badge.
            markSectionFor(fieldKey);
            const sectionKey = sectionKeyForField(fieldKey);
            const details = document.querySelector(`#itemForm details[data-section="${CSS.escape(sectionKey)}"]`);
            const nested = details?.querySelector(`[data-field-key="${CSS.escape(fieldKey)}"]`);
            const widget = details?.querySelector(`[data-field-key="${CSS.escape(`params.${sectionKey}`)}"]`)
                ?? nested;
            if (widget) {
                widget.querySelectorAll("input, textarea, select, button").forEach((input) => {
                    input.classList.add("invalid");
                    input.title = issue.message;
                });
            }
        }
    }
    for (const id of ["packId", "packNameRu", "packNameEn"]) {
        $(id).classList.remove("invalid");
    }
    for (const issue of state.validation.issues) {
        if (issue.severity !== "error") continue;
        const parsed = parseIssuePath(issue.path);
        if (!parsed || parsed.scope !== "pack") continue;
        const map = { id: "packId", "name.ru": "packNameRu", "name.en": "packNameEn" };
        const id = map[parsed.rest];
        if (id) {
            const node = $(id);
            node.classList.add("invalid");
            node.title = issue.message;
        }
    }
}

function renderValidation() {
    const validation = state.validation;
    const badge = $("statusBadge");
    const counts = $("issueCounts");
    const list = $("issues");
    list.innerHTML = "";
    if (!validation) {
        badge.className = "badge";
        badge.textContent = "…";
        counts.textContent = "";
        return;
    }
    if (validation.error) {
        badge.className = "badge error";
        badge.textContent = "ошибка";
        counts.textContent = "";
        const li = document.createElement("li");
        li.className = "error";
        li.textContent = validation.error;
        list.append(li);
        return;
    }
    const { errors, warnings } = validation.summary;
    badge.className = `badge ${errors > 0 ? "error" : warnings > 0 ? "warn" : "ok"}`;
    badge.textContent = errors > 0 ? `ошибок: ${errors}`
        : warnings > 0 ? `ок, предупреждений: ${warnings}` : "ок";
    counts.textContent = `(${errors} / ${warnings})`;
    if (validation.issues.length === 0) {
        const li = document.createElement("li");
        li.className = "ok";
        li.textContent = "Ошибок и предупреждений нет.";
        list.append(li);
    }
    for (const issue of validation.issues) {
        const li = document.createElement("li");
        li.className = issue.severity;
        const code = document.createElement("span");
        code.className = "issue-code";
        code.textContent = `[${issue.code}] `;
        li.append(code);
        if (issue.path) {
            const pathSpan = document.createElement("span");
            pathSpan.className = "issue-path";
            pathSpan.textContent = `${issue.path}: `;
            li.append(pathSpan);
        }
        li.append(document.createTextNode(issue.message));
        if (issue.severity === "error" && issue.path) {
            li.style.cursor = "pointer";
            li.title = "Перейти к полю";
            li.addEventListener("click", () => focusIssue(issue));
        }
        list.append(li);
    }
}

function focusIssue(issue) {
    const parsed = parseIssuePath(issue.path);
    if (!parsed) return;
    if (parsed.scope === "root") {
        if (typeof parsed.raw === "string" && parsed.raw.startsWith("folders")) {
            $("newFolderPath").scrollIntoView?.({ block: "center", behavior: "smooth" });
            $("newFolderPath").focus?.();
        }
        return;
    }
    if (parsed.scope === "pack") {
        const map = { id: "packId", "name.ru": "packNameRu", "name.en": "packNameEn" };
        const id = map[parsed.rest];
        if (id) {
            $(id).scrollIntoView({ block: "center", behavior: "smooth" });
            $(id).focus();
        }
        return;
    }
    if (parsed.scope !== "item") return;
    if (!state.pack) return;
    if (parsed.index !== state.selectedIndex && state.pack.items[parsed.index]) {
        state.selectedIndex = parsed.index;
        const target = state.pack.items[parsed.index];
        if (typeof target?.folder === "string" && target.folder !== "") {
            expandFolderPath(target.folder);
        }
        renderItemList();
        renderEditor();
    }
    const fieldKey = fieldKeyFromRest(parsed.rest) ?? "id";
    const sectionKey = sectionKeyForField(fieldKey);
    for (const candidate of [sectionKey, "params", "basic"]) {
        const details = document.querySelector(`#itemForm details[data-section="${CSS.escape(candidate)}"]`);
        if (details) {
            if (!details.open) {
                details.open = true;
                state.openSections[candidate] = true;
            }
            break;
        }
    }
    let node = document.querySelector(`#itemForm [data-field-key="${CSS.escape(fieldKey)}"]`);
    if (!node) {
        node = document.querySelector(`#itemForm [data-field-key="${CSS.escape(fieldKey.split(".")[0])}"]`);
    }
    if (node) {
        node.scrollIntoView({ block: "center", behavior: "smooth" });
        const focusable = node.matches?.("input, textarea, select")
            ? node
            : node.querySelector("input, textarea, select");
        focusable?.focus();
    } else {
        document.querySelector(`#itemForm details[data-section="${CSS.escape(sectionKey)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
}

function renderFiles() {
    const validation = state.validation;
    const list = $("fileList");
    list.innerHTML = "";
    $("fileCount").textContent = "";
    if (!validation || validation.error) {
        return;
    }
    if (validation.summary.errors > 0) {
        const li = document.createElement("li");
        li.className = "muted";
        li.textContent = "Сборка недоступна: сначала исправьте ошибки.";
        list.append(li);
    } else {
        const changes = validation.changes;
        const stateByPath = new Map();
        if (changes) {
            for (const key of ["added", "changed", "unchanged", "removed"]) {
                for (const filePath of changes[key]) {
                    stateByPath.set(filePath, key);
                }
            }
        }
        const files = Array.isArray(validation.files) ? validation.files : [];
        $("fileCount").textContent = `(${files.length})`;
        for (const file of files) {
            const li = document.createElement("li");
            if (file.path === state.previewPath) li.classList.add("selected");
            const pathSpan = document.createElement("span");
            pathSpan.textContent = file.path;
            const size = document.createElement("span");
            size.className = "file-size";
            const change = stateByPath.get(file.path);
            const mark = change === "added" ? "+ " : change === "changed" ? "~ " : "";
            size.textContent = `${mark}${file.size} Б`;
            li.append(pathSpan, size);
            li.addEventListener("click", () => openFilePreview(file.path));
            list.append(li);
        }
        if (changes) {
            const hasDiff = changes.added.length + changes.changed.length + changes.removed.length > 0;
            $("diffBox").classList.toggle("hidden", !hasDiff);
            const diffList = $("diffList");
            diffList.innerHTML = "";
            for (const key of ["added", "changed", "removed"]) {
                for (const filePath of changes[key]) {
                    const li = document.createElement("li");
                    li.className = key;
                    li.textContent = `${key === "added" ? "+" : key === "changed" ? "~" : "-"} ${filePath}`;
                    diffList.append(li);
                }
            }
            $("diffSummary").textContent = `+${changes.added.length} ~${changes.changed.length} -${changes.removed.length} (без изменений: ${changes.unchanged.length}) → ${validation.outDir}`;
        }
        if (!state.outDirTouched && !state.describe?.outFixed && validation.outDir) {
            state.outDir = validation.outDir;
            $("outDir").value = validation.outDir;
        }
    }
}

async function openFilePreview(filePath) {
    state.previewPath = filePath;
    const box = $("filePreview");
    const text = $("filePreviewText");
    $("filePreviewPath").textContent = filePath;
    box.classList.remove("hidden");
    text.textContent = "…";
    try {
        const payload = await api("POST", "/api/files", { pack: state.pack, path: filePath });
        text.textContent = payload.kind === "text"
            ? payload.text
            : `Двоичный файл, ${payload.size} байт.`;
    } catch (error) {
        text.textContent = `Ошибка: ${error.message}`;
    }
}

/* ------------------------------ validation ------------------------------ */

function changed() {
    markDirty(true);
    if (state.validation && state.validation.ok === true && state.pack) {
        // Invalidate stale validation/files state: the next validate refreshes it.
        state.validation = null;
        renderValidation();
        renderFiles();
    }
    syncWeaponBuilderPackEditing();
    notifyWeaponBuilderDataChanged();
    scheduleValidation();
}

/* ------------------------------ weapon builder (WB-5) ------------------------------ */

function setWeaponBuilderEditing(info) {
    if (!weaponBuilderVM) return;
    const key = editingEntityKey(info);
    if (key === weaponBuilderEditingKey) return;
    weaponBuilderEditingKey = key;
    weaponBuilderVM.setEditingEntity(info);
}

function syncWeaponBuilderPackEditing() {
    if (!weaponBuilderVM) return;
    if (state.activeTab !== "packs") return;
    const item = state.pack?.items?.[state.selectedIndex] ?? null;
    setWeaponBuilderEditing(packItemToEditing(item));
}

function setWeaponBuilderBaseEditing(entry) {
    if (!weaponBuilderVM) return;
    if (state.activeTab !== "base") return;
    setWeaponBuilderEditing(baseEntryToEditing(entry));
}

function weaponBuilderBaseState() {
    return baseSession.getState().data?.base ?? null;
}

function refreshWeaponBuilderCatalog() {
    if (!weaponBuilderVM) return;
    weaponBuilderVM.setCatalog(weaponBuilderBaseState(), state.pack ?? null);
}

function notifyWeaponBuilderDataChanged() {
    if (!weaponBuilderVM) return;
    if (weaponBuilderRefreshTimer !== null) return;
    weaponBuilderRefreshTimer = setTimeout(() => {
        weaponBuilderRefreshTimer = null;
        refreshWeaponBuilderCatalog();
    }, 80);
}

function startWeaponBuilderExtraFetch(ids) {
    if (!weaponBuilderVM || ids.length === 0) return;
    for (const id of ids) {
        weaponBuilderExtraFetchAttempted.add(id);
        weaponBuilderExtraInFlight.add(id);
    }
    const params = new URLSearchParams();
    for (const id of ids) params.append("packs", id);
    const url = `/api/packs-catalog?${params.toString()}`;
    api("GET", url).then((payload) => {
        for (const id of ids) weaponBuilderExtraInFlight.delete(id);
        if (weaponBuilderVM) applyBuilderPacksPayload(weaponBuilderVM, payload);
    }).catch(() => {
        for (const id of ids) weaponBuilderExtraInFlight.delete(id);
        maybeRequestWeaponBuilderExtraPacks();
    });
}

function maybeRequestWeaponBuilderExtraPacks() {
    if (!weaponBuilderVM) return;
    const snapshot = weaponBuilderVM.getState();
    const request = packsCatalogRequest({
        selected: snapshot?.extraPacks ?? weaponBuilderVM.getSelectedExtraPacks(),
        options: snapshot?.catalogOptions?.extraPacks ?? [],
        activeId: snapshot?.activePackId ?? null,
    });
    if (!request) {
        weaponBuilderVM.finishRestore?.();
        return;
    }
    const pending = request.ids.filter((id) => !weaponBuilderExtraFetchAttempted.has(id));
    if (pending.length > 0) {
        startWeaponBuilderExtraFetch(pending);
        return;
    }
    const waiting = request.ids.some((id) => weaponBuilderExtraInFlight.has(id));
    if (!waiting) weaponBuilderVM.finishRestore?.();
}

async function loadWeaponBuilderPacksList({ forceList = false } = {}) {
    if (!weaponBuilderVM) return;
    if (!forceList) {
        maybeRequestWeaponBuilderExtraPacks();
        return;
    }
    const seq = ++weaponBuilderPacksSeq;
    try {
        const payload = await api("GET", "/api/packs-catalog");
        if (!weaponBuilderVM || seq !== weaponBuilderPacksSeq) return;
        weaponBuilderVM.applyPacksCatalog(payload);
        maybeRequestWeaponBuilderExtraPacks();
    } catch {
        if (seq !== weaponBuilderPacksSeq) return;
        weaponBuilderVM?.finishRestore?.();
    }
}

function notifyWeaponBuilderProjectChanged() {
    if (!weaponBuilderVM) return;
    weaponBuilderEditingKey = "";
    weaponBuilderExtraFetchAttempted.clear();
    weaponBuilderExtraInFlight.clear();
    refreshWeaponBuilderCatalog();
    if (state.activeTab === "base") {
        setWeaponBuilderBaseEditing(baseTab?.getSelectedEntry?.() ?? null);
    } else {
        syncWeaponBuilderPackEditing();
    }
    loadWeaponBuilderPacksList({ forceList: true });
}

function syncWeaponBuilderHost() {
    const panel = $("weaponBuilderPanel");
    if (!panel) return;
    const tab = state.activeTab ?? "packs";
    const hostId = tab === "base" ? "weaponBuilderBase" : tab === "packs" ? "weaponBuilderPacks" : null;
    const target = hostId ? $(hostId) : null;
    if (target) {
        if (panel.parentElement !== target) target.append(panel);
        panel.classList.remove("hidden");
    } else {
        if (panel.parentElement !== document.body) document.body.append(panel);
        panel.classList.add("hidden");
    }
}

function setupWeaponBuilder() {
    if (weaponBuilderVM) return;
    const panel = $("weaponBuilderPanel");
    if (!panel) return;
    weaponBuilderVM = createWeaponBuilderVM();
    weaponBuilderVM.setCatalog(weaponBuilderBaseState(), state.pack ?? null);
    weaponBuilderVM.subscribe(() => {
        maybeRequestWeaponBuilderExtraPacks();
    });
    weaponBuilderView = mountWeaponBuilder(panel, weaponBuilderVM, {
        onChange: () => {
            if (state.activeTab !== "base" && state.activeTab !== "packs") syncWeaponBuilderHost();
        },
    });
    weaponBuilderEditingKey = "";
    syncWeaponBuilderHost();
    syncWeaponBuilderPackEditing();
    loadWeaponBuilderPacksList({ forceList: true });
}

function scheduleValidation() {
    state.validationSeq += 1;
    const seq = state.validationSeq;
    clearTimeout(state.validateTimer);
    state.validateTimer = setTimeout(async () => {
        if (!state.pack) return;
        let payload;
        const body = { pack: state.pack };
        if (state.outDirTouched && state.outDir !== "") {
            body.outDir = state.outDir;
        }
        try {
            payload = await api("POST", "/api/validate", body);
        } catch (error) {
            if (seq !== state.validationSeq) return;
            state.validation = { error: error.message, summary: { errors: 0, warnings: 0 }, issues: [] };
            renderValidation();
            return;
        }
        if (seq !== state.validationSeq) return;
        state.validation = payload;
        renderValidation();
        renderItemList();
        renderFiles();
        // Only move invalid marks; do not rebuild the form (it would steal focus).
        applyIssuesToFields();
    }, 180);
}

function selectItem(index) {
    state.selectedIndex = index;
    state.previewPath = null;
    $("filePreview").classList.add("hidden");
    renderItemList();
    renderEditor();
    renderFiles();
}

/* -------------------------------- actions -------------------------------- */

function idExists(candidate) {
    return state.pack.items.some((item) => item.id === candidate);
}

function uniqueId(base) {
    let candidate = base;
    let counter = 2;
    while (idExists(candidate)) {
        candidate = `${base}${counter}`;
        counter += 1;
    }
    return candidate;
}

function newItemForType(type) {
    let id;
    let suffix = "New";
    if (hasPrefixes(state.pack)) {
        const prefix = prefixForType(state.pack, type);
        const taken = (state.pack.items ?? []).map((item) => item.id ?? "");
        while (taken.includes(composeId(prefix, suffix))) {
            suffix = suffix === "New" ? "New2" : `${suffix.replace(/\d+$/, "")}${Number(suffix.match(/\d+$/)?.[0] ?? 1) + 1}`;
        }
        id = composeId(prefix, suffix);
    } else {
        const base = { mod: "IgstrelModNew", body: "IgstrelBodyNew", battery: "IgstrelBatteryNew", magazine: "IgstrelMagNew", caliber: "NewCaliber", ammoType: "NewAmmo" }[type] ?? "NewItem";
        id = uniqueId(base);
    }
    const name = { ru: `Новая деталь ${id}`, en: `New item ${id}` };
    if (type === "mod") {
        return {
            type, id, name,
            desc: { ru: "Описание мода.", en: "Mod description." },
            params: { branch: "coil", slotType: "mod", weight: 0.15, hotSwap: false, fieldTool: "none", stationPrice: 0 },
        };
    }
    if (type === "body") {
        return {
            type, id, name,
            params: {
                platform: "rifle",
                calibers: ["RifleA"],
                slots: { magazine: 1, battery: 1, mod: 3, muzzle: 1, scope: 1, stock: 1 },
                rules: { allowLoadedMagSwap: false, batteryHotSwap: false, fireModes: ["Single"] },
                weight: 0.8,
            },
        };
    }
    if (type === "battery") {
        return { type, id, name, params: { capacityUnits: 60, weight: 0.6 } };
    }
    if (type === "magazine") {
        return {
            type, id, name,
            params: { caliberId: "", capacity: 4, weight: 0.4 },
        };
    }
    if (type === "caliber") {
        // The base builds ammo item types as IgstrelAmmo<ammoPrefix><AmmoTypeId>,
        // so two calibers with the same suffix in different packs would collide
        // unless the prefix carries the pack. Using the pack id keeps it unique:
        // IgstrelAmmo<PackId><Suffix><AmmoTypeId>.
        const packId = state.pack?.pack?.id ?? "";
        const suffixLabel = hasPrefixes(state.pack)
            ? (splitId(prefixForType(state.pack, "caliber"), id).suffix || "New")
            : (id.replace(/^NewCaliber/, "") || "New");
        return {
            type, id, name,
            params: {
                piercingN: 3,
                weightPerRound: 0.03,
                ammoPrefix: `${packId}${suffixLabel}`,
            },
        };
    }
    return { type, id, name, params: {} };
}

function resetFolderAddFeedback() {
    const input = $("newFolderPath");
    const errorNode = $("folderError");
    input.classList.remove("invalid");
    errorNode.textContent = "";
    errorNode.classList.add("hidden");
}

function addFolderFromInput() {
    if (!state.pack) return;
    const input = $("newFolderPath");
    const errorNode = $("folderError");
    const result = addFolderPath(state.pack.folders ?? [], input.value);
    if (result.error) {
        errorNode.textContent = result.error;
        errorNode.classList.remove("hidden");
        input.classList.add("invalid");
        return;
    }
    resetFolderAddFeedback();
    state.pack.folders = result.folders;
    input.value = "";
    expandFolderPath(result.path);
    changed();
    renderItemList();
    renderEditor();
}

function deleteFolderByPath(targetPath) {
    const pack = state.pack;
    if (!pack) return;
    const folders = Array.isArray(pack.folders) ? pack.folders : [];
    if (!folders.includes(targetPath)) return;
    const nested = folders.filter((path) => path !== targetPath && isFolderInside(path, targetPath)).length;
    const items = (pack.items ?? []).filter((item) => isFolderInside(item?.folder, targetPath)).length;
    const parent = folderParent(targetPath);
    const destination = parent === "" ? "корень проекта" : `папку «${parent}»`;
    let message = `Удалить виртуальную папку «${targetPath}»?`;
    if (nested > 0) message += ` Вложенных папок: ${nested} — они тоже будут удалены.`;
    if (items > 0) message += ` Детали (${items}) перейдут в ${destination}.`;
    message += " Физические папки на диске не затрагиваются.";
    if (!window.confirm(message)) return;
    pack.folders = deleteFolder(folders, targetPath);
    for (const item of pack.items ?? []) {
        if (typeof item?.folder !== "string" || item.folder === "") continue;
        if (!isFolderInside(item.folder, targetPath)) continue;
        const next = folderAfterDelete(item.folder, targetPath);
        if (next === "") delete item.folder;
        else item.folder = next;
    }
    state.collapsedFolders = new Set(
        [...state.collapsedFolders].filter((path) => !isFolderInside(path, targetPath)),
    );
    state.filterCollapsedFolders = new Set(
        [...state.filterCollapsedFolders].filter((path) => !isFolderInside(path, targetPath)),
    );
    resetFolderAddFeedback();
    changed();
    renderItemList();
    renderEditor();
}

function closeFolderDialog() {
    folderTree.closeDialog();
    $("folderDialog").close();
}

function openFolderDialog(options) {
    folderTree.openDialog(options);
    const input = $("folderDialogName");
    const errorNode = $("folderDialogError");
    errorNode.textContent = "";
    errorNode.classList.add("hidden");
    input.classList.remove("invalid");
    if (options.mode === "rename") {
        $("folderDialogTitle").textContent = "Переименовать папку";
        $("folderDialogHint").textContent = `Текущий путь: ${options.folder}. Вложенные папки и привязка деталей обновятся автоматически.`;
        input.value = folderBaseName(options.folder);
    } else {
        $("folderDialogTitle").textContent = "Новая подпапка";
        $("folderDialogHint").textContent = !options.parent
            ? "Папка в корне проекта."
            : `Внутри папки: ${options.parent}`;
        input.value = "";
    }
    const dialog = $("folderDialog");
    if (dialog.open) dialog.close();
    dialog.showModal();
    input.focus?.();
    input.select?.();
}

function submitFolderDialog() {
    const dialogState = folderTree.getDialogState();
    if (!dialogState || !state.pack) return;
    const pack = state.pack;
    const input = $("folderDialogName");
    const errorNode = $("folderDialogError");
    const showError = (message) => {
        errorNode.textContent = message;
        errorNode.classList.remove("hidden");
        input.classList.add("invalid");
    };
    if (dialogState.mode === "rename") {
        const oldPath = dialogState.folder;
        const result = renameFolder(pack.folders ?? [], oldPath, input.value);
        if (result.error) {
            showError(result.error);
            return;
        }
        const renamed = result.path !== oldPath;
        if (renamed) {
            pack.folders = result.folders;
            for (const item of pack.items ?? []) {
                if (typeof item?.folder === "string" && item.folder !== "") {
                    item.folder = remapFolderPath(item.folder, oldPath, result.path);
                }
            }
            state.collapsedFolders = new Set(
                [...state.collapsedFolders].map((path) => remapFolderPath(path, oldPath, result.path)),
            );
            state.filterCollapsedFolders = new Set(
                [...state.filterCollapsedFolders].map((path) => remapFolderPath(path, oldPath, result.path)),
            );
        }
        closeFolderDialog();
        resetFolderAddFeedback();
        if (renamed) {
            changed();
            renderItemList();
            renderEditor();
        }
        return;
    }
    const result = addFolder(pack.folders ?? [], dialogState.parent ?? "", input.value);
    if (result.error) {
        showError(result.error);
        return;
    }
    pack.folders = result.folders;
    expandFolderPath(result.path);
    closeFolderDialog();
    resetFolderAddFeedback();
    changed();
    renderItemList();
    renderEditor();
}

function bindFolderControls() {
    $("btnAddFolder").addEventListener("click", addFolderFromInput);
    $("newFolderPath").addEventListener("input", () => {
        $("newFolderPath").classList.remove("invalid");
        $("folderError").textContent = "";
        $("folderError").classList.add("hidden");
    });
    $("newFolderPath").addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault?.();
            addFolderFromInput();
        }
    });
    $("folderDialogCancel").addEventListener("click", closeFolderDialog);
    $("folderDialogSave").addEventListener("click", submitFolderDialog);
    $("folderDialogName").addEventListener("input", () => {
        $("folderDialogName").classList.remove("invalid");
        $("folderDialogError").textContent = "";
        $("folderDialogError").classList.add("hidden");
    });
    $("folderDialogName").addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault?.();
            submitFolderDialog();
        }
    });
    $("folderDialog").addEventListener("close", () => {
        folderTree.closeDialog();
    });
    bindDropTarget($("itemList"), "");
    bindDropTarget($("rootDropHint"), "");
}

function addItem() {
    const type = $("newItemType").value;
    if (!type || !state.pack) return;
    const item = newItemForType(type);
    const selected = state.pack.items[state.selectedIndex];
    if (selected && typeof selected.folder === "string" && selected.folder !== ""
        && (state.pack.folders ?? []).includes(selected.folder)) {
        item.folder = selected.folder;
        expandFolderPath(selected.folder);
    }
    state.pack.items.push(item);
    state.selectedIndex = state.pack.items.length - 1;
    changed();
    renderItemList();
    renderEditor();
}

function duplicateItem() {
    const item = state.pack.items[state.selectedIndex];
    if (!item) return;
    const copy = clone(item);
    const oldPrefix = copy.type === "caliber" ? (copy.params?.ammoPrefix ?? copy.id) : null;
    let newId;
    if (hasPrefixes(state.pack)) {
        const prefix = prefixForType(state.pack, copy.type);
        const oldSuffix = splitId(prefix, copy.id).suffix || "Item";
        const taken = (state.pack.items ?? []).map((entry) => entry.id ?? "");
        let suffix = `${oldSuffix}Copy`;
        let counter = 2;
        while (taken.includes(composeId(prefix, suffix))) {
            suffix = `${oldSuffix}Copy${counter}`;
            counter += 1;
        }
        newId = composeId(prefix, suffix);
    } else {
        newId = uniqueId(`${copy.id}Copy`);
    }
    copy.id = newId;
    if (typeof copy.folder === "string" && copy.folder !== "") {
        expandFolderPath(copy.folder);
    }
    if (copy.type === "caliber") {
        if (copy.params.ammoPrefix === undefined || copy.params.ammoPrefix === oldPrefix) {
            const packId = state.pack?.pack?.id ?? "";
            const oldSuffix = oldPrefix && oldPrefix.startsWith(packId)
                ? oldPrefix.slice(packId.length) : null;
            const newSuffix = splitId(prefixForType(state.pack, "caliber"), newId).suffix;
            copy.params.ammoPrefix = `${packId}${newSuffix || oldSuffix || "Copy"}`;
        }
    }
    state.pack.items.splice(state.selectedIndex + 1, 0, copy);
    state.selectedIndex += 1;
    changed();
    renderItemList();
    renderEditor();
}

function deleteItem() {
    const item = state.pack.items[state.selectedIndex];
    if (!item) return;
    if (!window.confirm(`Удалить деталь ${item.id || ""}?`)) return;
    state.pack.items.splice(state.selectedIndex, 1);
    if (state.selectedIndex >= state.pack.items.length) {
        state.selectedIndex = state.pack.items.length - 1;
    }
    changed();
    renderItemList();
    renderEditor();
    renderFiles();
}

async function savePack() {
    try {
        await api("PUT", "/api/pack", { pack: state.pack });
        markDirty(false);
        setBuildStatus("pack.json сохранён.", "ok");
        return true;
    } catch (error) {
        setFatal(`Не удалось сохранить pack.json: ${error.message}`);
        return false;
    }
}

/* --------------------------- projects: switch/create --------------------------- */

function applyLoadedProject(payload, { resetOutDir = true } = {}) {
    state.describe = payload.describe;
    state.pack = payload.pack;
    state.packFile = payload.packFile;
    state.selectedIndex = (payload.pack?.items ?? []).length > 0 ? 0 : -1;
    state.previewPath = null;
    state.validation = null;
    packSession.setData(payload.pack, { dirty: false });
    state.openSections = {};
    state.typeStash = new WeakMap();
    state.collapsedFolders = new Set();
    state.filterCollapsedFolders = new Set();
    state.filterWasActive = false;
    clearDragState();
    $("newFolderPath").value = "";
    $("newFolderPath").classList.remove("invalid");
    $("folderError").textContent = "";
    $("folderError").classList.add("hidden");
    if (resetOutDir) {
        state.outDir = payload.describe?.defaultOutDir ?? "";
        state.outDirTouched = false;
        $("outDir").value = state.outDir;
    }
    markDirty(false);
    $("filePreview").classList.add("hidden");
    setFatal(null);
    renderPackPanel();
    renderTypeFilter();
    renderItemList();
    renderEditor();
    renderValidation();
    renderFiles();
    refreshProjects();
    Promise.all([refreshIconLists(), refreshModelLists()]).then(() => {
        renderEditor();
    });
    scheduleValidation();
    syncModelPreviewContext();
    notifyWeaponBuilderProjectChanged();
    if (state.activeTab === "model") modelPreviewView?.refresh();
}

/** If there are unsaved edits, asks the user what to do. Resolves true to continue. */
function confirmDiscardChanges() {
    if (!packSession.isDirty()) {
        return Promise.resolve(true);
    }
    return new Promise((resolve) => {
        const dialog = $("unsavedDialog");
        const cleanup = () => {
            $("unsavedSave").removeEventListener("click", onSave);
            $("unsavedDiscard").removeEventListener("click", onDiscard);
            $("unsavedCancel").removeEventListener("click", onCancel);
            dialog.close();
        };
        const onSave = async () => {
            cleanup();
            resolve(await savePack());
        };
        const onDiscard = () => {
            cleanup();
            resolve(true);
        };
        const onCancel = () => {
            cleanup();
            resolve(false);
        };
        $("unsavedSave").addEventListener("click", onSave);
        $("unsavedDiscard").addEventListener("click", onDiscard);
        $("unsavedCancel").addEventListener("click", onCancel);
        dialog.showModal();
    });
}

async function requestOpenProject(payload) {
    const allowed = await confirmDiscardChanges();
    if (!allowed) {
        renderProjectSelect();
        return;
    }
    try {
        const opened = await api("POST", "/api/projects/open", payload);
        applyLoadedProject(opened);
    } catch (error) {
        setFatal(`Не удалось открыть проект: ${error.message}`);
        renderProjectSelect();
    }
}

function openNewProjectDialog() {
    const form = $("newProjectForm");
    $("npId").value = "";
    $("npNameRu").value = "";
    $("npNameEn").value = "";
    $("npDescRu").value = "";
    $("npDescEn").value = "";
    $("npAuthor").value = state.pack?.pack?.author ?? "";
    $("npVersion").value = "0.1.0";
    $("npError").classList.add("hidden");
    $("npError").textContent = "";
    renderNpPrefixes("");
    $("newProjectDialog").showModal();
    $("npId").focus();
}

function renderNpPrefixes(packId) {
    const box = $("npPrefixes");
    box.innerHTML = "";
    const types = state.describe?.types ?? [];
    for (const type of types) {
        const tag = state.describe?.prefixTags?.[type.id] ?? type.prefixTag ?? type.id;
        const short = type.id === "caliber" || type.id === "ammoType";
        const value = short ? tag : `${packId}${tag}`;
        const label = document.createElement("label");
        label.textContent = `${type.title} (${type.id})`;
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.value = value;
        input.dataset.npPrefixType = type.id;
        if (short) {
            input.title = "Короткий префикс без ID проекта (калибры и типы патронов общие)";
        }
        label.append(input);
        box.append(label);
    }
}

async function createProject() {
    const id = $("npId").value.trim();
    const body = {
        id,
        name: { ru: $("npNameRu").value.trim(), en: $("npNameEn").value.trim() },
        description: { ru: $("npDescRu").value.trim(), en: $("npDescEn").value.trim() },
        author: $("npAuthor").value.trim(),
        version: $("npVersion").value.trim() || "0.1.0",
        prefixes: {},
    };
    for (const input of $("npPrefixes").querySelectorAll("[data-np-prefix-type]")) {
        const type = input.dataset.npPrefixType;
        if (type) body.prefixes[type] = input.value.trim();
    }
    const errorBox = $("npError");
    if (id === "" || body.name.ru === "" || body.name.en === "") {
        errorBox.textContent = "Заполните ID проекта и названия RU/EN.";
        errorBox.classList.remove("hidden");
        return;
    }
    const allowed = await confirmDiscardChanges();
    if (!allowed) {
        return;
    }
    try {
        const created = await api("POST", "/api/projects/create", body);
        $("newProjectDialog").close();
        applyLoadedProject(created);
    } catch (error) {
        errorBox.textContent = error.message;
        errorBox.classList.remove("hidden");
    }
}

function bindProjectHeader() {
    $("btnNewProject").addEventListener("click", openNewProjectDialog);
    $("npCancel").addEventListener("click", () => $("newProjectDialog").close());
    $("npCreate").addEventListener("click", createProject);
    $("npId").addEventListener("input", () => {
        const id = $("npId").value.trim();
        if (!/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/.test(id)) {
            return;
        }
        for (const input of $("npPrefixes").querySelectorAll("[data-np-prefix-type]")) {
            const type = input.dataset.npPrefixType;
            const tag = state.describe?.prefixTags?.[type] ?? input.value;
            if (type === "caliber" || type === "ammoType") {
                input.value = tag;
            } else {
                input.value = `${id}${tag}`;
            }
        }
    });
    $("projectSelect").addEventListener("change", () => {
        const option = $("projectSelect").selectedOptions?.[0] ?? $("projectSelect").options?.[$("projectSelect").selectedIndex];
        if (!option || !option.value) return;
        const separator = option.value.indexOf(":");
        const group = option.value.slice(0, separator);
        const packFile = option.value.slice(separator + 1);
        requestOpenProject({ group, packFile });
    });
    window.addEventListener("beforeunload", (event) => {
        if (isAnySessionDirty([packSession, baseSession])) {
            event.preventDefault();
            event.returnValue = "";
        }
    });
    window.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            for (const id of ["newProjectDialog", "unsavedDialog", "folderDialog"]) {
                const dialog = $(id);
                if (dialog?.open) {
                    dialog.close();
                }
            }
        }
    });
}

function describeChanges(changes) {
    return `+${changes.added.length} ~${changes.changed.length} -${changes.removed.length}`;
}

async function runCompile(dryRun) {
    if (!state.pack) return;
    setFatal(null);
    $("btnBuild").disabled = true;
    $("btnPreview").disabled = true;
    setBuildStatus(dryRun ? "Проверка..." : "Сборка...");
    try {
        const body = { pack: state.pack, dryRun };
        if (state.outDirTouched && state.outDir !== "") {
            body.outDir = state.outDir;
        }
        const payload = await api("POST", "/api/compile", body);
        if (!payload.ok) {
            if (payload.payload) {
                state.validation = payload.payload;
                renderValidation();
                renderItemList();
                renderFiles();
                applyIssuesToFields();
            }
            setBuildStatus(payload.error || "Сборка не выполнена: есть ошибки.", "error");
            return;
        }
        const result = payload.payload;
        state.validation = {
            ...state.validation,
            ok: result.summary?.errors === 0,
            changes: result.changes,
            outDir: result.outDir,
            summary: result.summary ?? state.validation?.summary ?? { errors: 0, warnings: 0 },
            issues: result.issues ?? state.validation?.issues ?? [],
        };
        renderValidation();
        renderFiles();
        applyIssuesToFields();
        if (result.dryRun) {
            setBuildStatus(
                `Проверка (ничего не записано): файлов ${result.fileCount}, ${describeChanges(result.changes)}.`,
                "ok",
            );
        } else {
            markDirty(false);
            setBuildStatus(`Собрано файлов: ${result.fileCount}; записано ${result.written}, удалено ${result.removed}. Папка: ${result.outDir}`, "ok");
        }
    } catch (error) {
        setBuildStatus(`Ошибка: ${error.message}`, "error");
    } finally {
        $("btnBuild").disabled = false;
        $("btnPreview").disabled = false;
    }
}

/* -------------------------------- startup -------------------------------- */

async function refreshIconLists() {
    try {
        const payload = await api("GET", "/api/icons");
        state.iconLists = { pack: payload.pack ?? [], library: payload.library ?? [], base: payload.base ?? [] };
    } catch {
        // keep previous lists
    }
}

async function refreshModelLists() {
    try {
        const [modelsPayload, texturesPayload] = await Promise.all([
            api("GET", "/api/models"),
            api("GET", "/api/textures"),
        ]);
        const rawModels = Array.isArray(modelsPayload.pack) ? modelsPayload.pack : [];
        const packFiles = [];
        const modelTextures = {};
        for (const entry of rawModels) {
            if (typeof entry === "string") {
                packFiles.push(entry);
                modelTextures[entry] = [];
            } else if (entry && typeof entry.file === "string") {
                packFiles.push(entry.file);
                modelTextures[entry.file] = Array.isArray(entry.textureNames) ? entry.textureNames : [];
            }
        }
        const rawTextures = Array.isArray(texturesPayload.pack) ? texturesPayload.pack : [];
        const textures = rawTextures
            .map((entry) => (typeof entry === "string" ? entry : entry?.file))
            .filter((entry) => typeof entry === "string");
        state.modelLists = {
            pack: packFiles,
            reuse: Array.isArray(modelsPayload.reuse) ? modelsPayload.reuse : [],
            modelTextures,
        };
        state.textureLists = { pack: textures };
    } catch {
        // keep previous lists
    }
}

async function start() {
    try {
        const [describe, loaded, icons, models, textures, projects] = await Promise.all([
            api("GET", "/api/describe"),
            api("GET", "/api/pack"),
            api("GET", "/api/icons"),
            api("GET", "/api/models"),
            api("GET", "/api/textures"),
            api("GET", "/api/projects"),
        ]);
        state.describe = describe;
        state.iconLists = { pack: icons.pack ?? [], library: icons.library ?? [], base: icons.base ?? [] };
        const rawModels = Array.isArray(models.pack) ? models.pack : [];
        const modelFiles = [];
        const modelTextures = {};
        for (const entry of rawModels) {
            if (typeof entry === "string") {
                modelFiles.push(entry);
                modelTextures[entry] = [];
            } else if (entry && typeof entry.file === "string") {
                modelFiles.push(entry.file);
                modelTextures[entry.file] = Array.isArray(entry.textureNames) ? entry.textureNames : [];
            }
        }
        state.modelLists = {
            pack: modelFiles,
            reuse: Array.isArray(models.reuse) ? models.reuse : [],
            modelTextures,
        };
        state.textureLists = {
            pack: (Array.isArray(textures.pack) ? textures.pack : [])
                .map((entry) => (typeof entry === "string" ? entry : entry?.file))
                .filter((entry) => typeof entry === "string"),
        };
        state.projects = {
            projects: projects.projects ?? [],
            examples: projects.examples ?? [],
            other: projects.other ?? [],
        };
        baseTab = createBaseTab({ state, baseSession, $, api, attachTranslationPair, setFatal });
        modelPreviewVM = createModelPreviewVM({
            onModelEdit: (edit) => applyModelPreviewEdit(edit),
        });
        modelPreviewView = mountModelPreview($("modelView"), modelPreviewVM, {
            api,
            onEdited: () => {
                syncModelPreviewContext();
            },
        });
        baseTab.bind({
            onPackTab: () => {
                renderItemList();
                renderEditor();
                renderValidation();
                renderFiles();
            },
            onModelTab: () => {
                openModelTab();
            },
            onTabChange: (tab) => {
                syncWeaponBuilderHost();
                if (tab === "base") {
                    setWeaponBuilderBaseEditing(baseTab?.getSelectedEntry?.() ?? null);
                } else if (tab === "packs") {
                    syncWeaponBuilderPackEditing();
                }
            },
            onBuilderSelection: (entry) => {
                setWeaponBuilderBaseEditing(entry);
            },
            onBuilderDataChanged: () => {
                notifyWeaponBuilderDataChanged();
            },
        });
        if (!loaded.ok) {
            setFatal(loaded.error || "Не удалось открыть pack.json.");
            return;
        }
        state.pack = loaded.pack;
        state.packFile = loaded.packFile;
        packSession.setData(loaded.pack, { dirty: false });
        syncDirtyIndicator();
        syncModelPreviewContext();
        modelPreviewView?.refresh();
        state.outDir = describe.defaultOutDir ?? "";
        $("outDir").value = state.outDir;
        if (describe.outFixed) {
            $("outDir").readOnly = true;
            $("outDirHint").textContent = "Папка задана параметром --out при запуске UI.";
        }
        bindProjectHeader();
        renderProjectSelect();
        bindPackPanel();
        bindFolderControls();
        renderPackPanel();
        renderTypeFilter();
        renderItemList();
        renderEditor();
        renderValidation();
        setupWeaponBuilder();
        // The weapon builder needs the base catalog (weapon stats, parts, prices).
        if (baseTab && !baseTab.hasState()) {
            Promise.resolve(baseTab.loadBase()).catch(() => {});
        }

        $("btnSave").addEventListener("click", () => {
            const saveBaseMode = state.activeTab === "base"
                || (state.activeTab === "model" && modelPreviewVM?.getState().source === "base");
            if (saveBaseMode && baseTab?.hasState()) {
                Promise.resolve(baseTab.saveBase()).then(() => {
                    syncModelPreviewContext();
                    modelPreviewView?.refresh();
                });
            } else {
                savePack().then((ok) => {
                    if (ok) {
                        syncModelPreviewContext();
                        modelPreviewView?.refresh();
                    }
                });
            }
        });
        $("btnPreview").addEventListener("click", () => {
            const previewBaseMode = state.activeTab === "base"
                || (state.activeTab === "model" && modelPreviewVM?.getState().source === "base");
            if (previewBaseMode && baseTab?.hasState()) baseTab.validateBase(true);
            else runCompile(true);
        });
        $("btnBuild").addEventListener("click", () => runCompile(false));
        $("btnAdd").addEventListener("click", addItem);
        $("btnDuplicate").addEventListener("click", duplicateItem);
        $("btnDelete").addEventListener("click", deleteItem);
        $("btnClosePreview").addEventListener("click", () => {
            state.previewPath = null;
            $("filePreview").classList.add("hidden");
            renderFiles();
        });
        $("itemSearch").addEventListener("input", renderItemList);
        $("itemTypeFilter").addEventListener("change", renderItemList);
        $("outDir").addEventListener("input", () => {
            state.outDir = $("outDir").value.trim();
            state.outDirTouched = state.outDir !== (describe.defaultOutDir ?? "");
            scheduleValidation();
        });
        scheduleValidation();
        refreshIconLists();
        refreshModelLists();
    } catch (error) {
        setFatal(`Не удалось загрузить интерфейс: ${error.message}`);
    }
}

start();
