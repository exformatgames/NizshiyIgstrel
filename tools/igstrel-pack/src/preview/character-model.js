/**
 * Персонаж и позы (этап 2): скиннинг `MaleBody.x` / `FemaleBody.x` и загрузка
 * первого кадра позы из `anims_X/Bob/<Pose>.x`.
 *
 * Математика (row-vector, родитель справа):
 *   - локальная матрица узла из анимации = `S * R * T` (кватернион `(w, x, y, z)`);
 *   - мировая кость: `W_child = L_child * W_parent`;
 *   - скиннинг: `v' = Σ w_i * (v * (matrixOffset_i * W_bone_i))` — проверено на
 *     `Bob_Idle`: с `matrixOffset * W_anim` покой совпадает с сеткой меша,
 *     а кисти рук остаются у соответствующих костей;
 *   - attachment'ы персонажа (`Bip01_Prop1/2` из `models_characters.txt`, включая
 *     `-0.0032` у `MaleBody.Bip01_Prop2`): `propWorld = attachmentMatrixRow(att) * W_bone`.
 *
 * Модуль не читает файлы напрямую из репозитория: `createCharacterSource` получает
 * `gameMediaDir` и кэширует распарсенные `.x` по `mtimeMs`/размеру.
 */

import fs from "node:fs";
import path from "node:path";
import { parseModelScript } from "../base/item-scripts.js";
import { attachmentMatrixRow, identity4, mulMat4 } from "./attachment-math.js";
import { resolveInsidePath } from "./model-source.js";
import { parseXModel } from "./x-model.js";

export const CHARACTER_BODIES = Object.freeze({
    M: { model: "MaleBody", file: "models_X/Skinned/MaleBody.x" },
    F: { model: "FemaleBody", file: "models_X/Skinned/FemaleBody.x" },
});

export class CharacterSourceError extends Error {
    constructor(message, status = 404, code = "character_source_error") {
        super(message);
        this.name = "CharacterSourceError";
        this.status = status;
        this.code = code;
    }
}

function statFile(file) {
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) return null;
        return { mtimeMs: stat.mtimeMs, size: stat.size, stamp: `${stat.mtimeMs}:${stat.size}` };
    } catch {
        return null;
    }
}

function createCache() {
    const entries = new Map();
    return {
        get(key, stamp) {
            const entry = entries.get(key);
            return entry !== undefined && entry.stamp === stamp ? entry.value : undefined;
        },
        set(key, stamp, value) {
            entries.set(key, { stamp, value });
            return value;
        },
        clear() {
            entries.clear();
        },
        get size() {
            return entries.size;
        },
    };
}

/** Кватернион PZ `(w, x, y, z)` в row-vector матрицу поворота (без переноса). */
export function quaternionToRowMatrix(values) {
    if (!Array.isArray(values) || values.length < 4) return identity4();
    const [w, x, y, z] = values;
    return [
        1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 0,
        2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 0,
        2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y), 0,
        0, 0, 0, 1,
    ];
}

/** Локальная матрица узла из канала анимации `{ R, S?, T? }` = `S * R * T`. */
export function poseFrameMatrix(frame) {
    if (!frame || !Array.isArray(frame.R) || frame.R.length < 4) return null;
    const rotation = quaternionToRowMatrix(frame.R);
    const scale = Array.isArray(frame.S) && frame.S.length >= 3 ? frame.S : [1, 1, 1];
    const translate = Array.isArray(frame.T) && frame.T.length >= 3 ? frame.T : [0, 0, 0];
    // S * R: строки матрицы поворота умножаются на соответствующие компоненты масштаба.
    const scaled = rotation.map((value, index) => value * (scale[Math.floor(index / 4)] ?? 1));
    scaled[12] = translate[0];
    scaled[13] = translate[1];
    scaled[14] = translate[2];
    return scaled;
}

