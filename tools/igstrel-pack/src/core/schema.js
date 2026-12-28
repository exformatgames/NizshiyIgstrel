/**
 * pack.json schema v2: validation and normalization.
 *
 * Supported item types: mod, body, battery, caliber (magazine + ammo items)
 * and ammoType (ammo items for every caliber). Unknown fields are errors so a
 * typo cannot silently change generated content. Validation never writes files.
 */

import { BASE_CONTRACT } from "./base-contract.js";
import { BASE_GAME_MODELS } from "./base-models.js";
import { error, warning, hasErrors } from "./diagnostics.js";
import { MODEL_NAME_PATTERN, findCompanionTexture, isBinaryFbx, sanitizeModelName } from "./model-assets.js";
import { inspectPng } from "../icons/png.js";

export const SCHEMA_VERSION = 2;
export const ID_PATTERN = /^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/;
const ID_VERSION_PREFIX_PATTERN = /^[A-Za-z0-9]+$/;
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
export const LANGUAGES = ["ru", "en"];
export const SUPPORTED_TYPES = ["mod", "body", "battery", "magazine", "caliber", "ammoType"];

export const ITEM_TYPE_INFO = Object.freeze({
    mod: Object.freeze({
        title: "Мод / навесное",
        description: "Физический предмет в IgstrelMods: модификатор, навесное или мод-калибр.",
    }),
    body: Object.freeze({
        title: "Корпус",
        description: "Корпус: платформа, калибры, слоты, правила, модификаторы и ветки.",
    }),
    battery: Object.freeze({
        title: "АКБ",
        description: "Сменный аккумулятор для слотов АКБ корпуса.",
    }),
    magazine: Object.freeze({
        title: "Магазин",
        description: "Отдельный магазин (IgstrelMagazineTypes): калибр, ёмкость и базовый вес.",
    }),
    caliber: Object.freeze({
        title: "Калибр",
        description: "Новый калибр: патрон (пробитие, вес патрона, префикс) и его предметы. Магазины — отдельно.",
    }),
    ammoType: Object.freeze({
        title: "Тип патрона",
        description: "Новый тип патрона и его предметы для всех калибров (база + пак).",
    }),
});

const TYPE_FLAGS = {
    mod: { desc: true, icon: true, sugar: true, model: true },
    body: { desc: false, icon: true, sugar: true, model: true },
    battery: { desc: false, icon: true, sugar: true, model: true },
    magazine: { desc: false, icon: true, sugar: true, model: true },
    caliber: { desc: false, icon: false, sugar: false, model: false },
    ammoType: { desc: false, icon: true, sugar: true, model: true },
};

export const TYPE_TOP_FIELDS = Object.freeze(Object.fromEntries(
    Object.entries(TYPE_FLAGS).map(([type, flags]) => [type, Object.freeze([
        "type",
        "id",
        "folder",
        "name",
        ...(flags.desc ? ["desc"] : []),
        "params",
        ...(flags.icon ? ["icon"] : []),
        ...(flags.model ? ["model"] : []),
        ...(flags.sugar ? ["price", "loot"] : []),
    ])]),
));

const DEFAULT_AMMO_NAME_TEMPLATE = Object.freeze({
    ru: "Иглы игстрела ({caliber}, {ammo})",
    en: "Igstrel Needles ({caliber}, {ammo})",
});

export const PREFIX_TAGS = Object.freeze({
    mod: "Mod",
    body: "Body",
    magazine: "Mag",
    battery: "Battery",
    caliber: "Caliber",
    ammoType: "Ammo",
});

/** Types whose ID prefix is short (just the tag, no pack id). */
export const SHORT_PREFIX_TYPES = Object.freeze(["caliber", "ammoType"]);

/** Default prefix for an item type in a pack: `<PackId><Tag>`, or `<Tag>` for short types. */
export function defaultPrefixForType(packId, type) {
    const tag = PREFIX_TAGS[type] ?? "Item";
    if (SHORT_PREFIX_TYPES.includes(type)) {
        return tag;
    }
    return `${packId}${tag}`;
}

/** Full default ID for an item type: `<prefix><Suffix>` (caliber: `<PackId>Caliber<Suffix>`). */
export function composeItemId(packId, type, suffix) {
    return `${defaultPrefixForType(packId, type)}${suffix}`;
}

/** Splits an ID into its prefix part and suffix using the known prefix (if it matches). */
export function splitIdWithPrefix(packId, type, id) {
    const prefix = defaultPrefixForType(packId, type);
    if (typeof id === "string" && id.startsWith(prefix)) {
        return { prefix, suffix: id.slice(prefix.length), matches: true };
    }
    return { prefix, suffix: typeof id === "string" ? id : "", matches: false };
}

const ROOT_KEYS = new Set(["$schema", "schemaVersion", "pack", "folders", "items"]);
const PACK_KEYS = new Set(["id", "name", "description", "author", "version", "prefixes"]);
const BASIC_ITEM_KEYS = new Set(["type", "id", "name", "params", "folder"]);
const OPTIONAL_ITEM_KEYS = new Set(["desc", "icon", "model", "price", "loot"]);
const ICON_KEYS = new Set(["file", "reuse"]);
const MODEL_KEYS = new Set(["target", "file", "texture", "scale", "attachment", "reuse"]);
const MODEL_TARGETS = ["static", "world", "both"];
const ATTACHMENT_KEYS = new Set(["offset", "rotate", "scale", "bone"]);
const ATTACHMENT_NAME_PATTERN = /^[A-Za-z0-9_]+$/;
const BONE_PATTERN = /^[A-Za-z0-9_.-]+$/;
const ASSET_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const LOOT_KEYS = new Set(["container", "weight"]);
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
const BODY_PARAM_KEYS = new Set([
    "platform",
    "calibers",
    "slots",
    "rules",
    "modifiers",
    "weight",
    "branches",
]);
const BODY_RULE_KEYS = new Set(["allowLoadedMagSwap", "batteryHotSwap", "fireModes"]);
const BATTERY_PARAM_KEYS = new Set(["capacityUnits", "weight", "mountOn"]);
const CALIBER_PARAM_KEYS = new Set(["piercingN", "weightPerRound", "ammoPrefix", "ammo"]);
const MAGAZINE_KEYS = new Set(["id", "name", "capacity", "weight", "icon", "price", "loot"]);
const MAGAZINE_PARAM_KEYS = new Set(["caliberId", "capacity", "weight", "mountOn"]);
const AMMO_OPTION_KEYS = new Set(["name", "icon", "model", "price", "loot", "types"]);
const AMMO_OVERRIDE_KEYS = new Set(["name", "icon", "model", "price", "loot"]);
const AMMO_TYPE_PARAM_KEYS = new Set(["nameTemplate", "extends", "effects"]);
/** Human labels and units for modifier keys (UI + docs). */
export const MODIFIER_INFO = Object.freeze({
    damagePercent: { label: "Урон", unit: "%" },
    recoilDelayPercent: { label: "Задержка после выстрела (темп)", unit: "%" },
    aimingTimePercent: { label: "Время прицеливания", unit: "%" },
    magSwapSpeedPercent: { label: "Скорость смены магазина (время)", unit: "%" },
    energyPercent: { label: "Расход энергии C", unit: "%" },
    energyFlat: { label: "Расход энергии C (плоско)", unit: "сотых ед." },
    durabilityPercent: { label: "Максимальная прочность", unit: "%" },
    wearPercent: { label: "Износ прочности", unit: "%" },
    weightPercent: { label: "Вес оружия", unit: "%" },
    weightFlat: { label: "Вес (плоско)", unit: "кг" },
    noisePercent: { label: "Шум", unit: "%" },
    rangePercent: { label: "Дальность", unit: "%" },
    hitChancePercent: { label: "Шанс попадания", unit: "%" },
    spreadPercent: { label: "Разброс", unit: "%" },
    critChancePercent: { label: "Шанс крита", unit: "%" },
    critDamagePercent: { label: "Урон крита", unit: "%" },
    knockdownPercent: { label: "Нокдаун / отбрасывание", unit: "%" },
});

// Ammo type effects (IgstrelAmmo.EFFECT_DEFAULTS / EFFECT_RANGES): grouping,
// labels and hints for the GUI. Range/types come from the base contract snapshot.
const AMMO_EFFECT_LAYOUT = [
    {
        key: "shot",
        title: "Выстрел",
        items: [
            { key: "damagePercent", label: "Урон, %", step: 1, hint: "% к урону оружия на этот выстрел (минус — снижает)" },
            { key: "pierceTargets", label: "Пробитие целей (N)", hint: "0 — обычное (1 цель); больше 0 — пробивает до N целей за выстрел" },
            { key: "pierceFromCaliber", label: "Пробитие по калибру (pierceFromCaliber)", hint: "Если включено и N = 0 — пробитие равно piercingN калибра" },
            { key: "knockdownPercent", label: "Сбивание (Knockdown), %", step: 1, hint: "% к KnockdownMod оружия на этот выстрел" },
            { key: "pushBackPercent", label: "Отталкивание (PushBack), %", step: 1, hint: "% к PushBackMod оружия на этот выстрел" },
            { key: "alwaysKnockdown", label: "Всегда сбивать (alwaysKnockdown)", hint: "Гарантированное сбивание цели при попадании" },
        ],
    },
    {
        key: "armor",
        title: "Броня",
        items: [
            { key: "armorIgnorePercent", label: "Игнор брони, %", step: 1, hint: "0–100: игнорирует эту долю брони цели" },
            { key: "armorDamageScale", label: "Множитель урона по слабой броне", hint: "1 = выкл; 2 = ×2 при 0 брони, линейно к ×1 при 100% брони (экспансивные)" },
        ],
    },
    {
        key: "stick",
        title: "Застревание в цели",
        items: [
            { key: "stickChance", label: "Шанс застревания, %", step: 1, hint: "Шанс, что патрон застрянет в поражённой цели" },
            { key: "stickSurviveChance", label: "Выживание застрявшего патрона, %", step: 1, hint: "Шанс, что застрявший патрон останется в трупе для лута" },
        ],
    },
    {
        key: "ignite",
        title: "Поджог",
        items: [
            { key: "igniteChance", label: "Поджог цели, %", step: 1, hint: "Шанс поджечь поражённую цель" },
            { key: "ignitePartBurn", label: "Поджигать часть тела (ignitePartBurn)", hint: "Также выжигать поражённую часть тела (setBurned)" },
            { key: "groundFireChance", label: "Огонь на клетке, %", step: 1, hint: "Шанс зажечь огонь на клетке цели" },
        ],
    },
    {
        key: "explosion",
        title: "Взрыв",
        items: [
            { key: "explosionRadius", label: "Радиус взрыва, клетки", hint: "0 — взрыва нет; больше 0 — урон по целям в радиусе" },
            { key: "explosionDamagePercent", label: "Урон взрыва, %", step: 1, hint: "% урона оружия каждой цели в радиусе (с затуханием к краю)" },
            { key: "explosionFalloff", label: "Затухание взрыва (explosionFalloff)", hint: "Урон падает от центра к краю радиуса" },
            { key: "explosionKnockdownPercent", label: "Сбивание взрывом, %", step: 1, hint: "Шанс сбить каждую цель в радиусе" },
            { key: "explosionFireChance", label: "Поджог взрывом, %", step: 1, hint: "Шанс поджечь каждую цель в радиусе" },
            { key: "explosionSound", label: "Звук взрыва", placeholder: "explode", hint: "Имя звука PZ; пусто = стандартный explode" },
        ],
    },
];

