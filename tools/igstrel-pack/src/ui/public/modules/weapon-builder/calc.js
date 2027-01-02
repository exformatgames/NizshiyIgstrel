/**
 * Weapon builder: pure calculation layer (WB-2).
 *
 * Every formula here is a 1:1 port of the shared Lua runtime:
 *   - collectModifiers / computeEffective / weight   <- IgstrelStats.lua
 *   - shot cost / energy allocation / sources        <- IgstrelEnergy.lua
 *   - magazine weight / R-swap duration              <- IgstrelMagazines.lua
 *   - ammo effects chain / pierce count              <- IgstrelAmmo.lua, IgstrelImpact.lua
 *   - sanitization (body/caliber/mods/fire mode)     <- IgstrelState.lua (fillDefaults/sanitizeMods)
 *   - mod availability reasons                       <- IgstrelInstall.lua (canInstall)
 *   - install/remove/body-swap prices                <- IgstrelEconomy.lua, IgstrelServer.lua
 *   - derived (estimated) metrics                    <- docs/WEAPON_BUILDER_PLAN.md §3.5
 *
 * The Kahlua parity test (test/weapon-builder-calc-parity.test.js +
 * test/lua/calc_parity_spec.lua) runs the same builds through the real Lua
 * modules; when a Lua formula changes, calc.js and the parity test must be
 * updated together.
 *
 * Pure ESM, no DOM, no Node imports.
 */

import {
    AMMO_EFFECT_DEFAULTS,
    CONFIG_SCALAR_DEFAULTS,
    ECONOMY_SCALAR_DEFAULTS,
    catalogDisplayName,
} from "./data.js";

/** Mirrors IgstrelStats.PARAMS (except `weight`, which has its own formula). */
export const STAT_PARAMS = Object.freeze({
    minDamage: Object.freeze({ kind: "float", min: 0.01 }),
    maxDamage: Object.freeze({ kind: "float", min: 0.01 }),
    recoilDelay: Object.freeze({ kind: "int", min: 4 }),
    aimingTime: Object.freeze({ kind: "int", min: 10 }),
    conditionMax: Object.freeze({ kind: "int", min: 1 }),
    conditionLowerChance: Object.freeze({ kind: "int", min: 1 }),
    soundRadius: Object.freeze({ kind: "int", min: 0 }),
    soundVolume: Object.freeze({ kind: "int", min: 0 }),
    soundGain: Object.freeze({ kind: "float", min: 0.0 }),
    maxRange: Object.freeze({ kind: "float", min: 1.0 }),
    minRange: Object.freeze({ kind: "float", min: 0.0 }),
    hitChance: Object.freeze({ kind: "int", min: 1, max: 100 }),
    minAngle: Object.freeze({ kind: "float", min: 0.0, max: 1.0 }),
    criticalChance: Object.freeze({ kind: "float", min: 0.0, max: 100.0 }),
    critDmgMultiplier: Object.freeze({ kind: "float", min: 1.0 }),
    knockdownMod: Object.freeze({ kind: "float", min: 0.0 }),
    pushBackMod: Object.freeze({ kind: "float", min: 0.0 }),
});

export const STAT_KEYS = Object.freeze(Object.keys(STAT_PARAMS));

/** Exact list of IgstrelStats.computeEffective outputs (key -> modifier key). */
export const EFFECTIVE_MODIFIER_MAP = Object.freeze({
    minDamage: "damagePercent",
    maxDamage: "damagePercent",
    recoilDelay: "recoilDelayPercent",
    aimingTime: "aimingTimePercent",
    conditionMax: "durabilityPercent",
    conditionLowerChance: "wearPercent",
    soundRadius: "noisePercent",
    soundVolume: "noisePercent",
    soundGain: "noisePercent",
    maxRange: "rangePercent",
    minRange: "rangePercent",
    hitChance: "hitChancePercent",
    minAngle: "spreadPercent",
    criticalChance: "critChancePercent",
    critDmgMultiplier: "critDamagePercent",
    knockdownMod: "knockdownPercent",
    pushBackMod: "knockdownPercent",
});

export const DEFAULT_FIRE_MODE = "Single";
const FLAT_MODIFIER_KEYS = new Set(["energyFlat", "weightFlat"]);

/* ------------------------------ small helpers ------------------------------ */

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Lua `tonumber(value)`: numbers and numeric strings; null otherwise. */
function toNumber(value) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return null;
}

/** Lua `toInt(value, default)`: floor(tonumber(value)) or default. */
function toInt(value, fallback = 0) {
    const number = toNumber(value);
    return number === null ? fallback : Math.floor(number);
}

/** Lua `clampInt(value, min, max)`. */
function clampInt(value, minValue, maxValue) {
    let number = toInt(value, minValue);
    if (number < minValue) number = minValue;
    if (number > maxValue) number = maxValue;
    return number;
}

/* ------------------------------ rounding ------------------------------ */

/** IgstrelStats local `round(value, "int")`. */
export function roundInt(value) {
    return Math.floor(value + 0.5);
}

/** IgstrelStats local `round(value, "float")`. */
export function roundFloat(value) {
    return Math.floor(value * 1000 + 0.5) / 1000;
}

/** IgstrelMagazines local `roundWeight(value)`. */
export function roundWeight(value) {
    return Math.floor((toNumber(value) ?? 0) * 1000 + 0.5) / 1000;
}

/** Rounds with the kind from STAT_PARAMS (int -> floor(v+0.5), float -> 0.001). */
export function roundStat(value, kind) {
    return kind === "int" ? roundInt(value) : roundFloat(value);
}

function clampStat(value, spec) {
    let result = value;
    if (spec.min !== undefined && result < spec.min) result = spec.min;
    if (spec.max !== undefined && result > spec.max) result = spec.max;
    return result;
}

/** IgstrelStats.writeParam: round first, then clamp to PARAMS min/max. */
export function finalizeStat(key, value) {
    const spec = STAT_PARAMS[key];
    if (!spec) return value;
    if (typeof value !== "number" || !Number.isFinite(value)) return value;
    return clampStat(roundStat(value, spec.kind), spec);
}

/** Applies finalizeStat to every effective stat; missing (null) values stay null. */
export function finalizeEffective(effective) {
    const result = {};
    if (!isObject(effective)) return result;
    for (const key of STAT_KEYS) {
        const value = effective[key];
        result[key] = typeof value === "number" && Number.isFinite(value) ? finalizeStat(key, value) : null;
    }
    return result;
}

/* ------------------------------ modifiers ------------------------------ */

function modifierPercent(modifiers, key) {
    const entry = modifiers?.[key];
    return typeof entry?.percent === "number" ? entry.percent : 0;
}

function modifierFlat(modifiers, key) {
    const entry = modifiers?.[key];
    return typeof entry?.flat === "number" ? entry.flat : 0;
}

function addModifiersSource(result, source) {
    if (!isObject(source)) return;
    for (const [key, value] of Object.entries(source)) {
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        let entry = result[key];
        if (!entry) {
            entry = { percent: 0, flat: 0 };
            result[key] = entry;
        }
        if (FLAT_MODIFIER_KEYS.has(key)) entry.flat += value;
        else entry.percent += value;
    }
}

