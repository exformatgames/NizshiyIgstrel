/**
 * Local web UI for igstrel-pack (step 6).
 *
 * - binds to 127.0.0.1 only;
 * - no framework, no build step: Node http + static ES modules from ./public;
 * - reads/writes only the opened pack.json (and reads icons from the pack dir
 *   or the bundled assets/icons library);
 * - the only outbound requests are the keyless translation providers used by
 *   POST /api/translate (only when the user asks for a translation suggestion);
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
    ID_PATTERN,
    ITEM_TYPE_INFO,
    MODIFIER_INFO,
    PREFIX_TAGS,
    SCHEMA_VERSION,
    SUPPORTED_TYPES,
    TYPE_FIELD_DESCRIPTORS,
    TYPE_TOP_FIELDS,
    VERSION_PATTERN,
} from "../core/schema.js";
import { makeItemPlaceholder } from "../icons/placeholder.js";
import { readBaseFacts } from "../cli/base.js";
import { createAssetReader, findDefaultOutDir } from "../cli/io.js";
import { applyRebuildPlan, planRebuild, summarizePlan } from "../cli/sync.js";
import { BASE_CONTRACT } from "../core/base-contract.js";
import { BASE_GAME_MODELS } from "../core/base-models.js";
import { isBinaryFbx, referencedTextureNames } from "../core/model-assets.js";
import { inspectPng } from "../icons/png.js";
import { createTranslator } from "./translate.js";
import { createBaseHandlers } from "./base-handlers.js";
import { createPreviewHandlers } from "./preview-handlers.js";
import { createPacksCatalog } from "./packs-catalog.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "public");
const packageRoot = path.resolve(here, "..", "..");
const iconsLibraryDir = path.join(packageRoot, "assets", "icons");
const repoRoot = path.resolve(packageRoot, "..", "..");
const repoBaseModDir = path.join(repoRoot, "Contents", "mods", "NizshiyIgstrel");
const defaultProjectsDir = path.join(repoRoot, "packs");
const examplesDir = path.join(packageRoot, "examples");
const RESERVED_PACK_IDS = new Set(["apply", "getReport", "PROTOCOL_VERSION", "_", "NizshiyIgstrel"]);

function readPackJson(filePath) {
    try {
        const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function projectInfo(filePath, group, activeFile) {
    const pack = readPackJson(filePath);
    const packMeta = pack?.pack ?? {};
    const stat = (() => { try { return fs.statSync(filePath); } catch { return null; } })();
    return {
        id: typeof packMeta.id === "string" ? packMeta.id : path.basename(path.dirname(filePath)),
        name: packMeta.name ?? null,
        folder: path.basename(path.dirname(filePath)),
        group,
        packFile: filePath,
        outDir: defaultOutDir(filePath, packMeta.id ?? ""),
        modifiedMs: stat?.mtimeMs ?? 0,
        active: path.resolve(filePath) === path.resolve(activeFile),
    };
}

/** Scans a directory of pack folders and returns entries with pack.json. */
function scanProjectDirs(root, group, activeFile) {
    const result = [];
    let entries;
    try {
        entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
        return result;
    }
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const packFile = path.join(root, entry.name, "pack.json");
        if (fs.existsSync(packFile)) {
            result.push(projectInfo(packFile, group, activeFile));
        }
    }
    result.sort((a, b) => a.folder.localeCompare(b.folder));
    return result;
}

function listProjects(projectsDir, activeFile) {
    const projects = scanProjectDirs(projectsDir, "projects", activeFile);
    const examples = scanProjectDirs(examplesDir, "examples", activeFile);
    const known = new Set([...projects, ...examples].map((entry) => path.resolve(entry.packFile)));
    const other = [];
    if (activeFile && !known.has(path.resolve(activeFile)) && fs.existsSync(activeFile)) {
        other.push(projectInfo(activeFile, "other", activeFile));
    }
    return { projects, examples, other };
}

const SHORT_PREFIX_TYPES = new Set(["caliber", "ammoType"]);

