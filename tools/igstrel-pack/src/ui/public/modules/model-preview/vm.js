/**
 * ViewModel вкладки «Модель» (без DOM).
 *
 * Чистая логика: выбор источника (game/base/pack), модели и слота, режим сцены
 * (оружие / персонаж / оба), пол, поза, кость удержания, диагностика и
 * вычисление матриц сцены. Редактирование scale/attachment идёт через общий
 * `modules/model-editor/vm.js`; VM отдаёт изменения через `onModelEdit`, а
 * запись в сессии (packSession/baseSession) делает интеграция в app.js.
 */

import {
    createModelEditorVM,
    normalizeAttachmentMapPreserveUnknown,
} from "../model-editor/vm.js";
import {
    attachmentMatrixRow,
    composeAttachmentChain,
    findAttachment,
    identity4,
    mirrorXMatrix,
    mulMat4,
    scalingMatrix,
    transformPoint,
} from "./transform.js";

export const SCENE_MODES = Object.freeze([
    { id: "weapon", label: "Оружие" },
    { id: "character", label: "Персонаж" },
    { id: "both", label: "Оба" },
    { id: "back", label: "Оружие на спине" },
]);

/** Запасной список back/holster-лок из models_characters.txt (если персонаж ещё не загружен). */
export const FALLBACK_BACK_ATTACHMENTS = Object.freeze([
    "rifle_back", "rifle_back_bag",
    "holster_right", "holster_left", "ShoulderHolster", "AnkleHolster",
    "shovel_back", "shovel_back_bag",
    "big_w_back", "big_w_back_bag",
    "blade_back", "big_blade_back_bag",
    "racket_back", "racket_back_bag",
    "fryingpan_back", "fryingpan_back_bag",
    "saucepan_back", "saucepan_back_bag",
    "crowbar_back", "axe_back", "meatcleaver_in_back", "knife_in_back",
    "back_guitar", "back_guitar_acoustic", "back", "knife_belt_back",
]);

export const DEFAULT_BACK_LOCATION = "rifle_back";

/**
 * Точки на спине/в кобурах по типу оружия (`AttachmentType` из скриптов PZ;
 * соответствие слотам — `ISHotbarAttachDefinition.lua`). Порядок точек —
 * приоритетный для выпадающего списка.
 */
export const WEAPON_BACK_LOCATIONS = Object.freeze({
    Holster: Object.freeze(["holster_right", "holster_left", "ShoulderHolster"]),
    HolsterSmall: Object.freeze(["holster_right", "holster_left", "ShoulderHolster", "AnkleHolster"]),
    Rifle: Object.freeze(["rifle_back"]),
    BigWeapon: Object.freeze(["big_w_back", "axe_back"]),
    BigBlade: Object.freeze(["blade_back", "crowbar_back"]),
    Sword: Object.freeze(["blade_back"]),
    Shovel: Object.freeze(["shovel_back"]),
    Racket: Object.freeze(["racket_back"]),
    Pan: Object.freeze(["fryingpan_back"]),
    Saucepan: Object.freeze(["saucepan_back"]),
    Guitar: Object.freeze(["back_guitar"]),
    GuitarAcoustic: Object.freeze(["back_guitar_acoustic"]),
    Knife: Object.freeze(["knife_in_back"]),
    NotKnife: Object.freeze(["knife_in_back"]),
    MeatCleaver: Object.freeze(["meatcleaver_in_back"]),
});

/** Замена локации при включённом «С сумкой» (PZ `BackReplacement`). */
const WEAPON_BAG_LOCATIONS = Object.freeze({
    blade_back: "big_blade_back_bag",
});

/** Типы оружия, для которых в PZ нет варианта «с сумкой». */
const NO_BAG_TYPES = new Set(["Holster", "HolsterSmall", "Guitar", "GuitarAcoustic"]);

/** Приводит `AttachmentType` из скрипта к каноническому имени (регистр не важен). */
export function normalizeWeaponAttachmentType(value) {
    if (typeof value !== "string") return null;
    const raw = value.trim();
    if (raw === "") return null;
    const lower = raw.toLowerCase();
    if (lower === "back") return "Back";
    for (const key of Object.keys(WEAPON_BACK_LOCATIONS)) {
        if (key.toLowerCase() === lower) return key;
    }
    return raw;
}

/** AttachmentType оружия по скрипту предмета (или null, если это не оружие). */
export function weaponAttachmentTypeFromScript(script) {
    if (!isPlainObject(script)) return null;
    const direct = script.AttachmentType;
    if (typeof direct === "string" && direct.trim() !== "") {
        return normalizeWeaponAttachmentType(direct);
    }
    if (script.IsAimedFirearm === true) {
        return script.TwoHandWeapon === true || script.RequiresEquippedBothHands === true
            ? "Rifle"
            : "Holster";
    }
    if (script.SwingAnim === "Handgun") return "Holster";
    if (script.SwingAnim === "Rifle") return "Rifle";
    return null;
}

/** Имя локации «с сумкой» для базовой точки (null — варианта нет). */
function bagLocationName(location, attachmentType = null) {
    const name = String(location ?? "");
    if (name === "") return null;
    if (/_bag$/i.test(name)) return name;
    const type = normalizeWeaponAttachmentType(attachmentType);
    if (type && NO_BAG_TYPES.has(type)) return null;
    if (type && Object.prototype.hasOwnProperty.call(WEAPON_BAG_LOCATIONS, name.toLowerCase())) {
        return WEAPON_BAG_LOCATIONS[name.toLowerCase()];
    }
    return `${name}_bag`;
}

/** Имя attachment'а персонажа относится к спине/кобуре (back/holster). */
export function isBackAttachmentName(name) {
    if (typeof name !== "string" || name === "") return false;
    return /holster/i.test(name) || /(?:^|_)back(?:$|_)/i.test(name);
}

function characterAttachmentNames(characterData) {
    if (isPlainObject(characterData?.attachments) && Object.keys(characterData.attachments).length > 0) {
        return Object.keys(characterData.attachments);
    }
    return [...FALLBACK_BACK_ATTACHMENTS];
}

function backAttachmentNames(characterData) {
    return characterAttachmentNames(characterData).filter(isBackAttachmentName);
}

