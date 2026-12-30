/**
 * Pure ViewModel for the 3D model & attachment editor (Step 2.2).
 * Zero DOM dependencies. Shared contract:
 *   createModelEditorVM(data, deps) -> { getState(), ...operations, validate() }
 */

const COMPACT_TO_FULL = {
    o: "offset",
    r: "rotate",
    s: "scale",
    b: "bone",
};

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
}

function validVector(value) {
    return Array.isArray(value) && value.length === 3 && value.every(isFiniteNumber)
        ? value.slice()
        : null;
}

function deepClone(value) {
    if (value === undefined || value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(deepClone);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
        out[k] = deepClone(v);
    }
    return out;
}

/**
 * Expands compact base-game keys (`o`/`r`/`s`/`b`) while preserving every
 * unknown key in the attachment spec.
 */
export function normalizeAttachmentSpecPreserveUnknown(spec) {
    if (!isPlainObject(spec)) return {};
    const result = {};
    for (const [key, value] of Object.entries(spec)) {
        if (key in COMPACT_TO_FULL) continue;
        result[key] = Array.isArray(value) ? value.slice() : deepClone(value);
    }
    const offset = validVector(spec.offset) ?? validVector(spec.o);
    const rotate = validVector(spec.rotate) ?? validVector(spec.r);
    const scale = isFiniteNumber(spec.scale)
        ? spec.scale
        : (isFiniteNumber(spec.s) ? spec.s : null);
    const bone = typeof spec.bone === "string" && spec.bone !== ""
        ? spec.bone
        : (typeof spec.b === "string" && spec.b !== "" ? spec.b : null);

    if (offset) result.offset = offset;
    else if ("offset" in result && !validVector(result.offset)) delete result.offset;
    if (rotate) result.rotate = rotate;
    else if ("rotate" in result && !validVector(result.rotate)) delete result.rotate;
    if (scale !== null) result.scale = scale;
    if (bone !== null) result.bone = bone;
    return result;
}

/**
 * Normalizes an attachment map without dropping unknown keys or custom entries.
 */
export function normalizeAttachmentMapPreserveUnknown(map) {
    if (!isPlainObject(map)) return {};
    const result = {};
    for (const [name, spec] of Object.entries(map)) {
        if (!isPlainObject(spec)) continue;
        const clean = normalizeAttachmentSpecPreserveUnknown(spec);
        if (Object.keys(clean).length > 0) result[name] = clean;
    }
    return result;
}

/**
 * Reads `[offset, rotate]` vectors for `name` as length-3 arrays (numbers or null).
 */
export function readAttachmentVectors(attachment, name) {
    const spec = isPlainObject(attachment) && isPlainObject(attachment[name])
        ? normalizeAttachmentSpecPreserveUnknown(attachment[name])
        : {};
    return {
        offset: validVector(spec.offset) ?? [null, null, null],
        rotate: validVector(spec.rotate) ?? [null, null, null],
    };
}

/**
 * Updates `offset` / `rotate` on one attachment entry without dropping unknown
 * keys on that entry or on any sibling entry.
 */
export function updateAttachmentVectorsPreserveUnknown(current, name, patch = {}) {
    if (typeof name !== "string" || name === "") {
        return { ok: false, error: "Не указано имя attachment." };
    }
    const base = isPlainObject(current) ? current : {};
    const target = normalizeAttachmentSpecPreserveUnknown(base[name] ?? {});
    for (const key of ["offset", "rotate"]) {
        if (!(key in patch)) continue;
        const value = patch[key];
        if (value === null || value === undefined) {
            delete target[key];
            continue;
        }
        if (!Array.isArray(value) || value.length !== 3 || !value.every(isFiniteNumber)) {
            return {
                ok: false,
                error: `attachment ${name} · ${key}: укажите все три координаты числами или оставьте поля пустыми.`,
            };
        }
        target[key] = value.slice();
    }
    const next = {};
    for (const [entryName, spec] of Object.entries(base)) {
        if (entryName === name) continue;
        const clean = normalizeAttachmentSpecPreserveUnknown(spec);
        if (Object.keys(clean).length > 0) next[entryName] = clean;
    }
    if (Object.keys(target).length > 0) next[name] = target;
    return {
        ok: true,
        attachment: Object.keys(next).length > 0 ? next : undefined,
    };
}

/**
 * Formats an attachment object for a raw JSON textarea.
 */
export function formatAttachmentObjectJson(attachment) {
    if (attachment === undefined || attachment === null) return "";
    return JSON.stringify(attachment, null, 2);
}

/**
 * Parses attachment JSON and requires either empty input or a plain object.
 */
