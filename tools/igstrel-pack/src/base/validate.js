/**
 * Validation and save planning for the base mod editor. Works on the
 * JSON-serializable state from state.js (plus pending uploaded assets kept on
 * the server). Produces issue lists with UI field paths and computes the full
 * new file contents for save (only files whose text changed are written).
 */

import fs from "node:fs";
import path from "node:path";
import { error, warning } from "../core/diagnostics.js";
import { BASE_CONTRACT } from "../core/base-contract.js";
import { BASE_GAME_MODEL_DEFS } from "../core/base-model-defs.js";
import { MODEL_NAME_PATTERN, isBinaryFbx, referencedTextureNames } from "../core/model-assets.js";
import { inspectPng } from "../icons/png.js";
import { parseLuaAssignment, toPlain } from "./lua-data.js";
import { replaceNode, valuesEqual } from "./lua-write.js";
import {
    applyItemScriptEdits,
    formatScriptValue,
    parseItemScript,
    parseModelScript,
    renderBaseModelScript,
    removeItemScriptKey,
    setItemScriptKey,
} from "./item-scripts.js";
import { PART_SCRIPT_FIELDS, WEAPON_SCRIPT_FIELDS } from "./field-registry.js";
import { fieldTooltipInfo } from "./weapon-field-info.js";
import {
    BASE_FILES,
    BASE_MODEL_DIRS,
    createBaseAssetReader,
    itemsUsingIcon,
    scalarAssignmentPattern,
} from "./state.js";

export const BASE_ITEM_MODEL_DEFAULT_NAME = "IgstrelBase";

const KNOWN_MODEL_NAMES = new Set(Object.keys(BASE_GAME_MODEL_DEFS));

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
}

function listContains(list, value) {
    return Array.isArray(list) && list.includes(value);
}

function arrayOf(value) {
    return Array.isArray(value) ? value : [];
}

export function modelNameForItem(scriptName) {
    const sanitized = `${BASE_ITEM_MODEL_DEFAULT_NAME}_${String(scriptName ?? "")}`.replace(/[^A-Za-z0-9_]/g, "_");
    return sanitized === `${BASE_ITEM_MODEL_DEFAULT_NAME}_` ? `${BASE_ITEM_MODEL_DEFAULT_NAME}Model` : sanitized;
}

function sectionsFor(kind) {
    if (kind === "weapon") return ["main", "media", "other"];
    return ["main", "media", "other"];
}

/**
 * Validates the editable state. Returns issues with `path` using UI field keys:
 *   `items.<key>.<field>`, `items.<key>.script.<Key>`, `items.<key>.name.ru`,
 *   `items.<key>.igUi.<role>.ru`, `mods.<id>.params.<field>`, ...
 */
