/**
 * Pure editing helpers for pack items used by the local GUI.
 * They never touch the DOM or the network: forms call them, tests cover them.
 */

export const BODY_RULE_BOOLEANS = Object.freeze(["allowLoadedMagSwap", "batteryHotSwap"]);
export const FIRE_MODES = Object.freeze(["Single", "Auto"]);
export const FIRE_MODES_EMPTY_MESSAGE = "Нужно выбрать хотя бы один режим огня.";

export function defaultSlotCounts(slotTypes) {
    const result = {};
    for (const slotType of slotTypes) {
        result[slotType] = 0;
    }
    return result;
}

/** Known slot types first (contract order), then any extra keys from the data. */
export function slotRows(slots, knownSlots) {
    const source = slots && typeof slots === "object" && !Array.isArray(slots) ? slots : {};
    const rows = [];
    const seen = new Set();
    const safeCount = (key) => {
        const value = source[key];
        return Number.isInteger(value) && value >= 0 ? value : 0;
    };
    for (const key of knownSlots) {
        rows.push({ key, count: safeCount(key) });
        seen.add(key);
    }
    for (const key of Object.keys(source)) {
        if (!seen.has(key)) {
            rows.push({ key, count: safeCount(key) });
            seen.add(key);
        }
    }
    return rows;
}

/** Returns a new slots object with `key` changed by `delta`, never below zero. */
export function adjustSlot(slots, key, delta, knownSlots) {
    const result = defaultSlotCounts(knownSlots);
    const source = slots && typeof slots === "object" && !Array.isArray(slots) ? slots : {};
    for (const [slotKey, value] of Object.entries(source)) {
        if (Number.isInteger(value) && value >= 0) {
            result[slotKey] = value;
        }
    }
    if (!Object.hasOwn(result, key)) {
        result[key] = 0;
    }
    const next = result[key] + delta;
    result[key] = Math.max(0, Math.trunc(next));
    return result;
}

export function slotsSummary(slots, knownSlots) {
    return slotRows(slots, knownSlots)
        .filter((row) => row.count > 0)
        .map((row) => `${row.key} ${row.count}`)
        .join(" · ");
}

/** Trim and validate one caliber name to add to the list. */
export function addCaliber(list, raw) {
    const value = typeof raw === "string" ? raw.trim() : "";
    const current = Array.isArray(list) ? list.slice() : [];
    if (value === "") {
        return { list: current, error: "Введите название калибра." };
    }
    if (/\s/.test(value)) {
        return { list: current, error: "Название калибра не должно содержать пробелы." };
    }
    if (current.includes(value)) {
        return { list: current, error: `Калибр "${value}" уже добавлен.` };
    }
    current.push(value);
    return { list: current, error: null };
}

export function removeCaliber(list, index) {
    const current = Array.isArray(list) ? list.slice() : [];
    if (index >= 0 && index < current.length) {
        current.splice(index, 1);
    }
    return current;
}

export function normalizeRules(rules) {
    const source = rules && typeof rules === "object" && !Array.isArray(rules) ? rules : {};
    const result = {
        allowLoadedMagSwap: source.allowLoadedMagSwap === true,
        batteryHotSwap: source.batteryHotSwap === true,
        fireModes: [],
    };
    const modes = Array.isArray(source.fireModes) ? source.fireModes : ["Single"];
    for (const mode of FIRE_MODES) {
        if (modes.includes(mode)) {
            result.fireModes.push(mode);
        }
    }
    if (result.fireModes.length === 0) {
        result.fireModes.push("Single");
    }
    // Preserve unknown keys so hand-written pack.json data is not silently lost.
    for (const [key, value] of Object.entries(source)) {
        if (!Object.hasOwn(result, key)) {
            result[key] = value;
        }
    }
    return result;
}

/**
 * Toggle a body rule checkbox. Returns { rules, error }.
 * Fire modes can never become empty: turning off the only mode is refused.
 */
export function toggleRule(rules, key, value, knownRuleKeys = null) {
    const current = normalizeRules(rules);
    if (BODY_RULE_BOOLEANS.includes(key)) {
        current[key] = Boolean(value);
        return { rules: current, error: null };
    }
    if (key === "Single" || key === "Auto") {
        const has = current.fireModes.includes(key);
        if (value === true && !has) {
            current.fireModes = FIRE_MODES.filter((mode) => mode === key || current.fireModes.includes(mode));
            return { rules: current, error: null };
        }
        if (value === false && has) {
            const remaining = current.fireModes.filter((mode) => mode !== key);
            if (remaining.length === 0) {
                // Refuse: the only remaining fire mode stays on, UI shows the message.
                return { rules: current, error: FIRE_MODES_EMPTY_MESSAGE };
            }
            current.fireModes = FIRE_MODES.filter((mode) => remaining.includes(mode));
            return { rules: current, error: null };
        }
        return { rules: current, error: null };
    }
    if (knownRuleKeys === null || knownRuleKeys.has(key)) {
        current[key] = value;
        return { rules: current, error: null };
    }
    return { rules: current, error: null };
}

