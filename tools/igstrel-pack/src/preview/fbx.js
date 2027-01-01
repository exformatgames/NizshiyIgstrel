/**
 * Минимальный парсер бинарного FBX 7.x (статические меши).
 *
 * Поддерживает: Vertices, PolygonVertexIndex (с триангуляцией веером),
 * LayerElementNormal/LayerElementUV (ByPolygonVertex/ByVertice/ByPolygon/AllSame,
 * Direct/IndexToDirect), LayerElementMaterial, иерархию Model (Lcl Translation/
 * Rotation/Scaling), Material и Texture через Connections. Сжатые массивы
 * распаковываются встроенным node:zlib.
 *
 * Результат: меши уже развёрнуты в неиндексированные треугольники (вершины
 * продублированы на угол, позиции/нормали — в мировых координатах модели FBX,
 * с учётом родительских Model и масштабов), пригодные для three.js без
 * дополнительной обработки.
 */

import { inflateSync } from "node:zlib";

const FBX_MAGIC = Buffer.from("Kaydara FBX Binary  \x00\x1a\x00", "latin1");
const SUPPORTED_MIN_VERSION = 7000;

export class FbxError extends Error {
    constructor(message) {
        super(message);
        this.name = "FbxError";
    }
}

function isAsciiFbx(buffer) {
    const head = buffer.subarray(0, Math.min(buffer.length, 64)).toString("latin1");
    return head.includes("FBX") && (head.includes("project file") || head.startsWith("; FBX"));
}

function parseArrayProperty(type, buffer, offset) {
    const length = buffer.readUInt32LE(offset);
    const encoding = buffer.readUInt32LE(offset + 4);
    const compressedLength = buffer.readUInt32LE(offset + 8);
    offset += 12;
    if (offset + compressedLength > buffer.length) {
        throw new FbxError("Обрезанный массив в FBX");
    }
    let raw = buffer.subarray(offset, offset + compressedLength);
    offset += compressedLength;
    if (encoding === 1) {
        try {
            raw = inflateSync(raw);
        } catch (error) {
            throw new FbxError(`Не удалось распаковать массив FBX (${error.message})`);
        }
    } else if (encoding !== 0) {
        throw new FbxError(`Неизвестное сжатие массива FBX: ${encoding}`);
    }
    const elemSize = { f: 4, d: 8, l: 8, i: 4, b: 1 }[type];
    if (raw.length < length * elemSize) {
        throw new FbxError("Недостаточно данных для массива FBX");
    }
    let value;
    if (type === "f") {
        value = new Float32Array(length);
        for (let i = 0; i < length; i += 1) value[i] = raw.readFloatLE(i * 4);
    } else if (type === "d") {
        value = new Float64Array(length);
        for (let i = 0; i < length; i += 1) value[i] = raw.readDoubleLE(i * 8);
    } else if (type === "i") {
        value = new Int32Array(length);
        for (let i = 0; i < length; i += 1) value[i] = raw.readInt32LE(i * 4);
    } else if (type === "l") {
        value = new Float64Array(length);
        for (let i = 0; i < length; i += 1) value[i] = Number(raw.readBigInt64LE(i * 8));
    } else {
        value = new Uint8Array(length);
        for (let i = 0; i < length; i += 1) value[i] = raw[i];
    }
    return { value, offset };
}

