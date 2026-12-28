/**
 * Loads the base mod into a JSON-serializable editable state used by the GUI
 * ("База" tab). Nothing is written here: Lua data tables, item/model scripts,
 * translations and icons are parsed into plain objects; a pristine snapshot is
 * kept for diffing/changed-file detection on save.
 */

import fs from "node:fs";
import path from "node:path";
import { inspectPng } from "../icons/png.js";
import { parseLuaAssignment, toPlain } from "./lua-data.js";
import { parseItemScript, parseModelScript } from "./item-scripts.js";
import { resolveStaticModels, validateBaseState } from "./validate.js";

export const BASE_DIRS = Object.freeze({
    luaShared: "42.23/media/lua/shared/Igstrel",
    translate: "42.23/media/lua/shared/Translate",
    scripts: "42.23/media/scripts",
    textures: "common/media/textures",
});

export const BASE_FILES = Object.freeze({
    mods: `${BASE_DIRS.luaShared}/IgstrelMods.lua`,
    bodies: `${BASE_DIRS.luaShared}/IgstrelBodies.lua`,
    calibers: `${BASE_DIRS.luaShared}/IgstrelCalibers.lua`,
    magazines: `${BASE_DIRS.luaShared}/IgstrelMagazineTypes.lua`,
    ammo: `${BASE_DIRS.luaShared}/IgstrelAmmo.lua`,
    config: `${BASE_DIRS.luaShared}/IgstrelConfig.lua`,
    economy: `${BASE_DIRS.luaShared}/IgstrelEconomy.lua`,
    itemsScript: `${BASE_DIRS.scripts}/igstrel_items.txt`,
    modelsScript: `${BASE_DIRS.scripts}/igstrel_models.txt`,
    itemNameRu: `${BASE_DIRS.translate}/RU/ItemName.json`,
    itemNameEn: `${BASE_DIRS.translate}/EN/ItemName.json`,
    uiRu: `${BASE_DIRS.translate}/RU/IG_UI.json`,
    uiEn: `${BASE_DIRS.translate}/EN/IG_UI.json`,
});

export const BASE_MODEL_DIRS = Object.freeze({
    models: "common/media/models_X/NizshiyIgstrel",
    textures: "common/media/textures/NizshiyIgstrel",
});

const REQUIRED_FILES = [
    BASE_FILES.itemsScript,
    BASE_FILES.mods,
    BASE_FILES.bodies,
    BASE_FILES.calibers,
    BASE_FILES.magazines,
    BASE_FILES.ammo,
    BASE_FILES.config,
    BASE_FILES.economy,
    BASE_FILES.itemNameRu,
    BASE_FILES.itemNameEn,
    BASE_FILES.uiRu,
    BASE_FILES.uiEn,
];

function readText(file) {
    return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
}

function readJsonPair(root, ruRel, enRel) {
    const ruText = readText(path.join(root, ...ruRel.split("/")));
    const enText = readText(path.join(root, ...enRel.split("/")));
    return {
        ru: { text: ruText, data: JSON.parse(ruText) },
        en: { text: enText, data: JSON.parse(enText) },
    };
}

function parseAssignment(source, name) {
    const parsed = parseLuaAssignment(source, name);
    return { node: parsed.node, value: toPlain(parsed.node) };
}

/** Verifies that `input` points to (or contains) the base mod folder. */
export function resolveBaseDir(input) {
    const direct = path.resolve(input);
    const candidates = [
        direct,
        path.join(direct, "Contents", "mods", "NizshiyIgstrel"),
        path.join(direct, "NizshiyIgstrel"),
        path.join(direct, "mods", "NizshiyIgstrel"),
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(path.join(candidate, ...BASE_FILES.itemsScript.split("/")))) {
            return candidate;
        }
    }
    return null;
}

/** Lists missing required base files for the editor. */
export function checkBaseLayout(root) {
    return REQUIRED_FILES.filter((rel) => !fs.existsSync(path.join(root, ...rel.split("/"))));
}

