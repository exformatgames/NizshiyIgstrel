/**
 * pack.json schema v2: validation and normalization.
 *
 * Step 2 supports the "mod" item type. Unknown fields are errors so a typo
 * cannot silently change generated content. Validation never writes files.
 */

import { BASE_CONTRACT } from "./base-contract.js";
import { error, warning, hasErrors } from "./diagnostics.js";
import { inspectPng } from "../icons/png.js";

export const SCHEMA_VERSION = 2;
export const ID_PATTERN = /^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/;
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
export const LANGUAGES = ["ru", "en"];
export const SUPPORTED_TYPES = ["mod"];

export const ITEM_TYPE_INFO = Object.freeze({
    mod: Object.freeze({
        title: "Мод / навесное",
        description: "Физический предмет в IgstrelMods: модификатор, навесное или мод-калибр.",
    }),
});

const ROOT_KEYS = new Set(["$schema", "schemaVersion", "pack", "items"]);
const PACK_KEYS = new Set(["id", "name", "description", "author", "version"]);
const ITEM_KEYS = new Set(["type", "id", "name", "desc", "params", "icon"]);
const ICON_KEYS = new Set(["file", "reuse"]);
const MOD_PARAM_KEYS = new Set([
    "branch",
    "slotType",
    "modifiers",
    "grants",
    "hotSwap",
    "fieldTool",
    "requiresAll",
    "requiresAny",
    "conflicts",
    "exclusiveGroup",
    "platforms",
    "compatibleBodies",
    "compatibleCalibers",
    "caliberId",
    "stationPrice",
    "weight",
]);
const RESERVED_PACK_IDS = new Set([
    "apply",
    "getReport",
    "PROTOCOL_VERSION",
    "_",
    "NizshiyIgstrel",
]);
const MOD_LIST_FIELDS = ["requiresAll", "requiresAny", "conflicts"];

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

function addUnknownFields(raw, allowed, path, issues) {
    for (const key of Object.keys(raw)) {
        if (!allowed.has(key)) {
            issues.push(error("unknown_field", `${path}.${key}`, `Неизвестное поле "${key}".`));
        }
    }
}

function readLocalized(raw, path, issues, { required }) {
    if (raw === undefined) {
        if (required) {
            issues.push(error("required_field", path, "Нужен объект с переводами {\"ru\": \"...\", \"en\": \"...\"}."));
        }
        return undefined;
    }
    if (!isPlainObject(raw)) {
        issues.push(error("invalid_type", path, "Ожидается объект переводов {\"ru\": ..., \"en\": ...}."));
        return undefined;
    }
    for (const key of Object.keys(raw)) {
        if (!LANGUAGES.includes(key)) {
            issues.push(error("unknown_language", `${path}.${key}`, `Поддерживаются только языки: ${LANGUAGES.join(", ")}.`));
        }
    }
    const result = {};
    for (const language of LANGUAGES) {
        const value = raw[language];
        if (typeof value !== "string") {
            issues.push(error("missing_translation", `${path}.${language}`, `Не задан перевод для "${language}".`));
        } else if (value.trim() === "") {
            issues.push(error("empty_translation", `${path}.${language}`, `Перевод для "${language}" пустой.`));
        } else {
            result[language] = value;
        }
    }
    return result;
}

function readStringList(raw, path, issues) {
    if (raw === undefined) {
        return undefined;
    }
    if (!Array.isArray(raw)) {
        issues.push(error("invalid_type", path, "Ожидается массив строк."));
        return undefined;
    }
    const result = [];
    const seen = new Set();
    for (let index = 0; index < raw.length; index += 1) {
        const value = raw[index];
        const valuePath = `${path}[${index}]`;
        if (typeof value !== "string" || value.trim() === "") {
            issues.push(error("invalid_type", valuePath, "Ожидается непустая строка."));
            continue;
        }
        if (seen.has(value)) {
            issues.push(error("duplicate_list_entry", valuePath, `Повторяющееся значение "${value}".`));
            continue;
        }
        seen.add(value);
        result.push(value);
    }
    return result;
}