function buildAmmoEffectMeta() {
    const defaults = BASE_CONTRACT.ammoEffectDefaults;
    const ranges = BASE_CONTRACT.ammoEffectRanges;
    const meta = {};
    for (const group of AMMO_EFFECT_LAYOUT) {
        for (const item of group.items) {
            if (meta[item.key] !== undefined) {
                throw new Error(`Duplicate ammo effect descriptor: ${item.key}`);
            }
            const defaultValue = defaults[item.key];
            if (defaultValue === undefined) {
                throw new Error(`Unknown ammo effect in layout: ${item.key}`);
            }
            const kind = typeof defaultValue === "number"
                ? "number"
                : typeof defaultValue === "boolean" ? "boolean" : "string";
            const range = ranges[item.key];
            meta[item.key] = Object.freeze({
                key: item.key,
                label: item.label,
                kind,
                default: defaultValue,
                ...(kind === "number" ? {
                    min: range?.min ?? -Infinity,
                    max: range?.max ?? Infinity,
                    integer: range?.integer === true,
                    step: range?.integer ? 1 : (item.step ?? "any"),
                } : {}),
                ...(item.placeholder ? { placeholder: item.placeholder } : {}),
                hint: item.hint ?? "",
            });
        }
    }
    for (const key of Object.keys(defaults)) {
        if (meta[key] === undefined) {
            throw new Error(`Ammo effect is missing from layout: ${key}`);
        }
    }
    return Object.freeze(meta);
}

/** Per-key ammo effect descriptors (kind, default, min/max, label, hint). */
export const AMMO_EFFECT_META = buildAmmoEffectMeta();

/** Grouped ammo effect descriptors for the GUI section. */
export const AMMO_EFFECT_GROUPS = Object.freeze(AMMO_EFFECT_LAYOUT.map((group) => Object.freeze({
    key: group.key,
    title: group.title,
    items: Object.freeze(group.items.map((item) => AMMO_EFFECT_META[item.key])),
})));

export const FIELD_DESCRIPTORS = Object.freeze({
    schemaVersion: { label: "Версия схемы", kind: "hidden", default: 2 },
    pack: { label: "Пак", kind: "object" },
    folders: { label: "Виртуальные папки", kind: "folders" },
    items: { label: "Детали", kind: "items" },
    "pack.id": { label: "ID пака", kind: "string", required: true, placeholder: "IgstrelPackCoils" },
    "pack.name": { label: "Название пака", kind: "localized", required: true },
    "pack.description": { label: "Описание пака", kind: "localized" },
    "pack.author": { label: "Автор", kind: "string", placeholder: "exformat" },
    "pack.version": { label: "Версия", kind: "string", placeholder: "0.1.0", default: "0.1.0" },
    type: { label: "Тип детали", kind: "select", required: true, options: SUPPORTED_TYPES },
    id: { label: "ID детали", kind: "string", required: true },
    folder: { label: "Папка", kind: "folder" },
    name: { label: "Название", kind: "localized", required: true },
    desc: { label: "Описание", kind: "localized" },
    icon: { label: "Иконка", kind: "icon" },
    model: { label: "3D-модель", kind: "model" },
    price: { label: "Цена на станции, кр.", kind: "number", min: 0 },
    loot: { label: "Лут", kind: "loot", hidden: true },
    params: { label: "Параметры", kind: "object" },
});

export const TYPE_FIELD_DESCRIPTORS = Object.freeze({
    mod: Object.freeze({
        "params.branch": { label: "Ветка", kind: "select", required: true, options: Object.keys(BASE_CONTRACT.branches), default: "coil" },
        "params.slotType": { label: "Тип слота", kind: "string", default: "mod", placeholder: "mod / muzzle / scope / stock" },
        "params.weight": { label: "Вес, кг", kind: "number", required: true, min: 0, step: 0.01, default: 0.15 },
        "params.hotSwap": { label: "Съём в поле (hotSwap)", kind: "boolean", default: false },
        "params.fieldTool": { label: "Инструмент в поле", kind: "select", options: ["none", "screwdriver"], default: "none" },
        "params.stationPrice": { label: "Цена установки на станции", kind: "number", min: 0, default: 0 },
        "params.branchKey": { label: "Ключ ветки (авто)", kind: "string", advanced: true },
        "params.modifiers": { label: "Модификаторы", kind: "modifiers", default: {} },
        "params.grants": { label: "Разрешения", kind: "grants", options: Object.keys(BASE_CONTRACT.grants), default: {} },
        "params.requiresAll": { label: "Требует моды (requiresAll)", kind: "refList", refType: "mod", default: [] },
        "params.requiresAny": { label: "Требует любой из модов (requiresAny)", kind: "refList", refType: "mod", default: [] },
        "params.conflicts": { label: "Конфликтует с модами (conflicts)", kind: "refList", refType: "mod", default: [] },
        "params.exclusiveGroup": { label: "Группа исключительности", kind: "string" },
        "params.platforms": { label: "Платформы (по умолчанию все)", kind: "checkList", options: BASE_CONTRACT.platforms, implicitAllOnEmpty: true },
        "params.compatibleBodies": { label: "Совместимые корпуса", kind: "refList", refType: "body", default: [] },
        "params.compatibleCalibers": { label: "Совместимые калибры", kind: "refList", refType: "caliber", default: [] },
        "params.caliberId": { label: "Калибр (для мода-калибра)", kind: "select", options: BASE_CONTRACT.calibers, dynamicOptions: "calibers", clearable: true },
    }),
    body: Object.freeze({
        "params.platform": { label: "Платформа", kind: "select", required: true, options: BASE_CONTRACT.platforms, default: "rifle" },
        "params.calibers": { label: "Калибры", kind: "refList", refType: "caliber", required: true },
        "params.slots": { label: "Слоты", kind: "slotCounts", default: {} },
        "params.rules": { label: "Правила", kind: "bodyRules", default: { allowLoadedMagSwap: false, batteryHotSwap: false, fireModes: ["Single"] } },
        "params.modifiers": { label: "Модификаторы", kind: "modifiers", default: {} },
        "params.weight": { label: "Вес, кг", kind: "number", required: true, min: 0, step: 0.01, default: 0.8 },
        "params.branches": { label: "Ветки", kind: "checkList", optionsKey: "branches", options: Object.keys(BASE_CONTRACT.branches), default: Object.keys(BASE_CONTRACT.branches) },
    }),
    battery: Object.freeze({
        "params.capacityUnits": { label: "Ёмкость, ед.", kind: "number", required: true, min: 1, step: 1, integer: true },
        "params.weight": { label: "Вес, кг", kind: "number", required: true, min: 0, step: 0.01, default: 0.6 },
        "params.mountOn": { label: "Платформы (по умолчанию все)", kind: "checkList", options: BASE_CONTRACT.platforms, implicitAllOnEmpty: true, default: BASE_CONTRACT.platforms },
    }),
    magazine: Object.freeze({
        "params.caliberId": { label: "Калибр", kind: "select", required: true, optionsKey: "calibers", options: BASE_CONTRACT.calibers, dynamicOptions: "calibers" },
        "params.capacity": { label: "Ёмкость, патронов", kind: "number", required: true, min: 1, step: 1, integer: true, default: 4 },
        "params.weight": { label: "Базовый вес, кг", kind: "number", required: true, min: 0, step: 0.01, default: 0.4 },
        "params.mountOn": { label: "Платформы", kind: "checkList", options: BASE_CONTRACT.platforms, implicitAllOnEmpty: true, hint: "Если не выбрано — платформы корпусов, поддерживающих калибр магазина." },
    }),
    caliber: Object.freeze({
        "params.piercingN": { label: "Пробитие N", kind: "number", required: true, min: 1, step: 1, integer: true },
        "params.weightPerRound": { label: "Вес патрона, кг", kind: "number", required: true, min: 0, step: 0.001, default: 0.03 },
        "params.ammoPrefix": { label: "Префикс патронов (по умолчанию = ID)", kind: "string" },
        "params.ammo": { label: "Настройки патронов (объект)", kind: "json", hidden: true, hint: '{"name":{"ru":"... {ammo}","en":"... {ammo}"},"price":4}' },
    }),
    ammoType: Object.freeze({
        "params.extends": { label: "Наследовать эффекты (extends)", kind: "select", dynamicOptions: "ammoTypes", clearable: true, hidden: true, hint: "Необязательно: взять эффекты базового или другого типа патрона как основу (свой effects переопределяет)." },
        "params.effects": { label: "Эффекты", kind: "ammoEffects", hidden: true, groups: AMMO_EFFECT_GROUPS },
        "params.nameTemplate": { label: "Шаблон имени (объект ru/en)", kind: "json", hint: '{"ru":"Иглы игстрела ({caliber}, {ammo})","en":"Igstrel Needles ({caliber}, {ammo})"}' },
    }),
});

const RESERVED_PACK_IDS = new Set([
    "apply",
    "getReport",
    "PROTOCOL_VERSION",
    "_",
    "NizshiyIgstrel",
]);
const MOD_LIST_FIELDS = ["requiresAll", "requiresAny", "conflicts"];
const SLOT_KEY_PATTERN = /^[a-z][A-Za-z0-9_]*$/;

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