/**
 * IgstrelStats.collectModifiers(mods, extraModifiers):
 * body modifiers first, then installed mods; flat keys (energyFlat/weightFlat)
 * go to `flat`, everything else is a percent. Returns key -> { percent, flat }.
 *
 * `selection` is `{ bodyId, mods }` (a build or a sanitized build).
 */
export function collectModifiers(catalog, selection = {}) {
    const result = {};
    const bodyId = selection?.bodyId ?? null;
    const body = bodyId && catalog?.bodies ? catalog.bodies[bodyId] : null;
    addModifiersSource(result, body?.modifiers);

    const activeMods = isObject(selection?.mods) ? selection.mods : {};
    const modsCatalog = isObject(catalog?.mods) ? catalog.mods : {};
    const order = Array.isArray(catalog?.modOrder) && catalog.modOrder.length > 0
        ? catalog.modOrder
        : Object.keys(modsCatalog);
    const seen = new Set();
    for (const modId of order) {
        if (!activeMods[modId]) continue;
        seen.add(modId);
        addModifiersSource(result, modsCatalog[modId]?.modifiers);
    }
    // Mods installed via keys outside ORDER still contribute in Lua (pairs(mods)).
    for (const modId of Object.keys(activeMods)) {
        if (seen.has(modId) || !activeMods[modId]) continue;
        addModifiersSource(result, modsCatalog[modId]?.modifiers);
    }
    return result;
}

/* ------------------------------ effective stats ------------------------------ */

function applyPercent(base, percent) {
    if (base === null || base === undefined) return null;
    return base * (1 + (percent ?? 0) / 100);
}

/**
 * IgstrelStats.computeEffective(base, modifiers) — raw effective values
 * (no rounding/clamping; finalizeEffective applies writeParam rounding).
 */
export function computeEffective(baseStats, modifiers) {
    const base = isObject(baseStats) ? baseStats : {};
    const mods = isObject(modifiers) ? modifiers : {};
    const effective = {};
    for (const [baseKey, modKey] of Object.entries(EFFECTIVE_MODIFIER_MAP)) {
        const value = base[baseKey];
        if (typeof value !== "number" || !Number.isFinite(value)) {
            effective[baseKey] = null;
            continue;
        }
        effective[baseKey] = applyPercent(value, modifierPercent(mods, modKey)) + modifierFlat(mods, modKey);
    }
    return effective;
}

/* ------------------------------ bodies: slots / rules ------------------------------ */

/** IgstrelBodies.getSlots(body). */
export function getBodySlots(catalog, bodyId) {
    const slots = { magazine: 0, battery: 0, mod: 0 };
    const raw = bodyId && catalog?.bodies ? catalog.bodies[bodyId]?.slots : null;
    if (!isObject(raw)) return slots;
    for (const [slotType, value] of Object.entries(raw)) {
        const number = toNumber(value);
        slots[slotType] = number !== null && number > 0 ? Math.floor(number) : 0;
    }
    return slots;
}

/** IgstrelBodies.getRules(body). */
export function getBodyRules(catalog, bodyId) {
    const rules = { allowLoadedMagSwap: false, batteryHotSwap: false, fireModes: [DEFAULT_FIRE_MODE] };
    const raw = bodyId && catalog?.bodies ? catalog.bodies[bodyId]?.rules : null;
    if (!isObject(raw)) return rules;
    if (raw.allowLoadedMagSwap !== undefined) rules.allowLoadedMagSwap = raw.allowLoadedMagSwap === true;
    if (raw.batteryHotSwap !== undefined) rules.batteryHotSwap = raw.batteryHotSwap === true;
    if (Array.isArray(raw.fireModes) && raw.fireModes.length > 0) {
        const modes = [];
        for (const mode of raw.fireModes) {
            if ((mode === "Single" || mode === "Auto") && !modes.includes(mode)) modes.push(mode);
        }
        if (modes.length > 0) {
            if (!modes.includes("Single")) modes.unshift("Single");
            rules.fireModes = modes;
        }
    }
    return rules;
}

/** IgstrelStats.getFireModes(state). */
export function getFireModes(catalog, bodyId) {
    return getBodyRules(catalog, bodyId).fireModes;
}

/** IgstrelStats.isFireModeSupported(state, mode). */
export function isFireModeSupported(catalog, bodyId, mode) {
    if (mode !== "Single" && mode !== "Auto") return false;
    return getFireModes(catalog, bodyId).includes(mode);
}

/** IgstrelInstall.canHotSwapBattery(state): body rule OR a mod granting batteryHotSwap. */
export function batteryHotSwap(catalog, build = {}) {
    if (getBodyRules(catalog, build?.bodyId).batteryHotSwap) return true;
    const activeMods = isObject(build?.mods) ? build.mods : {};
    const modsCatalog = isObject(catalog?.mods) ? catalog.mods : {};
    for (const [modId, installed] of Object.entries(activeMods)) {
        if (!installed) continue;
        if (modsCatalog[modId]?.grants?.batteryHotSwap === true) return true;
    }
    return false;
}

/* ------------------------------ weight ------------------------------ */

/**
 * IgstrelMagazines.getWeightForData(data):
 * roundWeight(baseWeight + ammo * caliber.weightPerRound).
 */
export function magazineWeight(catalog, magazineId, ammo = 0) {
    const mag = magazineId && catalog?.magazines ? catalog.magazines[magazineId] : null;
    if (!mag) return 0;
    const caliber = mag.caliberId && catalog?.calibers ? catalog.calibers[mag.caliberId] : null;
    const perRound = finiteNumber(caliber?.weightPerRound) ?? 0;
    const baseWeight = finiteNumber(mag.baseWeight) ?? 0;
    const rounds = toNumber(ammo) ?? 0;
    return roundWeight(baseWeight + rounds * perRound);
}

/**
 * IgstrelStats.collectParts(weapon, state) without a live weapon: body + mods
 * (IgstrelMods.list() order) + magazines per body slot + batteries per slot.
 */