function parseScalarAssignments(source, prefix) {
    const result = {};
    const pattern = /^(?:IgstrelConfig|IgstrelEconomy)\.([A-Z][A-Z0-9_]*)\s*=\s*([^\r\n]+)$/gm;
    let match;
    while ((match = pattern.exec(source)) !== null) {
        let line = match[2];
        let quote = null;
        for (let i = 0; i < line.length; i += 1) {
            const ch = line[i];
            if (quote) {
                if (ch === "\\") i += 1;
                else if (ch === quote) quote = null;
            } else if (ch === '"' || ch === "'") {
                quote = ch;
            } else if (ch === "-" && line[i + 1] === "-") {
                line = line.slice(0, i);
                break;
            }
        }
        const raw = line.trim();
        if (raw === "" || raw.startsWith("{") || raw.startsWith("function")) continue;
        if (raw === "true" || raw === "false") result[match[1]] = raw === "true";
        else if (/^-?\d+(?:\.\d+)?$/.test(raw)) result[match[1]] = Number(raw);
        else if (raw.startsWith('"') && raw.endsWith('"')) result[match[1]] = raw.slice(1, -1);
    }
    return result;
}

/** Regex matching a scalar constant assignment inside Config/Economy source. */
export function scalarAssignmentPattern(prefix, name) {
    return new RegExp(`^([ \\t]*${prefix}\\.${name}[ \\t]*=[ \\t]*)([^\\r\\n]*?)([ \\t]*)(--[^\\r\\n]*)?(\\r?\\n|$)`, "m");
}

function parseScriptValues(block) {
    const values = {};
    const types = {};
    if (!block) return { values, types };
    for (const [key, entry] of block.entries) {
        if (["StaticModel", "WorldStaticModel"].includes(key)) continue;
        values[key] = entry.value.value;
        types[key] = entry.value.type;
    }
    return { values, types };
}

function listIcons(root) {
    const dir = path.join(root, ...BASE_DIRS.textures.split("/"));
    try {
        return fs.readdirSync(dir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".png"))
            .map((entry) => entry.name)
            .sort();
    } catch {
        return [];
    }
}

function itemModelFromScript(block) {
    const staticModel = block?.entries.get("StaticModel")?.value.value ?? null;
    const world = block?.entries.get("WorldStaticModel")?.value.value ?? null;
    if (!staticModel && !world) return null;
    if (staticModel && world && staticModel === world) return { target: "both", reuse: staticModel };
    if (staticModel && world) {
        // Preserve both fields as-is; validation warns about differing names and
        // the editor shows target=both with the StaticModel name.
        return { target: "both", reuse: staticModel, worldReuse: world };
    }
    if (staticModel) return { target: "static", reuse: staticModel };
    return { target: "world", reuse: world };
}

/**
 * Loads the base mod state. `pending` = { models: Map/obj token->bytes,
 * textures: Map/obj token->bytes, icons: Map/obj iconName->bytes } optionally
 * supplied by the server session (imported but not yet saved assets).
 */