function readTemplate(raw, path, issues, placeholders) {
    const result = readLocalized(raw, path, issues, { required: true });
    if (result === undefined) {
        return undefined;
    }
    for (const language of LANGUAGES) {
        if (result[language] === undefined) {
            continue;
        }
        for (const placeholder of placeholders) {
            if (!result[language].includes(`{${placeholder}}`)) {
                issues.push(error("invalid_value", `${path}.${language}`,
                    `Шаблон должен содержать подстановку {${placeholder}}.`));
            }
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

function readFolderPath(raw) {
    if (typeof raw !== "string" || raw === "" || raw !== raw.trim() || raw.length > 240) {
        return null;
    }
    if (raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) {
        return null;
    }
    const segments = raw.split("/");
    for (const segment of segments) {
        if (segment === "" || segment === "." || segment === ".." || segment.length > 80
            || segment !== segment.trim()) {
            return null;
        }
    }
    return raw;
}

function readFolders(raw, path, issues) {
    if (raw === undefined) {
        return [];
    }
    if (!Array.isArray(raw)) {
        issues.push(error("invalid_type", path, "folders должен быть массивом путей виртуальных каталогов."));
        return [];
    }
    const entries = [];
    const seen = new Set();
    for (let index = 0; index < raw.length; index += 1) {
        const valuePath = `${path}[${index}]`;
        const value = raw[index];
        if (typeof value !== "string") {
            issues.push(error("invalid_type", valuePath, "Путь каталога должен быть строкой."));
            continue;
        }
        const folder = readFolderPath(value);
        if (folder === null) {
            issues.push(error("invalid_folder_path", valuePath,
                "Некорректный путь каталога: сегменты через «/», без пустых сегментов, «.», «..», «\\» и пробелов по краям."));
            continue;
        }
        if (seen.has(folder)) {
            issues.push(error("duplicate_folder", valuePath, `Каталог "${folder}" уже указан в folders.`));
            continue;
        }
        seen.add(folder);
        entries.push({ folder, index });
    }
    for (const { folder, index } of entries) {
        const slash = folder.lastIndexOf("/");
        if (slash <= 0) {
            continue;
        }
        const parent = folder.slice(0, slash);
        if (!seen.has(parent)) {
            issues.push(error("missing_parent_folder", `${path}[${index}]`,
                `Для каталога "${folder}" не указан родительский каталог "${parent}" в folders.`));
        }
    }
    return entries.map((entry) => entry.folder);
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

function readIconSpec(rawIcon, iconPath, readAsset, issues) {
    if (rawIcon === undefined || rawIcon === null) {
        return { kind: "placeholder", path: iconPath };
    }
    if (!isPlainObject(rawIcon)) {
        issues.push(error("invalid_type", iconPath, "Ожидается null, { file: \"...\" } или { reuse: \"...\" }."));
        return { kind: "placeholder", path: iconPath };
    }
    addUnknownFields(rawIcon, ICON_KEYS, iconPath, issues);
    const hasFile = rawIcon.file !== undefined;
    const hasReuse = rawIcon.reuse !== undefined;
    if (hasFile && hasReuse) {
        issues.push(error("invalid_value", iconPath, "Нельзя указывать одновременно file и reuse."));
        return { kind: "placeholder", path: iconPath };
    }
    if (!hasFile && !hasReuse) {
        issues.push(error("invalid_value", iconPath, "Нужно указать file, reuse или null для заглушки."));
        return { kind: "placeholder", path: iconPath };
    }

    if (hasReuse) {
        if (typeof rawIcon.reuse !== "string" || rawIcon.reuse.trim() === ""
            || !/^[A-Za-z0-9_.-]+$/.test(rawIcon.reuse)) {
            issues.push(error("invalid_value", `${iconPath}.reuse`, "Имя переиспользуемой иконки должно быть непустым и без пробелов."));
            return { kind: "placeholder", path: iconPath };
        }
        return { kind: "reuse", name: rawIcon.reuse, path: iconPath };
    }

    const normalizedPath = normalizeAssetPath(rawIcon.file);
    if (normalizedPath === null) {
        issues.push(error("invalid_icon_path", `${iconPath}.file`,
            "Путь к иконке должен быть относительным, внутри папки pack.json, без \"..\"."));
        return { kind: "placeholder", path: iconPath };
    }
    const data = readAssetBytes(readAsset, normalizedPath);
    if (data === null) {
        issues.push(error("icon_file_missing", `${iconPath}.file`, `Файл иконки не найден: ${normalizedPath}.`));
        return { kind: "placeholder", path: iconPath };
    }
    const info = inspectPng(data);
    if (!info.ok) {
        issues.push(error("icon_not_png", `${iconPath}.file`, `Файл ${normalizedPath} не является корректным PNG (${info.reason}).`));
    } else if (info.width !== 32 || info.height !== 32) {
        issues.push(warning("icon_size", `${iconPath}.file`,
            `Иконка ${normalizedPath} имеет размер ${info.width}x${info.height}; рекомендуется 32x32.`));
    }
    return { kind: "file", file: normalizedPath, data, path: iconPath };
}

function instantiateIcon(spec, itemId) {
    if (spec.kind === "reuse") {
        return { ...spec, iconName: spec.name };
    }
    return { ...spec, iconName: itemId };
}

function readModelAssetPath(rawFile, folder, extension) {
    if (typeof rawFile !== "string") {
        return null;
    }
    const normalized = normalizeAssetPath(rawFile);
    if (normalized === null) {
        return null;
    }
    const segments = normalized.split("/");
    if (segments.length < 2 || segments[0] !== folder) {
        return null;
    }
    if (!segments.every((segment) => ASSET_SEGMENT_PATTERN.test(segment))) {
        return null;
    }
    if (!segments[segments.length - 1].toLowerCase().endsWith(extension)) {
        return null;
    }
    return normalized;
}

function readAttachmentSpec(rawAttachment, attachmentPath, issues) {
    if (rawAttachment === undefined || rawAttachment === null) {
        return undefined;
    }
    if (!isPlainObject(rawAttachment)) {
        issues.push(error("invalid_type", attachmentPath,
            "attachment должен быть объектом вида { \"имя_крепления\": { offset?, rotate?, scale?, bone? } }."));
        return undefined;
    }
    const result = {};
    for (const [name, rawSpec] of Object.entries(rawAttachment)) {
        const namePath = `${attachmentPath}.${name}`;
        if (!ATTACHMENT_NAME_PATTERN.test(name)) {
            issues.push(error("invalid_value", namePath,
                "Имя крепления должно состоять из A-Za-z0-9_ (без пробелов и разделителей)."));
            continue;
        }
        if (!isPlainObject(rawSpec)) {
            issues.push(error("invalid_type", namePath,
                "Параметры крепления должны быть объектом { offset?, rotate?, scale?, bone? }."));
            continue;
        }
        const before = issues.length;
        addUnknownFields(rawSpec, ATTACHMENT_KEYS, namePath, issues);
        const spec = {};
        for (const vectorKey of ["offset", "rotate"]) {
            if (rawSpec[vectorKey] === undefined) {
                continue;
            }
            const vectorPath = `${namePath}.${vectorKey}`;
            const rawVector = rawSpec[vectorKey];
            if (!Array.isArray(rawVector)) {
                issues.push(error("invalid_type", vectorPath,
                    `${vectorKey} должен быть массивом из 3 чисел [x, y, z].`));
            } else if (rawVector.length !== 3) {
                issues.push(error("invalid_value", vectorPath,
                    `${vectorKey} должен содержать ровно 3 числа [x, y, z].`));
            } else if (!rawVector.every(isFiniteNumber)) {
                issues.push(error("invalid_type", vectorPath,
                    `${vectorKey} должен содержать только конечные числа.`));
            } else {
                spec[vectorKey] = rawVector.slice();
            }
        }
        if (rawSpec.scale !== undefined) {
            if (!isFiniteNumber(rawSpec.scale) || rawSpec.scale <= 0) {
                issues.push(error("invalid_value", `${namePath}.scale`,
                    "scale крепления должен быть положительным числом."));
            } else {
                spec.scale = rawSpec.scale;
            }
        }
        if (rawSpec.bone !== undefined) {
            if (typeof rawSpec.bone !== "string" || !BONE_PATTERN.test(rawSpec.bone)) {
                issues.push(error("invalid_value", `${namePath}.bone`,
                    "bone должен быть непустым именем кости (A-Za-z0-9_.-)."));
            } else {
                spec.bone = rawSpec.bone;
            }
        }
        if (issues.length === before && Object.keys(spec).length === 0) {
            issues.push(error("invalid_value", namePath,
                "Укажите хотя бы одно из полей offset, rotate, scale, bone."));
            continue;
        }
        if (Object.keys(spec).length > 0) {
            result[name] = spec;
        }
    }
    return Object.keys(result).length > 0 ? result : undefined;
}

function readModelSpec(rawModel, path, readAsset, issues) {
    if (rawModel === undefined || rawModel === null) {
        return undefined;
    }
    if (!isPlainObject(rawModel)) {
        issues.push(error("invalid_type", path,
            "Ожидается null или объект { target?, file?, texture?, scale?, attachment? } либо { target?, reuse? }."));
        return undefined;
    }
    addUnknownFields(rawModel, MODEL_KEYS, path, issues);

    let target = "both";
    if (rawModel.target !== undefined) {
        if (typeof rawModel.target !== "string" || !MODEL_TARGETS.includes(rawModel.target)) {
            issues.push(error("invalid_value", `${path}.target`,
                "target должен быть \"static\" (StaticModel), \"world\" (WorldStaticModel) или \"both\"."));
        } else {
            target = rawModel.target;
        }
    }

    const hasFile = rawModel.file !== undefined;
    const hasReuse = rawModel.reuse !== undefined;
    if (hasFile && hasReuse) {
        issues.push(error("invalid_value", path, "Нельзя указывать одновременно file и reuse."));
        return undefined;
    }
    if (!hasFile && !hasReuse) {
        issues.push(error("invalid_value", path, "Нужно указать file (новый FBX) или reuse (имя существующей модели)."));
        return undefined;
    }

    if (hasReuse) {
        for (const field of ["texture", "scale", "attachment"]) {
            if (rawModel[field] !== undefined) {
                issues.push(error("invalid_value", `${path}.${field}`,
                    `Поле "${field}" допустимо только вместе с file (у reuse нельзя переопределить модель).`));
            }
        }
        if (typeof rawModel.reuse !== "string" || !MODEL_NAME_PATTERN.test(rawModel.reuse)) {
            issues.push(error("invalid_value", `${path}.reuse`,
                "Имя модели должно состоять из A-Za-z0-9_ (например, Shotgun или IgstrelPack_Item)."));
            return undefined;
        }
        return { kind: "reuse", target, name: rawModel.reuse, path };
    }

    let fileOk = false;
    let normalizedFile = null;
    let data = null;
    const normalizedCandidate = readModelAssetPath(rawModel.file, "models", ".fbx");
    if (normalizedCandidate === null) {
        issues.push(error("invalid_model_path", `${path}.file`,
            "Путь к модели должен быть внутри models/ (например, models/rifle.fbx), с расширением .fbx и без \"..\"."));
    } else {
        normalizedFile = normalizedCandidate;
        const bytes = readAssetBytes(readAsset, normalizedFile);
        if (bytes === null) {
            issues.push(error("model_file_missing", `${path}.file`, `Файл модели не найден: ${normalizedFile}.`));
        } else if (!isBinaryFbx(bytes)) {
            issues.push(error("model_not_fbx", `${path}.file`,
                `Файл ${normalizedFile} не является бинарным FBX (ожидается заголовок Kaydara FBX Binary).`));
        } else {
            fileOk = true;
            data = bytes;
        }
    }

    let texture;
    if (rawModel.texture !== undefined) {
        const normalizedTexture = readModelAssetPath(rawModel.texture, "textures", ".png");
        if (normalizedTexture === null) {
            issues.push(error("invalid_model_texture_path", `${path}.texture`,
                "Путь к текстуре должен быть внутри textures/ (например, textures/rifle.png), с расширением .png и без \"..\"."));
        } else {
            const textureBytes = readAssetBytes(readAsset, normalizedTexture);
            if (textureBytes === null) {
                issues.push(error("model_texture_missing", `${path}.texture`,
                    `Файл текстуры не найден: ${normalizedTexture}.`));
            } else {
                const info = inspectPng(textureBytes);
                if (!info.ok) {
                    issues.push(error("model_texture_not_png", `${path}.texture`,
                        `Файл ${normalizedTexture} не является корректным PNG (${info.reason}).`));
                } else {
                    texture = { file: normalizedTexture, data: textureBytes, auto: false };
                }
            }
        }
    }

    let scale;
    if (rawModel.scale !== undefined) {
        if (!isFiniteNumber(rawModel.scale) || rawModel.scale <= 0) {
            issues.push(error("invalid_value", `${path}.scale`, "scale должен быть положительным числом."));
        } else {
            scale = rawModel.scale;
        }
    }

    const attachment = readAttachmentSpec(rawModel.attachment, `${path}.attachment`, issues);

    if (!fileOk) {
        return undefined;
    }
    if (texture === undefined) {
        const companion = findCompanionTexture(data, readAsset);
        if (companion !== null) {
            texture = { file: companion.file, data: companion.data, auto: true };
        }
    }
    return {
        kind: "file",
        target,
        file: normalizedFile,
        data,
        texture,
        scale,
        attachment,
        path,
    };
}

/**
 * Resolves model specs on physical items into generated model blocks and item
 * fields (StaticModel / WorldStaticModel). Returns normalized model blocks.
 */
function resolveItemModels(physicalItems, packId, baseModels, issues) {
    const modelBlocks = [];
    const byKey = new Map();
    const usedNames = new Set(baseModels);
    for (const item of physicalItems) {
        const spec = item.modelSpec;
        delete item.modelSpec;
        if (spec === undefined || spec === null) {
            item.model = null;
            item.modelKind = null;
            continue;
        }
        let name;
        if (spec.kind === "reuse") {
            name = spec.name;
        } else {
            const key = JSON.stringify({
                file: spec.file,
                texture: spec.texture ? spec.texture.file : null,
                scale: spec.scale ?? null,
                attachment: spec.attachment ?? null,
            });
            const existing = byKey.get(key);
            if (existing !== undefined) {
                name = existing.name;
            } else {
                const candidate = sanitizeModelName(packId, item.id);
                let unique = candidate;
                let counter = 2;
                while (usedNames.has(unique)) {
                    unique = `${candidate}_${counter}`;
                    counter += 1;
                }
                usedNames.add(unique);
                const block = {
                    name: unique,
                    sourceFile: spec.file,
                    meshBytes: spec.data,
                    textureFile: spec.texture ? spec.texture.file : null,
                    textureBytes: spec.texture ? spec.texture.data : null,
                    scale: spec.scale ?? null,
                    attachments: spec.attachment ?? null,
                };
                modelBlocks.push(block);
                byKey.set(key, block);
                name = unique;
            }
        }
        item.model = {
            kind: spec.kind,
            target: spec.target,
            name,
            path: spec.path,
        };
        item.staticModel = spec.target === "static" || spec.target === "both" ? name : null;
        item.worldStaticModel = spec.target === "world" || spec.target === "both" ? name : null;
    }

    const generatedNames = new Set(modelBlocks.map((block) => block.name));
    const reportedPaths = new Set();
    for (const item of physicalItems) {
        if (item.model?.kind !== "reuse") {
            continue;
        }
        const reuseName = item.model.name;
        if (baseModels.has(reuseName) || generatedNames.has(reuseName)) {
            continue;
        }
        const path = `${item.model.path}.reuse`;
        if (reportedPaths.has(path)) {
            continue;
        }
        reportedPaths.add(path);
        issues.push(error("unknown_reuse_model", path,
            `Модель "${reuseName}" не найдена ни среди моделей базы/игры, ни среди генерируемых моделей пака.`));
    }
    return modelBlocks;
}


function readPackPrefixes(raw, path, issues) {
    if (raw === undefined) {
        return undefined;
    }
    if (!isPlainObject(raw)) {
        issues.push(error("invalid_type", path, "prefixes должен быть объектом { тип: префикс ID }."));
        return undefined;
    }
    const result = {};
    for (const [key, value] of Object.entries(raw)) {
        if (!Object.hasOwn(PREFIX_TAGS, key)) {
            issues.push(error("unknown_field", `${path}.${key}`, `Неизвестный тип детали "${key}" для префикса.`));
        } else if (typeof value !== "string" || value.trim() === "") {
            issues.push(error("invalid_value", `${path}.${key}`, "Префикс ID должен быть непустой строкой."));
        } else if (!ID_VERSION_PREFIX_PATTERN.test(value)) {
            issues.push(error("invalid_value", `${path}.${key}`,
                "Префикс ID может содержать только A-Za-z0-9 (без пробелов, разделителей и кириллицы)."));
        } else {
            result[key] = value;
        }
    }
    return result;
}

function readPrice(raw, path, issues) {
    if (raw === undefined) {
        return undefined;
    }
    if (!isFiniteNumber(raw)) {
        issues.push(error("invalid_type", path, "Цена должна быть числом."));
        return undefined;
    }
    if (raw <= 0) {
        issues.push(error("invalid_value", path, "Цена должна быть больше нуля."));
        return undefined;
    }
    return raw;
}

function readLoot(raw, path, contract, issues) {
    if (raw === undefined) {
        return undefined;
    }
    if (!Array.isArray(raw)) {
        issues.push(error("invalid_type", path, "loot должен быть массивом { container, weight }."));
        return undefined;
    }
    const result = [];
    const seenContainers = new Set();
    for (let index = 0; index < raw.length; index += 1) {
        const entry = raw[index];
        const entryPath = `${path}[${index}]`;
        if (!isPlainObject(entry)) {
            issues.push(error("invalid_type", entryPath, "Элемент loot должен быть объектом { container, weight }."));
            continue;
        }
        addUnknownFields(entry, LOOT_KEYS, entryPath, issues);
        let ok = true;
        if (typeof entry.container !== "string" || entry.container.trim() === "") {
            issues.push(error("invalid_type", `${entryPath}.container`, "container должен быть непустой строкой."));
            ok = false;
        } else if (seenContainers.has(entry.container)) {
            issues.push(error("duplicate_loot_container", `${entryPath}.container`,
                `Контейнер "${entry.container}" уже указан для этой детали.`));
            ok = false;
        }
        if (!isFiniteNumber(entry.weight)) {
            issues.push(error("invalid_type", `${entryPath}.weight`, "weight должен быть числом."));
            ok = false;
        } else if (entry.weight <= 0) {
            issues.push(error("invalid_value", `${entryPath}.weight`, "weight должен быть больше нуля."));
            ok = false;
        }
        if (typeof entry.container === "string" && entry.container.trim() !== ""
            && !contract.lootContainers.includes(entry.container)) {
            issues.push(warning("unknown_loot_container", `${entryPath}.container`,
                `Контейнер "${entry.container}" не входит в снимок известных контейнеров базы.`));
        }
        if (!ok) {
            continue;
        }
        seenContainers.add(entry.container);
        result.push({ container: entry.container, weight: entry.weight, path: entryPath });
    }
    return result;
}

function readModifiers(raw, path, contract, issues) {
    if (raw === undefined) {
        return {};
    }
    if (!isPlainObject(raw)) {
        issues.push(error("invalid_type", path, "Ожидается объект { ключ: число }."));
        return {};
    }
    const result = {};
    for (const [key, value] of Object.entries(raw)) {
        const valuePath = `${path}.${key}`;
        if (!contract.modifiers.includes(key)) {
            issues.push(error("unknown_modifier", valuePath,
                `Неизвестный модификатор "${key}". Доступны: ${contract.modifiers.join(", ")}.`));
        } else if (!isFiniteNumber(value)) {
            issues.push(error("invalid_type", valuePath, "Значение модификатора должно быть конечным числом."));
        } else {
            result[key] = value;
        }
    }
    return result;
}

function readGrants(raw, path, contract, issues) {
    if (raw === undefined) {
        return {};
    }
    if (!isPlainObject(raw)) {
        issues.push(error("invalid_type", path, "grants должен быть объектом { ключ: boolean }."));
        return {};
    }
    const result = {};
    for (const [key, value] of Object.entries(raw)) {
        const valuePath = `${path}.${key}`;
        if (!contract.grants.includes(key)) {
            issues.push(error("unknown_grant", valuePath, `Неизвестное разрешение "${key}".`));
        } else if (typeof value !== "boolean") {
            issues.push(error("invalid_type", valuePath, "Значение grants должно быть boolean."));
        } else {
            result[key] = value;
        }
    }
    return result;
}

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

    const slotType = rawParams.slotType === undefined ? "mod" : rawParams.slotType;
    if (typeof slotType !== "string" || slotType.trim() === "") {
        issues.push(error("invalid_type", `${paramsPath}.slotType`, "slotType должен быть непустой строкой."));
    } else {
        // Checked against slots provided by base + pack bodies after all items
        // are read, because a pack body may define a new slot.
        result.slotType = slotType;
    }

    if (rawParams.weight === undefined) {
        issues.push(error("required_field", `${paramsPath}.weight`, "Укажите вес предмета в кг (weight > 0)."));
    } else if (!isFiniteNumber(rawParams.weight)) {
        issues.push(error("invalid_type", `${paramsPath}.weight`, "weight должен быть числом."));
    } else if (rawParams.weight <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.weight`, "weight должен быть больше нуля."));
    } else {
        result.weight = rawParams.weight;
    }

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

    result.modifiers = readModifiers(rawParams.modifiers, `${paramsPath}.modifiers`, contract, issues);
    result.grants = readGrants(rawParams.grants, `${paramsPath}.grants`, contract, issues);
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

function readSlots(raw, path, contract, issues) {
    const result = {};
    for (const slotType of contract.slotTypes) {
        result[slotType] = 0;
    }
    if (raw === undefined) {
        return result;
    }
    if (!isPlainObject(raw)) {
        issues.push(error("invalid_type", path, "slots должен быть объектом { слот: целое >= 0 }."));
        return result;
    }
    for (const [slotType, value] of Object.entries(raw)) {
        const valuePath = `${path}.${slotType}`;
        if (!SLOT_KEY_PATTERN.test(slotType)) {
            issues.push(error("invalid_value", valuePath,
                "Имя слота должно начинаться со строчной латинской буквы и содержать A-Za-z0-9_."));
        } else if (!isFiniteNumber(value) || !Number.isInteger(value) || value < 0) {
            issues.push(error("invalid_value", valuePath, "Число слотов должно быть целым неотрицательным числом."));
        } else {
            result[slotType] = value;
        }
    }
    return result;
}

function readRules(raw, path, issues) {
    const result = {
        allowLoadedMagSwap: false,
        batteryHotSwap: false,
        fireModes: ["Single"],
    };
    if (raw === undefined) {
        return result;
    }
    if (!isPlainObject(raw)) {
        issues.push(error("invalid_type", path, "rules должен быть объектом."));
        return result;
    }
    addUnknownFields(raw, BODY_RULE_KEYS, path, issues);
    for (const key of ["allowLoadedMagSwap", "batteryHotSwap"]) {
        if (raw[key] === undefined) {
            continue;
        }
        if (typeof raw[key] !== "boolean") {
            issues.push(error("invalid_type", `${path}.${key}`, `${key} должен быть true или false.`));
        } else {
            result[key] = raw[key];
        }
    }
    if (raw.fireModes !== undefined) {
        const modes = readStringList(raw.fireModes, `${path}.fireModes`, issues);
        if (modes !== undefined) {
            if (modes.length === 0) {
                issues.push(error("invalid_value", `${path}.fireModes`, "fireModes не может быть пустым."));
            } else {
                for (let index = 0; index < modes.length; index += 1) {
                    if (modes[index] !== "Single" && modes[index] !== "Auto") {
                        issues.push(error("invalid_value", `${path}.fireModes[${index}]`,
                            "Режим огня должен быть \"Single\" или \"Auto\"."));
                    }
                }
                result.fireModes = modes;
            }
        }
    }
    return result;
}

function readBodyParams(rawParams, paramsPath, contract, issues) {
    if (rawParams === undefined) {
        rawParams = {};
    }
    if (!isPlainObject(rawParams)) {
        issues.push(error("invalid_type", paramsPath, "Параметры корпуса должны быть объектом."));
        return null;
    }
    addUnknownFields(rawParams, BODY_PARAM_KEYS, paramsPath, issues);
    const result = {};

    if (rawParams.platform === undefined) {
        issues.push(error("required_field", `${paramsPath}.platform`, "Укажите платформу корпуса (platform)."));
    } else if (typeof rawParams.platform !== "string") {
        issues.push(error("invalid_type", `${paramsPath}.platform`, "platform должен быть строкой."));
    } else if (!contract.platforms.includes(rawParams.platform)) {
        issues.push(error("unknown_platform", `${paramsPath}.platform`,
            `Неизвестная платформа "${rawParams.platform}". Доступны: ${contract.platforms.join(", ")}.`));
    } else {
        result.platform = rawParams.platform;
    }

    if (rawParams.calibers === undefined) {
        issues.push(error("required_field", `${paramsPath}.calibers`, "Укажите список совместимых калибров."));
    } else {
        const calibers = readStringList(rawParams.calibers, `${paramsPath}.calibers`, issues);
        if (calibers !== undefined) {
            if (calibers.length === 0) {
                issues.push(error("invalid_value", `${paramsPath}.calibers`, "Список калибров не может быть пустым."));
            } else {
                result.calibers = calibers;
            }
        }
    }

    result.slots = readSlots(rawParams.slots, `${paramsPath}.slots`, contract, issues);
    result.rules = readRules(rawParams.rules, `${paramsPath}.rules`, issues);
    result.modifiers = readModifiers(rawParams.modifiers, `${paramsPath}.modifiers`, contract, issues);

    if (rawParams.weight === undefined) {
        issues.push(error("required_field", `${paramsPath}.weight`, "Укажите вес корпуса в кг (weight > 0)."));
    } else if (!isFiniteNumber(rawParams.weight)) {
        issues.push(error("invalid_type", `${paramsPath}.weight`, "weight должен быть числом."));
    } else if (rawParams.weight <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.weight`, "weight должен быть больше нуля."));
    } else {
        result.weight = rawParams.weight;
    }

    const branchIds = Object.keys(contract.branches);
    if (rawParams.branches === undefined) {
        result.branches = branchIds;
    } else {
        const branches = readStringList(rawParams.branches, `${paramsPath}.branches`, issues);
        if (branches !== undefined) {
            for (let index = 0; index < branches.length; index += 1) {
                if (!Object.hasOwn(contract.branches, branches[index])) {
                    issues.push(error("unknown_branch", `${paramsPath}.branches[${index}]`,
                        `Неизвестная ветка "${branches[index]}". Доступны: ${branchIds.join(", ")}.`));
                }
            }
            result.branches = branches;
        }
    }

    return result;
}

function readMagazineParams(rawParams, paramsPath, contract, issues) {
    if (rawParams === undefined) {
        rawParams = {};
    }
    if (!isPlainObject(rawParams)) {
        issues.push(error("invalid_type", paramsPath, "Параметры магазина должны быть объектом."));
        return null;
    }
    addUnknownFields(rawParams, MAGAZINE_PARAM_KEYS, paramsPath, issues);
    const result = {};

    if (rawParams.caliberId === undefined) {
        issues.push(error("required_field", `${paramsPath}.caliberId`, "Укажите калибр магазина (caliberId)."));
    } else if (typeof rawParams.caliberId !== "string" || rawParams.caliberId.trim() === "") {
        issues.push(error("invalid_type", `${paramsPath}.caliberId`, "caliberId должен быть строкой."));
    } else {
        result.caliberId = rawParams.caliberId;
    }

    if (rawParams.capacity === undefined) {
        issues.push(error("required_field", `${paramsPath}.capacity`, "Укажите ёмкость магазина (capacity)."));
    } else if (!isFiniteNumber(rawParams.capacity) || !Number.isInteger(rawParams.capacity)) {
        issues.push(error("invalid_value", `${paramsPath}.capacity`, "capacity должен быть целым числом."));
    } else if (rawParams.capacity <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.capacity`, "capacity должен быть больше нуля."));
    } else {
        result.capacity = rawParams.capacity;
    }

    if (rawParams.weight === undefined) {
        issues.push(error("required_field", `${paramsPath}.weight`, "Укажите базовый вес магазина в кг (weight > 0)."));
    } else if (!isFiniteNumber(rawParams.weight)) {
        issues.push(error("invalid_type", `${paramsPath}.weight`, "weight должен быть числом."));
    } else if (rawParams.weight <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.weight`, "weight должен быть больше нуля."));
    } else {
        result.weight = rawParams.weight;
    }

    if (rawParams.mountOn !== undefined) {
        const mountOn = readStringList(rawParams.mountOn, `${paramsPath}.mountOn`, issues);
        if (mountOn !== undefined) {
            for (let index = 0; index < mountOn.length; index += 1) {
                if (!contract.platforms.includes(mountOn[index])) {
                    issues.push(error("unknown_platform", `${paramsPath}.mountOn[${index}]`,
                        `Неизвестная платформа "${mountOn[index]}". Доступны: ${contract.platforms.join(", ")}.`));
                }
            }
            result.mountOn = mountOn;
        }
    }
    return result;
}