/**
 * Допустимые точки для типа оружия. Для известного типа — фиксированный
 * набор из PZ (все точки списка, даже если у персонажа их нет — тогда сцена
 * покажет предупреждение); для `Back` — все back-точки без кобур; для
 * неизвестного типа/не-оружия — универсальный список.
 */
function allowedBackNames(attachmentType, characterData) {
    const type = normalizeWeaponAttachmentType(attachmentType);
    const names = backAttachmentNames(characterData);
    const lowerMap = new Map(names.map((name) => [name.toLowerCase(), name]));
    if (type && WEAPON_BACK_LOCATIONS[type]) {
        const ids = [];
        for (const wanted of WEAPON_BACK_LOCATIONS[type]) {
            const actual = lowerMap.get(wanted.toLowerCase()) ?? wanted;
            if (!ids.some((id) => id.toLowerCase() === actual.toLowerCase())) ids.push(actual);
        }
        return ids;
    }
    if (type === "Back") {
        return names.filter((name) => !/holster/i.test(name));
    }
    return names;
}

/**
 * Список back/holster-лок из models_characters.txt.
 * `_bag`-варианты, у которых есть базовое имя, скрыты в переключателе «С сумкой».
 * При `{ attachmentType }` список фильтруется под вид оружия: пистолет —
 * кобуры, винтовка — `rifle_back`, топор — `big_w_back`/`axe_back` и т.д.
 * @param {object|null} characterData
 * @param {{attachmentType?: string|null}} [options]
 * @returns {{id: string, label: string, hasBag: boolean}[]}
 */
export function listBackLocations(characterData = null, { attachmentType = null } = {}) {
    const type = normalizeWeaponAttachmentType(attachmentType);
    const names = backAttachmentNames(characterData);
    const lowerSet = new Set(names.map((name) => name.toLowerCase()));
    if (type && WEAPON_BACK_LOCATIONS[type]) {
        return allowedBackNames(type, characterData).map((name) => {
            const bag = bagLocationName(name, type);
            const hasBag = Boolean(bag && bag !== name && lowerSet.has(bag.toLowerCase()));
            return {
                id: name,
                label: hasBag ? `${name} (+ с сумкой)` : name,
                hasBag,
            };
        });
    }
    const priority = (name) => {
        if (name === DEFAULT_BACK_LOCATION) return 0;
        if (/^rifle_back/i.test(name)) return 1;
        if (/holster/i.test(name)) return 2;
        return 3;
    };
    const sourceNames = type === "Back" ? allowedBackNames(type, characterData) : names;
    const sorted = [...new Set(sourceNames)].sort((a, b) => priority(a) - priority(b) || a.localeCompare(b));
    const result = [];
    for (const name of sorted) {
        const isBag = /_bag$/i.test(name);
        if (isBag && lowerSet.has(name.slice(0, -4).toLowerCase())) continue;
        const hasBag = isBag ? false : lowerSet.has(`${name}_bag`.toLowerCase());
        result.push({
            id: name,
            label: hasBag ? `${name} (+ с сумкой)` : name,
            hasBag,
        });
    }
    return result;
}

/** Есть ли у локации вариант «с сумкой» (`<loc>_bag` или замена из PZ). */
export function hasBagVariant(location, characterData = null, { attachmentType = null } = {}) {
    const name = String(location ?? "");
    if (/_bag$/i.test(name)) return true;
    const bag = bagLocationName(name, attachmentType);
    if (!bag || bag === name) return false;
    const names = backAttachmentNames(characterData).map((entry) => entry.toLowerCase());
    return names.includes(bag.toLowerCase());
}

/**
 * Итоговое имя локации с учётом переключателя «С сумкой»
 * (`rifle_back` + bag → `rifle_back_bag`; для Sword/BigBlade `blade_back` +
 * bag → `big_blade_back_bag`; если варианта нет — исходное имя). При
 * `{ attachmentType }` локация, недопустимая для этого типа оружия, заменяется
 * на первую допустимую (например, `holster_right` для Rifle → `rifle_back`).
 */
export function resolveBackLocation(location, withBag = false, characterData = null, { attachmentType = null } = {}) {
    const type = normalizeWeaponAttachmentType(attachmentType);
    const names = backAttachmentNames(characterData);
    const rawInput = typeof location === "string" && location.trim() !== "" ? location.trim() : "";
    if (type) {
        const allowed = allowedBackNames(type, characterData);
        const lowerMap = new Map(names.map((entry) => [entry.toLowerCase(), entry]));
        const allowedLower = new Set(allowed.map((entry) => entry.toLowerCase()));
        const actualName = (name) => lowerMap.get(String(name).toLowerCase()) ?? String(name);
        const defaultLocation = () => {
            if (WEAPON_BACK_LOCATIONS[type] && allowed.length > 0) return allowed[0];
            return rawInput !== "" ? rawInput : DEFAULT_BACK_LOCATION;
        };
        let candidate = rawInput === "" ? defaultLocation() : rawInput;
        if (/_bag$/i.test(candidate)) {
            const baseForBag = allowed.find((base) => {
                const bag = bagLocationName(base, type);
                return bag && bag.toLowerCase() === candidate.toLowerCase();
            });
            if (baseForBag) candidate = baseForBag;
        }
        if (!allowedLower.has(candidate.toLowerCase())) candidate = defaultLocation();
        if (type === "Back" && !allowedLower.has(candidate.toLowerCase())) {
            candidate = allowed[0] ?? DEFAULT_BACK_LOCATION;
        }
        const canonical = actualName(candidate);
        if (!withBag) return canonical;
        const bag = bagLocationName(canonical, type);
        if (!bag || bag === canonical) return canonical;
        const bagActual = names.find((entry) => entry.toLowerCase() === bag.toLowerCase());
        return bagActual ?? canonical;
    }
    const raw = rawInput === "" ? DEFAULT_BACK_LOCATION : rawInput;
    const lower = new Set(names.map((entry) => entry.toLowerCase()));
    if (/_bag$/i.test(raw)) {
        if (withBag) return raw;
        // Осиротевший `_bag` (без базовой локации, напр. big_blade_back_bag) остаётся собой.
        const base = raw.slice(0, -4);
        return lower.has(base.toLowerCase()) ? base : raw;
    }
    if (!withBag) return raw;
    const bagName = `${raw}_bag`;
    return names.find((entry) => entry.toLowerCase() === bagName.toLowerCase()) ?? raw;
}

