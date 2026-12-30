/**
 * Pure helpers shared by the model editor UI and Node tests.
 * Attachments use the script schema:
 *   { "<name>": { offset?: [x,y,z], rotate?: [x,y,z], scale?: number, bone?: string } }
 * Base-game definitions snapshot sometimes carries compact keys (o/r/s/b);
 * normalize* functions convert those to the full script field names.
 */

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

/** Expands one attachment spec ({o,r,s,b}) to model-script field names. */
export function normalizeAttachmentSpec(spec) {
    if (!isPlainObject(spec)) return {};
    const result = {};
    const offset = validVector(spec.offset) ?? validVector(spec.o);
    const rotate = validVector(spec.rotate) ?? validVector(spec.r);
    const scale = isFiniteNumber(spec.scale)
        ? spec.scale
        : (isFiniteNumber(spec.s) ? spec.s : null);
    const bone = typeof spec.bone === "string" && spec.bone !== ""
        ? spec.bone
        : (typeof spec.b === "string" && spec.b !== "" ? spec.b : null);
    if (offset) result.offset = offset;
    if (rotate) result.rotate = rotate;
    if (scale !== null) result.scale = scale;
    if (bone !== null) result.bone = bone;
    return result;
}

/** Normalizes an attachment map, dropping entries that carry no known keys. */
export function normalizeAttachmentMap(map) {
    if (!isPlainObject(map)) return {};
    const result = {};
    for (const [name, spec] of Object.entries(map)) {
        const clean = normalizeAttachmentSpec(spec);
        if (Object.keys(clean).length > 0) result[name] = clean;
    }
    return result;
}

/** Reads offset/rotate of one attachment as arrays with null for missing values. */
export function readAttachmentVector(attachment, name, key) {
    const spec = isPlainObject(attachment) && isPlainObject(attachment[name])
        ? normalizeAttachmentSpec(attachment[name])
        : {};
    const value = validVector(spec[key]);
    return value ?? [null, null, null];
}

/** Returns the displayed vectors of one attachment, each length 3 (numbers or null). */
export function readAttachmentVectors(attachment, name) {
    return {
        offset: readAttachmentVector(attachment, name, "offset"),
        rotate: readAttachmentVector(attachment, name, "rotate"),
    };
}

/** Reads offset/rotate of `attachment world` (ground placement). */
export function readWorldAttachment(attachment) {
    return readAttachmentVectors(attachment, "world");
}

/**
 * Applies structured offset/rotate vectors to one attachment entry
 * (e.g. `world`, `Bip01_Prop1`, `Bip01_Prop2`).
 * `patch.offset` / `patch.rotate`: [x, y, z] numbers, or null/undefined to remove
 * (undefined keeps the current value). Partial vectors with null/NaN are rejected.
 * Other attachments and extra fields of the edited attachment (scale/bone) are preserved.
 */
export function updateAttachmentVectors(current, name, patch = {}) {
    const base = isPlainObject(current) ? current : {};
    if (typeof name !== "string" || name === "") {
        return { ok: false, error: "Не указано имя attachment." };
    }
    const target = normalizeAttachmentSpec(base[name] ?? {});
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
        const clean = normalizeAttachmentSpec(spec);
        if (Object.keys(clean).length > 0) next[entryName] = clean;
    }
    if (Object.keys(target).length > 0) next[name] = target;
    return {
        ok: true,
        attachment: Object.keys(next).length > 0 ? next : undefined,
    };
}

/** Applies structured vectors to the `world` attachment (ground placement). */
export function updateWorldAttachment(current, patch = {}) {
    return updateAttachmentVectors(current, "world", patch);
}