function worldMatrices(model, localOverrides = null) {
    const frames = model.frames;
    const byName = model.framesByName;
    const cache = new Map();
    const visiting = new Set();
    function localOf(frame, name) {
        if (localOverrides && localOverrides[name]) return localOverrides[name];
        return frame.local;
    }
    function worldOf(name) {
        if (cache.has(name)) return cache.get(name);
        const frame = byName[name];
        if (!frame) return identity4();
        if (visiting.has(name)) return identity4();
        visiting.add(name);
        const parentWorld = frame.parent ? worldOf(frame.parent) : identity4();
        // W_child = L_child * W_parent (row-vector, родитель справа).
        const result = mulMat4(localOf(frame, name), parentWorld);
        visiting.delete(name);
        cache.set(name, result);
        return result;
    }
    return { worldOf, frames };
}

function skinningFor(model) {
    const meshes = model.meshes.filter((mesh) => mesh.faces?.length);
    const mesh = meshes[0] ?? null;
    if (!mesh) return null;
    const vertexCount = mesh.vertices.length / 3;
    const weightsByVertex = Array.from({ length: vertexCount }, () => []);
    const boneNames = new Set();
    for (const skin of model.skinWeights) {
        boneNames.add(skin.bone);
        const indices = skin.vertexIndices ?? [];
        const weights = skin.weights ?? [];
        for (let index = 0; index < indices.length; index += 1) {
            const vertex = indices[index];
            const weight = weights[index];
            if (!Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount) continue;
            if (!Number.isFinite(weight) || weight === 0) continue;
            weightsByVertex[vertex].push({ bone: skin.bone, weight, matrixOffset: skin.matrixOffset });
        }
    }
    return {
        mesh,
        vertexCount,
        weightsByVertex,
        boneNames: [...boneNames],
    };
}

function skinGeometry(skin, boneWorldFor) {
    const source = skin.mesh.vertices;
    const positions = new Float64Array(source.length);
    const sourceNormals = skin.mesh.normals?.normals?.length === source.length
        ? skin.mesh.normals.normals
        : null;
    const normals = sourceNormals ? new Float64Array(sourceNormals.length) : null;
    for (let vertex = 0; vertex < skin.vertexCount; vertex += 1) {
        const x = source[vertex * 3];
        const y = source[vertex * 3 + 1];
        const z = source[vertex * 3 + 2];
        const nx = sourceNormals ? sourceNormals[vertex * 3] : 0;
        const ny = sourceNormals ? sourceNormals[vertex * 3 + 1] : 0;
        const nz = sourceNormals ? sourceNormals[vertex * 3 + 2] : 0;
        const influences = skin.weightsByVertex[vertex];
        if (influences.length === 0) {
            positions[vertex * 3] = x;
            positions[vertex * 3 + 1] = y;
            positions[vertex * 3 + 2] = z;
            if (normals) {
                normals[vertex * 3] = nx;
                normals[vertex * 3 + 1] = ny;
                normals[vertex * 3 + 2] = nz;
            }
            continue;
        }
        let ax = 0;
        let ay = 0;
        let az = 0;
        let nax = 0;
        let nay = 0;
        let naz = 0;
        let total = 0;
        for (const influence of influences) {
            const boneWorld = boneWorldFor(influence.bone) ?? identity4();
            const matrix = mulMat4(influence.matrixOffset, boneWorld);
            const px = x * matrix[0] + y * matrix[4] + z * matrix[8] + matrix[12];
            const py = x * matrix[1] + y * matrix[5] + z * matrix[9] + matrix[13];
            const pz = x * matrix[2] + y * matrix[6] + z * matrix[10] + matrix[14];
            ax += px * influence.weight;
            ay += py * influence.weight;
            az += pz * influence.weight;
            if (normals) {
                nax += (nx * matrix[0] + ny * matrix[4] + nz * matrix[8]) * influence.weight;
                nay += (nx * matrix[1] + ny * matrix[5] + nz * matrix[9]) * influence.weight;
                naz += (nx * matrix[2] + ny * matrix[6] + nz * matrix[10]) * influence.weight;
            }
            total += influence.weight;
        }
        const divisor = total === 0 ? 1 : total;
        positions[vertex * 3] = ax / divisor;
        positions[vertex * 3 + 1] = ay / divisor;
        positions[vertex * 3 + 2] = az / divisor;
        if (normals) {
            const length = Math.hypot(nax, nay, naz) || 1;
            normals[vertex * 3] = nax / length;
            normals[vertex * 3 + 1] = nay / length;
            normals[vertex * 3 + 2] = naz / length;
        }
    }
    return { positions, normals };
}

