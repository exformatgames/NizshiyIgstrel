/**
 * Emits the generated IgstrelPacks registration file (protocol v2).
 */

import { BASE_CONTRACT } from "../core/base-contract.js";
import { GENERATOR_NAME, GENERATOR_VERSION, PROTOCOL_VERSION } from "../version.js";
import { luaString, toLua } from "./lua-literal.js";
import {
    ammoTypeNameKey,
    bodyNameKey,
    caliberNameKey,
    modTranslationKeys,
} from "./keys.js";

export function buildModEntry(pack, part) {
    const params = part.params;
    const keys = modTranslationKeys(pack, part);
    const entry = {
        id: part.id,
        nameKey: keys.nameKey,
        descriptionKey: keys.descriptionKey,
        itemType: `${BASE_CONTRACT.baseModId}.${part.id}`,
        weight: params.weight,
        slotType: params.slotType,
        branch: params.branch,
        branchKey: params.branchKey,
        requiresAll: params.requiresAll,
        requiresAny: params.requiresAny,
        conflicts: params.conflicts,
    };
    if (params.exclusiveGroup !== undefined) {
        entry.exclusiveGroup = params.exclusiveGroup;
    }
    if (params.platforms !== undefined) {
        entry.platforms = params.platforms;
    }
    if (params.compatibleBodies !== undefined) {
        entry.compatibleBodies = params.compatibleBodies;
    }
    if (params.compatibleCalibers !== undefined) {
        entry.compatibleCalibers = params.compatibleCalibers;
    }
    entry.hotSwap = params.hotSwap;
    entry.fieldTool = params.fieldTool;
    entry.modifiers = params.modifiers;
    entry.grants = params.grants;
    if (params.caliberId !== undefined) {
        entry.caliberId = params.caliberId;
    }
    entry.stationPrice = params.stationPrice;
    return entry;
}

function buildBodyEntry(pack, part) {
    const params = part.params;
    return {
        id: part.id,
        nameKey: bodyNameKey(pack, part.id),
        itemType: `${BASE_CONTRACT.baseModId}.${part.id}`,
        platform: params.platform,
        calibers: params.calibers,
        slots: params.slots,
        rules: params.rules,
        modifiers: params.modifiers,
        weight: params.weight,
        branches: params.branches,
    };
}

function buildCaliberData(pack, caliberParts) {
    const list = {};
    for (const part of caliberParts) {
        const params = part.params;
        // Calibers define the round only; magazines are separate entities
        // (IgstrelMagazineTypes) and are not embedded here anymore.
        list[part.id] = {
            id: part.id,
            nameKey: caliberNameKey(pack, part.id),
            piercingN: params.piercingN,
            weightPerRound: params.weightPerRound,
            ammoPrefix: params.ammoPrefix,
        };
    }
    return { LIST: list };
}

function buildMagazineData(magazineParts) {
    if (magazineParts.length === 0) {
        return null;
    }
    const list = {};
    for (const part of magazineParts) {
        const params = part.params;
        list[part.id] = {
            id: part.id,
            itemType: `${BASE_CONTRACT.baseModId}.${part.id}`,
            caliberId: params.caliberId,
            capacity: params.capacity,
            baseWeight: params.weight,
        };
    }
    return {
        ORDER: magazineParts.map((part) => part.id),
        LIST: list,
    };
}

export function buildCatalog(model) {
    return model.physicalItems
        .filter((item) => item.price !== undefined)
        .map((item) => ({
            itemType: `${BASE_CONTRACT.baseModId}.${item.id}`,
            price: item.price,
            category: item.category,
        }));
}

export function buildPackData(model) {
    const mods = model.parts.filter((part) => part.type === "mod");
    const bodies = model.parts.filter((part) => part.type === "body");
    const calibers = model.parts.filter((part) => part.type === "caliber");
    const magazineParts = model.parts.filter((part) => part.type === "magazine");
    const ammoTypes = model.parts.filter((part) => part.type === "ammoType");
    const batteries = model.parts.filter((part) => part.type === "battery");

    const data = { protocolVersion: PROTOCOL_VERSION };

    if (mods.length > 0) {
        const list = {};
        for (const part of mods) {
            list[part.id] = buildModEntry(model.pack, part);
        }
        data.mods = {
            ORDER: mods.map((part) => part.id),
            LIST: list,
        };
    }

    if (bodies.length > 0) {
        const list = {};
        for (const part of bodies) {
            list[part.id] = buildBodyEntry(model.pack, part);
        }
        data.bodies = { LIST: list };
    }

    if (calibers.length > 0) {
        data.calibers = buildCaliberData(model.pack, calibers);
    }

    const magazines = buildMagazineData(magazineParts);
    if (magazines !== null) {
        data.magazines = magazines;
    }

    if (ammoTypes.length > 0) {
        const types = {};
        for (const part of ammoTypes) {
            const entry = {
                id: part.id,
                nameKey: ammoTypeNameKey(model.pack, part.id),
            };
            if (part.params.extends !== undefined) {
                entry.extends = part.params.extends;
            }
            if (part.params.effects !== undefined && Object.keys(part.params.effects).length > 0) {
                // Deterministic key order: contract order first, then any extras sorted.
                const effects = {};
                for (const key of Object.keys(BASE_CONTRACT.ammoEffectDefaults)) {
                    if (Object.hasOwn(part.params.effects, key)) {
                        effects[key] = part.params.effects[key];
                    }
                }
                for (const key of Object.keys(part.params.effects).sort()) {
                    if (!Object.hasOwn(effects, key)) {
                        effects[key] = part.params.effects[key];
                    }
                }
                entry.effects = effects;
            }
            types[part.id] = entry;
        }
        data.ammo = {
            TYPES: types,
            ORDER: ammoTypes.map((part) => part.id),
        };
    }

    if (batteries.length > 0) {
        const capacities = new Map();
        const byCapacity = new Map();
        for (const part of batteries) {
            const itemType = `${BASE_CONTRACT.baseModId}.${part.id}`;
            const centi = part.params.capacityUnits * 100;
            capacities.set(itemType, centi);
            byCapacity.set(centi, itemType);
        }
        data.batteries = {
            CAPACITIES: capacities,
            ITEM_BY_CAPACITY: byCapacity,
        };
    }

    const catalog = buildCatalog(model);
    if (catalog.length > 0) {
        data.economy = { CATALOG: catalog };
    }

    return data;
}

export function emitLuaData(model) {
    const data = buildPackData(model);
    if (Object.keys(data).length === 1) {
        return null;
    }
    const packKey = luaString(model.pack.id);
    const content = [
        `-- Generated by ${GENERATOR_NAME} ${GENERATOR_VERSION}. Do not edit by hand.`,
        "IgstrelPacks = IgstrelPacks or {}",
        "",
        `IgstrelPacks[${packKey}] = ${toLua(data)}`,
        "",
        `return IgstrelPacks[${packKey}]`,
        "",
    ].join("\n");
    return {
        path: `42.23/media/lua/shared/IgstrelPacks/${model.pack.id}.lua`,
        content,
    };
}