function parseProperties(buffer, offset, count) {
    const properties = [];
    for (let i = 0; i < count; i += 1) {
        if (offset >= buffer.length) throw new FbxError("Обрезанный список свойств FBX");
        const type = String.fromCharCode(buffer[offset]);
        offset += 1;
        let value;
        switch (type) {
            case "Y":
                value = buffer.readInt16LE(offset);
                offset += 2;
                break;
            case "C":
                value = buffer.readUInt8(offset) !== 0;
                offset += 1;
                break;
            case "I":
                value = buffer.readInt32LE(offset);
                offset += 4;
                break;
            case "F":
                value = buffer.readFloatLE(offset);
                offset += 4;
                break;
            case "D":
                value = buffer.readDoubleLE(offset);
                offset += 8;
                break;
            case "L":
                value = Number(buffer.readBigInt64LE(offset));
                offset += 8;
                break;
            case "S": {
                const length = buffer.readUInt32LE(offset);
                offset += 4;
                if (offset + length > buffer.length) throw new FbxError("Обрезанная строка FBX");
                value = buffer.subarray(offset, offset + length).toString("utf8");
                offset += length;
                break;
            }
            case "R": {
                const length = buffer.readUInt32LE(offset);
                offset += 4;
                if (offset + length > buffer.length) throw new FbxError("Обрезанные бинарные данные FBX");
                value = Buffer.from(buffer.subarray(offset, offset + length));
                offset += length;
                break;
            }
            case "f":
            case "d":
            case "l":
            case "i":
            case "b": {
                const parsed = parseArrayProperty(type, buffer, offset);
                value = parsed.value;
                offset = parsed.offset;
                break;
            }
            default:
                throw new FbxError(`Неподдерживаемый тип свойства FBX: ${type}`);
        }
        properties.push({ type, value });
    }
    return { properties, offset };
}

function parseNode(buffer, offset, version, depth = 0) {
    if (depth > 256) throw new FbxError("Слишком глубокая вложенность узлов FBX");
    if (offset + 13 > buffer.length) return null;
    const endOffset = buffer.readUInt32LE(offset);
    if (endOffset === 0) return null;
    if (endOffset > buffer.length || endOffset <= offset) {
        throw new FbxError(`Некорректный конец узла FBX (${endOffset})`);
    }
    const numProperties = buffer.readUInt32LE(offset + 4);
    const propertyLength = buffer.readUInt32LE(offset + 8);
    const nameLength = buffer[offset + 12];
    const nameStart = offset + 13;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > endOffset) throw new FbxError("Имя узла FBX выходит за границы узла");
    const name = buffer.subarray(nameStart, nameEnd).toString("utf8");
    const propsStart = nameEnd;
    const propsEnd = propsStart + propertyLength;
    if (propsEnd > endOffset) throw new FbxError("Свойства узла FBX выходят за границы узла");
    const parsed = parseProperties(buffer, propsStart, numProperties);
    let cursor = parsed.offset;
    const children = [];
    while (cursor < endOffset) {
        const child = parseNode(buffer, cursor, version, depth + 1);
        if (!child) break;
        // Узел верхнего уровня следующего соседа читается по его endOffset.
        children.push(child.node);
        if (child.endOffset <= cursor) throw new FbxError("Нулевой размер дочернего узла FBX");
        cursor = child.endOffset;
    }
    return { node: { name, properties: parsed.properties, children }, endOffset };
}

function parseFbxTree(buffer) {
    if (!Buffer.isBuffer(buffer)) {
        if (buffer instanceof Uint8Array) buffer = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
        else throw new FbxError("Ожидается Buffer с содержимым FBX");
    }
    if (buffer.length >= FBX_MAGIC.length && buffer.subarray(0, FBX_MAGIC.length).equals(FBX_MAGIC)) {
        // ok
    } else if (isAsciiFbx(buffer)) {
        throw new FbxError("Поддерживается только бинарный FBX (ASCII FBX не поддерживается; пересохраните как Binary FBX)");
    } else {
        throw new FbxError("Файл не является бинарным FBX (нет сигнатуры Kaydara FBX Binary)");
    }
    if (buffer.length < 27) throw new FbxError("Обрезанный заголовок FBX");
    const version = buffer.readUInt32LE(23);
    if (version < SUPPORTED_MIN_VERSION) {
        throw new FbxError(`Неподдерживаемая версия FBX ${version}; нужен бинарный FBX 7.x (например, 7400)`);
    }
    let cursor = 27;
    const roots = [];
    while (cursor + 13 <= buffer.length) {
        const parsed = parseNode(buffer, cursor, version);
        if (!parsed) break;
        if (parsed.endOffset <= cursor) throw new FbxError("Нулевой размер узла FBX");
        roots.push(parsed.node);
        cursor = parsed.endOffset;
    }
    return { version, roots };
}

