/**
 * Weapon builder: catalog adapter (WB-1).
 *
 * `buildCatalog({ base, pack, extraPacks })` merges the editable base data,
 * the active pack (raw pack.json v2 or compiled IgstrelPacks Lua data) and
 * optional other packs into one plain snapshot used by calc.js / vm.js / view.js.
 *
 * Merge rules mirror IgstrelPacks.apply in the game:
 *   - base content first, then packs in sorted packId order;
 *   - a pack with an entity id / item type / battery capacity / catalog item
 *     collision with the base or an earlier pack is skipped as a whole
 *     (the reasons are reported in `warnings`);
 *   - packs with an unsupported protocol/schema version are skipped.
 *
 * The adapter is tolerant to incomplete/broken data (the user edits fields
 * live): bad entries are skipped with a warning, never thrown.
 *
 * Pure ESM, no DOM, no Node imports — usable in the browser and in tests.
 */

export const BASE_MOD_ID = "NizshiyIgstrel";

/** Effect parameter defaults (mirror IgstrelAmmo.EFFECT_DEFAULTS). */
export const AMMO_EFFECT_DEFAULTS = Object.freeze({
    damagePercent: 0,
    pierceTargets: 0,
    pierceFromCaliber: false,
    knockdownPercent: 0,
    pushBackPercent: 0,
    alwaysKnockdown: false,
    armorIgnorePercent: 0,
    armorDamageScale: 1,
    stickChance: 0,
    stickSurviveChance: 0,
    igniteChance: 0,
    ignitePartBurn: false,
    groundFireChance: 0,
    explosionRadius: 0,
    explosionDamagePercent: 0,
    explosionFalloff: true,
    explosionKnockdownPercent: 0,
    explosionFireChance: 0,
    explosionSound: "",
});

/** Default IgstrelConfig / IgstrelEconomy scalars (used when base omits them). */
export const CONFIG_SCALAR_DEFAULTS = Object.freeze({
    CENTI: 100,
    BASE_SHOT_COST: 100,
    BUILTIN_BATTERY_CAPACITY: 3000,
    MIN_SHOT_COST: 10,
    MAG_SWAP_BASE_TICKS: 25,
    MAG_SWAP_MIN_TICKS: 5,
});

export const ECONOMY_SCALAR_DEFAULTS = Object.freeze({
    MOD_INSTALL_PRICE: 20,
    MOD_REMOVE_PRICE: 0,
    BODY_SWAP_PRICE: 30,
    SELL_PRICE_PERCENT: 50,
});

/** Mapping of IgstrelStats.PARAMS keys to igstrel_items.txt script fields. */
export const WEAPON_SCRIPT_FIELDS = Object.freeze({
    minDamage: "MinDamage",
    maxDamage: "MaxDamage",
    recoilDelay: "RecoilDelay",
    aimingTime: "Aimingtime",
    conditionMax: "ConditionMax",
    conditionLowerChance: "ConditionLowerChanceOneIn",
    soundRadius: "SoundRadius",
    soundVolume: "SoundVolume",
    soundGain: "SoundGain",
    maxRange: "MaxRange",
    minRange: "MinRange",
    hitChance: "HitChance",
    minAngle: "MinAngle",
    criticalChance: "CriticalChance",
    critDmgMultiplier: "CritDmgMultiplier",
    knockdownMod: "KnockdownMod",
    pushBackMod: "PushBackMod",
    weight: "Weight",
});

/** Mirrors IgstrelStats.MODIFIER_KEYS. */
export const MODIFIER_KEYS = Object.freeze([
    "damagePercent",
    "recoilDelayPercent",
    "aimingTimePercent",
    "magSwapSpeedPercent",
    "energyPercent",
    "energyFlat",
    "durabilityPercent",
    "wearPercent",
    "weightPercent",
    "weightFlat",
    "noisePercent",
    "rangePercent",
    "hitChancePercent",
    "spreadPercent",
    "critChancePercent",
    "critDamagePercent",
    "knockdownPercent",
]);

const SUPPORTED_PACK_TYPES = new Set(["mod", "body", "caliber", "magazine", "ammoType", "battery"]);

const PACK_CATEGORY_BY_TYPE = Object.freeze({
    mod: "mod",
    body: "body",
    caliber: "ammo",
    magazine: "magazine",
    ammoType: "ammo",
    battery: "battery",
});

/* ------------------------------ small helpers ------------------------------ */

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonEmptyString(value) {
    return typeof value === "string" && value !== "" ? value : null;
}

function stringList(value) {
    if (!Array.isArray(value)) return [];
    return value.filter((entry) => typeof entry === "string" && entry !== "");
}

function clonePlain(value) {
    if (Array.isArray(value)) return value.map(clonePlain);
    if (isObject(value)) {
        const result = {};
        for (const [key, entry] of Object.entries(value)) result[key] = clonePlain(entry);
        return result;
    }
    return value;
}

function numericMap(source) {
    const result = {};
    if (!isObject(source)) return result;
    for (const [key, value] of Object.entries(source)) {
        const number = finiteNumber(value);
        if (number !== null) result[key] = number;
    }
    return result;
}

function localizedName(entry) {
    if (isObject(entry) && (typeof entry.ru === "string" || typeof entry.en === "string")) {
        return { ru: typeof entry.ru === "string" ? entry.ru : "", en: typeof entry.en === "string" ? entry.en : "" };
    }
    if (typeof entry === "string" && entry !== "") return { ru: entry, en: entry };
    return null;
}