export function collectWeightParts(catalog, build = {}) {
    const parts = [];
    const body = build?.bodyId && catalog?.bodies ? catalog.bodies[build.bodyId] : null;
    if (body && typeof body.weight === "number" && Number.isFinite(body.weight)) {
        parts.push({ kind: "body", id: body.id ?? build.bodyId, weight: body.weight });
    }
    const activeMods = isObject(build?.mods) ? build.mods : {};
    const modsCatalog = isObject(catalog?.mods) ? catalog.mods : {};
    const order = Array.isArray(catalog?.modOrder) && catalog.modOrder.length > 0
        ? catalog.modOrder
        : Object.keys(modsCatalog);
    for (const modId of order) {
        if (!activeMods[modId]) continue;
        const mod = modsCatalog[modId];
        if (mod && typeof mod.weight === "number" && Number.isFinite(mod.weight)) {
            parts.push({ kind: "mod", id: modId, weight: mod.weight });
        }
    }
    const slots = getBodySlots(catalog, build?.bodyId);
    const magazines = isObject(build?.magazines) ? build.magazines : {};
    for (let index = 1; index <= slots.magazine; index += 1) {
        const entry = magazines[index];
        if (!entry) continue;
        const mag = catalog?.magazines ? catalog.magazines[entry.magId] : null;
        if (!mag) continue;
        parts.push({
            kind: "magazine",
            slot: `IgstrelMag${index}`,
            slotIndex: index,
            id: mag.id ?? entry.magId,
            weight: magazineWeight(catalog, entry.magId, entry.ammo ?? 0),
        });
    }
    const batteries = isObject(build?.batteries) ? build.batteries : {};
    for (let index = 1; index <= slots.battery; index += 1) {
        const entry = batteries[index];
        if (!entry) continue;
        const battery = catalog?.batteries ? catalog.batteries[entry.batteryId] : null;
        if (!battery || typeof battery.weight !== "number" || !Number.isFinite(battery.weight)) continue;
        parts.push({
            kind: "battery",
            slot: `IgstrelBattery${index}`,
            slotIndex: index,
            id: entry.batteryId,
            weight: battery.weight,
        });
    }
    return parts;
}

/**
 * IgstrelStats.computeWeight(weapon, state, parts, baseWeight, modsOverride):
 *   subtotal = baseWeight + sum(part weights)
 *   final = subtotal * (1 + weightPercent/100) + weightFlat, min 0.1, round 0.01
 *
 * Returns { final, subtotal, percent, flat, baseWeight, parts, breakdown }.
 */
export function computeWeight(catalog, build = {}, options = {}) {
    let baseWeight = toNumber(options.baseWeight);
    if (baseWeight === null) {
        const scriptWeight = catalog?.weaponStats?.[build?.platformId]?.weight;
        baseWeight = finiteNumber(scriptWeight) ?? 0;
    }
    const parts = Array.isArray(options.parts) ? options.parts : collectWeightParts(catalog, build);
    let subtotal = baseWeight;
    const breakdown = { weapon: baseWeight, body: 0, mods: 0, magazines: 0, batteries: 0 };
    for (const part of parts) {
        if (!part || typeof part.weight !== "number" || !Number.isFinite(part.weight)) continue;
        subtotal += part.weight;
        if (part.kind === "body") breakdown.body += part.weight;
        else if (part.kind === "mod") breakdown.mods += part.weight;
        else if (part.kind === "magazine") breakdown.magazines += part.weight;
        else if (part.kind === "battery") breakdown.batteries += part.weight;
    }
    const modifiers = collectModifiers(catalog, build);
    const percent = modifierPercent(modifiers, "weightPercent");
    const flat = modifierFlat(modifiers, "weightFlat");
    let final = subtotal * (1 + percent / 100) + flat;
    if (final < 0.1) final = 0.1;
    final = Math.floor(final * 100 + 0.5) / 100;
    return { final, subtotal, percent, flat, baseWeight, parts, breakdown };
}

/* ------------------------------ energy ------------------------------ */

function configNumber(catalog, key, fallback) {
    const value = catalog?.config?.[key];
    const number = toNumber(value);
    return number === null ? fallback : number;
}

function economyNumber(catalog, key, fallback) {
    const value = catalog?.economy?.[key];
    const number = toNumber(value);
    return number === null ? fallback : number;
}

/**
 * IgstrelEnergy.getShotCostWithMods(state, modsOverride) — shot cost C in
 * centi-units (1 unit = 100): round(BASE_SHOT_COST*(100+energyPercent)/100 + energyFlat),
 * at least MIN_SHOT_COST.
 */
export function shotCost(catalog, selection = {}) {
    const modifiers = collectModifiers(catalog, selection);
    const percent = modifierPercent(modifiers, "energyPercent");
    const flat = modifierFlat(modifiers, "energyFlat");
    const base = configNumber(catalog, "BASE_SHOT_COST", CONFIG_SCALAR_DEFAULTS.BASE_SHOT_COST);
    const minCost = configNumber(catalog, "MIN_SHOT_COST", CONFIG_SCALAR_DEFAULTS.MIN_SHOT_COST);
    let cost = base * (100 + percent) / 100 + flat;
    cost = Math.floor(cost + 0.5);
    if (cost < minCost) cost = minCost;
    return cost;
}

/**
 * IgstrelEnergy.allocate(charges, cost) — deterministic equal-share allocation
 * in integer centi-units. Returns the allocation array or null.
 */
export function allocate(charges, cost) {
    if (!Array.isArray(charges) || charges.length === 0) return null;
    const costNumber = toNumber(cost);
    if (costNumber === null || costNumber < 0) return null;
    const costInt = Math.floor(costNumber);
    const n = charges.length;
    const remainingCharge = new Array(n);
    const alloc = new Array(n).fill(0);
    let total = 0;
    for (let i = 0; i < n; i += 1) {
        let value = toInt(charges[i], 0);
        if (value < 0) value = 0;
        remainingCharge[i] = value;
        total += value;
    }
    if (total < costInt) return null;

    let remainingCost = costInt;
    let active = [];
    for (let i = 0; i < n; i += 1) {
        if (remainingCharge[i] > 0) active.push(i);
    }
    while (remainingCost > 0) {
        const count = active.length;
        if (count === 0) return null;
        const base = Math.floor(remainingCost / count);
        const extra = remainingCost - base * count;
        let givenThisRound = 0;
        const nextActive = [];
        for (let position = 0; position < active.length; position += 1) {
            const i = active[position];
            let want = base;
            if (position + 1 <= extra) want += 1;
            let give = want;
            if (give > remainingCharge[i]) give = remainingCharge[i];
            if (give > 0) {
                alloc[i] += give;
                remainingCharge[i] -= give;
                givenThisRound += give;
            }
            if (remainingCharge[i] > 0) nextActive.push(i);
        }
        if (givenThisRound <= 0) return null;
        remainingCost -= givenThisRound;
        active = nextActive;
    }
    return alloc;
}

/**
 * IgstrelEnergy.getSources + planShot for a builder build: builtin battery
 * (always full BUILTIN_BATTERY_CAPACITY) + batteries in body battery slots.
 */
