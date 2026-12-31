/**
 * Единый резолвер 3D-моделей из источников `game` / `base` / `pack`.
 *
 * - `game`: модель `model Id { mesh = ... }` из `scripts/generated/models_*.txt`
 *   установленной Project Zomboid; геометрия — текстовый `.x` из `models_X/`.
 * - `base`: модель из `42.23/media/scripts/igstrel_models.txt` мода базы;
 *   геометрия — бинарный FBX из `common/media/models_X/`.
 * - `pack`: модель из `pack.json` элемента пака (`item.model`: `file` или
 *   `reuse`); FBX/PNG лежат в `models/` и `textures/` рядом с `pack.json`.
 *
 * Все пути проходят проверку `isInside` (никаких `..`, абсолютных путей и
 * выхода за корень источника). Распарсенные модели и скрипты кэшируются в
 * памяти и перечитываются при изменении `mtimeMs`/размера файла.
 * Текстуры не копируются в репозиторий: результат содержит относительный путь
 * (`path`) от корня источника и абсолютный `file` для отдачи по HTTP.
 */

import fs from "node:fs";
import path from "node:path";
import { parseModelScript } from "../base/item-scripts.js";
import { sanitizeModelName } from "../core/model-assets.js";
import { parseFbx } from "./fbx.js";
import { expandXMesh, meshBounds, parseXModel } from "./x-model.js";

export const MODEL_SOURCES = Object.freeze(["game", "base", "pack"]);

export class ModelSourceError extends Error {
    constructor(message, status = 404, code = "model_source_error") {
        super(message);
        this.name = "ModelSourceError";
        this.status = status;
        this.code = code;
    }
}