function normalizeAssetPath(raw) {
    if (typeof raw !== "string" || raw.trim() === "" || raw.includes("\0")) {
        return null;
    }
    const unified = raw.replaceAll("\\", "/");
    if (unified.startsWith("/") || /^[A-Za-z]:/.test(unified)) {
        return null;
    }
    const segments = unified.split("/").filter((segment) => segment !== "" && segment !== ".");
    if (segments.length === 0) {
        return null;
    }
    for (const segment of segments) {
        if (segment === ".." || segment.includes(":")) {
            return null;
        }
    }
    return segments.join("/");
}

function readAssetBytes(readAsset, path) {
    try {
        const data = readAsset(path);
        if (data instanceof Uint8Array) {
            return data;
        }
        return null;
    } catch {
        return null;
    }
}

function normalizeIcon(rawIcon, itemPath, itemId, readAsset, issues) {
    const iconPath = `${itemPath}.icon`;
    if (rawIcon === undefined || rawIcon === null) {
        return { kind: "placeholder", iconName: itemId };
    }
    if (!isPlainObject(rawIcon)) {
        issues.push(error("invalid_type", iconPath, "Ожидается null, { file: \"...\" } или { reuse: \"...\" }."));
        return { kind: "placeholder", iconName: itemId };
    }
    addUnknownFields(rawIcon, ICON_KEYS, iconPath, issues);
    const hasFile = rawIcon.file !== undefined;
    const hasReuse = rawIcon.reuse !== undefined;
    if (hasFile && hasReuse) {
        issues.push(error("invalid_value", iconPath, "Нельзя указывать одновременно file и reuse."));
        return { kind: "placeholder", iconName: itemId };
    }
    if (!hasFile && !hasReuse) {
        issues.push(error("invalid_value", iconPath, "Нужно указать file, reuse или null для заглушки."));
        return { kind: "placeholder", iconName: itemId };
    }

    if (hasReuse) {
        if (typeof rawIcon.reuse !== "string" || rawIcon.reuse.trim() === ""
            || !/^[A-Za-z0-9_.-]+$/.test(rawIcon.reuse)) {
            issues.push(error("invalid_value", `${iconPath}.reuse`, "Имя переиспользуемой иконки должно быть непустым и без пробелов."));
            return { kind: "placeholder", iconName: itemId };
        }
        return { kind: "reuse", name: rawIcon.reuse, iconName: rawIcon.reuse };
    }

    const normalizedPath = normalizeAssetPath(rawIcon.file);
    if (normalizedPath === null) {
        issues.push(error("invalid_icon_path", `${iconPath}.file`,
            "Путь к иконке должен быть относительным, внутри папки pack.json, без \"..\"."));
        return { kind: "placeholder", iconName: itemId };
    }
    const data = readAssetBytes(readAsset, normalizedPath);
    if (data === null) {
        issues.push(error("icon_file_missing", `${iconPath}.file`, `Файл иконки не найден: ${normalizedPath}.`));
        return { kind: "placeholder", iconName: itemId };
    }
    const info = inspectPng(data);
    if (!info.ok) {
        issues.push(error("icon_not_png", `${iconPath}.file`, `Файл ${normalizedPath} не является корректным PNG (${info.reason}).`));
    } else if (info.width !== 32 || info.height !== 32) {
        issues.push(warning("icon_size", `${iconPath}.file`,
            `Иконка ${normalizedPath} имеет размер ${info.width}x${info.height}; рекомендуется 32x32.`));
    }
    return { kind: "file", file: normalizedPath, data, iconName: itemId };
}

/**
 * Validate mod params and fill defaults. Returns an internal normalized object
 * (also used by emitters when validation has no errors).
 */
