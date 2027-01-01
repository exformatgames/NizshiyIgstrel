/**
 * Прототип сцены для спайка (этап 0, подшаг 0.6).
 *
 * Отдаёт страницу с three.js и JSON с геометрией моделей:
 *   - ванильный `M16_Rifle.x` из установленной PZ (`--game <PZ media>` или автопоиск);
 *   - `igstrel_base_rifle_v0_8.fbx` из пака (с `pzAxes` = мир PZ, scale 0.01);
 *   - `igstrel_base_rifle.fbx` из test/fixtures/models.
 * Ассеты PZ читаются на лету и в репозиторий не копируются.
 *
 * Запуск:
 *   node src/preview/prototype/server.js [--port 4740] [--host 127.0.0.1] [--game <PZ media>]
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseFbx } from "../fbx.js";
import { expandXMesh, meshBounds, parseXModel } from "../x-model.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(here, "..", "..", "..");
const repoRoot = path.resolve(packageRoot, "..", "..");
const vendorDir = path.join(packageRoot, "src", "ui", "public", "vendor");

const DEFAULT_PORT = 4740;
const DEFAULT_HOST = "127.0.0.1";

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
};

class PrototypeHttpError extends Error {
    constructor(status, message) {
        super(message);
        this.name = "PrototypeHttpError";
        this.status = status;
    }
}

/**
 * Ищет каталог `ProjectZomboid/media`: явный аргумент (можно указать и корень игры),
 * затем переменная окружения `IGSTREL_PZ_MEDIA` и стандартные пути Steam.
 */
export function resolveGameDir(explicit) {
    const candidates = [
        explicit,
        process.env.IGSTREL_PZ_MEDIA,
        "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media",
        "C:/Program Files/Steam/steamapps/common/ProjectZomboid/media",
        "D:/Steam/steamapps/common/ProjectZomboid/media",
    ].filter((value) => typeof value === "string" && value.trim() !== "");
    for (const candidate of candidates) {
        const resolved = path.resolve(candidate);
        if (fs.existsSync(path.join(resolved, "models_X"))) return resolved;
        const nested = path.join(resolved, "media");
        if (fs.existsSync(path.join(nested, "models_X"))) return nested;
    }
    return null;
}

function buildModelDescriptors(gameDir) {
    const packModelsDir = path.join(
        repoRoot,
        "Contents",
        "mods",
        "NizshiyIgstrel",
        "common",
        "media",
        "models_X",
        "NizshiyIgstrel",
    );
    const packTexturesDir = path.join(
        repoRoot,
        "Contents",
        "mods",
        "NizshiyIgstrel",
        "common",
        "media",
        "textures",
        "NizshiyIgstrel",
    );
    const fixtureDir = path.join(packageRoot, "test", "fixtures", "models");
    return [
        {
            id: "m16-rifle",
            label: "M16_Rifle.x — ванильный AssaultRifle",
            kind: "x",
            file: gameDir ? path.join(gameDir, "models_X", "weapons", "firearm", "M16_Rifle.x") : null,
            textures: gameDir ? [path.join(gameDir, "textures", "weapons", "firearm", "M16_Rifle.png")] : [],
            pzAxes: false,
            suggestedScale: 1.035,
            note: "scale 1.035 из models_weapons.txt; координаты .x как в PZ (ось ствола +Y)",
        },
        {
            id: "igstrel-mk2",
            label: "igstrel_base_rifle_v0_8.fbx — IgstrelMk2 (pack)",
            kind: "fbx",
            file: path.join(packModelsDir, "igstrel_base_rifle_v0_8.fbx"),
            textures: [path.join(packTexturesDir, "igstrel_rifle_base.png")],
            pzAxes: true,
            suggestedScale: 0.01,
            note: "scale 0.01 из igstrel_models.txt; pzAxes = мир PZ (зеркало Z: pz = (x, y, -z))",
        },
        {
            id: "igstrel-fixture",
            label: "igstrel_base_rifle.fbx — фикстура теста FBX",
            kind: "fbx",
            file: path.join(fixtureDir, "igstrel_base_rifle.fbx"),
            textures: [
                path.join(fixtureDir, "igstrel_rifle_base.png"),
                path.join(packTexturesDir, "igstrel_rifle_base.png"),
            ],
            pzAxes: true,
            suggestedScale: 1,
            note: "фикстура парсера FBX (единицы крупные, масштаб не из скрипта)",
        },
    ];
}

function resolveTexturePath(descriptor) {
    for (const candidate of descriptor.textures ?? []) {
        if (candidate && fs.existsSync(candidate)) return candidate;
    }
    return null;
}

