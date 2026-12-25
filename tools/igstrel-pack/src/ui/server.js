/**
 * Local web UI for igstrel-pack (step 6).
 *
 * - binds to 127.0.0.1 only;
 * - no framework, no build step: Node http + static ES modules from ./public;
 * - reads/writes only the opened pack.json (and reads icons from the pack dir
 *   or the bundled assets/icons library);
 * - validation and compilation go through the same core as the CLI.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compilePack } from "../core/compile.js";
import { countIssues, formatIssue } from "../core/diagnostics.js";
import {
    FIELD_DESCRIPTORS,
    ITEM_TYPE_INFO,
    MODIFIER_INFO,
    SUPPORTED_TYPES,
    TYPE_FIELD_DESCRIPTORS,
    TYPE_TOP_FIELDS,
} from "../core/schema.js";
import { makeItemPlaceholder } from "../icons/placeholder.js";
import { readBaseFacts } from "../cli/base.js";
import { createAssetReader, findDefaultOutDir } from "../cli/io.js";
import { applyRebuildPlan, planRebuild, summarizePlan } from "../cli/sync.js";
import { BASE_CONTRACT } from "../core/base-contract.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "public");
const packageRoot = path.resolve(here, "..", "..");
const iconsLibraryDir = path.join(packageRoot, "assets", "icons");
const repoRoot = path.resolve(packageRoot, "..", "..");
const repoBaseModDir = path.join(repoRoot, "Contents", "mods", "NizshiyIgstrel");

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
};

function sendJson(res, status, payload) {
    const body = Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": body.length,
        "Cache-Control": "no-store",
    });
    res.end(body);
}

function sendText(res, status, text, contentType = "text/plain; charset=utf-8") {
    const body = Buffer.from(text, "utf8");
    res.writeHead(status, {
        "Content-Type": contentType,
        "Content-Length": body.length,
        "Cache-Control": "no-store",
    });
    res.end(body);
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new Error("Слишком большой запрос."));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            try {
                const text = Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, "");
                resolve(text === "" ? {} : JSON.parse(text));
            } catch (cause) {
                reject(new Error(`Некорректный JSON в запросе: ${cause.message}`));
            }
        });
        req.on("error", reject);
    });
}

function isInside(root, target) {
    const relative = path.relative(root, target);
    return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`)
        && !path.isAbsolute(relative);
}

function writeFileAtomic(target, text) {
    const directory = path.dirname(target);
    fs.mkdirSync(directory, { recursive: true });
    const temporary = path.join(directory, `.${path.basename(target)}.ui-${process.pid}-${Date.now()}.tmp`);
    try {
        fs.writeFileSync(temporary, text, { encoding: "utf8", flag: "wx" });
        fs.renameSync(temporary, target);
    } catch (cause) {
        try {
            fs.rmSync(temporary, { force: true });
        } catch {
            // best effort
        }
        throw cause;
    }
}

function listIconsInDir(directory, relativeBase = "", depth = 0) {
    const result = [];
    if (depth > 4) {
        return result;
    }
    let entries;
    try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
        return result;
    }
    for (const entry of entries) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") {
            continue;
        }
        const relative = relativeBase === "" ? entry.name : `${relativeBase}/${entry.name}`;
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            result.push(...listIconsInDir(absolute, relative, depth + 1));
            continue;
        }
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".png") || entry.name.startsWith("Item_")) {
            continue;
        }
        result.push({ file: relative, source: "pack" });
    }
    return result;
}

function listBaseIcons() {
    const dir = path.join(repoBaseModDir, "common", "media", "textures");
    try {
        return fs.readdirSync(dir)
            .filter((name) => name.startsWith("Item_") && name.toLowerCase().endsWith(".png"))
            .map((name) => name.slice("Item_".length, -".png".length))
            .sort();
    } catch {
        return [];
    }
}

function loadBaseFactsIfPossible() {
    if (!fs.existsSync(path.join(repoBaseModDir, "42.23"))) {
        return null;
    }
    try {
        const loaded = readBaseFacts(repoBaseModDir);
        if (loaded.issues.some((entry) => entry.severity === "error")) {
            return null;
        }
        return loaded.facts;
    } catch {
        return null;
    }
}

function defaultOutDir(packFile, packId) {
    if (!packId) {
        return "";
    }
    const found = findDefaultOutDir(packFile, packId);
    return found ?? path.join(path.dirname(packFile), "out", packId);
}

function resolveUiOutDir(packFile, packId, override) {
    if (override !== null && override !== undefined && override !== "") {
        return path.resolve(String(override));
    }
    return defaultOutDir(packFile, packId);
}

const PLACEHOLDER_TYPE_BY_KIND = {
    mod: "mod",
    body: "body",
    battery: "battery",
    magazine: "magazine",
    ammo: "ammo",
    attachment: "mod",
};

function describe(context, packInput) {
    const packCalibers = (packInput?.items ?? [])
        .filter((item) => item?.type === "caliber" && typeof item.id === "string" && item.id !== "")
        .map((item) => item.id);
    const caliberOptions = [...new Set([...knownCalibers(repoBaseModDir), ...packCalibers])].sort();
    const types = SUPPORTED_TYPES.map((id) => ({
        id,
        title: ITEM_TYPE_INFO[id].title,
        description: ITEM_TYPE_INFO[id].description,
        fields: TYPE_FIELD_DESCRIPTORS[id],
        topFields: TYPE_TOP_FIELDS[id],
    }));
    return {
        ok: true,
        packFile: context.packFile,
        defaultOutDir: defaultOutDir(context.packFile, packInput?.pack?.id),
        types,
        rootFields: FIELD_DESCRIPTORS,
        base: {
            branches: BASE_CONTRACT.branches,
            modifiers: BASE_CONTRACT.modifiers,
            modifierInfo: MODIFIER_INFO,
            grants: BASE_CONTRACT.grants,
            slotTypes: BASE_CONTRACT.slotTypes,
            platforms: BASE_CONTRACT.platforms,
            lootContainers: BASE_CONTRACT.lootContainers,
            icons: listBaseIcons(),
            magazines: Array.isArray(BASE_CONTRACT.magazines) ? BASE_CONTRACT.magazines.slice() : [],
        },
        calibers: caliberOptions,
    };
}

/** Caliber IDs available for suggestions: base data plus any pack in the repo. */
function knownCalibers(baseDir) {
    const ids = new Set(Array.isArray(BASE_CONTRACT.calibers) ? BASE_CONTRACT.calibers : []);
    try {
        const lua = fs.readFileSync(path.join(baseDir, "42.23", "media", "lua", "shared", "Igstrel",
            "IgstrelCalibers.lua"), "utf8");
        const listStart = lua.indexOf("IgstrelCalibers.LIST");
        const block = listStart >= 0 ? lua.slice(listStart) : lua;
        const regex = /^\s{4}([A-Za-z0-9_.-]+)\s*=\s*\{/gm;
        let match;
        while ((match = regex.exec(block)) !== null) {
            ids.add(match[1]);
        }
    } catch {
        // base checkout may be absent; snapshot is enough
    }
    try {
        const packsDir = path.join(path.dirname(baseDir), "..", "..", "packs");
        if (fs.existsSync(packsDir)) {
            for (const entry of fs.readdirSync(packsDir, { withFileTypes: true })) {
                if (!entry.isDirectory()) continue;
                const packFile = path.join(packsDir, entry.name, "pack.json");
                if (!fs.existsSync(packFile)) continue;
                try {
                    const pack = JSON.parse(fs.readFileSync(packFile, "utf8").replace(/^\uFEFF/, ""));
                    for (const item of pack?.items ?? []) {
                        if (item?.type === "caliber" && typeof item.id === "string") {
                            ids.add(item.id);
                        }
                    }
                } catch {
                    // skip broken pack
                }
            }
        }
    } catch {
        // no packs dir
    }
    return [...ids].sort();
}

function summarizeIssues(issues) {
    return issues.map((entry) => ({ ...entry, text: formatIssue(entry) }));
}

function compareOutputs(outDir, compiled) {
    const planResult = planRebuild(outDir, compiled.files, compiled.manifest.packId);
    if (planResult.plan === null) {
        return { plan: null, changes: null, issues: planResult.issues };
    }
    return { plan: planResult.plan, changes: summarizePlan(planResult.plan), issues: planResult.issues };
}

export function createUiServer(options = {}) {
    const packFile = path.resolve(options.packFile);
    const context = { packFile };
    const outOverride = options.outDir ? path.resolve(options.outDir) : null;
    const baseFacts = loadBaseFactsIfPossible();

    function targetOutDir(packInput, override = null) {
        if (outOverride !== null) {
            return outOverride;
        }
        return resolveUiOutDir(packFile, packInput?.pack?.id, override);
    }

    function readPack() {
        let text;
        try {
            text = fs.readFileSync(packFile, "utf8").replace(/^\uFEFF/, "");
        } catch (cause) {
            return { error: cause.code === "ENOENT"
                ? `Файл pack.json не найден: ${packFile}`
                : `Не удалось прочитать pack.json: ${cause.message}` };
        }
        let pack;
        try {
            pack = JSON.parse(text);
        } catch (cause) {
            return { error: `pack.json не является корректным JSON: ${cause.message}` };
        }
        return { pack, text };
    }

    function validationPayload(packInput, overrideOutDir = null) {
        const analyze = analyzePack(packInput);
        const outDir = targetOutDir(packInput, overrideOutDir);
        let planInfo = { plan: null, changes: null, issues: [] };
        if (analyze.compiled.manifest !== null && outDir) {
            planInfo = compareOutputs(outDir, analyze.compiled);
        }
        const issues = summarizeIssues([...analyze.compiled.issues, ...planInfo.issues]);
        const counts = countIssues(issues);
        return {
            ok: counts.errors === 0,
            summary: counts,
            issues,
            outDir,
            files: analyze.compiled.files.map((file) => ({
                path: file.path,
                size: typeof file.content === "string"
                    ? Buffer.byteLength(file.content, "utf8")
                    : file.content.length,
                kind: typeof file.content === "string" ? "text" : "binary",
            })),
            changes: planInfo.changes,
            manifest: analyze.compiled.manifest,
        };
    }

    function analyzePack(packInput) {
        const readAsset = createAssetReader(path.dirname(packFile));
        const compiled = compilePack(packInput, { readAsset, baseFacts });
        return { compiled, readAsset };
    }

    const server = http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? "/", "http://127.0.0.1");
            const pathname = url.pathname;

            if (pathname === "/api/describe" && req.method === "GET") {
                const packId = readPack().pack?.pack?.id;
                const payload = describe(context, readPack().pack);
                payload.defaultOutDir = outOverride !== null ? outOverride : defaultOutDir(packFile, packId);
                payload.outFixed = outOverride !== null;
                return sendJson(res, 200, payload);
            }

            if (pathname === "/api/pack" && req.method === "GET") {
                const loaded = readPack();
                if (loaded.error) {
                    return sendJson(res, 200, { ok: false, error: loaded.error, packFile });
                }
                return sendJson(res, 200, { ok: true, packFile, pack: loaded.pack });
            }

            if (pathname === "/api/pack" && req.method === "PUT") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                if (!body || typeof body !== "object" || body.pack === undefined) {
                    return sendJson(res, 400, { ok: false, error: "Ожидается { pack: <объект pack.json> }." });
                }
                const text = `${JSON.stringify(body.pack, null, 2)}\n`;
                try {
                    writeFileAtomic(packFile, text);
                } catch (cause) {
                    return sendJson(res, 500, { ok: false, error: `Не удалось записать pack.json: ${cause.message}` });
                }
                return sendJson(res, 200, { ok: true, packFile, saved: true });
            }

            if (pathname === "/api/validate" && req.method === "POST") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                if (!body || typeof body !== "object" || !body.pack) {
                    return sendJson(res, 400, { ok: false, error: "Ожидается { pack: <объект pack.json> }." });
                }
                return sendJson(res, 200, validationPayload(body.pack, body.outDir ?? null));
            }

            if (pathname === "/api/compile" && req.method === "POST") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                if (!body || typeof body !== "object" || !body.pack) {
                    return sendJson(res, 400, { ok: false, error: "Ожидается { pack: <объект pack.json> }." });
                }
                const dryRun = Boolean(body.dryRun);
                const analyze = analyzePack(body.pack);
                const overrideOutDir = body.outDir ?? null;
                const errors = countIssues(analyze.compiled.issues).errors;
                if (errors > 0 || analyze.compiled.manifest === null) {
                    return sendJson(res, 200, { ok: false, payload: validationPayload(body.pack, overrideOutDir) });
                }
                const outDir = targetOutDir(body.pack, overrideOutDir);
                if (!outDir) {
                    return sendJson(res, 200, { ok: false, payload: validationPayload(body.pack, overrideOutDir) });
                }
                let planResult;
                try {
                    planResult = planRebuild(outDir, analyze.compiled.files, analyze.compiled.manifest.packId);
                } catch (cause) {
                    return sendJson(res, 500, { ok: false, error: `Не удалось спланировать сборку: ${cause.message}` });
                }
                const issues = summarizeIssues([...analyze.compiled.issues, ...planResult.issues]);
                const counts = countIssues(issues);
                if (counts.errors > 0 || planResult.plan === null) {
                    return sendJson(res, 200, {
                        ok: false,
                        payload: {
                            ok: false,
                            summary: counts,
                            issues,
                            outDir,
                            dryRun,
                        },
                    });
                }
                if (dryRun) {
                    if (body.save === true) {
                        try {
                            writeFileAtomic(packFile, `${JSON.stringify(body.pack, null, 2)}\n`);
                        } catch (cause) {
                            return sendJson(res, 500, { ok: false, error: `Не удалось записать pack.json: ${cause.message}` });
                        }
                    }
                    return sendJson(res, 200, {
                        ok: true,
                        payload: {
                            ok: true,
                            dryRun: true,
                            summary: counts,
                            issues,
                            outDir,
                            fileCount: planResult.plan.outputs.length,
                            changes: summarizePlan(planResult.plan),
                        },
                    });
                }
                try {
                    const applied = applyRebuildPlan(planResult.plan);
                    writeFileAtomic(packFile, `${JSON.stringify(body.pack, null, 2)}\n`);
                    return sendJson(res, 200, {
                        ok: true,
                        payload: {
                            ok: true,
                            dryRun: false,
                            summary: counts,
                            issues,
                            outDir,
                            fileCount: planResult.plan.outputs.length,
                            changes: summarizePlan(planResult.plan),
                            written: applied.written,
                            removed: applied.removed,
                        },
                    });
                } catch (cause) {
                    return sendJson(res, 500, { ok: false, error: `Ошибка записи: ${cause.message}` });
                }
            }

            if (pathname === "/api/files" && req.method === "POST") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                const analyze = analyzePack(body?.pack);
                const file = analyze.compiled.files.find((entry) => entry.path === body.path);
                if (!file) {
                    return sendJson(res, 404, { ok: false, error: "Файл не найден в текущей сборке." });
                }
                const isText = typeof file.content === "string";
                return sendJson(res, 200, {
                    ok: true,
                    path: file.path,
                    kind: isText ? "text" : "binary",
                    text: isText ? file.content : null,
                    size: isText ? Buffer.byteLength(file.content, "utf8") : file.content.length,
                });
            }

            if (pathname === "/api/icon" && req.method === "GET") {
                const file = url.searchParams.get("file") ?? "";
                if (file === "__placeholder__") {
                    return sendText(res, 404, "no placeholder file");
                }
                const target = path.resolve(path.dirname(packFile), ...file.split("/"));
                if (!isInside(path.dirname(packFile), target)) {
                    return sendJson(res, 403, { ok: false, error: "Файл вне папки пака." });
                }
                try {
                    const data = fs.readFileSync(target);
                    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": data.length, "Cache-Control": "no-store" });
                    return res.end(data);
                } catch {
                    return sendJson(res, 404, { ok: false, error: "Файл не найден." });
                }
            }

            if (pathname === "/api/icons" && req.method === "GET") {
                const packIcons = listIconsInDir(path.dirname(packFile), "");
                const libraryIcons = listIconsInDir(iconsLibraryDir, "");
                return sendJson(res, 200, {
                    ok: true,
                    pack: packIcons.map((entry) => entry.file),
                    library: libraryIcons.map((entry) => entry.file),
                    base: listBaseIcons(),
                });
            }

            if (pathname === "/api/placeholder" && req.method === "GET") {
                const type = url.searchParams.get("type") ?? "mod";
                const id = url.searchParams.get("id") ?? "";
                const kind = PLACEHOLDER_TYPE_BY_KIND[type] ?? "mod";
                const bytes = makeItemPlaceholder(kind, id);
                res.writeHead(200, { "Content-Type": "image/png", "Content-Length": bytes.length, "Cache-Control": "no-store" });
                return res.end(bytes);
            }

            if (pathname === "/api/base-icon" && req.method === "GET") {
                const name = url.searchParams.get("name") ?? "";
                if (!/^[A-Za-z0-9_.-]+$/.test(name) || !BASE_CONTRACT.icons.includes(name)) {
                    return sendJson(res, 404, { ok: false, error: "Базовая иконка не найдена." });
                }
                const target = path.join(repoBaseModDir, "common", "media", "textures", `Item_${name}.png`);
                try {
                    const data = fs.readFileSync(target);
                    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": data.length, "Cache-Control": "no-store" });
                    return res.end(data);
                } catch {
                    return sendJson(res, 404, { ok: false, error: "Файл иконки базы не найден." });
                }
            }

            if (pathname.startsWith("/icons-library/") && req.method === "GET") {
                const relative = decodeURIComponent(pathname.slice("/icons-library/".length));
                const target = path.resolve(iconsLibraryDir, ...relative.split("/"));
                if (!isInside(iconsLibraryDir, target)) {
                    return sendJson(res, 403, { ok: false, error: "Недопустимый путь." });
                }
                try {
                    const data = fs.readFileSync(target);
                    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": data.length, "Cache-Control": "no-store" });
                    return res.end(data);
                } catch {
                    return sendJson(res, 404, { ok: false, error: "Файл не найден." });
                }
            }

            if (pathname === "/shared/model-ops.js" && req.method === "GET") {
                return serveShared(res, "model-ops.js");
            }
            if (pathname === "/" && req.method === "GET") {
                return serveStatic(res, "index.html");
            }
            if (pathname.startsWith("/") && req.method === "GET") {
                return serveStatic(res, pathname.slice(1));
            }
            return sendJson(res, 404, { ok: false, error: "Не найдено." });
        } catch (cause) {
            return sendJson(res, 500, { ok: false, error: `Внутренняя ошибка: ${cause.message}` });
        }
    });

    function serveShared(res, name) {
        // Only whitelisted pure modules from src/ui/ are exposed to the browser.
        const allowed = new Map([["model-ops.js", path.join(here, "model-ops.js")]]);
        const target = allowed.get(name);
        if (!target) {
            return sendText(res, 404, "Not found");
        }
        try {
            const data = fs.readFileSync(target);
            res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Content-Length": data.length, "Cache-Control": "no-store" });
            return res.end(data);
        } catch {
            return sendText(res, 404, "Not found");
        }
    }

    function serveStatic(res, relative) {
        const target = path.resolve(publicDir, ...relative.split("/"));
        if (!isInside(publicDir, target)) {
            return sendText(res, 404, "Not found");
        }
        let data;
        try {
            const stat = fs.statSync(target);
            if (!stat.isFile()) {
                return sendText(res, 404, "Not found");
            }
            data = fs.readFileSync(target);
        } catch {
            return sendText(res, 404, "Not found");
        }
        const type = MIME[path.extname(target).toLowerCase()] ?? "application/octet-stream";
        res.writeHead(200, { "Content-Type": type, "Content-Length": data.length, "Cache-Control": "no-store" });
        res.end(data);
    }

    return server;
}

export function runUi({ packFile, outDir = null, port = 4731, host = "127.0.0.1" } = {}) {
    if (!packFile) {
        throw new Error("Не указан путь к pack.json.");
    }
    const absolute = path.resolve(packFile);
    if (!fs.existsSync(absolute)) {
        throw new Error(`Файл pack.json не найден: ${absolute}`);
    }
    const server = createUiServer({ packFile: absolute, outDir });
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
            const address = server.address();
            const actualPort = typeof address === "object" && address ? address.port : port;
            console.log(`igstrel-pack UI: http://${host}:${actualPort}/ (pack: ${absolute})`);
            const shutdown = () => {
                server.close(() => resolve(0));
            };
            process.once("SIGINT", shutdown);
            process.once("SIGTERM", shutdown);
        });
    });
}