function readBatteryParams(rawParams, paramsPath, contract, issues) {
    if (rawParams === undefined) {
        rawParams = {};
    }
    if (!isPlainObject(rawParams)) {
        issues.push(error("invalid_type", paramsPath, "Параметры АКБ должны быть объектом."));
        return null;
    }
    addUnknownFields(rawParams, BATTERY_PARAM_KEYS, paramsPath, issues);
    const result = {};

    if (rawParams.capacityUnits === undefined) {
        issues.push(error("required_field", `${paramsPath}.capacityUnits`, "Укажите ёмкость АКБ в единицах (целое > 0)."));
    } else if (!isFiniteNumber(rawParams.capacityUnits) || !Number.isInteger(rawParams.capacityUnits)) {
        issues.push(error("invalid_value", `${paramsPath}.capacityUnits`, "capacityUnits должен быть целым числом единиц."));
    } else if (rawParams.capacityUnits <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.capacityUnits`, "capacityUnits должен быть больше нуля."));
    } else {
        result.capacityUnits = rawParams.capacityUnits;
    }

    if (rawParams.weight === undefined) {
        issues.push(error("required_field", `${paramsPath}.weight`, "Укажите вес АКБ в кг (weight > 0)."));
    } else if (!isFiniteNumber(rawParams.weight)) {
        issues.push(error("invalid_type", `${paramsPath}.weight`, "weight должен быть числом."));
    } else if (rawParams.weight <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.weight`, "weight должен быть больше нуля."));
    } else {
        result.weight = rawParams.weight;
    }

    if (rawParams.mountOn === undefined) {
        result.mountOn = contract.platforms.slice();
    } else {
        const mountOn = readStringList(rawParams.mountOn, `${paramsPath}.mountOn`, issues);
        if (mountOn !== undefined) {
            for (let index = 0; index < mountOn.length; index += 1) {
                if (!contract.platforms.includes(mountOn[index])) {
                    issues.push(error("unknown_platform", `${paramsPath}.mountOn[${index}]`,
                        `Неизвестная платформа "${mountOn[index]}". Доступны: ${contract.platforms.join(", ")}.`));
                }
            }
            result.mountOn = mountOn;
        }
    }

    return result;
}

