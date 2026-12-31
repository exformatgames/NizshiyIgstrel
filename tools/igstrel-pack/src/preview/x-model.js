/**
 * Парсер текстового DirectX .x (Project Zomboid, `xof 0303txt 0032`).
 *
 * Поддерживает: Frame/FrameTransformMatrix, Mesh, MeshNormals,
 * MeshTextureCoords, MeshMaterialList/Material/TextureFilename, SkinWeights,
 * AnimationSet (первый ключ каждого канала) и AnimTicksPerSecond.
 * Матрицы возвращаются как есть, row-major (row-vector DirectX, v' = v * M),
 * без перевода в three.js — конвертация делается на слое сцены/математики.
 */

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const NUMBER_RE = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

export class XModelError extends Error {
    constructor(message, line) {
        super(line ? `${message} (строка ${line})` : message);
        this.name = "XModelError";
        this.line = line ?? null;
    }
}

function isDelimiter(ch) {
    return ch === undefined || /\s/.test(ch) || ch === "{" || ch === "}" || ch === ";" || ch === "," || ch === '"';
}

function tokenize(text) {
    const tokens = [];
    let i = 0;
    let line = 1;
    const n = text.length;
    while (i < n) {
        const ch = text[i];
        if (ch === "\n") {
            line += 1;
            i += 1;
            continue;
        }
        if (/\s/.test(ch)) {
            i += 1;
            continue;
        }
        if (ch === "/" && text[i + 1] === "/") {
            while (i < n && text[i] !== "\n") i += 1;
            continue;
        }
        if (ch === "/" && text[i + 1] === "*") {
            const end = text.indexOf("*/", i + 2);
            if (end < 0) throw new XModelError("Незакрытый комментарий /*", line);
            for (let k = i; k < end; k += 1) {
                if (text[k] === "\n") line += 1;
            }
            i = end + 2;
            continue;
        }
        if (ch === "{" || ch === "}" || ch === ";" || ch === ",") {
            tokens.push({ type: ch, value: ch, line });
            i += 1;
            continue;
        }
        if (ch === '"') {
            let j = i + 1;
            let value = "";
            while (j < n && text[j] !== '"') {
                if (text[j] === "\\" && j + 1 < n) {
                    value += text[j + 1];
                    j += 2;
                } else {
                    value += text[j];
                    j += 1;
                }
            }
            if (j >= n) throw new XModelError("Незакрытая строка", line);
            tokens.push({ type: "string", value, line });
            i = j + 1;
            continue;
        }
        NUMBER_RE.lastIndex = i;
        const num = NUMBER_RE.exec(text);
        if (num && num.index === i && (ch === "-" || ch === "+" || ch === "." || (ch >= "0" && ch <= "9"))) {
            // Слово, начинающееся с цифры и содержащее буквы (например, 0303txt), — это word.
            let j = i;
            while (j < n && !isDelimiter(text[j])) j += 1;
            const raw = text.slice(i, j);
            if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(raw)) {
                tokens.push({ type: "number", value: Number(raw), line });
            } else {
                tokens.push({ type: "word", value: raw, line });
            }
            i = j;
            continue;
        }
        let j = i;
        while (j < n && !isDelimiter(text[j])) j += 1;
        if (j === i) throw new XModelError(`Неожиданный символ ${JSON.stringify(ch)}`, line);
        tokens.push({ type: "word", value: text.slice(i, j), line });
        i = j;
    }
    return tokens;
}