export function energyPlan(catalog, build = {}, costOverride = null) {
    const cost = typeof costOverride === "number" && Number.isFinite(costOverride)
        ? Math.floor(costOverride)
        : shotCost(catalog, build);
    const builtinCapacity = clampInt(
        configNumber(catalog, "BUILTIN_BATTERY_CAPACITY", CONFIG_SCALAR_DEFAULTS.BUILTIN_BATTERY_CAPACITY),
        0,
        Number.MAX_SAFE_INTEGER,
    );
    const sources = [{ id: "builtin", kind: "builtin", capacity: builtinCapacity, charge: builtinCapacity }];

    const slots = getBodySlots(catalog, build?.bodyId);
    const batteries = isObject(build?.batteries) ? build.batteries : {};
    for (let index = 1; index <= slots.battery; index += 1) {
        const entry = batteries[index];
        if (!entry) continue;
        const battery = catalog?.batteries ? catalog.batteries[entry.batteryId] : null;
        if (!battery) continue;
        const capacity = clampInt(battery.capacity, 0, Number.MAX_SAFE_INTEGER);
        const rawCharge = entry.charge === undefined || entry.charge === null ? capacity : entry.charge;
        sources.push({
            id: `IgstrelBattery${index}`,
            kind: "battery",
            slot: `IgstrelBattery${index}`,
            slotIndex: index,
            batteryId: entry.batteryId,
            capacity,
            charge: clampInt(rawCharge, 0, capacity),
        });
    }

    const charges = sources.map((source) => source.charge);
    const total = charges.reduce((sum, value) => sum + value, 0);
    const shots = cost > 0 ? Math.floor(total / cost) : 0;
    const remainder = total - shots * cost;
    return {
        cost,
        sources,
        total,
        shots,
        remainder,
        canFire: shots > 0,
        firstShot: allocate(charges, cost),
    };
}

/* ------------------------------ magazines / R swap ------------------------------ */

/**
 * IgstrelMagazines.getSwapDuration(weapon, state):
 * ticks = round(MAG_SWAP_BASE_TICKS * (1 + magSwapSpeedPercent/100)), min MAG_SWAP_MIN_TICKS.
 */
export function swapDuration(catalog, selection = {}) {
    const modifiers = collectModifiers(catalog, selection);
    const percent = modifierPercent(modifiers, "magSwapSpeedPercent");
    const base = configNumber(catalog, "MAG_SWAP_BASE_TICKS", CONFIG_SCALAR_DEFAULTS.MAG_SWAP_BASE_TICKS);
    const minTicks = configNumber(catalog, "MAG_SWAP_MIN_TICKS", CONFIG_SCALAR_DEFAULTS.MAG_SWAP_MIN_TICKS);
    let ticks = Math.floor(base * (1 + percent / 100) + 0.5);
    if (ticks < minTicks) ticks = minTicks;
    return { ticks, percent };
}

/* ------------------------------ ammo effects ------------------------------ */

/**
 * IgstrelAmmo.getEffects(typeId): defaults -> extends ancestors -> own effects,
 * keeping only values whose type matches the default.
 */
export function ammoEffects(catalog, typeId) {
    const result = { ...AMMO_EFFECT_DEFAULTS, ...(isObject(catalog?.ammoDefaults) ? catalog.ammoDefaults : {}) };
    const types = isObject(catalog?.ammoTypes) ? catalog.ammoTypes : {};
    if (typeof typeId !== "string" || typeId === "" || !Object.hasOwn(types, typeId)) return result;

    const chain = [];
    const seen = new Set();
    let currentId = typeId;
    while (currentId) {
        if (seen.has(currentId) || !Object.hasOwn(types, currentId)) break;
        seen.add(currentId);
        chain.unshift(currentId);
        currentId = types[currentId]?.extends;
        if (typeof currentId !== "string" || currentId === "") currentId = null;
    }
    for (const id of chain) {
        const effects = types[id]?.effects;
        if (!isObject(effects)) continue;
        for (const [key, value] of Object.entries(effects)) {
            if (!Object.hasOwn(AMMO_EFFECT_DEFAULTS, key)) continue;
            const def = AMMO_EFFECT_DEFAULTS[key];
            if (typeof def === "number" && typeof value === "number" && Number.isFinite(value)) result[key] = value;
            else if (typeof def === "string" && typeof value === "string") result[key] = value;
            else if (typeof def === "boolean" && typeof value === "boolean") result[key] = value;
        }
    }
    return result;
}

/** IgstrelImpact.resolvePierceCount(state, effects). */
export function resolvePierceCount(catalog, caliberId, effects) {
    let pierce = toNumber(effects?.pierceTargets) ?? 0;
    if (pierce <= 0 && effects?.pierceFromCaliber) {
        const caliber = caliberId && catalog?.calibers ? catalog.calibers[caliberId] : null;
        pierce = toNumber(caliber?.piercingN) ?? 0;
    }
    pierce = Math.floor(pierce + 0.5);
    if (pierce < 0) pierce = 0;
    return pierce;
}

/**
 * IgstrelImpact.applyShotModifiers(weapon, state, effects) for a finalized
 * stat snapshot: damagePercent scales min/max damage (floor 0.01),
 * knockdown/pushBack percents scale their mods (floor 0), pierce count sets
 * maxHitCount = max(1, pierce), alwaysKnockdown is carried as a flag.
 */
export function applyShotModifiers(stats, catalog, caliberId, effects = {}) {
    const baseMin = finiteNumber(stats?.minDamage) ?? 0;
    const baseMax = finiteNumber(stats?.maxDamage) ?? 0;
    const result = {
        baseMinDamage: baseMin,
        baseMaxDamage: baseMax,
        minDamage: baseMin,
        maxDamage: baseMax,
        knockdownMod: finiteNumber(stats?.knockdownMod) ?? 0,
        pushBackMod: finiteNumber(stats?.pushBackMod) ?? 0,
        pierce: resolvePierceCount(catalog, caliberId, effects),
        maxHitCount: 1,
        alwaysKnockdown: effects?.alwaysKnockdown === true,
        damagePercent: toNumber(effects?.damagePercent) ?? 0,
    };
    const damagePercent = toNumber(effects?.damagePercent) ?? 0;
    if (damagePercent !== 0) {
        const mult = 1 + damagePercent / 100;
        result.minDamage = Math.max(0.01, baseMin * mult);
        result.maxDamage = Math.max(0.01, baseMax * mult);
    }
    if (result.pierce > 0) result.maxHitCount = Math.max(1, result.pierce);
    const knockdownPercent = toNumber(effects?.knockdownPercent) ?? 0;
    if (knockdownPercent !== 0) {
        result.knockdownMod = Math.max(0, result.knockdownMod * (1 + knockdownPercent / 100));
    }
    const pushBackPercent = toNumber(effects?.pushBackPercent) ?? 0;
    if (pushBackPercent !== 0) {
        result.pushBackMod = Math.max(0, result.pushBackMod * (1 + pushBackPercent / 100));
    }
    return result;
}

/* ------------------------------ sanitization ------------------------------ */

const MOD_REMOVE_MESSAGES = Object.freeze({
    unknown_mod: "мод не найден в каталоге",
    invalid_flag: "некорректный флаг установки",
    incompatible_platform: "несовместим с платформой",
    incompatible_body: "несовместим с корпусом",
    incompatible_caliber: "несовместим с калибром",
    slot_unavailable: "у корпуса нет такого слота",
    slot_full: "слот переполнен",
    missing_requirement: "не выполнено требование",
    conflict: "конфликт с другим модом",
});