function findChild(node, name) {
    return node?.children.find((child) => child.name === name) ?? null;
}

function findChildren(node, name) {
    return node?.children.filter((child) => child.name === name) ?? [];
}

function findPath(node, ...names) {
    let current = node;
    for (const name of names) {
        current = findChild(current, name);
        if (!current) return null;
    }
    return current;
}

function propValue(node, index = 0) {
    return node?.properties[index]?.value;
}

function cleanName(raw) {
    if (typeof raw !== "string") return "";
    const nul = raw.indexOf("\u0000");
    return (nul >= 0 ? raw.slice(0, nul) : raw).trim();
}

function parseProperties70(node) {
    const map = new Map();
    const props70 = findChild(node, "Properties70");
    if (!props70) return map;
    for (const p of findChildren(props70, "P")) {
        const name = p.properties[0]?.value;
        if (typeof name !== "string") continue;
        map.set(name, p.properties.slice(4).map((prop) => prop.value));
    }
    return map;
}

function vec3(map, key, fallback) {
    const values = map.get(key);
    if (!values || values.length < 3) return fallback;
    const result = [Number(values[0]), Number(values[1]), Number(values[2])];
    return result.some((value) => !Number.isFinite(value)) ? fallback : result;
}

function identity4() {
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/** Умножение row-vector матриц 4x4: (A*B) применяется к вектору-строке как v*A*B. */
function mulMat4(a, b) {
    const out = new Array(16).fill(0);
    for (let i = 0; i < 4; i += 1) {
        for (let j = 0; j < 4; j += 1) {
            let sum = 0;
            for (let k = 0; k < 4; k += 1) sum += a[i * 4 + k] * b[k * 4 + j];
            out[i * 4 + j] = sum;
        }
    }
    return out;
}

/** Матрица FBX (row-vector): v' = v * S * R * T, трансляция в 4-й строке. */
function composeLocal(t, rDeg, s) {
    const rx = (rDeg[0] * Math.PI) / 180;
    const ry = (rDeg[1] * Math.PI) / 180;
    const rz = (rDeg[2] * Math.PI) / 180;
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    // Right-handed повороты вокруг X, Y, Z (row-vector). Порядок FBX XYZ: v*Rx*Ry*Rz.
    const mx = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
    const my = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
    const mz = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const r = mulMat4(mulMat4(mx, my), mz);
    const scale = [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1];
    const translation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1];
    return mulMat4(mulMat4(scale, r), translation);
}

function transformPoint(m, x, y, z) {
    return [
        x * m[0] + y * m[4] + z * m[8] + m[12],
        x * m[1] + y * m[5] + z * m[9] + m[13],
        x * m[2] + y * m[6] + z * m[10] + m[14],
    ];
}

function invertMat3(m) {
    // m — 3x3 row-major.
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h;
    const B = -(d * i - f * g);
    const C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    const inv = [
        A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
        B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
        C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
    ];
    return inv;
}

/**
 * Нормаль (row-vector) преобразуется как n * (M_lin^{-1})^T.
 * Возвращает функцию transformNormal(nx, ny, nz) -> [x, y, z] (нормировано).
 */