class TokenStream {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
    }

    eof() {
        return this.pos >= this.tokens.length;
    }

    peek(offset = 0) {
        return this.tokens[this.pos + offset] ?? null;
    }

    next() {
        const token = this.tokens[this.pos] ?? null;
        if (token) this.pos += 1;
        return token;
    }

    expect(type, value) {
        const token = this.peek();
        if (!token) throw new XModelError(`Неожиданный конец файла, ожидалось ${value ?? type}`);
        if (token.type !== type || (value !== undefined && token.value !== value)) {
            throw new XModelError(`Ожидалось ${value ?? type}, получено ${JSON.stringify(token.value)}`, token.line);
        }
        this.pos += 1;
        return token;
    }

    isBlockStart() {
        const a = this.peek();
        const b = this.peek(1);
        const c = this.peek(2);
        if (!a || a.type !== "word") return false;
        if (b && b.type === "{") return true;
        if ((b?.type === "word" || b?.type === "string") && c?.type === "{") return true;
        return false;
    }

    /** Читает имя блока и его `{`; возвращает имя (или null). */
    openBlock() {
        const typeToken = this.expect("word");
        let name = null;
        if (this.peek()?.type !== "{") {
            const nameToken = this.next();
            if (nameToken && (nameToken.type === "word" || nameToken.type === "string")) name = String(nameToken.value);
        }
        this.expect("{");
        return { type: typeToken.value, name };
    }

    skipBlockBody() {
        let depth = 1;
        while (depth > 0) {
            const token = this.next();
            if (!token) throw new XModelError("Незакрытый блок {");
            if (token.type === "{") depth += 1;
            else if (token.type === "}") depth -= 1;
        }
    }

    skipSeparators() {
        while (this.peek()?.type === ";" || this.peek()?.type === ",") this.next();
    }

    readNumber() {
        this.skipSeparators();
        const token = this.peek();
        if (!token || token.type !== "number") {
            throw new XModelError(`Ожидалось число, получено ${token ? JSON.stringify(token.value) : "конец файла"}`, token?.line);
        }
        this.next();
        return token.value;
    }

    readString() {
        this.skipSeparators();
        const token = this.peek();
        if (!token || (token.type !== "string" && token.type !== "word")) {
            throw new XModelError(`Ожидалась строка, получено ${token ? JSON.stringify(token.value) : "конец файла"}`, token?.line);
        }
        this.next();
        return String(token.value);
    }

    readNumbers(count) {
        if (count < 0 || !Number.isInteger(count)) throw new XModelError(`Некорректный размер массива: ${count}`);
        const out = new Float32Array(count);
        for (let i = 0; i < count; i += 1) out[i] = this.readNumber();
        return out;
    }

    readInts(count) {
        const out = [];
        for (let i = 0; i < count; i += 1) out.push(this.readNumber());
        return out;
    }
}

function parseTextureFilename(ts) {
    // TextureFilename { "file.png"; }
    const value = ts.readString();
    while (!ts.eof() && ts.peek().type !== "}") ts.next();
    ts.expect("}");
    return value;
}

function parseMaterialBlock(ts, type, name, model) {
    // Material <name> { faceColor...; power; specular; emissive; TextureFilename { ... } }
    let texture = null;
    while (!ts.eof() && ts.peek().type !== "}") {
        const token = ts.peek();
        if (token.type === ";" || token.type === "," || token.type === "number" || token.type === "string") {
            ts.next();
            continue;
        }
        if (token.type === "{") {
            const start = ts.pos;
            ts.next();
            ts.skipBlockBody();
            if (ts.pos === start) throw new XModelError("Ошибка разбора Material", token.line);
            continue;
        }
        if (ts.isBlockStart()) {
            const block = ts.openBlock();
            if (block.type === "TextureFilename") {
                const file = parseTextureFilename(ts);
                if (!texture) texture = file;
            } else {
                ts.skipBlockBody();
            }
            continue;
        }
        // Одиночное слово внутри Material (например, имя материала-ссылки) — пропускаем.
        ts.next();
    }
    ts.expect("}");
    const material = { name: name ?? null, texture };
    if (name) model.materials[name] = material;
    return material;
}

function parseMeshNormals(ts) {
    const nNormals = ts.readNumber();
    const normals = ts.readNumbers(nNormals * 3);
    const nFaceNormals = ts.readNumber();
    const faceNormals = [];
    for (let i = 0; i < nFaceNormals; i += 1) {
        const count = ts.readNumber();
        faceNormals.push(ts.readInts(count));
    }
    while (!ts.eof() && ts.peek().type !== "}") ts.next();
    ts.expect("}");
    return { normals: Array.from(normals), faceNormals };
}

function parseMeshTextureCoords(ts) {
    const count = ts.readNumber();
    const values = ts.readNumbers(count * 2);
    while (!ts.eof() && ts.peek().type !== "}") ts.next();
    ts.expect("}");
    return Array.from(values);
}

