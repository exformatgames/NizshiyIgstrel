/**
 * igstrel-pack local UI — single-page ES module, no framework/build.
 * Edits pack.json in memory, validates through /api/validate (same core as CLI),
 * saves pack.json and compiles through /api/compile.
 */

const $ = (id) => document.getElementById(id);

const state = {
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

function renderTopFields(container, item, info) {
    const topDescriptors = {
        type: state.describe.rootFields.type
            ? { ...state.describe.rootFields.type, options: state.describe.types.map((entry) => entry.id), label: "Тип детали" }
            : { kind: "select", label: "Тип детали", options: state.describe.types.map((entry) => entry.id), required: true },
        id: state.describe.rootFields.id ?? { kind: "string", label: "ID детали", required: true },
        name: state.describe.rootFields.name ?? { kind: "localized", label: "Название", required: true },
        desc: state.describe.rootFields.desc ?? { kind: "localized", label: "Описание" },
        price: state.describe.rootFields.price ?? { kind: "number", label: "Цена на станции, кр." },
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
        const wrapper = document.createElement("div");
        wrapper.className = key === "type" ? "" : "span2";
        const thisDescriptor = key === "type" ? { ...descriptor, options: state.describe.types.map((entry) => entry.id) } : descriptor;
        renderValueField(wrapper, {
            key,
            value: item[key],
            path: key,
            descriptor: { ...thisDescriptor, options: thisDescriptor.options },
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
}

function convertItemType(item, nextType) {
    const info = typeInfo(nextType);
    if (!info) {
        return;
    }
    const allowed = new Set(info.topFields);
    for (const key of Object.keys(item)) {
        if (key === "type" || key === "params") {
            continue;
        }
        if (!allowed.has(key) && !key.startsWith("x-unknown-")) {
            item[`x-unknown-${key}`] = item[key];
            delete item[key];
        }
    }
    for (const key of Object.keys(item)) {
        if (key.startsWith("x-unknown-")) {
            const original = key.slice("x-unknown-".length);
            if (allowed.has(original)) {
                item[original] = item[key];
                delete item[key];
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

function renderEditor() {
    const items = state.pack?.items ?? [];
    const item = items[state.selectedIndex];
    $("noSelection").classList.toggle("hidden", item !== undefined);
    $("itemEditor").classList.toggle("hidden", item === undefined);
    if (!item) {
        return;
    }
    const info = typeInfo(item.type);
    $("editorTitle").textContent = `${info?.title ?? item.type} · ${item.id || "(без id)"}`;
    const form = $("itemForm");
    form.innerHTML = "";
    form.className = "form form-grid";
    if (!item.params || typeof item.params !== "object" || Array.isArray(item.params)) {
        item.params = {};
    }

    renderTopFields(form, item, info);
    if (info.topFields.includes("icon")) {
        renderIconEditor(form, item, info);
    }

    const section = document.createElement("div");
    section.className = "section-title";
    section.textContent = "Параметры";
    form.append(section);

    for (const [fullKey, descriptor] of Object.entries(info.fields ?? {})) {
        const key = fullKey.startsWith("params.") ? fullKey.slice("params.".length) : fullKey;
        const path = `params.${key}`;
        if (isComplexValue(item.params[key]) || descriptor.kind === "json") {
            const wrapper = document.createElement("div");
            wrapper.className = "span2";
            renderValueField(wrapper, {
                key,
                value: item.params[key],
                path,
                descriptor,
                onChange: (next) => {
                    if (next === undefined) delete item.params[key];
                    else item.params[key] = next;
                    changed();
                },
                onChangeLive: () => changed(),
            });
            form.append(wrapper);
        } else if (typeof item.params[key] === "boolean" || (item.params[key] === undefined && descriptor.kind === "boolean")) {
            const wrapper = document.createElement("div");
            wrapper.className = "span2";
            renderValueField(wrapper, {
                key,
                value: item.params[key],
                path,
                descriptor,
                onChange: (next) => {
                    if (next === undefined) delete item.params[key];
                    else item.params[key] = next;
                    changed();
                },
            });
            form.append(wrapper);
        } else {
            const wrapper = document.createElement("div");
            wrapper.className = "span2";
            renderValueField(wrapper, {
                key,
                value: item.params[key],
                path,
                descriptor,
                onChange: (next) => {
                    if (next === undefined) delete item.params[key];
                    else item.params[key] = next;
                    changed();
                },
                onChangeLive: () => changed(),
            });
            form.append(wrapper);
        }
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
            control.querySelectorAll("input, textarea, select").forEach((input) => {
                input.classList.add("invalid");
                input.title = issue.message;
            });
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
    let node = document.querySelector(`#itemForm [data-field-key="${CSS.escape(fieldKey)}"]`);
    if (!node) {
        node = document.querySelector(`#itemForm [data-field-key="${CSS.escape(fieldKey.split(".")[0])}"]`);
    }
    if (node) {
        node.scrollIntoView({ block: "center", behavior: "smooth" });
        node.querySelector("input, textarea, select")?.focus();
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
    return state.pack.items.some((item) => item.id === candidate
        || (item.type === "caliber" && item.params?.magazine?.id === candidate));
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
    const base = { mod: "IgstrelModNew", body: "IgstrelBodyNew", battery: "IgstrelBatteryNew", caliber: "NewCaliber", ammoType: "NewAmmo" }[type] ?? "NewItem";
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
    if (type === "caliber") {
        const magId = uniqueId(`IgstrelMag${id}`);
        return {
            type, id, name,
            params: {
                piercingN: 3,
                weightPerRound: 0.03,
                ammoPrefix: id,
                magazine: {
                    id: magId,
                    name: { ru: `Магазин (${id})`, en: `Magazine (${id})` },
                    capacity: 3,
                    weight: 0.4,
                },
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
    const oldMagId = copy.type === "caliber" ? copy.params?.magazine?.id : null;
    const newId = uniqueId(`${copy.id}Copy`);
    copy.id = newId;
    if (copy.type === "caliber") {
        if (oldMagId) {
            copy.params.magazine.id = uniqueId(`${oldMagId}Copy`);
        }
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