export function fireModeDisabledReason(rules, mode) {
    const current = normalizeRules(rules);
    if (!current.fireModes.includes(mode)) {
        return null;
    }
    const others = current.fireModes.filter((entry) => entry !== mode);
    if (others.length === 0) {
        return FIRE_MODES_EMPTY_MESSAGE;
    }
    return null;
}

export function modifiersSummary(modifiers) {
    const count = modifiers && typeof modifiers === "object" ? Object.keys(modifiers).length : 0;
    return count > 0 ? `${count}` : "";
}

export function toggleModifier(modifiers, key, enabled) {
    const result = {};
    const source = modifiers && typeof modifiers === "object" && !Array.isArray(modifiers) ? modifiers : {};
    let exists = false;
    for (const [entryKey, value] of Object.entries(source)) {
        if (entryKey === key) {
            exists = true;
            if (enabled) {
                result[entryKey] = value;
            }
        } else {
            result[entryKey] = value;
        }
    }
    if (enabled && !exists) {
        result[key] = 0;
    }
    return result;
}

export function setModifierValue(modifiers, key, value) {
    const result = {};
    const source = modifiers && typeof modifiers === "object" && !Array.isArray(modifiers) ? modifiers : {};
    for (const [entryKey, entryValue] of Object.entries(source)) {
        result[entryKey] = entryValue;
    }
    result[key] = value;
    return result;
}

export function toggleGrant(grants, key, enabled) {
    const result = {};
    const source = grants && typeof grants === "object" && !Array.isArray(grants) ? grants : {};
    for (const [entryKey, value] of Object.entries(source)) {
        result[entryKey] = value;
    }
    if (enabled) {
        result[key] = true;
    } else {
        delete result[key];
    }
    return result;
}

/**
 * Branches of a body: Pack spec treats missing `branches` as "all branches".
 * Returns the effective list and whether it is implicit (not set in JSON).
 */
export function effectiveBranches(branches, allBranches) {
    if (!Array.isArray(branches)) {
        return { list: allBranches.slice(), implicit: true };
    }
    const kept = allBranches.filter((branch) => branches.includes(branch));
    return { list: kept, implicit: false };
}

export function toggleBranch(branches, branch, checked, allBranches) {
    const { list } = effectiveBranches(branches, allBranches);
    const set = new Set(list);
    if (checked) {
        set.add(branch);
    } else {
        set.delete(branch);
    }
    return allBranches.filter((entry) => set.has(entry));
}

/* ---------------------- pack prefixes / ID rename / refs ---------------------- */

export const PREFIX_TAGS = Object.freeze({
    mod: "Mod",
    body: "Body",
    magazine: "Mag",
    battery: "Battery",
    caliber: "Caliber",
    ammoType: "Ammo",
});

/**
 * Types whose prefix is short (just the tag, no pack id): calibers and ammo
 * types are shared namespace IDs like `<Tag><Suffix>` (CaliberRifleH / AmmoSpecial).
 */
export const SHORT_PREFIX_TYPES = Object.freeze(["caliber", "ammoType"]);

/** Default prefix for a type in a pack: `<PackId><Tag>`, or `<Tag>` for short types. */
export function defaultPrefixForType(packId, type) {
    const tag = PREFIX_TAGS[type] ?? "Item";
    if (SHORT_PREFIX_TYPES.includes(type)) {
        return tag;
    }
    return `${packId}${tag}`;
}

/** True when the pack has ID prefixes enabled (new projects always do). */
export function hasPrefixes(pack) {
    return pack?.pack?.prefixes !== undefined && pack.pack.prefixes !== null
        && typeof pack.pack.prefixes === "object" && !Array.isArray(pack.pack.prefixes);
}

/**
 * Prefix map for a pack: pack.prefixes overrides defaults per type.
 * Legacy packs without `pack.prefixes` use empty prefixes (manual IDs).
 */
export function prefixMapForPack(pack) {
    const result = {};
    if (!hasPrefixes(pack)) {
        for (const type of Object.keys(PREFIX_TAGS)) {
            result[type] = "";
        }
        return result;
    }
    const packId = pack?.pack?.id ?? "";
    const explicit = pack.pack.prefixes;
    for (const type of Object.keys(PREFIX_TAGS)) {
        result[type] = typeof explicit[type] === "string" && explicit[type] !== ""
            ? explicit[type]
            : defaultPrefixForType(packId, type);
    }
    return result;
}

export function prefixForType(pack, type) {
    return prefixMapForPack(pack)[type];
}

/** Splits an ID into the prefix (from `prefix`) and editable suffix. */
export function splitId(prefix, id) {
    const value = typeof id === "string" ? id : "";
    if (prefix && value.startsWith(prefix)) {
        return { prefix, suffix: value.slice(prefix.length), matches: true };
    }
    return { prefix: prefix ?? "", suffix: value, matches: false };
}