function sameName(a, b) {
    if (!a || !b) return false;
    return a.ru === b.ru && a.en === b.en;
}

function pickName(primary, fallback) {
    if (primary && (primary.ru !== "" || primary.en !== "")) return primary;
    return fallback ?? { ru: "", en: "" };
}

/* ------------------------------ base extraction ------------------------------ */

function emptyBaseData() {
    return {
        mods: {}, bodies: {}, calibers: {}, magazines: {}, ammoTypes: {},
        ammoDefaults: {}, platforms: {}, batteryCapacities: {}, catalog: [],
        configScalars: {}, economyScalars: {}, translations: {},
        modsOrder: [], magazinesOrder: [], ammoOrder: [],
    };
}

function readBaseSections(base) {
    if (!isObject(base)) return { data: emptyBaseData(), physicalItems: {}, translations: {}, ok: false };
    const data = isObject(base.data) ? base.data : emptyBaseData();
    const translations = isObject(base.translations)
        ? base.translations
        : (isObject(data.translations) ? data.translations : {});
    return {
        data: { ...emptyBaseData(), ...data },
        physicalItems: isObject(base.physicalItems) ? base.physicalItems : {},
        translations,
        ok: true,
    };
}

function translationLookup(translations) {
    const itemName = isObject(translations.itemName) ? translations.itemName : {};
    const igUi = isObject(translations.igUi) ? translations.igUi : {};
    const pick = (pair, key) => {
        const ru = isObject(pair?.ru) ? pair.ru[key] : undefined;
        const en = isObject(pair?.en) ? pair.en[key] : undefined;
        if (typeof ru !== "string" && typeof en !== "string") return null;
        return { ru: typeof ru === "string" ? ru : "", en: typeof en === "string" ? en : "" };
    };
    return {
        itemName: (key) => (typeof key === "string" ? pick(itemName, key) : null),
        ui: (key) => (typeof key === "string" ? pick(igUi, key) : null),
    };
}

function normalizeSlots(raw) {
    const defaults = { magazine: 0, battery: 0, mod: 0 };
    const result = { ...defaults };
    if (!isObject(raw)) return result;
    for (const [slotType, value] of Object.entries(raw)) {
        const number = finiteNumber(value);
        result[slotType] = number !== null && number > 0 ? Math.floor(number) : 0;
    }
    return result;
}