export function validateBaseState(state, pending = {}) {
    const issues = [];
    const data = state.data;
    const add = (severity, code, issuePath, message) => {
        issues.push(severity === "warning" ? warning(code, issuePath, message) : error(code, issuePath, message));
    };

    // Everything that will be written/validated is first materialized via the
    // script plan (without throwing on edits) to get the effective script text.
    const scriptPlan = planScripts(state);
    const scriptParsed = scriptPlan.scriptText !== null ? parseItemScript(scriptPlan.scriptText) : { items: new Map() };
    const physical = state.physicalItems ?? {};

    /* ------------------------------ Lua data ------------------------------ */
    const modIds = Object.keys(data.mods ?? {});
    for (const [id, mod] of Object.entries(data.mods ?? {})) {
        const basePath = `mods.${id}`;
        if (!isPlainObject(mod)) {
            add("error", "invalid_type", basePath, "Запись мода должна быть таблицей.");
            continue;
        }
        if (!listContains(data.modsOrder, id)) {
            add("error", "not_in_order", `${basePath}.item`, `Мод ${id} отсутствует в IgstrelMods.ORDER.`);
        }
        if (mod.id !== id) {
            add("error", "id_mismatch", `${basePath}.item`, `id="${mod.id}" не совпадает с ключом "${id}".`);
        }
        if (!finiteNumber(mod.weight) || mod.weight <= 0) {
            add("error", "invalid_value", `${basePath}.params.weight`, "Вес должен быть положительным числом.");
        }
        if (mod.fieldTool !== undefined && !["none", "screwdriver"].includes(mod.fieldTool)) {
            add("error", "invalid_value", `${basePath}.params.fieldTool`, "fieldTool должен быть none или screwdriver.");
        }
        if (mod.stationPrice !== undefined && (!finiteNumber(mod.stationPrice) || mod.stationPrice < 0)) {
            add("error", "invalid_value", `${basePath}.params.stationPrice`, "stationPrice должен быть неотрицательным числом.");
        }
        if (mod.slotType !== undefined && mod.slotType !== "mod") {
            const provided = Object.values(data.bodies ?? {}).some((body) => (body.slots?.[mod.slotType] ?? 0) > 0);
            if (!provided) {
                add("error", "invalid_value", `${basePath}.params.slotType`, `Слот "${mod.slotType}" не предусмотрен ни одним корпусом.`);
            }
        }
        checkScriptWeightSync(add, `${basePath}.params.weight`, mod.weight, state.pristine?.data?.mods?.[id]?.weight, scriptParsed.items.get(String(mod.itemType ?? "").split(".").pop()));
        if (mod.branch !== undefined && !state.options.branches.includes(mod.branch)) {
            add("error", "invalid_value", `${basePath}.params.branch`, `Неизвестная ветка "${mod.branch}".`);
        }
        checkModifiers(add, `${basePath}.params.modifiers`, mod.modifiers, data);
        if (mod.grants !== undefined) {
            if (!isPlainObject(mod.grants)) {
                add("error", "invalid_type", `${basePath}.params.grants`, "grants должен быть объектом.");
            } else {
                for (const [grantKey, value] of Object.entries(mod.grants)) {
                    if (grantKey !== "batteryHotSwap") {
                        add("error", "unknown_field", `${basePath}.params.grants.${grantKey}`, `Неизвестное разрешение "${grantKey}".`);
                    } else if (typeof value !== "boolean") {
                        add("error", "invalid_type", `${basePath}.params.grants.${grantKey}`, "Разрешение должно быть true/false.");
                    }
                }
            }
        }
        for (const listName of ["requiresAll", "requiresAny", "conflicts", "compatibleBodies", "compatibleCalibers", "platforms"]) {
            checkStringList(add, `${basePath}.params.${listName}`, mod[listName]);
        }
        for (const listName of ["requiresAll", "requiresAny", "conflicts"]) {
            for (const refId of arrayOf(mod[listName])) {
                if (refId === id) {
                    add("error", "invalid_value", `${basePath}.params.${listName}`, `${listName} ссылается на самого себя.`);
                } else if (!modIds.includes(refId)) {
                    add("error", "unknown_reference", `${basePath}.params.${listName}`, `Неизвестный мод "${refId}".`);
                }
            }
        }
        for (const refId of arrayOf(mod.compatibleBodies)) {
            if (!Object.hasOwn(data.bodies ?? {}, refId)) {
                add("error", "unknown_reference", `${basePath}.params.compatibleBodies`, `Неизвестный корпус "${refId}".`);
            }
        }
        for (const refId of arrayOf(mod.compatibleCalibers)) {
            if (!Object.hasOwn(data.calibers ?? {}, refId)) {
                add("error", "unknown_reference", `${basePath}.params.compatibleCalibers`, `Неизвестный калибр "${refId}".`);
            }
        }
        for (const platformId of arrayOf(mod.platforms)) {
            if (!Object.hasOwn(data.platforms ?? {}, platformId)) {
                add("error", "unknown_reference", `${basePath}.params.platforms`, `Неизвестная платформа "${platformId}".`);
            }
        }
        if (mod.caliberId !== undefined) {
            if (!Object.hasOwn(data.calibers ?? {}, mod.caliberId)) {
                add("error", "unknown_reference", `${basePath}.params.caliberId`, `Неизвестный калибр "${mod.caliberId}".`);
            } else {
                const supported = Object.values(data.bodies ?? {}).some((body) =>
                    (mod.compatibleBodies === undefined || listContains(mod.compatibleBodies, body.id))
                    && listContains(body.calibers, mod.caliberId));
                if (!supported) {
                    add("error", "caliber_not_supported_by_compatible_body", `${basePath}.params.caliberId`,
                        `Калибр "${mod.caliberId}" не поддерживается ни одним совместимым корпусом.`);
                }
            }
        }
    }

    for (const [id, body] of Object.entries(data.bodies ?? {})) {
        const basePath = `bodies.${id}`;
        if (!isPlainObject(body)) {
            add("error", "invalid_type", basePath, "Запись корпуса должна быть таблицей.");
            continue;
        }
        if (body.id !== id) {
            add("error", "id_mismatch", `${basePath}.item`, `id="${body.id}" не совпадает с ключом "${id}".`);
        }
        if (!Object.hasOwn(data.platforms ?? {}, body.platform)) {
            add("error", "invalid_value", `${basePath}.params.platform`, `Неизвестная платформа "${body.platform}".`);
        }
        if (!isStringListLike(body.calibers) || arrayOf(body.calibers).length === 0) {
            add("error", "invalid_value", `${basePath}.params.calibers`, "Список калибров не должен быть пустым.");
        } else {
            for (const caliberId of arrayOf(body.calibers)) {
                if (!Object.hasOwn(data.calibers ?? {}, caliberId)) {
                    add("error", "unknown_reference", `${basePath}.params.calibers`, `Неизвестный калибр "${caliberId}".`);
                }
            }
        }
        for (const requiredSlot of ["magazine", "battery", "mod"]) {
            if (body.slots?.[requiredSlot] === undefined) {
                add("error", "invalid_value", `${basePath}.params.slots.${requiredSlot}`, `Слот "${requiredSlot}" не задан.`);
            }
        }
        for (const [slotType, value] of Object.entries(body.slots ?? {})) {
            if (!finiteNumber(value) || value < 0 || !Number.isInteger(value)) {
                add("error", "invalid_value", `${basePath}.params.slots.${slotType}`, "Количество слотов должно быть целым неотрицательным числом.");
            }
        }
        if (!isPlainObject(body.rules)) {
            add("error", "invalid_type", `${basePath}.params.rules`, "rules должен быть объектом.");
        } else {
            if (typeof body.rules.allowLoadedMagSwap !== "boolean") {
                add("error", "invalid_type", `${basePath}.params.rules.allowLoadedMagSwap`, "Ожидается true/false.");
            }
            if (typeof body.rules.batteryHotSwap !== "boolean") {
                add("error", "invalid_type", `${basePath}.params.rules.batteryHotSwap`, "Ожидается true/false.");
            }
            if (!isStringListLike(body.rules.fireModes) || arrayOf(body.rules.fireModes).length === 0) {
                add("error", "invalid_value", `${basePath}.params.rules.fireModes`, "Нужен хотя бы один режим огня.");
            } else {
                for (const mode of arrayOf(body.rules.fireModes)) {
                    if (!["Single", "Auto"].includes(mode)) {
                        add("error", "invalid_value", `${basePath}.params.rules.fireModes`, `Неизвестный режим огня "${mode}".`);
                    }
                }
            }
        }
        checkModifiers(add, `${basePath}.params.modifiers`, body.modifiers, data);
        if (!finiteNumber(body.weight) || body.weight <= 0) {
            add("error", "invalid_value", `${basePath}.params.weight`, "Вес должен быть положительным числом.");
        }
        checkStringList(add, `${basePath}.params.branches`, body.branches);
        for (const branch of arrayOf(body.branches)) {
            if (!state.options.branches.includes(branch)) {
                add("error", "invalid_value", `${basePath}.params.branches`, `Неизвестная ветка "${branch}".`);
            }
        }
        checkScriptWeightSync(add, `${basePath}.params.weight`, body.weight, state.pristine?.data?.bodies?.[id]?.weight, scriptParsed.items.get(String(body.itemType ?? "").split(".").pop()));
    }

    for (const [id, caliber] of Object.entries(data.calibers ?? {})) {
        const basePath = `calibers.${id}`;
        if (caliber.id !== id) {
            add("error", "id_mismatch", `${basePath}.item`, `id="${caliber.id}" не совпадает с ключом "${id}".`);
        }
        if (!finiteNumber(caliber.piercingN) || caliber.piercingN < 1 || !Number.isInteger(caliber.piercingN)) {
            add("error", "invalid_value", `${basePath}.piercingN`, "piercingN должен быть целым >= 1.");
        }
        if (!finiteNumber(caliber.weightPerRound) || caliber.weightPerRound <= 0) {
            add("error", "invalid_value", `${basePath}.weightPerRound`, "weightPerRound должен быть положительным числом.");
        }
        if (typeof caliber.ammoPrefix !== "string" || caliber.ammoPrefix === "") {
            add("error", "invalid_value", `${basePath}.ammoPrefix`, "ammoPrefix должен быть непустой строкой.");
        }
        if (!Object.values(data.bodies ?? {}).some((body) => listContains(body.calibers, id))) {
            add("error", "caliber_not_supported_by_body", basePath, `Калибр ${id} не поддерживается ни одним корпусом.`);
        }
        if (!Object.values(data.magazines ?? {}).some((mag) => mag.caliberId === id)) {
            add("error", "caliber_has_no_magazine", basePath, `У калибра ${id} нет ни одного магазина.`);
        }
    }

    for (const [id, mag] of Object.entries(data.magazines ?? {})) {
        const basePath = `magazines.${id}`;
        if (!listContains(data.magazinesOrder, id)) {
            add("error", "not_in_order", `${basePath}.item`, `Магазин ${id} отсутствует в IgstrelMagazineTypes.ORDER.`);
        }
        if (mag.id !== id) {
            add("error", "id_mismatch", `${basePath}.item`, `id="${mag.id}" не совпадает с ключом "${id}".`);
        }
        if (!Object.hasOwn(data.calibers ?? {}, mag.caliberId)) {
            add("error", "unknown_reference", `${basePath}.caliberId`, `Неизвестный калибр "${mag.caliberId}".`);
        }
        if (!finiteNumber(mag.capacity) || mag.capacity <= 0 || !Number.isInteger(mag.capacity)) {
            add("error", "invalid_value", `${basePath}.capacity`, "capacity должен быть целым > 0.");
        }
        if (!finiteNumber(mag.baseWeight) || mag.baseWeight <= 0) {
            add("error", "invalid_value", `${basePath}.baseWeight`, "baseWeight должен быть положительным числом.");
        }
        if (typeof mag.itemType !== "string" || !mag.itemType.startsWith(`${state.moduleName}.`)) {
            add("error", "invalid_value", `${basePath}.itemType`, `itemType должен начинаться с ${state.moduleName}.`);
        }
        checkScriptWeightSync(add, `${basePath}.baseWeight`, mag.baseWeight, state.pristine?.data?.magazines?.[id]?.baseWeight, scriptParsed.items.get(String(mag.itemType ?? "").split(".").pop()));
    }
    const magItemTypes = new Map();
    for (const [id, mag] of Object.entries(data.magazines ?? {})) {
        if (magItemTypes.has(mag.itemType)) {
            add("error", "duplicate_item_type", `magazines.${id}.itemType`, `itemType ${mag.itemType} уже занят магазином ${magItemTypes.get(mag.itemType)}.`);
        } else {
            magItemTypes.set(mag.itemType, id);
        }
    }

    const ammoIds = data.ammoOrder ?? [];
    if (ammoIds.length === 0) {
        add("error", "invalid_value", "ammoTypes", "IgstrelAmmo.ORDER не должен быть пустым.");
    }
    for (const [id, ammo] of Object.entries(data.ammoTypes ?? {})) {
        const basePath = `ammoTypes.${id}`;
        if (!ammoIds.includes(id)) {
            add("error", "not_in_order", basePath, `Тип патрона ${id} отсутствует в IgstrelAmmo.ORDER.`);
        }
        if (ammo.id !== id) {
            add("error", "id_mismatch", `${basePath}.item`, `id="${ammo.id}" не совпадает с ключом "${id}".`);
        }
        if (ammo.extends !== undefined) {
            if (!Object.hasOwn(data.ammoTypes ?? {}, ammo.extends)) {
                add("error", "unknown_reference", `${basePath}.extends`, `Неизвестный тип патрона "${ammo.extends}".`);
            } else if (ammo.extends === id) {
                add("error", "extends_cycle", `${basePath}.extends`, "Тип наследует сам себя.");
            } else {
                const seen = new Set([id]);
                let parent = ammo.extends;
                while (parent) {
                    if (seen.has(parent)) {
                        add("error", "extends_cycle", `${basePath}.extends`, "Цикл наследования extends.");
                        break;
                    }
                    seen.add(parent);
                    parent = data.ammoTypes[parent]?.extends;
                }
            }
        }
        if (ammo.effects !== undefined) {
            if (!isPlainObject(ammo.effects)) {
                add("error", "invalid_type", `${basePath}.effects`, "effects должен быть объектом.");
            } else {
                for (const [key, value] of Object.entries(ammo.effects)) {
                    const def = data.ammoDefaults?.[key];
                    if (def === undefined) {
                        add("error", "unknown_ammo_effect", `${basePath}.effects.${key}`, `Неизвестный эффект "${key}".`);
                        continue;
                    }
                    if (typeof def !== typeof value) {
                        add("error", "invalid_type", `${basePath}.effects.${key}`, `Ожидается значение типа ${typeof def}.`);
                        continue;
                    }
                    if (typeof def === "number") {
                        const range = data.ammoRanges?.[key];
                        if (range) {
                            if (value < range.min || value > range.max) {
                                add("error", "invalid_value", `${basePath}.effects.${key}`,
                                    `Значение ${value} вне диапазона ${range.min}..${range.max}.`);
                            }
                            if (range.integer && !Number.isInteger(value)) {
                                add("error", "invalid_value", `${basePath}.effects.${key}`, "Ожидается целое число.");
                            }
                        }
                    }
                }
            }
        }
    }
    for (const id of ammoIds) {
        if (!Object.hasOwn(data.ammoTypes ?? {}, id)) {
            add("error", "invalid_value", "ammoTypes", `В ORDER указан неизвестный тип "${id}".`);
        }
    }

    for (const [platformId, platform] of Object.entries(data.platforms ?? {})) {
        const itemEntry = Object.values(physical).find((item) => item.kind === "weapon" && item.platformId === platformId);
        const basePath = itemEntry ? `items.${itemEntry.key}.platform` : `platforms.${platformId}`;
        if (platform.id !== platformId) {
            add("error", "id_mismatch", basePath, `id="${platform.id}" не совпадает с ключом "${platformId}".`);
        }
        if (!Object.hasOwn(data.bodies ?? {}, platform.defaultBody)) {
            add("error", "unknown_reference", `${basePath}.defaultBody`, `Неизвестный корпус "${platform.defaultBody}".`);
        } else {
            const body = data.bodies[platform.defaultBody];
            if (body.platform !== platformId) {
                add("error", "invalid_value", `${basePath}.defaultBody`, "defaultBody относится к другой платформе.");
            }
            if (!listContains(body.calibers, platform.defaultCaliber)) {
                add("error", "invalid_value", `${basePath}.defaultCaliber`, "defaultCaliber не поддерживается defaultBody.");
            }
        }
        if (platform.fixedCaliber !== undefined && platform.fixedCaliber !== null && !Object.hasOwn(data.calibers ?? {}, platform.fixedCaliber)) {
            add("error", "unknown_reference", `${basePath}.fixedCaliber`, `Неизвестный калибр "${platform.fixedCaliber}".`);
        }
        if (!finiteNumber(platform.magazineSize) || platform.magazineSize < 0 || !Number.isInteger(platform.magazineSize)) {
            add("error", "invalid_value", `${basePath}.magazineSize`, "magazineSize должен быть целым >= 0.");
        }
        const block = scriptParsed.items.get(String(platform.itemType ?? "").split(".").pop());
        void block;
    }
    for (const [itemType, platformId] of Object.entries(data.weaponToPlatform ?? {})) {
        if (!Object.hasOwn(data.platforms ?? {}, platformId)) {
            add("error", "unknown_reference", `platforms.${platformId}`, `WEAPON_TO_PLATFORM[${itemType}] ссылается на неизвестную платформу "${platformId}".`);
        } else if (data.platforms[platformId].itemType !== itemType) {
            add("error", "invalid_value", `platforms.${platformId}.itemType`, `WEAPON_TO_PLATFORM[${itemType}] не совпадает с platform.itemType.`);
        }
    }

    // Batteries
    const capacities = data.batteryCapacities ?? {};
    const byCapacity = data.batteryByCapacity ?? {};
    const capacitySeen = new Map();
    for (const [itemType, capacity] of Object.entries(capacities)) {
        const scriptName = itemType.split(".").pop();
        const basePath = `items.${scriptName}.battery`;
        if (!finiteNumber(capacity) || capacity <= 0) {
            add("error", "invalid_value", `${basePath}.capacityUnits`, "Ёмкость должна быть положительным числом.");
            continue;
        }
        if (capacity % 100 !== 0) {
            add("warning", "battery_capacity_not_whole", `${basePath}.capacityUnits`, `Ёмкость ${capacity} не кратна 100 (1 ед. = 100).`);
        }
        if (capacitySeen.has(capacity)) {
            add("error", "battery_capacity_collision", `${basePath}.capacityUnits`, `Ёмкость ${capacity} уже занята ${capacitySeen.get(capacity)}.`);
        }
        capacitySeen.set(capacity, itemType);
    }
    for (const [capacity, itemType] of Object.entries(byCapacity)) {
        if (capacities[itemType] !== Number(capacity)) {
            add("error", "invalid_value", "batteries", `ITEM_BY_CAPACITY[${capacity}] ссылается на ${itemType} с другой ёмкостью.`);
        }
    }
    for (const key of Object.keys(physical)) {
        const item = physical[key];
        if (item.kind !== "battery") continue;
        const block = scriptParsed.items.get(item.scriptName);
        if (block) {
            checkScriptWeightSync(add, `items.${key}.script.Weight`,
                item.script?.Weight, state.pristine?.items?.[key]?.script?.Weight, block);
        }
    }

    /* ------------------------------ physical items ------------------------------ */
    for (const [key, item] of Object.entries(physical)) {
        if (!item) continue;
        const basePath = `items.${key}`;
        if (Object.hasOwn(item, "nameKey")) {
            for (const lang of ["ru", "en"]) {
                const text = data.translations?.itemName?.[lang]?.[item.nameKey];
                if (typeof text !== "string" || text.trim() === "") {
                    add("error", "missing_translation", `${basePath}.name.${lang}`, `Нет перевода ItemName для ${item.nameKey} (${lang.toUpperCase()}).`);
                }
            }
        }
        for (const entry of item.igUiKeys ?? []) {
            for (const lang of ["ru", "en"]) {
                const text = data.translations?.igUi?.[lang]?.[entry.key];
                if (typeof text !== "string" || text.trim() === "") {
                    add("error", "missing_translation", `${basePath}.igUi.${entry.role}.${lang}`,
                        `Нет перевода IG_UI для ${entry.key} (${lang.toUpperCase()}).`);
                }
            }
        }
        if (item.scriptName) {
            const block = scriptParsed.items.get(item.scriptName);
            if (!block) {
                add("error", "missing_item_script", basePath, `В igstrel_items.txt нет item ${item.scriptName}.`);
            }
        }
        // Icon
        if (typeof item.iconName === "string" && item.iconName !== "") {
            const iconRel = `common/media/textures/Item_${item.iconName}.png`;
            const check = itemIconIssue(state, pending, iconRel, item.iconName);
            if (check?.error) {
                add("error", "missing_icon", `${basePath}.icon`, check.error);
            } else if (check?.warning) {
                add("warning", "icon_size", `${basePath}.icon`, check.warning);
            }
            const pristineIcon = state.pristine?.items?.[key]?.iconName ?? null;
            const users = itemsUsingIcon(physical, item.iconName, key);
            if (users.length > 0) {
                if (item.iconName !== pristineIcon) {
                    // User changed the icon of this item to a shared one: warn about
                    // which other items use it and where the file is shared.
                    add("warning", "shared_icon", `${basePath}.icon`,
                        `Иконка ${item.iconName} общая: её также используют ${users.join(", ")}. `
                        + "Файл Item_" + item.iconName + ".png будет перезаписан для всех; "
                        + `для отдельной иконки загрузите новый PNG (будет создан Item_${item.scriptName}.png).`);
                } else if (pending.icons && Object.hasOwn(pending.icons, item.iconName)) {
                    add("warning", "shared_icon", `${basePath}.icon`,
                        `Иконка ${item.iconName} общая (${users.join(", ")}): новый PNG будет записан в общий файл.`);
                }
            }
        }
        // Model
        const modelResult = validateBaseItemModel(state, pending, item, `${basePath}.model`, scriptPlan);
        issues.push(...modelResult.issues);
        item._modelSpec = modelResult.spec;
    }

    // Aimed firearms must have a `muzzle` attachment on their held model:
    // IsoGameCharacter.isRangedWeaponReady() returns false when the model in
    // the primary hand has no muzzle attachment, so CombatManager.pressedAttack
    // never reaches the attack/shot code and the weapon silently stops firing.
    for (const [key, item] of Object.entries(physical)) {
        if (!item || item.kind !== "weapon") continue;
        const block = item.scriptName ? scriptParsed.items.get(item.scriptName) : null;
        if (!block) continue;
        const script = item.script ?? {};
        if (script.IsAimedFirearm !== true) continue;
        const spec = item._modelSpec;
        const staticSlot = spec?.static ?? null;
        // No held model override: the item keeps its script/StaticModel model.
        // Resolve that name (script StaticModel) so an existing model without
        // `muzzle` is still reported; no model at all (vanilla sprites) is fine.
        const heldBlockName = staticSlot
            ? staticSlot.name
            : (block.entries.get("StaticModel")?.value.value ?? block.entries.get("WeaponSprite")?.value.value ?? null);
        if (!heldBlockName) continue;
        const heldModel = staticSlot
            ? heldModelForSlot(staticSlot, scriptPlan, state)
            : heldModelForName(String(heldBlockName), scriptPlan, state);
        if (heldModel === null) continue; // block is not resolvable; other rules already report it
        if (!heldModel.attachments || !Object.hasOwn(heldModel.attachments, "muzzle")) {
            // The held model's block may be the same one used on the ground
            // (world) — the muzzle is only needed for the in-hand view, but the
            // block is shared by name, so the warning is about the held slot.
            // Adding `attachment muzzle` to the block fixes both.
            add("warning", "firearm_muzzle_missing", `items.${key}.model.static`,
                "У оружия с IsAimedFirearm=true модель в руках должна иметь attachment muzzle — иначе игра считает оружие не готовым к выстрелу и оно не стреляет (isRangedWeaponReady). "
                + `Добавьте muzzle в блок «${heldModel.name ?? "модели"}» (offset/rotate по кончику ствола, rotate = -90 0 0 для пистолетов и -90 0 -180 для винтовок).`);
        }
    }

    /* ------------------------------ script fields ------------------------------ */
    for (const [key, item] of Object.entries(physical)) {
        const block = item?.scriptName ? scriptParsed.items.get(item.scriptName) : null;
        if (!block) continue;
        const basePath = `items.${key}.script`;
        for (const [fieldKey, entry] of block.entries) {
            if (["StaticModel", "WorldStaticModel"].includes(fieldKey)) continue;
            const original = item.scriptTypes?.[fieldKey];
            const descriptor = (item.kind === "weapon" ? WEAPON_SCRIPT_FIELDS : PART_SCRIPT_FIELDS)[fieldKey];
            const wantsInteger = descriptor?.kind === "integer" || descriptor?.integer === true;
            const value = entry.value.value;
            if (original === "number" && (typeof value !== "number" || !Number.isFinite(value))) {
                add("error", "invalid_value", `${basePath}.${fieldKey}`, `Поле ${fieldKey} должно быть числом.`);
            } else if (wantsInteger && (typeof value !== "number" || !Number.isInteger(value))) {
                add("error", "invalid_value", `${basePath}.${fieldKey}`, `Поле ${fieldKey} должно быть целым числом.`);
            } else if (original === "boolean" && typeof value !== "boolean") {
                add("error", "invalid_value", `${basePath}.${fieldKey}`, `Поле ${fieldKey} должно быть true/false.`);
            } else if (item.kind === "weapon" && typeof value === "number" && Number.isFinite(value)) {
                // Range validation for weapon fields uses the same tooltip reference
                // (hard limits: descriptor min/max, then WEAPON_FIELD_INFO min/max).
                const info = fieldTooltipInfo(fieldKey, descriptor);
                const min = descriptor?.min ?? info?.info?.min;
                const max = descriptor?.max ?? info?.info?.max;
                if ((typeof min === "number" && Number.isFinite(min) && value < min)
                    || (typeof max === "number" && Number.isFinite(max) && value > max)) {
                    const range = min !== undefined && max !== undefined
                        ? `${min}…${max}`
                        : (min !== undefined ? `≥ ${min}` : `≤ ${max}`);
                    add("error", "invalid_value", `${basePath}.${fieldKey}`,
                        `Поле ${fieldKey} должно быть в диапазоне ${range} (сейчас ${value}).`);
                }
            }
        }
        if (!item.hasScript && item.kind !== "station" && item.kind !== "carrier" && item.kind !== "extra") {
            add("error", "missing_item_script", `items.${key}`, `Нет скрипта для ${item.scriptName}.`);
        }
    }

    /* ------------------------------ economy / config ------------------------------ */
    const catalog = data.catalog ?? [];
    const catalogSeen = new Map();
    const translatorItemTypes = new Set(Object.values(physical).map((item) => item.itemType));
    for (let index = 0; index < catalog.length; index += 1) {
        const entry = catalog[index];
        const basePath = `catalog.${index}`;
        if (!isPlainObject(entry) || typeof entry.itemType !== "string" || entry.itemType === "") {
            add("error", "invalid_type", basePath, "Запись каталога должна быть объектом с itemType.");
            continue;
        }
        if (catalogSeen.has(entry.itemType)) {
            add("error", "duplicate_catalog_item", basePath, `Товар ${entry.itemType} уже есть в каталоге (строка ${catalogSeen.get(entry.itemType) + 1}).`);
        } else {
            catalogSeen.set(entry.itemType, index);
        }
        if (!finiteNumber(entry.price) || entry.price <= 0) {
            add("error", "invalid_value", `${basePath}.price`, "Цена должна быть положительным числом.");
        }
        if (typeof entry.category !== "string" || entry.category === "") {
            add("error", "invalid_value", `${basePath}.category`, "Категория должна быть непустой строкой.");
        }
        if (!translatorItemTypes.has(entry.itemType)) {
            add("warning", "unknown_catalog_item", `${basePath}.itemType`, `Товар ${entry.itemType} не найден среди предметов базы.`);
        }
    }
    for (const [name, spec] of Object.entries({
        STARTING_CREDITS: { min: 0, integer: true },
        PRICE_PER_ENERGY_UNIT: { min: 0 },
        PRICE_PER_ROUND_INVENTORY: { min: 0 },
        PRICE_PER_ROUND_STATION: { min: 0 },
        MOD_INSTALL_PRICE: { min: 0 },
        MOD_REMOVE_PRICE: { min: 0 },
        BODY_SWAP_PRICE: { min: 0 },
        PRICE_PER_CONDITION: { min: 0 },
        SELL_PRICE_PERCENT: { min: 0, max: 100 },
    })) {
        const value = data.economyScalars?.[name];
        if (value === undefined) continue;
        if (!finiteNumber(value) || value < spec.min || (spec.max !== undefined && value > spec.max)
            || (spec.integer && !Number.isInteger(value))) {
            add("error", "invalid_value", `economy.${name}`, `Некорректное значение ${name}: ${value}.`);
        }
    }
    for (const [name, spec] of Object.entries({
        VERSION: { min: 1, integer: true },
        CENTI: { min: 1, integer: true },
        BASE_SHOT_COST: { min: 0 },
        BUILTIN_BATTERY_CAPACITY: { min: 0 },
        MIN_SHOT_COST: { min: 0 },
        FIELD_ACTION_TICKS: { min: 0 },
        ELECTRICAL_LEVEL_THRESHOLD: { min: 0, max: 10 },
        MAG_SWAP_BASE_TICKS: { min: 0 },
        MAG_SWAP_MIN_TICKS: { min: 0 },
        STATION_MAX_DISTANCE: { min: 0 },
    })) {
        const value = data.configScalars?.[name];
        if (value === undefined) continue;
        if (!finiteNumber(value) || value < spec.min || (spec.max !== undefined && value > spec.max)
            || (spec.integer && !Number.isInteger(value))) {
            add("error", "invalid_value", `config.${name}`, `Некорректное значение ${name}: ${value}.`);
        }
    }
    if (finiteNumber(data.configScalars?.MIN_SHOT_COST) && finiteNumber(data.configScalars?.BASE_SHOT_COST)
        && data.configScalars.MIN_SHOT_COST > data.configScalars.BASE_SHOT_COST) {
        add("error", "invalid_value", "config.MIN_SHOT_COST", "MIN_SHOT_COST не может быть больше BASE_SHOT_COST.");
    }
    for (const debugName of ["DEBUG", "STATION_ACCESS_DEBUG"]) {
        if (data.configScalars?.[debugName] === true) {
            add("warning", "debug_flag", `config.${debugName}`, `Отладочный флаг ${debugName} включён.`);
        }
    }
    for (const [name, value] of Object.entries(data.configScalars ?? {})) {
        const original = state.pristine?.data?.configScalars?.[name];
        if (typeof original === "boolean" && typeof value !== "boolean") {
            add("error", "invalid_type", `config.${name}`, `Ожидается true/false.`);
        } else if (typeof original === "number" && !finiteNumber(value)) {
            add("error", "invalid_type", `config.${name}`, `Ожидается число.`);
        }
    }
    for (const [name, value] of Object.entries(data.economyScalars ?? {})) {
        const original = state.pristine?.data?.economyScalars?.[name];
        if (typeof original === "boolean" && typeof value !== "boolean") {
            add("error", "invalid_type", `economy.${name}`, `Ожидается true/false.`);
        } else if (typeof original === "number" && !finiteNumber(value)) {
            add("error", "invalid_type", `economy.${name}`, `Ожидается число.`);
        }
    }

    return issues;
}

