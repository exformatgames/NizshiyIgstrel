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
