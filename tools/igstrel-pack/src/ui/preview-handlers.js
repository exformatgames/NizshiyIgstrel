/**
 * HTTP-обработчики 3D-просмотра (этап 1):
 *   GET /api/preview/status — статус game media и доступные тела/позы;
 *   GET /api/model3d?source=game|base|pack&id=... — геометрия, текстура, scale,
 *       attachment'ы, bbox и предупреждения;
 *   GET /api/model3d/texture?source=game|base|pack&path=... — безопасная
 *       отдача PNG-текстуры (проверка isInside и расширения).
 *
 * По аналогии с `base-handlers.js` модуль возвращает `{ handle(...) }`:
 * `handle(req, res, url, pathname)` возвращает `true`, если запрос обработан.
 */

import fs from "node:fs";
import path from "node:path";
import { resolveBaseDir } from "../base/state.js";
import { createCharacterSource, CharacterSourceError } from "../preview/character-model.js";
import { resolveGameDir, scanGameAssets } from "../preview/game-dir.js";
import {
    createModelSource,
    MODEL_SOURCES,
    ModelSourceError,
    resolveInsidePath,
} from "../preview/model-source.js";

function sendJson(res, status, payload) {
    const body = Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": body.length,
        "Cache-Control": "no-store",
    });
    res.end(body);
}

function sendPng(res, file) {
    let data;
    try {
        data = fs.readFileSync(file);
    } catch {
        sendJson(res, 404, { ok: false, error: "Текстура не найдена.", code: "texture_not_found" });
        return;
    }
    res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": data.length,
        "Cache-Control": "no-store",
    });
    res.end(data);
}

function textureUrl(texture) {
    if (!texture) return null;
    const params = new URLSearchParams({ source: texture.source, path: texture.path });
    return `/api/model3d/texture?${params.toString()}`;
}

function toJsonCharacter(character) {
    const texture = character.texture
        ? {
            source: character.texture.source,
            path: character.texture.path,
            name: character.texture.name,
            url: textureUrl(character.texture),
        }
        : null;
    const bones = {};
    for (const [name, entry] of Object.entries(character.bones ?? {})) {
        bones[name] = {
            name: entry.name,
            attachment: entry.attachment,
            attachmentFound: entry.attachmentFound,
            boneWorld: entry.boneWorld,
            attachmentMatrix: entry.attachmentMatrix,
            matrix: entry.matrix,
            translation: entry.translation,
        };
    }
    return {
        ok: true,
        sex: character.sex,
        model: character.model,
        pose: character.pose,
        characterScale: character.characterScale,
        animation: character.animation,
        frames: character.frames,
        attachments: character.attachments,
        bones,
        meshes: character.meshes.map((mesh) => ({
            name: mesh.name,
            positions: Array.from(mesh.positions),
            normals: Array.from(mesh.normals),
            uvs: mesh.uvs ? Array.from(mesh.uvs) : null,
            indices: Array.from(mesh.indices),
            bounds: mesh.bounds,
            groups: mesh.groups,
            texture: mesh.texture ?? null,
        })),
        bounds: character.bounds,
        vertexCount: character.vertexCount,
        triangleCount: character.triangleCount,
        texture,
        warnings: character.warnings,
    };
}

function toJsonModel(model) {
    const texture = model.texture
        ? {
            source: model.texture.source,
            path: model.texture.path,
            name: model.texture.name,
            url: textureUrl(model.texture),
        }
        : null;
    return {
        ok: true,
        source: model.source,
        resolvedSource: model.resolvedSource,
        ...(model.reusedFrom ? { reusedFrom: model.reusedFrom } : {}),
        id: model.id,
        name: model.name,
        format: model.format,
        meshRef: model.meshRef,
        file: model.file,
        scale: model.scale,
        attachments: model.attachments,
        texture,
        bounds: model.bounds,
        meshes: model.meshes.map((mesh) => ({
            name: mesh.name,
            positions: Array.from(mesh.positions),
            normals: Array.from(mesh.normals),
            uvs: mesh.uvs ? Array.from(mesh.uvs) : null,
            indices: Array.from(mesh.indices),
            bounds: mesh.bounds,
            groups: mesh.groups,
            texture: mesh.texture ?? null,
        })),
        vertexCount: model.vertexCount,
        triangleCount: model.triangleCount,
        warnings: model.warnings,
    };
}