function itemIconIssue(state, pendingAssets, rel, iconName) {
    const pendingIcons = pendingAssets.icons ?? {};
    if (Object.hasOwn(pendingIcons, iconName)) {
        const info = inspectPng(Buffer.from(pendingIcons[iconName].data ?? pendingIcons[iconName]));
        if (!info.ok) return { error: `PNG ${rel} битый (${info.reason}).` };
        if (info.width !== 32 || info.height !== 32) {
            return { warning: `Иконка ${iconName} имеет размер ${info.width}x${info.height}; рекомендуется 32x32.` };
        }
        return null;
    }
    const absolute = path.join(state.root, ...rel.split("/"));
    try {
        const info = inspectPng(fs.readFileSync(absolute));
        if (!info.ok) return { error: `Файл ${rel} не является корректным PNG (${info.reason}).` };
        if (info.width !== 32 || info.height !== 32) {
            return { warning: `Иконка ${rel} имеет размер ${info.width}x${info.height}; рекомендуется 32x32.` };
        }
        return null;
    } catch {
        return { error: `Файл иконки не найден: ${rel}.` };
    }
}

function checkScriptWeightSync(add, basePath, dataWeight, pristineWeight, block) {
    if (!block || block.entries.get("Weight") === undefined) return;
    if (valuesEqual(dataWeight, pristineWeight)) return;
    const actual = block.entries.get("Weight").value.value;
    if (finiteNumber(dataWeight) && finiteNumber(actual) && Math.abs(dataWeight - actual) > 1e-9) {
        add("warning", "script_weight_sync", basePath,
            `Вес в данных (${dataWeight}) и в скрипте (${actual}) различаются; при сохранении Weight синхронизируется.`);
    }
}