/** Проверяет, что `target` находится внутри `root` (не равен ему и не выше). */
export function isInside(root, target) {
    const relative = path.relative(path.resolve(root), path.resolve(target));
    return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`)
        && !path.isAbsolute(relative);
}

/**
 * Безопасно склеивает `relative` с `root`. Отклоняет абсолютные пути, `..`,
 * пустые сегменты, обратные слэши нормализует в `/`.
 * @returns {string|null} абсолютный путь или `null`
 */
export function resolveInsidePath(root, relative) {
    if (typeof root !== "string" || root.trim() === "") return null;
    if (typeof relative !== "string" || relative.trim() === "") return null;
    if (relative.includes("\0")) return null;
    const normalized = relative.replaceAll("\\", "/");
    if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return null;
    const segments = normalized.split("/");
    if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
        return null;
    }
    const resolvedRoot = path.resolve(root);
    const target = path.resolve(resolvedRoot, ...segments);
    if (!isInside(resolvedRoot, target)) return null;
    return target;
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

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function combineBounds(meshes) {
    if (!meshes.length) return { min: [0, 0, 0], max: [0, 0, 0] };
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const mesh of meshes) {
        for (let axis = 0; axis < 3; axis += 1) {
            if (mesh.bounds.min[axis] < min[axis]) min[axis] = mesh.bounds.min[axis];
            if (mesh.bounds.max[axis] > max[axis]) max[axis] = mesh.bounds.max[axis];
        }
    }
    return { min, max };
}

function geometryResult(meshes, warnings) {
    let vertexCount = 0;
    let triangleCount = 0;
    for (const mesh of meshes) {
        vertexCount += mesh.positions.length / 3;
        triangleCount += mesh.indices.length / 3;
    }
    return { meshes, warnings, bounds: combineBounds(meshes), vertexCount, triangleCount };
}

function parseGeometryFile(file, format, cache) {
    const stat = statFile(file);
    if (stat === null) {
        throw new ModelSourceError(`Файл модели не найден: ${path.basename(file)}`, 404, "model_file_missing");
    }
    const key = `geometry:${format}:${file}`;
    const cached = cache.get(key, stat.stamp);
    if (cached !== undefined) return cached;

    let result;
    try {
        if (format === "x") {
            const model = parseXModel(fs.readFileSync(file, "utf8"));
            const warnings = [];
            const meshes = [];
            for (const mesh of model.meshes) {
                if (!mesh.faces?.length) continue;
                const expanded = expandXMesh(mesh);
                if (!expanded.uvs?.length) warnings.push(`Меш «${mesh.name}» без UV.`);
                if (!mesh.normals) warnings.push(`Меш «${mesh.name}» без MeshNormals — нормали посчитаны по граням.`);
                meshes.push({
                    name: mesh.name,
                    positions: expanded.positions,
                    normals: expanded.normals,
                    uvs: expanded.uvs?.length ? expanded.uvs : null,
                    indices: expanded.indices,
                    bounds: meshBounds(mesh),
                    groups: [],
                    texture: mesh.texture ?? null,
                });
            }
            if (meshes.length === 0) {
                throw new ModelSourceError("В модели .x нет мешей с гранями.", 422, "model_empty");
            }
            result = geometryResult(meshes, warnings);
        } else {
            const model = parseFbx(fs.readFileSync(file), { pzAxes: true });
            const warnings = [...(model.warnings ?? [])];
            const meshes = model.meshes.map((mesh) => {
                if (!mesh.uvs?.length) warnings.push(`Меш «${mesh.name}» без UV.`);
                return {
                    name: mesh.name,
                    positions: mesh.positions,
                    normals: mesh.normals,
                    uvs: mesh.uvs?.length ? mesh.uvs : null,
                    indices: mesh.indices,
                    bounds: mesh.bounds,
                    groups: mesh.groups ?? [],
                    texture: mesh.texture ?? null,
                };
            });
            if (meshes.length === 0) {
                throw new ModelSourceError("В FBX нет мешей с вершинами и треугольниками.", 422, "model_empty");
            }
            result = geometryResult(meshes, warnings);
        }
    } catch (error) {
        if (error instanceof ModelSourceError) throw error;
        throw new ModelSourceError(
            `Не удалось разобрать модель ${path.basename(file)}: ${error.message}`,
            422,
            "model_parse_error",
        );
    }
    return cache.set(key, stat.stamp, result);
}

function loadScriptModels(file, cache) {
    const stat = statFile(file);
    if (stat === null) return new Map();
    const key = `script:${file}`;
    const cached = cache.get(key, stat.stamp);
    if (cached !== undefined) return cached;
    const parsed = parseModelScript(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const map = new Map();
    for (const entry of parsed.models) {
        if (!map.has(entry.name)) map.set(entry.name, entry);
    }
    return cache.set(key, stat.stamp, map);
}

function findModelInMap(map, id) {
    if (map.has(id)) return map.get(id);
    const lower = id.toLowerCase();
    for (const [name, entry] of map) {
        if (name.toLowerCase() === lower) return entry;
    }
    return null;
}

function listGameModelScripts(mediaDir) {
    const directory = path.join(mediaDir, "scripts", "generated");
    try {
        return fs.readdirSync(directory, { withFileTypes: true })
            .filter((entry) => entry.isFile() && /^models_.*\.txt$/i.test(entry.name))
            .map((entry) => path.join(directory, entry.name))
            .sort();
    } catch {
        return [];
    }
}

function findGameModel(mediaDir, id, cache) {
    for (const scriptFile of listGameModelScripts(mediaDir)) {
        const entry = findModelInMap(loadScriptModels(scriptFile, cache), id);
        if (entry) return entry;
    }
    return null;
}

function findBaseModel(baseDir, id, cache) {
    const scriptFile = path.join(baseDir, "42.23", "media", "scripts", "igstrel_models.txt");
    return findModelInMap(loadScriptModels(scriptFile, cache), id);
}

function descriptorForGame(gameMediaDir, id, cache) {
    if (!gameMediaDir) {
        throw new ModelSourceError(
            "Project Zomboid media не найден: укажите --game <ProjectZomboid/media>.",
            404,
            "game_not_found",
        );
    }
    const entry = findGameModel(gameMediaDir, id, cache);
    if (!entry) {
        throw new ModelSourceError(`Модель «${id}» не найдена в скриптах Project Zomboid.`, 404, "model_not_found");
    }
    if (typeof entry.mesh !== "string" || entry.mesh.trim() === "") {
        throw new ModelSourceError(`У модели «${entry.name}» не указан mesh.`, 422, "model_mesh_missing");
    }
    const meshRef = entry.mesh.trim();
    const relativeMesh = meshRef.toLowerCase().endsWith(".x") ? meshRef : `${meshRef}.x`;
    const relative = `models_X/${relativeMesh}`;
    const file = resolveInsidePath(gameMediaDir, relative);
    if (file === null) {
        throw new ModelSourceError(`Недопустимый путь mesh у модели «${entry.name}»: ${meshRef}`, 400, "invalid_model_path");
    }
    if (statFile(file) === null) {
        throw new ModelSourceError(`Файл модели не найден: ${relative}`, 404, "model_file_missing");
    }
    return {
        source: "game",
        rootSource: "game",
        root: gameMediaDir,
        id,
        name: entry.name,
        format: "x",
        meshRef: relativeMesh.replace(/\.x$/i, ""),
        textureRef: entry.texture ?? null,
        scale: Number.isFinite(entry.scale) ? entry.scale : 1,
        attachments: entry.attachments ?? {},
        file,
    };
}

function descriptorForBase(baseDir, id, cache) {
    if (!baseDir) {
        throw new ModelSourceError("База NizshiyIgstrel не найдена.", 404, "base_not_found");
    }
    const entry = findBaseModel(baseDir, id, cache);
    if (!entry) {
        throw new ModelSourceError(`Модель «${id}» не найдена в базе (igstrel_models.txt).`, 404, "model_not_found");
    }
    if (typeof entry.mesh !== "string" || entry.mesh.trim() === "") {
        throw new ModelSourceError(`У модели «${entry.name}» не указан mesh.`, 422, "model_mesh_missing");
    }
    const meshRef = entry.mesh.trim();
    const relativeMesh = meshRef.toLowerCase().endsWith(".fbx") ? meshRef : `${meshRef}.fbx`;
    const relative = `common/media/models_X/${relativeMesh}`;
    const file = resolveInsidePath(baseDir, relative);
    if (file === null) {
        throw new ModelSourceError(`Недопустимый путь mesh у модели «${entry.name}»: ${meshRef}`, 400, "invalid_model_path");
    }
    if (statFile(file) === null) {
        throw new ModelSourceError(`Файл модели не найден: ${relative}`, 404, "model_file_missing");
    }
    return {
        source: "base",
        rootSource: "base",
        root: baseDir,
        id,
        name: entry.name,
        format: "fbx",
        meshRef: relativeMesh.replace(/\.fbx$/i, ""),
        textureRef: entry.texture ?? null,
        scale: Number.isFinite(entry.scale) ? entry.scale : 1,
        attachments: entry.attachments ?? {},
        file,
    };
}

function readPackJson(packDir, cache) {
    const file = path.join(packDir, "pack.json");
    const stat = statFile(file);
    if (stat === null) {
        throw new ModelSourceError("pack.json не найден.", 404, "pack_not_found");
    }
    const key = `json:${file}`;
    const cached = cache.get(key, stat.stamp);
    if (cached !== undefined) return cached;
    let value;
    try {
        value = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    } catch (error) {
        throw new ModelSourceError(`Битый pack.json: ${error.message}`, 422, "invalid_pack");
    }
    return cache.set(key, stat.stamp, value);
}

function packModelEntries(packJson) {
    const entries = [];
    const items = Array.isArray(packJson?.items) ? packJson.items : [];
    const packId = typeof packJson?.pack?.id === "string" ? packJson.pack.id : "";
    const byKey = new Map();
    const usedNames = new Set();
    for (const item of items) {
        if (!isPlainObject(item) || !isPlainObject(item.model)) continue;
        const spec = item.model;
        const itemId = typeof item.id === "string" ? item.id : null;
        if (typeof spec.reuse === "string") {
            entries.push({ kind: "reuse", itemId, modelName: spec.reuse, reuse: spec.reuse });
            continue;
        }
        if (typeof spec.file !== "string") continue;
        const key = JSON.stringify({
            file: spec.file,
            texture: spec.texture ?? null,
            scale: spec.scale ?? null,
            attachment: spec.attachment ?? null,
        });
        let modelName = byKey.get(key);
        if (modelName === undefined) {
            const base = sanitizeModelName(packId, itemId ?? "Model");
            modelName = base;
            let counter = 2;
            while (usedNames.has(modelName)) {
                modelName = `${base}_${counter}`;
                counter += 1;
            }
            usedNames.add(modelName);
            byKey.set(key, modelName);
        }
        entries.push({ kind: "file", itemId, modelName, spec });
    }
    return entries;
}

function findPackEntry(packJson, id) {
    const entries = packModelEntries(packJson);
    const exact = entries.find((entry) => entry.itemId === id || entry.modelName === id);
    if (exact) return exact;
    const lower = id.toLowerCase();
    return entries.find((entry) => (
        (entry.itemId !== null && entry.itemId.toLowerCase() === lower)
        || entry.modelName.toLowerCase() === lower
    )) ?? null;
}

function describePackFile(packDir, id, modelName, spec) {
    const file = resolveInsidePath(packDir, spec.file);
    if (file === null) {
        throw new ModelSourceError(`Недопустимый путь к модели в паке: ${spec.file}`, 400, "invalid_model_path");
    }
    if (statFile(file) === null) {
        throw new ModelSourceError(`Файл модели не найден: ${spec.file}`, 404, "model_file_missing");
    }
    let meshRef = spec.file.replaceAll("\\", "/");
    if (meshRef.toLowerCase().endsWith(".fbx")) meshRef = meshRef.slice(0, -4);
    const scale = Number.isFinite(spec.scale) && spec.scale > 0 ? spec.scale : 1;
    const attachments = isPlainObject(spec.attachment) ? spec.attachment : {};
    const textureRef = typeof spec.texture === "string" && spec.texture.trim() !== "" ? spec.texture.trim() : null;
    return {
        source: "pack",
        rootSource: "pack",
        root: packDir,
        id,
        name: modelName,
        format: "fbx",
        meshRef,
        textureRef,
        scale,
        attachments,
        file,
    };
}

function resolvePackDescriptor(packDir, id, cache, baseRoot, gameRoot) {
    if (!packDir) {
        throw new ModelSourceError("Пак не открыт.", 404, "pack_not_found");
    }
    const packJson = readPackJson(packDir, cache);
    let entry = findPackEntry(packJson, id);
    if (entry === null && id.startsWith("models/") && id.toLowerCase().endsWith(".fbx")) {
        entry = { kind: "file", itemId: null, modelName: path.posix.basename(id, ".fbx"), spec: { file: id } };
    }
    if (entry === null) {
        throw new ModelSourceError(`Модель «${id}» не найдена в pack.json.`, 404, "model_not_found");
    }
    if (entry.kind !== "reuse") {
        return describePackFile(packDir, id, entry.modelName, entry.spec);
    }
    const reuse = entry.reuse;
    let target = null;
    if (baseRoot && findBaseModel(baseRoot, reuse, cache)) {
        target = descriptorForBase(baseRoot, reuse, cache);
    } else if (gameRoot && findGameModel(gameRoot, reuse, cache)) {
        target = descriptorForGame(gameRoot, reuse, cache);
    }
    if (target === null) {
        throw new ModelSourceError(
            `Модель «${reuse}» (reuse) не найдена ни в базе, ни в скриптах Project Zomboid.`,
            404,
            "model_not_found",
        );
    }
    return {
        ...target,
        source: "pack",
        reusedFrom: target.source,
        id,
        name: entry.modelName,
    };
}

function uniqueBy(items) {
    const seen = new Set();
    const result = [];
    for (const item of items) {
        if (item === null || item === undefined || seen.has(item)) continue;
        seen.add(item);
        result.push(item);
    }
    return result;
}

function withPngExtension(reference) {
    const clean = String(reference).replaceAll("\\", "/").trim();
    return clean.toLowerCase().endsWith(".png") ? clean : `${clean}.png`;
}

function findFileByName(directory, name, maxDepth = 6) {
    const queue = [{ dir: directory, depth: 0 }];
    const target = name.toLowerCase();
    while (queue.length > 0) {
        const { dir, depth } = queue.shift();
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            if (entry.name.startsWith(".")) continue;
            if (entry.isFile() && entry.name.toLowerCase() === target) {
                return path.join(dir, entry.name);
            }
            if (entry.isDirectory() && depth < maxDepth) {
                queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
            }
        }
    }
    return null;
}

function textureRootFor(rootSource, root) {
    if (rootSource === "game") return path.join(root, "textures");
    if (rootSource === "base") return path.join(root, "common", "media", "textures");
    return path.join(root, "textures");
}

function resolveTexture({ descriptor, meshTextureName }) {
    const { root, rootSource, meshRef, textureRef } = descriptor;
    const candidates = [];
    if (textureRef) {
        const reference = withPngExtension(textureRef);
        if (rootSource === "game") {
            candidates.push(reference.startsWith("textures/") ? reference : `textures/${reference}`);
            candidates.push(reference);
        } else if (rootSource === "base") {
            if (reference.startsWith("common/media/textures/")) {
                candidates.push(reference);
            } else if (reference.startsWith("textures/")) {
                candidates.push(`common/media/${reference}`);
            } else {
                candidates.push(`common/media/textures/${reference}`);
            }
        } else {
            candidates.push(reference);
        }
    }
    if (meshTextureName) {
        const baseName = path.posix.basename(String(meshTextureName).replaceAll("\\", "/"));
        const meshDir = path.posix.dirname(meshRef.replaceAll("\\", "/"));
        if (rootSource === "game") {
            if (meshDir && meshDir !== ".") candidates.push(`textures/${meshDir}/${baseName}`);
            candidates.push(`textures/${baseName}`);
        } else if (rootSource === "base") {
            if (meshDir && meshDir !== ".") candidates.push(`common/media/textures/${meshDir}/${baseName}`);
            candidates.push(`common/media/textures/${baseName}`);
        } else {
            candidates.push(`textures/${baseName}`);
        }
    }
    for (const relative of uniqueBy(candidates)) {
        const file = resolveInsidePath(root, relative);
        if (file === null) continue;
        if (statFile(file) === null) continue;
        return {
            source: rootSource,
            path: relative,
            name: path.basename(file),
            file,
        };
    }
    if (meshTextureName) {
        const baseName = path.posix.basename(String(meshTextureName).replaceAll("\\", "/"));
        const searchRoot = textureRootFor(rootSource, root);
        const found = findFileByName(searchRoot, baseName);
        if (found) {
            const relative = path.relative(root, found).split(path.sep).join("/");
            return {
                source: rootSource,
                path: relative,
                name: path.basename(found),
                file: found,
            };
        }
    }
    return null;
}

/**
 * Создаёт резолвер моделей для фиксированных корней.
 * @param {{gameMediaDir?: string|null, baseDir?: string|null, packDir?: string|null}} [options]
 */
export function createModelSource({ gameMediaDir = null, baseDir = null, packDir = null } = {}) {
    const gameRoot = gameMediaDir ? path.resolve(gameMediaDir) : null;
    const baseRoot = baseDir ? path.resolve(baseDir) : null;
    const packRoot = packDir ? path.resolve(packDir) : null;
    const cache = createCache();

    function resolveDescriptor(source, id) {
        if (source === "game") return descriptorForGame(gameRoot, id, cache);
        if (source === "base") return descriptorForBase(baseRoot, id, cache);
        if (source === "pack") return resolvePackDescriptor(packRoot, id, cache, baseRoot, gameRoot);
        throw new ModelSourceError(`Неизвестный источник модели: ${source}`, 400, "invalid_source");
    }

    function resolve({ source, id } = {}) {
        if (!MODEL_SOURCES.includes(source)) {
            throw new ModelSourceError(
                `Неизвестный источник «${source}»; доступны: ${MODEL_SOURCES.join(", ")}.`,
                400,
                "invalid_source",
            );
        }
        if (typeof id !== "string" || id.trim() === "") {
            throw new ModelSourceError("Не указан id модели.", 400, "invalid_id");
        }
        const modelId = id.trim();
        const descriptor = resolveDescriptor(source, modelId);
        const geometry = parseGeometryFile(descriptor.file, descriptor.format, cache);
        const meshTextureName = geometry.meshes.find((mesh) => mesh.texture)?.texture ?? null;
        const texture = resolveTexture({ descriptor, meshTextureName });
        const warnings = [...geometry.warnings];
        if (texture === null) {
            warnings.push(`Текстура для модели «${descriptor.name}» не найдена.`);
        }
        return {
            ok: true,
            source: descriptor.source,
            resolvedSource: descriptor.reusedFrom ?? descriptor.rootSource,
            ...(descriptor.reusedFrom ? { reusedFrom: descriptor.reusedFrom } : {}),
            id: descriptor.id,
            name: descriptor.name,
            format: descriptor.format,
            meshRef: descriptor.meshRef,
            file: descriptor.file,
            scale: descriptor.scale,
            attachments: descriptor.attachments,
            texture,
            bounds: geometry.bounds,
            meshes: geometry.meshes,
            vertexCount: geometry.vertexCount,
            triangleCount: geometry.triangleCount,
            warnings,
        };
    }

    return {
        resolve,
        clearCache: () => cache.clear(),
        get cacheSize() {
            return cache.size;
        },
    };
}