function modelSummary(descriptor) {
    const available = Boolean(descriptor.file && fs.existsSync(descriptor.file));
    const texturePath = resolveTexturePath(descriptor);
    return {
        id: descriptor.id,
        label: descriptor.label,
        format: descriptor.kind === "x" ? "x" : "fbx",
        file: descriptor.file,
        available,
        textureAvailable: Boolean(texturePath),
        textureName: texturePath ? path.basename(texturePath) : null,
        suggestedScale: descriptor.suggestedScale,
        pzAxesDefault: descriptor.pzAxes,
        note: descriptor.note,
        reason: descriptor.file
            ? (available ? null : "файл модели не найден")
            : "PZ media не найден; укажите --game <ProjectZomboid/media>",
    };
}

function combineBounds(meshes) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const mesh of meshes) {
        for (let axis = 0; axis < 3; axis += 1) {
            if (mesh.bounds.min[axis] < min[axis]) min[axis] = mesh.bounds.min[axis];
            if (mesh.bounds.max[axis] > max[axis]) max[axis] = mesh.bounds.max[axis];
        }
    }
    if (!meshes.length) return { min: [0, 0, 0], max: [0, 0, 0] };
    return { min, max };
}

function loadModelData(descriptor, { pzAxes }) {
    if (!descriptor.file) {
        throw new PrototypeHttpError(404, descriptor.id === "m16-rifle"
            ? "Project Zomboid media не найден: запустите с --game <ProjectZomboid/media>."
            : "Файл модели не задан.");
    }
    if (!fs.existsSync(descriptor.file)) {
        throw new PrototypeHttpError(404, `Файл модели не найден: ${descriptor.file}`);
    }
    const warnings = [];
    const meshes = [];
    if (descriptor.kind === "x") {
        const parsed = parseXModel(fs.readFileSync(descriptor.file, "utf8"));
        for (const mesh of parsed.meshes) {
            if (!mesh.faces?.length) continue;
            const expanded = expandXMesh(mesh);
            meshes.push({
                name: mesh.name,
                positions: Array.from(expanded.positions),
                normals: Array.from(expanded.normals),
                uvs: expanded.uvs ? Array.from(expanded.uvs) : null,
                indices: Array.from(expanded.indices),
                bounds: meshBounds(mesh),
                groups: [],
            });
            if (!expanded.uvs) warnings.push(`Меш «${mesh.name}» без UV.`);
            if (!mesh.normals) warnings.push(`Меш «${mesh.name}» без MeshNormals — нормали посчитаны по граням.`);
        }
    } else {
        const parsed = parseFbx(fs.readFileSync(descriptor.file), { pzAxes });
        warnings.push(...parsed.warnings);
        for (const mesh of parsed.meshes) {
            meshes.push({
                name: mesh.name,
                positions: Array.from(mesh.positions),
                normals: Array.from(mesh.normals),
                uvs: mesh.uvs ? Array.from(mesh.uvs) : null,
                indices: Array.from(mesh.indices),
                bounds: mesh.bounds,
                groups: mesh.groups,
            });
            if (!mesh.uvs) warnings.push(`Меш «${mesh.name}» без UV.`);
        }
    }
    if (!meshes.length) throw new PrototypeHttpError(422, "В модели нет мешей с гранями.");

    const texturePath = resolveTexturePath(descriptor);
    let vertexCount = 0;
    let triangleCount = 0;
    for (const mesh of meshes) {
        vertexCount += mesh.positions.length / 3;
        triangleCount += mesh.indices.length / 3;
    }
    return {
        ok: true,
        id: descriptor.id,
        label: descriptor.label,
        format: descriptor.kind === "x" ? "x" : "fbx",
        file: descriptor.file,
        pzAxes: descriptor.kind === "x" ? false : Boolean(pzAxes),
        suggestedScale: descriptor.suggestedScale,
        note: descriptor.note,
        bounds: combineBounds(meshes),
        meshes,
        vertexCount,
        triangleCount,
        texture: texturePath
            ? { name: path.basename(texturePath), url: `/api/prototype/texture/${descriptor.id}` }
            : null,
        warnings,
    };
}

function sendJson(res, status, value) {
    const body = Buffer.from(JSON.stringify(value), "utf8");
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": body.length,
        "Cache-Control": "no-store",
    });
    res.end(body);
}

function sendFile(res, filePath, contentType) {
    let data;
    try {
        data = fs.readFileSync(filePath);
    } catch {
        sendJson(res, 404, { ok: false, error: "Файл не найден." });
        return;
    }
    res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": data.length,
        "Cache-Control": "no-store",
    });
    res.end(data);
}

/**
 * Создаёт HTTP-сервер прототипа. Порт 0 можно передать для тестов.
 * @param {{gameDir?: string|null, host?: string, port?: number}} [options]
 */