function parseMeshMaterialList(ts, model) {
    const nMaterials = ts.readNumber();
    const nFaceIndexes = ts.readNumber();
    const faceIndexes = ts.readInts(nFaceIndexes);
    const materialNames = [];
    while (!ts.eof() && ts.peek().type !== "}") {
        const token = ts.peek();
        if (token.type === ";" || token.type === "," || token.type === "number") {
            ts.next();
            continue;
        }
        if (token.type === "{") {
            // Ссылка на материал: { Mat_M16_Rifle }
            ts.next();
            const ref = ts.peek();
            if (!ref) throw new XModelError("Ожидалось имя материала", token.line);
            ts.next();
            materialNames.push(String(ref.value));
            while (!ts.eof() && ts.peek().type !== "}") {
                // В некоторых файлах после имени может быть GUID материала — пропускаем до }.
                if (ts.peek().type === "word" && /^<[^>]+>$/.test(String(ts.peek().value))) ts.next();
                else break;
            }
            ts.expect("}");
            continue;
        }
        if (ts.isBlockStart()) {
            const block = ts.openBlock();
            if (block.type === "Material") {
                const material = parseMaterialBlock(ts, block.type, block.name, model);
                materialNames.push(material.name);
            } else {
                ts.skipBlockBody();
            }
            continue;
        }
        ts.next();
    }
    ts.expect("}");
    return { nMaterials, faceIndexes, materialNames };
}

function parseMesh(ts, name, frameName, model) {
    const nVertices = ts.readNumber();
    const vertices = ts.readNumbers(nVertices * 3);
    const nFaces = ts.readNumber();
    const faces = [];
    for (let i = 0; i < nFaces; i += 1) {
        const count = ts.readNumber();
        faces.push(ts.readInts(count));
    }
    const mesh = {
        name: name ?? null,
        frameName: frameName ?? null,
        vertices: Array.from(vertices),
        faces,
        normals: null,
        uvs: null,
        materialIndex: null,
        materialNames: [],
        texture: null,
        skinWeightIndexes: [],
    };
    while (!ts.eof() && ts.peek().type !== "}") {
        const token = ts.peek();
        if (token.type === ";" || token.type === ",") {
            ts.next();
            continue;
        }
        if (!ts.isBlockStart()) {
            throw new XModelError(`Неожиданные данные в Mesh: ${JSON.stringify(token.value)}`, token.line);
        }
        const block = ts.openBlock();
        if (block.type === "MeshNormals") {
            mesh.normals = parseMeshNormals(ts);
        } else if (block.type === "MeshTextureCoords") {
            mesh.uvs = parseMeshTextureCoords(ts);
        } else if (block.type === "MeshMaterialList") {
            const list = parseMeshMaterialList(ts, model);
            mesh.materialIndex = list.faceIndexes;
            mesh.materialNames = list.materialNames;
        } else if (block.type === "SkinWeights") {
            // В .x PZ блоки SkinWeights лежат внутри Mesh (после MeshTextureCoords).
            const skin = parseSkinWeights(ts);
            skin.frameName = frameName;
            skin.meshName = mesh.name;
            mesh.skinWeightIndexes.push(model.skinWeights.length);
            model.skinWeights.push(skin);
        } else {
            ts.skipBlockBody();
        }
    }
    ts.expect("}");
    for (const materialName of mesh.materialNames) {
        const material = model.materials[materialName];
        if (material?.texture) {
            mesh.texture = material.texture;
            break;
        }
    }
    model.meshes.push(mesh);
    return mesh;
}

function parseSkinWeights(ts) {
    const bone = ts.readString();
    const count = ts.readNumber();
    const vertexIndices = ts.readInts(count);
    const weights = Array.from(ts.readNumbers(count));
    const matrixOffset = Array.from(ts.readNumbers(16));
    while (!ts.eof() && ts.peek().type !== "}") ts.next();
    ts.expect("}");
    return { bone, vertexIndices, weights, matrixOffset };
}

function parseAnimationKey(ts, channel) {
    const keyType = ts.readNumber();
    const nKeys = ts.readNumber();
    let first = null;
    for (let i = 0; i < nKeys; i += 1) {
        const time = ts.readNumber();
        const nValues = ts.readNumber();
        const values = Array.from(ts.readNumbers(nValues));
        if (i === 0) first = { time, values };
    }
    while (!ts.eof() && ts.peek().type !== "}") ts.next();
    ts.expect("}");
    return { channel, keyType, nKeys, first };
}

function parseAnimation(ts, set) {
    let frameName = null;
    if (ts.peek()?.type === "{") {
        ts.next();
        frameName = ts.readString();
        ts.expect("}");
    }
    while (!ts.eof() && ts.peek().type !== "}") {
        const token = ts.peek();
        if (token.type === ";" || token.type === ",") {
            ts.next();
            continue;
        }
        if (!ts.isBlockStart()) {
            ts.next();
            continue;
        }
        const block = ts.openBlock();
        if (block.type === "AnimationKey") {
            const parsed = parseAnimationKey(ts, block.name);
            if (frameName && parsed.first) {
                const entry = set.frames[frameName] ?? (set.frames[frameName] = {});
                const field = parsed.channel === "R" || parsed.channel === "S" || parsed.channel === "T"
                    ? parsed.channel
                    : String(parsed.keyType);
                entry[field] = parsed.first.values;
                entry.keyCount = parsed.nKeys;
            }
        } else {
            ts.skipBlockBody();
        }
    }
    ts.expect("}");
}