function readCaliberParams(rawParams, paramsPath, itemId, contract, readAsset, issues) {
    if (rawParams === undefined) {
        rawParams = {};
    }
    if (!isPlainObject(rawParams)) {
        issues.push(error("invalid_type", paramsPath, "Параметры калибра должны быть объектом."));
        return null;
    }
    addUnknownFields(rawParams, CALIBER_PARAM_KEYS, paramsPath, issues);
    const result = {};

    if (rawParams.piercingN === undefined) {
        issues.push(error("required_field", `${paramsPath}.piercingN`, "Укажите piercingN — целое число целей для бронебойного действия."));
    } else if (!isFiniteNumber(rawParams.piercingN) || !Number.isInteger(rawParams.piercingN)) {
        issues.push(error("invalid_value", `${paramsPath}.piercingN`, "piercingN должен быть целым числом."));
    } else if (rawParams.piercingN < 1) {
        issues.push(error("invalid_value", `${paramsPath}.piercingN`, "piercingN должен быть не меньше 1."));
    } else {
        result.piercingN = rawParams.piercingN;
    }

    if (rawParams.weightPerRound === undefined) {
        issues.push(error("required_field", `${paramsPath}.weightPerRound`, "Укажите вес одного патрона в кг."));
    } else if (!isFiniteNumber(rawParams.weightPerRound)) {
        issues.push(error("invalid_type", `${paramsPath}.weightPerRound`, "weightPerRound должен быть числом."));
    } else if (rawParams.weightPerRound <= 0) {
        issues.push(error("invalid_value", `${paramsPath}.weightPerRound`, "weightPerRound должен быть больше нуля."));
    } else {
        result.weightPerRound = rawParams.weightPerRound;
    }

    const ammoPrefix = rawParams.ammoPrefix === undefined ? itemId : rawParams.ammoPrefix;
    if (typeof ammoPrefix !== "string" || ammoPrefix.trim() === "") {
        issues.push(error("invalid_type", `${paramsPath}.ammoPrefix`, "ammoPrefix должен быть непустой строкой."));
    } else if (!ID_PATTERN.test(ammoPrefix)) {
        issues.push(error("invalid_id", `${paramsPath}.ammoPrefix`,
            "ammoPrefix может содержать A-Za-z0-9 и одиночные разделители . _ -."));
    } else {
        result.ammoPrefix = ammoPrefix;
    }

    // Magazines are separate entities (type "magazine"); a caliber no longer
    // embeds its magazine. Optional settings for generated ammo items:
    const ammoPath = `${paramsPath}.ammo`;
    const ammo = { types: {} };
    const ammoRaw = rawParams.ammo;
    if (ammoRaw !== undefined) {
        if (!isPlainObject(ammoRaw)) {
            issues.push(error("invalid_type", ammoPath, "ammo должен быть объектом настроек патронов калибра."));
        } else {
            addUnknownFields(ammoRaw, AMMO_OPTION_KEYS, ammoPath, issues);
            if (ammoRaw.name !== undefined) {
                ammo.name = readTemplate(ammoRaw.name, `${ammoPath}.name`, issues, ["ammo"]);
            }
            if (ammoRaw.icon !== undefined) {
                ammo.icon = readIconSpec(ammoRaw.icon, `${ammoPath}.icon`, readAsset, issues);
            }
            if (ammoRaw.model !== undefined) {
                ammo.modelSpec = ammoRaw.model === null
                    ? null
                    : readModelSpec(ammoRaw.model, `${ammoPath}.model`, readAsset, issues);
            }
            ammo.price = readPrice(ammoRaw.price, `${ammoPath}.price`, issues);
            ammo.loot = readLoot(ammoRaw.loot, `${ammoPath}.loot`, contract, issues);

            if (ammoRaw.types !== undefined) {
                if (!isPlainObject(ammoRaw.types)) {
                    issues.push(error("invalid_type", `${ammoPath}.types`, "types должен быть объектом { id типа: настройки }."));
                } else {
                    for (const [typeId, overrideRaw] of Object.entries(ammoRaw.types)) {
                        const overridePath = `${ammoPath}.types.${typeId}`;
                        if (!isPlainObject(overrideRaw)) {
                            issues.push(error("invalid_type", overridePath, "Настройки типа патрона должны быть объектом."));
                            continue;
                        }
                        addUnknownFields(overrideRaw, AMMO_OVERRIDE_KEYS, overridePath, issues);
                        const override = {};
                        if (overrideRaw.name !== undefined) {
                            override.name = readLocalized(overrideRaw.name, `${overridePath}.name`, issues, { required: true });
                        }
                        if (overrideRaw.icon !== undefined) {
                            override.icon = readIconSpec(overrideRaw.icon, `${overridePath}.icon`, readAsset, issues);
                        }
                        if (overrideRaw.model !== undefined) {
                            override.modelSpec = overrideRaw.model === null
                                ? null
                                : readModelSpec(overrideRaw.model, `${overridePath}.model`, readAsset, issues);
                        }
                        override.price = readPrice(overrideRaw.price, `${overridePath}.price`, issues);
                        override.loot = readLoot(overrideRaw.loot, `${overridePath}.loot`, contract, issues);
                        ammo.types[typeId] = override;
                    }
                }
            }
        }
    }
    result.ammo = ammo;
    return result;
}