export function loadBaseState(input, { pending = null } = {}) {
    const root = resolveBaseDir(input);
    if (root === null) {
        throw new Error(`Не найдена база NizshiyIgstrel по пути ${path.resolve(input)} (ожидается папка с ${BASE_FILES.itemsScript}).`);
    }
    const missing = checkBaseLayout(root);
    if (missing.length > 0) {
        throw new Error(`В базе не хватает файлов: ${missing.join(", ")}.`);
    }
    const read = (rel) => readText(path.join(root, ...rel.split("/")));
    const lua = {
        mods: read(BASE_FILES.mods),
        bodies: read(BASE_FILES.bodies),
        calibers: read(BASE_FILES.calibers),
        magazines: read(BASE_FILES.magazines),
        ammo: read(BASE_FILES.ammo),
        config: read(BASE_FILES.config),
        economy: read(BASE_FILES.economy),
    };
    const scriptText = read(BASE_FILES.itemsScript);
    const modelsScriptPath = path.join(root, ...BASE_FILES.modelsScript.split("/"));
    const modelsScriptText = fs.existsSync(modelsScriptPath) ? readText(modelsScriptPath) : "";
    const itemName = readJsonPair(root, BASE_FILES.itemNameRu, BASE_FILES.itemNameEn);
    const igUi = readJsonPair(root, BASE_FILES.uiRu, BASE_FILES.uiEn);
    const script = parseItemScript(scriptText);
    const modelScript = modelsScriptText ? parseModelScript(modelsScriptText) : { moduleName: null, models: [] };

    const data = {
        mods: parseAssignment(lua.mods, "IgstrelMods.LIST").value,
        modsOrder: parseAssignment(lua.mods, "IgstrelMods.ORDER").value,
        bodies: parseAssignment(lua.bodies, "IgstrelBodies.LIST").value,
        calibers: parseAssignment(lua.calibers, "IgstrelCalibers.LIST").value,
        magazines: parseAssignment(lua.magazines, "IgstrelMagazineTypes.LIST").value,
        magazinesOrder: parseAssignment(lua.magazines, "IgstrelMagazineTypes.ORDER").value,
        ammoTypes: parseAssignment(lua.ammo, "IgstrelAmmo.TYPES").value,
        ammoOrder: parseAssignment(lua.ammo, "IgstrelAmmo.ORDER").value,
        ammoDefaults: parseAssignment(lua.ammo, "IgstrelAmmo.EFFECT_DEFAULTS").value,
        ammoRanges: parseAssignment(lua.ammo, "IgstrelAmmo.EFFECT_RANGES").value,
        platforms: parseAssignment(lua.config, "IgstrelConfig.PLATFORMS").value,
        weaponToPlatform: parseAssignment(lua.config, "IgstrelConfig.WEAPON_TO_PLATFORM").value,
        batteryCapacities: parseAssignment(lua.config, "IgstrelConfig.BATTERY_CAPACITIES").value,
        batteryByCapacity: parseAssignment(lua.config, "IgstrelConfig.BATTERY_ITEM_BY_CAPACITY").value,
        catalog: parseAssignment(lua.economy, "IgstrelEconomy.CATALOG").value,
        configScalars: parseScalarAssignments(lua.config, "IgstrelConfig"),
        economyScalars: parseScalarAssignments(lua.economy, "IgstrelEconomy"),
        translations: {
            itemName: { ru: { ...itemName.ru.data }, en: { ...itemName.en.data } },
            igUi: { ru: { ...igUi.ru.data }, en: { ...igUi.en.data } },
        },
        modelScript: modelScript.models,
        icons: listIcons(root),
    };

    const iconsSet = new Set(data.icons);
    const nameOf = (key) => ({
        ru: data.translations.itemName.ru[key] ?? "",
        en: data.translations.itemName.en[key] ?? "",
    });
    const physicalItems = {};

    function addPhysicalItem({
        key, kind, itemId, scriptName, itemType, luaKind = null, luaKey = null, nameKey, extra = {},
    }) {
        const block = script.items.get(scriptName) ?? null;
        const { values: scriptValues, types: scriptTypes } = parseScriptValues(block);
        const iconName = scriptValues.Icon ?? null;
        physicalItems[key] = {
            key,
            kind,
            itemId,
            scriptName,
            itemType,
            luaKind,
            luaKey,
            nameKey: nameKey ?? itemType,
            name: nameOf(nameKey ?? itemType),
            iconName,
            iconFile: iconName ? `common/media/textures/Item_${iconName}.png` : null,
            hasScript: block !== null,
            script: scriptValues,
            scriptTypes,
            scriptOrder: block ? [...block.entries.keys()].filter((k) => !["StaticModel", "WorldStaticModel"].includes(k)) : [],
            model: itemModelFromScript(block),
            ...extra,
        };
    }

    for (const [id, mod] of Object.entries(data.mods)) {
        addPhysicalItem({
            key: id,
            kind: "mod",
            itemId: id,
            scriptName: String(mod.itemType ?? "").split(".").pop(),
            itemType: mod.itemType,
            luaKind: "mods",
            luaKey: id,
            nameKey: mod.itemType,
            extra: {
                igUiKeys: [
                    { role: "name", key: mod.nameKey },
                    { role: "desc", key: mod.descriptionKey, multiline: true },
                ],
            },
        });
    }
    for (const [id, body] of Object.entries(data.bodies)) {
        addPhysicalItem({
            key: id,
            kind: "body",
            itemId: id,
            scriptName: String(body.itemType ?? "").split(".").pop(),
            itemType: body.itemType,
            luaKind: "bodies",
            luaKey: id,
            extra: { igUiKeys: [{ role: "name", key: body.nameKey }] },
        });
    }
    for (const [id, mag] of Object.entries(data.magazines)) {
        addPhysicalItem({
            key: id,
            kind: "magazine",
            itemId: id,
            scriptName: String(mag.itemType ?? "").split(".").pop(),
            itemType: mag.itemType,
            luaKind: "magazines",
            luaKey: id,
            extra: { igUiKeys: [] },
        });
    }
    for (const platformId of Object.keys(data.platforms)) {
        const platform = data.platforms[platformId];
        const scriptName = String(platform.itemType ?? "").split(".").pop();
        addPhysicalItem({
            key: scriptName,
            kind: "weapon",
            itemId: scriptName,
            scriptName,
            itemType: platform.itemType,
            luaKind: "platforms",
            luaKey: platformId,
            extra: { platformId, igUiKeys: [] },
        });
    }
    for (const itemType of Object.keys(data.batteryCapacities)) {
        const scriptName = itemType.split(".").pop();
        addPhysicalItem({
            key: scriptName,
            kind: "battery",
            itemId: scriptName,
            scriptName,
            itemType,
            luaKind: "batteryCapacities",
            luaKey: itemType,
        });
    }
    for (const [caliberId, caliber] of Object.entries(data.calibers)) {
        for (const typeId of data.ammoOrder) {
            const prefix = caliber.ammoPrefix ?? caliberId;
            const scriptName = `IgstrelAmmo${prefix}${typeId}`;
            addPhysicalItem({
                key: scriptName,
                kind: "ammo",
                itemId: scriptName,
                scriptName,
                itemType: `NizshiyIgstrel.${scriptName}`,
                extra: { caliberId, ammoTypeId: typeId },
            });
        }
    }
    for (const [scriptName, block] of script.items) {
        if (physicalItems[scriptName]) continue;
        const itemType = `NizshiyIgstrel.${scriptName}`;
        addPhysicalItem({
            key: scriptName,
            kind: scriptName === "IgstrelStation" ? "station" : (scriptName === "IgstrelWeightCarrier" ? "carrier" : "extra"),
            itemId: scriptName,
            scriptName,
            itemType,
            nameKey: data.translations.itemName.ru[itemType] !== undefined ? itemType : null,
            extra: {},
        });
        if (!data.translations.itemName.ru[itemType]) {
            physicalItems[scriptName].nameKey = null;
            physicalItems[scriptName].name = { ru: "", en: "" };
        }
    }

    // Descriptor lists for dynamic selects.
    const options = {
        calibers: Object.keys(data.calibers),
        bodies: Object.keys(data.bodies),
        mods: Object.keys(data.mods),
        branches: Object.keys(data.translations.igUi.ru).filter((k) => k.startsWith("IGUI_Igstrel_Branch_"))
            .map((k) => k.slice("IGUI_Igstrel_Branch_".length).toLowerCase()),
        slotTypes: ["mod", ...new Set(Object.values(data.bodies).flatMap((b) => Object.keys(b.slots ?? {})))],
        ammoTypes: data.ammoOrder.slice(),
        platforms: Object.keys(data.platforms),
    };
    options.branches = [...new Set([...options.branches, "muzzle", "scope", "stock"])];
    options.slotTypes = [...new Set(options.slotTypes)];

    const fileTexts = {
        [BASE_FILES.mods]: lua.mods,
        [BASE_FILES.bodies]: lua.bodies,
        [BASE_FILES.calibers]: lua.calibers,
        [BASE_FILES.magazines]: lua.magazines,
        [BASE_FILES.ammo]: lua.ammo,
        [BASE_FILES.config]: lua.config,
        [BASE_FILES.economy]: lua.economy,
        [BASE_FILES.itemsScript]: scriptText,
        [BASE_FILES.modelsScript]: modelsScriptText,
        [BASE_FILES.itemNameRu]: itemName.ru.text,
        [BASE_FILES.itemNameEn]: itemName.en.text,
        [BASE_FILES.uiRu]: igUi.ru.text,
        [BASE_FILES.uiEn]: igUi.en.text,
    };

    const state = {
        root,
        moduleName: script.moduleName,
        options,
        data,
        physicalItems,
        fileTexts,
        scriptItemNames: [...script.items.keys()],
    };
    // Validate models now to produce `_modelSpec` values (not sent to browser),
    // and compute model-block assignments (StaticModel/WorldStaticModel names)
    // shown in the UI. Model specs are restored server-side on every request by
    // running this validation again.
    const pendingAssets = normalizePending(pending);
    const issues = validateBaseState(state, pendingAssets);
    state.modelInfo = resolveStaticModels(state).info;
    state.issues = issues.map((entry) => ({ ...entry, text: entry.message }));
    // Snapshot for diffing (embedded in JSON payload sent to the browser).
    state.pristine = {
        data: cloneJson(data),
        items: cloneJson(stripPhysicalItems(physicalItems)),
    };
    return state;
}