function bodySupportsCaliber(catalog, body, caliberId) {
    if (!body || typeof caliberId !== "string" || caliberId === "") return false;
    const calibers = catalog?.calibers;
    if (!isObject(calibers) || !Object.hasOwn(calibers, caliberId)) return false;
    return Array.isArray(body.calibers) && body.calibers.includes(caliberId);
}

function canonicalBuild(build) {
    const mods = Object.keys(isObject(build?.mods) ? build.mods : {})
        .filter((key) => build.mods[key])
        .sort();
    const magazinesSource = isObject(build?.magazines) ? build.magazines : {};
    const magazines = Object.keys(magazinesSource)
        .map(Number)
        .filter((slot) => Number.isInteger(slot) && slot >= 1)
        .sort((a, b) => a - b)
        .map((slot) => {
            const entry = magazinesSource[slot] ?? magazinesSource[String(slot)];
            return [slot, entry?.magId ?? null, entry?.ammoType ?? null, entry?.ammo ?? 0];
        });
    const batteriesSource = isObject(build?.batteries) ? build.batteries : {};
    const batteries = Object.keys(batteriesSource)
        .map(Number)
        .filter((slot) => Number.isInteger(slot) && slot >= 1)
        .sort((a, b) => a - b)
        .map((slot) => {
            const entry = batteriesSource[slot] ?? batteriesSource[String(slot)];
            return [slot, entry?.batteryId ?? null, entry?.charge ?? null];
        });
    return JSON.stringify([
        build?.platformId ?? null,
        build?.bodyId ?? null,
        build?.caliberId ?? null,
        mods,
        magazines,
        batteries,
        build?.fireMode ?? null,
        build?.previewAmmoType ?? null,
    ]);
}

function pickSlotEntry(source, index) {
    if (!isObject(source)) return null;
    if (Object.hasOwn(source, index)) return source[index];
    if (Object.hasOwn(source, String(index))) return source[String(index)];
    return null;
}

/**
 * Sanitizes a build against the catalog, mirroring IgstrelState.fillDefaults /
 * sanitizeMods (body/caliber/mods/slots/caliber mods/compatibleCalibers/fire
 * mode), plus the mod `requires*`/`conflicts`/`exclusiveGroup` checks from
 * IgstrelInstall and the magazine/battery slot rules of IgstrelMagazines.
 *
 * Returns `{ build, warnings, changed }`; `build` is always a new plain object:
 *   {
 *     platformId, bodyId, caliberId,
 *     mods: { [modId]: true },
 *     magazines: { [slotIndex]: { magId, ammoType, ammo } },
 *     batteries: { [slotIndex]: { batteryId, charge } },   // batteryId = itemType
 *     fireMode, previewAmmoType
 *   }
 */