function checkModifiers(add, basePath, modifiers, data) {
    if (modifiers === undefined) return;
    if (!isPlainObject(modifiers)) {
        add("error", "invalid_type", basePath, "modifiers должен быть объектом.");
        return;
    }
    const known = new Set(BASE_CONTRACT.modifiers ?? []);
    for (const [key, value] of Object.entries(modifiers)) {
        if (!known.has(key)) {
            add("error", "unknown_modifier", `${basePath}.${key}`, `Неизвестный ключ модификатора "${key}".`);
        }
        if (!finiteNumber(value)) {
            add("error", "invalid_type", `${basePath}.${key}`, "Значение модификатора должно быть числом.");
        }
    }
}

function checkStringList(add, basePath, value) {
    if (value === undefined) return;
    if (!isStringListLike(value) || (Array.isArray(value) && value.some((entry) => typeof entry !== "string" || entry === ""))) {
        add("error", "invalid_type", basePath, "Ожидается список непустых строк.");
        return;
    }
    const list = Array.isArray(value) ? value : [];
    const seen = new Set();
    for (const entry of list) {
        if (seen.has(entry)) {
            add("error", "duplicate_list_entry", basePath, `Значение "${entry}" указано дважды.`);
        }
        seen.add(entry);
    }
}

/** Lua tables without array items serialize to `{}` -> JS object; empty list check. */
function isStringListLike(value) {
    if (Array.isArray(value)) return true;
    return isPlainObject(value) && Object.keys(value).length === 0;
}

/* ------------------------------ item models ------------------------------ */

const MODEL_SLOT_FIELDS = new Set(["reuse", "file", "texture", "scale", "attachment"]);
const LEGACY_MODEL_FIELDS = new Set(["target", "reuse", "texture", "scale", "attachment", "file", "reuseWorld", "worldReuse"]);

/**
 * Normalizes the item model state into two independent slots:
 *   { static: slot|null, world: slot|null }
 * where slot = { reuse?|file?, texture?, scale?, attachment? }.
 * Legacy flat objects `{ target: "static"|"world"|"both", reuse, ... }` are
 * still accepted for backward compatibility with older saved sessions.
 */
function normalizeItemModelInput(rawModel, basePath, add) {
    const hasSlots = Object.hasOwn(rawModel, "static") || Object.hasOwn(rawModel, "world");
    if (hasSlots) {
        for (const key of Object.keys(rawModel)) {
            if (key !== "static" && key !== "world") {
                add("error", "unknown_field", `${basePath}.${key}`, `Неизвестное поле модели "${key}".`);
            }
        }
        return { static: rawModel.static ?? null, world: rawModel.world ?? null };
    }
    for (const key of Object.keys(rawModel)) {
        if (!LEGACY_MODEL_FIELDS.has(key)) {
            add("error", "unknown_field", `${basePath}.${key}`, `Неизвестное поле модели "${key}".`);
        }
    }
    let target = rawModel.target ?? "both";
    if (!["static", "world", "both"].includes(target)) {
        add("error", "invalid_value", `${basePath}.target`, "target должен быть static, world или both.");
        target = "both";
    }
    const baseSlot = {};
    for (const key of ["reuse", "file", "texture", "scale", "attachment"]) {
        if (rawModel[key] !== undefined) baseSlot[key] = rawModel[key];
    }
    const worldOverride = typeof rawModel.worldReuse === "string" && rawModel.worldReuse !== ""
        ? rawModel.worldReuse
        : (typeof rawModel.reuseWorld === "string" && rawModel.reuseWorld !== "" ? rawModel.reuseWorld : null);
    const slots = { static: null, world: null };
    if (target === "static" || target === "both") slots.static = { ...baseSlot };
    if (target === "world" || target === "both") {
        slots.world = { ...baseSlot };
        if (worldOverride) {
            delete slots.world.file;
            slots.world.reuse = worldOverride;
        }
    }
    return slots;
}

/**
 * Validates a model object of a physical item:
 *   null/undefined — no model;
 *   { static: slot|null, world: slot|null } where
 *     slot = { reuse?: "<ModelName>", file?: "models/<file>.fbx",
 *              texture?: "textures/<file>.png"|"<file>.png", scale?: number, attachment?: {...} }
 * static = StaticModel (held in hands), world = WorldStaticModel (lying on the ground).
 * reuse can be a base-game model or a model block already present in the base
 * model script; overrides are allowed for any reused model and produce a block
 * with the same mesh and changed texture/scale/attachments.
 */
export function validateBaseItemModel(state, pending, item, basePath, scriptPlan = null) {
    const issues = [];
    const rawModel = item.model;
    if (rawModel === undefined || rawModel === null) {
        return { spec: null, issues };
    }
    const add = (severity, code, p, message) => {
        issues.push(severity === "warning" ? warning(code, p, message) : error(code, p, message));
    };
    if (!isPlainObject(rawModel)) {
        add("error", "invalid_type", basePath, "Модель должна быть объектом или null.");
        return { spec: null, issues };
    }
    const slots = normalizeItemModelInput(rawModel, basePath, add);
    const spec = { static: null, world: null };
    for (const slotName of ["static", "world"]) {
        const rawSlot = slots[slotName];
        if (rawSlot === null || rawSlot === undefined) continue;
        spec[slotName] = validateModelSlot(
            state, pending, item, slotName, rawSlot, `${basePath}.${slotName}`, add, issues, scriptPlan,
        );
    }
    if (!spec.static && !spec.world && !issues.some((entry) => entry.severity === "error")) {
        add("error", "invalid_value", basePath, "Укажите модель (reuse) или загрузите FBX (file) хотя бы для одного слота.");
    }
    return { spec, issues };
}

