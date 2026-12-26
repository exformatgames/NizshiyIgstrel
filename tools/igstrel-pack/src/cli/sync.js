/**
 * Safe rebuild of the output mod folder.
 *
 * - only files listed in the previous pack.manifest.json may be removed;
 * - a stale file whose content no longer matches its manifest hash is kept
 *   with a warning (it may contain manual edits);
 * - files not mentioned by the manifest are never touched;
 * - each changed file is written via temp file + rename in the same directory;
 * - the new manifest is written after stale files are removed.
 */

import fs from "node:fs";
import path from "node:path";
import { error, warning } from "../core/diagnostics.js";
import { MANIFEST_PATH, sha256 } from "../emitters/manifest.js";
import { GENERATOR_NAME, MANIFEST_VERSION } from "../version.js";

function contentBytes(content) {
    return typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Normalize a slash-separated output-relative path. Returns null for absolute
 * paths, drive letters, empty segments, "." / ".." and NUL.
 */
export function normalizeOutputPath(relativePath) {
    if (typeof relativePath !== "string" || relativePath.length === 0 || relativePath.includes("\0")) {
        return null;
    }
    const unified = relativePath.replaceAll("\\", "/");
    if (unified.startsWith("/") || /^[A-Za-z]:/.test(unified)) {
        return null;
    }
    const segments = unified.split("/");
    if (segments.some((segment) => segment === "" || segment === "." || segment === ".." || segment.includes(":"))) {
        return null;
    }
    return segments.join("/");
}

function targetFor(outDir, relativePath) {
    return path.join(path.resolve(outDir), ...relativePath.split("/"));
}

function readManifestFile(manifestFile) {
    try {
        return { exists: true, text: fs.readFileSync(manifestFile, "utf8"), readError: null };
    } catch (cause) {
        if (cause && cause.code === "ENOENT") {
            return { exists: false, text: null, readError: null };
        }
        return { exists: true, text: null, readError: cause };
    }
}

/**
 * @param {string} outDir
 * @param {string} expectedPackId
 * @returns {{manifest: object|null, exists: boolean, issues: object[]}}
 */
export function loadPreviousManifest(outDir, expectedPackId) {
    const manifestFile = path.join(path.resolve(outDir), MANIFEST_PATH);
    const loaded = readManifestFile(manifestFile);
    if (loaded.readError !== null) {
        return {
            manifest: null,
            exists: true,
            issues: [error("manifest_read_error", MANIFEST_PATH,
                `Не удалось прочитать прошлый манифест: ${loaded.readError.message}`)],
        };
    }
    if (!loaded.exists) {
        return { manifest: null, exists: false, issues: [] };
    }

    let manifest;
    try {
        manifest = JSON.parse(loaded.text);
    } catch (cause) {
        return {
            manifest: null,
            exists: true,
            issues: [error("manifest_invalid", MANIFEST_PATH,
                `Прошлый манифест не является корректным JSON: ${cause.message}`)],
        };
    }
    if (!isPlainObject(manifest)) {
        return {
            manifest: null,
            exists: true,
            issues: [error("manifest_invalid", MANIFEST_PATH, "Прошлый манифест должен быть JSON-объектом.")],
        };
    }
    if (manifest.manifestVersion !== MANIFEST_VERSION) {
        return {
            manifest: null,
            exists: true,
            issues: [error("manifest_invalid", MANIFEST_PATH,
                `Неподдерживаемая версия манифеста: ${String(manifest.manifestVersion)} (ожидается ${MANIFEST_VERSION}).`)],
        };
    }
    if (manifest.generator !== GENERATOR_NAME) {
        return {
            manifest: null,
            exists: true,
            issues: [error("manifest_invalid", MANIFEST_PATH,
                `Манифест создан другим инструментом: ${String(manifest.generator)}.`)],
        };
    }
    if (manifest.packId !== expectedPackId) {
        return {
            manifest: null,
            exists: true,
            issues: [error("manifest_pack_mismatch", MANIFEST_PATH,
                `В папке уже лежит пак "${String(manifest.packId)}", а собирается "${expectedPackId}". `
                + "Укажите другую --out или удалите папку старого пака вручную.")],
        };
    }
    if (!Array.isArray(manifest.files)) {
        return {
            manifest: null,
            exists: true,
            issues: [error("manifest_invalid", MANIFEST_PATH, "Поле files в манифесте должно быть массивом.")],
        };
    }

    const seen = new Set();
    const files = [];
    for (let index = 0; index < manifest.files.length; index += 1) {
        const entry = manifest.files[index];
        const entryPath = `${MANIFEST_PATH}.files[${index}]`;
        if (!isPlainObject(entry)) {
            return invalidManifest(entryPath, "Элемент files должен быть объектом.");
        }
        const normalized = normalizeOutputPath(entry.path);
        if (normalized === null || normalized !== entry.path || normalized === MANIFEST_PATH) {
            return invalidManifest(`${entryPath}.path`, "Некорректный путь файла в манифесте.");
        }
        if (seen.has(normalized)) {
            return invalidManifest(`${entryPath}.path`, `Повторяющийся путь в манифесте: ${normalized}.`);
        }
        if (typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
            return invalidManifest(`${entryPath}.sha256`, "Некорректный sha256 в манифесте.");
        }
        if (!Number.isInteger(entry.size) || entry.size < 0) {
            return invalidManifest(`${entryPath}.size`, "Некорректный size в манифесте.");
        }
        seen.add(normalized);
        files.push({ path: normalized, sha256: entry.sha256 });
    }
    return { manifest, exists: true, issues: [] };
}

function invalidManifest(issuePath, message) {
    return { manifest: null, exists: true, issues: [error("manifest_invalid", issuePath, message)] };
}

function byPath(a, b) {
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * Compare desired files with the output directory and previous manifest.
 * Reads only; never creates directories or modifies files.
 *
 * @param {string} outDir
 * @param {Array<{path:string, content:string|Uint8Array}>} files
 * @param {string} expectedPackId
 */
export function planRebuild(outDir, files, expectedPackId) {
    const issues = [];
    const root = path.resolve(outDir);

    let rootIsDirectory = false;
    try {
        const stat = fs.statSync(root);
        rootIsDirectory = stat.isDirectory();
        if (!rootIsDirectory) {
            issues.push(error("output_path_conflict", root, "Путь вывода существует, но это не папка."));
        }
    } catch (cause) {
        if (!cause || cause.code !== "ENOENT") {
            issues.push(error("output_read_error", root, `Не удалось проверить папку вывода: ${cause.message}`));
        }
    }
    if (issues.length > 0) {
        return { plan: null, issues };
    }

    const previous = loadPreviousManifest(root, expectedPackId);
    for (const entry of previous.issues) {
        issues.push(entry);
    }
    if (previous.issues.some((entry) => entry.severity === "error")) {
        return { plan: null, issues };
    }

    const outputs = [];
    let readFailed = false;
    for (const file of files) {
        const relativePath = normalizeOutputPath(file.path);
        if (relativePath === null) {
            issues.push(error("output_path_invalid", String(file.path), "Недопустимый путь в списке файлов сборки."));
            readFailed = true;
            continue;
        }
        const target = targetFor(root, relativePath);
        const bytes = contentBytes(file.content);

        let stat = null;
        try {
            stat = fs.lstatSync(target);
        } catch (cause) {
            if (!cause || cause.code !== "ENOENT") {
                issues.push(error("output_read_error", relativePath, `Не удалось прочитать файл: ${cause.message}`));
                readFailed = true;
                continue;
            }
        }

        let state = "added";
        if (stat !== null) {
            if (!stat.isFile()) {
                issues.push(error("output_path_conflict", relativePath,
                    "Путь должен быть обычным файлом (папка или ссылка не допускается)."));
                readFailed = true;
                continue;
            }
            let current;
            try {
                current = fs.readFileSync(target);
            } catch (cause) {
                issues.push(error("output_read_error", relativePath, `Не удалось прочитать файл: ${cause.message}`));
                readFailed = true;
                continue;
            }
            state = current.equals(bytes) ? "unchanged" : "changed";
        }
        outputs.push({ path: relativePath, target, bytes, state });
    }

    const desired = new Set(outputs.map((entry) => entry.path));
    const stale = [];
    for (const entry of previous.manifest?.files ?? []) {
        if (desired.has(entry.path)) {
            continue;
        }
        const target = targetFor(root, entry.path);
        let stat;
        try {
            stat = fs.lstatSync(target);
        } catch (cause) {
            if (cause && cause.code === "ENOENT") {
                continue;
            }
            issues.push(error("output_read_error", entry.path, `Не удалось проверить устаревший файл: ${cause.message}`));
            readFailed = true;
            continue;
        }
        if (!stat.isFile()) {
            issues.push(warning("stale_not_file", entry.path,
                "Устаревший путь не является обычным файлом; он не удаляется."));
            continue;
        }
        let current;
        try {
            current = fs.readFileSync(target);
        } catch (cause) {
            issues.push(error("output_read_error", entry.path, `Не удалось прочитать устаревший файл: ${cause.message}`));
            readFailed = true;
            continue;
        }
        if (sha256(current) !== entry.sha256) {
            issues.push(warning("stale_file_modified", entry.path,
                "Файл был изменён после прошлой сборки; он не удаляется. "
                + "Удалите его вручную, если это безопасно."));
            continue;
        }
        stale.push({ path: entry.path, target });
    }

    if (readFailed) {
        return { plan: null, issues };
    }

    outputs.sort(byPath);
    stale.sort(byPath);
    return { plan: { outDir: root, outputs, stale }, issues };
}

export function summarizePlan(plan) {
    const summary = { added: [], changed: [], unchanged: [], removed: [] };
    for (const output of plan.outputs) {
        summary[output.state].push(output.path);
    }
    for (const entry of plan.stale) {
        summary.removed.push(entry.path);
    }
    for (const key of Object.keys(summary)) {
        summary[key].sort();
    }
    return summary;
}

function pruneEmptyParents(root, startDirectory) {
    let directory = startDirectory;
    for (;;) {
        const relative = path.relative(root, directory);
        if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
            return;
        }
        try {
            if (fs.readdirSync(directory).length !== 0) {
                return;
            }
            fs.rmdirSync(directory);
        } catch {
            return;
        }
        directory = path.dirname(directory);
    }
}

let tempCounter = 0;

function writeFileAtomic(target, bytes) {
    const directory = path.dirname(target);
    fs.mkdirSync(directory, { recursive: true });
    tempCounter += 1;
    const temporary = path.join(directory,
        `.${path.basename(target)}.igstrel-pack-${process.pid}-${tempCounter}.tmp`);
    try {
        fs.writeFileSync(temporary, bytes, { flag: "wx" });
        fs.renameSync(temporary, target);
    } catch (cause) {
        try {
            fs.rmSync(temporary, { force: true });
        } catch {
            // best effort cleanup
        }
        throw cause;
    }
}

/**
 * Applies a plan produced by planRebuild(). Manifest is written last, after
 * changed files were replaced and stale files were removed.
 */
export function applyRebuildPlan(plan) {
    fs.mkdirSync(plan.outDir, { recursive: true });
    const changedOutputs = plan.outputs.filter((entry) => entry.state !== "unchanged");
    const manifestOutput = changedOutputs.find((entry) => entry.path === MANIFEST_PATH) ?? null;
    const otherOutputs = changedOutputs.filter((entry) => entry.path !== MANIFEST_PATH);

    let written = 0;
    for (const output of otherOutputs) {
        writeFileAtomic(output.target, output.bytes);
        written += 1;
    }

    let removed = 0;
    for (const entry of plan.stale) {
        try {
            fs.unlinkSync(entry.target);
            removed += 1;
            pruneEmptyParents(plan.outDir, path.dirname(entry.target));
        } catch (cause) {
            if (!cause || cause.code !== "ENOENT") {
                throw cause;
            }
        }
    }

    if (manifestOutput !== null) {
        writeFileAtomic(manifestOutput.target, manifestOutput.bytes);
        written += 1;
    }

    return { written, removed };
}