function boundsOf(positions) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let index = 0; index < positions.length; index += 3) {
        for (let axis = 0; axis < 3; axis += 1) {
            const value = positions[index + axis];
            if (value < min[axis]) min[axis] = value;
            if (value > max[axis]) max[axis] = value;
        }
    }
    if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
    return { min, max };
}

function combineBounds(boundsList) {
    const list = boundsList.filter(Boolean);
    if (list.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const bounds of list) {
        for (let axis = 0; axis < 3; axis += 1) {
            if (bounds.min[axis] < min[axis]) min[axis] = bounds.min[axis];
            if (bounds.max[axis] > max[axis]) max[axis] = bounds.max[axis];
        }
    }
    return { min, max };
}

function expandFaces(mesh, skinned) {
    const { positions, normals } = skinned;
    const vertexCount = mesh.vertices.length / 3;
    const outPositions = [];
    const outNormals = [];
    const outUvs = [];
    const indices = [];
    const hasNormals = Boolean(normals?.length);
    const hasUvs = Boolean(mesh.uvs?.length);
    const faceNormal = (a, b, c) => {
        const ux = b[0] - a[0];
        const uy = b[1] - a[1];
        const uz = b[2] - a[2];
        const vx = c[0] - a[0];
        const vy = c[1] - a[1];
        const vz = c[2] - a[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const length = Math.hypot(nx, ny, nz);
        if (length > 1e-12) {
            nx /= length;
            ny /= length;
            nz /= length;
        } else {
            nx = 0;
            ny = 1;
            nz = 0;
        }
        return [nx, ny, nz];
    };
    let cursor = 0;
    for (const face of mesh.faces) {
        if (face.length < 3) continue;
        // Некорректная грань пропускается целиком, чтобы не сдвигать индексы.
        if (face.some((vertex) => !Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount)) {
            continue;
        }
        const start = cursor;
        for (const vertex of face) {
            outPositions.push(
                positions[vertex * 3],
                positions[vertex * 3 + 1],
                positions[vertex * 3 + 2],
            );
            if (hasUvs) outUvs.push(mesh.uvs[vertex * 2], mesh.uvs[vertex * 2 + 1]);
            if (hasNormals) {
                outNormals.push(
                    normals[vertex * 3],
                    normals[vertex * 3 + 1],
                    normals[vertex * 3 + 2],
                );
            }
        }
        if (!hasNormals) {
            const p = (offset) => [
                outPositions[(start + offset) * 3],
                outPositions[(start + offset) * 3 + 1],
                outPositions[(start + offset) * 3 + 2],
            ];
            const fallback = faceNormal(p(0), p(1), p(2));
            for (let corner = 0; corner < face.length; corner += 1) outNormals.push(...fallback);
        }
        for (let corner = 1; corner + 1 < face.length; corner += 1) {
            indices.push(start, start + corner, start + corner + 1);
        }
        cursor += face.length;
    }
    return {
        positions: new Float32Array(outPositions),
        normals: new Float32Array(outNormals),
        uvs: hasUvs ? new Float32Array(outUvs) : null,
        indices: new Uint32Array(indices),
    };
}

function loadCharacterScripts(mediaDir, cache) {
    const file = path.join(mediaDir, "scripts", "generated", "models_characters.txt");
    const stat = statFile(file);
    if (stat === null) return new Map();
    const key = `char-script:${file}`;
    const cached = cache.get(key, stat.stamp);
    if (cached !== undefined) return cached;
    const parsed = parseModelScript(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const map = new Map();
    for (const entry of parsed.models) {
        if (!map.has(entry.name)) map.set(entry.name, entry);
    }
    return cache.set(key, stat.stamp, map);
}

function characterAttachments(mediaDir, modelName, cache) {
    if (!mediaDir) return {};
    const models = loadCharacterScripts(mediaDir, cache);
    const entry = models.get(modelName)
        ?? [...models.values()].find((item) => item.name.toLowerCase() === modelName.toLowerCase());
    if (!entry) return {};
    // Отдаём все attachment'ы персонажа: Bip01_Prop1/2 для рук, а также
    // back/holster-локации (rifle_back, rifle_back_bag, holster_right, ...)
    // для режима «Оружие на спине».
    const result = {};
    for (const [name, attachment] of Object.entries(entry.attachments ?? {})) {
        result[name] = attachment;
    }
    return result;
}

function loadPose(mediaDir, pose, cache) {
    if (!mediaDir) {
        throw new CharacterSourceError(
            "Project Zomboid media не найден: укажите --game <ProjectZomboid/media>.",
            404,
            "game_not_found",
        );
    }
    const relative = `anims_X/Bob/${pose}.x`;
    const file = resolveInsidePath(mediaDir, relative);
    if (file === null) {
        throw new CharacterSourceError(`Недопустимое имя позы: ${pose}`, 400, "invalid_pose");
    }
    const stat = statFile(file);
    if (stat === null) {
        throw new CharacterSourceError(`Поза «${pose}» не найдена: ${relative}`, 404, "pose_not_found");
    }
    const key = `pose:${file}`;
    const cached = cache.get(key, stat.stamp);
    if (cached !== undefined) return cached;
    let model;
    try {
        model = parseXModel(fs.readFileSync(file, "utf8"));
    } catch (error) {
        throw new CharacterSourceError(
            `Не удалось разобрать позу ${pose}.x: ${error.message}`,
            422,
            "pose_parse_error",
        );
    }
    const animation = model.animations && Object.values(model.animations)[0];
    const poseFrames = {};
    if (animation?.frames) {
        for (const [name, frame] of Object.entries(animation.frames)) {
            const matrix = poseFrameMatrix(frame);
            if (matrix) poseFrames[name] = matrix;
        }
    }
    const value = { model, animation, poseFrames };
    return cache.set(key, stat.stamp, value);
}

function loadBody(mediaDir, bodyInfo, cache) {
    if (!mediaDir) {
        throw new CharacterSourceError(
            "Project Zomboid media не найден: укажите --game <ProjectZomboid/media>.",
            404,
            "game_not_found",
        );
    }
    const file = resolveInsidePath(mediaDir, bodyInfo.file);
    if (file === null) {
        throw new CharacterSourceError("Недопустимый путь к модели тела.", 400, "invalid_body_path");
    }
    const stat = statFile(file);
    if (stat === null) {
        throw new CharacterSourceError(`Модель тела не найдена: ${bodyInfo.file}`, 404, "body_not_found");
    }
    const key = `body:${bodyInfo.file}:${file}`;
    const cached = cache.get(key, stat.stamp);
    if (cached !== undefined) return cached;
    let model;
    try {
        model = parseXModel(fs.readFileSync(file, "utf8"));
    } catch (error) {
        throw new CharacterSourceError(
            `Не удалось разобрать ${bodyInfo.model}.x: ${error.message}`,
            422,
            "body_parse_error",
        );
    }
    const skin = skinningFor(model);
    if (!skin) {
        throw new CharacterSourceError(`В ${bodyInfo.model}.x нет меша с гранями.`, 422, "body_empty");
    }
    const value = {
        file,
        model,
        skin,
        restWorld: worldMatrices(model),
    };
    return cache.set(key, stat.stamp, value);
}

function findTexture(mediaDir, bodyInfo, mesh) {
    const reference = mesh.texture;
    const candidates = [];
    if (reference) {
        const baseName = path.posix.basename(String(reference).replaceAll("\\", "/"));
        candidates.push(
            `textures/Skinned/${baseName}`,
            `textures/Character/${baseName}`,
            `textures/Body/${baseName}`,
            `textures/${baseName}`,
        );
    }
    // Запасной вариант: базовая текстура тела рядом с остальными (MaleBody02a.png,
    // FemaleBody02.png и т.п.), если .x ссылается на отсутствующую в media текстуру.
    for (const fallback of [`textures/Body/${bodyInfo.model}01.png`, `textures/Body/${bodyInfo.model}02.png`]) {
        candidates.push(fallback);
    }
    for (const relative of candidates) {
        const file = resolveInsidePath(mediaDir, relative);
        if (file === null) continue;
        if (statFile(file) !== null) {
            return { source: "game", path: relative, name: path.posix.basename(relative), file };
        }
    }
    return null;
}

/**
 * Создаёт резолвер персонажа.
 * @param {{gameMediaDir?: string|null}} [options]
 */
export function createCharacterSource({ gameMediaDir = null } = {}) {
    const mediaDir = gameMediaDir ? path.resolve(gameMediaDir) : null;
    const cache = createCache();

    function resolveAttachment(name, attachments) {
        if (!attachments) return { found: false, name, attachment: null, warning: null };
        const exact = attachments[name];
        if (exact) return { found: true, name, attachment: exact, warning: null };
        const lower = name.toLowerCase();
        const key = Object.keys(attachments).find((entry) => entry.toLowerCase() === lower);
        if (key) return { found: true, name, attachment: attachments[key], warning: null };
        return { found: false, name, attachment: null, warning: null };
    }

    /**
     * @param {{sex?: string, pose?: string, characterScale?: number}} [query]
     */
    function resolveCharacter({ sex = "M", pose = "Bob_Idle", characterScale = 1.5 } = {}) {
        const sexKey = String(sex).toUpperCase();
        const bodyInfo = CHARACTER_BODIES[sexKey];
        if (!bodyInfo) {
            throw new CharacterSourceError(`Неизвестный пол «${sex}»; доступны M и F.`, 400, "invalid_sex");
        }
        if (typeof pose !== "string" || pose.trim() === "" || !/^[A-Za-z0-9_]+$/.test(pose.trim())) {
            throw new CharacterSourceError("Некорректное имя позы.", 400, "invalid_pose");
        }
        const poseName = pose.trim();
        const body = loadBody(mediaDir, bodyInfo, cache);
        const poseData = loadPose(mediaDir, poseName, cache);
        // Поза должна быть для того же скелета, что и тело (общие имена костей).
        if (body.skin.boneNames.length > 0
            && !body.skin.boneNames.some((boneName) => poseData.model.framesByName[boneName])) {
            throw new CharacterSourceError(
                `Поза «${poseName}» не содержит костей скелета ${bodyInfo.model}.`,
                422,
                "pose_skeleton_mismatch",
            );
        }

        const attachments = characterAttachments(mediaDir, bodyInfo.model, cache);
        const warnings = [];

        // Мировые матрицы костей в позе: у узлов из AnimationSet берём матрицу
        // первого кадра (poseFrames), остальные — из FrameTransformMatrix файла позы.
        const poseModel = poseData.model;
        const poseWorld = worldMatrices(poseModel, poseData.poseFrames);
        function effectiveWorld(boneName) {
            if (poseModel.framesByName[boneName]) return poseWorld.worldOf(boneName);
            // Кости нет в позе — ищем в bind-скелете тела и применяем как есть.
            if (body.model.framesByName[boneName]) return body.restWorld.worldOf(boneName);
            return null;
        }

        const skinned = skinGeometry(
            body.skin,
            (boneName) => effectiveWorld(boneName) ?? identity4(),
        );
        const missingBones = body.skin.boneNames.filter((boneName) => effectiveWorld(boneName) === null);
        if (missingBones.length > 0) {
            warnings.push(`В позе «${poseName}» нет костей: ${missingBones.join(", ")}.`);
        }

        const mesh = body.skin.mesh;
        const expanded = expandFaces(mesh, skinned);
        const texture = findTexture(mediaDir, bodyInfo, mesh);
        if (!texture) {
            warnings.push(`Текстура тела «${mesh.texture ?? "?"}» не найдена в media/textures.`);
        }

        const bones = {};
        const propNames = new Set([
            "Bip01_Prop1",
            "Bip01_Prop2",
            ...Object.keys(attachments).filter((name) => /^Bip01_Prop[12]$/i.test(name)),
        ]);
        for (const name of propNames) {
            const world = effectiveWorld(name);
            if (!world) {
                warnings.push(`Кость ${name} не найдена ни в позе, ни в теле.`);
                continue;
            }
            const attachmentInfo = resolveAttachment(name, attachments);
            const attachment = attachmentInfo.attachment;
            const boneWorld = world;
            const attachmentMatrix = attachment ? attachmentMatrixRow(attachment) : identity4();
            const worldMatrix = mulMat4(attachmentMatrix, boneWorld);
            bones[name] = {
                name,
                attachment,
                attachmentFound: Boolean(attachment),
                boneWorld,
                attachmentMatrix,
                matrix: worldMatrix,
                translation: [worldMatrix[12], worldMatrix[13], worldMatrix[14]],
            };
            if (!attachment) {
                warnings.push(`У персонажа ${bodyInfo.model} нет attachment ${name} — используется нулевое смещение.`);
            }
        }
        // Остальные attachment'ы персонажа (back/holster-локации и т.п.): мировая
        // матрица = attachmentMatrix * W_bone, где bone берётся из `bone = ...`.
        // Без боне-локации или с неизвестной костью запись пропускается.
        for (const [name, attachment] of Object.entries(attachments)) {
            if (bones[name]) continue;
            const boneName = attachment?.bone;
            if (!boneName) continue;
            const boneWorld = effectiveWorld(boneName);
            if (!boneWorld) continue;
            const attachmentMatrix = attachmentMatrixRow(attachment);
            const worldMatrix = mulMat4(attachmentMatrix, boneWorld);
            bones[name] = {
                name,
                attachment,
                attachmentFound: true,
                boneWorld,
                attachmentMatrix,
                matrix: worldMatrix,
                translation: [worldMatrix[12], worldMatrix[13], worldMatrix[14]],
            };
        }

        const modelName = bodyInfo.model;
        const meshBounds = boundsOf(expanded.positions);
        return {
            ok: true,
            sex: sexKey,
            model: modelName,
            pose: poseName,
            characterScale,
            animation: poseData.animation?.name ?? poseName,
            frames: poseData.animation ? Object.keys(poseData.animation.frames ?? {}).length : 0,
            attachments,
            bones,
            meshes: [
                {
                    name: mesh.name,
                    positions: expanded.positions,
                    normals: expanded.normals,
                    uvs: expanded.uvs,
                    indices: expanded.indices,
                    bounds: meshBounds,
                    groups: [],
                    texture: mesh.texture ?? null,
                },
            ],
            bounds: meshBounds,
            vertexCount: expanded.positions.length / 3,
            triangleCount: expanded.indices.length / 3,
            texture,
            warnings,
        };
    }

    return {
        resolveCharacter,
        clearCache: () => cache.clear(),
        get cacheSize() {
            return cache.size;
        },
        get mediaDir() {
            return mediaDir;
        },
    };
}