function makeNormalTransform(m) {
    const inv = invertMat3([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
    if (!inv) {
        return (nx, ny, nz) => {
            const len = Math.hypot(nx, ny, nz) || 1;
            return [nx / len, ny / len, nz / len];
        };
    }
    // (inv)^T: out_j = sum_i n_i * inv[i][j]? n' = n * inv^T => n'_j = sum_i n_i * inv^T_{i,j} = sum_i n_i * inv_{j,i}
    return (nx, ny, nz) => {
        const x = nx * inv[0] + ny * inv[1] + nz * inv[2];
        const y = nx * inv[3] + ny * inv[4] + nz * inv[5];
        const z = nx * inv[6] + ny * inv[7] + nz * inv[8];
        const len = Math.hypot(x, y, z) || 1;
        return [x / len, y / len, z / len];
    };
}

function readLayer(node, dataName, indexName) {
    if (!node) return null;
    const mapping = String(propValue(findChild(node, "MappingInformationType"), 0) ?? "");
    const reference = String(propValue(findChild(node, "ReferenceInformationType"), 0) ?? "");
    const data = findChild(node, dataName)?.properties[0]?.value;
    const index = findChild(node, indexName)?.properties[0]?.value;
    if (!data) return null;
    return {
        mapping,
        reference,
        data,
        index: index ?? null,
    };
}

function resolveByVertexOrCorner(layer, vertexIndex, cornerIndex, polygonIndex, componentCount) {
    const { mapping, reference, data, index } = layer;
    let slot;
    if (mapping === "ByPolygonVertex") {
        slot = cornerIndex;
    } else if (mapping === "ByVertice" || mapping === "ByVertex" || mapping === "ByControlPoint") {
        slot = vertexIndex;
    } else if (mapping === "ByPolygon") {
        slot = polygonIndex;
    } else if (mapping === "AllSame") {
        slot = 0;
    } else {
        return null;
    }
    let dataIndex = slot;
    if (reference === "IndexToDirect" || index) {
        if (!index || slot >= index.length) return null;
        dataIndex = index[slot];
    }
    if (reference === "Direct" && !index) {
        dataIndex = slot;
    }
    if (dataIndex < 0 || dataIndex * componentCount + componentCount > data.length) return null;
    const base = dataIndex * componentCount;
    const result = new Array(componentCount);
    for (let c = 0; c < componentCount; c += 1) result[c] = data[base + c];
    return result;
}

function fallbackNormal(p0, p1, p2) {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
        nx /= len;
        ny /= len;
        nz /= len;
    } else {
        nx = 0;
        ny = 1;
        nz = 0;
    }
    return [nx, ny, nz];
}

function buildGeometryRender(geometryNode, worldMatrix, options = {}) {
    const vertices = findChild(geometryNode, "Vertices")?.properties[0]?.value;
    const pvi = findChild(geometryNode, "PolygonVertexIndex")?.properties[0]?.value;
    if (!vertices || !pvi) {
        return { skippable: true, reason: "нет Vertices/PolygonVertexIndex" };
    }
    const sourceVertexCount = Math.floor(vertices.length / 3);
    if (sourceVertexCount === 0 || pvi.length === 0) {
        return { skippable: true, reason: "пустая геометрия" };
    }
    const polygonVertexCount = pvi.length;
    // Разбиваем PolygonVertexIndex на полигоны; cornerIndex — позиция в общем потоке углов.
    const polygons = [];
    let current = [];
    for (let i = 0; i < pvi.length; i += 1) {
        let index = pvi[i];
        let closes = false;
        if (index < 0) {
            index = ~index;
            closes = true;
        }
        if (index < 0 || index >= sourceVertexCount) {
            throw new FbxError(`Индекс вершины ${index} вне диапазона (${sourceVertexCount}) в геометрии ${cleanName(propValue(geometryNode, 1))}`);
        }
        // corner — абсолютная позиция угла в потоке PolygonVertexIndex (для ByPolygonVertex).
        current.push({ vertex: index, corner: i });
        if (closes) {
            polygons.push(current);
            current = [];
        }
    }
    if (polygons.length === 0) return { skippable: true, reason: "нет полигонов" };

    const layers = findChildren(geometryNode, "LayerElementNormal");
    const normalLayer = layers.length ? readLayer(layers[0], "Normals", "NormalsIndex") : null;
    const uvLayers = findChildren(geometryNode, "LayerElementUV");
    const uvLayer = uvLayers.length ? readLayer(uvLayers[0], "UV", "UVIndex") : null;
    const materialLayerNode = findChildren(geometryNode, "LayerElementMaterial")[0] ?? null;
    const materialMapping = String(propValue(findChild(materialLayerNode, "MappingInformationType"), 0) ?? "");
    const materialIndexes = findChild(materialLayerNode, "Materials")?.properties[0]?.value ?? null;

    const transformNormal = makeNormalTransform(worldMatrix);
    const positions = [];
    const normals = [];
    const uvs = uvLayer ? [] : null;
    const indices = [];
    const groups = [];
    let triangleCount = 0;

    polygons.forEach((polygon, polygonIndex) => {
        if (polygon.length < 3) return;
        let materialSlot = 0;
        if (materialIndexes && materialIndexes.length) {
            if (materialMapping === "ByPolygon" && polygonIndex < materialIndexes.length) {
                materialSlot = materialIndexes[polygonIndex];
            } else if (materialIndexes.length > 0) {
                materialSlot = materialIndexes[0];
            }
        }
        for (let i = 1; i + 1 < polygon.length; i += 1) {
            const corners = [polygon[0], polygon[i], polygon[i + 1]];
            const triWorld = [];
            const outVertexBase = positions.length / 3;
            for (const corner of corners) {
                const vi = corner.vertex;
                const p = transformPoint(
                    worldMatrix,
                    vertices[vi * 3],
                    vertices[vi * 3 + 1],
                    vertices[vi * 3 + 2],
                );
                triWorld.push(p);
                positions.push(p[0], p[1], p[2]);
            }
            let fallback = null;
            let cornerOffset = 0;
            for (const corner of corners) {
                const vi = corner.vertex;
                let normal = null;
                if (normalLayer) {
                    const raw = resolveByVertexOrCorner(normalLayer, vi, corner.corner, polygonIndex, 3);
                    if (raw) normal = transformNormal(raw[0], raw[1], raw[2]);
                }
                if (!normal) {
                    if (!fallback) {
                        fallback = fallbackNormal(triWorld[0], triWorld[1], triWorld[2]);
                        fallback = transformNormal(fallback[0], fallback[1], fallback[2]);
                    }
                    normal = fallback;
                }
                normals.push(normal[0], normal[1], normal[2]);
                if (uvs) {
                    let uv = null;
                    if (uvLayer) uv = resolveByVertexOrCorner(uvLayer, vi, corner.corner, polygonIndex, 2);
                    if (uv) uvs.push(uv[0], uv[1]);
                    else uvs.push(0, 0);
                }
                indices.push(outVertexBase + cornerOffset);
                cornerOffset += 1;
            }
            if (groups.length === 0 || groups[groups.length - 1].materialSlot !== materialSlot) {
                groups.push({ materialSlot, start: triangleCount * 3, count: 3 });
            } else {
                groups[groups.length - 1].count += 3;
            }
            triangleCount += 1;
        }
    });

    if (triangleCount === 0) return { skippable: true, reason: "нет треугольников" };
    if (options.maxTriangles && triangleCount > options.maxTriangles) {
        throw new FbxError(`Слишком большой меш FBX: ${triangleCount} треугольников`);
    }
    return {
        skippable: false,
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        uvs: uvs ? new Float32Array(uvs) : null,
        indices: new Uint32Array(indices),
        sourceVertexCount,
        polygonCount: polygons.length,
        triangleCount,
        groups,
    };
}

function boundsOfPositions(positions) {
    if (!positions.length) return { min: [0, 0, 0], max: [0, 0, 0] };
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
        for (let axis = 0; axis < 3; axis += 1) {
            const value = positions[i + axis];
            if (value < min[axis]) min[axis] = value;
            if (value > max[axis]) max[axis] = value;
        }
    }
    return { min, max };
}