function readAmmoTypeEffects(rawEffects, effectsPath, issues) {
    if (rawEffects === undefined) {
        return undefined;
    }
    if (!isPlainObject(rawEffects)) {
        issues.push(error("invalid_type", effectsPath, "effects должен быть объектом { параметр: значение }."));
        return undefined;
    }
    const result = {};
    for (const [key, value] of Object.entries(rawEffects)) {
        const meta = AMMO_EFFECT_META[key];
        if (meta === undefined) {
            issues.push(error("unknown_ammo_effect", `${effectsPath}.${key}`,
                `Неизвестный параметр эффекта патрона "${key}".`));
            continue;
        }
        const valuePath = `${effectsPath}.${key}`;
        if (meta.kind === "boolean") {
            if (typeof value !== "boolean") {
                issues.push(error("invalid_type", valuePath, `Эффект "${key}" должен быть true или false.`));
                continue;
            }
            result[key] = value;
        } else if (meta.kind === "number") {
            if (!isFiniteNumber(value)) {
                issues.push(error("invalid_type", valuePath, `Эффект "${key}" должен быть числом.`));
                continue;
            }
            if (value < meta.min || value > meta.max) {
                issues.push(error("invalid_value", valuePath,
                    `Эффект "${key}" должен быть в диапазоне ${meta.min}..${meta.max}.`));
                continue;
            }
            if (meta.integer && !Number.isInteger(value)) {
                issues.push(error("invalid_value", valuePath, `Эффект "${key}" должен быть целым числом.`));
                continue;
            }
            result[key] = value;
        } else {
            if (typeof value !== "string") {
                issues.push(error("invalid_type", valuePath, `Эффект "${key}" должен быть строкой.`));
                continue;
            }
            result[key] = value;
        }
    }
    return Object.keys(result).length > 0 ? result : undefined;
}

function readAmmoTypeParams(rawParams, paramsPath, issues) {
    if (rawParams === undefined) {
        rawParams = {};
    }
    if (!isPlainObject(rawParams)) {
        issues.push(error("invalid_type", paramsPath, "Параметры типа патрона должны быть объектом."));
        return null;
    }
    addUnknownFields(rawParams, AMMO_TYPE_PARAM_KEYS, paramsPath, issues);
    const result = {};
    if (rawParams.nameTemplate === undefined) {
        result.nameTemplate = { ...DEFAULT_AMMO_NAME_TEMPLATE };
    } else {
        const template = readTemplate(rawParams.nameTemplate, `${paramsPath}.nameTemplate`, issues, ["caliber"]);
        result.nameTemplate = template ?? { ...DEFAULT_AMMO_NAME_TEMPLATE };
    }
    if (rawParams.extends !== undefined) {
        if (typeof rawParams.extends !== "string" || rawParams.extends.trim() === "") {
            issues.push(error("invalid_type", `${paramsPath}.extends`,
                "extends должен быть непустой строкой (ID типа патрона)."));
        } else {
            result.extends = rawParams.extends;
        }
    }
    const effects = readAmmoTypeEffects(rawParams.effects, `${paramsPath}.effects`, issues);
    if (effects !== undefined) {
        result.effects = effects;
    }
    return result;
}

function validateModReferences(part, sets, issues) {
    const params = part.params;
    const paramsPath = `${part.itemPath}.params`;

    for (const field of MOD_LIST_FIELDS) {
        const list = params[field] || [];
        for (let index = 0; index < list.length; index += 1) {
            const reference = list[index];
            const referencePath = `${paramsPath}.${field}[${index}]`;
            if (reference === part.id) {
                issues.push(error("self_reference", referencePath, "Мод не может ссылаться на себя."));
            } else if (!sets.modIds.has(reference)) {
                issues.push(error("unknown_mod_reference", referencePath,
                    `Мод "${reference}" не найден ни в базе, ни в этом паке.`));
            }
        }
    }

    if (params.platforms !== undefined) {
        for (let index = 0; index < params.platforms.length; index += 1) {
            const value = params.platforms[index];
            if (!sets.contract.platforms.includes(value)) {
                issues.push(error("unknown_platform", `${paramsPath}.platforms[${index}]`,
                    `Неизвестная платформа "${value}". Доступны: ${sets.contract.platforms.join(", ")}.`));
            }
        }
    }

    if (params.compatibleBodies !== undefined) {
        for (let index = 0; index < params.compatibleBodies.length; index += 1) {
            const value = params.compatibleBodies[index];
            if (!sets.bodyIds.has(value)) {
                issues.push(error("unknown_body_reference", `${paramsPath}.compatibleBodies[${index}]`,
                    `Корпус "${value}" не найден среди корпусов базы и пака.`));
            }
        }
    }

    if (params.compatibleCalibers !== undefined) {
        for (let index = 0; index < params.compatibleCalibers.length; index += 1) {
            const value = params.compatibleCalibers[index];
            if (!sets.caliberIds.has(value)) {
                issues.push(error("unknown_caliber_reference", `${paramsPath}.compatibleCalibers[${index}]`,
                    `Калибр "${value}" не найден.`));
            }
        }
    }

    if (!sets.slotTypes.has(params.slotType)) {
        issues.push(error("unknown_slot_type", `${paramsPath}.slotType`,
            `Слот "${params.slotType}" не предусмотрен ни одним корпусом базы или пака.`));
    }

    if (params.caliberId !== undefined) {
        const caliberId = params.caliberId;
        if (!sets.caliberIds.has(caliberId)) {
            issues.push(error("unknown_caliber_reference", `${paramsPath}.caliberId`, `Калибр "${caliberId}" не найден.`));
        } else {
            const compatibleBodies = params.compatibleBodies;
            const supported = sets.bodies.some((body) =>
                body.calibers.includes(caliberId)
                && (compatibleBodies === undefined || compatibleBodies.includes(body.id)));
            if (!supported) {
                issues.push(error("caliber_not_supported_by_compatible_body", `${paramsPath}.caliberId`,
                    `Калибр "${caliberId}" не поддерживается ни одним совместимым корпусом мода.`));
            }
        }
    }
}

function resolveAmmoName(template, caliber, ammoType) {
    const result = {};
    for (const language of LANGUAGES) {
        result[language] = template[language]
            .split("{caliber}").join(caliber.name[language])
            .split("{ammo}").join(ammoType.label[language]);
    }
    return result;
}