export const MODEL_SOURCES = Object.freeze([
    { id: "pack", label: "Пак" },
    { id: "base", label: "База" },
    { id: "game", label: "Игра" },
]);

export const BONE_OPTIONS = Object.freeze(["Bip01_Prop1", "Bip01_Prop2"]);

export const GAME_REFERENCE_MODELS = Object.freeze([
    { id: "AssaultRifle", label: "AssaultRifle (M16_Rifle)", attachmentType: "Rifle" },
    { id: "Handgun03", label: "Handgun03 (M9_Pistol)", attachmentType: "Holster" },
    { id: "AssaultRifle_NoMag", label: "AssaultRifle_NoMag", attachmentType: "Rifle" },
    { id: "Shotgun", label: "Shotgun", attachmentType: "Rifle" },
]);

export const MARKER_NAMES = Object.freeze(["muzzle", "scope", "world", "Bip01_Prop1", "Bip01_Prop2"]);

export const V_FLIP_MODES = Object.freeze(["auto", "flip", "normal"]);

export const DEFAULT_FLAGS = Object.freeze({
    grid: true,
    axes: true,
    bbox: true,
    wireframe: false,
    markers: true,
    vFlip: "auto",
});

/**
 * Нужно ли переворачивать V-координату текстуры.
 * - `auto`: flip для новых FBX (base/pack, `format === "fbx"`), обычный V для `.x` игры;
 * - `flip` / `normal`: принудительно для любого формата.
 * @param {string} vFlip
 * @param {string|null|undefined} format
 * @returns {boolean}
 */
export function resolveFlipY(vFlip = "auto", format = "x") {
    if (vFlip === "flip") return true;
    if (vFlip === "normal") return false;
    return String(format ?? "").toLowerCase() === "fbx";
}

function trimDecimal(value, decimals) {
    if (Object.is(value, -0)) value = 0;
    let text = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
    if (text.includes(".")) text = text.replace(/\.?0+$/, "");
    if (text === "-0" || text === "") text = "0";
    return text;
}

function decimalsOfNumber(value) {
    if (!Number.isFinite(value)) return 0;
    const text = String(value);
    const [mantissa, expPart] = text.toLowerCase().split("e");
    const frac = (mantissa.split(".")[1] ?? "").length;
    const exp = expPart === undefined ? 0 : Number(expPart);
    return Math.max(0, frac - exp);
}

/**
 * Шаг числового поля по колесу мыши: ±1 к последней видимой цифре
 * (`0.0041` → `0.0042`, `90` → `91`). Пустое/нечисловое поле стартует с
 * `0 + fallbackStep` (для пустого поля — шаг поля). Возвращает строку для input.value.
 * @param {string} text
 * @param {number} direction +1 — вверх (увеличить), -1 — вниз
 * @param {number} [fallbackStep]
 * @returns {string}
 */