export function sanitizeBuild(catalog, input) {
    const warnings = [];
    const warn = (code, message, extra = {}) => warnings.push({ code, message, ...extra });
    const src = isObject(input) ? input : {};
    const out = {
        platformId: null,
        bodyId: null,
        caliberId: null,
        mods: {},
        magazines: {},
        batteries: {},
        fireMode: DEFAULT_FIRE_MODE,
        previewAmmoType: null,
    };

    // 1. Platform.
    const platforms = isObject(catalog?.platforms) ? catalog.platforms : {};
    let platform = typeof src.platformId === "string" ? platforms[src.platformId] ?? null : null;
    if (!platform) {
        const firstId = Array.isArray(catalog?.platformOrder) && catalog.platformOrder.length > 0
            ? catalog.platformOrder.find((id) => platforms[id])
            : Object.keys(platforms)[0];
        platform = firstId ? platforms[firstId] : null;
        if (!platform) {
            warn("no_platform", "В каталоге нет доступных платформ.");
            return { build: out, warnings, changed: canonicalBuild(out) !== canonicalBuild(src) };
        }
        if (src.platformId !== undefined && src.platformId !== null && src.platformId !== "") {
            warn("platform_fallback", `Платформа ${String(src.platformId)} не найдена; выбрана ${platform.id}.`, {
                from: src.platformId, to: platform.id,
            });
        }
    }
    out.platformId = platform.id;

    // 2. Body: must exist and belong to the platform.
    const bodies = isObject(catalog?.bodies) ? catalog.bodies : {};
    let body = typeof src.bodyId === "string" ? bodies[src.bodyId] ?? null : null;
    if (!body || body.platform !== platform.id) {
        const fallbackId = platform.defaultBody;
        body = fallbackId ? bodies[fallbackId] ?? null : null;
        if (body && src.bodyId !== undefined && src.bodyId !== null && src.bodyId !== "") {
            warn("body_fallback", `Корпус ${String(src.bodyId ?? "—")} не найден или не подходит платформе ${platform.id}; выбран ${body.id ?? fallbackId}.`, {
                from: src.bodyId, to: body.id ?? fallbackId,
            });
        }
    }
    if (!body) {
        out.bodyId = platform.defaultBody ?? null;
        out.caliberId = platform.defaultCaliber ?? null;
        warn("missing_body", `У платформы ${platform.id} нет доступного корпуса (${String(platform.defaultBody ?? "—")}).`);
        return { build: out, warnings, changed: canonicalBuild(out) !== canonicalBuild(src) };
    }
    out.bodyId = body.id ?? src.bodyId;

    // 3. Caliber: must be supported by the body; otherwise first body caliber / platform default.
    const bodyCalibers = Array.isArray(body.calibers) ? body.calibers : [];
    let caliberId = typeof src.caliberId === "string" ? src.caliberId : null;
    if (caliberId === null || !bodySupportsCaliber(catalog, body, caliberId)) {
        const fallbackCaliber = bodyCalibers[0] ?? platform.defaultCaliber ?? null;
        if (caliberId !== null && caliberId !== "" && fallbackCaliber !== caliberId) {
            warn("caliber_fallback", `Калибр ${String(caliberId ?? "—")} не поддерживается корпусом ${out.bodyId}; выбран ${String(fallbackCaliber ?? "—")}.`, {
                from: caliberId, to: fallbackCaliber,
            });
        }
        caliberId = fallbackCaliber;
    }
    out.caliberId = caliberId;

    // 4. Mods (IgstrelState.sanitizeMods order: platform/body/caliber/slot checks,
    //    then caliber mods define the caliber, then compatibleCalibers filtering).
    const slots = getBodySlots(catalog, out.bodyId);
    const modsCatalog = isObject(catalog?.mods) ? catalog.mods : {};
    const requested = isObject(src.mods) ? src.mods : {};
    const order = Array.isArray(catalog?.modOrder) && catalog.modOrder.length > 0
        ? catalog.modOrder
        : Object.keys(modsCatalog);
    const ordered = [];
    for (const modId of order) {
        if (requested[modId]) ordered.push(modId);
    }
    for (const modId of Object.keys(requested)) {
        if (requested[modId] && !Object.hasOwn(modsCatalog, modId)) {
            warn("mod_removed", `${modId}: ${MOD_REMOVE_MESSAGES.unknown_mod}.`, { modId, reason: "unknown_mod" });
        }
    }

    const usedByType = {};
    let keptOrder = [];
    for (const modId of ordered) {
        const mod = modsCatalog[modId];
        if (!mod) continue; // unknown keys were reported above
        let reason = null;
        let detail = null;
        if (requested[modId] !== true) {
            reason = "invalid_flag";
        } else if (Array.isArray(mod.platforms) && !mod.platforms.includes(platform.id)) {
            reason = "incompatible_platform";
            detail = platform.id;
        } else if (Array.isArray(mod.compatibleBodies) && !mod.compatibleBodies.includes(out.bodyId)) {
            reason = "incompatible_body";
            detail = out.bodyId;
        } else if (mod.caliberId && !bodySupportsCaliber(catalog, body, mod.caliberId)) {
            reason = "incompatible_caliber";
            detail = mod.caliberId;
        } else {
            const slotType = typeof mod.slotType === "string" && mod.slotType !== "" ? mod.slotType : "mod";
            const limit = toInt(slots[slotType], 0);
            if (limit <= 0) {
                reason = "slot_unavailable";
                detail = slotType;
            } else {
                const used = usedByType[slotType] ?? 0;
                if (used >= limit) {
                    reason = "slot_full";
                    detail = slotType;
                } else {
                    usedByType[slotType] = used + 1;
                }
            }
        }
        if (reason) {
            warn("mod_removed", `${modId}: ${MOD_REMOVE_MESSAGES[reason]}${detail ? ` (${detail})` : ""}.`, {
                modId, reason, ...(detail !== null ? { detail } : {}),
            });
            continue;
        }
        keptOrder.push(modId);
    }

    // Caliber mods define the current caliber (first kept caliber mod in ORDER).
    for (const modId of keptOrder) {
        const mod = modsCatalog[modId];
        if (mod.caliberId && bodySupportsCaliber(catalog, body, mod.caliberId)) {
            caliberId = mod.caliberId;
            break;
        }
    }
    out.caliberId = caliberId;

    // Caliber compatibility after the caliber is final.
    keptOrder = keptOrder.filter((modId) => {
        const mod = modsCatalog[modId];
        if (Array.isArray(mod.compatibleCalibers) && !mod.compatibleCalibers.includes(caliberId)) {
            warn("mod_removed", `${modId}: ${MOD_REMOVE_MESSAGES.incompatible_caliber} (${String(caliberId)}).`, {
                modId, reason: "incompatible_caliber", detail: caliberId,
            });
            return false;
        }
        return true;
    });

    // Requirements (fixed point over the remaining set).
    let remaining = new Set(keptOrder);
    let loopChanged = true;
    while (loopChanged) {
        loopChanged = false;
        for (const modId of keptOrder) {
            if (!remaining.has(modId)) continue;
            const mod = modsCatalog[modId] ?? {};
            const requiresAll = Array.isArray(mod.requiresAll) ? mod.requiresAll : [];
            const requiresAny = Array.isArray(mod.requiresAny) ? mod.requiresAny : [];
            const missingAll = requiresAll.find((reqId) => !remaining.has(reqId));
            const missingAny = requiresAny.length > 0 && !requiresAny.some((reqId) => remaining.has(reqId));
            if (missingAll !== undefined || missingAny) {
                const detail = missingAll !== undefined ? missingAll : requiresAny[0];
                remaining.delete(modId);
                loopChanged = true;
                warn("mod_removed", `${modId}: ${MOD_REMOVE_MESSAGES.missing_requirement} (${String(detail)}).`, {
                    modId, reason: "missing_requirement", detail,
                });
            }
        }
    }

    // Conflicts / exclusiveGroup: the later mod in ORDER is dropped deterministically.
    const accepted = new Set();
    for (const modId of keptOrder) {
        if (!remaining.has(modId)) continue;
        const mod = modsCatalog[modId] ?? {};
        const conflicts = Array.isArray(mod.conflicts) ? mod.conflicts : [];
        let conflictId = conflicts.find((otherId) => otherId !== modId && accepted.has(otherId)) ?? null;
        if (conflictId === null && mod.exclusiveGroup) {
            for (const otherId of accepted) {
                const other = modsCatalog[otherId];
                if (other && other.exclusiveGroup === mod.exclusiveGroup) {
                    conflictId = otherId;
                    break;
                }
            }
        }
        if (conflictId === null) {
            for (const otherId of accepted) {
                const other = modsCatalog[otherId];
                if (Array.isArray(other?.conflicts) && other.conflicts.includes(modId)) {
                    conflictId = otherId;
                    break;
                }
            }
        }
        if (conflictId !== null) {
            remaining.delete(modId);
            warn("mod_removed", `${modId}: ${MOD_REMOVE_MESSAGES.conflict} (${String(conflictId)}).`, {
                modId, reason: "conflict", detail: conflictId,
            });
            continue;
        }
        accepted.add(modId);
    }
    for (const modId of keptOrder) {
        if (remaining.has(modId) && accepted.has(modId)) out.mods[modId] = true;
    }

    // 5. Fire mode.
    const rules = getBodyRules(catalog, out.bodyId);
    const sourceFireMode = typeof src.fireMode === "string" ? src.fireMode : null;
    if (sourceFireMode === null || !rules.fireModes.includes(sourceFireMode)) {
        if (sourceFireMode !== null && sourceFireMode !== DEFAULT_FIRE_MODE) {
            warn("fire_mode_fallback", `Режим огня ${sourceFireMode} недоступен для корпуса ${out.bodyId}; выбран ${DEFAULT_FIRE_MODE}.`, {
                from: sourceFireMode, to: DEFAULT_FIRE_MODE,
            });
        }
        out.fireMode = DEFAULT_FIRE_MODE;
    } else {
        out.fireMode = sourceFireMode;
    }

    // 6. Magazines (IgstrelMagazines.sanitize + caliber change detaches other calibers).
    const ammoCatalog = isObject(catalog?.ammoTypes) ? catalog.ammoTypes : {};
    const magazinesCatalog = isObject(catalog?.magazines) ? catalog.magazines : {};
    for (let index = 1; index <= slots.magazine; index += 1) {
        const entry = pickSlotEntry(src.magazines, index);
        if (!isObject(entry)) continue;
        const mag = typeof entry.magId === "string" ? magazinesCatalog[entry.magId] ?? null : null;
        if (!mag) {
            warn("magazine_removed", `Магазин в слоте ${index} не найден в каталоге.`, {
                slotIndex: index, magId: entry.magId ?? null, reason: "unknown_magazine",
            });
            continue;
        }
        if ((mag.caliberId ?? "") !== (caliberId ?? "")) {
            warn("magazine_removed", `Магазин ${entry.magId} не подходит под калибр ${String(caliberId ?? "—")}.`, {
                slotIndex: index, magId: entry.magId, reason: "incompatible_caliber",
            });
            continue;
        }
        const capacity = Math.max(0, toInt(mag.capacity, 0));
        let ammo = clampInt(entry.ammo, 0, capacity);
        let ammoType = null;
        if (ammo > 0) {
            if (typeof entry.ammoType === "string" && entry.ammoType !== "" && Object.hasOwn(ammoCatalog, entry.ammoType)) {
                ammoType = entry.ammoType;
            } else {
                // IgstrelMagazines.sanitize: unknown ammo type with rounds -> treat as empty.
                warn("ammo_cleared", `Магазин в слоте ${index}: неизвестный тип патронов ${String(entry.ammoType ?? "—")}; патроны обнулены.`, {
                    slotIndex: index, magId: entry.magId, reason: "unknown_ammo_type", ammoType: entry.ammoType ?? null,
                });
                ammo = 0;
                ammoType = null;
            }
        }
        out.magazines[index] = { magId: mag.id ?? entry.magId, ammoType, ammo };
    }

    // 7. Batteries.
    const batteriesCatalog = isObject(catalog?.batteries) ? catalog.batteries : {};
    for (let index = 1; index <= slots.battery; index += 1) {
        const entry = pickSlotEntry(src.batteries, index);
        if (!isObject(entry)) continue;
        const battery = typeof entry.batteryId === "string" ? batteriesCatalog[entry.batteryId] ?? null : null;
        if (!battery) {
            warn("battery_removed", `АКБ в слоте ${index} не найдена в каталоге.`, {
                slotIndex: index, batteryId: entry.batteryId ?? null, reason: "unknown_battery",
            });
            continue;
        }
        const capacity = Math.max(0, toInt(battery.capacity, 0));
        const rawCharge = entry.charge === undefined || entry.charge === null ? capacity : entry.charge;
        out.batteries[index] = { batteryId: entry.batteryId, charge: clampInt(rawCharge, 0, capacity) };
    }

    // 8. Preview ammo type: valid type, else "Simple", else first known type.
    const sourceAmmo = src.previewAmmoType;
    if (typeof sourceAmmo === "string" && sourceAmmo !== "" && Object.hasOwn(ammoCatalog, sourceAmmo)) {
        out.previewAmmoType = sourceAmmo;
    } else {
        const preferred = Object.hasOwn(ammoCatalog, "Simple")
            ? "Simple"
            : (Array.isArray(catalog?.ammoOrder) ? catalog.ammoOrder.find((id) => Object.hasOwn(ammoCatalog, id)) : Object.keys(ammoCatalog)[0]) ?? null;
        if (sourceAmmo !== undefined && sourceAmmo !== null && sourceAmmo !== "" && sourceAmmo !== preferred) {
            warn("preview_ammo_fallback", `Тип патронов ${String(sourceAmmo)} не найден; выбран ${String(preferred ?? "—")}.`, {
                from: sourceAmmo, to: preferred,
            });
        }
        out.previewAmmoType = preferred;
    }

    return { build: out, warnings, changed: canonicalBuild(out) !== canonicalBuild(src) };
}