function defaultPrefixForType(packId, type) {
    const tag = PREFIX_TAGS[type] ?? "Item";
    return SHORT_PREFIX_TYPES.has(type) ? tag : `${packId}${tag}`;
}

function defaultPrefixesForPack(packId, explicit = {}) {
    const prefixes = {};
    for (const type of Object.keys(PREFIX_TAGS)) {
        const value = explicit && typeof explicit === "object" ? explicit[type] : undefined;
        prefixes[type] = typeof value === "string" && value !== "" ? value : defaultPrefixForType(packId, type);
    }
    return prefixes;
}

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_ASSET_BYTES = 64 * 1024 * 1024;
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

function readRawBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > maxBytes) {
                reject(new Error("Файл слишком большой."));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });
}

function safeAssetName(rawName, extension, fallback) {
    const base = String(rawName ?? "").replaceAll("\\", "/").split("/").pop() ?? "";
    if (!base.toLowerCase().endsWith(extension)) {
        return null;
    }
    const stem = base.slice(0, -extension.length);
    const safeStem = stem.replace(/[^A-Za-z0-9_.-]/g, "_").replace(/^[^A-Za-z0-9]+/, "").slice(0, 80);
    return `${safeStem === "" ? fallback : safeStem}${extension}`;
}

function uniqueAssetTarget(directory, fileName, data) {
    const dot = fileName.lastIndexOf(".");
    const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
    const extension = dot > 0 ? fileName.slice(dot) : "";
    let candidate = fileName;
    let counter = 2;
    while (fs.existsSync(path.join(directory, candidate))) {
        const existing = fs.readFileSync(path.join(directory, candidate));
        if (existing.equals(data)) {
            return { fileName: candidate, existed: true };
        }
        candidate = `${stem}_${counter}${extension}`;
        counter += 1;
    }
    return { fileName: candidate, existed: false };
}

function listFilesInDir(directory, relativeBase, extension) {
    const result = [];
    let entries;
    try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
        return result;
    }
    for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        const relative = `${relativeBase}/${entry.name}`;
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            result.push(...listFilesInDir(absolute, relative, extension));
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith(extension)) {
            result.push(relative);
        }
    }
    return result.sort();
}

