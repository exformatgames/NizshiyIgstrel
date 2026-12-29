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

/** Returns the displayed world attachment vectors, each length 3 (numbers or null). */
export function readWorldAttachment(attachment) {
    return {
        offset: readAttachmentVector(attachment, "world", "offset"),
        rotate: readAttachmentVector(attachment, "world", "rotate"),
    };
}

/**
 * Applies structured `attachment world` vectors to an attachment map.
 * `patch.offset` / `patch.rotate`: [x, y, z] numbers, or null/undefined to remove
 * (undefined keeps the current value). Partial vectors with null/NaN are rejected.
 * Other attachments and extra world fields (scale/bone) are preserved.
 */
export function updateWorldAttachment(current, patch = {}) {
    const base = isPlainObject(current) ? current : {};
    const world = normalizeAttachmentSpec(base.world ?? {});
    for (const key of ["offset", "rotate"]) {
        if (!(key in patch)) continue;
        const value = patch[key];
        if (value === null || value === undefined) {
            delete world[key];
            continue;
        }
        if (!Array.isArray(value) || value.length !== 3 || !value.every(isFiniteNumber)) {
            return {
                ok: false,
                error: `attachment world · ${key}: укажите все три координаты числами или оставьте поля пустыми.`,
            };
        }
        world[key] = value.slice();
    }
    const next = {};
    for (const [name, spec] of Object.entries(base)) {
        if (name === "world") continue;
        const clean = normalizeAttachmentSpec(spec);
        if (Object.keys(clean).length > 0) next[name] = clean;
    }
    if (Object.keys(world).length > 0) next.world = world;
    return {
        ok: true,
        attachment: Object.keys(next).length > 0 ? next : undefined,
    };
}
