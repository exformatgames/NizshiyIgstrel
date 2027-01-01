/**
 * Браузерная копия чистых row-vector преобразований PZ (без импорта серверных
 * модулей). Семантика совпадает с `src/preview/attachment-math.js`:
 *   - плоский массив 16 — row-vector, трансляция в последней строке (12..14);
 *   - точка: v' = v * M; композиция A*B — как `mulMat4`;
 *   - `attachmentMatrixRow(att)` = S * R * T (rotateXYZ = Rz * Ry * Rx);
 *   - цепочка оружия: S(weaponScale) * M(weaponAtt) * M(charAtt) * bone * S(characterScale).
 */

const DEG_TO_RAD = Math.PI / 180;

export function identity4() {
    return [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
}

export function mulMat4(a, b) {
    const out = new Array(16).fill(0);
    for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 4; col += 1) {
            let sum = 0;
            for (let k = 0; k < 4; k += 1) {
                sum += a[row * 4 + k] * b[k * 4 + col];
            }
            out[row * 4 + col] = sum;
        }
    }
    return out;
}

export function transformPoint(m, x, y, z) {
    return [
        x * m[0] + y * m[4] + z * m[8] + m[12],
        x * m[1] + y * m[5] + z * m[9] + m[13],
        x * m[2] + y * m[6] + z * m[10] + m[14],
    ];
}

export function translationMatrix(x, y = 0, z = 0) {
    if (Array.isArray(x)) [x, y, z] = x;
    return [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        x, y, z, 1,
    ];
}

export function scalingMatrix(x, y, z) {
    if (Array.isArray(x)) [x, y, z] = x;
    if (y === undefined) y = x;
    if (z === undefined) z = x;
    return [
        x, 0, 0, 0,
        0, y, 0, 0,
        0, 0, z, 0,
        0, 0, 0, 1,
    ];
}

/**
 * Отражение по X (row-vector): x' = -x. Нужно только для показа персонажа и
 * надетого на него оружия — исходные меши/кости PZ и attachment'ы не меняются.
 */
export function mirrorXMatrix() {
    return [
        -1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
}

export function rotationXRow(degrees) {
    const rad = degrees * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        1, 0, 0, 0,
        0, c, s, 0,
        0, -s, c, 0,
        0, 0, 0, 1,
    ];
}

export function rotationYRow(degrees) {
    const rad = degrees * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        c, 0, -s, 0,
        0, 1, 0, 0,
        s, 0, c, 0,
        0, 0, 0, 1,
    ];
}

export function rotationZRow(degrees) {
    const rad = degrees * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        c, s, 0, 0,
        -s, c, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
}

/** JOML rotateXYZ (row-vector): Rz * Ry * Rx. */
export function rotationXYZRow(xDegrees, yDegrees, zDegrees) {
    if (Array.isArray(xDegrees)) [xDegrees, yDegrees, zDegrees] = xDegrees;
    return mulMat4(mulMat4(rotationZRow(zDegrees), rotationYRow(yDegrees)), rotationXRow(xDegrees));
}

function readVector3(value, fallback) {
    if (!Array.isArray(value) || value.length < 3) return fallback.slice();
    const result = [Number(value[0]), Number(value[1]), Number(value[2])];
    return result.every(Number.isFinite) ? result : fallback.slice();
}

function readScale3(value) {
    if (typeof value === "number" && Number.isFinite(value)) return [value, value, value];
    if (Array.isArray(value) && value.length >= 3) {
        const result = [Number(value[0]), Number(value[1]), Number(value[2])];
        if (result.every(Number.isFinite)) return result;
    }
    return [1, 1, 1];
}

/** `makeAttachmentTransform`: S * R * T (scale -> rotateXYZ -> translate). */
export function attachmentMatrixRow(attachment, { includeScale = true } = {}) {
    if (!attachment || typeof attachment !== "object") return identity4();
    const offset = readVector3(attachment.offset, [0, 0, 0]);
    const rotate = readVector3(attachment.rotate, [0, 0, 0]);
    const rotation = rotationXYZRow(rotate[0], rotate[1], rotate[2]);
    const translation = translationMatrix(offset[0], offset[1], offset[2]);
    const linear = includeScale
        ? mulMat4(scalingMatrix(readScale3(attachment.scale)), rotation)
        : rotation;
    return mulMat4(linear, translation);
}

export function findAttachment(attachments, name) {
    if (!attachments || typeof attachments !== "object" || typeof name !== "string" || name === "") {
        return null;
    }
    if (Object.prototype.hasOwnProperty.call(attachments, name)) return attachments[name] ?? null;
    const lower = name.toLowerCase();
    for (const [key, value] of Object.entries(attachments)) {
        if (key.toLowerCase() === lower) return value ?? null;
    }
    return null;
}

/** S(weaponScale) * M(weaponAtt) * M(charAtt) * bone * S(characterScale). */
export function composeAttachmentChain({
    weaponScale = 1,
    weaponAttachment = null,
    characterAttachment = null,
    bone = null,
    characterScale = 1,
} = {}) {
    let matrix = scalingMatrix(weaponScale);
    matrix = mulMat4(matrix, attachmentMatrixRow(weaponAttachment));
    matrix = mulMat4(matrix, attachmentMatrixRow(characterAttachment));
    if (bone) matrix = mulMat4(matrix, bone);
    if (characterScale !== 1) matrix = mulMat4(matrix, scalingMatrix(characterScale));
    return matrix;
}