function validateModelSlot(state, pending, item, slotName, rawSlot, slotPath, add, issues, scriptPlan) {
    if (!isPlainObject(rawSlot)) {
        add("error", "invalid_type", slotPath, "Слот модели должен быть объектом или null.");
        return null;
    }
    for (const key of Object.keys(rawSlot)) {
        if (!MODEL_SLOT_FIELDS.has(key)) {
            add("error", "unknown_field", `${slotPath}.${key}`, `Неизвестное поле модели "${key}".`);
        }
    }
    const hasFile = typeof rawSlot.file === "string" && rawSlot.file !== "";
    const hasReuse = typeof rawSlot.reuse === "string" && rawSlot.reuse !== "";
    if (hasFile && hasReuse) {
        add("error", "invalid_value", slotPath, "Нельзя указывать одновременно file и reuse.");
        return null;
    }
    if (!hasFile && !hasReuse) {
        add("error", "invalid_value", `${slotPath}.reuse`, "Укажите модель (reuse) или загрузите FBX (file).");
        return null;
    }

    /* --- texture override (pending upload or existing base texture) --- */
    let texture = null;
    if (rawSlot.texture !== undefined && rawSlot.texture !== null && rawSlot.texture !== "") {
        if (typeof rawSlot.texture !== "string") {
            add("error", "invalid_value", `${slotPath}.texture`, "Текстура должна быть строкой с именем PNG.");
        } else {
            const clean = rawSlot.texture.replace(/^\/+/, "");
            if (clean.includes("..") || path.isAbsolute(clean) || clean.includes("\\")) {
                add("error", "invalid_model_texture_path", `${slotPath}.texture`, "Недопустимый путь к текстуре.");
            } else {
                const candidates = clean.includes("/") ? [clean, `textures/${clean}`] : [`textures/${clean}`];
                let data = null;
                let token = null;
                for (const candidate of candidates) {
                    const info = resolveBaseTexture(state, pending, candidate);
                    if (info !== null) {
                        data = info.data;
                        token = info.pending ? candidate : null;
                        break;
                    }
                }
                // Also allow a pending texture matched by basename.
                if (data === null) {
                    const baseName = clean.split("/").pop();
                    for (const [pendingToken, payload] of Object.entries(pending.textures ?? {})) {
                        if (pendingToken.split("/").pop() === baseName || pendingToken.split("/").pop() === baseName.replace(/\.png$/i, "")) {
                            data = Buffer.from(payload.data ?? payload);
                            token = pendingToken;
                            break;
                        }
                    }
                }
                if (data === null) {
                    add("error", "model_texture_missing", `${slotPath}.texture`, `Файл текстуры не найден: ${clean}.`);
                } else if (!inspectPng(data).ok) {
                    add("error", "model_texture_not_png", `${slotPath}.texture`, `Файл ${clean} не является корректным PNG.`);
                } else {
                    texture = { file: `textures/${clean.split("/").pop()}`, data, token };
                }
            }
        }
    }
    let scale;
    if (rawSlot.scale !== undefined && rawSlot.scale !== null && rawSlot.scale !== "") {
        if (!finiteNumber(rawSlot.scale) || rawSlot.scale <= 0) {
            add("error", "invalid_value", `${slotPath}.scale`, "scale должен быть положительным числом.");
        } else {
            scale = rawSlot.scale;
        }
    }
    let attachment;
    if (rawSlot.attachment !== undefined && rawSlot.attachment !== null) {
        attachment = validateAttachment(rawSlot.attachment, `${slotPath}.attachment`, add);
    }

    if (hasFile) {
        const cleanFile = rawSlot.file.replace(/^\/+/, "");
        if (cleanFile.includes("..") || path.isAbsolute(cleanFile) || cleanFile.includes("\\") || !/\.fbx$/i.test(cleanFile)) {
            add("error", "invalid_model_path", `${slotPath}.file`, "FBX должен быть файлом .fbx без \"..\" и обратных слэшей.");
            return null;
        }
        const fileName = cleanFile.split("/").pop();
        const token = `models/${fileName}`;
        let data = null;
        let foundToken = token;
        if (Object.hasOwn(pending.models ?? {}, token)) {
            data = Buffer.from(pending.models[token].data ?? pending.models[token]);
        } else if (Object.hasOwn(pending.models ?? {}, cleanFile)) {
            data = Buffer.from(pending.models[cleanFile].data ?? pending.models[cleanFile]);
            foundToken = cleanFile;
        } else {
            for (const candidate of [
                `${BASE_MODEL_DIRS.models}/${fileName}`,
                `common/media/models_X/${fileName}`,
            ]) {
                const file = path.join(state.root, ...candidate.split("/"));
                if (fs.existsSync(file)) {
                    try {
                        data = fs.readFileSync(file);
                        break;
                    } catch { /* ignore */ }
                }
            }
        }
        if (data === null) {
            add("error", "model_file_missing", `${slotPath}.file`, `Файл модели не найден: ${fileName}.`);
        } else if (!isBinaryFbx(data)) {
            add("error", "model_not_fbx", `${slotPath}.file`, `Файл ${fileName} не является бинарным FBX.`);
        }
        if (issues.some((entry) => entry.severity === "error")) {
            return null;
        }
        // Companion texture from the FBX itself (if referenced and uploaded/available).
        let textureFile = texture?.file ?? null;
        let textureToken = texture?.token ?? null;
        if (!texture) {
            for (const companion of referencedTextureNames(data)) {
                if (companion.includes("..") || companion.includes("/") || companion.includes("\\")) continue;
                const lowered = companion.toLowerCase();
                const pendingEntry = Object.entries(pending.textures ?? {})
                    .find(([key]) => key.split("/").pop().toLowerCase() === lowered);
                if (pendingEntry) {
                    const bytes = Buffer.from(pendingEntry[1].data ?? pendingEntry[1]);
                    if (inspectPng(bytes).ok) {
                        textureFile = `textures/${companion}`;
                        textureToken = pendingEntry[0];
                        break;
                    }
                }
            }
        }
        return {
            target: slotName,
            name: modelNameForItem(item.scriptName),
            model: null,
            file: foundToken,
            fileBase: fileName.replace(/\.fbx$/i, ""),
            textureFile,
            textureToken,
            scale,
            attachment,
            source: "file",
        };
    }

    /* --- reuse existing model (base game or base model script) --- */
    const modelName = rawSlot.reuse;
    if (!MODEL_NAME_PATTERN.test(modelName)) {
        add("error", "invalid_value", `${slotPath}.reuse`, "Имя модели должно состоять из A-Za-z0-9_.");
        return null;
    }
    const known = knownBaseModelNames(state, scriptPlan);
    if (!known.has(modelName)) {
        add("error", "unknown_reuse_model", `${slotPath}.reuse`,
            `Модель "${modelName}" не найдена ни среди моделей base game, ни среди моделей базы.`);
        return null;
    }
    const gameDef = BASE_GAME_MODEL_DEFS[modelName];
    const hasOverrides = texture !== null || scale !== undefined || attachment !== undefined;
    const effectiveDef = gameDef ? gameDefFromTuple(gameDef) : baseModelDefFromBlocks(scriptPlan, modelName, state);
    if (hasOverrides && !effectiveDef) {
        add("error", "invalid_value", `${slotPath}.reuse`, `Не удалось найти определение модели "${modelName}" для переопределения.`);
    }
    if (issues.some((entry) => entry.severity === "error")) {
        return null;
    }
    let block = null;
    if (hasOverrides) {
        // Overrides are materialized as a new block under the item's own name:
        // same mesh as the source model, different texture/scale/attachments.
        block = {
            mesh: effectiveDef?.mesh ?? null,
            texture: texture ? null : (effectiveDef?.texture ?? null),
            textureOverride: texture ? texture.file : null,
            scale: scale ?? effectiveDef?.scale ?? null,
            attachments: { ...(effectiveDef?.attachments ?? {}), ...(attachment ?? {}) },
        };
    }
    return {
        target: slotName,
        name: modelName,
        model: block,
        textureFile: texture?.file ?? null,
        textureToken: texture?.token ?? null,
        scale,
        attachment,
        source: gameDef ? "basegame" : "base",
    };
}

function validateAttachment(raw, basePath, add) {
    if (!isPlainObject(raw)) {
        add("error", "invalid_type", basePath, "attachment должен быть объектом { имя: { offset?, rotate?, scale?, bone? } }.");
        return undefined;
    }
    const result = {};
    for (const [name, spec] of Object.entries(raw)) {
        if (!/^[A-Za-z0-9_]+$/.test(name)) {
            add("error", "invalid_value", `${basePath}.${name}`, "Имя крепления должно состоять из A-Za-z0-9_.");
            continue;
        }
        if (!isPlainObject(spec)) {
            add("error", "invalid_type", `${basePath}.${name}`, "Параметры крепления должны быть объектом.");
            continue;
        }
        const clean = {};
        for (const key of Object.keys(spec)) {
            if (!["offset", "rotate", "scale", "bone"].includes(key)) {
                add("error", "unknown_field", `${basePath}.${name}.${key}`, `Неизвестное поле крепления "${key}".`);
            }
        }
        for (const vectorKey of ["offset", "rotate"]) {
            if (spec[vectorKey] === undefined) continue;
            const vec = spec[vectorKey];
            if (!Array.isArray(vec) || vec.length !== 3 || !vec.every(finiteNumber)) {
                add("error", "invalid_value", `${basePath}.${name}.${vectorKey}`, `${vectorKey} должен быть массивом из 3 чисел [x, y, z].`);
            } else {
                clean[vectorKey] = vec.slice();
            }
        }
        if (spec.scale !== undefined) {
            if (!finiteNumber(spec.scale) || spec.scale <= 0) {
                add("error", "invalid_value", `${basePath}.${name}.scale`, "scale крепления должен быть положительным числом.");
            } else {
                clean.scale = spec.scale;
            }
        }
        if (spec.bone !== undefined) {
            if (typeof spec.bone !== "string" || !/^[A-Za-z0-9_.-]+$/.test(spec.bone)) {
                add("error", "invalid_value", `${basePath}.${name}.bone`, "bone должен быть непустым именем кости (A-Za-z0-9_.-).");
            } else {
                clean.bone = spec.bone;
            }
        }
        if (Object.keys(clean).length > 0) {
            result[name] = clean;
        }
    }
    return Object.keys(result).length > 0 ? result : undefined;
}

/** Expands compact snapshot attachments ({o,r,s,b}) to PZ field names. */
export function expandAttachments(attachments) {
    const result = {};
    for (const [name, spec] of Object.entries(attachments ?? {})) {
        const expanded = {};
        if (spec.offset !== undefined) expanded.offset = Array.isArray(spec.offset) ? spec.offset.slice() : spec.offset;
        if (spec.rotate !== undefined) expanded.rotate = Array.isArray(spec.rotate) ? spec.rotate.slice() : spec.rotate;
        if (spec.scale !== undefined) expanded.scale = spec.scale;
        if (spec.bone !== undefined) expanded.bone = spec.bone;
        if (spec.o !== undefined) expanded.offset = Array.isArray(spec.o) ? spec.o.slice() : spec.o;
        if (spec.r !== undefined) expanded.rotate = Array.isArray(spec.r) ? spec.r.slice() : spec.r;
        if (spec.s !== undefined) expanded.scale = spec.s;
        if (spec.b !== undefined) expanded.bone = spec.b;
        result[name] = expanded;
    }
    return result;
}

function gameDefFromTuple(entry) {
    const [mesh, texture, scale, attachments] = entry;
    return {
        mesh,
        texture: texture || null,
        scale: scale || null,
        attachments: expandAttachments(attachments || {}),
    };
}

/** Texture bytes from pending uploads, base model textures dir, or base textures dir. */
export function resolveBaseTexture(state, pendingAssets, rel) {
    const clean = String(rel).replace(/^\/+/, "");
    if (!clean.startsWith("textures/") || clean.includes("..") || clean.includes("\\")) {
        return null;
    }
    const pendingTextures = pendingAssets.textures ?? {};
    if (Object.hasOwn(pendingTextures, clean)) {
        return { file: clean, data: Buffer.from(pendingTextures[clean].data ?? pendingTextures[clean]), pending: true };
    }
    const baseName = clean.slice("textures/".length);
    for (const candidate of [`${BASE_MODEL_DIRS.textures}/${baseName}`, `common/media/textures/${baseName}`]) {
        const file = path.join(state.root, ...candidate.split("/"));
        if (fs.existsSync(file)) {
            try {
                return { file: clean, data: fs.readFileSync(file) };
            } catch {
                return null;
            }
        }
    }
    return null;
}

function knownBaseModelNames(state, scriptPlan) {
    const names = new Set(Object.keys(BASE_GAME_MODEL_DEFS));
    for (const entry of state.data.modelScript ?? []) {
        names.add(entry.name);
    }
    void scriptPlan;
    return names;
}

function baseModelDefFromBlocks(scriptPlan, name, state) {
    if (scriptPlan?.blocks) {
        const found = scriptPlan.blocks.find((entry) => entry.name === name);
        if (found) return found;
    }
    const existing = (state.data.modelScript ?? []).find((entry) => entry.name === name);
    if (existing) {
        return {
            mesh: existing.mesh,
            texture: existing.texture,
            scale: existing.scale,
            attachments: existing.attachments ?? {},
        };
    }
    return null;
}

/* ------------------------------ script planning ------------------------------ */

function parseNumberText(text) {
    return /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(String(text).trim());
}

/**
 * Computes the effective item script text after applying UI edits:
 *   - script values: items[key].script[Key] compared with pristine value (set/remove);
 *   - synced weights from Lua data (mods/bodies/magazines/battery);
 *   - StaticModel / WorldStaticModel derived from item models.
 * Returns { scriptText, blocks, modelPlans }.
 */