export function stepNumberText(text, direction, fallbackStep = 1) {
    const dir = Math.sign(Number(direction) || 0);
    const raw = text === null || text === undefined ? "" : String(text).trim();
    if (dir === 0) return raw;
    const fallback = Number(fallbackStep) > 0 ? Number(fallbackStep) : 1;
    const value = raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(value)) {
        return trimDecimal(dir * fallback, Math.min(decimalsOfNumber(fallback), 20));
    }
    let decimals;
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
        const [mantissa, expPart] = raw.toLowerCase().split("e");
        const frac = (mantissa.split(".")[1] ?? "").length;
        const exp = expPart === undefined ? 0 : Number(expPart);
        decimals = Math.max(0, frac - exp);
    } else {
        decimals = 0;
    }
    const capped = Math.min(decimals, 20);
    const factor = 10 ** capped;
    const stepped = (Math.round(value * factor) + dir) / factor;
    return trimDecimal(stepped, capped);
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteOr(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function modelLabel(model) {
    if (!isPlainObject(model)) return "—";
    if (typeof model.reuse === "string" && model.reuse !== "") return `reuse: ${model.reuse}`;
    if (typeof model.file === "string" && model.file !== "") return `file: ${model.file.split("/").pop()}`;
    return typeof model.target === "string" ? model.target : "—";
}

/** Список элементов пака, у которых задана 3D-модель. */
export function collectPackModels(pack) {
    const items = Array.isArray(pack?.items) ? pack.items : [];
    const result = [];
    for (const item of items) {
        if (!isPlainObject(item) || !isPlainObject(item.model)) continue;
        if (typeof item.id !== "string" || item.id === "") continue;
        if (typeof item.model.file !== "string" && typeof item.model.reuse !== "string") continue;
        result.push({
            id: item.id,
            label: `${item.id} — ${modelLabel(item.model)}`,
            item,
            model: item.model,
        });
    }
    return result;
}

/** Слот base-редактора: static/world (поддерживает и legacy-плоский model). */
export function getBaseSlot(entry, slot) {
    const model = entry?.model;
    if (!isPlainObject(model)) return null;
    if (isPlainObject(model.static) || isPlainObject(model.world)) {
        return isPlainObject(model[slot]) ? model[slot] : null;
    }
    const target = model.target === "static" || model.target === "world" ? model.target : "both";
    return target === "both" || target === slot ? model : null;
}

export function baseAvailableSlots(entry) {
    return ["static", "world"].filter((slot) => getBaseSlot(entry, slot) !== null);
}

/** Список сущностей базы, у которых включена 3D-модель. */
export function collectBaseModels(base) {
    const items = isPlainObject(base?.physicalItems) ? base.physicalItems : {};
    const result = [];
    for (const [key, entry] of Object.entries(items)) {
        if (!isPlainObject(entry) || !isPlainObject(entry.model)) continue;
        const slots = baseAvailableSlots(entry);
        if (slots.length === 0) continue;
        const slotLabels = slots.map((slot) => `${slot}: ${modelLabel(getBaseSlot(entry, slot))}`).join(", ");
        const title = entry.name?.ru || entry.name?.en || entry.scriptName || key;
        result.push({
            id: key,
            label: `${title} (${key}) — ${slotLabels}`,
            entry,
            model: entry.model,
            slots,
        });
    }
    return result;
}

export function packAvailableSlots(model) {
    if (!isPlainObject(model)) return [];
    if (model.target === "static") return ["static"];
    if (model.target === "world") return ["world"];
    return ["static", "world"];
}

export function listModelOptions(source, context = {}) {
    if (source === "pack") {
        return collectPackModels(context.pack).map((entry) => ({
            id: entry.id,
            label: entry.label,
            editable: typeof entry.model.file === "string" && entry.model.file !== "",
            slots: packAvailableSlots(entry.model),
        }));
    }
    if (source === "base") {
        return collectBaseModels(context.base).map((entry) => ({
            id: entry.id,
            label: entry.label,
            editable: true,
            slots: entry.slots,
        }));
    }
    if (source === "game") {
        const list = Array.isArray(context.gameModels) && context.gameModels.length > 0
            ? context.gameModels
            : GAME_REFERENCE_MODELS;
        return list.map((entry) => ({
            id: entry.id,
            label: entry.label ?? entry.id,
            editable: false,
            slots: ["static", "world"],
        }));
    }
    return [];
}

/**
 * Определяет цель для /api/model3d по текущему выбору.
 * Возвращает null, если выбор неполный.
 */
export function resolveRequest(state, context = {}) {
    if (!state || typeof state.selectionId !== "string" || state.selectionId === "") return null;
    if (state.source === "pack") {
        const items = collectPackModels(context.pack);
        const entry = items.find((item) => item.id === state.selectionId);
        if (!entry) return null;
        return {
            source: "pack",
            id: entry.item.id,
            kind: "pack-item",
            key: entry.item.id,
            editable: typeof entry.model.file === "string" && entry.model.file !== "",
            editDisabledReason: typeof entry.model.file === "string" && entry.model.file !== ""
                ? null
                : "Модель пака в режиме reuse нельзя переопределять: выберите file-модель или редактируйте исходную модель в «Базе»/«Игре».",
        };
    }
    if (state.source === "base") {
        const items = collectBaseModels(context.base);
        const entry = items.find((item) => item.id === state.selectionId);
        if (!entry) return null;
        const slot = entry.slots.includes(state.slot) ? state.slot : entry.slots[0];
        if (!slot) return null;
        const slotObj = getBaseSlot(entry.entry, slot);
        if (!isPlainObject(slotObj)) return null;
        const reuse = typeof slotObj.reuse === "string" ? slotObj.reuse.trim() : "";
        const file = typeof slotObj.file === "string" ? slotObj.file.trim() : "";
        const baseGameDefs = context.baseModelDefs ?? context.baseMeta?.baseModelDefs ?? {};
        if (reuse !== "") {
            const isGameModel = Object.prototype.hasOwnProperty.call(baseGameDefs, reuse);
            const isBaseModel = Boolean(context.base?.data?.modelScript?.some((block) => block.name === reuse))
                || Boolean(context.baseScriptModelDefs && Object.prototype.hasOwnProperty.call(context.baseScriptModelDefs, reuse))
                || (!isGameModel && reuse.startsWith("IgstrelBase_"));
            return {
                source: isGameModel ? "game" : "base",
                id: reuse,
                kind: "base-slot",
                key: entry.id,
                slot,
                editable: true,
                editDisabledReason: null,
                baseSlot: slotObj,
                reuseSource: isBaseModel ? "base" : (isGameModel ? "game" : "base"),
            };
        }
        if (file !== "") {
            return {
                source: "base",
                id: file,
                kind: "base-slot",
                key: entry.id,
                slot,
                editable: true,
                editDisabledReason: null,
                baseSlot: slotObj,
            };
        }
        return null;
    }
    if (state.source === "game") {
        return {
            source: "game",
            id: state.selectionId,
            kind: "game-model",
            key: state.selectionId,
            editable: false,
            editDisabledReason: "Ванильные модели игры доступны только для просмотра.",
        };
    }
    return null;
}

/**
 * Итоговые scale/attachments с учётом in-memory правок и ответа /api/model3d.
 */
export function resolveEffectiveModel({ state, context = {}, request = null, serverModel = null } = {}) {
    const resolvedRequest = request ?? resolveRequest(state, context);
    if (!resolvedRequest) {
        return { scale: 1, attachments: {}, editable: false, editDisabledReason: null };
    }
    const serverScale = finiteOr(serverModel?.scale, 1);
    const serverAttachments = normalizeAttachmentMapPreserveUnknown(serverModel?.attachments ?? {});
    if (resolvedRequest.kind === "pack-item") {
        const entry = collectPackModels(context.pack).find((item) => item.id === resolvedRequest.key);
        if (!entry) return { scale: serverScale, attachments: serverAttachments, editable: false, editDisabledReason: null };
        if (typeof entry.model.file === "string" && entry.model.file !== "") {
            const scale = finiteOr(entry.model.scale, finiteOr(serverModel?.scale, 1));
            const attachments = normalizeAttachmentMapPreserveUnknown(entry.model.attachment ?? {});
            return { scale, attachments, editable: true, editDisabledReason: null };
        }
        // reuse: scale/attachment нельзя переопределять; берём ответ сервера.
        return {
            scale: serverScale,
            attachments: serverAttachments,
            editable: false,
            editDisabledReason: resolvedRequest.editDisabledReason,
        };
    }
    if (resolvedRequest.kind === "base-slot") {
        const slotObj = resolvedRequest.baseSlot;
        const scale = finiteOr(slotObj.scale, serverScale);
        const overrides = normalizeAttachmentMapPreserveUnknown(slotObj.attachment ?? {});
        const attachments = { ...serverAttachments };
        for (const [name, spec] of Object.entries(overrides)) {
            // Переопределение одного attachment сохраняет остальные из исходной модели.
            attachments[name] = spec;
        }
        return { scale, attachments, editable: true, editDisabledReason: null };
    }
    return {
        scale: serverScale,
        attachments: serverAttachments,
        editable: false,
        editDisabledReason: resolvedRequest.editDisabledReason,
    };
}

export function pickDefaultBone(attachments, preferred = null) {
    if (preferred && BONE_OPTIONS.includes(preferred)) return preferred;
    if (findAttachment(attachments, "Bip01_Prop1")) return "Bip01_Prop1";
    if (findAttachment(attachments, "Bip01_Prop2")) return "Bip01_Prop2";
    return "Bip01_Prop1";
}

/** Имена attachment'ов для маркеров (muzzle/scope/world/PropX), присутствующие у модели. */
export function markerAttachmentNames(attachments) {
    if (!isPlainObject(attachments)) return [];
    const result = [];
    for (const wanted of MARKER_NAMES) {
        if (findAttachment(attachments, wanted)) result.push(wanted);
    }
    // Добавляем прочие attachment'ы, если среди них есть world/scope/muzzle в другом регистре.
    return result;
}

function safeBoneEntry(characterData, bone) {
    if (!isPlainObject(characterData?.bones)) return null;
    const exact = characterData.bones[bone];
    if (isPlainObject(exact)) return exact;
    const lower = String(bone).toLowerCase();
    for (const [name, entry] of Object.entries(characterData.bones)) {
        if (name.toLowerCase() === lower) return entry;
    }
    return null;
}

/**
 * Матрицы для сцены (row-vector, как в PZ/attachment-math).
 * Возвращает:
 *  - weaponMatrix: S(weaponScale) * ... (для корня меша оружия) или null;
 *  - characterMatrix: S(characterScale) (для корня персонажа) или null;
 *  - markers: [{ name, matrix, position }] — мировые позиции дочерних точек оружия;
 *  - attachmentName/attachmentFound для выбранной кости;
 *  - warnings.
 */
export function computePreviewTransforms({
    mode = "weapon",
    slot = "static",
    bone = null,
    backLocation = DEFAULT_BACK_LOCATION,
    backWithBag = false,
    characterScale = 1.5,
    weaponScale = 1,
    attachments = {},
    characterData = null,
    weaponAttachmentType = null,
} = {}) {
    const warnings = [];
    const scale = finiteOr(weaponScale, 1);
    const charScale = finiteOr(characterScale, 1.5);
    const attachmentsMap = isPlainObject(attachments) ? attachments : {};
    const hasCharacter = mode === "character" || mode === "both" || mode === "back";
    const hasWeapon = mode === "weapon" || mode === "both" || mode === "back";
    let weaponMatrix = null;
    let weaponChainAfterScale = null;
    let attachmentName = null;
    let attachmentFound = null;

    if (hasWeapon) {
        if (slot === "world") {
            const worldAtt = findAttachment(attachmentsMap, "world");
            if (!worldAtt) {
                warnings.push("У модели нет attachment world — модель показана в начале координат.");
            }
            weaponChainAfterScale = attachmentMatrixRow(worldAtt);
            weaponMatrix = mulMat4(scalingMatrix(scale), weaponChainAfterScale);
        } else if (mode === "back") {
            // Режим «Оружие на спине»: как testOnBackItem в PZ — локация персонажа
            // (rifle_back/rifle_back_bag/holster_...), затем одноимённый attachment
            // оружия (если он есть у модели), затем кость локации, масштаб и зеркало.
            // Список локаций зависит от AttachmentType оружия (пистолет — кобуры,
            // винтовка — rifle_back и т.д.).
            const location = resolveBackLocation(backLocation, backWithBag, characterData, {
                attachmentType: weaponAttachmentType,
            });
            attachmentName = location;
            const charEntry = safeBoneEntry(characterData, location);
            const charAtt = charEntry?.attachment ?? null;
            attachmentFound = Boolean(charEntry?.attachmentFound && charAtt);
            if (!charEntry) {
                warnings.push(`У персонажа нет кости/attachment ${location} — используется нулевое смещение.`);
            } else if (!attachmentFound) {
                warnings.push(`У персонажа нет attachment ${location} — используется нулевое смещение.`);
            }
            let weaponAtt = findAttachment(attachmentsMap, location);
            if (!weaponAtt) {
                warnings.push(`У модели оружия нет attachment ${location} — используется нулевое смещение.`);
                weaponAtt = null;
            }
            const boneMatrix = charEntry?.boneWorld ?? null;
            let chain = attachmentMatrixRow(weaponAtt);
            chain = mulMat4(chain, attachmentMatrixRow(charAtt));
            if (boneMatrix) chain = mulMat4(chain, boneMatrix);
            chain = mulMat4(chain, scalingMatrix(charScale));
            chain = mulMat4(chain, mirrorXMatrix());
            weaponChainAfterScale = chain;
            weaponMatrix = mulMat4(scalingMatrix(scale), chain);
        } else if (mode === "both") {
            const selectedBone = bone && BONE_OPTIONS.includes(bone) ? bone : pickDefaultBone(attachmentsMap);
            attachmentName = selectedBone;
            const charEntry = safeBoneEntry(characterData, selectedBone);
            const charAtt = charEntry?.attachment ?? null;
            attachmentFound = Boolean(charEntry?.attachmentFound && charAtt);
            if (!charEntry) {
                warnings.push(`У персонажа нет кости/attachment ${selectedBone} — оружие показано в начале координат.`);
            } else if (!attachmentFound) {
                warnings.push(`У персонажа нет attachment ${selectedBone} — используется нулевое смещение.`);
            }
            let weaponAtt = findAttachment(attachmentsMap, selectedBone);
            if (!weaponAtt) {
                warnings.push(`У модели оружия нет attachment ${selectedBone} — используется нулевое смещение.`);
                weaponAtt = null;
            }
            const boneMatrix = charEntry?.boneWorld ?? null;
            let chain = attachmentMatrixRow(weaponAtt);
            chain = mulMat4(chain, attachmentMatrixRow(charAtt));
            if (boneMatrix) chain = mulMat4(chain, boneMatrix);
            chain = mulMat4(chain, scalingMatrix(charScale));
            // Персонаж PZ в редакторе отражён по X относительно игры; оружие в руке
            // наследует то же отражение, чтобы остаться в той же руке/на том же месте.
            chain = mulMat4(chain, mirrorXMatrix());
            weaponChainAfterScale = chain;
            weaponMatrix = mulMat4(scalingMatrix(scale), chain);
        } else {
            // weapon-only, слот static: без привязки к персонажу.
            weaponChainAfterScale = identity4();
            weaponMatrix = scalingMatrix(scale);
        }
    }

    let characterMatrix = null;
    if (hasCharacter) {
        // Зеркалим только персонажа (и надетое на него оружие): без этого модель
        // отображается зеркально относительно игры. Weapon-only и attachment world
        // не затрагиваются.
        characterMatrix = mulMat4(scalingMatrix(charScale), mirrorXMatrix());
        if (characterData && isPlainObject(characterData.bones)) {
            for (const prop of BONE_OPTIONS) {
                const entry = safeBoneEntry(characterData, prop);
                if (entry && entry.attachmentFound === false) {
                    warnings.push(`У персонажа нет attachment ${prop} — используется нулевое смещение.`);
                }
            }
        }
    }

    const markers = [];
    if (hasWeapon) {
        const chain = weaponChainAfterScale ?? identity4();
        for (const name of markerAttachmentNames(attachmentsMap)) {
            const att = findAttachment(attachmentsMap, name);
            const matrix = mulMat4(attachmentMatrixRow(att), chain);
            const pos = transformPoint(matrix, 0, 0, 0);
            markers.push({ name, matrix, position: pos });
        }
    }

    return {
        weaponMatrix,
        characterMatrix,
        weaponChainAfterScale,
        markers,
        attachmentName,
        attachmentFound,
        warnings,
    };
}

export function diagnosticsFor({
    state = {},
    context = {},
    request = null,
    effective = null,
    serverModel = null,
    characterData = null,
    transforms = null,
} = {}) {
    const warnings = [];
    const game = context.status?.game;
    if (state.source === "game" && game && !game.found) {
        warnings.push(game.reason || "Project Zomboid media не найден.");
    }
    if ((state.mode === "character" || state.mode === "both" || state.mode === "back") && game && !game.found) {
        warnings.push(game.reason || "Для персонажа нужен Project Zomboid media.");
    }
    if (!request) {
        warnings.push("Модель не выбрана: в выбранном источнике нет доступных моделей.");
    }
    if (request?.kind === "pack-item" && request.editable === false && request.editDisabledReason) {
        warnings.push(request.editDisabledReason);
    }
    if (request?.kind === "base-slot" && request.source === "base" && request.id.startsWith("models/")) {
        warnings.push("Прямой FBX-файл базы пока не поддерживается предпросмотром: используйте reuse модели или сохраните файл как модель базы.");
    }
    if (serverModel?.warnings?.length) warnings.push(...serverModel.warnings);
    if (serverModel?.texture === null && serverModel?.ok) {
        warnings.push("У модели нет текстуры — показан серый материал.");
    }
    if (characterData?.warnings?.length) warnings.push(...characterData.warnings);
    if (transforms?.warnings?.length) warnings.push(...transforms.warnings);
    if (state.mode === "both" && state.slot === "static" && effective) {
        const selectedBone = transforms?.attachmentName || pickDefaultBone(effective.attachments, state.bone);
        if (!findAttachment(effective.attachments, selectedBone) && !warnings.some((w) => w.includes(selectedBone))) {
            warnings.push(`У модели оружия нет attachment ${selectedBone} — используется нулевое смещение.`);
        }
    }
    // Дедупликация одинаковых строк.
    return [...new Set(warnings)];
}

/**
 * Создаёт VM вкладки «Модель».
 * @param {{onChange?: Function, onModelEdit?: Function}} [deps]
 */
export function createModelPreviewVM(deps = {}) {
    const { onChange, onModelEdit } = deps;
    let context = { pack: null, base: null, baseMeta: {}, baseScriptModelDefs: {}, baseModelDefs: {}, status: null };
    let editor = null;
    let editorKey = null;
    let sourcePinned = false;
    let state = {
        mode: "weapon",
        source: "pack",
        selectionId: null,
        slot: "static",
        sex: "M",
        pose: "Bob_IdleAimRifle",
        bone: "Bip01_Prop1",
        backLocation: DEFAULT_BACK_LOCATION,
        backWithBag: false,
        characterScale: 1.5,
        flags: { ...DEFAULT_FLAGS },
        activeAttachment: null,
        initialized: false,
    };

    function optionsFor(source) {
        return listModelOptions(source, context);
    }

    /**
     * `AttachmentType` текущего оружия (Holster/HolsterSmall/Rifle/BigWeapon/...)
     * для фильтра точек спины/кобур. `null` — тип неизвестен (не оружие или
     * скрипт без AttachmentType/SwingAnim): остаётся универсальный список.
     */
    function currentWeaponAttachmentType() {
        if (!state.selectionId) return null;
        if (state.source === "pack") {
            const items = Array.isArray(context.pack?.items) ? context.pack.items : [];
            const item = items.find((entry) => entry?.id === state.selectionId);
            if (!item) return null;
            const direct = normalizeWeaponAttachmentType(item.script?.AttachmentType ?? item.attachmentType);
            return direct ?? weaponAttachmentTypeFromScript(item.script);
        }
        if (state.source === "base") {
            const entry = context.base?.physicalItems?.[state.selectionId];
            if (!entry || entry.kind !== "weapon") return null;
            return weaponAttachmentTypeFromScript(entry.script);
        }
        if (state.source === "game") {
            const list = Array.isArray(context.gameModels) && context.gameModels.length > 0
                ? context.gameModels
                : GAME_REFERENCE_MODELS;
            const entry = list.find((item) => item?.id === state.selectionId);
            if (!entry) return null;
            return normalizeWeaponAttachmentType(entry.attachmentType)
                ?? weaponAttachmentTypeFromScript(entry.script);
        }
        return null;
    }

    function getBackLocations(characterData = null) {
        return listBackLocations(characterData, { attachmentType: currentWeaponAttachmentType() });
    }

    /**
     * Текущая локация спины для UI/сцены с учётом типа оружия: допустимый
     * список, выбранная позиция (без суффикса `_bag`) и доступность «Сумкой».
     */
    function getBackSelection(characterData = null) {
        ensureSelection();
        const attachmentType = currentWeaponAttachmentType();
        const options = { attachmentType };
        const locations = listBackLocations(characterData, options);
        const baseLocation = resolveBackLocation(state.backLocation, false, characterData, options);
        const hasBag = hasBagVariant(baseLocation, characterData, options);
        const withBag = hasBag && Boolean(state.backWithBag);
        const location = resolveBackLocation(baseLocation, withBag, characterData, options);
        return {
            attachmentType,
            locations,
            baseLocation,
            location,
            hasBag,
            withBag,
        };
    }

    function preferredSource() {
        if (optionsFor("pack").length > 0) return "pack";
        if (optionsFor("base").length > 0) return "base";
        return "game";
    }

    function ensureSelection() {
        if (!sourcePinned) {
            state.source = preferredSource();
        }
        state.initialized = true;
        let options = optionsFor(state.source);
        if (options.length === 0 && !sourcePinned) {
            const fallback = preferredSource();
            if (fallback !== state.source) {
                state.source = fallback;
                options = optionsFor(state.source);
            }
        }
        if (!state.selectionId || !options.some((entry) => entry.id === state.selectionId)) {
            state.selectionId = options[0]?.id ?? null;
        }
        const selected = options.find((entry) => entry.id === state.selectionId) ?? null;
        const slots = selected?.slots ?? [];
        if (slots.length > 0 && !slots.includes(state.slot)) {
            state.slot = slots[0];
        }
        syncEditor();
    }

    function currentTargetInfo() {
        const request = resolveRequest(state, context);
        if (!request) return null;
        return {
            source: request.source,
            requestedSource: state.source,
            key: request.key,
            slot: request.slot ?? state.slot,
            kind: request.kind,
            editable: request.editable,
            editDisabledReason: request.editDisabledReason,
            id: request.id,
        };
    }

    function targetObjectForRequest(request) {
        if (!request) return null;
        if (request.kind === "pack-item") {
            const entry = collectPackModels(context.pack).find((item) => item.id === request.key);
            return entry && typeof entry.model.file === "string" && entry.model.file !== "" ? entry.model : null;
        }
        if (request.kind === "base-slot") {
            return isPlainObject(request.baseSlot) ? request.baseSlot : null;
        }
        return null;
    }

    function syncEditor(force = false) {
        const request = resolveRequest(state, context);
        const target = targetObjectForRequest(request);
        const key = request && target
            ? `${request.kind}:${request.key}:${request.slot ?? ""}`
            : null;
        if (!target) {
            editor = null;
            editorKey = null;
            return;
        }
        if (!force && editor && editorKey === key) {
            // Контекст мог быть заменён после сохранения — синхронизируем актуальные значения.
            const current = editor.getState().model;
            const targetClean = JSON.parse(JSON.stringify(target));
            if (JSON.stringify(current) !== JSON.stringify(targetClean)) {
                editor.setModel(targetClean);
            }
            return;
        }
        editor = createModelEditorVM(target);
        editorKey = key;
    }

    function getEditorState() {
        return editor ? editor.getState() : null;
    }

    function effectiveAttachmentNames(serverModel = null) {
        const effective = resolveEffectiveModel({
            state,
            context,
            request: resolveRequest(state, context),
            serverModel,
        });
        const names = Object.keys(effective.attachments ?? {});
        const editorModel = getEditorState()?.model;
        if (isPlainObject(editorModel?.attachment)) {
            for (const name of Object.keys(editorModel.attachment)) {
                if (!names.includes(name)) names.push(name);
            }
        }
        return names;
    }

    function defaultActiveAttachment(serverModel = null) {
        const names = effectiveAttachmentNames(serverModel);
        if (state.mode === "back") {
            const base = resolveBackLocation(state.backLocation, false, null, {
                attachmentType: currentWeaponAttachmentType(),
            });
            const backAtt = names.find((name) => name.toLowerCase() === base.toLowerCase());
            // Если у модели ещё нет attachment локации — всё равно выбираем его
            // имя: правка offset/rotate в UI создаст attachment (см. view.js).
            return backAtt ?? resolveBackLocation(state.backLocation, state.backWithBag, null, {
                attachmentType: currentWeaponAttachmentType(),
            });
        }
        if (state.mode === "both" && state.slot === "static" && names.includes(state.bone)) return state.bone;
        if (state.mode !== "back" && state.slot === "world" && names.includes("world")) return "world";
        if (names.includes("Bip01_Prop1")) return "Bip01_Prop1";
        if (names.includes("Bip01_Prop2")) return "Bip01_Prop2";
        if (names.includes("muzzle")) return "muzzle";
        if (names.includes("world")) return "world";
        return names[0] ?? null;
    }

    /**
     * Выбирает attachment для правки. В режиме «Оружие на спине» по умолчанию
     * предпочитается attachment выбранной локации (rifle_back, holster_right…);
     * если у модели его ещё нет, возвращается null, чтобы UI предложил создать.
     */
    function chooseActiveAttachment(serverModel = null, preferred = null) {
        const names = effectiveAttachmentNames(serverModel);
        let desired = null;
        if (preferred && names.includes(preferred)) {
            desired = preferred;
        } else if (state.mode === "back") {
            desired = defaultActiveAttachment(serverModel);
        } else if (state.activeAttachment && names.includes(state.activeAttachment)) {
            return;
        } else {
            desired = defaultActiveAttachment(serverModel);
        }
        if (state.activeAttachment !== desired) state.activeAttachment = desired;
    }

    function snapshot() {
        ensureSelection();
        const request = resolveRequest(state, context);
        const options = optionsFor(state.source);
        return {
            ...state,
            flags: { ...state.flags },
            status: context.status,
            options,
            request,
            target: currentTargetInfo(),
            editorState: getEditorState(),
        };
    }

    function notify() {
        if (typeof onChange === "function") onChange(snapshot());
    }

    function setContext(nextContext = {}) {
        context = {
            ...context,
            ...nextContext,
            baseMeta: nextContext.baseMeta ?? context.baseMeta,
            baseModelDefs: nextContext.baseModelDefs ?? nextContext.baseMeta?.baseModelDefs ?? context.baseModelDefs,
            baseScriptModelDefs: nextContext.baseScriptModelDefs ?? nextContext.baseMeta?.baseScriptModelDefs ?? context.baseScriptModelDefs,
        };
        ensureSelection();
        notify();
    }

    function refresh() {
        ensureSelection();
        syncEditor(true);
        notify();
    }

    function setSource(source) {
        if (!MODEL_SOURCES.some((entry) => entry.id === source)) return;
        sourcePinned = true;
        if (state.source !== source) {
            state.source = source;
            state.selectionId = null;
            state.slot = "static";
            state.activeAttachment = null;
            editor = null;
            editorKey = null;
        }
        ensureSelection();
        notify();
    }

    function setSelection(id) {
        state.selectionId = id;
        state.activeAttachment = null;
        editor = null;
        editorKey = null;
        ensureSelection();
        notify();
    }

    function setSlot(slot) {
        if (slot !== "static" && slot !== "world") return;
        state.slot = slot;
        if (state.mode !== "both") state.activeAttachment = null;
        ensureSelection();
        notify();
    }

    function setMode(mode) {
        if (!SCENE_MODES.some((entry) => entry.id === mode)) return;
        state.mode = mode;
        state.activeAttachment = null;
        ensureSelection();
        notify();
    }

    function setSex(sex) {
        if (sex !== "M" && sex !== "F") return;
        state.sex = sex;
        notify();
    }

    function setPose(pose) {
        if (typeof pose !== "string" || pose === "") return;
        state.pose = pose;
        notify();
    }

    function setBone(bone) {
        if (!BONE_OPTIONS.includes(bone)) return;
        state.bone = bone;
        state.activeAttachment = null;
        notify();
    }

    function setBackLocation(location) {
        if (typeof location !== "string" || location.trim() === "") return;
        const name = location.trim();
        state.backLocation = name;
        if (/_bag$/i.test(name)) state.backWithBag = true;
        if (state.mode === "back") state.activeAttachment = null;
        notify();
    }

    function setBackWithBag(value) {
        state.backWithBag = Boolean(value);
        if (state.mode === "back") state.activeAttachment = null;
        notify();
    }

    function setCharacterScale(value) {
        const number = Number(value);
        if (!Number.isFinite(number) || number <= 0) return;
        state.characterScale = number;
        notify();
    }

    function setFlag(name, value) {
        if (!Object.prototype.hasOwnProperty.call(state.flags, name)) return;
        if (name === "vFlip") {
            if (!V_FLIP_MODES.includes(value)) return;
            state.flags = { ...state.flags, vFlip: value };
            notify();
            return;
        }
        state.flags = { ...state.flags, [name]: Boolean(value) };
        notify();
    }

    function setActiveAttachment(name) {
        if (typeof name !== "string" || name === "") return;
        state.activeAttachment = name;
        notify();
    }

    function emitModelEdit(change, editorState) {
        const target = currentTargetInfo();
        if (!target || !target.editable) return;
        if (typeof onModelEdit === "function") {
            onModelEdit({
                target,
                model: editorState?.model ?? null,
                editorState,
                change,
                state: snapshot(),
            });
        }
    }

    function requireEditableEditor() {
        ensureSelection();
        const request = resolveRequest(state, context);
        if (!request) return { ok: false, error: "Модель не выбрана." };
        if (!request.editable) {
            return { ok: false, error: request.editDisabledReason || "Модель недоступна для редактирования." };
        }
        if (!editor) return { ok: false, error: "Редактор модели не готов." };
        return { ok: true, editor };
    }

    function setScale(value) {
        const ready = requireEditableEditor();
        if (!ready.ok) return ready;
        const next = ready.editor.setScale(value);
        emitModelEdit("scale", next);
        notify();
        return { ok: next.valid, state: next };
    }

    function setAttachmentVectors(name, patch, seedSpec = null) {
        const ready = requireEditableEditor();
        if (!ready.ok) return ready;
        // Для base-слота attachment может наследоваться из исходной модели:
        // перед правкой копируем исходный spec в override, чтобы не потерять
        // его rotate/scale/bone при изменении только offset.
        const currentModel = ready.editor.getState().model;
        const existing = isPlainObject(currentModel?.attachment?.[name])
            ? currentModel.attachment[name]
            : null;
        if (!existing && isPlainObject(seedSpec) && Object.keys(seedSpec).length > 0) {
            const seeded = {
                ...(isPlainObject(currentModel) ? currentModel : {}),
                attachment: {
                    ...(isPlainObject(currentModel?.attachment) ? currentModel.attachment : {}),
                    [name]: JSON.parse(JSON.stringify(seedSpec)),
                },
            };
            ready.editor.setModel(seeded);
        }
        const result = ready.editor.setAttachmentVectors(name, patch);
        if (!result.ok) return result;
        emitModelEdit("attachment", result.state);
        notify();
        return result;
    }

    function setRawJson(text) {
        const ready = requireEditableEditor();
        if (!ready.ok) return ready;
        const result = ready.editor.setRawJson(text);
        if (result.ok) emitModelEdit("json", result.state);
        notify();
        return result;
    }

    function getEffectiveModel(serverModel = null) {
        ensureSelection();
        const request = resolveRequest(state, context);
        return resolveEffectiveModel({ state, context, request, serverModel });
    }

    function getTransforms({ serverModel = null, characterData = null } = {}) {
        ensureSelection();
        const request = resolveRequest(state, context);
        const effective = resolveEffectiveModel({ state, context, request, serverModel });
        const bone = state.bone;
        const attachmentType = currentWeaponAttachmentType();
        const backSelection = state.mode === "back" ? getBackSelection(characterData) : null;
        const transforms = computePreviewTransforms({
            mode: state.mode,
            slot: state.slot,
            bone,
            backLocation: backSelection?.baseLocation ?? state.backLocation,
            backWithBag: state.mode === "back" ? backSelection?.withBag ?? false : state.backWithBag,
            characterScale: state.characterScale,
            weaponScale: effective.scale,
            attachments: effective.attachments,
            characterData,
            weaponAttachmentType: attachmentType,
        });
        if (backSelection) transforms.backSelection = backSelection;
        return { effective, transforms };
    }

    function getDiagnostics({ serverModel = null, characterData = null } = {}) {
        ensureSelection();
        const request = resolveRequest(state, context);
        const effective = resolveEffectiveModel({ state, context, request, serverModel });
        const transformsResult = getTransforms({ serverModel, characterData });
        const transforms = transformsResult.transforms;
        return diagnosticsFor({
            state,
            context,
            request,
            effective,
            serverModel,
            characterData,
            transforms,
        });
    }

    function getState() {
        return snapshot();
    }

    setContext({});
    return {
        getState,
        setContext,
        refresh,
        setSource,
        setSelection,
        setSlot,
        setMode,
        setSex,
        setPose,
        setBone,
        setBackLocation,
        setBackWithBag,
        getBackLocations,
        getBackSelection,
        getWeaponAttachmentType: () => currentWeaponAttachmentType(),
        setCharacterScale,
        setFlag,
        setActiveAttachment,
        chooseActiveAttachment,
        setScale,
        setAttachmentVectors,
        setRawJson,
        getEffectiveModel,
        getTransforms,
        getDiagnostics,
        getAttachmentNames: effectiveAttachmentNames,
    };
}