export function parseAttachmentObjectJson(text) {
    const trimmed = String(text ?? "").trim();
    if (trimmed === "") {
        return { ok: true, value: undefined };
    }
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch (cause) {
        return { ok: false, error: `Некорректный JSON: ${cause.message}` };
    }
    if (!isPlainObject(parsed)) {
        return { ok: false, error: "attachment должен быть JSON-объектом." };
    }
    return { ok: true, value: parsed };
}

/**
 * Deterministic model signature for comparing model changes (used by WeaponSprite sync).
 */
export function modelSignature(model) {
    return JSON.stringify(model ?? null);
}

/**
 * True when a model slot uses a new FBX file source, even before a file is
 * chosen (`file: ""`). A slot without `file` is a `reuse` slot.
 */
export function isModelSlotFileMode(slot) {
    return isPlainObject(slot) && typeof slot.file === "string";
}

function canonicalSlotSpec(slot) {
    if (!isPlainObject(slot)) return null;
    const spec = {};
    if (typeof slot.reuse === "string" && slot.reuse !== "") spec.reuse = slot.reuse;
    if (typeof slot.file === "string" && slot.file !== "") spec.file = slot.file;
    if (typeof slot.texture === "string" && slot.texture !== "") spec.texture = slot.texture;
    if (isFiniteNumber(slot.scale)) spec.scale = slot.scale;
    if (isPlainObject(slot.attachment)) {
        const clean = normalizeAttachmentMapPreserveUnknown(slot.attachment);
        if (Object.keys(clean).length > 0) spec.attachment = clean;
    }
    return Object.keys(spec).length > 0 ? spec : null;
}

/**
 * Returns true when two model slot specs describe the same mesh & transform.
 */
export function areSlotsEquivalent(slotA, slotB) {
    const a = canonicalSlotSpec(slotA);
    const b = canonicalSlotSpec(slotB);
    if (!a && !b) return true;
    if (!a || !b) return false;
    return modelSignature(a) === modelSignature(b);
}

/**
 * Deduplicates identical `static` / `world` model blocks by collapsing them
 * into a single shared block descriptor (`target: "both"`).
 */
export function dedupeModelSlots(model) {
    if (!isPlainObject(model)) return model ?? null;
    const staticSlot = isPlainObject(model.static) ? model.static : null;
    const worldSlot = isPlainObject(model.world) ? model.world : null;
    if (staticSlot && worldSlot && areSlotsEquivalent(staticSlot, worldSlot)) {
        const merged = deepClone(staticSlot);
        merged.target = "both";
        return merged;
    }
    return deepClone(model);
}

/**
 * Tracks automatic WeaponSprite synchronization for weapon items in memory.
 * Moved out of `base-app.js` so it is testable without DOM.
 */
export function createWeaponSpriteTracker() {
    const trackedMap = new Map();

    function setWeaponSprite(item, value) {
        item.script = item.script ?? {};
        item.script.WeaponSprite = value;
        item.scriptTypes = item.scriptTypes ?? {};
        item.scriptTypes.WeaponSprite = "identifier";
        if (!item.scriptOrder?.includes("WeaponSprite")) {
            item.scriptOrder = [...(item.scriptOrder ?? []), "WeaponSprite"];
        }
    }

    function sync(base) {
        if (!base) return [];
        const changed = [];
        for (const [key, item] of Object.entries(base.physicalItems ?? {})) {
            if (item?.kind !== "weapon") continue;
            const pristineItem = base.pristine?.items?.[key];
            const currentSig = modelSignature(item.model);
            const pristineSig = modelSignature(pristineItem?.model ?? null);
            const tracked = trackedMap.get(key);
            const scriptValue = item.script?.WeaponSprite;
            const pristineSprite = pristineItem?.script?.WeaponSprite;
            const autoValue = tracked?.value
                ?? (typeof item._weaponSpriteAutoValue === "string" ? item._weaponSpriteAutoValue : undefined);
            const isUntouched = scriptValue === pristineSprite;
            const isAuto = autoValue !== undefined && scriptValue === autoValue;

            if (currentSig === pristineSig) {
                if (scriptValue !== pristineSprite && ((tracked && scriptValue === tracked.value) || isAuto)) {
                    if (pristineSprite === undefined) {
                        if (item.script) delete item.script.WeaponSprite;
                    } else {
                        setWeaponSprite(item, pristineSprite);
                    }
                    changed.push(key);
                }
                if (item._weaponSpriteAutoValue !== undefined) delete item._weaponSpriteAutoValue;
                trackedMap.delete(key);
                continue;
            }
            if (tracked && tracked.modelSig === currentSig) continue;

            const resolved = base.modelInfo?.[key]?.weaponSprite;
            const desired = typeof resolved === "string" && resolved !== "" ? resolved : undefined;
            const target = desired ?? pristineSprite;
            const isTarget = scriptValue === target;
            if (!isUntouched && !isAuto && !isTarget) continue;

            if (scriptValue !== target) {
                if (target === undefined) {
                    if (item.script) delete item.script.WeaponSprite;
                } else {
                    setWeaponSprite(item, target);
                }
                changed.push(key);
            }
            if (target === undefined || target === pristineSprite) {
                if (item._weaponSpriteAutoValue !== undefined) delete item._weaponSpriteAutoValue;
                trackedMap.delete(key);
            } else {
                item._weaponSpriteAutoValue = target;
                trackedMap.set(key, { modelSig: currentSig, value: target });
            }
        }
        return changed;
    }

    return {
        sync,
        clear: () => trackedMap.clear(),
        get: (key) => trackedMap.get(key) ?? null,
    };
}

