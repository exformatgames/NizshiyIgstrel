/**
 * Математика привязки моделей Project Zomboid (attachment'ы, `Bip01_Prop1/2`).
 *
 * Конвенция — row-vector матрицы JOML/LWJGL в том виде, как они хранятся в PZ:
 * плоский массив из 16 чисел, строка r — элементы `m[r*4 .. r*4+3]`, трансляция
 * в последней строке (`m[12..14]`). Точка-строка умножается справа:
 *   v' = v * M,  (A*B) применяется как «сначала A, потом B».
 * Это та же раскладка, что `FrameTransformMatrix` в `.x` и `mulMat4` в `fbx.js`.
 *
 * `attachmentMatrixRow(att)` повторяет `ModelInstanceRenderData.makeAttachmentTransform`:
 *   m.translation(offset); m.rotateXYZ(degrees); m.scale(scale)
 * JOML домножает печатную матрицу слева, поэтому printed = S * R * T, и к точке
 * порядок применения — масштаб → поворот XYZ → перенос. `rotateXYZ` в JOML —
 * это `Rz_row * Ry_row * Rx_row` (НЕ порядок `Rx*Ry*Rz` из `fbx.js`).
 * Без scale (`includeScale: false`) получается `ModelInstance.getAttachmentMatrix`.
 *
 * Формула цепочки для оружия в руке (row-vector, родитель справа):
 *   p_world = p_mesh * S(weaponScale) * M(weaponAttachment)
 *                     * M(characterAttachment) * boneWorld * S(characterScale)
 * где `weaponScale` — `scale` модели из `models_*.txt` (например 0.01), а
 * `characterScale` (1.5 у персонажа в сцене PZ) применяется последней и потому
 * масштабирует и смещения attachment'ов, и длину оружия.
 */

import { parseModelScript } from "../base/item-scripts.js";

const DEG_TO_RAD = Math.PI / 180;

/** Единичная матрица 4x4 (row-vector, трансляция в строке 3). */
export function identity4() {
    return [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
}

/** Умножение row-vector матриц 4x4: (A*B) применяется к вектору-строке как v*A*B. */
export function mulMat4(a, b) {
    const out = new Array(16).fill(0);
    for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 4; col += 1) {
            let sum = 0;
            for (let k = 0; k < 4; k += 1) sum += a[row * 4 + k] * b[k * 4 + col];
            out[row * 4 + col] = sum;
        }
    }
    return out;
}

/** Точка (x, y, z) умножается на row-vector матрицу: возвращает [x', y', z']. */
export function transformPoint(m, x, y, z) {
    return [
        x * m[0] + y * m[4] + z * m[8] + m[12],
        x * m[1] + y * m[5] + z * m[9] + m[13],
        x * m[2] + y * m[6] + z * m[10] + m[14],
    ];
}

/** Транспонирование 4x4. */
export function transposeMat4(m) {
    const out = new Array(16);
    for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 4; col += 1) out[row * 4 + col] = m[col * 4 + row];
    }
    return out;
}

/** Матрица переноса (трансляция в последней строке). */
export function translationMatrix(x, y = 0, z = 0) {
    if (Array.isArray(x)) [x, y, z] = x;
    return [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        x, y, z, 1,
    ];
}

/**
 * Матрица масштаба. `scalingMatrix(s)` — равномерный, `scalingMatrix(sx, sy, sz)`
 * или `scalingMatrix([sx, sy, sz])` — покомпонентный.
 */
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

/** Right-handed поворот вокруг X в row-vector записи (градусы). */
export function rotationXRow(deg) {
    const rad = deg * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        1, 0, 0, 0,
        0, c, s, 0,
        0, -s, c, 0,
        0, 0, 0, 1,
    ];
}

/** Right-handed поворот вокруг Y в row-vector записи (градусы). */
export function rotationYRow(deg) {
    const rad = deg * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        c, 0, -s, 0,
        0, 1, 0, 0,
        s, 0, c, 0,
        0, 0, 0, 1,
    ];
}