export function createPrototypeServer({ gameDir = null, host = DEFAULT_HOST, port = DEFAULT_PORT } = {}) {
    const resolvedGameDir = resolveGameDir(gameDir);
    const descriptors = buildModelDescriptors(resolvedGameDir);
    const descriptorsById = new Map(descriptors.map((descriptor) => [descriptor.id, descriptor]));

    const staticFiles = new Map([
        ["/", { file: path.join(here, "index.html"), type: MIME[".html"] }],
        ["/index.html", { file: path.join(here, "index.html"), type: MIME[".html"] }],
        ["/client.js", { file: path.join(here, "client.js"), type: MIME[".js"] }],
        ["/orbit.js", { file: path.join(here, "orbit.js"), type: MIME[".js"] }],
        ["/vendor/three.module.js", { file: path.join(vendorDir, "three.module.js"), type: MIME[".js"] }],
    ]);

    const server = http.createServer((req, res) => {
        try {
            if (req.method !== "GET") {
                sendJson(res, 405, { ok: false, error: "Поддерживается только GET." });
                return;
            }
            const url = new URL(req.url ?? "/", "http://localhost");
            const pathname = url.pathname;

            if (pathname === "/api/prototype/models") {
                sendJson(res, 200, {
                    ok: true,
                    gameDir: resolvedGameDir,
                    models: descriptors.map(modelSummary),
                });
                return;
            }

            const modelMatch = /^\/api\/prototype\/model\/([^/]+)$/.exec(pathname);
            if (modelMatch) {
                const id = decodeURIComponent(modelMatch[1]);
                const descriptor = descriptorsById.get(id);
                if (!descriptor) {
                    sendJson(res, 404, { ok: false, error: `Неизвестная модель: ${id}` });
                    return;
                }
                const pzAxesParam = url.searchParams.get("pzAxes");
                const pzAxes = pzAxesParam === null ? descriptor.pzAxes : pzAxesParam !== "0";
                sendJson(res, 200, loadModelData(descriptor, { pzAxes }));
                return;
            }

            const textureMatch = /^\/api\/prototype\/texture\/([^/]+)$/.exec(pathname);
            if (textureMatch) {
                const id = decodeURIComponent(textureMatch[1]);
                const descriptor = descriptorsById.get(id);
                if (!descriptor) {
                    sendJson(res, 404, { ok: false, error: `Неизвестная модель: ${id}` });
                    return;
                }
                const texturePath = resolveTexturePath(descriptor);
                if (!texturePath) {
                    sendJson(res, 404, { ok: false, error: "Текстура не найдена." });
                    return;
                }
                sendFile(res, texturePath, MIME[".png"]);
                return;
            }

            const staticEntry = staticFiles.get(pathname);
            if (staticEntry) {
                sendFile(res, staticEntry.file, staticEntry.type);
                return;
            }

            sendJson(res, 404, { ok: false, error: "Не найдено." });
        } catch (error) {
            const status = error instanceof PrototypeHttpError ? error.status : 500;
            sendJson(res, status, { ok: false, error: error?.message ?? String(error) });
        }
    });

    return {
        server,
        gameDir: resolvedGameDir,
        models: descriptors.map(modelSummary),
        listen() {
            return new Promise((resolve, reject) => {
                server.once("error", reject);
                server.listen(port, host, () => {
                    server.off("error", reject);
                    const address = server.address();
                    resolve({
                        host,
                        port: typeof address === "object" && address ? address.port : port,
                        gameDir: resolvedGameDir,
                        models: descriptors.map(modelSummary),
                    });
                });
            });
        },
        close() {
            return new Promise((resolve) => {
                if (!server.listening) {
                    resolve();
                    return;
                }
                server.close(() => resolve());
                server.closeIdleConnections?.();
            });
        },
    };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    let values;
    try {
        ({ values } = parseArgs({
            options: {
                port: { type: "string", default: String(DEFAULT_PORT) },
                host: { type: "string", default: DEFAULT_HOST },
                game: { type: "string" },
            },
            allowPositionals: false,
        }));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 2;
    }
    if (values) {
        const port = Number(values.port);
        if (!Number.isInteger(port) || port < 0 || port > 65535) {
            console.error(`Некорректный порт: ${values.port}`);
            process.exitCode = 2;
        } else {
            const instance = createPrototypeServer({ gameDir: values.game ?? null, host: values.host, port });
            instance.listen()
                .then((info) => {
                    console.log(`Прототип спайка 0.6: http://${info.host}:${info.port}/`);
                    console.log(info.gameDir ? `PZ media: ${info.gameDir}` : "PZ media не найден — доступны только FBX из пака/фикстуры (укажите --game <ProjectZomboid/media>).");
                    for (const model of info.models) {
                        console.log(`  ${model.available ? "+" : "-"} ${model.id}: ${model.label}${model.available ? "" : ` (${model.reason})`}`);
                    }
                })
                .catch((error) => {
                    console.error(`Не удалось запустить сервер: ${error.message}`);
                    process.exitCode = 1;
                });
        }
    }
}