/**
 * Creates a pure ViewModel managing one item's 3D model state.
 */
export function createModelEditorVM(initialModel = null, deps = {}) {
    let model = isPlainObject(initialModel) ? deepClone(initialModel) : null;
    let rawJson = formatAttachmentObjectJson(model?.attachment);
    let rawJsonError = null;
    let vectorError = null;

    function ensureModel() {
        if (!isPlainObject(model)) model = {};
        return model;
    }

    function syncRawJsonFromModel() {
        rawJson = formatAttachmentObjectJson(model?.attachment);
        rawJsonError = null;
    }

    function validate() {
        const errors = [];
        if (rawJsonError) {
            errors.push({ path: "model.attachment", message: rawJsonError });
        }
        if (vectorError) {
            errors.push({ path: "model.attachment", message: vectorError });
        }
        if (isPlainObject(model)) {
            if (model.scale !== undefined && (!isFiniteNumber(model.scale) || model.scale <= 0)) {
                errors.push({ path: "model.scale", message: "scale должен быть числом > 0." });
            }
            if (model.target !== undefined && !["both", "static", "world"].includes(model.target)) {
                errors.push({ path: "model.target", message: `Неизвестный target: ${model.target}` });
            }
        }
        if (typeof deps.validateExtra === "function") {
            const extra = deps.validateExtra(model);
            if (Array.isArray(extra)) errors.push(...extra);
        }
        return { valid: errors.length === 0, errors };
    }

    function getState() {
        const validation = validate();
        return {
            model: model ? deepClone(model) : null,
            rawJson,
            rawJsonError,
            vectorError,
            valid: validation.valid,
            errors: validation.errors,
        };
    }

    function setModel(nextModel) {
        model = isPlainObject(nextModel) ? deepClone(nextModel) : null;
        vectorError = null;
        syncRawJsonFromModel();
        return getState();
    }

    function setSource(mode, value) {
        const target = ensureModel();
        if (mode === "reuse") {
            delete target.file;
            if (value) target.reuse = value;
            else delete target.reuse;
        } else if (mode === "file") {
            delete target.reuse;
            if (value) target.file = value;
            else delete target.file;
        }
        return getState();
    }

    function setTexture(value) {
        const target = ensureModel();
        if (value) target.texture = value;
        else delete target.texture;
        return getState();
    }

    function setScale(value) {
        const target = ensureModel();
        if (value === undefined || value === null || value === "") {
            delete target.scale;
        } else {
            const num = Number(value);
            target.scale = Number.isFinite(num) ? num : value;
        }
        return getState();
    }

    function setTarget(value) {
        const target = ensureModel();
        if (value) target.target = value;
        else delete target.target;
        return getState();
    }

    function setAttachmentVectors(attachmentName, patch) {
        const target = ensureModel();
        const result = updateAttachmentVectorsPreserveUnknown(target.attachment, attachmentName, patch);
        if (!result.ok) {
            vectorError = result.error;
            return { ok: false, error: result.error, state: getState() };
        }
        vectorError = null;
        if (result.attachment === undefined) delete target.attachment;
        else target.attachment = result.attachment;
        syncRawJsonFromModel();
        return { ok: true, state: getState() };
    }

    function setRawJson(text) {
        rawJson = String(text ?? "");
        const parsed = parseAttachmentObjectJson(rawJson);
        if (!parsed.ok) {
            // Keep the last valid model.attachment untouched!
            rawJsonError = parsed.error;
            return { ok: false, error: parsed.error, state: getState() };
        }
        rawJsonError = null;
        vectorError = null;
        if (parsed.value === undefined) {
            if (isPlainObject(model)) delete model.attachment;
        } else {
            const target = ensureModel();
            target.attachment = parsed.value;
        }
        return { ok: true, state: getState() };
    }

    return {
        getState,
        setModel,
        setSource,
        setTexture,
        setScale,
        setTarget,
        setAttachmentVectors,
        setRawJson,
        getAttachmentVectors: (name) => readAttachmentVectors(model?.attachment, name),
        validate,
    };
}
