/**
 * igstrel-pack local UI — single-page ES module, no framework/build.
 * Edits pack.json in memory, validates through /api/validate (same core as CLI),
 * saves pack.json and compiles through /api/compile.
 */

import {
    addCaliber,
    adjustSlot,
    effectiveBranches,
    fireModeDisabledReason,
    normalizeRules,
    removeCaliber,
    setModifierValue,
    slotRows,
    slotsSummary,
    toggleBranch,
    toggleGrant,
    toggleModifier,
    toggleRule,
} from "/shared/model-ops.js";

const $ = (id) => document.getElementById(id);

const state = {
    openSections: {},
    typeStash: new WeakMap(),
    pack: null,
    packFile: "",
    describe: null,
    selectedIndex: -1,
    outDir: "",
    outDirTouched: false,
    dirty: false,
    validation: null,
    validationSeq: 0,
    validateTimer: null,
    iconLists: { pack: [], library: [], base: [] },
    previewPath: null,
};

const LOCALE_PARENTS = new Set(["name", "desc", "description", "nameTemplate"]);
const LABELS = {
    name: "Название",
    desc: "Описание",
    description: "Описание",
    icon: "Иконка",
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

function markDirty(dirty = true) {
    state.dirty = dirty;
    $("dirtyMark").classList.toggle("hidden", !dirty);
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
    const options = dynamicKey && Array.isArray(state.describe?.[dynamicKey])
        ? state.describe[dynamicKey]
        : (descriptor?.options ?? []);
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

function renderLocalizedField(container, { key, value, path, descriptor, onChange }) {
    const group = document.createElement("div");
    group.className = "span2 localized-group";
    const caption = document.createElement("span");
    caption.className = "group-caption";
    caption.textContent = descriptor?.required ? `${descriptor?.label || LABELS[key] || key} *` : (descriptor?.label || LABELS[key] || key);
    group.append(caption);
    const row = document.createElement("div");
    row.className = "row";
    for (const language of ["ru", "en"]) {
        const cell = document.createElement("div");
        cell.className = "field-control";
        cell.dataset.fieldKey = `${path}.${language}`;
        const label = document.createElement("span");
        label.className = "field-hint";
        label.textContent = language.toUpperCase();
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.value = value?.[language] ?? "";
        input.addEventListener("input", () => {
            const next = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : { ru: "", en: "" };
            if (input.value === "" && !descriptor?.required) {
                delete next[language];
            } else {
                next[language] = input.value;
            }
            onChange(next);
        });
        cell.append(label, input);
        row.append(cell);
    }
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

function renderBasicSection(container, item, info, index) {
    const topDescriptors = {
        type: state.describe.rootFields.type
            ? { ...state.describe.rootFields.type, options: state.describe.types.map((entry) => entry.id), label: "Тип детали" }
            : { kind: "select", label: "Тип детали", options: state.describe.types.map((entry) => entry.id), required: true },
        id: state.describe.rootFields.id ?? { kind: "string", label: "ID детали", required: true },
        name: state.describe.rootFields.name ?? { kind: "localized", label: "Название", required: true },
        desc: state.describe.rootFields.desc ?? { kind: "localized", label: "Описание" },
        price: state.describe.rootFields.price ?? { kind: "number", label: "Цена на станции, кр." },
        loot: state.describe.rootFields.loot ?? { kind: "json", label: "Лут (JSON)" },
    };
    const topKeys = info.topFields.filter((key) => key !== "icon" && key !== "params" && topDescriptors[key]);
    for (const key of topKeys) {
        const descriptor = topDescriptors[key];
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
        if (key === "loot") {
            const wrapper = document.createElement("div");
            wrapper.className = "span2 localized-group";
            const caption = document.createElement("span");
            caption.className = "group-caption";
            caption.textContent = "Лут (JSON): [{ container, weight }]";
            wrapper.append(caption);
            renderValueField(wrapper, {
                key,
                value: item[key],
                path: key,
                descriptor: { ...descriptor, kind: "json", label: "Лут (JSON)" },
                onChange: (next) => {
                    if (next === undefined) delete item[key];
                    else item[key] = next;
                    changed();
                },
                onChangeLive: () => changed(),
            });
            container.append(wrapper);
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
                    convertItemType(item, next);
                    changed();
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

    const fillOptions = (options, selected) => {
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
    };

    const refreshControls = () => {
        const current = item.icon;
        valueSelect.classList.toggle("hidden", mode === "placeholder" || mode === "file");
        customRow.classList.toggle("hidden", mode !== "file");
        if (mode === "base") {
            fillOptions(state.iconLists.base, current?.reuse);
        } else if (mode === "pack") {
            fillOptions(state.iconLists.pack, current?.file);
        } else if (mode === "library") {
            fillOptions(state.iconLists.library, current?.file);
        } else if (mode === "file") {
            textInput.value = current?.file ?? "";
        }
        updatePreview();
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
            setIcon({ file: state.iconLists.library[0] ?? "" });
        } else {
            setIcon({ file: "" });
        }
        refreshControls();
    });
    valueSelect.addEventListener("change", () => {
        if (mode === "base") {
            setIcon({ reuse: valueSelect.value });
        } else if (mode === "pack" || mode === "library") {
            setIcon({ file: valueSelect.value });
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

function renderPackPanel() {
    const pack = state.pack?.pack ?? {};
    $("packFile").textContent = state.packFile ?? "";
    $("packId").value = pack.id ?? "";
    $("packNameRu").value = pack.name?.ru ?? "";
    $("packNameEn").value = pack.name?.en ?? "";
    $("packDescRu").value = pack.description?.ru ?? "";
    $("packDescEn").value = pack.description?.en ?? "";
    $("packAuthor").value = pack.author ?? "";
    $("packVersion").value = pack.version ?? "";
}

function bindPackPanel() {
    const bind = (id, handler) => {
        $(id).addEventListener("input", () => {
            if (!state.pack?.pack) return;
            handler($(id).value);
            changed();
        });
    };
    bind("packId", (value) => { state.pack.pack.id = value; });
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
    bind("packAuthor", (value) => {
        if (value === "") delete state.pack.pack.author;
        else state.pack.pack.author = value;
    });
    bind("packVersion", (value) => {
        if (value === "") delete state.pack.pack.version;
        else state.pack.pack.version = value;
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

function renderItemList() {
    const list = $("itemList");
    const query = $("itemSearch").value.trim().toLowerCase();
    const typeFilter = $("itemTypeFilter").value;
    list.innerHTML = "";
    const items = state.pack?.items ?? [];
    $("itemsCount").textContent = `(${items.length})`;
    items.forEach((item, index) => {
        if (typeFilter && item.type !== typeFilter) return;
        const haystack = `${item.id ?? ""} ${item.name?.ru ?? ""} ${item.name?.en ?? ""} ${item.type ?? ""}`.toLowerCase();
        if (query && !haystack.includes(query)) return;
        const li = document.createElement("li");
        li.classList.toggle("selected", index === state.selectedIndex);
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
        list.append(li);
    });
}

const SECTION_META = {
    basic: { title: "Основное" },
    calibers: { title: "Калибры" },
    slots: { title: "Слоты" },
    rules: { title: "Правила" },
    modifiers: { title: "Модификаторы" },
    branches: { title: "Ветки" },
    grants: { title: "Разрешения" },
    params: { title: "Параметры" },
};

const SPECIAL_KINDS = new Set(["stringList", "slotCounts", "bodyRules", "modifiers", "checkList", "grants"]);
// `select` with dynamicOptions and plain `checkList` (options inline, no
// optionsKey) are special widgets rendered through renderSpecialField too.
const SPECIAL_FIELD_TO_SECTION = {
    calibers: "calibers",
    slots: "slots",
    rules: "rules",
    modifiers: "modifiers",
    branches: "branches",
    grants: "grants",
};

function sectionKeyForPath(fieldPath) {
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
    if (sectionKey === "calibers") {
        if (item.type === "magazine" || item.type === "mod") {
            return item.params?.caliberId || "не выбран";
        }
        const list = Array.isArray(params.calibers) ? params.calibers : [];
        return `${list.length}`;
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
        if (path.startsWith(`params.${sectionKey}`) || path === `params.${sectionKey}`) {
            count += 1;
        } else if (sectionKey === "calibers" && (path === "params.caliberId" || path.startsWith("params.caliberId."))) {
            count += 1;
        }
    }
    return count;
}

function createSectionContainer(sectionKey, defaultOpen, { item = null, index = -1, summaryText = "" } = {}) {
    const details = document.createElement("details");
    details.className = "form-section";
    details.dataset.section = sectionKey;
    details.open = sectionOpen(sectionKey, defaultOpen);
    const summary = document.createElement("summary");
    const title = document.createElement("span");
    title.className = "section-name";
    title.textContent = SECTION_META[sectionKey]?.title ?? sectionKey;
    summary.append(title);
    if (summaryText !== "") {
        const badge = document.createElement("span");
        badge.className = "section-summary muted";
        badge.textContent = summaryText;
        summary.append(badge);
    }
    if (item) {
        const errors = sectionErrorCount(sectionKey, item, index);
        if (errors > 0) {
            const errBadge = document.createElement("span");
            errBadge.className = "section-error";
            errBadge.textContent = `ошибок: ${errors}`;
            summary.append(errBadge);
        }
    }
    details.append(summary);
    details.addEventListener("toggle", () => {
        state.openSections[sectionKey] = details.open;
    });
    const body = document.createElement("div");
    body.className = "form form-grid section-body";
    details.append(body);
    return { details, body };
}

function renderSpecialField(container, key, value, path, descriptor, onChange, fieldKey) {
    switch (descriptor.kind) {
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
    const items = state.pack?.items ?? [];
    const item = items[state.selectedIndex];
    $("noSelection").classList.toggle("hidden", item !== undefined);
    $("itemEditor").classList.toggle("hidden", item === undefined);
    if (!item) {
        return;
    }
    const index = state.selectedIndex;
    const info = typeInfo(item.type);
    $("editorTitle").textContent = `${info?.title ?? item.type} · ${item.id || "(без id)"}`;
    const form = $("itemForm");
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
        const summary = created.details.querySelector(".section-summary");
        if (summary) {
            summary.textContent = sectionSummaryText(sectionKey, item, info);
        }
    };
    const defaultOpenBySection = {
        calibers: true,
        slots: true,
        rules: false,
        modifiers: false,
        branches: false,
        grants: false,
        params: true,
    };

    for (const [fullKey, descriptor] of Object.entries(info.fields ?? {})) {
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
    if (parsed.index !== state.selectedIndex && state.pack.items[parsed.index]) {
        state.selectedIndex = parsed.index;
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
        $("fileCount").textContent = `(${validation.files.length})`;
        for (const file of validation.files) {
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
    scheduleValidation();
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
    const base = { mod: "IgstrelModNew", body: "IgstrelBodyNew", battery: "IgstrelBatteryNew", magazine: "IgstrelMagNew", caliber: "NewCaliber", ammoType: "NewAmmo" }[type] ?? "NewItem";
    const id = uniqueId(base);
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
        return {
            type, id, name,
            params: {
                piercingN: 3,
                weightPerRound: 0.03,
                ammoPrefix: id,
            },
        };
    }
    return { type, id, name, params: {} };
}

function addItem() {
    const type = $("newItemType").value;
    if (!type || !state.pack) return;
    state.pack.items.push(newItemForType(type));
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
    const newId = uniqueId(`${copy.id}Copy`);
    copy.id = newId;
    if (copy.type === "caliber") {
        if (copy.params.ammoPrefix === undefined || copy.params.ammoPrefix === oldPrefix) {
            copy.params.ammoPrefix = newId;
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
    } catch (error) {
        setFatal(`Не удалось сохранить pack.json: ${error.message}`);
    }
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

async function start() {
    try {
        const [describe, loaded, icons] = await Promise.all([
            api("GET", "/api/describe"),
            api("GET", "/api/pack"),
            api("GET", "/api/icons"),
        ]);
        state.describe = describe;
        state.iconLists = { pack: icons.pack ?? [], library: icons.library ?? [], base: icons.base ?? [] };
        if (!loaded.ok) {
            setFatal(loaded.error || "Не удалось открыть pack.json.");
            return;
        }
        state.pack = loaded.pack;
        state.packFile = loaded.packFile;
        state.outDir = describe.defaultOutDir ?? "";
        $("outDir").value = state.outDir;
        if (describe.outFixed) {
            $("outDir").readOnly = true;
            $("outDirHint").textContent = "Папка задана параметром --out при запуске UI.";
        }
        bindPackPanel();
        renderPackPanel();
        renderTypeFilter();
        renderItemList();
        renderEditor();
        renderValidation();

        $("btnSave").addEventListener("click", savePack);
        $("btnPreview").addEventListener("click", () => runCompile(true));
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
        });
        scheduleValidation();
        refreshIconLists();
    } catch (error) {
        setFatal(`Не удалось загрузить интерфейс: ${error.message}`);
    }
}

start();