/** Builds a full ID from prefix and suffix. */
export function composeId(prefix, suffix) {
    return `${prefix ?? ""}${suffix ?? ""}`;
}

/**
 * Renames an item ID and updates every in-pack reference to it.
 * Returns a new pack object (does not mutate the input).
 * References: body.calibers, magazine.caliberId, mod.caliberId,
 * mod.compatibleCalibers, mod.requiresAll/requiresAny/conflicts,
 * mod.compatibleBodies, caliber.ammo.types keys.
 */
export function renameItemId(pack, oldId, newId) {
    const result = JSON.parse(JSON.stringify(pack));
    if (!oldId || !newId || oldId === newId) {
        return result;
    }
    const renameList = (value) => {
        if (!Array.isArray(value)) {
            return value;
        }
        return value.map((entry) => (entry === oldId ? newId : entry));
    };
    const renameMapObject = (value, keepPrefix = false) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            return value;
        }
        const next = {};
        for (const [key, entry] of Object.entries(value)) {
            const renamedKey = !keepPrefix && key === oldId ? newId : key;
            next[renamedKey] = entry;
        }
        return next;
    };
    for (const item of result.items ?? []) {
        if (item.id === oldId) {
            item.id = newId;
        }
        const params = item.params;
        if (!params || typeof params !== "object") {
            continue;
        }
        if (item.type === "body") {
            params.calibers = renameList(params.calibers);
        } else if (item.type === "magazine") {
            if (params.caliberId === oldId) {
                params.caliberId = newId;
            }
        } else if (item.type === "mod") {
            if (params.caliberId === oldId) {
                params.caliberId = newId;
            }
            for (const field of ["requiresAll", "requiresAny", "conflicts", "compatibleBodies", "compatibleCalibers", "platforms"]) {
                if (field === "platforms") {
                    continue;
                }
                params[field] = renameList(params[field]);
            }
        } else if (item.type === "caliber") {
            if (params.ammo && typeof params.ammo === "object" && params.ammo.types) {
                params.ammo.types = renameMapObject(params.ammo.types);
            }
        } else if (item.type === "ammoType") {
            if (params.extends === oldId) {
                params.extends = newId;
            }
        }
    }
    return result;
}

/** Builds a list of { id, label } for all items of a type in a pack (reference pickers). */
export function itemChoices(pack, type) {
    return (pack?.items ?? [])
        .filter((item) => item && item.type === type && typeof item.id === "string" && item.id !== "")
        .map((item) => ({
            id: item.id,
            label: item.name?.ru || item.name?.en || item.id,
        }));
}

/**
 * Merges base contract choices (ids only or {id,label}) with pack items of a type
 * and returns a sorted, de-duplicated list of { id, label } for reference pickers.
 */