const SUPPORTED_MESH_CLASS = "Mesh";

// Row-vector зеркало Z: (x, y, z) -> (x, y, -z). Повторяет MAKE_LEFT_HANDED,
// с которым Assimp/Project Zomboid загружает FBX: PZ-мир = мировой FBX с
// отрицанием Z. Для .x зеркало не нужно — .x уже в левосторонних осях PZ.
const PZ_MIRROR_Z = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, -1, 0,
    0, 0, 0, 1,
];

/**
 * Разбирает бинарный FBX 7.x и возвращает статические меши, готовые для рендера.
 * @param {Buffer|Uint8Array} buffer
 * @param {{maxTriangles?: number, pzAxes?: boolean}} [options]
 *   `pzAxes: true` — координаты как в мире Project Zomboid (Assimp
 *   `MAKE_LEFT_HANDED`): мировая матрица FBX с зеркалом Z, pz = (x, y, -z).
 *   Сверено с Assimp/`FileTask_LoadMesh.loadFBX` на `igstrel_base_rifle_v0_8.fbx`:
 *   bbox PZ x[-0.3344, 1.1909] y[-3.3265, 5.3993] z[-39.9795, 14.6129]
 *   (ствол вдоль −Z, масштаб ×100 из узла Body1), тогда как без `pzAxes` —
 *   z[-14.6129, 39.9795]. У `.x` (M16_Rifle) оси компилируются без зеркала
 *   (ствол +Y, bbox совпадает с Assimp).
 * @returns {{
 *   version: number,
 *   meshes: Array<{
 *     name: string,
 *     geometryName: string,
 *     materialName: string|null,
 *     texture: string|null,
 *     positions: Float32Array,
 *     normals: Float32Array,
 *     uvs: Float32Array|null,
 *     indices: Uint32Array,
 *     groups: Array<{materialSlot: number, materialName: string|null, texture: string|null, start: number, count: number}>,
 *     transform: number[],
 *     sourceVertexCount: number,
 *     polygonCount: number,
 *     triangleCount: number,
 *     bounds: {min: number[], max: number[]},
 *   }>,
 *   bounds: {min: number[], max: number[]},
 *   warnings: string[],
 * }}
 */