/* ------------------------------ mod availability ------------------------------ */

/**
 * IgstrelInstall.canInstall checks without inventory/mode: returns
 * `{ ok, reason, detail? }`; reason codes match Lua (unknown_mod,
 * already_installed, incompatible_platform/body/caliber, slot_full,
 * missing_requirement, conflict).
 */
export function modAvailability(catalog, build, modId) {
    const modsCatalog = isObject(catalog?.mods) ? catalog.mods : {};
    const mod = typeof modId === "string" && Object.hasOwn(modsCatalog, modId) ? modsCatalog[modId] : null;
    if (!mod) return { ok: false, reason: "unknown_mod" };
    const activeMods = isObject(build?.mods) ? build.mods : {};
    if (activeMods[modId]) return { ok: false, reason: "already_installed" };

    if (Array.isArray(mod.platforms) && !mod.platforms.includes(build?.platformId)) {
        return { ok: false, reason: "incompatible_platform", detail: build?.platformId };
    }
    if (Array.isArray(mod.compatibleBodies) && !mod.compatibleBodies.includes(build?.bodyId)) {
        return { ok: false, reason: "incompatible_body", detail: build?.bodyId };
    }
    if (Array.isArray(mod.compatibleCalibers) && !mod.compatibleCalibers.includes(build?.caliberId)) {
        return { ok: false, reason: "incompatible_caliber", detail: build?.caliberId };
    }

    const slotType = typeof mod.slotType === "string" && mod.slotType !== "" ? mod.slotType : "mod";
    const slots = getBodySlots(catalog, build?.bodyId);
    const limit = toInt(slots[slotType], 0);
    let installedSameSlot = 0;
    for (const [otherId, installed] of Object.entries(activeMods)) {
        if (!installed || otherId === modId) continue;
        const other = modsCatalog[otherId];
        const otherSlot = typeof other?.slotType === "string" && other.slotType !== "" ? other.slotType : "mod";
        if (otherSlot === slotType) installedSameSlot += 1;
    }
    if (limit <= 0 || installedSameSlot >= limit) {
        return { ok: false, reason: "slot_full", detail: slotType };
    }

    const requiresAll = Array.isArray(mod.requiresAll) ? mod.requiresAll : [];
    for (const reqId of requiresAll) {
        if (!activeMods[reqId]) return { ok: false, reason: "missing_requirement", detail: reqId };
    }
    const requiresAny = Array.isArray(mod.requiresAny) ? mod.requiresAny : [];
    if (requiresAny.length > 0 && !requiresAny.some((reqId) => activeMods[reqId])) {
        return { ok: false, reason: "missing_requirement", detail: requiresAny[0] };
    }

    const conflicts = Array.isArray(mod.conflicts) ? mod.conflicts : [];
    for (const conflictId of conflicts) {
        if (conflictId !== modId && activeMods[conflictId]) {
            return { ok: false, reason: "conflict", detail: conflictId };
        }
    }
    if (mod.exclusiveGroup) {
        for (const [otherId, installed] of Object.entries(activeMods)) {
            if (!installed || otherId === modId) continue;
            const other = modsCatalog[otherId];
            if (other && other.exclusiveGroup === mod.exclusiveGroup) {
                return { ok: false, reason: "conflict", detail: otherId };
            }
        }
    }
    return { ok: true, reason: "ok" };
}

/* ------------------------------ price ------------------------------ */

function priceOf(catalog, itemType) {
    if (typeof itemType !== "string" || itemType === "") return null;
    const prices = catalog?.prices;
    if (isObject(prices) && Object.hasOwn(prices, itemType)) {
        const value = finiteNumber(prices[itemType]);
        if (value !== null) return value;
    }
    if (Array.isArray(catalog?.catalog)) {
        const entry = catalog.catalog.find((item) => item?.itemType === itemType);
        const value = finiteNumber(entry?.price);
        if (value !== null) return value;
    }
    return null;
}

/**
 * Price breakdown: catalog prices (weapon platform, body, mods/attachments,
 * magazines, batteries) + installation (BODY_SWAP_PRICE, each mod's
 * stationPrice or MOD_INSTALL_PRICE when <= 0). MOD_REMOVE_PRICE is reported
 * as informational `install.removePerMod`.
 */