export function referenceChoices(describe, pack, refType) {
    const base = describe?.base ?? {};
    const source = refType === "mod" ? (base.mods ?? [])
        : refType === "body" ? (base.bodies ?? [])
            : refType === "caliber" ? (describe?.calibers ?? [])
                : [];
    const result = new Map();
    for (const entry of source) {
        if (typeof entry === "string") {
            result.set(entry, { id: entry, label: entry, source: "base" });
        } else if (entry && typeof entry.id === "string") {
            result.set(entry.id, { id: entry.id, label: entry.id, source: "base" });
        }
    }
    for (const choice of itemChoices(pack, refType)) {
        result.set(choice.id, { id: choice.id, label: choice.label, source: "pack" });
    }
    return [...result.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Reference picker options that are not selected yet. `selected` is the
 * current list value; newly added pack items are included immediately.
 */
export function availableReferenceChoices(describe, pack, refType, selected) {
    const picked = new Set(Array.isArray(selected) ? selected : []);
    return referenceChoices(describe, pack, refType).filter((entry) => !picked.has(entry.id));
}

/** Test helper: whether an ID begins with the pack prefix for its type. */
export function idHasPackPrefix(pack, type, id) {
    const prefix = prefixForType(pack, type);
    return prefix !== "" && typeof id === "string" && id.startsWith(prefix);
}

/**
 * Lists every in-pack reference to an ID (for the "find references" sanity check
 * and docs/tests). Returns array of { index, itemType, itemId, field }.
 */
export function referencesTo(pack, targetId) {
    const found = [];
    const items = pack?.items ?? [];
    items.forEach((item, index) => {
        const params = item.params;
        if (!params || typeof params !== "object") {
            return;
        }
        const arrays = [];
        if (item.type === "body") arrays.push(["calibers", params.calibers]);
        if (item.type === "mod") {
            arrays.push(["requiresAll", params.requiresAll], ["requiresAny", params.requiresAny],
                ["conflicts", params.conflicts], ["compatibleBodies", params.compatibleBodies],
                ["compatibleCalibers", params.compatibleCalibers]);
        }
        for (const [field, list] of arrays) {
            if (Array.isArray(list) && list.includes(targetId)) {
                found.push({ index, itemType: item.type, itemId: item.id, field });
            }
        }
        if (params.caliberId === targetId) {
            found.push({ index, itemType: item.type, itemId: item.id, field: "caliberId" });
        }
        if (item.type === "caliber" && params.ammo && typeof params.ammo === "object"
            && params.ammo.types && Object.hasOwn(params.ammo.types, targetId)) {
            found.push({ index, itemType: item.type, itemId: item.id, field: "ammo.types" });
        }
        if (item.type === "ammoType" && params.extends === targetId) {
            found.push({ index, itemType: item.type, itemId: item.id, field: "extends" });
        }
    });
    return found;
}

/** Adds a unique value to a list (returns new array + error message or null). */
export function addListItem(list, raw, itemLabel = "значение") {
    const current = Array.isArray(list) ? list.slice() : [];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (value === "") {
        return { list: current, error: `Введите ${itemLabel}.` };
    }
    if (current.includes(value)) {
        return { list: current, error: `"${value}" уже добавлено.` };
    }
    current.push(value);
    return { list: current, error: null };
}

export function removeListItem(list, index) {
    const current = Array.isArray(list) ? list.slice() : [];
    if (index >= 0 && index < current.length) {
        current.splice(index, 1);
    }
    return current;
}

/** Ensures a name is unique in a list of names by appending 2, 3, ... */
export function uniqueName(base, existing) {
    if (!existing.includes(base)) {
        return base;
    }
    let counter = 2;
    while (existing.includes(`${base}${counter}`)) {
        counter += 1;
    }
    return `${base}${counter}`;
}

/* ------------------------- virtual project folders ------------------------- */

/** Parent folder path of a virtual folder; "" means the project root. */
export function folderParent(folderPath) {
    if (typeof folderPath !== "string" || folderPath === "") {
        return "";
    }
    const slash = folderPath.lastIndexOf("/");
    return slash >= 0 ? folderPath.slice(0, slash) : "";
}

/** Last segment of a virtual folder path. */
export function folderBaseName(folderPath) {
    if (typeof folderPath !== "string" || folderPath === "") {
        return "";
    }
    const parent = folderParent(folderPath);
    return parent === "" ? folderPath : folderPath.slice(parent.length + 1);
}

export function folderDepth(folderPath) {
    if (typeof folderPath !== "string" || folderPath === "") {
        return 0;
    }
    return folderPath.split("/").length;
}

/** True when folderPath is ancestorPath itself or is inside it. */
export function isFolderInside(folderPath, ancestorPath) {
    if (typeof folderPath !== "string" || typeof ancestorPath !== "string" || ancestorPath === "") {
        return false;
    }
    return folderPath === ancestorPath || folderPath.startsWith(`${ancestorPath}/`);
}

export function normalizeFolderName(rawName) {
    return typeof rawName === "string" ? rawName.trim() : "";
}

/** Returns an error message for a new/renamed virtual folder name, or null. */
export function folderNameError(rawName, folders, parent = "", { ignorePath = null } = {}) {
    const name = normalizeFolderName(rawName);
    if (name === "") {
        return "Введите название папки.";
    }
    if (name === "." || name === ".." || name.includes("/") || name.includes("\\")
        || /[\u0000-\u001f\u007f]/.test(name)) {
        return "Название папки не должно содержать «/», «\\» или управляющие символы.";
    }
    if (name.length > 80) {
        return "Название папки слишком длинное (максимум 80 символов).";
    }
    const current = Array.isArray(folders) ? folders : [];
    const parentPath = typeof parent === "string" ? parent : "";
    if (parentPath !== "" && !current.includes(parentPath)) {
        return `Родительская папка "${parentPath}" не найдена.`;
    }
    const path = parentPath === "" ? name : `${parentPath}/${name}`;
    if (path !== ignorePath && current.includes(path)) {
        return `Папка "${path}" уже существует.`;
    }
    return null;
}

/** Adds a folder under parent ("" = root). Mutates nothing. */
export function addFolder(folders, parent, rawName) {
    const current = Array.isArray(folders) ? folders.slice() : [];
    const error = folderNameError(rawName, current, parent);
    if (error) {
        return { folders: current, path: null, error };
    }
    const name = normalizeFolderName(rawName);
    const parentPath = typeof parent === "string" ? parent : "";
    const path = parentPath === "" ? name : `${parentPath}/${name}`;
    current.push(path);
    return { folders: current, path, error: null };
}

/** Validates a slash-separated folder path (not existence). Returns null or an error. */
export function folderPathError(rawPath, folders = []) {
    if (typeof rawPath !== "string") {
        return "Введите путь папки.";
    }
    const trimmed = rawPath.trim();
    if (trimmed === "") {
        return "Введите путь папки.";
    }
    if (trimmed.includes("\\") || /[\u0000-\u001f\u007f]/.test(trimmed)) {
        return "Путь папки не должен содержать «\\» или управляющие символы.";
    }
    const segments = trimmed.split("/").map((segment) => segment.trim());
    if (trimmed.length > 240 || segments.some((segment) => segment === "")) {
        return "Путь папки должен состоять из непустых сегментов через «/».";
    }
    for (const segment of segments) {
        if (segment === "." || segment === "..") {
            return "Сегменты «.» и «..» недопустимы в пути папки.";
        }
        if (segment.length > 80) {
            return "Название папки слишком длинное (максимум 80 символов).";
        }
    }
    return null;
}

/**
 * Adds a path like "mods/bodies": missing parent folders are created too.
 * Returns { folders, path, added, error } without mutating the input.
 */
export function addFolderPath(folders, rawPath) {
    const current = Array.isArray(folders) ? folders.slice() : [];
    const error = folderPathError(rawPath, current);
    if (error) {
        return { folders: current, path: null, added: [], error };
    }
    const segments = rawPath.trim().split("/").map((segment) => segment.trim());
    const added = [];
    let path = "";
    for (const segment of segments) {
        path = path === "" ? segment : `${path}/${segment}`;
        if (!current.includes(path)) {
            current.push(path);
            added.push(path);
        }
    }
    if (added.length === 0) {
        return { folders: current, path, added, error: `Папка "${path}" уже существует.` };
    }
    return { folders: current, path, added, error: null };
}

/** Maps a folder path and all its descendants through an oldPath -> newPath rename. */
export function remapFolderPath(folderPath, oldPath, newPath) {
    if (typeof folderPath !== "string" || folderPath === "" || typeof oldPath !== "string" || oldPath === "") {
        return folderPath;
    }
    if (folderPath === oldPath) {
        return newPath;
    }
    if (folderPath.startsWith(`${oldPath}/`)) {
        return `${newPath}${folderPath.slice(oldPath.length)}`;
    }
    return folderPath;
}

/** Renames a folder (same parent) and its descendant folder paths. Mutates nothing. */
export function renameFolder(folders, oldPath, rawName) {
    const current = Array.isArray(folders) ? folders.slice() : [];
    if (typeof oldPath !== "string" || oldPath === "" || !current.includes(oldPath)) {
        return { folders: current, path: oldPath ?? null, error: `Папка "${oldPath ?? ""}" не найдена.` };
    }
    const parent = folderParent(oldPath);
    const error = folderNameError(rawName, current, parent, { ignorePath: oldPath });
    if (error) {
        return { folders: current, path: oldPath, error };
    }
    const name = normalizeFolderName(rawName);
    const newPath = parent === "" ? name : `${parent}/${name}`;
    if (newPath === oldPath) {
        return { folders: current, path: oldPath, error: null };
    }
    return {
        folders: current.map((path) => remapFolderPath(path, oldPath, newPath)),
        path: newPath,
        error: null,
    };
}

/** Removes a folder and all nested folders from the list (items are handled separately). */
export function deleteFolder(folders, targetPath) {
    const current = Array.isArray(folders) ? folders.slice() : [];
    if (typeof targetPath !== "string" || targetPath === "") {
        return current;
    }
    return current.filter((path) => path !== targetPath && !path.startsWith(`${targetPath}/`));
}

/** Folder path for an item after targetPath (and nested folders) is deleted: move to its parent. */
export function folderAfterDelete(folderPath, targetPath) {
    if (typeof folderPath !== "string" || folderPath === "") {
        return folderPath;
    }
    if (typeof targetPath !== "string" || targetPath === "") {
        return folderPath;
    }
    if (folderPath === targetPath || folderPath.startsWith(`${targetPath}/`)) {
        return folderParent(targetPath);
    }
    return folderPath;
}

/**
 * Builds the virtual project tree from pack.folders and pack.items.
 * Each folder node: { path, name, parent, depth, declared, folders: [], items: [{index,item}] }.
 * Missing parents/paths referenced by items become synthetic nodes (declared=false)
 * so an invalid hand-edited pack does not hide items from the tree.
 */
export function buildProjectTree(pack) {
    const roots = [];
    const rootItems = [];
    const byPath = new Map();
    const nodes = [];

    function ensureNode(path, declared) {
        const existing = byPath.get(path);
        if (existing) {
            if (declared) existing.declared = true;
            return existing;
        }
        const parentPath = folderParent(path);
        const parentNode = parentPath === "" ? null : ensureNode(parentPath, false);
        const node = {
            path,
            name: folderBaseName(path),
            parent: parentPath,
            depth: folderDepth(path),
            declared: Boolean(declared),
            folders: [],
            items: [],
        };
        byPath.set(path, node);
        nodes.push(node);
        if (parentNode) {
            parentNode.folders.push(node);
        } else {
            roots.push(node);
        }
        return node;
    }

    const declared = [];
    for (const rawPath of Array.isArray(pack?.folders) ? pack.folders : []) {
        if (typeof rawPath === "string" && rawPath !== "" && !declared.includes(rawPath)) {
            declared.push(rawPath);
        }
    }
    for (const path of declared) {
        ensureNode(path, true);
    }

    const items = Array.isArray(pack?.items) ? pack.items : [];
    items.forEach((item, index) => {
        const folder = typeof item?.folder === "string" && item.folder !== "" ? item.folder : "";
        if (folder === "") {
            rootItems.push({ index, item });
            return;
        }
        ensureNode(folder, false).items.push({ index, item });
    });

    return { roots, rootItems, byPath, nodes };
}

/** Declared virtual folders in tree (pre-order), for selects and dialogs. */
export function folderOptions(pack) {
    const tree = buildProjectTree(pack);
    const options = [];
    const walk = (node) => {
        if (node.declared) {
            options.push({ path: node.path, name: node.name, depth: node.depth });
        }
        for (const child of node.folders) {
            walk(child);
        }
    };
    for (const root of tree.roots) {
        walk(root);
    }
    return options;
}

/** Folder of an item as shown in the tree: "" = root, path, or null when item.folder is not a declared folder. */
export function declaredItemFolder(item, folders) {
    const folder = typeof item?.folder === "string" ? item.folder : "";
    if (folder === "") {
        return "";
    }
    return Array.isArray(folders) && folders.includes(folder) ? folder : null;
}

/**
 * Moves an item to a declared virtual folder ("" = project root) by editing item.folder.
 * Mutates item only on success. Returns { moved, from, to, error }.
 */
export function moveItemToFolder(item, targetFolder, folders) {
    if (!item || typeof item !== "object") {
        return { moved: false, from: "", to: "", error: "Деталь не найдена." };
    }
    const from = typeof item.folder === "string" ? item.folder : "";
    const to = typeof targetFolder === "string" ? targetFolder : "";
    const available = Array.isArray(folders) ? folders : [];
    if (to !== "" && !available.includes(to)) {
        return { moved: false, from, to, error: `Папка "${to}" не найдена в folders.` };
    }
    if (from === to) {
        return { moved: false, from, to, error: null };
    }
    if (to === "") {
        delete item.folder;
    } else {
        item.folder = to;
    }
    return { moved: true, from, to, error: null };
}

/* ------------------------------- loot editor ------------------------------- */

/** Containers recommended first for an item, by type/platform. Unknown names are appended by the caller. */
export function recommendedLootContainers(item, baseContainers) {
    const base = Array.isArray(baseContainers) ? baseContainers.slice() : [];
    const known = (list) => {
        const result = list.filter((name) => base.includes(name));
        for (const name of base) {
            if (!result.includes(name)) result.push(name);
        }
        return result;
    };
    const type = item?.type;
    const platform = item?.params?.platform;
    const mountOn = item?.params?.mountOn;
    if (type === "body") {
        if (platform === "pistol") {
            return known(["GunStorePistols", "PoliceStorageGuns", "ArmyStorageGuns", "GunStoreRifles", "GunStoreMagsAmmo", "ArmyStorageAmmunition"]);
        }
        return known(["GunStoreRifles", "ArmyStorageGuns", "PoliceStorageGuns", "GunStorePistols", "GunStoreMagsAmmo", "ArmyStorageAmmunition"]);
    }
    if (type === "magazine") {
        if (Array.isArray(mountOn) && mountOn.includes("pistol") && !mountOn.includes("rifle")) {
            return known(["GunStorePistols", "GunStoreMagsAmmo", "PoliceStorageGuns", "GunStoreRifles", "ArmyStorageGuns", "ArmyStorageAmmunition"]);
        }
        if (Array.isArray(mountOn) && mountOn.includes("pistol") && mountOn.includes("rifle")) {
            return known(["GunStoreMagsAmmo", "GunStoreRifles", "GunStorePistols", "ArmyStorageGuns", "PoliceStorageGuns", "ArmyStorageAmmunition"]);
        }
        return known(["GunStoreRifles", "GunStoreMagsAmmo", "ArmyStorageGuns", "PoliceStorageGuns", "GunStorePistols", "ArmyStorageAmmunition"]);
    }
    if (type === "battery") {
        return known(["GunStoreMagsAmmo", "GunStoreRifles", "GunStorePistols", "ArmyStorageGuns", "PoliceStorageGuns", "ArmyStorageAmmunition"]);
    }
    if (type === "ammoType") {
        return known(["GunStoreMagsAmmo", "GunStoreRifles", "GunStorePistols", "ArmyStorageAmmunition", "PoliceStorageGuns", "ArmyStorageGuns"]);
    }
    if (type === "mod") {
        if (item?.params?.slotType && item.params.slotType !== "mod") {
            return known(["ArmyStorageGuns", "GunStoreRifles", "GunStorePistols", "GunStoreMagsAmmo", "PoliceStorageGuns", "ArmyStorageAmmunition"]);
        }
        return known(["GunStoreMagsAmmo", "GunStoreRifles", "GunStorePistols", "PoliceStorageGuns", "ArmyStorageGuns", "ArmyStorageAmmunition"]);
    }
    return known([]);
}

/**
 * Rows for the loot editor: recommended containers first (marked), then the
 * remaining base containers, then any non-base containers already in loot.
 * Returns [{ container, weight|null, recommended }].
 */
export function lootEditorRows(item, baseContainers) {
    const loot = Array.isArray(item?.loot) ? item.loot : [];
    const weightByContainer = new Map();
    for (const entry of loot) {
        if (entry && typeof entry.container === "string") {
            weightByContainer.set(entry.container, typeof entry.weight === "number" ? entry.weight : null);
        }
    }
    const recommendedList = recommendedLootContainers(item, baseContainers);
    const rows = [];
    for (const container of recommendedList) {
        rows.push({ container, weight: weightByContainer.get(container) ?? null, recommended: true });
        weightByContainer.delete(container);
    }
    for (const container of weightByContainer.keys()) {
        rows.push({ container, weight: weightByContainer.get(container) ?? null, recommended: false });
    }
    return rows;
}

/** Sets a loot entry (weight > 0) or removes it (weight missing/invalid). Returns new array or undefined. */
export function setLootWeight(loot, container, weight) {
    const current = Array.isArray(loot) ? loot.map((entry) => ({ ...entry })) : [];
    const index = current.findIndex((entry) => entry && entry.container === container);
    const valid = typeof weight === "number" && Number.isFinite(weight) && weight > 0;
    if (!valid) {
        if (index >= 0) current.splice(index, 1);
    } else if (index >= 0) {
        current[index].weight = weight;
    } else {
        current.push({ container, weight });
    }
    return current.length > 0 ? current : undefined;
}

export function lootSummary(loot) {
    const count = Array.isArray(loot) ? loot.length : 0;
    return count > 0 ? String(count) : "";
}

/* ----------------------------- ammo type effects ----------------------------- */

function plainEffects(effects) {
    return effects && typeof effects === "object" && !Array.isArray(effects) ? effects : {};
}

/**
 * Choices for ammoType.params.extends: base ammo types (in contract order) plus
 * other ammo types of the pack. Excludes the item itself and any item that
 * already inherits from it (directly or transitively), so the picker cannot
 * create an extends cycle.
 */
export function ammoExtendsChoices(describe, pack, selfId) {
    const base = describe?.base ?? {};
    const info = base.ammoTypeInfo ?? {};
    const result = [];
    for (const id of base.ammoTypes ?? []) {
        const label = info[id]?.label?.ru || info[id]?.label?.en || id;
        result.push({ id, label: `${label} (${id})`, source: "base" });
    }
    const items = (pack?.items ?? []).filter((item) => item?.type === "ammoType"
        && typeof item.id === "string" && item.id !== "" && item.id !== selfId);
    const byId = new Map(items.map((item) => [item.id, item]));
    const inheritsFromSelf = (item) => {
        const seen = new Set();
        let current = item;
        while (current && !seen.has(current.id)) {
            seen.add(current.id);
            const parent = current.params?.extends;
            if (parent === selfId) {
                return true;
            }
            current = typeof parent === "string" ? byId.get(parent) : undefined;
        }
        return false;
    };
    for (const item of items) {
        if (inheritsFromSelf(item)) {
            continue;
        }
        const name = item.name?.ru || item.name?.en || item.id;
        result.push({ id: item.id, label: `${item.id} — ${name}`, source: "pack" });
    }
    return result;
}

/**
 * Effective effect values inherited by an ammo type from its `extends` chain
 * (defaults -> root parent -> ... -> immediate parent), excluding its own
 * `effects`. Used for placeholders, checkbox state and sparse override logic.
 */
export function resolveAmmoInheritedEffects(describe, pack, item) {
    const base = describe?.base ?? {};
    const defaults = plainEffects(base.ammoEffectDefaults);
    const baseEffects = plainEffects(base.ammoTypeEffects);
    const baseIds = new Set(Array.isArray(base.ammoTypes) && base.ammoTypes.length > 0
        ? base.ammoTypes : Object.keys(baseEffects));
    const packTypes = new Map();
    for (const entry of pack?.items ?? []) {
        if (entry?.type === "ammoType" && typeof entry.id === "string") {
            packTypes.set(entry.id, entry);
        }
    }
    const chain = [];
    const seen = new Set();
    if (typeof item?.id === "string") {
        seen.add(item.id);
    }
    let currentId = typeof item?.params?.extends === "string" && item.params.extends !== ""
        ? item.params.extends : undefined;
    while (currentId !== undefined && !seen.has(currentId)) {
        seen.add(currentId);
        if (baseIds.has(currentId)) {
            chain.push(baseEffects[currentId]);
            break;
        }
        const parent = packTypes.get(currentId);
        if (!parent) {
            break;
        }
        chain.push(parent.params?.effects);
        const next = parent.params?.extends;
        currentId = typeof next === "string" && next !== "" ? next : undefined;
    }
    const result = { ...defaults };
    const apply = (effects) => {
        for (const [key, value] of Object.entries(plainEffects(effects))) {
            if (!Object.hasOwn(defaults, key)) {
                continue;
            }
            if (typeof value !== typeof defaults[key]) {
                continue;
            }
            if (typeof value === "number" && !Number.isFinite(value)) {
                continue;
            }
            result[key] = value;
        }
    };
    // chain is nearest-parent-first; apply root -> immediate parent so the
    // nearest parent wins.
    for (let index = chain.length - 1; index >= 0; index -= 1) {
        apply(chain[index]);
    }
    return result;
}

/** Summary text for the "Эффекты патрона" section header. */
export function ammoEffectsSummary(params) {
    const effects = plainEffects(params?.effects);
    const count = Object.keys(effects).length;
    const parent = typeof params?.extends === "string" && params.extends !== "" ? params.extends : null;
    const parts = [];
    if (parent) {
        parts.push(`от ${parent}`);
    }
    if (count > 0) {
        parts.push(`своих: ${count}`);
    }
    return parts.length > 0 ? parts.join(" · ") : "по умолчанию";
}

/** Sets or removes (value === undefined) one effect key. Returns new effects or undefined when empty. */
export function setAmmoEffect(effects, key, value) {
    const result = { ...plainEffects(effects) };
    if (value === undefined || value === null) {
        delete result[key];
    } else {
        result[key] = value;
    }
    return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Toggle a boolean effect (checkbox = effective value). When the new value
 * equals the inherited value the explicit override is removed; otherwise it is
 * stored. This lets a child disable an inherited true (e.g. explosionFalloff).
 */
export function toggleAmmoBoolEffect(effects, key, nextValue, inheritedValue) {
    const value = nextValue === true;
    if (value === (inheritedValue === true)) {
        return setAmmoEffect(effects, key, undefined);
    }
    return setAmmoEffect(effects, key, value);
}

/** Immediate client-side diagnostic for a numeric effect value (server re-validates). */
export function ammoEffectInputIssue(meta, value) {
    if (meta?.kind !== "number" || typeof value !== "number" || !Number.isFinite(value)) {
        return null;
    }
    if (meta.integer && !Number.isInteger(value)) {
        return "Ожидается целое число.";
    }
    if (typeof meta.min === "number" && Number.isFinite(meta.min) && value < meta.min) {
        return `Минимум: ${meta.min}.`;
    }
    if (typeof meta.max === "number" && Number.isFinite(meta.max) && value > meta.max) {
        return `Максимум: ${meta.max}.`;
    }
    return null;
}

/** Placeholder for an empty effect input: inherited value (or default/explode). */
export function ammoEffectPlaceholder(meta, inheritedValue) {
    if (meta?.kind === "string") {
        const text = typeof inheritedValue === "string" ? inheritedValue : "";
        return text === "" ? (meta.placeholder || "explode") : text;
    }
    if (inheritedValue === undefined) {
        return meta?.default === undefined ? "" : String(meta.default);
    }
    return String(inheritedValue);
}

/* ------------------------------ 3D model helpers ------------------------------ */

export const MODEL_TARGET_LABELS = Object.freeze({
    static: "StaticModel",
    world: "WorldStaticModel",
    both: "StaticModel + WorldStaticModel",
});

/** Human-readable target for a model block (defaults to both, as in schema). */
export function modelTargetLabel(target) {
    return MODEL_TARGET_LABELS[target] ?? MODEL_TARGET_LABELS.both;
}

/** UI state for the target selector: mode ("static"|"world") + "both" checkbox. */
export function modelTargetForUi(model) {
    const target = model && typeof model === "object" ? model.target : undefined;
    if (target === "static" || target === "world") {
        return { target, both: false };
    }
    return { target: "static", both: true };
}

/** "file" for a new FBX model, "reuse" for an existing game/base model name. */
export function modelModeForUi(model) {
    if (model && typeof model === "object" && model.file === undefined && typeof model.reuse === "string") {
        return "reuse";
    }
    return "file";
}

/** Short summary text for the "3D-модель" section header. */
export function modelSummary(model) {
    if (model === undefined || model === null) {
        return "нет";
    }
    if (typeof model !== "object" || Array.isArray(model)) {
        return "некорректно";
    }
    const target = modelTargetLabel(model.target);
    if (modelModeForUi(model) === "reuse") {
        return model.reuse === "" ? `reuse · ${target}` : `reuse: ${model.reuse} · ${target}`;
    }
    const file = typeof model.file === "string" && model.file !== ""
        ? model.file.split("/").pop()
        : "файл не выбран";
    return `${file} · ${target}`;
}

/** Parses the raw attachment JSON field; empty text means "no attachment". */
export function parseAttachmentJson(text) {
    const trimmed = String(text ?? "").trim();
    if (trimmed === "") {
        return { ok: true, value: undefined };
    }
    try {
        return { ok: true, value: JSON.parse(trimmed) };
    } catch (cause) {
        return { ok: false, error: `Некорректный JSON: ${cause.message}` };
    }
}

/** Pretty-prints attachment for the textarea (empty string when absent). */
export function formatAttachmentJson(attachment) {
    if (attachment === undefined || attachment === null) {
        return "";
    }
    try {
        return JSON.stringify(attachment, null, 2);
    } catch {
        return "";
    }
}