function parseAnimationSet(ts, name, model) {
    const set = { name: name ?? null, frames: {} };
    while (!ts.eof() && ts.peek().type !== "}") {
        const token = ts.peek();
        if (token.type === ";" || token.type === ",") {
            ts.next();
            continue;
        }
        if (!ts.isBlockStart()) {
            ts.next();
            continue;
        }
        const block = ts.openBlock();
        if (block.type === "Animation") {
            parseAnimation(ts, set);
        } else {
            ts.skipBlockBody();
        }
    }
    ts.expect("}");
    if (name) model.animations[name] = set;
    return set;
}

function parseFrame(ts, name, parentName, model) {
    const frame = {
        name: name ?? null,
        parent: parentName ?? null,
        local: IDENTITY.slice(),
        children: [],
        meshNames: [],
        skinWeightIndexes: [],
    };
    model.frames.push(frame);
    if (name) model.framesByName[name] = frame;
    while (!ts.eof() && ts.peek().type !== "}") {
        const token = ts.peek();
        if (token.type === ";" || token.type === ",") {
            ts.next();
            continue;
        }
        if (!ts.isBlockStart()) {
            throw new XModelError(`Неожиданные данные в Frame: ${JSON.stringify(token.value)}`, token.line);
        }
        const block = ts.openBlock();
        if (block.type === "FrameTransformMatrix") {
            frame.local = Array.from(ts.readNumbers(16));
            while (!ts.eof() && ts.peek().type !== "}") ts.next();
            ts.expect("}");
        } else if (block.type === "Frame") {
            parseFrame(ts, block.name, frame.name, model);
            if (block.name) frame.children.push(block.name);
        } else if (block.type === "Mesh") {
            const mesh = parseMesh(ts, block.name, frame.name, model);
            frame.meshNames.push(mesh.name);
        } else if (block.type === "SkinWeights") {
            const skin = parseSkinWeights(ts);
            skin.frameName = frame.name;
            frame.skinWeightIndexes.push(model.skinWeights.length);
            model.skinWeights.push(skin);
        } else if (block.type === "Material") {
            parseMaterialBlock(ts, block.type, block.name, model);
        } else {
            ts.skipBlockBody();
        }
    }
    ts.expect("}");
    return frame;
}

/**
 * Разбирает текст .x в нормализованное описание.
 * @param {string} text
 * @returns {{
 *   frames: Array<{name: string|null, parent: string|null, local: number[], children: string[], meshNames: string[]}>,
 *   framesByName: Record<string, object>,
 *   meshes: Array<object>,
 *   skinWeights: Array<{bone: string, vertexIndices: number[], weights: number[], matrixOffset: number[], frameName: string|null}>,
 *   materials: Record<string, {name: string, texture: string|null}>,
 *   animations: Record<string, {name: string, frames: Record<string, {R?: number[], S?: number[], T?: number[], keyCount?: number}>}>,
 *   animTicksPerSecond: number|null,
 * }}
 */