export function parseFbx(buffer, options = {}) {
    const { pzAxes = false } = options;
    const { version, roots } = parseFbxTree(buffer);
    const objectsNode = roots.find((node) => node.name === "Objects");
    const connectionsNode = roots.find((node) => node.name === "Connections");
    if (!objectsNode) throw new FbxError("В FBX нет раздела Objects");

    const objects = new Map();
    for (const node of objectsNode.children) {
        const id = propValue(node, 0);
        if (typeof id !== "number") continue;
        const object = {
            id,
            kind: node.name,
            rawName: propValue(node, 1),
            name: cleanName(propValue(node, 1)),
            className: typeof propValue(node, 2) === "string" ? propValue(node, 2) : "",
            node,
        };
        objects.set(id, object);
    }

    const connections = [];
    for (const conn of findChildren(connectionsNode, "C")) {
        const type = propValue(conn, 0);
        const child = propValue(conn, 1);
        const parent = propValue(conn, 2);
        const property = propValue(conn, 3);
        if (typeof child !== "number" || typeof parent !== "number") continue;
        connections.push({ type, child, parent, property });
    }

    const modelParent = new Map();
    const modelGeometry = new Map();
    const modelMaterials = new Map();
    const materialTextures = new Map();
    const videoByTexture = new Map();
    const skinnedGeometries = new Set();
    for (const conn of connections) {
        const child = objects.get(conn.child);
        const parent = objects.get(conn.parent);
        if (!child) continue;
        if (child.kind === "Deformer" && parent?.kind === "Geometry") {
            // Skin-деформер на геометрии: FBX с ригом/скиннингом — показываем меш
            // в статической (bind) позе без скелета, с предупреждением в диагностике.
            skinnedGeometries.add(parent.id);
        }
        if (child.kind === "Model" && parent?.kind === "Model") {
            modelParent.set(child.id, parent.id);
        } else if (child.kind === "Geometry" && parent?.kind === "Model") {
            if (!modelGeometry.has(parent.id)) modelGeometry.set(parent.id, []);
            modelGeometry.get(parent.id).push(child.id);
        } else if (child.kind === "Material" && parent?.kind === "Model") {
            if (!modelMaterials.has(parent.id)) modelMaterials.set(parent.id, []);
            if (!modelMaterials.get(parent.id).includes(child.id)) modelMaterials.get(parent.id).push(child.id);
        } else if (child.kind === "Texture" && parent?.kind === "Material") {
            if (!materialTextures.has(parent.id)) materialTextures.set(parent.id, []);
            if (!materialTextures.get(parent.id).includes(child.id)) materialTextures.get(parent.id).push(child.id);
        } else if (child.kind === "Video" && parent?.kind === "Texture") {
            videoByTexture.set(parent.id, child.id);
        }
    }

    const textureFileName = (object) => {
        const node = object.node;
        const direct = propValue(findChild(node, "RelativeFilename"), 0)
            ?? propValue(findChild(node, "FileName"), 0)
            ?? propValue(findChild(node, "TextureName"), 0);
        if (typeof direct === "string" && direct.trim()) return direct.trim();
        const videoId = videoByTexture.get(object.id);
        const video = videoId !== undefined ? objects.get(videoId) : null;
        if (video) {
            const fromVideo = propValue(findChild(video.node, "RelativeFilename"), 0)
                ?? propValue(findChild(video.node, "FileName"), 0);
            if (typeof fromVideo === "string" && fromVideo.trim()) return fromVideo.trim();
        }
        return null;
    };

    const materialInfo = new Map();
    for (const object of objects.values()) {
        if (object.kind !== "Material") continue;
        const textureIds = materialTextures.get(object.id) ?? [];
        let texture = null;
        for (const textureId of textureIds) {
            const textureObject = objects.get(textureId);
            if (textureObject) {
                texture = textureFileName(textureObject);
                if (texture) break;
            }
        }
        materialInfo.set(object.id, { id: object.id, name: object.name || null, texture });
    }

    const worldMatrixCache = new Map();
    const localMatrix = (modelObject) => {
        const props = parseProperties70(modelObject.node);
        const t = vec3(props, "Lcl Translation", [0, 0, 0]);
        const r = vec3(props, "Lcl Rotation", [0, 0, 0]);
        const s = vec3(props, "Lcl Scaling", [1, 1, 1]);
        return composeLocal(t, r, s);
    };
    const worldMatrix = (modelId, guard = new Set()) => {
        if (worldMatrixCache.has(modelId)) return worldMatrixCache.get(modelId);
        const modelObject = objects.get(modelId);
        if (!modelObject || guard.has(modelId)) return identity4();
        guard.add(modelId);
        const local = localMatrix(modelObject);
        const parentId = modelParent.get(modelId);
        const world = parentId === undefined ? local : mulMat4(local, worldMatrix(parentId, guard));
        guard.delete(modelId);
        worldMatrixCache.set(modelId, world);
        return world;
    };
    const finalMatrix = (modelId) => {
        const world = worldMatrix(modelId);
        return pzAxes ? mulMat4(world, PZ_MIRROR_Z) : world;
    };

    const meshes = [];
    const warnings = [];
    const emittedGeometries = new Set();
    const modelEntries = [...objects.values()].filter((object) => object.kind === "Model");
    for (const modelObject of modelEntries) {
        const geometryIds = modelGeometry.get(modelObject.id) ?? [];
        if (geometryIds.length === 0) continue;
        const materialIds = modelMaterials.get(modelObject.id) ?? [];
        const modelMaterialsResolved = materialIds.map((id) => materialInfo.get(id) ?? {
            id,
            name: objects.get(id)?.name ?? null,
            texture: null,
        });
        for (const geometryId of geometryIds) {
            const geometryObject = objects.get(geometryId);
            if (!geometryObject) continue;
            emittedGeometries.add(geometryId);
            if (geometryObject.className && geometryObject.className !== SUPPORTED_MESH_CLASS) {
                warnings.push(`Геометрия «${geometryObject.name}» имеет тип «${geometryObject.className}» и пропущена (поддерживаются только Mesh).`);
                continue;
            }
            let built;
            try {
                built = buildGeometryRender(geometryObject.node, finalMatrix(modelObject.id), options);
            } catch (error) {
                if (error instanceof FbxError) throw error;
                throw new FbxError(`Ошибка геометрии «${geometryObject.name}»: ${error.message}`);
            }
            if (built.skippable) {
                warnings.push(`Геометрия «${geometryObject.name || modelObject.name}» пропущена: ${built.reason}.`);
                continue;
            }
            if (skinnedGeometries.has(geometryId)) {
                const skinnedWarning = `Геометрия «${geometryObject.name || modelObject.name}» — скиннированный FBX: показана в bind-позе без скелета (нужен статический FBX).`;
                if (!warnings.includes(skinnedWarning)) warnings.push(skinnedWarning);
            }
            const groups = built.groups.map((group) => {
                const material = modelMaterialsResolved[group.materialSlot] ?? null;
                return {
                    materialSlot: group.materialSlot,
                    materialName: material?.name ?? null,
                    texture: material?.texture ?? null,
                    start: group.start,
                    count: group.count,
                };
            });
            const firstMaterial = groups.find((group) => group.materialSlot === 0) ?? groups[0] ?? null;
            const firstWithTexture = groups.find((group) => group.texture) ?? null;
            meshes.push({
                name: modelObject.name || geometryObject.name || "Mesh",
                geometryName: geometryObject.name || "",
                materialName: firstMaterial?.materialName ?? null,
                texture: firstMaterial?.texture ?? firstWithTexture?.texture ?? null,
                positions: built.positions,
                normals: built.normals,
                uvs: built.uvs,
                indices: built.indices,
                groups,
                transform: finalMatrix(modelObject.id).slice(),
                sourceVertexCount: built.sourceVertexCount,
                polygonCount: built.polygonCount,
                triangleCount: built.triangleCount,
                bounds: boundsOfPositions(built.positions),
            });
        }
    }

    // Геометрии без привязанной Model (редкий случай) — выводим с единичной матрицей.
    for (const object of objects.values()) {
        if (object.kind !== "Geometry" || emittedGeometries.has(object.id)) continue;
        if (object.className && object.className !== SUPPORTED_MESH_CLASS) continue;
        const built = buildGeometryRender(object.node, pzAxes ? PZ_MIRROR_Z.slice() : identity4(), options);
        if (built.skippable) {
            if (built.reason !== "пустая геометрия") {
                warnings.push(`Геометрия «${object.name}» пропущена: ${built.reason}.`);
            }
            continue;
        }
        if (skinnedGeometries.has(object.id)) {
            const skinnedWarning = `Геометрия «${object.name || "Mesh"}» — скиннированный FBX: показана в bind-позе без скелета (нужен статический FBX).`;
            if (!warnings.includes(skinnedWarning)) warnings.push(skinnedWarning);
        }
        meshes.push({
            name: object.name || "Mesh",
            geometryName: object.name || "",
            materialName: null,
            texture: null,
            positions: built.positions,
            normals: built.normals,
            uvs: built.uvs,
            indices: built.indices,
            groups: built.groups.map((group) => ({
                materialSlot: group.materialSlot,
                materialName: null,
                texture: null,
                start: group.start,
                count: group.count,
            })),
            transform: pzAxes ? PZ_MIRROR_Z.slice() : identity4(),
            sourceVertexCount: built.sourceVertexCount,
            polygonCount: built.polygonCount,
            triangleCount: built.triangleCount,
            bounds: boundsOfPositions(built.positions),
        });
    }

    if (meshes.length === 0) {
        throw new FbxError("В FBX не найдено ни одного статического меша с треугольниками");
    }

    const allPositions = [];
    for (const mesh of meshes) allPositions.push(...mesh.positions);
    return {
        version,
        meshes,
        bounds: boundsOfPositions(allPositions),
        warnings,
    };
}

/** Быстрая проверка, что буфер начинается с сигнатуры бинарного FBX. */
export function isBinaryFbx(buffer) {
    if (!buffer || buffer.length < FBX_MAGIC.length) return false;
    return Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength)
        .subarray(0, FBX_MAGIC.length)
        .equals(FBX_MAGIC);
}