export function planScripts(state) {
    let text = state.fileTexts[BASE_FILES.itemsScript] ?? "";
    const originalText = text;
    const operations = [];
    const pristineItems = state.pristine?.items ?? {};
    const parsedOriginal = parseItemScript(originalText);
    const typer = (scriptName, key) => parsedOriginal.items.get(scriptName)?.entries.get(key)?.value.type ?? null;
    const parsedCurrent = parseItemScript(originalText);
    const edits = [];

    for (const [key, item] of Object.entries(state.physicalItems ?? {})) {
        const scriptName = item?.scriptName;
        if (!scriptName) continue;
        const original = pristineItems[key]?.script ?? {};
        for (const [fieldKey, value] of Object.entries(item.script ?? {})) {
            if (fieldKey === "Weight") continue;
            if (valuesEqual(value, original[fieldKey])) continue;
            const type = typer(scriptName, fieldKey);
            operations.push({ scriptName, key: fieldKey, type: "set", value, typeHint: type });
            edits.push({ item: scriptName, key: fieldKey, rawValue: formatScriptValueFor(value, type) });
        }
        for (const fieldKey of Object.keys(original)) {
            if (fieldKey === "Weight" || Object.hasOwn(item.script ?? {}, fieldKey)) continue;
            operations.push({ scriptName, key: fieldKey, type: "remove" });
            edits.push({ item: scriptName, key: fieldKey, rawValue: null });
        }
    }
    // Weight sync from Lua data and script-only weights (battery/weapon).
    for (const [key, item] of Object.entries(state.physicalItems ?? {})) {
        if (!item?.scriptName) continue;
        const block = parsedCurrent.items.get(item.scriptName);
        if (!block) continue;
        let weight = null;
        let pristineWeight = null;
        if (item.kind === "mod") {
            weight = state.data.mods?.[key]?.weight;
            pristineWeight = state.pristine?.data?.mods?.[key]?.weight;
        } else if (item.kind === "body") {
            weight = state.data.bodies?.[key]?.weight;
            pristineWeight = state.pristine?.data?.bodies?.[key]?.weight;
        } else if (item.kind === "magazine") {
            weight = state.data.magazines?.[key]?.baseWeight;
            pristineWeight = state.pristine?.data?.magazines?.[key]?.baseWeight;
        } else if (item.kind === "weapon") {
            weight = item.script?.Weight;
            pristineWeight = pristineItems[key]?.script?.Weight;
        } else if (item.kind === "battery") {
            weight = item.script?.Weight;
            pristineWeight = pristineItems[key]?.script?.Weight;
        }
        if (weight === undefined || weight === null) continue;
        if (valuesEqual(weight, pristineWeight)) continue;
        const current = block.entries.get("Weight")?.value.value;
        if (!valuesEqual(current, weight)) {
            edits.push({ item: item.scriptName, key: "Weight", rawValue: formatScriptValueFor(weight, "number") });
            operations.push({ scriptName: item.scriptName, key: "Weight", type: "set", value: weight, typeHint: "number" });
        }
    }
    // Icon names changed in the UI are stored on item.iconName.
    for (const [key, item] of Object.entries(state.physicalItems ?? {})) {
        if (!item?.scriptName) continue;
        const originalIcon = pristineItems[key]?.iconName ?? null;
        if (typeof item.iconName === "string" && item.iconName !== "" && item.iconName !== originalIcon) {
            edits.push({ item: item.scriptName, key: "Icon", rawValue: formatScriptValueFor(item.iconName, "identifier") });
        }
    }
    text = applyItemScriptEdits(text, edits);

    // Models: compute blocks + script model fields.
    const modelPlans = planModels(state, originalText);
    const modelAssignments = new Map();
    for (const plan of modelPlans.items) {
        modelAssignments.set(plan.key, plan);
    }
    const parsedAfterEdits = parseItemScript(text);
    const modelEdits = [];
    for (const [key, item] of Object.entries(state.physicalItems ?? {})) {
        if (!item?.scriptName) continue;
        const block = parsedAfterEdits.items.get(item.scriptName);
        if (!block) continue;
        const plan = modelAssignments.get(key) ?? null;
        const desired = plan
            ? {
                StaticModel: plan.static?.blockName ?? null,
                WorldStaticModel: plan.world?.blockName ?? null,
            }
            : {
                StaticModel: block.entries.has("StaticModel") ? null : undefined,
                WorldStaticModel: block.entries.has("WorldStaticModel") ? null : undefined,
            };
        for (const [field, value] of Object.entries(desired)) {
            if (value === undefined) continue;
            const existing = block.entries.get(field)?.value.value ?? null;
            if (value === existing) continue;
            modelEdits.push({ item: item.scriptName, key: field, rawValue: value });
        }
        // WeaponSprite follows the weapon's 3D model when the model is added or
        // renamed (base blocks are module-qualified, base-game reuses stay bare).
        // Reverting the model (or removing it in the same session) restores the
        // pristine sprite, but only if the user hasn't edited WeaponSprite.
        if (item.kind === "weapon") {
            const pristineItem = pristineItems[key];
            const modelChanged = !valuesEqual(item.model ?? null, pristineItem?.model ?? null);
            const desiredSprite = modelChanged
                ? weaponSpriteForModelPlan(state, plan)
                : (pristineItem?.script?.WeaponSprite ?? null);
            const stateSprite = item.script?.WeaponSprite;
            const pristineSprite = pristineItem?.script?.WeaponSprite;
            const autoSprite = item._weaponSpriteAutoValue;
            const untouched = valuesEqual(stateSprite, pristineSprite);
            const alreadyDesired = valuesEqual(stateSprite, desiredSprite);
            const autoMatched = typeof autoSprite === "string" && valuesEqual(stateSprite, autoSprite);
            // Nothing to derive when the model didn't change and no auto value is tracked.
            if ((modelChanged || autoMatched) && (untouched || alreadyDesired || autoMatched)) {
                const existing = block.entries.get("WeaponSprite")?.value.value ?? null;
                if (!valuesEqual(existing, desiredSprite)) {
                    modelEdits.push({
                        item: item.scriptName,
                        key: "WeaponSprite",
                        rawValue: desiredSprite === null
                            ? null
                            : formatScriptValueFor(desiredSprite, "identifier"),
                    });
                }
            }
        }
    }
    text = applyItemScriptEdits(text, modelEdits);
    return {
        scriptText: text,
        originalScriptText: originalText,
        operations,
        modelPlans,
        blocks: modelPlans.blocks,
    };
}
function parseItemScriptSafe(text) {
    try {
        return parseItemScript(text);
    } catch {
        return { moduleName: null, items: new Map() };
    }
}

function formatScriptValueFor(value, typeHint) {
    // PZ item scripts accept quoted strings; quote when the value contains
    // whitespace, quotes, commas or is otherwise not a simple token. Plain
    // identifiers (Shotgun, Handgun03, base:weapon) stay unquoted like the base.
    if (typeof value === "string" && /^[A-Za-z0-9_.:;/-]*$/.test(value) && value !== "") {
        return value;
    }
    if (typeof value === "string") {
        return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
    }
    return formatScriptValue(value);
}

/* ------------------------------ model planning ------------------------------ */

/**
 * Plans model blocks for the base:
 *   - items that reuse a base-game model without overrides get StaticModel /
 *     WorldStaticModel = <name> directly (no new block);
 *   - items that reuse a base-game model with texture/scale/attachment
 *     overrides, or reuse an existing base model block, produce a block under
 *     a unique name (`IgstrelBase_<itemId>`) containing mesh/texture/scale/
 *     attachments;
 *   - existing blocks in igstrel_models.txt referenced without overrides keep
 *     their original text.
 * Returns { blocks: [{name, mesh, texture, scale, attachments, isNew, textureData?, pendingTextureFile?}], items: [...] }.
 */
/**
 * Resolves effective StaticModel/WorldStaticModel names for the UI without
 * modifying the state:
 *   { info: { itemKey: { staticModel, worldStaticModel, static: {blockName,
 *     createBlock}|null, world: {...}|null, blockName, createBlock } } }.
 */
export function resolveStaticModels(state) {
    const scriptPlan = planScripts(state);
    const info = {};
    for (const plan of scriptPlan.modelPlans.items ?? []) {
        const entry = {
            staticModel: plan.static?.blockName ?? null,
            worldStaticModel: plan.world?.blockName ?? null,
            static: plan.static ?? null,
            world: plan.world ?? null,
            blockName: plan.static?.blockName ?? plan.world?.blockName ?? null,
            createBlock: Boolean(plan.static?.createBlock || plan.world?.createBlock),
        };
        if (state.physicalItems?.[plan.key]?.kind === "weapon") {
            entry.weaponSprite = weaponSpriteForModelPlan(state, plan);
        }
        info[plan.key] = entry;
    }
    return { info, blocks: scriptPlan.modelPlans.blocks, scriptPlan };
}

/**
 * WeaponSprite value for an item's held model block: base mod blocks are
 * referenced through the mod's module (`NizshiyIgstrel.<ModelName>`), while
 * directly reused base-game models keep their bare name (as in vanilla scripts).
 */
function weaponSpriteForModelPlan(state, plan) {
    const slot = plan?.static ?? plan?.world ?? null;
    const blockName = slot?.blockName;
    if (typeof blockName !== "string" || blockName === "") return null;
    const existingBaseNames = new Set((state.data.modelScript ?? []).map((entry) => entry.name));
    const isBaseGameModel = !slot.createBlock
        && !existingBaseNames.has(blockName)
        && Object.hasOwn(BASE_GAME_MODEL_DEFS, blockName);
    if (isBaseGameModel) return blockName;
    const moduleName = state.moduleName ?? "NizshiyIgstrel";
    return `${moduleName}.${blockName}`;
}

function isDirectModelSpec(slotSpec) {
    return Boolean(slotSpec) && slotSpec.source !== "file" && !slotSpec.model;
}

/**
 * Effective model block (name + mesh/texture/scale/attachments) of an item's
 * slot, or null when the block cannot be resolved. Used to inspect attachment
 * requirements (e.g. `muzzle` on aimed firearms) before saving.
 */
function heldModelForSlot(slotSpec, scriptPlan, state) {
    if (!slotSpec) return null;
    if (slotSpec.source === "file") {
        return {
            name: slotSpec.name ?? modelNameForItem(slotSpec.name),
            mesh: null,
            attachments: slotSpec.attachment ?? {},
        };
    }
    if (slotSpec.model) {
        return {
            name: slotSpec.name ?? null,
            mesh: slotSpec.model.mesh ?? null,
            attachments: slotSpec.model.attachments ?? {},
        };
    }
    return heldModelForName(slotSpec.name, scriptPlan, state);
}

/**
 * Effective model block by name: planned block first, then the saved base
 * model script, then base-game model definitions. `module.Model` references
 * fall back to the bare block name.
 */