function textureArea(source) {
    if (source === "game") return "textures/";
    if (source === "base") return "common/media/textures/";
    if (source === "pack") return "textures/";
    return null;
}

/**
 * @param {{
 *   gameDir?: string|null,
 *   baseDir?: string|null,
 *   repoRoot?: string,
 *   getPackDir?: (() => string|null)|null,
 *   packDir?: string|null,
 * }} [options]
 */
export function createPreviewHandlers(options = {}) {
    const explicitGameDir = typeof options.gameDir === "string" && options.gameDir.trim() !== ""
        ? options.gameDir
        : null;
    const configuredBaseDir = typeof options.baseDir === "string" && options.baseDir.trim() !== ""
        ? path.resolve(options.baseDir)
        : null;
    const repoRoot = options.repoRoot ? path.resolve(options.repoRoot) : null;
    let cachedGameStatus = null;
    let cachedBaseDir;
    let sourceKey = null;
    let modelSource = null;
    let characterSource = null;
    let characterSourceKey = null;

    function gameStatus() {
        if (cachedGameStatus === null) {
            cachedGameStatus = resolveGameDir({ explicit: explicitGameDir });
        }
        return cachedGameStatus;
    }

    function baseRoot() {
        if (cachedBaseDir !== undefined) return cachedBaseDir;
        if (configuredBaseDir !== null) {
            cachedBaseDir = configuredBaseDir;
        } else if (repoRoot !== null) {
            cachedBaseDir = resolveBaseDir(repoRoot);
        } else {
            cachedBaseDir = null;
        }
        return cachedBaseDir;
    }

    function packRoot() {
        if (typeof options.getPackDir === "function") {
            const value = options.getPackDir();
            return typeof value === "string" && value.trim() !== "" ? path.resolve(value) : null;
        }
        if (typeof options.packDir === "string" && options.packDir.trim() !== "") {
            return path.resolve(options.packDir);
        }
        return null;
    }

    function currentModelSource() {
        const game = gameStatus();
        const gameMediaDir = game.found ? game.mediaDir : null;
        const baseDir = baseRoot();
        const packDir = packRoot();
        const key = JSON.stringify([gameMediaDir, baseDir, packDir]);
        if (modelSource === null || key !== sourceKey) {
            sourceKey = key;
            modelSource = createModelSource({ gameMediaDir, baseDir, packDir });
        }
        return { source: modelSource, gameMediaDir, baseDir, packDir };
    }

    function currentCharacterSource() {
        const game = gameStatus();
        const gameMediaDir = game.found ? game.mediaDir : null;
        if (characterSource === null || gameMediaDir !== characterSourceKey) {
            characterSourceKey = gameMediaDir;
            characterSource = createCharacterSource({ gameMediaDir });
        }
        return characterSource;
    }

    function handleStatus(res) {
        const game = gameStatus();
        const assets = scanGameAssets(game.found ? game.mediaDir : null);
        sendJson(res, 200, { ok: true, game, ...assets });
        return true;
    }

    function handleModel(res, url) {
        const source = url.searchParams.get("source") ?? "";
        const id = url.searchParams.get("id") ?? "";
        if (!MODEL_SOURCES.includes(source)) {
            sendJson(res, 400, {
                ok: false,
                error: `Неизвестный источник «${source}»; доступны: ${MODEL_SOURCES.join(", ")}.`,
                code: "invalid_source",
            });
            return true;
        }
        if (id.trim() === "") {
            sendJson(res, 400, { ok: false, error: "Не указан id модели.", code: "invalid_id" });
            return true;
        }
        const { source: resolver } = currentModelSource();
        try {
            const model = resolver.resolve({ source, id });
            sendJson(res, 200, toJsonModel(model));
        } catch (error) {
            if (error instanceof ModelSourceError) {
                sendJson(res, error.status, { ok: false, error: error.message, code: error.code });
            } else {
                sendJson(res, 422, {
                    ok: false,
                    error: `Не удалось загрузить модель: ${error?.message ?? String(error)}`,
                    code: "model_parse_error",
                });
            }
        }
        return true;
    }

    function handleTexture(res, url) {
        const source = url.searchParams.get("source") ?? "";
        const relative = url.searchParams.get("path") ?? "";
        if (!MODEL_SOURCES.includes(source)) {
            sendJson(res, 400, {
                ok: false,
                error: `Неизвестный источник «${source}»; доступны: ${MODEL_SOURCES.join(", ")}.`,
                code: "invalid_source",
            });
            return true;
        }
        const prefix = textureArea(source);
        const normalized = relative.replaceAll("\\", "/");
        if (!normalized.toLowerCase().endsWith(".png") || !normalized.startsWith(prefix)) {
            sendJson(res, 400, {
                ok: false,
                error: "Текстура должна быть .png внутри каталога textures.",
                code: "invalid_texture_path",
            });
            return true;
        }
        const game = gameStatus();
        const roots = {
            game: game.found ? game.mediaDir : null,
            base: baseRoot(),
            pack: packRoot(),
        };
        const root = roots[source];
        if (!root) {
            const code = source === "game"
                ? "game_not_found"
                : source === "base" ? "base_not_found" : "pack_not_found";
            sendJson(res, 404, {
                ok: false,
                error: source === "game"
                    ? "Project Zomboid media не найден: укажите --game <ProjectZomboid/media>."
                    : "Источник текстур недоступен.",
                code,
            });
            return true;
        }
        const file = resolveInsidePath(root, normalized);
        if (file === null) {
            sendJson(res, 400, {
                ok: false,
                error: "Недопустимый путь к текстуре.",
                code: "invalid_texture_path",
            });
            return true;
        }
        let stat;
        try {
            stat = fs.statSync(file);
        } catch {
            stat = null;
        }
        if (stat === null || !stat.isFile()) {
            sendJson(res, 404, { ok: false, error: "Текстура не найдена.", code: "texture_not_found" });
            return true;
        }
        sendPng(res, file);
        return true;
    }

    function handleCharacter(res, url) {
        const sex = url.searchParams.get("sex") ?? "M";
        const pose = url.searchParams.get("pose") ?? "Bob_Idle";
        const scaleText = url.searchParams.get("characterScale");
        let characterScale = 1.5;
        if (scaleText !== null && scaleText !== "") {
            const parsed = Number(scaleText);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                sendJson(res, 400, {
                    ok: false,
                    error: "characterScale должен быть положительным числом.",
                    code: "invalid_character_scale",
                });
                return true;
            }
            characterScale = parsed;
        }
        const source = currentCharacterSource();
        try {
            const character = source.resolveCharacter({ sex, pose, characterScale });
            sendJson(res, 200, toJsonCharacter(character));
        } catch (error) {
            if (error instanceof CharacterSourceError) {
                sendJson(res, error.status, { ok: false, error: error.message, code: error.code });
            } else {
                sendJson(res, 422, {
                    ok: false,
                    error: `Не удалось загрузить персонажа: ${error?.message ?? String(error)}`,
                    code: "character_parse_error",
                });
            }
        }
        return true;
    }

    function handle(req, res, url, pathname) {
        if (req.method !== "GET") return false;
        if (pathname === "/api/preview/status") return handleStatus(res);
        if (pathname === "/api/model3d") return handleModel(res, url);
        if (pathname === "/api/model3d/texture") return handleTexture(res, url);
        if (pathname === "/api/character3d") return handleCharacter(res, url);
        return false;
    }

    return { handle, gameStatus, baseRoot, packRoot };
}
