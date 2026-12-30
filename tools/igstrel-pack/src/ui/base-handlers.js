/**
 * HTTP handlers for the "База" (base mod editor) tab. These operate on the base
 * mod folder (Contents/mods/NizshiyIgstrel) and never touch pack files.
 * Pending uploaded FBX/PNG/icon bytes live in a server-side session map keyed
 * by token and are only written to disk when the user clicks "Сохранить".
 */

import fs from "node:fs";
import path from "node:path";
import { BASE_CONTRACT } from "../core/base-contract.js";
import { isBinaryFbx, referencedTextureNames } from "../core/model-assets.js";
import { inspectPng } from "../icons/png.js";
import {
    checkBaseLayout,
    createBaseAssetReader,
    inspectIconBytes,
    loadBaseState,
    normalizePending,
    resolveBaseDir,
} from "../base/state.js";
import {
    applyBasePlan,
    buildBasePlan,
    resolveStaticModels,
    validateBaseState,
} from "../base/validate.js";
import {
    BASE_MODEL_DIRS,
    BASE_FILES,
} from "../base/state.js";
import {
    ENTITY_FIELDS,
    PART_SCRIPT_FIELDS,
    SCRIPT_SECTIONS,
    WEAPON_SCRIPT_FIELDS,
    inferScriptField,
} from "../base/field-registry.js";
import { AMMO_EFFECT_GROUPS, AMMO_EFFECT_META, MODIFIER_INFO } from "../core/schema.js";
import { BASE_GAME_MODEL_DEFS } from "../core/base-model-defs.js";
import { fieldTooltipInfo, platformFieldTooltipInfo } from "../base/weapon-field-info.js";

const MAX_ASSET_BYTES = 64 * 1024 * 1024;

function sendJson(res, status, payload) {
    const body = Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": body.length,
        "Cache-Control": "no-store",
    });
    res.end(body);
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

function readJson(req) {
    return readRawBody(req, 96 * 1024 * 1024).then((buffer) => {
        try {
            return JSON.parse(buffer.toString("utf8") || "{}");
        } catch (cause) {
            throw new Error(`Некорректный JSON: ${cause.message}`);
        }
    });
}

function safeBaseName(rawName, extension, fallback) {
    const base = String(rawName ?? "").replaceAll("\\", "/").split("/").pop() ?? "";
    if (!base.toLowerCase().endsWith(extension)) {
        return null;
    }
    const stem = base.slice(0, -extension.length);
    const safe = stem.replace(/[^A-Za-z0-9_.-]/g, "_").replace(/^[^A-Za-z0-9]+/, "").slice(0, 80);
    return `${safe === "" ? fallback : safe}${extension}`;
}

function isInside(root, target) {
    const relative = path.relative(path.resolve(root), path.resolve(target));
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function listSubdir(root, relativeDir, extension, urlPrefix = null) {
    const dir = path.join(root, ...relativeDir.split("/"));
    const result = [];
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return result;
    }
    for (const entry of entries) {
        if (!entry.isFile() || entry.name.startsWith(".") || !entry.name.toLowerCase().endsWith(extension)) continue;
        const absolute = path.join(dir, entry.name);
        let textureNames = [];
        if (extension === ".fbx") {
            try {
                if (fs.statSync(absolute).size <= 16 * 1024 * 1024) {
                    textureNames = referencedTextureNames(fs.readFileSync(absolute));
                }
            } catch { /* ignore */ }
        }
        result.push({
            file: `${urlPrefix ?? relativeDir}/${entry.name}`,
            name: entry.name,
            size: fs.statSync(absolute).size,
            textureNames,
        });
    }
    return result.sort((a, b) => a.file.localeCompare(b.file, "en"));
}

/**
 * Creates the base-editor handler bound to `options.baseDir`.
 * Returns { handle(req, res, url, pathname): Promise<boolean> } — true when handled.
 */
