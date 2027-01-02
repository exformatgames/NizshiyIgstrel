/**
 * Read-only discovery of other content packs for the weapon builder (WB-1b).
 *
 * Sources:
 *   - raw `pack.json` files in packs/<folder>/ and examples/<folder>/ (the
 *     editable projects; richer: localized names, weights, mountOn);
 *   - compiled `IgstrelPacks/<PackId>.lua` under Contents/mods/<Mod>/42.23
 *     (installed pack builds; used when no raw pack.json with the same pack id
 *     is available).
 *
 * Nothing is written; files are read only from the fixed roots passed in.
 */

import fs from "node:fs";
import path from "node:path";
import { parseLuaValue, toPlain } from "../base/lua-data.js";

const COMPILED_SUBDIR = ["42.23", "media", "lua", "shared", "IgstrelPacks"];
const MAX_IDS = 64;

function isInside(root, target) {
    const relative = path.relative(path.resolve(root), path.resolve(target));
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function readJsonFile(filePath) {
    try {
        const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
        return { value: JSON.parse(text), error: null };
    } catch (cause) {
        return { value: null, error: cause };
    }
}

/** Parses `IgstrelPacks["<PackId>"] = { ... }` (the generated file format). */
export function parseCompiledPackLua(source) {
    const match = /IgstrelPacks\[\s*"((?:[^"\\]|\\.)+)"\s*\]\s*=\s*/.exec(source);
    if (!match) return { packId: null, data: null, error: new Error("Не найдено IgstrelPacks[\"<PackId>\"] = { ... }") };
    let packId;
    try {
        packId = JSON.parse(`"${match[1]}"`);
    } catch {
        packId = match[1];
    }
    const start = match.index + match[0].length;
    try {
        const { node } = parseLuaValue(source, start, { path: `IgstrelPacks[${packId}]` });
        const data = toPlain(node);
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            return { packId, data: null, error: new Error("Значение IgstrelPacks[id] не является таблицей") };
        }
        return { packId, data, error: null };
    } catch (cause) {
        return { packId, data: null, error: cause };
    }
}

function packNameFromRaw(pack) {
    const name = pack?.pack?.name;
    if (name && typeof name === "object") {
        if (typeof name.ru === "string" && name.ru !== "") return name.ru;
        if (typeof name.en === "string" && name.en !== "") return name.en;
    }
    return null;
}

/**
 * @param {object} options
 * @param {string} options.repoRoot
 * @param {string} options.projectsDir
 * @param {string} [options.examplesDir]
 */