function stripPhysicalItems(physicalItems) {
    const result = {};
    for (const [key, item] of Object.entries(physicalItems)) {
        result[key] = {
            name: { ...item.name },
            iconName: item.iconName,
            script: { ...item.script },
            model: item.model ? { ...item.model } : null,
            scriptName: item.scriptName,
        };
    }
    return result;
}

function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
}

/** Items using `iconName` except `exceptKey`. */
export function itemsUsingIcon(physicalItems, iconName, exceptKey) {
    return Object.entries(physicalItems)
        .filter(([key, item]) => key !== exceptKey && item.iconName === iconName)
        .map(([key]) => key);
}

/** Server-side rehydration of a state received from the browser. */
export function rehydrateBaseState(rawState, knownRoot = null) {
    const root = resolveBaseDir(knownRoot ?? rawState?.root);
    if (root === null) {
        throw new Error("Папка базы не найдена (возможно, перемещена).");
    }
    return { ...rawState, root };
}

/** Normalizes the pending-assets object held by the server. */
export function normalizePending(pending) {
    return {
        models: { ...(pending?.models ?? {}) },
        textures: { ...(pending?.textures ?? {}) },
        icons: { ...(pending?.icons ?? {}) },
    };
}

/** Reads raw bytes from pending assets or the base mod filesystem. */
export function createBaseAssetReader(state, pending = {}) {
    const pendingModels = pending.models ?? {};
    const pendingTextures = pending.textures ?? {};
    return (relPath) => {
        const rel = String(relPath).replace(/^\/+/, "");
        if (rel.startsWith("models/")) {
            if (Object.hasOwn(pendingModels, rel)) return pendingModels[rel];
            const base = rel.slice("models/".length);
            for (const candidate of [
                `${BASE_MODEL_DIRS.models}/${base}`,
                `${BASE_MODEL_DIRS.models}/models/${base}`,
                `common/media/models_X/${base}`,
            ]) {
                const file = path.join(state.root, ...candidate.split("/"));
                if (fs.existsSync(file)) {
                    try { return fs.readFileSync(file); } catch { /* ignore */ }
                }
            }
            return null;
        }
        if (rel.startsWith("textures/")) {
            if (Object.hasOwn(pendingTextures, rel)) return pendingTextures[rel];
            const base = rel.slice("textures/".length);
            for (const candidate of [
                `${BASE_MODEL_DIRS.textures}/${base}`,
                `${BASE_DIRS.textures}/${base}`,
            ]) {
                const file = path.join(state.root, ...candidate.split("/"));
                if (fs.existsSync(file)) {
                    try { return fs.readFileSync(file); } catch { /* ignore */ }
                }
            }
            return null;
        }
        return null;
    };
}

/** Validates that icon file bytes are a PNG; returns error/warning info. */
export function inspectIconBytes(data) {
    const info = inspectPng(data);
    if (!info.ok) return { ok: false, error: `Файл не является корректным PNG (${info.reason}).` };
    if (info.width !== 32 || info.height !== 32) {
        return { ok: true, warning: `Размер ${info.width}x${info.height}; рекомендуется 32x32.` };
    }
    return { ok: true };
}
