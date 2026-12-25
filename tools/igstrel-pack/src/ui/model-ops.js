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