export function createPacksCatalog({ repoRoot, projectsDir, examplesDir = null }) {
    const modsRoot = path.join(repoRoot, "Contents", "mods");

    /**
     * Scans all sources. Returns Map<packId, record> with the preferred source
     * per pack id (raw pack.json wins over compiled Lua because it carries
     * names/weights; compiled Lua is the fallback for compiled-only packs).
     */
    function scan() {
        const entries = new Map();
        const warnings = [];

        // 1. Compiled packs under Contents/mods/*/42.23/media/lua/shared/IgstrelPacks/*.lua
        let modFolders = [];
        try {
            modFolders = fs.readdirSync(modsRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory());
        } catch {
            modFolders = [];
        }
        for (const folder of modFolders) {
            const dir = path.join(modsRoot, folder.name, ...COMPILED_SUBDIR);
            if (!fs.existsSync(dir)) continue;
            let files = [];
            try {
                files = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".lua"));
            } catch {
                continue;
            }
            for (const file of files) {
                const luaPath = path.join(dir, file.name);
                if (!isInside(dir, luaPath)) continue;
                let source;
                try {
                    source = fs.readFileSync(luaPath, "utf8").replace(/^\uFEFF/, "");
                } catch (cause) {
                    warnings.push({ code: "unreadable_lua", file: `Contents/mods/${folder.name}/${COMPILED_SUBDIR.join("/")}/${file.name}`, message: cause.message });
                    continue;
                }
                const parsed = parseCompiledPackLua(source);
                if (parsed.error || !parsed.data) {
                    warnings.push({ code: "broken_pack_lua", file: `Contents/mods/${folder.name}/${COMPILED_SUBDIR.join("/")}/${file.name}`, message: parsed.error?.message ?? "parse error" });
                    continue;
                }
                const id = parsed.packId ?? file.name.replace(/\.lua$/i, "");
                if (!parsed.packId) {
                    warnings.push({ code: "pack_id_missing", file: `Contents/mods/${folder.name}/${COMPILED_SUBDIR.join("/")}/${file.name}`, message: "В файле нет IgstrelPacks[\"<PackId>\"] — id взят из имени файла." });
                }
                if (entries.has(id)) continue;
                entries.set(id, {
                    id,
                    name: null,
                    source: "compiled",
                    group: "mods",
                    folder: folder.name,
                    file: `Contents/mods/${folder.name}/${COMPILED_SUBDIR.join("/")}/${file.name}`,
                    data: parsed.data,
                });
            }
        }

        // 2. Raw pack.json projects (later they replace compiled records with the same id).
        const rawRoots = [
            { root: projectsDir, group: "projects" },
            { root: examplesDir, group: "examples" },
        ];
        for (const { root, group } of rawRoots) {
            if (!root) continue;
            let folders = [];
            try {
                folders = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
            } catch {
                continue;
            }
            for (const folder of folders) {
                const packFile = path.join(root, folder.name, "pack.json");
                if (!isInside(root, packFile) || !fs.existsSync(packFile)) continue;
                const { value, error } = readJsonFile(packFile);
                if (error || !value || typeof value !== "object" || Array.isArray(value)) {
                    warnings.push({ code: "broken_pack_json", file: `${group}/${folder.name}/pack.json`, message: error?.message ?? "not an object" });
                    continue;
                }
                const id = typeof value?.pack?.id === "string" && value.pack.id !== "" ? value.pack.id : folder.name;
                if (value?.pack?.id === undefined || value?.pack?.id === "") {
                    warnings.push({ code: "pack_id_missing", file: `${group}/${folder.name}/pack.json`, message: "В pack.json нет pack.id — id взят из имени папки." });
                }
                entries.set(id, {
                    id,
                    name: packNameFromRaw(value),
                    source: "raw",
                    group,
                    folder: folder.name,
                    file: `${group}/${folder.name}/pack.json`,
                    data: value,
                });
            }
        }

        const sorted = [...entries.values()].sort((a, b) => String(a.id).localeCompare(String(b.id), "en"));
        return { records: sorted, warnings };
    }

    function isActive(record, active) {
        if (!active) return false;
        if (active.id && record.id === active.id) return true;
        if (active.file) return path.resolve(active.file) === path.resolve(record.file);
        return false;
    }

    function summary(record, active = null) {
        return {
            id: record.id,
            name: record.name,
            source: record.source,
            group: record.group,
            folder: record.folder,
            file: record.file,
            active: isActive(record, active),
        };
    }

    /**
     * Returns the list of available packs without payload data.
     * `active` ({ id?, file? }) marks the pack currently open in the editor.
     */
    function list(active = null) {
        const { records, warnings } = scan();
        return { ok: true, packs: records.map((record) => summary(record, active)), warnings };
    }

    /**
     * Parses a list of pack ids from query params (`ids`, `packs`, `packId`).
     * Comma-separated and/or repeated values are accepted.
     */
    function requestedIdsFromUrl(searchParams) {
        const ids = [];
        const seen = new Set();
        for (const key of ["ids", "packs", "packId"]) {
            for (const raw of searchParams.getAll(key)) {
                for (const part of String(raw).split(",")) {
                    const id = part.trim();
                    if (id === "" || seen.has(id)) continue;
                    seen.add(id);
                    ids.push(id);
                    if (ids.length >= MAX_IDS) return ids;
                }
            }
        }
        return ids;
    }

    /** Returns summary + payload data for the requested ids (order of ids). */
    function load(ids, active = null) {
        const wanted = Array.isArray(ids) ? ids.slice(0, MAX_IDS) : [];
        const { records, warnings } = scan();
        const byId = new Map(records.map((record) => [record.id, record]));
        const packs = [];
        const missing = [];
        for (const id of wanted) {
            const record = byId.get(id);
            if (!record) {
                missing.push(id);
                continue;
            }
            packs.push({ ...summary(record, active), data: record.data });
        }
        return { ok: true, packs, missing, warnings };
    }

    return { list, load, requestedIdsFromUrl, scan };
}