/** Right-handed поворот вокруг Z в row-vector записи (градусы). */
export function rotationZRow(deg) {
    const rad = deg * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
        c, s, 0, 0,
        -s, c, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
}

/**
 * JOML `rotateXYZ(x, y, z)` в печатной/row-vector форме:
 * `Rz_row * Ry_row * Rx_row`. Принимает три угла в градусах или массив `[x, y, z]`.
 */
export function rotationXYZRow(xDeg, yDeg, zDeg) {
    if (Array.isArray(xDeg)) [xDeg, yDeg, zDeg] = xDeg;
    return mulMat4(mulMat4(rotationZRow(zDeg), rotationYRow(yDeg)), rotationXRow(xDeg));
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

/**
 * Матрица attachment'а по спеке из скрипта (`{offset, rotate, scale}`).
 * Повторяет `makeAttachmentTransform`: `S * R * T`, поэтому к точке порядок
 * применения — scale → rotateXYZ → translate.
 * `includeScale: false` отбрасывает `scale` (как `getAttachmentMatrix`).
 * Null/undefined спека даёт единичную матрицу.
 * @param {{offset?: number[], rotate?: number[], scale?: number}|null} attachment
 * @param {{includeScale?: boolean}} [options]
 * @returns {number[]}
 */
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

/** `ModelInstance.getAttachmentMatrix`: translation + rotateXYZ, без scale. */
export function getAttachmentMatrixRow(attachment) {
    return attachmentMatrixRow(attachment, { includeScale: false });
}

/** Ищет attachment по имени (точно, затем без учёта регистра). */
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

/**
 * Достаёт карту attachment'ов модели из текста скрипта PZ
 * (`models_characters.txt`, `models_*.txt`, `igstrel_models.txt`).
 * @param {string} source
 * @param {string} modelName
 * @returns {Record<string, {offset?: number[], rotate?: number[], scale?: number, bone?: string}>|null}
 */
export function modelAttachmentsFromScript(source, modelName) {
    if (typeof source !== "string" || typeof modelName !== "string" || modelName === "") return null;
    const { models } = parseModelScript(source);
    const exact = models.find((entry) => entry.name === modelName);
    if (exact) return exact.attachments;
    const lower = modelName.toLowerCase();
    const insensitive = models.find((entry) => entry.name.toLowerCase() === lower);
    return insensitive ? insensitive.attachments : null;
}

/**
 * Матрица attachment'а по имени; если его нет — единичная привязка и предупреждение
 * для UI (план, п. 2.3.3: «нет attachment Bip01_PropX → нулевое смещение + предупреждение»).
 * @param {Record<string, object>|null} attachments
 * @param {string} name
 * @param {{includeScale?: boolean}} [options]
 * @returns {{found: boolean, attachment: object|null, matrix: number[], warning: string|null}}
 */
export function resolveAttachmentMatrix(attachments, name, options = {}) {
    const attachment = findAttachment(attachments, name);
    if (!attachment) {
        return {
            found: false,
            attachment: null,
            matrix: identity4(),
            warning: `Нет attachment «${name}» — используется единичная привязка.`,
        };
    }
    return {
        found: true,
        attachment,
        matrix: attachmentMatrixRow(attachment, options),
        warning: null,
    };
}

/**
 * Собирает мировую матрицу оружия в руке / на поверхности (row-vector, родитель справа):
 * `S(weaponScale) * M(weaponAttachment) * M(characterAttachment) * bone * S(characterScale)`.
 * `characterAttachment` для руки — attachment `Bip01_Prop1/2` из `models_characters.txt`,
 * для слота `world` можно передать attachment `world` оружия как `characterAttachment`
 * с единичным bone. Если у оружия нет своего attachment'а, передайте `weaponAttachment: null`
 * (или результат `resolveAttachmentMatrix`).
 * @param {{
 *   weaponScale?: number,
 *   weaponAttachment?: object|null,
 *   characterAttachment?: object|null,
 *   bone?: number[]|null,
 *   characterScale?: number,
 * }} [options]
 * @returns {number[]}
 */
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