export function priceBreakdown(catalog, build = {}) {
    const entries = [];
    let catalogTotal = 0;
    const push = (kind, id, entry, itemType) => {
        const price = priceOf(catalog, itemType);
        const cost = price ?? 0;
        entries.push({
            kind,
            id,
            itemType: itemType ?? null,
            name: catalogDisplayName(entry ?? { id, itemType }, "ru"),
            price: cost,
            priced: price !== null,
        });
        catalogTotal += cost;
    };

    const platform = build?.platformId && catalog?.platforms ? catalog.platforms[build.platformId] : null;
    if (platform) push("platform", platform.id ?? build.platformId, platform, platform.itemType);
    const body = build?.bodyId && catalog?.bodies ? catalog.bodies[build.bodyId] : null;
    if (body) push("body", body.id ?? build.bodyId, body, body.itemType);

    const modsCatalog = isObject(catalog?.mods) ? catalog.mods : {};
    const activeMods = isObject(build?.mods) ? build.mods : {};
    const modOrder = Array.isArray(catalog?.modOrder) && catalog.modOrder.length > 0
        ? catalog.modOrder
        : Object.keys(modsCatalog);
    const installedModIds = [];
    for (const modId of modOrder) {
        if (!activeMods[modId]) continue;
        installedModIds.push(modId);
        const mod = modsCatalog[modId];
        if (!mod) continue;
        const slotType = typeof mod.slotType === "string" && mod.slotType !== "" ? mod.slotType : "mod";
        push(slotType === "mod" ? "mod" : "attachment", mod.id ?? modId, mod, mod.itemType);
    }

    const slots = getBodySlots(catalog, build?.bodyId);
    const magazines = isObject(build?.magazines) ? build.magazines : {};
    for (let index = 1; index <= slots.magazine; index += 1) {
        const slotEntry = pickSlotEntry(magazines, index);
        if (!isObject(slotEntry)) continue;
        const mag = catalog?.magazines ? catalog.magazines[slotEntry.magId] : null;
        if (!mag) continue;
        push("magazine", mag.id ?? slotEntry.magId, mag, mag.itemType);
    }
    const batteries = isObject(build?.batteries) ? build.batteries : {};
    for (let index = 1; index <= slots.battery; index += 1) {
        const slotEntry = pickSlotEntry(batteries, index);
        if (!isObject(slotEntry)) continue;
        const battery = catalog?.batteries ? catalog.batteries[slotEntry.batteryId] : null;
        if (!battery) continue;
        push("battery", battery.itemType, battery, battery.itemType);
    }

    const modInstallDefault = economyNumber(catalog, "MOD_INSTALL_PRICE", ECONOMY_SCALAR_DEFAULTS.MOD_INSTALL_PRICE);
    const modRemove = economyNumber(catalog, "MOD_REMOVE_PRICE", ECONOMY_SCALAR_DEFAULTS.MOD_REMOVE_PRICE);
    const bodySwap = economyNumber(catalog, "BODY_SWAP_PRICE", ECONOMY_SCALAR_DEFAULTS.BODY_SWAP_PRICE);
    const installMods = [];
    let modsTotal = 0;
    for (const modId of installedModIds) {
        const mod = modsCatalog[modId];
        const station = toNumber(mod?.stationPrice);
        const custom = station !== null && station > 0;
        const cost = custom ? station : modInstallDefault;
        installMods.push({ id: modId, cost, custom });
        modsTotal += cost;
    }
    const installTotal = bodySwap + modsTotal;
    const unpriced = entries.filter((entry) => !entry.priced).map((entry) => entry.itemType);
    return {
        entries,
        catalogTotal,
        install: {
            bodySwap,
            mods: installMods,
            modsTotal,
            removePerMod: modRemove,
            total: installTotal,
        },
        total: catalogTotal + installTotal,
        unpriced,
    };
}

/* ------------------------------ derived metrics ------------------------------ */

/**
 * Estimated metrics (docs/WEAPON_BUILDER_PLAN.md §3.5), not used by the game:
 *   average shot damage = (min + max) / 2 with preview ammo effects
 *   total damage from a full charge = floor(totalEnergy / C) * average damage
 *   damage/weight, damage/price, energy/weight ratios.
 */
export function derivedMetrics({ shot, weight, energy, price }) {
    const minDamage = finiteNumber(shot?.minDamage) ?? 0;
    const maxDamage = finiteNumber(shot?.maxDamage) ?? 0;
    const averageDamage = (minDamage + maxDamage) / 2;
    const shots = finiteNumber(energy?.shots) ?? 0;
    const totalEnergy = finiteNumber(energy?.total) ?? 0;
    const totalDamage = shots * averageDamage;
    const weightValue = finiteNumber(weight?.final) ?? 0;
    const priceValue = finiteNumber(price?.total) ?? 0;
    return {
        averageDamage,
        shots,
        totalDamage,
        damagePerWeight: weightValue > 0 ? averageDamage / weightValue : 0,
        damagePerPrice: priceValue > 0 ? averageDamage / priceValue : 0,
        energyPerWeight: weightValue > 0 ? totalEnergy / weightValue : 0,
    };
}

/* ------------------------------ aggregate evaluation ------------------------------ */

/**
 * Full evaluation of a build: sanitizes it and returns everything the UI
 * panel (WB-4) needs. `catalog` is the snapshot from data.js buildCatalog().
 */
export function evaluateBuild(catalog, rawBuild) {
    const sanitized = sanitizeBuild(catalog, rawBuild);
    const build = sanitized.build;
    const catalogWarnings = Array.isArray(catalog?.warnings) ? catalog.warnings : [];
    const warnings = [...catalogWarnings, ...sanitized.warnings];

    const modifiers = collectModifiers(catalog, build);
    const baseStats = catalog?.weaponStats?.[build.platformId] ?? null;
    const effective = baseStats ? computeEffective(baseStats, modifiers) : null;
    const stats = effective ? finalizeEffective(effective) : null;

    const previewAmmoType = build.previewAmmoType;
    const effects = ammoEffects(catalog, previewAmmoType);
    const shot = applyShotModifiers(stats ?? {}, catalog, build.caliberId, effects);
    const ammo = { typeId: previewAmmoType ?? null, effects, pierce: shot.pierce };

    const weight = computeWeight(catalog, build);
    const cost = shotCost(catalog, build);
    const energy = energyPlan(catalog, build, cost);
    const swap = swapDuration(catalog, build);
    const bodyRules = getBodyRules(catalog, build.bodyId);
    const rules = {
        fireModes: bodyRules.fireModes,
        allowLoadedMagSwap: bodyRules.allowLoadedMagSwap,
        batteryHotSwap: batteryHotSwap(catalog, build),
    };
    const price = priceBreakdown(catalog, build);
    const derived = derivedMetrics({ shot, weight, energy, price });

    return {
        build,
        changed: sanitized.changed,
        warnings,
        modifiers,
        baseStats,
        effective,
        stats,
        shot,
        ammo,
        weight,
        energy,
        swap,
        rules,
        price,
        derived,
    };
}