export function parseXModel(text) {
    if (typeof text !== "string") throw new XModelError("Ожидается текст .x");
    if (text.startsWith("Kaydara FBX")) throw new XModelError("Это бинарный FBX, а не текстовый .x");
    const ts = new TokenStream(tokenize(text));
    if (ts.eof()) throw new XModelError("Пустой файл .x");
    const header = ts.next();
    if (String(header.value).toLowerCase() !== "xof") {
        throw new XModelError("Неподдерживаемый формат .x: ожидался текстовый заголовок xof 0303txt", header.line);
    }
    // Остаток заголовка: 0303txt 0032 (может быть 0302txt и т.п.)
    ts.next();
    ts.next();
    const model = {
        frames: [],
        framesByName: {},
        meshes: [],
        skinWeights: [],
        materials: {},
        animations: {},
        animTicksPerSecond: null,
    };
    while (!ts.eof()) {
        const token = ts.peek();
        if (token.type === ";" || token.type === ",") {
            ts.next();
            continue;
        }
        if (token.type !== "word") throw new XModelError(`Неожиданный токен верхнего уровня: ${JSON.stringify(token.value)}`, token.line);
        if (token.value === "template") {
            ts.next();
            ts.next(); // имя шаблона
            ts.expect("{");
            ts.skipBlockBody();
            continue;
        }
        const block = ts.openBlock();
        if (block.type === "Frame") {
            parseFrame(ts, block.name, null, model);
        } else if (block.type === "Material") {
            parseMaterialBlock(ts, block.type, block.name, model);
        } else if (block.type === "Mesh") {
            parseMesh(ts, block.name, null, model);
        } else if (block.type === "SkinWeights") {
            const skin = parseSkinWeights(ts);
            skin.frameName = null;
            model.skinWeights.push(skin);
        } else if (block.type === "AnimationSet") {
            parseAnimationSet(ts, block.name, model);
        } else if (block.type === "AnimTicksPerSecond") {
            model.animTicksPerSecond = ts.readNumber();
            while (!ts.eof() && ts.peek().type !== "}") ts.next();
            ts.expect("}");
        } else {
            ts.skipBlockBody();
        }
    }
    // Материалы могли быть объявлены после Mesh — досчитываем текстуры.
    for (const mesh of model.meshes) {
        if (mesh.texture) continue;
        for (const materialName of mesh.materialNames) {
            const material = model.materials[materialName];
            if (material?.texture) {
                mesh.texture = material.texture;
                break;
            }
        }
    }
    return model;
}

function faceNormal(a, b, c) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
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

/**
 * Разворачивает Mesh .x в неиндексированные буферы, пригодные для three.js:
 * вершины/нормали/UV дублируются на каждый угол грани, грани-полигоны
 * триангулируются веером. Используются нормали на углы (MeshNormals); если
 * их нет — считается геометрическая нормаль грани.
 */
export function expandXMesh(mesh) {
    const vertexCount = mesh.vertices.length / 3;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    const hasNormals = Boolean(mesh.normals?.normals?.length && mesh.normals?.faceNormals?.length);
    const hasUvs = Boolean(mesh.uvs?.length);
    let vertexCursor = 0;
    mesh.faces.forEach((face, faceIndex) => {
        if (face.length < 3) return;
        const cornerNormals = [];
        for (let i = 0; i < face.length; i += 1) {
            const vi = face[i];
            if (!Number.isInteger(vi) || vi < 0 || vi >= vertexCount) {
                throw new XModelError(`Индекс вершины ${vi} вне диапазона в грани ${faceIndex}`);
            }
            const pos = [mesh.vertices[vi * 3], mesh.vertices[vi * 3 + 1], mesh.vertices[vi * 3 + 2]];
            positions.push(...pos);
            if (hasNormals && mesh.normals.faceNormals[faceIndex]?.[i] !== undefined) {
                const ni = mesh.normals.faceNormals[faceIndex][i];
                const n = mesh.normals.normals;
                cornerNormals.push([n[ni * 3], n[ni * 3 + 1], n[ni * 3 + 2]]);
            } else {
                cornerNormals.push(null);
            }
            if (hasUvs) {
                uvs.push(mesh.uvs[vi * 2], mesh.uvs[vi * 2 + 1]);
            }
        }
        let fallback = null;
        for (const normal of cornerNormals) {
            if (normal) {
                normals.push(...normal);
            } else {
                if (!fallback) {
                    const p = (i) => [positions[(vertexCursor + i) * 3], positions[(vertexCursor + i) * 3 + 1], positions[(vertexCursor + i) * 3 + 2]];
                    fallback = faceNormal(p(0), p(1), p(2));
                }
                normals.push(...fallback);
            }
        }
        for (let i = 1; i + 1 < face.length; i += 1) {
            indices.push(vertexCursor, vertexCursor + i, vertexCursor + i + 1);
        }
        vertexCursor += face.length;
    });
    return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        uvs: hasUvs ? new Float32Array(uvs) : null,
        indices: new Uint32Array(indices),
    };
}

/** Габаритный ящик меша в его локальных координатах. */
export function meshBounds(mesh) {
    if (!mesh.vertices.length) return { min: [0, 0, 0], max: [0, 0, 0] };
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.vertices.length; i += 3) {
        for (let axis = 0; axis < 3; axis += 1) {
            const value = mesh.vertices[i + axis];
            if (value < min[axis]) min[axis] = value;
            if (value > max[axis]) max[axis] = value;
        }
    }
    return { min, max };
}