function heldModelForName(blockName, scriptPlan, state) {
    if (!blockName) return null;
    const candidates = [blockName];
    const dot = blockName.lastIndexOf(".");
    if (dot > 0) candidates.push(blockName.slice(dot + 1));
    for (const name of candidates) {
        const planned = (scriptPlan?.blocks ?? []).find((entry) => entry.name === name);
        if (planned) return { name, mesh: planned.mesh ?? null, attachments: planned.attachments ?? {} };
        const existing = (state.data?.modelScript ?? []).find((entry) => entry.name === name);
        if (existing) {
            return { name, mesh: existing.mesh ?? null, attachments: existing.attachments ?? {} };
        }
        if (Object.hasOwn(BASE_GAME_MODEL_DEFS, name)) {
            const def = gameDefFromTuple(BASE_GAME_MODEL_DEFS[name]);
            return { name, mesh: def.mesh ?? null, attachments: def.attachments ?? {} };
        }
    }
    return null;
}

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True for blocks generated by the editor for this item: IgstrelBase_X, _World, _2… */
function isOwnedModelBlockName(name, itemPreferred) {
    if (name === itemPreferred) return true;
    return new RegExp(`^${escapeRegExp(itemPreferred)}_(?:World(?:_\\d+)?|\\d+)$`).test(name);
}

function buildSlotBlock(slotSpec) {
    const nsModels = BASE_MODEL_DIRS.models.split("/").pop();
    const nsTextures = BASE_MODEL_DIRS.textures.split("/").pop();
    let desired;
    if (slotSpec.source === "file") {
        const textureFile = slotSpec.textureFile
            ? `${nsTextures}/${String(slotSpec.textureFile).split("/").pop().replace(/\.png$/i, "")}`
            : null;
        desired = {
            mesh: `${nsModels}/${slotSpec.fileBase}`,
            texture: textureFile,
            textureOverride: null,
            scale: slotSpec.scale ?? null,
            attachments: slotSpec.attachment ?? {},
        };
    } else {
        const model = slotSpec.model;
        if (!model?.mesh) return null;
        desired = {
            mesh: model.mesh,
            texture: model.textureOverride ? null : (model.texture ?? null),
            textureOverride: model.textureOverride ?? null,
            scale: model.scale ?? null,
            attachments: model.attachments ?? {},
        };
    }
    const norm = normalizeBlock(desired, slotSpec);
    return { desired, norm, signature: JSON.stringify(norm) };
}

export function planModels(state, originalScriptText = null) {
    void originalScriptText;
    const items = [];
    const blocks = [];
    const existingEntries = state.data.modelScript ?? [];
    const existingNames = new Set(existingEntries.map((entry) => entry.name));
    const usedNames = new Set([...existingNames, ...KNOWN_MODEL_NAMES]);

    // Count direct references to existing blocks across all items/slots. An
    // existing own block that another slot/item still uses unchanged is never
    // edited in place; an override creates a separate block instead.
    const directRefs = new Map();
    for (const item of Object.values(state.physicalItems ?? {})) {
        const spec = item?._modelSpec;
        if (!spec) continue;
        for (const slotName of ["static", "world"]) {
            const slotSpec = spec[slotName];
            if (!isDirectModelSpec(slotSpec)) continue;
            directRefs.set(slotSpec.name, (directRefs.get(slotSpec.name) ?? 0) + 1);
        }
    }

    for (const [key, item] of Object.entries(state.physicalItems ?? {})) {
        const spec = item?._modelSpec;
        if (!spec) continue;
        const itemResult = { key, scriptName: item.scriptName, static: null, world: null };
        const itemPreferred = modelNameForItem(item.scriptName);
        const siblingBySignature = new Map();
        for (const slotName of ["static", "world"]) {
            const slotSpec = spec[slotName];
            if (!slotSpec) continue;
            // Direct reuse: base-game model without overrides, or an existing
            // base model block referenced unchanged.
            if (isDirectModelSpec(slotSpec)) {
                itemResult[slotName] = {
                    blockName: slotSpec.name,
                    createBlock: false,
                    updatedBlock: false,
                };
                continue;
            }
            const built = buildSlotBlock(slotSpec);
            if (!built) continue;
            // Both slots of the same item may share one planned/updated block.
            const sibling = siblingBySignature.get(built.signature);
            if (sibling) {
                itemResult[slotName] = {
                    blockName: sibling.blockName,
                    createBlock: false,
                    updatedBlock: sibling.updatedBlock,
                    sharedBlock: true,
                };
                continue;
            }
            // Match an existing block with the identical effective definition.
            const matchingExisting = existingEntries.find((entry) => blockMatches(entry, built.norm));
            if (matchingExisting) {
                const outcome = {
                    blockName: matchingExisting.name,
                    createBlock: false,
                    updatedBlock: false,
                };
                itemResult[slotName] = outcome;
                siblingBySignature.set(built.signature, outcome);
                continue;
            }
            // An already saved model of this very item (IgstrelBase_<ScriptName>
            // or its _World variant) can be edited in place when no slot directly
            // references it unchanged.
            const ownedExisting = existingEntries.find((entry) => (
                isOwnedModelBlockName(entry.name, itemPreferred)
                && entry.mesh === built.desired.mesh
                && (directRefs.get(entry.name) ?? 0) === 0
                && !blocks.some((blockEntry) => blockEntry.name === entry.name)
            )) ?? null;
            const ownBlock = ownedExisting
                && (slotSpec.source === "base" || slotSpec.source === "file")
                ? ownedExisting
                : null;
            let preferred = itemPreferred;
            if (ownBlock) {
                preferred = ownBlock.name;
            } else if (slotName === "world" && spec.static) {
                preferred = `${itemPreferred}_World`;
            }
            let blockName = preferred;
            let suffix = 2;
            if (!ownBlock) {
                while (usedNames.has(blockName) || blocks.some((blockEntry) => blockEntry.name === blockName)) {
                    blockName = `${preferred}_${suffix}`;
                    suffix += 1;
                }
                usedNames.add(blockName);
            }
            const outcome = {
                blockName,
                createBlock: !ownBlock,
                updatedBlock: Boolean(ownBlock),
            };
            itemResult[slotName] = outcome;
            siblingBySignature.set(built.signature, outcome);
            blocks.push({
                name: blockName,
                mesh: built.desired.mesh,
                texture: built.norm.texture,
                textureOverride: built.desired.textureOverride,
                textureToken: slotSpec.textureToken ?? null,
                scale: built.norm.scale,
                attachments: built.norm.attachments,
                meshToken: slotSpec.file ?? null,
                isNew: !ownBlock,
                source: slotSpec.source,
            });
        }
        if (itemResult.static || itemResult.world) items.push(itemResult);
    }
    return { blocks, items };
}

/** Effective block definition with its texture resolved to `<Namespace>/<base>`. */
function normalizeBlock(block, spec) {
    const ns = BASE_MODEL_DIRS.textures.split("/").pop();
    const modTextureRef = (file) => {
        if (!file) return null;
        const base = String(file).split("/").pop().replace(/\.png$/i, "");
        return `${ns}/${base}`;
    };
    const sourceTextureRef = (file) => {
        if (!file) return null;
        const raw = String(file).replace(/\\/g, "/").replace(/^\/+/, "").replace(/\.png$/i, "");
        return raw.includes("/") ? raw : `${ns}/${raw}`;
    };
    let texture = null;
    if (block.textureOverride) {
        texture = modTextureRef(block.textureOverride);
    } else if (spec.textureToken) {
        // Texture uploaded in the UI session: always writes under the base namespace.
        texture = modTextureRef(spec.textureFile ?? spec.textureToken);
    } else if (block.texture) {
        texture = sourceTextureRef(block.texture);
    }
    return {
        mesh: block.mesh,
        texture,
        scale: block.scale ?? null,
        attachments: block.attachments ?? {},
    };
}

function blockMatches(existing, desired) {
    return existing.mesh === desired.mesh
        && (existing.texture ?? null) === (desired.texture ?? null)
        && (existing.scale ?? null) === (desired.scale ?? null)
        && JSON.stringify(existing.attachments ?? {}) === JSON.stringify(desired.attachments ?? {});
}

/**
 * Renders the base model script text for planned blocks + untouched existing blocks.
 */
export function renderPlannedModelScript(state, modelPlans, scriptPlan = null) {
    void scriptPlan;
    const existingEntries = state.data.modelScript ?? [];
    const plannedByName = new Map(modelPlans.blocks.map((entry) => [entry.name, entry]));
    const referenced = new Set();
    for (const item of modelPlans.items ?? []) {
        if (item.static?.blockName) referenced.add(item.static.blockName);
        if (item.world?.blockName) referenced.add(item.world.blockName);
    }
    const allBlocks = [];
    for (const entry of existingEntries) {
        if (!referenced.has(entry.name)) continue;
        const planned = plannedByName.get(entry.name);
        if (planned) {
            allBlocks.push({ name: entry.name, meshRef: planned.mesh, textureRef: planned.texture, block: planned });
        } else {
            allBlocks.push({ name: entry.name, meshRef: entry.mesh, textureRef: entry.texture, block: entry });
        }
    }
    for (const planned of modelPlans.blocks) {
        if (!existingEntries.some((entry) => entry.name === planned.name)) {
            allBlocks.push({ name: planned.name, meshRef: planned.mesh, textureRef: planned.texture, block: planned });
        }
    }
    if (allBlocks.length === 0) {
        return { text: "", newAssets: [] };
    }
    const original = state.fileTexts[BASE_FILES.modelsScript] ?? "";
    const br = original.includes("\r\n") ? "\r\n" : "\n";
    let header = null;
    if (original) {
        const match = /^\/\*[\s\S]*?\*\//.exec(original);
        if (match) header = match[0];
    }
    const text = renderBaseModelScript(allBlocks.map((entry) => ({
        name: entry.name,
        meshRef: entry.meshRef,
        textureRef: entry.textureRef,
        block: { scale: entry.block.scale ?? null, attachments: entry.block.attachments ?? {} },
    })), { moduleName: state.moduleName ?? "NizshiyIgstrel", header, br });
    return { text, newAssets: [] };
}
/* ------------------------------ saving ------------------------------ */

export function formatBaseTranslationFile(originalText, nextObject) {
    const originalData = (() => {
        try {
            return JSON.parse(originalText);
        } catch {
            return null;
        }
    })();
    if (originalData !== null
        && Object.keys(originalData).length === Object.keys(nextObject).length
        && Object.keys(originalData).every((key) => nextObject[key] === originalData[key])) {
        return originalText;
    }
    return `${JSON.stringify(nextObject, null, 4)}\n`;
}

function patchLuaFile(source, patches) {
    let next = source;
    for (const { name, value } of patches) {
        const parsed = parseLuaAssignment(next, name);
        next = replaceNode(next, parsed.node, value);
    }
    return next;
}