function normalizeRules(raw) {
    const defaults = { allowLoadedMagSwap: false, batteryHotSwap: false, fireModes: ["Single"] };
    if (!isObject(raw)) return defaults;
    const rules = {
        allowLoadedMagSwap: raw.allowLoadedMagSwap === true,
        batteryHotSwap: raw.batteryHotSwap === true,
        fireModes: ["Single"],
    };
    if (Array.isArray(raw.fireModes)) {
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

function weaponStatsFromScript(script) {
    if (!isObject(script)) return null;
    const stats = {};
    let found = 0;
    for (const [key, field] of Object.entries(WEAPON_SCRIPT_FIELDS)) {
        const value = finiteNumber(script[field]);
        if (value !== null) {
            stats[key] = value;
            found += 1;
        }
    }
    return found > 0 ? stats : null;
}

function emptyCatalogSnapshot() {
    return {
        ok: false,
        platforms: {},
        platformOrder: [],
        bodies: {},
        bodyOrder: [],
        mods: {},
        modOrder: [],
        calibers: {},
        caliberOrder: [],
        magazines: {},
        magazineOrder: [],
        ammoTypes: {},
        ammoOrder: [],
        ammoDefaults: { ...AMMO_EFFECT_DEFAULTS },
        batteries: {},
        batteryList: [],
        catalog: [],
        prices: {},
        config: { ...CONFIG_SCALAR_DEFAULTS },
        economy: { ...ECONOMY_SCALAR_DEFAULTS },
        translations: {},
        weaponStats: {},
        warnings: [],
        packs: [],
    };
}

/* ------------------------------ base normalization ------------------------------ */

function applyBase(snapshot, base) {
    const { data, physicalItems, translations, ok } = readBaseSections(base);
    snapshot.translations = translations;
    if (!ok) {
        snapshot.warnings.push({
            severity: "warning", code: "base_missing", message: "Данные базы ещё не загружены.",
        });
        return { data, physicalItems, translations, lookup: translationLookup(translations) };
    }
    const lookup = translationLookup(translations);
    snapshot.ammoDefaults = { ...AMMO_EFFECT_DEFAULTS, ...clonePlain(numericOrBoolDefaults(data.ammoDefaults)) };
    snapshot.config = { ...CONFIG_SCALAR_DEFAULTS, ...clonePlain(isObject(data.configScalars) ? data.configScalars : {}) };
    snapshot.economy = { ...ECONOMY_SCALAR_DEFAULTS, ...clonePlain(isObject(data.economyScalars) ? data.economyScalars : {}) };

    // Platforms (+ weapon base stats from item scripts).
    const platforms = isObject(data.platforms) ? data.platforms : {};
    for (const [platformId, raw] of Object.entries(platforms)) {
        if (!isObject(raw)) continue;
        const platform = {
            id: nonEmptyString(raw.id) ?? platformId,
            itemType: nonEmptyString(raw.itemType) ?? "",
            name: pickName(lookup.itemName(raw.itemType), { ru: platformId, en: platformId }),
            magazineSize: finiteNumber(raw.magazineSize),
            twoHanded: raw.twoHanded === true,
            fixedCaliber: nonEmptyString(raw.fixedCaliber),
            defaultBody: nonEmptyString(raw.defaultBody),
            defaultCaliber: nonEmptyString(raw.defaultCaliber),
            source: "base",
        };
        snapshot.platforms[platform.id] = platform;
        snapshot.platformOrder.push(platform.id);

        const scriptName = platform.itemType.split(".").pop();
        const script = physicalItems[scriptName]?.script;
        const stats = weaponStatsFromScript(script);
        if (stats) {
            snapshot.weaponStats[platform.id] = stats;
        } else {
            snapshot.warnings.push({
                severity: "warning", code: "missing_weapon_script", platformId: platform.id,
                message: `Нет статов оружия для платформы ${platform.id} (${platform.itemType}).`,
            });
        }
    }

    // Mods.
    const modOrder = Array.isArray(data.modsOrder) ? data.modsOrder : [];
    const mods = isObject(data.mods) ? data.mods : {};
    for (const modId of orderedKeys(mods, modOrder)) {
        const raw = mods[modId];
        if (!isObject(raw)) continue;
        snapshot.mods[modId] = normalizeModEntry(raw, modId, {
            name: pickName(lookup.ui(raw.nameKey), lookup.itemName(raw.itemType)),
            source: "base",
        });
        snapshot.modOrder.push(modId);
    }

    // Bodies.
    const bodies = isObject(data.bodies) ? data.bodies : {};
    for (const [bodyId, raw] of Object.entries(bodies)) {
        if (!isObject(raw)) continue;
        snapshot.bodies[bodyId] = normalizeBodyEntry(raw, bodyId, {
            name: pickName(lookup.ui(raw.nameKey), lookup.itemName(raw.itemType)),
            source: "base",
        });
        snapshot.bodyOrder.push(bodyId);
    }

    // Calibers.
    const calibers = isObject(data.calibers) ? data.calibers : {};
    for (const [caliberId, raw] of Object.entries(calibers)) {
        if (!isObject(raw)) continue;
        snapshot.calibers[caliberId] = normalizeCaliberEntry(raw, caliberId, {
            name: pickName(lookup.ui(raw.nameKey), null),
            source: "base",
        });
        snapshot.caliberOrder.push(caliberId);
    }

    // Magazines.
    const magazineOrder = Array.isArray(data.magazinesOrder) ? data.magazinesOrder : [];
    const magazines = isObject(data.magazines) ? data.magazines : {};
    for (const magazineId of orderedKeys(magazines, magazineOrder)) {
        const raw = magazines[magazineId];
        if (!isObject(raw)) continue;
        const script = physicalItems[scriptNameOf(raw.itemType)]?.script;
        snapshot.magazines[magazineId] = normalizeMagazineEntry(raw, magazineId, {
            name: lookup.itemName(raw.itemType),
            source: "base",
            scriptWeight: finiteNumber(script?.Weight) ?? finiteNumber(raw.baseWeight),
        });
        snapshot.magazineOrder.push(magazineId);
    }

    // Ammo types.
    const ammoOrder = Array.isArray(data.ammoOrder) ? data.ammoOrder : [];
    const ammoTypes = isObject(data.ammoTypes) ? data.ammoTypes : {};
    for (const typeId of orderedKeys(ammoTypes, ammoOrder)) {
        const raw = ammoTypes[typeId];
        if (!isObject(raw)) continue;
        snapshot.ammoTypes[typeId] = normalizeAmmoTypeEntry(raw, typeId, {
            name: pickName(lookup.ui(raw.nameKey), null),
            source: "base",
        });
        snapshot.ammoOrder.push(typeId);
    }

    // Batteries (base capacities in centi-units; weight from the item script).
    const capacities = isObject(data.batteryCapacities) ? data.batteryCapacities : {};
    for (const [itemType, capacityValue] of Object.entries(capacities)) {
        const capacity = finiteNumber(capacityValue);
        if (capacity === null) {
            snapshot.warnings.push({
                severity: "warning", code: "bad_battery_capacity", itemType,
                message: `Некорректная ёмкость АКБ ${itemType}.`,
            });
            continue;
        }
        const script = physicalItems[scriptNameOf(itemType)]?.script;
        const battery = {
            itemType,
            id: scriptNameOf(itemType),
            name: pickName(lookup.itemName(itemType), { ru: scriptNameOf(itemType), en: scriptNameOf(itemType) }),
            capacity,
            weight: finiteNumber(script?.Weight) ?? 0,
            weightMissing: finiteNumber(script?.Weight) === null,
            mountOn: null,
            source: "base",
        };
        snapshot.batteries[itemType] = battery;
        snapshot.batteryList.push(itemType);
    }

    // Economy catalog (array -> list + price map).
    const catalog = Array.isArray(data.catalog) ? data.catalog : [];
    for (const entry of catalog) {
        if (!isObject(entry) || typeof entry.itemType !== "string" || entry.itemType === "") continue;
        const price = finiteNumber(entry.price);
        if (price === null) continue;
        snapshot.catalog.push({
            itemType: entry.itemType,
            price,
            category: typeof entry.category === "string" ? entry.category : null,
        });
    }
    rebuildPrices(snapshot);
    snapshot.ok = true;
    return { data, physicalItems, translations, lookup };
}

function numericOrBoolDefaults(raw) {
    if (!isObject(raw)) return {};
    const result = {};
    for (const [key, value] of Object.entries(raw)) {
        if (typeof value === "number" && Number.isFinite(value)) result[key] = value;
        else if (typeof value === "boolean") result[key] = value;
        else if (typeof value === "string") result[key] = value;
    }
    return result;
}

function scriptNameOf(itemType) {
    return typeof itemType === "string" ? itemType.split(".").pop() : "";
}

function orderedKeys(map, order) {
    const seen = new Set();
    const result = [];
    for (const id of Array.isArray(order) ? order : []) {
        if (typeof id === "string" && Object.hasOwn(map, id) && !seen.has(id)) {
            seen.add(id);
            result.push(id);
        }
    }
    for (const id of Object.keys(map)) {
        if (!seen.has(id)) {
            seen.add(id);
            result.push(id);
        }
    }
    return result;
}

function rebuildPrices(snapshot) {
    const prices = {};
    for (const entry of snapshot.catalog) {
        if (!Object.hasOwn(prices, entry.itemType)) prices[entry.itemType] = entry.price;
    }
    snapshot.prices = prices;
}

/* ------------------------------ entity normalizers ------------------------------ */

function normalizeModEntry(raw, modId, meta = {}) {
    const entry = {
        id: nonEmptyString(raw.id) ?? modId,
        name: meta.name ?? localizedName(raw.name),
        descriptionKey: nonEmptyString(raw.descriptionKey),
        itemType: nonEmptyString(raw.itemType) ?? `${BASE_MOD_ID}.${modId}`,
        weight: finiteNumber(raw.weight) ?? 0,
        slotType: nonEmptyString(raw.slotType) ?? "mod",
        branch: nonEmptyString(raw.branch),
        branchKey: nonEmptyString(raw.branchKey),
        requiresAll: stringList(raw.requiresAll),
        requiresAny: stringList(raw.requiresAny),
        conflicts: stringList(raw.conflicts),
        exclusiveGroup: nonEmptyString(raw.exclusiveGroup),
        platforms: Array.isArray(raw.platforms) ? stringList(raw.platforms) : null,
        compatibleBodies: Array.isArray(raw.compatibleBodies) ? stringList(raw.compatibleBodies) : null,
        compatibleCalibers: Array.isArray(raw.compatibleCalibers) ? stringList(raw.compatibleCalibers) : null,
        hotSwap: raw.hotSwap === true,
        fieldTool: nonEmptyString(raw.fieldTool) ?? "none",
        modifiers: numericMap(raw.modifiers),
        grants: isObject(raw.grants) ? clonePlain(raw.grants) : {},
        caliberId: nonEmptyString(raw.caliberId),
        stationPrice: finiteNumber(raw.stationPrice),
        source: meta.source ?? "base",
        packId: meta.packId ?? null,
    };
    if (meta.name) entry.name = meta.name;
    return entry;
}

function normalizeBodyEntry(raw, bodyId, meta = {}) {
    return {
        id: nonEmptyString(raw.id) ?? bodyId,
        name: meta.name ?? localizedName(raw.name),
        itemType: nonEmptyString(raw.itemType) ?? `${BASE_MOD_ID}.${bodyId}`,
        platform: nonEmptyString(raw.platform) ?? "",
        calibers: stringList(raw.calibers),
        slots: normalizeSlots(raw.slots),
        rules: normalizeRules(raw.rules),
        modifiers: numericMap(raw.modifiers),
        weight: finiteNumber(raw.weight) ?? 0,
        branches: stringList(raw.branches),
        source: meta.source ?? "base",
        packId: meta.packId ?? null,
    };
}

function normalizeCaliberEntry(raw, caliberId, meta = {}) {
    return {
        id: nonEmptyString(raw.id) ?? caliberId,
        name: meta.name ?? localizedName(raw.name),
        piercingN: finiteNumber(raw.piercingN) ?? 0,
        weightPerRound: finiteNumber(raw.weightPerRound) ?? 0,
        ammoPrefix: nonEmptyString(raw.ammoPrefix) ?? caliberId,
        source: meta.source ?? "base",
        packId: meta.packId ?? null,
    };
}

function normalizeMagazineEntry(raw, magazineId, meta = {}) {
    const baseWeight = finiteNumber(raw.baseWeight) ?? finiteNumber(raw.weight) ?? 0;
    return {
        id: nonEmptyString(raw.id) ?? magazineId,
        name: meta.name ?? localizedName(raw.name),
        itemType: nonEmptyString(raw.itemType) ?? `${BASE_MOD_ID}.${magazineId}`,
        caliberId: nonEmptyString(raw.caliberId) ?? "",
        capacity: Math.max(0, Math.floor(finiteNumber(raw.capacity) ?? 0)),
        baseWeight,
        scriptWeight: meta.scriptWeight ?? baseWeight,
        mountOn: Array.isArray(raw.mountOn) ? stringList(raw.mountOn) : null,
        source: meta.source ?? "base",
        packId: meta.packId ?? null,
    };
}

function normalizeEffects(raw) {
    if (!isObject(raw)) return {};
    const effects = {};
    for (const [key, value] of Object.entries(raw)) {
        const def = AMMO_EFFECT_DEFAULTS[key];
        if (typeof def === "number" && typeof value === "number" && Number.isFinite(value)) {
            effects[key] = value;
        } else if (typeof def === "string" && typeof value === "string") {
            effects[key] = value;
        } else if (typeof def === "boolean" && typeof value === "boolean") {
            effects[key] = value;
        }
    }
    return effects;
}

function normalizeAmmoTypeEntry(raw, typeId, meta = {}) {
    return {
        id: nonEmptyString(raw.id) ?? typeId,
        name: meta.name ?? localizedName(raw.name),
        extends: nonEmptyString(raw.extends),
        effects: normalizeEffects(raw.effects),
        source: meta.source ?? "base",
        packId: meta.packId ?? null,
    };
}

/* ------------------------------ pack input parsing ------------------------------ */

/**
 * Detects the pack input form.
 *   { packId?, id?, data, source? } wrapper -> data is unpacked
 *   raw pack.json v2 (items[])                -> kind "raw"
 *   compiled IgstrelPacks Lua data            -> kind "compiled"
 */
function unwrapPackInput(input) {
    if (!isObject(input)) return null;
    if (isObject(input.data) && (typeof input.id === "string" || typeof input.packId === "string")) {
        return { data: input.data, packId: nonEmptyString(input.packId) ?? nonEmptyString(input.id), source: input.source ?? null };
    }
    return { data: input, packId: null, source: null };
}

function detectPackKind(data) {
    if (!isObject(data)) return "invalid";
    if (Array.isArray(data.items)) return "raw";
    if (isObject(data.mods) || isObject(data.bodies) || isObject(data.calibers)
        || isObject(data.magazines) || isObject(data.ammo) || isObject(data.batteries)
        || isObject(data.economy) || data.protocolVersion !== undefined) {
        return "compiled";
    }
    return "invalid";
}

function rawPackId(pack) {
    if (isObject(pack?.pack)) return nonEmptyString(pack.pack.id);
    return nonEmptyString(pack?.id);
}

/** Raw pack.json v2 -> compiled-like section shape (mirrors emitters/lua-data.js buildPackData). */
function sectionsFromRawPack(pack, packId, warn) {
    const sections = {
        mods: { LIST: {}, ORDER: [] },
        bodies: { LIST: {} },
        calibers: { LIST: {} },
        magazines: { LIST: {}, ORDER: [] },
        ammo: { TYPES: {}, ORDER: [] },
        batteries: { CAPACITIES: {} },
        economy: { CATALOG: [] },
    };
    const names = new Map(); // itemType -> localized name
    const items = pack.items;
    if (!Array.isArray(items)) {
        warn("malformed_pack", "items не является массивом.");
        return { sections, names, broken: true };
    }
    for (const item of items) {
        if (!isObject(item)) continue;
        const type = item.type;
        const id = nonEmptyString(item.id);
        if (!SUPPORTED_PACK_TYPES.has(type)) continue; // unknown types are ignored (forward compatibility)
        if (!id) {
            warn("malformed_item", `Деталь типа ${type} без корректного id пропущена.`);
            continue;
        }
        const params = isObject(item.params) ? item.params : {};
        const itemType = `${BASE_MOD_ID}.${id}`;
        const name = localizedName(item.name);
        if (name) names.set(itemType, name);
        const price = finiteNumber(item.price);

        if (type === "mod") {
            sections.mods.LIST[id] = {
                ...normalizeModEntry({ ...params, id, itemType, name }, id, { source: "pack", packId }),
            };
            sections.mods.ORDER.push(id);
        } else if (type === "body") {
            sections.bodies.LIST[id] = {
                ...normalizeBodyEntry({ ...params, id, itemType, name }, id, { source: "pack", packId }),
            };
        } else if (type === "caliber") {
            sections.calibers.LIST[id] = {
                ...normalizeCaliberEntry({ ...params, id, ammoPrefix: params.ammoPrefix ?? id }, id, {
                    name, source: "pack", packId,
                }),
            };
        } else if (type === "magazine") {
            sections.magazines.LIST[id] = {
                ...normalizeMagazineEntry({
                    id, itemType, caliberId: params.caliberId, capacity: params.capacity,
                    baseWeight: params.weight, mountOn: params.mountOn,
                }, id, { name, source: "pack", packId }),
            };
            sections.magazines.ORDER.push(id);
        } else if (type === "ammoType") {
            sections.ammo.TYPES[id] = {
                ...normalizeAmmoTypeEntry({ id, name, extends: params.extends, effects: params.effects }, id, {
                    name, source: "pack", packId,
                }),
            };
            sections.ammo.ORDER.push(id);
        } else if (type === "battery") {
            const units = finiteNumber(params.capacityUnits);
            if (units === null || units <= 0) {
                warn("malformed_item", `АКБ ${id}: некорректная ёмкость capacityUnits.`);
                continue;
            }
            const capacity = units * 100;
            sections.batteries.CAPACITIES[itemType] = capacity;
            sections.batteries.ITEMS = sections.batteries.ITEMS ?? {};
            sections.batteries.ITEMS[itemType] = {
                id,
                name,
                capacity,
                weight: finiteNumber(params.weight) ?? 0,
                mountOn: Array.isArray(params.mountOn) ? stringList(params.mountOn) : null,
            };
        }
        if (price !== null) {
            sections.economy.CATALOG.push({
                itemType,
                price,
                category: PACK_CATEGORY_BY_TYPE[type] ?? null,
            });
        }
    }
    return { sections, names, broken: false };
}

/** Compiled IgstrelPacks Lua data -> internal sections (defensive copies). */
function sectionsFromCompiledPack(data, packId, warn) {
    const sections = {
        mods: { LIST: {}, ORDER: [] },
        bodies: { LIST: {} },
        calibers: { LIST: {} },
        magazines: { LIST: {}, ORDER: [] },
        ammo: { TYPES: {}, ORDER: [] },
        batteries: { CAPACITIES: {} },
        economy: { CATALOG: [] },
    };
    const names = new Map();
    const asList = (value) => (isObject(value) ? value : {});
    const asArray = (value, where) => {
        if (value === undefined) return [];
        if (!Array.isArray(value)) {
            warn("malformed_pack", `${where} не является массивом.`);
            return [];
        }
        return value;
    };

    const mods = asList(data.mods);
    const modList = asList(mods.LIST);
    for (const id of orderedKeys(modList, asArray(mods.ORDER, "mods.ORDER"))) {
        if (!isObject(modList[id])) continue;
        sections.mods.LIST[id] = normalizeModEntry(modList[id], id, { source: "pack", packId });
        sections.mods.ORDER.push(id);
    }

    const bodies = asList(data.bodies);
    const bodyList = asList(bodies.LIST);
    for (const [id, raw] of Object.entries(bodyList)) {
        if (!isObject(raw)) continue;
        sections.bodies.LIST[id] = normalizeBodyEntry(raw, id, { source: "pack", packId });
    }

    const calibers = asList(data.calibers);
    const caliberList = asList(calibers.LIST);
    for (const [id, raw] of Object.entries(caliberList)) {
        if (!isObject(raw)) continue;
        sections.calibers.LIST[id] = normalizeCaliberEntry(raw, id, { source: "pack", packId });
    }

    const magazines = asList(data.magazines);
    const magazineList = asList(magazines.LIST);
    for (const id of orderedKeys(magazineList, asArray(magazines.ORDER, "magazines.ORDER"))) {
        if (!isObject(magazineList[id])) continue;
        sections.magazines.LIST[id] = normalizeMagazineEntry(magazineList[id], id, { source: "pack", packId });
        sections.magazines.ORDER.push(id);
    }

    const ammo = asList(data.ammo);
    const ammoTypes = asList(ammo.TYPES);
    for (const id of orderedKeys(ammoTypes, asArray(ammo.ORDER, "ammo.ORDER"))) {
        if (!isObject(ammoTypes[id])) continue;
        sections.ammo.TYPES[id] = normalizeAmmoTypeEntry(ammoTypes[id], id, { source: "pack", packId });
        sections.ammo.ORDER.push(id);
    }

    const batteries = asList(data.batteries);
    const capacities = asList(batteries.CAPACITIES);
    for (const [itemType, value] of Object.entries(capacities)) {
        const capacity = finiteNumber(value);
        if (capacity === null) continue;
        sections.batteries.CAPACITIES[itemType] = capacity;
        const id = scriptNameOf(itemType);
        sections.batteries.ITEMS = sections.batteries.ITEMS ?? {};
        sections.batteries.ITEMS[itemType] = { id, name: null, capacity, weight: null, mountOn: null };
    }

    const economy = asList(data.economy);
    for (const entry of asArray(economy.CATALOG, "economy.CATALOG")) {
        if (!isObject(entry) || typeof entry.itemType !== "string" || entry.itemType === "") continue;
        const price = finiteNumber(entry.price);
        if (price === null) continue;
        sections.economy.CATALOG.push({
            itemType: entry.itemType,
            price,
            category: typeof entry.category === "string" ? entry.category : null,
        });
    }
    return { sections, names, broken: false };
}

/** Collects what a pack claims, mirroring IgstrelPacks.inspectPack/collectState. */
function collectClaims(sections, extraItemTypes = []) {
    const entityIds = new Set();
    const itemTypes = new Set();
    const capacities = new Set();
    const catalog = new Set();

    for (const [id, mod] of Object.entries(sections.mods.LIST)) {
        entityIds.add(id);
        if (mod.itemType) itemTypes.add(mod.itemType);
    }
    for (const [id, body] of Object.entries(sections.bodies.LIST)) {
        entityIds.add(id);
        if (body.itemType) itemTypes.add(body.itemType);
    }
    for (const [id, caliber] of Object.entries(sections.calibers.LIST)) {
        entityIds.add(id);
        void caliber;
    }
    for (const [id, magazine] of Object.entries(sections.magazines.LIST)) {
        entityIds.add(id);
        if (magazine.itemType) itemTypes.add(magazine.itemType);
    }
    for (const id of Object.keys(sections.ammo.TYPES)) entityIds.add(id);
    for (const [itemType, capacity] of Object.entries(sections.batteries.CAPACITIES)) {
        itemTypes.add(itemType);
        capacities.add(capacity);
    }
    for (const entry of sections.economy.CATALOG) catalog.add(entry.itemType);
    for (const itemType of extraItemTypes) if (itemType) itemTypes.add(itemType);
    return { entityIds, itemTypes, capacities, catalog };
}

function collectBaseState(snapshot) {
    const state = {
        entityIds: new Set(),
        itemTypes: new Set(),
        capacities: new Set(),
        catalog: new Set(),
    };
    for (const id of Object.keys(snapshot.mods)) state.entityIds.add(id);
    for (const mod of Object.values(snapshot.mods)) if (mod.itemType) state.itemTypes.add(mod.itemType);
    for (const id of Object.keys(snapshot.bodies)) state.entityIds.add(id);
    for (const body of Object.values(snapshot.bodies)) if (body.itemType) state.itemTypes.add(body.itemType);
    for (const id of Object.keys(snapshot.calibers)) state.entityIds.add(id);
    for (const id of Object.keys(snapshot.magazines)) state.entityIds.add(id);
    for (const mag of Object.values(snapshot.magazines)) if (mag.itemType) state.itemTypes.add(mag.itemType);
    for (const id of Object.keys(snapshot.ammoTypes)) state.entityIds.add(id);
    for (const [itemType, battery] of Object.entries(snapshot.batteries)) {
        state.itemTypes.add(itemType);
        state.capacities.add(battery.capacity);
    }
    for (const entry of snapshot.catalog) state.catalog.add(entry.itemType);
    return state;
}

function findCollisions(claims, state, packId, warn) {
    let count = 0;
    for (const id of [...claims.entityIds].sort()) {
        if (state.entityIds.has(id)) {
            warn("entity_id_collision", `ID сущности ${id} уже занят (база или предыдущий пак).`, { id });
            count += 1;
        }
    }
    for (const itemType of [...claims.itemTypes].sort()) {
        if (state.itemTypes.has(itemType)) {
            warn("item_type_collision", `Тип предмета ${itemType} уже занят (база или предыдущий пак).`, { itemType });
            count += 1;
        }
    }
    for (const capacity of [...claims.capacities].sort((a, b) => a - b)) {
        if (state.capacities.has(capacity)) {
            warn("battery_capacity_collision", `Ёмкость АКБ ${capacity} уже занята (база или предыдущий пак).`, { capacity });
            count += 1;
        }
    }
    for (const itemType of [...claims.catalog].sort()) {
        if (state.catalog.has(itemType)) {
            warn("catalog_item_collision", `Предмет каталога ${itemType} уже есть (база или предыдущий пак).`, { itemType });
            count += 1;
        }
    }
    return count;
}

function addClaimsToState(claims, state) {
    for (const id of claims.entityIds) state.entityIds.add(id);
    for (const itemType of claims.itemTypes) state.itemTypes.add(itemType);
    for (const capacity of claims.capacities) state.capacities.add(capacity);
    for (const itemType of claims.catalog) state.catalog.add(itemType);
}

function mergeSections(snapshot, sections, names, lookup, packId) {
    for (const id of sections.mods.ORDER) {
        const mod = sections.mods.LIST[id];
        if (!mod) continue;
        snapshot.mods[id] = withPackName(mod, names, lookup);
        if (!snapshot.modOrder.includes(id)) snapshot.modOrder.push(id);
    }
    for (const [id, body] of Object.entries(sections.bodies.LIST)) {
        snapshot.bodies[id] = withPackName(body, names, lookup);
        if (!snapshot.bodyOrder.includes(id)) snapshot.bodyOrder.push(id);
    }
    for (const [id, caliber] of Object.entries(sections.calibers.LIST)) {
        snapshot.calibers[id] = withPackName(caliber, names, lookup);
        if (!snapshot.caliberOrder.includes(id)) snapshot.caliberOrder.push(id);
    }
    for (const id of sections.magazines.ORDER) {
        const magazine = sections.magazines.LIST[id];
        if (!magazine) continue;
        snapshot.magazines[id] = withPackName(magazine, names, lookup);
        if (!snapshot.magazineOrder.includes(id)) snapshot.magazineOrder.push(id);
    }
    for (const id of sections.ammo.ORDER) {
        const type = sections.ammo.TYPES[id];
        if (!type) continue;
        snapshot.ammoTypes[id] = withPackName(type, names, lookup);
        if (!snapshot.ammoOrder.includes(id)) snapshot.ammoOrder.push(id);
    }
    for (const [itemType, capacity] of Object.entries(sections.batteries.CAPACITIES)) {
        const info = sections.batteries.ITEMS?.[itemType] ?? null;
        const weightMissing = info?.weight === null || info?.weight === undefined;
        snapshot.batteries[itemType] = {
            itemType,
            id: info?.id ?? scriptNameOf(itemType),
            name: pickName(
                lookup.itemName(itemType),
                pickName(info?.name ?? null, { ru: info?.id ?? scriptNameOf(itemType), en: info?.id ?? scriptNameOf(itemType) }),
            ),
            capacity,
            weight: finiteNumber(info?.weight) ?? 0,
            weightMissing,
            mountOn: Array.isArray(info?.mountOn) ? info.mountOn : null,
            source: "pack",
            packId,
        };
        if (!snapshot.batteryList.includes(itemType)) snapshot.batteryList.push(itemType);
    }
    for (const entry of sections.economy.CATALOG) {
        if (Object.hasOwn(snapshot.prices, entry.itemType)) continue;
        snapshot.catalog.push({ ...entry });
    }
    rebuildPrices(snapshot);
    // Packs may add mods to existing slots/branches; no extra post-processing needed.
    void packId;
}

function withPackName(entry, names, lookup) {
    if (entry.name && (entry.name.ru !== "" || entry.name.en !== "")) return entry;
    const byItem = entry.itemType ? names.get(entry.itemType) : null;
    const fallback = pickName(byItem, {
        ru: entry.id ?? "",
        en: entry.id ?? "",
    });
    void lookup;
    return { ...entry, name: sameName(entry.name, fallback) ? entry.name : fallback };
}

function applyPack(snapshot, input, state, seenPackIds) {
    const unwrapped = unwrapPackInput(input);
    if (!unwrapped) return;
    const { data, source } = unwrapped;
    const kind = detectPackKind(data);
    let packId = unwrapped.packId ?? rawPackId(data);
    if (!packId) packId = `pack-${seenPackIds.size + 1}`;

    if (seenPackIds.has(packId)) return;
    seenPackIds.add(packId);

    const warnings = [];
    const warn = (code, message, extra = {}) => {
        warnings.push({ severity: "warning", code, packId, message, ...extra });
    };

    if (kind === "invalid") {
        warn("malformed_pack", "Пак не распознан (нет items[] или скомпилированных таблиц).");
        snapshot.warnings.push(...warnings);
        snapshot.packs.push({ id: packId, source: source ?? "unknown", applied: false, warnings: warnings.length });
        return;
    }

    if (kind === "compiled") {
        const protocol = data.protocolVersion;
        if (protocol !== undefined && protocol !== 2) {
            warn("unsupported_protocol", `protocolVersion=${String(protocol)} (ожидается 2); пак пропущен.`);
            snapshot.warnings.push(...warnings);
            snapshot.packs.push({ id: packId, source: source ?? "compiled", applied: false, warnings: warnings.length });
            return;
        }
    } else if (kind === "raw") {
        const version = data.schemaVersion;
        if (version !== undefined && version !== 2) {
            warn("unsupported_schema", `schemaVersion=${String(version)} (ожидается 2); пак пропущен.`);
            snapshot.warnings.push(...warnings);
            snapshot.packs.push({ id: packId, source: source ?? "raw", applied: false, warnings: warnings.length });
            return;
        }
    }

    let parsed;
    try {
        parsed = kind === "raw"
            ? sectionsFromRawPack(data, packId, warn)
            : sectionsFromCompiledPack(data, packId, warn);
    } catch (cause) {
        warn("malformed_pack", `Ошибка разбора пака: ${cause?.message ?? String(cause)}`);
        snapshot.warnings.push(...warnings);
        snapshot.packs.push({ id: packId, source: source ?? kind, applied: false, warnings: warnings.length });
        return;
    }
    if (parsed.broken) {
        snapshot.warnings.push(...warnings);
        snapshot.packs.push({ id: packId, source: source ?? kind, applied: false, warnings: warnings.length });
        return;
    }

    const claims = collectClaims(parsed.sections);
    const collisions = findCollisions(claims, state, packId, warn);
    if (collisions > 0) {
        snapshot.warnings.push(...warnings);
        snapshot.packs.push({ id: packId, source: source ?? kind, applied: false, warnings: warnings.length });
        return;
    }

    const lookup = translationLookup(snapshot.translations);
    mergeSections(snapshot, parsed.sections, parsed.names, lookup, packId);
    addClaimsToState(claims, state);
    snapshot.packs.push({ id: packId, source: source ?? kind, applied: true, warnings: warnings.length });
    if (warnings.length > 0) snapshot.warnings.push(...warnings);
}

/* ------------------------------ public API ------------------------------ */

/**
 * Builds the merged catalog snapshot.
 * @param {object} options
 * @param {object|null} [options.base]       base slimState ({ data, physicalItems, ... })
 * @param {object|null} [options.pack]       active raw pack.json or compiled data
 * @param {Array<object>} [options.extraPacks] other packs: raw pack.json, compiled data or { id, data, source }
 */
export function buildCatalog({ base = null, pack = null, extraPacks = [] } = {}) {
    const snapshot = emptyCatalogSnapshot();

    const baseResult = applyBase(snapshot, base);
    void baseResult;
    const state = collectBaseState(snapshot);

    // The active pack is applied first; `seenPackIds` then keeps an extra copy
    // of the same pack (e.g. its compiled Lua) from being merged twice.
    const seenPackIds = new Set();
    if (pack) applyPack(snapshot, pack, state, seenPackIds);

    const extras = Array.isArray(extraPacks) ? extraPacks.filter((entry) => isObject(entry)) : [];
    const normalizedExtras = extras
        .map((entry, index) => {
            const unwrapped = unwrapPackInput(entry);
            if (!unwrapped) return null;
            const id = unwrapped.packId ?? rawPackId(unwrapped.data) ?? `extra-${index + 1}`;
            return { ...unwrapped, packId: id };
        })
        .filter(Boolean)
        .sort((a, b) => String(a.packId).localeCompare(String(b.packId), "en"));
    for (const extra of normalizedExtras) {
        applyPack(snapshot, extra, state, seenPackIds);
    }

    return snapshot;
}

/** Convenience: looks up the catalog price of an item type, or null. */
export function catalogPrice(catalog, itemType) {
    if (!catalog || typeof itemType !== "string") return null;
    const prices = catalog.prices ?? {};
    return Object.hasOwn(prices, itemType) ? prices[itemType] : null;
}

/** Convenience: localized display name of a catalog entry (falls back to id). */
export function catalogDisplayName(entry, lang = "ru") {
    const name = entry?.name;
    if (isObject(name)) {
        const primary = typeof name[lang] === "string" ? name[lang] : "";
        if (primary !== "") return primary;
        const other = lang === "ru" ? name.en : name.ru;
        if (typeof other === "string" && other !== "") return other;
    }
    return entry?.id ?? entry?.itemType ?? "";
}