function readModParams(rawParams, paramsPath, contract, issues) {
    if (rawParams === undefined) {
        rawParams = {};
    }
    if (!isPlainObject(rawParams)) {
        issues.push(error("invalid_type", paramsPath, "Параметры мода должны быть объектом."));
        return null;
    }
    addUnknownFields(rawParams, MOD_PARAM_KEYS, paramsPath, issues);

    const result = {};

    // branch + branchKey
    if (rawParams.branch === undefined) {
        issues.push(error("required_field", `${paramsPath}.branch`, "Укажите ветку мода (branch)."));
    } else if (typeof rawParams.branch !== "string" || rawParams.branch.trim() === "") {
        issues.push(error("invalid_type", `${paramsPath}.branch`, "branch должен быть непустой строкой."));
    } else if (!Object.hasOwn(contract.branches, rawParams.branch)) {
        issues.push(error("unknown_branch", `${paramsPath}.branch`,
            `Неизвестная ветка "${rawParams.branch}". Доступны: ${Object.keys(contract.branches).join(", ")}.`));
    } else {
        result.branch = rawParams.branch;
        result.branchKey = contract.branches[rawParams.branch];
    }

    // slotType
    const slotType = rawParams.slotType === undefined ? "mod" : rawParams.slotType;
    if (typeof slotType !== "string" || slotType.trim() === "") {
        issues.push(error("invalid_type", `${paramsPath}.slotType`, "slotType должен быть непустой строкой."));
    } else if (!contract.slotTypes.includes(slotType)) {
        issues.push(error("unknown_slot_type", `${paramsPath}.slotType`,
            `Неизвестный тип слота "${slotType}". Доступны: ${contract.slotTypes.join(", ")}.`));
    } else {
        result.slotType = slotType;
    }

    // weight
    if (rawParams.weight === undefined) {
        issues.push(error("required_field", `${paramsPath}.weight`, "Укажите вес предмета в кг (weight > 0)."));
    } else if (!isFiniteNumber(rawParams.weight)) {
        issues.push(error("invalid_type", `${paramsPath}.weight`, "weight должен быть числом."));
    } else if (rawParams.weight <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.weight`, "weight должен быть больше нуля."));
    } else {
        result.weight = rawParams.weight;
    }

    // booleans / enums with defaults
    const hotSwap = rawParams.hotSwap === undefined ? false : rawParams.hotSwap;
    if (typeof hotSwap !== "boolean") {
        issues.push(error("invalid_type", `${paramsPath}.hotSwap`, "hotSwap должен быть true или false."));
    } else {
        result.hotSwap = hotSwap;
    }

    const fieldTool = rawParams.fieldTool === undefined ? "none" : rawParams.fieldTool;
    if (fieldTool !== "none" && fieldTool !== "screwdriver") {
        issues.push(error("invalid_value", `${paramsPath}.fieldTool`, "fieldTool: допустимо только \"none\" или \"screwdriver\"."));
    } else {
        result.fieldTool = fieldTool;
    }

    const stationPrice = rawParams.stationPrice === undefined ? 0 : rawParams.stationPrice;
    if (!isFiniteNumber(stationPrice)) {
        issues.push(error("invalid_type", `${paramsPath}.stationPrice`, "stationPrice должен быть числом."));
    } else if (stationPrice < 0) {
        issues.push(error("invalid_value", `${paramsPath}.stationPrice`, "stationPrice не может быть отрицательным."));
    } else {
        result.stationPrice = stationPrice;
    }

    // modifiers
    const rawModifiers = rawParams.modifiers === undefined ? {} : rawParams.modifiers;
    const modifiers = {};
    if (!isPlainObject(rawModifiers)) {
        issues.push(error("invalid_type", `${paramsPath}.modifiers`, "modifiers должен быть объектом { ключ: число }."));
    } else {
        for (const [key, value] of Object.entries(rawModifiers)) {
            const valuePath = `${paramsPath}.modifiers.${key}`;
            if (!contract.modifiers.includes(key)) {
                issues.push(error("unknown_modifier", valuePath,
                    `Неизвестный модификатор "${key}". Доступны: ${contract.modifiers.join(", ")}.`));
            } else if (!isFiniteNumber(value)) {
                issues.push(error("invalid_type", valuePath, "Значение модификатора должно быть конечным числом."));
            } else {
                modifiers[key] = value;
            }
        }
    }
    result.modifiers = modifiers;

    // grants
    const rawGrants = rawParams.grants === undefined ? {} : rawParams.grants;
    const grants = {};
    if (!isPlainObject(rawGrants)) {
        issues.push(error("invalid_type", `${paramsPath}.grants`, "grants должен быть объектом { ключ: boolean }."));
    } else {
        for (const [key, value] of Object.entries(rawGrants)) {
            const valuePath = `${paramsPath}.grants.${key}`;
            if (!contract.grants.includes(key)) {
                issues.push(error("unknown_grant", valuePath, `Неизвестное разрешение "${key}".`));
            } else if (typeof value !== "boolean") {
                issues.push(error("invalid_type", valuePath, "Значение grants должно быть boolean."));
            } else {
                grants[key] = value;
            }
        }
    }
    result.grants = grants;

    // references / lists
    result.requiresAll = readStringList(rawParams.requiresAll, `${paramsPath}.requiresAll`, issues) ?? [];
    result.requiresAny = readStringList(rawParams.requiresAny, `${paramsPath}.requiresAny`, issues) ?? [];
    result.conflicts = readStringList(rawParams.conflicts, `${paramsPath}.conflicts`, issues) ?? [];

    for (const field of ["platforms", "compatibleBodies", "compatibleCalibers"]) {
        const list = readStringList(rawParams[field], `${paramsPath}.${field}`, issues);
        if (list !== undefined) {
            result[field] = list;
        }
    }

    if (rawParams.exclusiveGroup !== undefined) {
        if (typeof rawParams.exclusiveGroup !== "string" || rawParams.exclusiveGroup.trim() === "") {
            issues.push(error("invalid_value", `${paramsPath}.exclusiveGroup`, "exclusiveGroup должен быть непустой строкой."));
        } else {
            result.exclusiveGroup = rawParams.exclusiveGroup;
        }
    }

    if (rawParams.caliberId !== undefined) {
        if (typeof rawParams.caliberId !== "string" || rawParams.caliberId.trim() === "") {
            issues.push(error("invalid_value", `${paramsPath}.caliberId`, "caliberId должен быть непустой строкой."));
        } else {
            result.caliberId = rawParams.caliberId;
        }
    }

    return result;
}

function validateReferences(item, itemPath, allModIds, contract, contractSets, issues) {
    if (item.params === null) {
        return;
    }
    const paramsPath = `${itemPath}.params`;
    for (const field of MOD_LIST_FIELDS) {
        const list = item.params[field] || [];
        for (let index = 0; index < list.length; index += 1) {
            const reference = list[index];
            const referencePath = `${paramsPath}.${field}[${index}]`;
            if (reference === item.id) {
                issues.push(error("self_reference", referencePath, "Мод не может ссылаться на себя."));
            } else if (!allModIds.has(reference)) {
                issues.push(error("unknown_mod_reference", referencePath,
                    `Мод "${reference}" не найден ни в базе, ни в этом паке.`));
            }
        }
    }

    if (item.params.platforms !== undefined) {
        for (let index = 0; index < item.params.platforms.length; index += 1) {
            const value = item.params.platforms[index];
            if (!contract.platforms.includes(value)) {
                issues.push(error("unknown_platform", `${paramsPath}.platforms[${index}]`,
                    `Неизвестная платформа "${value}". Доступны: ${contract.platforms.join(", ")}.`));
            }
        }
    }

    if (item.params.compatibleBodies !== undefined) {
        for (let index = 0; index < item.params.compatibleBodies.length; index += 1) {
            const value = item.params.compatibleBodies[index];
            if (!contractSets.bodyIds.has(value)) {
                issues.push(error("unknown_body_reference", `${paramsPath}.compatibleBodies[${index}]`,
                    `Корпус "${value}" не найден среди известных корпусов.`));
            }
        }
    }

    if (item.params.compatibleCalibers !== undefined) {
        for (let index = 0; index < item.params.compatibleCalibers.length; index += 1) {
            const value = item.params.compatibleCalibers[index];
            if (!contractSets.caliberIds.has(value)) {
                issues.push(error("unknown_caliber_reference", `${paramsPath}.compatibleCalibers[${index}]`,
                    `Калибр "${value}" не найден.`));
            }
        }
    }

    if (item.params.caliberId !== undefined) {
        const caliberId = item.params.caliberId;
        if (!contractSets.caliberIds.has(caliberId)) {
            issues.push(error("unknown_caliber_reference", `${paramsPath}.caliberId`, `Калибр "${caliberId}" не найден.`));
        } else {
            const compatibleBodies = item.params.compatibleBodies;
            const supported = contract.bodies.some((body) =>
                body.calibers.includes(caliberId)
                && (compatibleBodies === undefined || compatibleBodies.includes(body.id)));
            if (!supported) {
                issues.push(error("caliber_not_supported_by_compatible_body", `${paramsPath}.caliberId`,
                    `Калибр "${caliberId}" не поддерживается ни одним совместимым корпусом мода.`));
            }
        }
    }
}

/**
 * Validate pack.json and build the normalized model for emitters.
 * @param {unknown} input parsed pack.json
 * @param {{readAsset?: (path: string) => Uint8Array | null, contract?: typeof BASE_CONTRACT}} [options]
 * @returns {{model: object | null, issues: Array<{severity:string,code:string,path:string,message:string}>}}
 */
export function preparePack(input, options = {}) {
    const issues = [];
    const contract = options.contract ?? BASE_CONTRACT;
    const readAsset = typeof options.readAsset === "function" ? options.readAsset : () => null;

    if (!isPlainObject(input)) {
        issues.push(error("invalid_pack", "$", "Корень pack.json должен быть JSON-объектом."));
        return { model: null, issues };
    }

    if (input.schemaVersion !== SCHEMA_VERSION) {
        issues.push(error("unsupported_schema_version", "schemaVersion",
            `Ожидается schemaVersion = ${SCHEMA_VERSION}.`));
        return { model: null, issues };
    }
    addUnknownFields(input, ROOT_KEYS, "$", issues);

    if (!isPlainObject(input.pack)) {
        issues.push(error("required_field", "pack", "Нужен объект pack с id и name."));
        return { model: null, issues };
    }
    const rawPack = input.pack;
    addUnknownFields(rawPack, PACK_KEYS, "pack", issues);

    let packId = "";
    if (typeof rawPack.id !== "string" || rawPack.id.trim() === "") {
        issues.push(error("required_field", "pack.id", "Укажите id пака."));
    } else if (!ID_PATTERN.test(rawPack.id)) {
        issues.push(error("invalid_id", "pack.id",
            "ID может содержать A-Za-z0-9 и одиночные разделители . _ - (без пробелов и кириллицы)."));
    } else if (RESERVED_PACK_IDS.has(rawPack.id)) {
        issues.push(error("reserved_pack_id", "pack.id", `ID "${rawPack.id}" зарезервирован.`));
    } else {
        packId = rawPack.id;
    }

    const packName = readLocalized(rawPack.name, "pack.name", issues, { required: true });
    const packDescription = readLocalized(rawPack.description, "pack.description", issues, { required: false });

    let author = "";
    if (rawPack.author !== undefined) {
        if (typeof rawPack.author !== "string") {
            issues.push(error("invalid_type", "pack.author", "author должен быть строкой."));
        } else if (/[\r\n]/.test(rawPack.author)) {
            issues.push(error("invalid_value", "pack.author", "author должен быть одной строкой."));
        } else {
            author = rawPack.author;
        }
    }

    let version = "0.1.0";
    if (rawPack.version !== undefined) {
        if (typeof rawPack.version !== "string" || !VERSION_PATTERN.test(rawPack.version)) {
            issues.push(error("invalid_value", "pack.version", "version должен быть вида 0.1.0 (допустим суффикс после - или +)."));
        } else {
            version = rawPack.version;
        }
    }

    let rawItems = input.items;
    if (rawItems === undefined) {
        issues.push(error("required_field", "items", "Нужен массив items."));
        rawItems = [];
    } else if (!Array.isArray(rawItems)) {
        issues.push(error("invalid_type", "items", "items должен быть массивом деталей."));
        rawItems = [];
    } else if (rawItems.length === 0) {
        issues.push(warning("empty_pack", "items", "Пак не содержит ни одной детали."));
    }

    const contractSets = {
        bodyIds: new Set(contract.bodies.map((body) => body.id)),
        caliberIds: new Set(contract.calibers),
    };
    const baseModIds = new Set(contract.mods);
    const baseEntityIds = new Set(contract.entityIds);
    const baseItemTypes = new Set(contract.itemTypes);
    const baseIcons = new Set(contract.icons);

    const items = [];
    const packModIds = new Set();
    const packEntityIds = new Set();
    const packItemTypes = new Set();

    for (let index = 0; index < rawItems.length; index += 1) {
        const rawItem = rawItems[index];
        const itemPath = `items[${index}]`;
        if (!isPlainObject(rawItem)) {
            issues.push(error("invalid_type", itemPath, "Деталь должна быть JSON-объектом."));
            continue;
        }

        for (const key of Object.keys(rawItem)) {
            if (key === "price" || key === "loot") {
                issues.push(error("unsupported_field", `${itemPath}.${key}`,
                    `Поле "${key}" пока не поддерживается (появится на следующем шаге).`));
            } else if (!ITEM_KEYS.has(key)) {
                issues.push(error("unknown_field", `${itemPath}.${key}`, `Неизвестное поле "${key}".`));
            }
        }

        if (typeof rawItem.type !== "string" || rawItem.type.trim() === "") {
            issues.push(error("required_field", `${itemPath}.type`, "Укажите type детали."));
            continue;
        }
        if (!SUPPORTED_TYPES.includes(rawItem.type)) {
            issues.push(error("unsupported_item_type", `${itemPath}.type`,
                `Тип "${rawItem.type}" пока не поддерживается. Доступно: ${SUPPORTED_TYPES.join(", ")}.`));
            continue;
        }

        let id = "";
        if (typeof rawItem.id !== "string" || rawItem.id.trim() === "") {
            issues.push(error("required_field", `${itemPath}.id`, "Укажите id детали."));
        } else if (!ID_PATTERN.test(rawItem.id)) {
            issues.push(error("invalid_id", `${itemPath}.id`,
                "ID может содержать A-Za-z0-9 и одиночные разделители . _ - (без пробелов и кириллицы)."));
        } else {
            id = rawItem.id;
        }

        const itemType = id === "" ? "" : `${contract.baseModId}.${id}`;
        if (id !== "") {
            if (baseEntityIds.has(id)) {
                issues.push(error("entity_id_collision", `${itemPath}.id`,
                    `ID "${id}" уже используется сущностью базового мода.`));
            } else if (packEntityIds.has(id)) {
                issues.push(error("duplicate_item_id", `${itemPath}.id`, `ID "${id}" уже встречается в этом паке.`));
            }
            if (baseItemTypes.has(itemType)) {
                issues.push(error("item_type_collision", `${itemPath}.id`,
                    `Тип предмета "${itemType}" уже существует в базовом моде.`));
            }
            packEntityIds.add(id);
            packItemTypes.add(itemType);
            packModIds.add(id);
        }

        const name = readLocalized(rawItem.name, `${itemPath}.name`, issues, { required: true });
        const desc = readLocalized(rawItem.desc, `${itemPath}.desc`, issues, { required: true });
        const params = readModParams(rawItem.params, `${itemPath}.params`, contract, issues);
        const icon = normalizeIcon(rawItem.icon, itemPath, id, readAsset, issues);

        items.push({
            type: "mod",
            id,
            name: name ?? { ru: "", en: "" },
            desc: desc ?? { ru: "", en: "" },
            params,
            icon,
        });
    }

    const allModIds = new Set([...baseModIds, ...packModIds]);
    for (let index = 0; index < items.length; index += 1) {
        validateReferences(items[index], `items[${index}]`, allModIds, contract, contractSets, issues);
    }

    const generatedIconNames = new Set();
    for (const item of items) {
        if (item.icon.kind !== "reuse" && item.id !== "") {
            generatedIconNames.add(item.id);
        }
    }
    for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (item.icon.kind === "reuse") {
            if (!baseIcons.has(item.icon.name) && !generatedIconNames.has(item.icon.name)) {
                issues.push(error("unknown_reuse_icon", `items[${index}].icon.reuse`,
                    `Иконка "${item.icon.name}" не найдена ни в базе, ни среди генерируемых иконок пака.`));
            }
        }
    }

    if (hasErrors(issues)) {
        return { model: null, issues };
    }

    const model = {
        schemaVersion: SCHEMA_VERSION,
        pack: {
            id: packId,
            name: packName,
            description: packDescription ?? null,
            author,
            version,
        },
        items,
    };
    return { model, issues };
}

export function validatePack(input, options = {}) {
    return preparePack(input, options).issues;
}