function formatLuaScalarCompact(value) {
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(15)));
    return `"${String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function patchScalar(source, prefix, name, value) {
    const pattern = scalarAssignmentPattern(prefix, name);
    const match = pattern.exec(source);
    if (!match) {
        throw new Error(`Константа ${prefix}.${name} не найдена`);
    }
    const replacement = `${match[1]}${formatLuaScalarCompact(value)}${match[3] ?? ""}${match[4] ?? ""}${match[5] ?? ""}`;
    return source.slice(0, match.index) + replacement + source.slice(match.index + match[0].length);
}

/**
 * Builds the plan for saving the base state:
 *   { files: [{path, content, encoding?}], changed: [...], removed: [...],
 *     issues, hasErrors, summary }
 * `files` includes only changed/new files; existing unchanged files are skipped.
 */
export function buildBasePlan(state, pending = {}) {
    const issues = validateBaseState(state, pending);
    const scriptPlan = planScripts(state);
    const modelPlans = scriptPlan.modelPlans;
    const originals = state.fileTexts;
    const snap = state.pristine?.data ?? null;
    const data = state.data;
    const next = { ...originals };

    // Lua data tables: patch only assignments whose plain value differs.
    const patchTable = (fileRel, patches) => {
        if (patches.length === 0) return;
        const original = originals[fileRel] ?? "";
        try {
            next[fileRel] = patchLuaFile(original, patches);
        } catch (cause) {
            issues.push(error("base_patch_error", fileRel, `Не удалось обновить ${fileRel}: ${cause.message}`));
        }
    };
    const changed = (value, originalValue) => !valuesEqual(value, originalValue);

    const modsPatches = [];
    if (changed(data.mods, snap?.mods)) modsPatches.push({ name: "IgstrelMods.LIST", value: data.mods });
    if (changed(data.modsOrder, snap?.modsOrder)) modsPatches.push({ name: "IgstrelMods.ORDER", value: data.modsOrder });
    patchTable(BASE_FILES.mods, modsPatches);

    if (changed(data.bodies, snap?.bodies)) {
        patchTable(BASE_FILES.bodies, [{ name: "IgstrelBodies.LIST", value: data.bodies }]);
    }
    if (changed(data.calibers, snap?.calibers)) {
        patchTable(BASE_FILES.calibers, [{ name: "IgstrelCalibers.LIST", value: data.calibers }]);
    }
    const magPatches = [];
    if (changed(data.magazines, snap?.magazines)) magPatches.push({ name: "IgstrelMagazineTypes.LIST", value: data.magazines });
    if (changed(data.magazinesOrder, snap?.magazinesOrder)) magPatches.push({ name: "IgstrelMagazineTypes.ORDER", value: data.magazinesOrder });
    patchTable(BASE_FILES.magazines, magPatches);

    const ammoPatches = [];
    if (changed(data.ammoTypes, snap?.ammoTypes)) ammoPatches.push({ name: "IgstrelAmmo.TYPES", value: data.ammoTypes });
    if (changed(data.ammoOrder, snap?.ammoOrder)) ammoPatches.push({ name: "IgstrelAmmo.ORDER", value: data.ammoOrder });
    patchTable(BASE_FILES.ammo, ammoPatches);

    const configPatches = [];
    if (changed(data.platforms, snap?.platforms)) configPatches.push({ name: "IgstrelConfig.PLATFORMS", value: data.platforms });
    if (changed(data.batteryCapacities, snap?.batteryCapacities)) configPatches.push({ name: "IgstrelConfig.BATTERY_CAPACITIES", value: data.batteryCapacities });
    if (changed(data.batteryByCapacity, snap?.batteryByCapacity)) configPatches.push({ name: "IgstrelConfig.BATTERY_ITEM_BY_CAPACITY", value: data.batteryByCapacity });
    patchTable(BASE_FILES.config, configPatches);

    if (changed(data.catalog, snap?.catalog)) {
        patchTable(BASE_FILES.economy, [{ name: "IgstrelEconomy.CATALOG", value: data.catalog }]);
    }

    // Scalars: patch in-place keeping comments.
    const configScalarKeys = Object.keys({ ...(snap?.configScalars ?? {}), ...(data.configScalars ?? {}) });
    for (const name of configScalarKeys) {
        const originalValue = snap?.configScalars?.[name];
        const nextValue = data.configScalars?.[name];
        if (nextValue === undefined || valuesEqual(nextValue, originalValue)) continue;
        if (typeof nextValue === typeof originalValue) {
            next[BASE_FILES.config] = patchScalar(next[BASE_FILES.config], "IgstrelConfig", name, nextValue);
        } else {
            issues.push(error("invalid_type", `config.${name}`, `Тип значения ${name} изменён недопустимо.`));
        }
    }
    const economyScalarKeys = Object.keys({ ...(snap?.economyScalars ?? {}), ...(data.economyScalars ?? {}) });
    for (const name of economyScalarKeys) {
        const originalValue = snap?.economyScalars?.[name];
        const nextValue = data.economyScalars?.[name];
        if (nextValue === undefined || valuesEqual(nextValue, originalValue)) continue;
        if (typeof nextValue === typeof originalValue) {
            next[BASE_FILES.economy] = patchScalar(next[BASE_FILES.economy], "IgstrelEconomy", name, nextValue);
        } else {
            issues.push(error("invalid_type", `economy.${name}`, `Тип значения ${name} изменён недопустимо.`));
        }
    }

    // Translations
    const tr = data.translations ?? {};
    next[BASE_FILES.itemNameRu] = formatBaseTranslationFile(originals[BASE_FILES.itemNameRu] ?? "", tr.itemName?.ru ?? {});
    next[BASE_FILES.itemNameEn] = formatBaseTranslationFile(originals[BASE_FILES.itemNameEn] ?? "", tr.itemName?.en ?? {});
    next[BASE_FILES.uiRu] = formatBaseTranslationFile(originals[BASE_FILES.uiRu] ?? "", tr.igUi?.ru ?? {});
    next[BASE_FILES.uiEn] = formatBaseTranslationFile(originals[BASE_FILES.uiEn] ?? "", tr.igUi?.en ?? {});

    // Item script + model script
    next[BASE_FILES.itemsScript] = scriptPlan.scriptText;
    const modelsRendered = renderPlannedModelScript(state, modelPlans, scriptPlan);
    next[BASE_FILES.modelsScript] = modelsRendered.text;

    // Collect changed files + new assets.
    const files = [];
    const changedList = [];
    const removed = [];
    for (const [rel, content] of Object.entries(next)) {
        const original = originals[rel] ?? "";
        if (content === original) continue;
        if (rel === BASE_FILES.modelsScript && content === "") {
            if (original !== "") removed.push(rel);
            continue;
        }
        files.push({ path: rel, content, encoding: "utf8" });
        changedList.push(rel);
    }
    // New assets: pending uploaded icons, models, textures referenced by plans.
    const modelAssets = collectModelAssets(state, pending, modelPlans, scriptPlan);
    for (const asset of modelAssets) {
        files.push(asset);
        if (!changedList.includes(asset.path)) changedList.push(asset.path);
    }
    const pendingIcons = pending.icons ?? {};
    for (const [iconName, payload] of Object.entries(pendingIcons)) {
        const bytes = payload?.data ?? payload;
        const rel = `common/media/textures/Item_${iconName}.png`;
        const absolute = path.join(state.root, ...rel.split("/"));
        const data = Buffer.from(bytes);
        // Skip if the same icon already exists with identical bytes on disk or is not referenced.
        const referenced = Object.values(state.physicalItems ?? {}).some((item) => item.iconName === iconName);
        if (!referenced) continue;
        if (fs.existsSync(absolute) && fs.readFileSync(absolute).equals(data)) continue;
        files.push({ path: rel, content: data, encoding: "binary" });
        if (!changedList.includes(rel)) changedList.push(rel);
    }

    return {
        files,
        changed: changedList,
        removed,
        issues,
        hasErrors: issues.some((issue) => issue.severity === "error"),
        summary: summarizeIssues(issues),
        modelPlans,
        scriptPlan,
    };
}

/**
 * Collects pending upload bytes for models/textures referenced by item script
 * fields (direct reuse of uploaded FBX) and planned model blocks (new blocks
 * with uploaded FBX or overridden texture).
 */
function collectModelAssets(state, pending, modelPlans, scriptPlan) {
    const assets = [];
    const pendingTextures = pending.textures ?? {};
    const pendingModels = pending.models ?? {};
    const nsModels = BASE_MODEL_DIRS.models.split("/").pop();
    const nsTextures = BASE_MODEL_DIRS.textures.split("/").pop();

    const addTexture = (token, targetFileBase) => {
        if (!token || !Object.hasOwn(pendingTextures, token)) return;
        const rel = `${BASE_MODEL_DIRS.textures}/${targetFileBase}.png`;
        const bytes = Buffer.from(pendingTextures[token].data ?? pendingTextures[token]);
        const absolute = path.join(state.root, ...rel.split("/"));
        if (fs.existsSync(absolute) && fs.readFileSync(absolute).equals(bytes)) return;
        if (assets.some((entry) => entry.path === rel)) return;
        assets.push({ path: rel, content: bytes, encoding: "binary" });
    };
    const addMesh = (token, targetFileBase) => {
        if (!token || !Object.hasOwn(pendingModels, token)) return;
        const rel = `${BASE_MODEL_DIRS.models}/${targetFileBase}.fbx`;
        const bytes = Buffer.from(pendingModels[token].data ?? pendingModels[token]);
        const absolute = path.join(state.root, ...rel.split("/"));
        if (fs.existsSync(absolute) && fs.readFileSync(absolute).equals(bytes)) return;
        if (assets.some((entry) => entry.path === rel)) return;
        assets.push({ path: rel, content: bytes, encoding: "binary" });
    };

    // Direct reuse items do not create assets (mesh/texture belong to the source block).
    for (const block of modelPlans.blocks) {
        const meshRef = String(block.mesh ?? "");
        if (meshRef.startsWith(`${nsModels}/`)) {
            addMesh(block.meshToken, meshRef.slice(nsModels.length + 1));
        }
        if (block.texture && String(block.texture).startsWith(`${nsTextures}/`)) {
            const targetBase = String(block.texture).slice(nsTextures.length + 1).replace(/\.png$/i, "");
            addTexture(block.textureToken, targetBase);
        }
    }
    void scriptPlan;
    return assets;
}
export function summarizeIssues(issues) {
    let errors = 0;
    let warnings = 0;
    for (const issue of issues) {
        if (issue.severity === "error") errors += 1;
        else warnings += 1;
    }
    return { errors, warnings };
}

/** Applies a plan to disk: only planned files, atomic writes. */
export function applyBasePlan(root, plan) {
    const written = [];
    const removed = [];
    for (const file of plan.files ?? []) {
        if (!file.path || file.path.includes("..") || path.isAbsolute(file.path)) {
            throw new Error(`Недопустимый путь файла: ${file.path}`);
        }
        const target = path.resolve(root, ...file.path.split("/"));
        if (!target.startsWith(path.resolve(root) + path.sep)) {
            throw new Error(`Файл вне папки базы: ${file.path}`);
        }
        const directory = path.dirname(target);
        fs.mkdirSync(directory, { recursive: true });
        const temporary = path.join(directory, `.${path.basename(target)}.base-${process.pid}-${Date.now()}.tmp`);
        const content = file.encoding === "binary" ? Buffer.from(file.content) : String(file.content);
        fs.writeFileSync(temporary, content, file.encoding === "binary" ? { flag: "wx" } : { encoding: "utf8", flag: "wx" });
        fs.renameSync(temporary, target);
        written.push(file.path);
    }
    for (const rel of plan.removed ?? []) {
        if (!rel || rel.includes("..") || path.isAbsolute(rel)) {
            throw new Error(`Недопустимый путь удаляемого файла: ${rel}`);
        }
        const target = path.resolve(root, ...rel.split("/"));
        if (!target.startsWith(path.resolve(root) + path.sep)) {
            throw new Error(`Файл вне папки базы: ${rel}`);
        }
        if (fs.existsSync(target)) {
            fs.unlinkSync(target);
            removed.push(rel);
        }
    }
    return { written, removed };
}