function isInside(root, target) {
    const relative = path.relative(root, target);
    return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`)
        && !path.isAbsolute(relative);
}

function writeFileAtomic(target, content) {
    const directory = path.dirname(target);
    fs.mkdirSync(directory, { recursive: true });
    const temporary = path.join(directory, `.${path.basename(target)}.ui-${process.pid}-${Date.now()}.tmp`);
    try {
        if (typeof content === "string") {
            fs.writeFileSync(temporary, content, { encoding: "utf8", flag: "wx" });
        } else {
            fs.writeFileSync(temporary, content, { flag: "wx" });
        }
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
        prefixTag: PREFIX_TAGS[id],
    }));
    const packId = packInput?.pack?.id ?? "";
    const explicitPrefixes = packInput?.pack?.prefixes;
    return {
        ok: true,
        packFile: context.packFile,
        packId,
        defaultOutDir: defaultOutDir(context.packFile, packId),
        types,
        rootFields: FIELD_DESCRIPTORS,
        prefixTags: PREFIX_TAGS,
        prefixes: defaultPrefixesForPack(packId, explicitPrefixes),
        base: {
            branches: BASE_CONTRACT.branches,
            modifiers: BASE_CONTRACT.modifiers,
            modifierInfo: MODIFIER_INFO,
            grants: BASE_CONTRACT.grants,
            slotTypes: BASE_CONTRACT.slotTypes,
            platforms: BASE_CONTRACT.platforms,
            lootContainers: BASE_CONTRACT.lootContainers,
            ammoTypes: Array.isArray(BASE_CONTRACT.ammoTypes) ? BASE_CONTRACT.ammoTypes.slice() : [],
            ammoTypeInfo: BASE_CONTRACT.ammoTypeInfo,
            ammoTypeEffects: BASE_CONTRACT.ammoTypeEffects,
            ammoEffectDefaults: BASE_CONTRACT.ammoEffectDefaults,
            ammoEffectRanges: BASE_CONTRACT.ammoEffectRanges,
            ammoEffectBoolKeys: Array.isArray(BASE_CONTRACT.ammoEffectBoolKeys) ? BASE_CONTRACT.ammoEffectBoolKeys.slice() : [],
            ammoEffectStringKeys: Array.isArray(BASE_CONTRACT.ammoEffectStringKeys) ? BASE_CONTRACT.ammoEffectStringKeys.slice() : [],
            icons: listBaseIcons(),
            magazines: Array.isArray(BASE_CONTRACT.magazines) ? BASE_CONTRACT.magazines.slice() : [],
            mods: Array.isArray(BASE_CONTRACT.mods) ? BASE_CONTRACT.mods.slice() : [],
            bodies: (BASE_CONTRACT.bodies ?? []).map((body) => ({ id: body.id, platform: body.platform, calibers: body.calibers })),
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
    const repoRootValue = options.repoRoot ? path.resolve(options.repoRoot) : repoRoot;
    const projectDir = options.projectsDir
        ? path.resolve(options.projectsDir)
        : defaultProjectsDir;
    let packFile = path.resolve(options.packFile);
    const initialPackFile = packFile;
    let context = { packFile };
    const outOverride = options.outDir ? path.resolve(options.outDir) : null;
    const baseFacts = loadBaseFactsIfPossible();
    const translator = createTranslator({
        fetchImpl: typeof options.translateFetch === "function" ? options.translateFetch : undefined,
        providers: Array.isArray(options.translateProviders) ? options.translateProviders : undefined,
        timeoutMs: options.translateTimeoutMs,
    });
    const baseHandlers = createBaseHandlers({
        baseDir: options.baseDir ? path.resolve(options.baseDir) : null,
        repoRoot,
    });
    const previewHandlers = createPreviewHandlers({
        gameDir: options.gameDir ?? null,
        baseDir: options.baseDir ? path.resolve(options.baseDir) : null,
        repoRoot,
        getPackDir: () => packDir(),
    });

    function activeFile() {
        return packFile;
    }

    function activeContext() {
        return context;
    }

    function packDir() {
        return path.dirname(activeFile());
    }

    function listPackModels() {
        const root = path.join(packDir(), "models");
        const files = listFilesInDir(root, "models", ".fbx");
        return files.map((file) => {
            const absolute = path.join(packDir(), ...file.split("/"));
            let size = 0;
            let textureNames = [];
            try {
                size = fs.statSync(absolute).size;
                if (size <= 16 * 1024 * 1024) {
                    textureNames = referencedTextureNames(fs.readFileSync(absolute));
                }
            } catch {
                // file disappeared since listing
            }
            return { file, name: path.basename(absolute), size, textureNames };
        });
    }

    function listPackTextures() {
        return listFilesInDir(path.join(packDir(), "textures"), "textures", ".png");
    }

    function reuseModelNames() {
        const names = new Set(BASE_GAME_MODELS);
        for (const name of baseFacts?.models ?? []) {
            if (typeof name === "string" && name !== "") {
                names.add(name);
            }
        }
        return [...names].sort((a, b) => a.localeCompare(b, "en"));
    }

    async function importAsset(req, res, kind) {
        const isModel = kind === "model";
        const extension = isModel ? ".fbx" : ".png";
        const folder = isModel ? "models" : "textures";
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const fileName = safeAssetName(url.searchParams.get("name"), extension, isModel ? "model" : "texture");
        if (fileName === null) {
            return sendJson(res, 400, { ok: false, error: `Нужен файл с расширением ${extension}.` });
        }
        let data;
        try {
            data = await readRawBody(req, MAX_ASSET_BYTES);
        } catch (cause) {
            return sendJson(res, 400, { ok: false, error: cause.message });
        }
        if (data.length === 0) {
            return sendJson(res, 400, { ok: false, error: "Пустой файл." });
        }
        if (isModel) {
            if (!isBinaryFbx(data)) {
                return sendJson(res, 400, { ok: false, error: "Файл не является бинарным FBX (нет заголовка Kaydara FBX Binary)." });
            }
        } else {
            const png = inspectPng(data);
            if (!png.ok) {
                return sendJson(res, 400, { ok: false, error: `Файл не является корректным PNG (${png.reason}).` });
            }
        }
        const directory = path.join(packDir(), folder);
        if (!isInside(packDir(), directory)) {
            return sendJson(res, 403, { ok: false, error: "Недопустимая папка пака." });
        }
        let target;
        try {
            fs.mkdirSync(directory, { recursive: true });
            target = uniqueAssetTarget(directory, fileName, data);
            if (!target.existed) {
                const targetPath = path.join(directory, target.fileName);
                if (!isInside(packDir(), targetPath)) {
                    return sendJson(res, 403, { ok: false, error: "Недопустимый путь назначения." });
                }
                writeFileAtomic(targetPath, data);
            }
        } catch (cause) {
            return sendJson(res, 500, { ok: false, error: `Не удалось сохранить файл: ${cause.message}` });
        }
        return sendJson(res, 200, {
            ok: true,
            file: `${folder}/${target.fileName}`,
            name: target.fileName,
            size: data.length,
            existed: target.existed,
            ...(isModel ? { textureNames: referencedTextureNames(data) } : {}),
        });
    }

    function targetOutDir(packInput, override = null, forPackFile = activeFile()) {
        if (outOverride !== null) {
            return outOverride;
        }
        return resolveUiOutDir(forPackFile, packInput?.pack?.id, override);
    }

    function readPack() {
        const file = activeFile();
        let text;
        try {
            text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
        } catch (cause) {
            return { error: cause.code === "ENOENT"
                ? `Файл pack.json не найден: ${file}`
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

    function validationPayload(packInput, overrideOutDir = null, packFileValue = activeFile()) {
        const analyze = analyzePack(packInput, packFileValue);
        const outDir = targetOutDir(packInput, overrideOutDir, packFileValue);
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
            packFile: packFileValue,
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

    function analyzePack(packInput, packFileValue = activeFile()) {
        const readAsset = createAssetReader(path.dirname(packFileValue));
        const compiled = compilePack(packInput, { readAsset, baseFacts });
        return { compiled, readAsset };
    }

    function setProjectsDir(dir) {
        if (!dir) return;
        projectsDirValue = path.resolve(dir);
    }

    function projectsDir() {
        return projectsDirValue;
    }

    let projectsDirValue = projectDir;

    function describeActive() {
        const loaded = readPack();
        const payload = describe(activeContext(), loaded.pack);
        payload.file = activeFile();
        payload.packFile = activeFile();
        payload.defaultOutDir = outOverride !== null
            ? outOverride
            : defaultOutDir(activeFile(), loaded.pack?.pack?.id);
        payload.outFixed = outOverride !== null;
        return payload;
    }

    function projectsPayload() {
        const listing = listProjects(projectsDir(), activeFile());
        return { ok: true, projectsDir: projectsDir(), ...listing };
    }

    function safeProjectFolder(id) {
        if (typeof id !== "string" || id.trim() === "" || !ID_PATTERN.test(id)) {
            return null;
        }
        return path.join(projectsDir(), id);
    }

    const server = http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? "/", "http://127.0.0.1");
            const pathname = url.pathname;

            if (await baseHandlers.handle(req, res, url, pathname)) {
                return;
            }

            if (previewHandlers.handle(req, res, url, pathname)) {
                return;
            }

            // Read-only discovery of other content packs for the weapon builder
            // (WB-1b): list available packs, or return payload data for the
            // requested ids (?packs=A,B / ?packId=A). Nothing is written.
            if (pathname === "/api/packs-catalog" && req.method === "GET") {
                const catalog = createPacksCatalog({
                    repoRoot: repoRootValue,
                    projectsDir: projectsDir(),
                    examplesDir,
                });
                const loaded = readPack();
                const active = {
                    id: typeof loaded.pack?.pack?.id === "string" ? loaded.pack.pack.id : null,
                    file: activeFile(),
                };
                const ids = catalog.requestedIdsFromUrl(url.searchParams);
                const listing = catalog.list(active);
                if (ids.length === 0) {
                    return sendJson(res, 200, listing);
                }
                const selected = catalog.load(ids, active);
                return sendJson(res, 200, {
                    ok: true,
                    packs: listing.packs,
                    selected: selected.packs,
                    missing: selected.missing,
                    warnings: selected.warnings,
                });
            }

            if (pathname === "/api/projects" && req.method === "GET") {
                return sendJson(res, 200, projectsPayload());
            }

            if (pathname === "/api/projects/open" && req.method === "POST") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                const target = body?.packFile ?? body?.path;
                if (typeof target !== "string" || target.trim() === "") {
                    return sendJson(res, 400, { ok: false, error: "Укажите packFile проекта." });
                }
                // `target` is a path relative to a known root: the projects dir,
                // the examples dir (group: "examples") or the repo root.
                let resolved;
                if (body?.group === "examples") {
                    resolved = path.resolve(examplesDir, ...target.split("/"));
                } else if (body?.group === "projects") {
                    resolved = path.resolve(projectsDir(), ...target.split("/"));
                } else if (path.isAbsolute(target)) {
                    resolved = path.resolve(target);
                } else {
                    resolved = path.resolve(projectsDir(), ...target.split("/"));
                }
                // Only pack folders directly under the allowed roots are openable:
                // the projects dir, the examples dir and the folder of the pack the
                // server was started with (an explicitly passed workspace pack).
                const candidates = new Set();
                for (const root of [projectsDir(), examplesDir]) {
                    try {
                        for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
                            if (entry.isDirectory()) {
                                candidates.add(path.resolve(root, entry.name, "pack.json"));
                            }
                        }
                    } catch {
                        // root may not exist yet
                    }
                }
                candidates.add(path.resolve(initialPackFile));
                candidates.add(path.resolve(activeFile()));
                const isDirectPackUnder = (root, file) => {
                    const relative = path.relative(path.resolve(root), path.resolve(file));
                    const segments = relative.split(path.sep);
                    return segments.length === 2 && segments[0] !== "" && segments[0] !== ".."
                        && segments[1] === "pack.json";
                };
                const known = candidates.has(path.resolve(resolved))
                    || isDirectPackUnder(projectsDir(), resolved)
                    || isDirectPackUnder(examplesDir, resolved);
                if (!known) {
                    return sendJson(res, 403, { ok: false, error: "Проект вне разрешённой папки проектов." });
                }
                if (!fs.existsSync(resolved)) {
                    return sendJson(res, 404, { ok: false, error: "pack.json не найден." });
                }
                try {
                    JSON.parse(fs.readFileSync(resolved, "utf8").replace(/^\uFEFF/, ""));
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: `Битый pack.json: ${cause.message}` });
                }
                packFile = resolved;
                context = { packFile };
                return sendJson(res, 200, {
                    ok: true,
                    packFile: activeFile(),
                    projects: projectsPayload(),
                    describe: describeActive(),
                    pack: readPack().pack,
                });
            }

            if (pathname === "/api/projects/create" && req.method === "POST") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                const id = typeof body?.id === "string" ? body.id.trim() : "";
                const name = body?.name && typeof body.name === "object" ? body.name : null;
                if (id === "") {
                    return sendJson(res, 400, { ok: false, error: "Укажите ID проекта." });
                }
                if (!ID_PATTERN.test(id)) {
                    return sendJson(res, 400, { ok: false, error: "ID проекта: только A-Za-z0-9 и одиночные разделители . _ - (без пробелов и кириллицы)." });
                }
                if (RESERVED_PACK_IDS.has(id)) {
                    return sendJson(res, 400, { ok: false, error: `ID "${id}" зарезервирован.` });
                }
                if (!name || typeof name.ru !== "string" || name.ru.trim() === ""
                    || typeof name.en !== "string" || name.en.trim() === "") {
                    return sendJson(res, 400, { ok: false, error: "Укажите название проекта на RU и EN." });
                }
                const author = typeof body.author === "string" ? body.author.trim() : "";
                const version = typeof body.version === "string" && body.version.trim() !== ""
                    ? body.version.trim() : "0.1.0";
                if (!VERSION_PATTERN.test(version)) {
                    return sendJson(res, 400, { ok: false, error: "Версия должна быть вида 0.1.0." });
                }
                const folder = safeProjectFolder(id);
                if (folder === null || !isInside(projectsDir(), folder)) {
                    return sendJson(res, 400, { ok: false, error: "Некорректная папка проекта." });
                }
                if (fs.existsSync(folder)) {
                    return sendJson(res, 400, { ok: false, error: `Папка проекта "${id}" уже существует.` });
                }
                const prefixTags = Object.keys(PREFIX_TAGS);
                const prefixes = {};
                for (const type of prefixTags) {
                    const raw = body?.prefixes?.[type];
                    const prefix = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : defaultPrefixForType(id, type);
                    if (!/^[A-Za-z0-9]+$/.test(prefix)) {
                        return sendJson(res, 400, { ok: false, error: `Префикс для "${type}" должен быть из A-Za-z0-9.` });
                    }
                    prefixes[type] = prefix;
                }
                const description = body?.description && typeof body.description === "object"
                    ? { ...body.description } : undefined;
                const packJson = {
                    schemaVersion: SCHEMA_VERSION,
                    pack: {
                        id,
                        name: { ru: name.ru.trim(), en: name.en.trim() },
                        ...(description && (description.ru || description.en) ? { description } : {}),
                        ...(author !== "" ? { author } : {}),
                        version,
                        prefixes,
                    },
                    folders: [],
                    items: [],
                };
                try {
                    fs.mkdirSync(path.join(folder, "icons"), { recursive: true });
                    writeFileAtomic(path.join(folder, "pack.json"), `${JSON.stringify(packJson, null, 2)}\n`);
                } catch (cause) {
                    return sendJson(res, 500, { ok: false, error: `Не удалось создать проект: ${cause.message}` });
                }
                packFile = path.join(folder, "pack.json");
                context = { packFile };
                return sendJson(res, 200, {
                    ok: true,
                    created: true,
                    packFile: activeFile(),
                    projects: projectsPayload(),
                    describe: describeActive(),
                    pack: packJson,
                });
            }

            if (pathname === "/api/describe" && req.method === "GET") {
                return sendJson(res, 200, describeActive());
            }

            if (pathname === "/api/pack" && req.method === "GET") {
                const loaded = readPack();
                if (loaded.error) {
                    return sendJson(res, 200, { ok: false, error: loaded.error, packFile: activeFile() });
                }
                return sendJson(res, 200, { ok: true, packFile: activeFile(), pack: loaded.pack });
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
                    writeFileAtomic(activeFile(), text);
                } catch (cause) {
                    return sendJson(res, 500, { ok: false, error: `Не удалось записать pack.json: ${cause.message}` });
                }
                return sendJson(res, 200, { ok: true, packFile: activeFile(), saved: true });
            }

            if (pathname === "/api/icon-copy" && req.method === "POST") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                const source = typeof body?.from === "string" ? body.from : "";
                if (source === "" || source.includes("..") || path.isAbsolute(source)) {
                    return sendJson(res, 400, { ok: false, error: "Некорректный путь исходной иконки." });
                }
                const sourcePath = path.resolve(iconsLibraryDir, ...source.split("/"));
                if (!isInside(iconsLibraryDir, sourcePath)) {
                    return sendJson(res, 403, { ok: false, error: "Иконка вне библиотеки." });
                }
                let data;
                try {
                    data = fs.readFileSync(sourcePath);
                } catch {
                    return sendJson(res, 404, { ok: false, error: "Иконка не найдена в библиотеке." });
                }
                const targetDir = path.join(path.dirname(activeFile()), "icons");
                const baseName = path.basename(source).replace(/[^A-Za-z0-9_.-]/g, "_");
                const requestedName = typeof body?.as === "string" && body.as.trim() !== ""
                    ? body.as.trim().replace(/[^A-Za-z0-9_.-]/g, "_") : baseName;
                let targetName = requestedName;
                let counter = 2;
                while (fs.existsSync(path.join(targetDir, targetName))) {
                    const current = fs.readFileSync(path.join(targetDir, targetName));
                    if (current.equals(data)) break;
                    const dot = requestedName.lastIndexOf(".");
                    targetName = dot > 0
                        ? `${requestedName.slice(0, dot)}${counter}${requestedName.slice(dot)}`
                        : `${requestedName}${counter}`;
                    counter += 1;
                }
                const targetPath = path.join(targetDir, targetName);
                if (!isInside(path.dirname(activeFile()), targetPath)) {
                    return sendJson(res, 403, { ok: false, error: "Недопустимый путь назначения." });
                }
                try {
                    fs.mkdirSync(targetDir, { recursive: true });
                    if (!fs.existsSync(targetPath)) {
                        fs.writeFileSync(targetPath, data);
                    }
                } catch (cause) {
                    return sendJson(res, 500, { ok: false, error: `Не удалось скопировать иконку: ${cause.message}` });
                }
                return sendJson(res, 200, { ok: true, file: `icons/${targetName}` });
            }

            if (pathname === "/api/translate" && req.method === "POST") {
                let body;
                try {
                    body = await readJsonBody(req);
                } catch (cause) {
                    return sendJson(res, 400, { ok: false, error: cause.message });
                }
                try {
                    const result = await translator.translate({
                        text: body?.text,
                        from: body?.from,
                        to: body?.to,
                    });
                    return sendJson(res, 200, {
                        ok: true,
                        translation: result.translation,
                        provider: result.provider,
                        from: result.from,
                        to: result.to,
                    });
                } catch (cause) {
                    if (cause?.code === "invalid_request" || cause?.code === "too_long") {
                        return sendJson(res, 400, { ok: false, error: cause.message });
                    }
                    return sendJson(res, 502, {
                        ok: false,
                        error: "Переводчик недоступен: нет сети или закончился бесплатный лимит. Попробуйте позже.",
                    });
                }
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
                            writeFileAtomic(activeFile(), `${JSON.stringify(body.pack, null, 2)}\n`);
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
                    writeFileAtomic(activeFile(), `${JSON.stringify(body.pack, null, 2)}\n`);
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

            if (pathname === "/api/models" && req.method === "GET") {
                return sendJson(res, 200, {
                    ok: true,
                    pack: listPackModels(),
                    reuse: reuseModelNames(),
                });
            }

            if (pathname === "/api/textures" && req.method === "GET") {
                return sendJson(res, 200, { ok: true, pack: listPackTextures() });
            }

            if (pathname === "/api/model-import" && req.method === "POST") {
                return await importAsset(req, res, "model");
            }

            if (pathname === "/api/texture-import" && req.method === "POST") {
                return await importAsset(req, res, "texture");
            }

            if (pathname === "/api/icon" && req.method === "GET") {
                const file = url.searchParams.get("file") ?? "";
                if (file === "__placeholder__") {
                    return sendText(res, 404, "no placeholder file");
                }
                const target = path.resolve(path.dirname(activeFile()), ...file.split("/"));
                if (!isInside(path.dirname(activeFile()), target)) {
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
                const packIcons = listIconsInDir(path.dirname(activeFile()), "");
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

export function runUi({ packFile, outDir = null, port = 4731, host = "127.0.0.1", projectsDir = null, baseDir = null, gameDir = null } = {}) {
    if (!packFile) {
        throw new Error("Не указан путь к pack.json.");
    }
    const absolute = path.resolve(packFile);
    if (!fs.existsSync(absolute)) {
        throw new Error(`Файл pack.json не найден: ${absolute}`);
    }
    const server = createUiServer({ packFile: absolute, outDir, projectsDir, baseDir, gameDir });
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