function preparePackInternal(input, options) {
    const issues = [];
    const contract = options.contract ?? BASE_CONTRACT;
    const readAsset = typeof options.readAsset === "function" ? options.readAsset : () => null;
    const baseFacts = options.baseFacts ?? null;
    const factList = (key) => (Array.isArray(baseFacts?.[key]) ? baseFacts[key] : []);

    if (!isPlainObject(input)) {
        issues.push(error("invalid_pack", "$", "Корень pack.json должен быть JSON-объектом."));
        return { model: null, issues };
    }
    if (input.schemaVersion !== SCHEMA_VERSION) {
        issues.push(error("unsupported_schema_version", "schemaVersion", `Ожидается schemaVersion = ${SCHEMA_VERSION}.`));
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
    const packPrefixes = readPackPrefixes(rawPack.prefixes, "pack.prefixes", issues);
    const folderList = readFolders(input.folders, "folders", issues);
    const folderSet = new Set(folderList);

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

    const parts = [];
    for (let index = 0; index < rawItems.length; index += 1) {
        const rawItem = rawItems[index];
        const itemPath = `items[${index}]`;
        if (!isPlainObject(rawItem)) {
            issues.push(error("invalid_type", itemPath, "Деталь должна быть JSON-объектом."));
            continue;
        }
        if (typeof rawItem.type !== "string" || rawItem.type.trim() === "") {
            issues.push(error("required_field", `${itemPath}.type`, "Укажите type детали."));
            continue;
        }
        const type = rawItem.type;
        if (!SUPPORTED_TYPES.includes(type)) {
            issues.push(error("unsupported_item_type", `${itemPath}.type`,
                `Тип "${type}" пока не поддерживается. Доступно: ${SUPPORTED_TYPES.join(", ")}.`));
            continue;
        }
        const flags = TYPE_FLAGS[type];
        const allowed = new Set(BASIC_ITEM_KEYS);
        if (flags.desc) allowed.add("desc");
        if (flags.icon) allowed.add("icon");
        if (flags.model) allowed.add("model");
        if (flags.sugar) {
            allowed.add("price");
            allowed.add("loot");
        }
        for (const key of Object.keys(rawItem)) {
            if (allowed.has(key)) {
                continue;
            }
            if (OPTIONAL_ITEM_KEYS.has(key)) {
                issues.push(error("unsupported_field", `${itemPath}.${key}`, `Поле "${key}" не поддерживается для типа "${type}".`));
            } else {
                issues.push(error("unknown_field", `${itemPath}.${key}`, `Неизвестное поле "${key}".`));
            }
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

        let folder;
        if (rawItem.folder !== undefined) {
            const folderPath = `${itemPath}.folder`;
            if (typeof rawItem.folder !== "string") {
                issues.push(error("invalid_type", folderPath,
                    "folder должен быть строкой — путём виртуального каталога из folders."));
            } else {
                const normalizedFolder = readFolderPath(rawItem.folder);
                if (normalizedFolder === null) {
                    issues.push(error("invalid_folder_path", folderPath,
                        "Некорректный путь каталога: сегменты через «/», без пустых сегментов, «.», «..», «\\» и пробелов по краям."));
                } else if (!folderSet.has(normalizedFolder)) {
                    issues.push(error("unknown_folder", folderPath,
                        `Виртуальный каталог "${normalizedFolder}" не указан в folders.`));
                } else {
                    folder = normalizedFolder;
                }
            }
        }

        const name = readLocalized(rawItem.name, `${itemPath}.name`, issues, { required: true });
        let desc;
        if (flags.desc) {
            desc = readLocalized(rawItem.desc, `${itemPath}.desc`, issues, { required: true });
        }

        const paramsPath = `${itemPath}.params`;
        let params;
        switch (type) {
            case "mod":
                params = readModParams(rawItem.params, paramsPath, contract, issues);
                break;
            case "body":
                params = readBodyParams(rawItem.params, paramsPath, contract, issues);
                break;
            case "battery":
                params = readBatteryParams(rawItem.params, paramsPath, contract, issues);
                break;
            case "magazine":
                params = readMagazineParams(rawItem.params, paramsPath, contract, issues);
                break;
            case "caliber":
                params = readCaliberParams(rawItem.params, paramsPath, id, contract, readAsset, issues);
                break;
            case "ammoType":
                params = readAmmoTypeParams(rawItem.params, paramsPath, issues);
                break;
            default:
                params = null;
        }

        const icon = flags.icon ? readIconSpec(rawItem.icon, `${itemPath}.icon`, readAsset, issues) : undefined;
        let modelSpec;
        if (flags.model && rawItem.model !== undefined) {
            modelSpec = rawItem.model === null
                ? null
                : readModelSpec(rawItem.model, `${itemPath}.model`, readAsset, issues);
        }
        const price = flags.sugar ? readPrice(rawItem.price, `${itemPath}.price`, issues) : undefined;
        const loot = flags.sugar ? readLoot(rawItem.loot, `${itemPath}.loot`, contract, issues) : undefined;

        parts.push({
            type,
            id,
            folder: folder ?? null,
            name: name ?? { ru: "", en: "" },
            desc,
            params,
            icon,
            modelSpec,
            price,
            pricePath: `${itemPath}.price`,
            loot,
            itemPath,
        });
    }

    if (hasErrors(issues)) {
        return { model: null, issues };
    }

    const mods = parts.filter((part) => part.type === "mod");
    const bodyParts = parts.filter((part) => part.type === "body");
    const batteries = parts.filter((part) => part.type === "battery");
    const magazineParts = parts.filter((part) => part.type === "magazine");
    const caliberParts = parts.filter((part) => part.type === "caliber");
    const ammoTypeParts = parts.filter((part) => part.type === "ammoType");

    // ===================== entity IDs and cross-references =====================
    const baseEntityIds = new Set([...contract.entityIds, ...factList("entityIds")]);
    const seenEntityIds = new Map();
    for (const part of parts) {
        if (part.type === "battery") {
            continue;
        }
        const path = `${part.itemPath}.id`;
        if (baseEntityIds.has(part.id)) {
            issues.push(error("entity_id_collision", path, `ID "${part.id}" уже используется сущностью базового мода.`));
        }
        if (seenEntityIds.has(part.id)) {
            issues.push(error("duplicate_entity_id", path,
                `ID "${part.id}" уже используется деталью items[${seenEntityIds.get(part.id).index}] этого пака.`));
        } else {
            seenEntityIds.set(part.id, { type: part.type, index: parts.indexOf(part) });
        }
    }

    const finalBodies = [
        ...contract.bodies.map((body) => ({
            id: body.id,
            platform: body.platform,
            calibers: body.calibers,
            source: "base",
        })),
        ...bodyParts.map((part) => ({
            id: part.id,
            platform: part.params.platform,
            calibers: part.params.calibers,
            source: "pack",
            part,
        })),
    ];
    const finalCalibers = [
        ...contract.calibers.map((id) => {
            const info = contract.caliberInfo[id];
            return {
                id,
                name: info.name,
                ammoPrefix: info.ammoPrefix,
                weightPerRound: info.weightPerRound,
                source: "base",
            };
        }),
        ...caliberParts.map((part) => ({
            id: part.id,
            name: part.name,
            ammoPrefix: part.params.ammoPrefix,
            weightPerRound: part.params.weightPerRound,
            source: "pack",
            part,
        })),
    ];
    const finalAmmoTypes = [
        ...contract.ammoTypes.map((id) => {
            const info = contract.ammoTypeInfo[id];
            return { id, label: info.label, source: "base" };
        }),
        ...ammoTypeParts.map((part) => ({
            id: part.id,
            label: part.name,
            source: "pack",
            part,
        })),
    ];

    const sets = {
        contract,
        modIds: new Set([...contract.mods, ...mods.map((part) => part.id)]),
        bodyIds: new Set(finalBodies.map((body) => body.id)),
        caliberIds: new Set(finalCalibers.map((caliber) => caliber.id)),
        ammoTypeIds: new Set(finalAmmoTypes.map((type) => type.id)),
        bodies: finalBodies,
        slotTypes: new Set(contract.slotTypes),
    };

    // Ammo type inheritance: extends must reference a base or pack ammo type,
    // must not point to itself and must not form a cycle inside the pack.
    const packAmmoTypeById = new Map(ammoTypeParts.map((part) => [part.id, part]));
    for (const part of ammoTypeParts) {
        const parent = part.params.extends;
        if (parent === undefined) {
            continue;
        }
        const extendsPath = `${part.itemPath}.params.extends`;
        if (parent === part.id) {
            issues.push(error("invalid_value", extendsPath, "Тип патрона не может наследовать сам себя."));
            continue;
        }
        if (!sets.ammoTypeIds.has(parent)) {
            issues.push(error("unknown_ammo_type_reference", extendsPath,
                `Тип патрона "${parent}" не найден ни в базе, ни в этом паке.`));
            continue;
        }
        const seen = new Set([part.id]);
        let current = parent;
        let cycle = false;
        while (current !== undefined) {
            if (seen.has(current)) {
                cycle = true;
                break;
            }
            seen.add(current);
            current = packAmmoTypeById.get(current)?.params.extends;
        }
        if (cycle) {
            issues.push(error("extends_cycle", extendsPath,
                "Наследование эффектов патрона образует цикл."));
        }
    }

    // Magazines are separate entities: every magazine references an existing
    // caliber, and every caliber needs at least one magazine (base or pack).
    for (const part of magazineParts) {
        if (!sets.caliberIds.has(part.params.caliberId)) {
            issues.push(error("unknown_caliber_reference", `${part.itemPath}.params.caliberId`,
                `Калибр "${part.params.caliberId}" не найден среди калибров базы и пака.`));
        }
    }
    const magazinesByCaliber = new Map();
    for (const part of magazineParts) {
        const list = magazinesByCaliber.get(part.params.caliberId) ?? [];
        list.push(part);
        magazinesByCaliber.set(part.params.caliberId, list);
    }
    const baseMagazinesByCaliber = new Map();
    for (const id of contract.magazines ?? []) {
        const info = contract.magazineInfo?.[id];
        if (info) {
            const list = baseMagazinesByCaliber.get(info.caliberId) ?? [];
            list.push({ id, ...info });
            baseMagazinesByCaliber.set(info.caliberId, list);
        }
    }
    // Every caliber needs at least one magazine in the resulting content set
    // (base + pack). The base snapshot already covers base calibers; the check
    // only reports pack calibers that the pack did not give a magazine.
    for (const caliber of finalCalibers) {
        if (caliber.source !== "pack") {
            const hasBaseMagazine = (baseMagazinesByCaliber.get(caliber.id)?.length ?? 0) > 0
                || factList("magazineIds").some((id) => {
                    const info = contract.magazineInfo?.[id];
                    return info !== undefined && info.caliberId === caliber.id;
                });
            if (!hasBaseMagazine) {
                issues.push(error("caliber_has_no_magazine", "items",
                    `У калибра "${caliber.id}" нет ни одного магазина в базе: добавьте магазин (тип "magazine").`));
            }
            continue;
        }
        const hasBaseMagazine = (baseMagazinesByCaliber.get(caliber.id)?.length ?? 0) > 0;
        const hasPackMagazine = (magazinesByCaliber.get(caliber.id)?.length ?? 0) > 0;
        if (!hasBaseMagazine && !hasPackMagazine) {
            issues.push(error("caliber_has_no_magazine", `${caliber.part.itemPath}.params`,
                `У калибра "${caliber.id}" нет ни одного магазина: добавьте магазин (тип "magazine") для этого калибра.`));
        }
    }
    for (const part of bodyParts) {
        for (const [slotType, count] of Object.entries(part.params.slots)) {
            if (count > 0) {
                sets.slotTypes.add(slotType);
            }
        }
    }

    for (const part of bodyParts) {
        for (let index = 0; index < part.params.calibers.length; index += 1) {
            const caliberId = part.params.calibers[index];
            if (!sets.caliberIds.has(caliberId)) {
                issues.push(error("unknown_caliber_reference", `${part.itemPath}.params.calibers[${index}]`,
                    `Калибр "${caliberId}" не найден среди калибров базы и пака.`));
            }
        }
    }
    for (const part of caliberParts) {
        const supported = finalBodies.some((body) => body.calibers.includes(part.id));
        if (!supported) {
            issues.push(error("caliber_not_supported_by_body", `${part.itemPath}.params`,
                `Калибр "${part.id}" не поддерживается ни одним корпусом базы или пака.`));
        }
        for (const [typeId] of Object.entries(part.params.ammo.types)) {
            if (!sets.ammoTypeIds.has(typeId)) {
                issues.push(error("unknown_ammo_type", `${part.itemPath}.params.ammo.types.${typeId}`,
                    `Тип патрона "${typeId}" не найден среди типов базы и пака.`));
            }
        }
    }
    for (const part of mods) {
        validateModReferences(part, sets, issues);
    }

    // ===================== physical items =====================
    const physicalItems = [];
    const physicalById = new Map();
    const baseItemTypes = new Set([...contract.itemTypes, ...factList("itemTypes")]);
    const baseIcons = new Set([...contract.icons, ...factList("icons")]);

    function addPhysical(item) {
        if (!ID_PATTERN.test(item.id)) {
            issues.push(error("invalid_id", item.idPath ?? "$", `Некорректный id предмета "${item.id}".`));
            return;
        }
        if (physicalById.has(item.id)) {
            issues.push(error("duplicate_item_id", item.idPath ?? "$",
                `ID предмета "${item.id}" уже используется в этом паке.`));
            return;
        }
        const fullType = `${contract.baseModId}.${item.id}`;
        if (baseItemTypes.has(fullType)) {
            issues.push(error("item_type_collision", item.idPath ?? "$",
                `Тип предмета "${fullType}" уже существует в базовом моде.`));
            return;
        }
        physicalById.set(item.id, item);
        physicalItems.push(item);
    }

    const claimedCapacities = new Set([
        ...Object.values(contract.batteryCapacities),
        ...factList("capacities").filter((value) => typeof value === "number"),
    ]);
    for (const part of parts) {
        const params = part.params;
        if (part.type === "mod") {
            addPhysical({
                id: part.id,
                kind: "mod",
                name: part.name,
                icon: instantiateIcon(part.icon, part.id),
                modelSpec: part.modelSpec,
                weight: params.weight,
                price: part.price,
                pricePath: part.pricePath,
                loot: part.loot,
                category: params.slotType === "mod" ? "mod" : "attachment",
                idPath: `${part.itemPath}.id`,
            });
        } else if (part.type === "body") {
            addPhysical({
                id: part.id,
                kind: "body",
                name: part.name,
                icon: instantiateIcon(part.icon, part.id),
                modelSpec: part.modelSpec,
                weight: params.weight,
                price: part.price,
                pricePath: part.pricePath,
                loot: part.loot,
                category: "body",
                platform: params.platform,
                idPath: `${part.itemPath}.id`,
            });
        } else if (part.type === "battery") {
            const capacityCenti = params.capacityUnits * 100;
            if (claimedCapacities.has(capacityCenti)) {
                issues.push(error("battery_capacity_collision", `${part.itemPath}.params.capacityUnits`,
                    `Ёмкость ${params.capacityUnits} ед. уже занята другим аккумулятором (база или этот пак).`));
            } else {
                claimedCapacities.add(capacityCenti);
            }
            addPhysical({
                id: part.id,
                kind: "battery",
                name: part.name,
                icon: instantiateIcon(part.icon, part.id),
                modelSpec: part.modelSpec,
                weight: params.weight,
                price: part.price,
                pricePath: part.pricePath,
                loot: part.loot,
                category: "battery",
                capacityCenti,
                mountOnPlatforms: params.mountOn,
                idPath: `${part.itemPath}.id`,
            });
        }
    }

    function platformsForCaliber(caliberId) {
        const platforms = new Set();
        for (const body of finalBodies) {
            if (body.calibers.includes(caliberId)) {
                platforms.add(body.platform);
            }
        }
        return contract.platforms.filter((platform) => platforms.has(platform));
    }

    // Magazines are their own detail type since the magazine/caliber split;
    // the old nested `caliber.params.magazine` is rejected by the schema.
    for (const part of magazineParts) {
        addPhysical({
            id: part.id,
            kind: "magazine",
            name: part.name,
            icon: instantiateIcon(part.icon, part.id),
            modelSpec: part.modelSpec,
            weight: part.params.weight,
            price: part.price,
            pricePath: part.pricePath,
            loot: part.loot,
            category: "magazine",
            caliberId: part.params.caliberId,
            capacity: part.params.capacity,
            baseWeight: part.params.weight,
            mountOnPlatforms: part.params.mountOn ?? platformsForCaliber(part.params.caliberId),
            idPath: `${part.itemPath}.id`,
        });
    }

    for (const caliber of finalCalibers) {
        for (const ammoType of finalAmmoTypes) {
            if (caliber.source === "base" && ammoType.source === "base") {
                continue;
            }
            const caliberPart = caliber.part;
            const ammoTypePart = ammoType.part;
            const override = caliberPart?.params.ammo.types[ammoType.id];
            const overridePath = caliberPart === undefined
                ? undefined
                : `${caliberPart.itemPath}.params.ammo.types.${ammoType.id}`;

            let template;
            if (override?.name !== undefined) {
                template = override.name;
            } else if (caliberPart?.params.ammo.name !== undefined) {
                template = caliberPart.params.ammo.name;
            } else if (ammoTypePart?.params.nameTemplate !== undefined) {
                template = ammoTypePart.params.nameTemplate;
            } else {
                template = DEFAULT_AMMO_NAME_TEMPLATE;
            }
            const name = resolveAmmoName(template, caliber, ammoType);

            let iconSpec;
            if (override?.icon !== undefined) {
                iconSpec = override.icon;
            } else if (ammoTypePart !== undefined) {
                iconSpec = ammoTypePart.icon;
            } else if (caliberPart?.params.ammo.icon !== undefined) {
                iconSpec = caliberPart.params.ammo.icon;
            } else {
                iconSpec = { kind: "placeholder" };
            }

            let modelSpec;
            if (override !== undefined && override.modelSpec !== undefined) {
                modelSpec = override.modelSpec;
            } else if (ammoTypePart !== undefined && ammoTypePart.modelSpec !== undefined) {
                modelSpec = ammoTypePart.modelSpec;
            } else if (caliberPart?.params.ammo.modelSpec !== undefined) {
                modelSpec = caliberPart.params.ammo.modelSpec;
            }

            let price;
            let pricePath;
            if (override?.price !== undefined) {
                price = override.price;
                pricePath = `${overridePath}.price`;
            } else if (ammoTypePart?.price !== undefined) {
                price = ammoTypePart.price;
                pricePath = ammoTypePart.pricePath;
            } else if (caliberPart?.params.ammo.price !== undefined) {
                price = caliberPart.params.ammo.price;
                pricePath = `${caliberPart.itemPath}.params.ammo.price`;
            }

            let loot;
            if (override?.loot !== undefined) {
                loot = override.loot;
            } else {
                const combined = [
                    ...(ammoTypePart?.loot ?? []),
                    ...(caliberPart?.params.ammo.loot ?? []),
                ];
                loot = combined.length > 0 ? combined : undefined;
            }

            const ammoId = `IgstrelAmmo${caliber.ammoPrefix}${ammoType.id}`;
            addPhysical({
                id: ammoId,
                kind: "ammo",
                name,
                icon: instantiateIcon(iconSpec, ammoId),
                modelSpec,
                weight: caliber.weightPerRound,
                price,
                pricePath,
                loot,
                category: "ammo",
                caliberId: caliber.id,
                ammoTypeId: ammoType.id,
                idPath: caliberPart !== undefined
                    ? `${caliberPart.itemPath}.params.ammoPrefix`
                    : `${ammoTypePart.itemPath}.id`,
            });
        }
    }

    // ===================== catalog / icon reuse =====================
    const baseCatalog = new Set([...contract.catalogItemTypes, ...factList("catalogItemTypes")]);
    const seenCatalog = new Set();
    for (const item of physicalItems) {
        if (item.price === undefined) {
            continue;
        }
        const fullType = `${contract.baseModId}.${item.id}`;
        if (baseCatalog.has(fullType) || seenCatalog.has(fullType)) {
            issues.push(error("catalog_item_collision", item.pricePath ?? item.idPath,
                `Предмет "${fullType}" уже есть в каталоге экономики.`));
        } else {
            seenCatalog.add(fullType);
        }
    }

    const generatedIconNames = new Set(
        physicalItems.filter((item) => item.icon.kind !== "reuse").map((item) => item.id),
    );
    const reportedReusePaths = new Set();
    for (const item of physicalItems) {
        if (item.icon.kind !== "reuse") {
            continue;
        }
        const reuseName = item.icon.name;
        if (baseIcons.has(reuseName) || generatedIconNames.has(reuseName)) {
            continue;
        }
        const path = `${item.icon.path ?? "icon"}.reuse`;
        if (reportedReusePaths.has(path)) {
            continue;
        }
        reportedReusePaths.add(path);
        issues.push(error("unknown_reuse_icon", path,
            `Иконка "${reuseName}" не найдена ни в базе, ни среди генерируемых иконок пака.`));
    }

    const baseModels = new Set([...BASE_GAME_MODELS, ...factList("models")]);
    const modelBlocks = resolveItemModels(physicalItems, packId, baseModels, issues);

    if (hasErrors(issues)) {
        return { model: null, issues };
    }

    return {
        model: {
            schemaVersion: SCHEMA_VERSION,
            pack: {
                id: packId,
                name: packName,
                description: packDescription ?? null,
                author,
                version,
                prefixes: packPrefixes,
            },
            folders: folderList,
            parts,
            physicalItems,
            modelBlocks,
        },
        issues,
    };
}

/**
 * Validate pack.json and build the normalized model for emitters.
 * @param {unknown} input parsed pack.json
 * @param {{readAsset?: (path: string) => Uint8Array | null, contract?: typeof BASE_CONTRACT}} [options]
 * @returns {{model: object | null, issues: Array<{severity:string,code:string,path:string,message:string}>}}
 */
export function preparePack(input, options = {}) {
    return preparePackInternal(input, options);
}

export function validatePack(input, options = {}) {
    return preparePack(input, options).issues;
}