export function createBaseHandlers(options = {}) {
    const configuredBase = options.baseDir ? path.resolve(options.baseDir) : null;
    const baseRoot = () => configuredBase ?? resolveBaseDir(path.resolve(options.repoRoot ?? ".")) ?? null;
    // Pending uploads (not yet written to disk), reset on save and on browser reset.
    let pending = normalizePending({});
    let lastKnownRoot = null;

    function root() {
        const found = baseRoot();
        if (found === null || !fs.existsSync(found)) return null;
        lastKnownRoot = found;
        return found;
    }

    function basePayload() {
        const dir = root();
        if (dir === null) {
            return { ok: false, error: "База NizshiyIgstrel не найдена (ожидается Contents/mods/NizshiyIgstrel)." };
        }
        const missing = checkBaseLayout(dir);
        if (missing.length > 0) {
            return { ok: false, error: `В базе не хватает файлов: ${missing.join(", ")}.` };
        }
        try {
            const state = loadBaseState(dir);
            const issues = validateBaseState(state, pending);
            state.pending = { icons: pending.icons };
            const modelFiles = listSubdir(dir, BASE_MODEL_DIRS.models, ".fbx", "models");
            const textureFiles = listSubdir(dir, BASE_MODEL_DIRS.textures, ".png", "textures");
            // Game model definitions for the models actually used/offered (mesh, texture, scale, attachments).
            const baseModelDefs = {};
            for (const [name, entry] of Object.entries(BASE_GAME_MODEL_DEFS)) {
                baseModelDefs[name] = [entry[0], entry[1] || null, entry[2] || 0, entry[3] || {}];
            }
            const { issues: stateIssues, ...slimState } = state;
            void stateIssues;
            return {
                ok: true,
                root: dir,
                base: slimState,
                pendingMeta: pendingMeta(),
                issues: issues.map((entry) => ({ ...entry, text: entry.message })),
                options: {
                    branches: Object.keys(BASE_CONTRACT.branches),
                    slotTypes: BASE_CONTRACT.slotTypes,
                    calibers: state.options.calibers,
                    bodies: state.options.bodies,
                    mods: state.options.mods,
                    ammoTypes: state.options.ammoTypes,
                    platforms: state.options.platforms,
                    baseModels: Object.keys(BASE_GAME_MODEL_DEFS),
                    modelFiles,
                    textureFiles,
                    itemTypes: Object.values(state.physicalItems).map((item) => item.itemType).filter(Boolean),
                    modifierKeys: BASE_CONTRACT.modifiers ?? [],
                    grants: BASE_CONTRACT.grants ?? ["batteryHotSwap"],
                },
                meta: {
                    baseModelDefs,
                    baseScriptModelDefs: baseScriptModelDefs(state),
                    weaponScriptFields: withTooltips(WEAPON_SCRIPT_FIELDS, fieldTooltipInfo),
                    partScriptFields: PART_SCRIPT_FIELDS,
                    entityFields: {
                        ...ENTITY_FIELDS,
                        weapon: withTooltips(ENTITY_FIELDS.weapon, platformFieldTooltipInfo),
                    },
                    scriptSections: SCRIPT_SECTIONS,
                    modifierInfo: MODIFIER_INFO,
                    ammoEffectGroups: AMMO_EFFECT_GROUPS,
                    ammoEffectMeta: AMMO_EFFECT_META,
                    defaultAmmoEffects: state.data.ammoDefaults,
                },
            };
        } catch (cause) {
            return { ok: false, error: `Не удалось прочитать базу: ${cause.message}` };
        }
    }

    /**
     * Attaches `tooltip` info to script field descriptors for the UI: only for
     * weapon fields for now (section "База" → "Оружие").
     */
    function withTooltips(fields, resolver) {
        if (typeof resolver !== "function") return fields;
        const result = {};
        for (const [key, descriptor] of Object.entries(fields)) {
            const tooltip = resolver(key, descriptor);
            result[key] = tooltip ? { ...descriptor, tooltip } : descriptor;
        }
        return result;
    }

    function baseScriptModelDefs(state) {
        const result = {};
        for (const entry of state.data.modelScript ?? []) {
            result[entry.name] = {
                mesh: entry.mesh,
                texture: entry.texture ?? null,
                scale: entry.scale ?? null,
                attachments: entry.attachments ?? {},
            };
        }
        return result;
    }

    function pendingMeta() {
        return {
            models: Object.entries(pending.models).map(([token, p]) => ({
                token, name: p.name, size: p.data?.length ?? 0, textureNames: p.textureNames ?? [],
            })),
            textures: Object.entries(pending.textures).map(([token, p]) => ({ token, name: p.name, size: p.data?.length ?? 0 })),
            icons: Object.entries(pending.icons).map(([token, p]) => ({ token, name: p.name, size: p.data?.length ?? 0 })),
        };
    }

    function dedupeToken(store, folder, baseName, data) {
        for (const [token, entry] of Object.entries(store)) {
            if (entry.name === baseName && Buffer.from(entry.data).equals(Buffer.from(data))) {
                return { token, name: entry.name, existed: true };
            }
        }
        const dot = baseName.lastIndexOf(".");
        const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
        const ext = dot > 0 ? baseName.slice(dot) : "";
        let name = baseName;
        let counter = 2;
        while (Object.values(store).some((entry) => entry.name === name)) {
            name = `${stem}_${counter}${ext}`;
            counter += 1;
        }
        const token = `${folder}/${name}`;
        store[token] = { name, data: Buffer.from(data) };
        return { token, name, existed: false };
    }

    async function handleImport(req, res, url, kind) {
        const extension = kind === "model" ? ".fbx" : ".png";
        const folder = kind === "model" ? "models" : "textures";
        const fileName = safeBaseName(url.searchParams.get("name"), extension, kind);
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
        if (kind === "model") {
            if (!isBinaryFbx(data)) {
                return sendJson(res, 400, { ok: false, error: "Файл не является бинарным FBX (нет заголовка Kaydara FBX Binary)." });
            }
        } else {
            const info = inspectPng(data);
            if (!info.ok) {
                return sendJson(res, 400, { ok: false, error: `Файл не является корректным PNG (${info.reason}).` });
            }
        }
        const store = kind === "model" ? pending.models : pending.textures;
        const stored = dedupeToken(store, folder, fileName, data);
        if (kind === "model") {
            pending.models[stored.token].textureNames = referencedTextureNames(data);
        }
        return sendJson(res, 200, {
            ok: true,
            token: stored.token,
            file: `${folder}/${stored.name}`,
            name: stored.name,
            size: data.length,
            existed: stored.existed,
            ...(kind === "model" ? { textureNames: referencedTextureNames(data) } : {}),
            pending: pendingMeta(),
        });
    }

    async function handleIconImport(req, res, url) {
        const fileName = safeBaseName(url.searchParams.get("name"), ".png", "icon");
        if (fileName === null) {
            return sendJson(res, 400, { ok: false, error: "Нужен файл PNG." });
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
        const info = inspectPng(data);
        if (!info.ok) {
            return sendJson(res, 400, { ok: false, error: `Файл не является корректным PNG (${info.reason}).` });
        }
        const stem = fileName.slice(0, -".png".length).replace(/^Item_/, "");
        const iconName = stem === "" ? "Icon" : stem;
        pending.icons[iconName] = { name: `${iconName}.png`, data: Buffer.from(data) };
        return sendJson(res, 200, {
            ok: true,
            iconName,
            width: info.width,
            height: info.height,
            size: data.length,
            ...(info.width !== 32 || info.height !== 32 ? { warning: `Размер ${info.width}x${info.height}; рекомендуется 32x32.` } : {}),
            pending: pendingMeta(),
        });
    }

    function stateFromBody(body) {
        if (!body || typeof body !== "object" || !body.base || typeof body.base !== "object") {
            throw new Error("Ожидается { base: <состояние базы> }.");
        }
        const dir = root();
        if (dir === null) {
            throw new Error("База NizshiyIgstrel не найдена.");
        }
        return { dir, state: { ...body.base, root: dir } };
    }

    async function handleValidate(req, res) {
        let body;
        try {
            body = await readJson(req);
        } catch (cause) {
            return sendJson(res, 400, { ok: false, error: cause.message });
        }
        let ctx;
        try {
            ctx = stateFromBody(body);
        } catch (cause) {
            return sendJson(res, 400, { ok: false, error: cause.message });
        }
        // Restore transient per-item model specs by re-validating (model specs are
        // not serialized from the browser).
        const { state, dir } = ctx;
        state.root = dir;
        try {
            const plan = buildBasePlan(state, pending);
            const changed = plan.changed.filter((rel) => !rel.endsWith("igstrel_items.txt") || plan.files.some((file) => file.path === rel));
            const modelInfo = resolveStaticModels(state).info;
            const modelFiles = listSubdir(dir, BASE_MODEL_DIRS.models, ".fbx", "models");
            const textureFiles = listSubdir(dir, BASE_MODEL_DIRS.textures, ".png", "textures");
            // Game model definitions for the models actually used/offered (mesh, texture, scale, attachments).
            const baseModelDefs = {};
            for (const [name, entry] of Object.entries(BASE_GAME_MODEL_DEFS)) {
                baseModelDefs[name] = [entry[0], entry[1] || null, entry[2] || 0, entry[3] || {}];
            }
            // Include text contents of changed files for diff/preview (skip large/binary).
            const previews = {};
            for (const file of plan.files) {
                if (file.encoding === "binary") continue;
                if (file.path.endsWith(".fbx") || file.path.endsWith(".png")) continue;
                if (typeof file.content === "string" && file.content.length <= 200000) {
                    previews[file.path] = file.content;
                }
            }
            return sendJson(res, 200, {
                ok: true,
                summary: plan.summary,
                errors: plan.hasErrors,
                issues: plan.issues.map((entry) => ({ ...entry, text: entry.message })),
                files: plan.files.map((file) => ({
                    path: file.path,
                    size: typeof file.content === "string" ? Buffer.byteLength(file.content, "utf8") : file.content.length,
                    kind: file.encoding === "binary" ? "binary" : "text",
                })),
                changed: plan.changed,
                removed: plan.removed,
                previews,
                originals: Object.fromEntries(Object.keys(previews).map((rel) => [rel, state.fileTexts?.[rel] ?? ""])),
                modelInfo,
                modelFiles,
                textureFiles,
                modelPlans: { blocks: plan.modelPlans?.blocks ?? [] },
                models: plan.modelPlans?.blocks?.map((block) => ({
                    name: block.name,
                    mesh: block.mesh,
                    texture: block.texture,
                    scale: block.scale,
                    attachments: block.attachments,
                    isNew: block.isNew,
                })) ?? [],
            });
        } catch (cause) {
            return sendJson(res, 500, { ok: false, error: `Не удалось проверить базу: ${cause.message}` });
        }
    }

    async function handleSave(req, res) {
        let body;
        try {
            body = await readJson(req);
        } catch (cause) {
            return sendJson(res, 400, { ok: false, error: cause.message });
        }
        let ctx;
        try {
            ctx = stateFromBody(body);
        } catch (cause) {
            return sendJson(res, 400, { ok: false, error: cause.message });
        }
        const { state, dir } = ctx;
        state.root = dir;
        // Pending icon uploads referenced by items must be kept on the state.
        state.pending = { icons: pending.icons };
        try {
            const plan = buildBasePlan(state, pending);
            if (plan.hasErrors) {
                return sendJson(res, 422, {
                    ok: false,
                    error: "Есть ошибки валидации — сохранение отменено.",
                    issues: plan.issues.map((entry) => ({ ...entry, text: entry.message })),
                });
            }
            const applied = applyBasePlan(dir, plan);
            // Uploaded assets are now on disk: clear pending stores.
            pending = normalizePending({});
            const reloaded = loadBaseState(dir);
            const issues = validateBaseState(reloaded, pending);
            const { issues: reloadedIssues, ...slimReloaded } = reloaded;
            void reloadedIssues;
            return sendJson(res, 200, {
                ok: true,
                written: applied.written,
                removed: plan.removed,
                base: slimReloaded,
                meta: { baseScriptModelDefs: baseScriptModelDefs(reloaded) },
                issues: issues.map((entry) => ({ ...entry, text: entry.message })),
                pendingMeta: pendingMeta(),
                modelFiles: listSubdir(dir, BASE_MODEL_DIRS.models, ".fbx", "models"),
                textureFiles: listSubdir(dir, BASE_MODEL_DIRS.textures, ".png", "textures"),
            });
        } catch (cause) {
            return sendJson(res, 500, { ok: false, error: `Не удалось сохранить базу: ${cause.message}` });
        }
    }

    function handleAssetGet(res, url, baseDir) {
        const file = url.searchParams.get("file") ?? "";
        if (file === "" || file.includes("..") || path.isAbsolute(file) || file.includes("\\")) {
            return sendJson(res, 400, { ok: false, error: "Недопустимый путь к файлу." });
        }
        // Pending upload preview: `pending:<token>`
        if (file.startsWith("pending:")) {
            const token = file.slice("pending:".length);
            const entry = pending.textures[token] ?? pending.models[token] ?? pending.icons[token]
                ?? Object.values(pending.textures).find((p) => p.name === token)
                ?? Object.values(pending.icons).find((p) => p.name === token);
            if (!entry) {
                return sendJson(res, 404, { ok: false, error: "Файл не найден." });
            }
            res.writeHead(200, { "Content-Type": "image/png", "Content-Length": entry.data.length, "Cache-Control": "no-store" });
            return res.end(entry.data);
        }
        const allowedRoots = [
            path.join(baseDir, "common", "media", "textures"),
            path.join(baseDir, "common", "media", "models_X"),
        ];
        // `textures/<name>.png` refers to base textures: first common/media/<file>,
        // then the editor's namespace folder common/media/textures/NizshiyIgstrel/<name>.
        const candidates = [];
        if (file.startsWith("textures/")) {
            const rest = file.slice("textures/".length);
            const ns = BASE_MODEL_DIRS.textures.split("/").pop();
            candidates.push(path.resolve(baseDir, "common", "media", ...file.split("/")));
            candidates.push(path.resolve(baseDir, "common", "media", ns, ...rest.split("/")));
        } else {
            candidates.push(path.resolve(baseDir, "common", "media", ...file.split("/")));
            candidates.push(path.resolve(baseDir, ...file.split("/")));
        }
        let target = null;
        for (const candidate of candidates) {
            const allowed = allowedRoots.some((root) => candidate === root || isInside(root, candidate));
            if (allowed && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                target = candidate;
                break;
            }
        }
        if (target === null) {
            const anyAllowed = candidates.some((candidate) => allowedRoots.some((root) => candidate === root || isInside(root, candidate)));
            return sendJson(res, anyAllowed ? 404 : 403, { ok: false, error: anyAllowed ? "Файл не найден." : "Файл вне разрешённых папок базы." });
        }
        try {
            const data = fs.readFileSync(target);
            res.writeHead(200, { "Content-Type": "image/png", "Content-Length": data.length, "Cache-Control": "no-store" });
            return res.end(data);
        } catch {
            return sendJson(res, 404, { ok: false, error: "Файл не найден." });
        }
    }

    async function handle(req, res, url, pathname) {
        if (!pathname.startsWith("/api/base")) {
            return false;
        }
        if (pathname === "/api/base" && req.method === "GET") {
            const payload = basePayload();
            return sendJson(res, payload.ok ? 200 : 400, payload), true;
        }
        if (pathname === "/api/base/validate" && req.method === "POST") {
            await handleValidate(req, res);
            return true;
        }
        if (pathname === "/api/base/save" && req.method === "POST") {
            await handleSave(req, res);
            return true;
        }
        if (pathname === "/api/base/model-import" && req.method === "POST") {
            await handleImport(req, res, url, "model");
            return true;
        }
        if (pathname === "/api/base/texture-import" && req.method === "POST") {
            await handleImport(req, res, url, "texture");
            return true;
        }
        if (pathname === "/api/base/icon-import" && req.method === "POST") {
            await handleIconImport(req, res, url);
            return true;
        }
        if (pathname === "/api/base/texture" && req.method === "GET") {
            const dir = root();
            if (dir === null) {
                return sendJson(res, 404, { ok: false, error: "База не найдена." }), true;
            }
            handleAssetGet(res, url, dir);
            return true;
        }
        if (pathname === "/api/base/icon" && req.method === "GET") {
            const dir = root();
            if (dir === null) {
                return sendJson(res, 404, { ok: false, error: "База не найдена." }), true;
            }
            const name = url.searchParams.get("name") ?? "";
            if (!/^[A-Za-z0-9_.-]+$/.test(name)) {
                return sendJson(res, 400, { ok: false, error: "Недопустимое имя иконки." }), true;
            }
            // Pending uploaded icon takes precedence (preview before save).
            if (Object.hasOwn(pending.icons, name)) {
                const data = pending.icons[name].data;
                res.writeHead(200, { "Content-Type": "image/png", "Content-Length": data.length, "Cache-Control": "no-store" });
                return res.end(data), true;
            }
            const target = path.join(dir, "common", "media", "textures", `Item_${name}.png`);
            try {
                const data = fs.readFileSync(target);
                res.writeHead(200, { "Content-Type": "image/png", "Content-Length": data.length, "Cache-Control": "no-store" });
                return res.end(data), true;
            } catch {
                return sendJson(res, 404, { ok: false, error: "Иконка не найдена." }), true;
            }
        }
        if (pathname === "/api/base/model-import-raw" && req.method === "POST") {
            await handleImport(req, res, url, "model");
            return true;
        }
        return false;
    }

    return { handle, baseRoot: root, pendingMeta };
}


