/**
 * Резолвинг каталога `ProjectZomboid/media` установленной игры.
 *
 * Порядок поиска:
 *   1. явный `--game <dir>` (допускается и корень игры, и сразу `media`);
 *   2. переменная окружения `IGSTREL_PZ_MEDIA`;
 *   3. реестр Windows: запись Steam App 108600 (`InstallLocation`) и Steam-каталог
 *      с `libraryfolders.vdf`;
 *   4. стандартные пути Steam.
 *
 * Возвращает `{ found, mediaDir, source, reason }`. Ассеты игры не копируются
 * в репозиторий: модуль только сообщает путь.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";

const PZ_APP_ID = "108600";

export const PREVIEW_BODIES = Object.freeze([
    { sex: "M", model: "MaleBody" },
    { sex: "F", model: "FemaleBody" },
]);

export const PREVIEW_POSES = Object.freeze([
    "Bob_Idle",
    "Bob_Idle2H_Heavy",
    "Bob_IdleAimRifle",
    "Bob_IdleAimHandgun",
    "Bob_IdleNoAimRifle",
]);

const REGISTRY_INSTALL_ENTRIES = Object.freeze([
    {
        key: `HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App ${PZ_APP_ID}`,
        value: "InstallLocation",
    },
    {
        key: `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App ${PZ_APP_ID}`,
        value: "InstallLocation",
    },
    {
        key: `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App ${PZ_APP_ID}`,
        value: "InstallLocation",
    },
]);

const REGISTRY_STEAM_ROOTS = Object.freeze([
    { key: "HKCU\\Software\\Valve\\Steam", value: "SteamPath" },
    { key: "HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", value: "InstallPath" },
    { key: "HKLM\\SOFTWARE\\Valve\\Steam", value: "InstallPath" },
]);

/** Проверяет, что каталог является `ProjectZomboid/media` (есть `models_X`). */
export function isGameMediaDir(dir) {
    if (typeof dir !== "string" || dir.trim() === "") return false;
    try {
        return fs.statSync(path.join(path.resolve(dir), "models_X")).isDirectory();
    } catch {
        return false;
    }
}

/**
 * Принимает путь к `media` или к корню `ProjectZomboid` и возвращает
 * нормализованный путь к `media` либо `null`.
 */
export function checkMediaDir(candidate) {
    if (typeof candidate !== "string" || candidate.trim() === "") return null;
    const direct = path.resolve(candidate);
    if (isGameMediaDir(direct)) return direct;
    const nested = path.join(direct, "media");
    if (isGameMediaDir(nested)) return nested;
    return null;
}

function queryWindowsRegistry(key, value) {
    if (process.platform !== "win32") return null;
    try {
        const output = execFileSync("reg", ["query", key, "/v", value], {
            encoding: "utf8",
            windowsHide: true,
            stdio: ["ignore", "pipe", "ignore"],
            timeout: 2500,
        });
        const match = output.match(/REG_(?:SZ|EXPAND_SZ)\s+([^\r\n]+)/i);
        if (!match) return null;
        const result = match[1].trim();
        return result === "" ? null : result;
    } catch {
        return null;
    }
}

function safeRegistryQuery(query, key, value) {
    if (typeof query !== "function") return null;
    try {
        const result = query(key, value);
        return typeof result === "string" && result.trim() !== "" ? result.trim() : null;
    } catch {
        return null;
    }
}

/** Возвращает Steam-корни: сам `steamRoot` плюс пути из `libraryfolders.vdf`. */
function steamLibraryRoots(steamRoot) {
    const roots = [];
    const add = (value) => {
        if (typeof value !== "string" || value.trim() === "") return;
        const resolved = path.resolve(value);
        if (!roots.includes(resolved)) roots.push(resolved);
    };
    add(steamRoot);
    for (const relative of ["steamapps/libraryfolders.vdf", "config/libraryfolders.vdf"]) {
        try {
            const text = fs.readFileSync(path.join(steamRoot, ...relative.split("/")), "utf8");
            for (const match of text.matchAll(/"path"\s+"([^"]+)"/g)) {
                add(match[1].replace(/\\\\/g, "\\"));
            }
        } catch {
            // файла нет или он недоступен — остаётся сам steamRoot
        }
    }
    return roots;
}

function defaultSteamRoots(env, platform) {
    if (platform !== "win32" && platform !== "linux" && platform !== "darwin") {
        return [];
    }
    const roots = [];
    const add = (value) => {
        if (typeof value !== "string" || value.trim() === "") return;
        const resolved = path.resolve(value);
        if (!roots.includes(resolved)) roots.push(resolved);
    };
    if (platform === "win32") {
        const pf86 = env?.["ProgramFiles(x86)"];
        const pf = env?.ProgramFiles;
        if (typeof pf86 === "string") add(path.join(pf86, "Steam"));
        if (typeof pf === "string") add(path.join(pf, "Steam"));
        add("C:\\Program Files (x86)\\Steam");
        add("C:\\Program Files\\Steam");
        add("D:\\Steam");
        add("D:\\SteamLibrary");
        add("E:\\Steam");
        add("E:\\SteamLibrary");
    } else if (platform === "linux") {
        const home = env?.HOME;
        if (typeof home === "string") {
            add(path.join(home, ".steam", "steam"));
            add(path.join(home, ".local", "share", "Steam"));
        }
    } else if (platform === "darwin") {
        const home = env?.HOME;
        if (typeof home === "string") {
            add(path.join(home, "Library", "Application Support", "Steam"));
        }
    }
    return roots;
}

function mediaForSteamRoot(steamRoot) {
    for (const root of steamLibraryRoots(steamRoot)) {
        const check = checkMediaDir(path.join(root, "steamapps", "common", "ProjectZomboid"));
        if (check) return check;
    }
    return null;
}

/**
 * Ищет `ProjectZomboid/media`.
 *
 * @param {{
 *   explicit?: string|null,
 *   env?: Record<string, string|undefined>,
 *   platform?: string,
 *   registryQuery?: ((key: string, value: string) => string|null)|null,
 *   steamRoots?: string[]|null,
 * }} [options]
 * @returns {{found: boolean, mediaDir: string|null, source: string|null, reason: string|null}}
 */
export function resolveGameDir({
    explicit = null,
    env = process.env,
    platform = process.platform,
    registryQuery = null,
    steamRoots = null,
} = {}) {
    if (typeof explicit === "string" && explicit.trim() !== "") {
        const mediaDir = checkMediaDir(explicit);
        if (mediaDir) {
            return { found: true, mediaDir, source: "explicit", reason: null };
        }
        return {
            found: false,
            mediaDir: null,
            source: "explicit",
            reason: `Путь --game не содержит media/models_X: ${path.resolve(explicit)}`,
        };
    }

    const envValue = env?.IGSTREL_PZ_MEDIA;
    if (typeof envValue === "string" && envValue.trim() !== "") {
        const mediaDir = checkMediaDir(envValue);
        if (mediaDir) {
            return { found: true, mediaDir, source: "env", reason: null };
        }
        return {
            found: false,
            mediaDir: null,
            source: "env",
            reason: `IGSTREL_PZ_MEDIA не содержит media/models_X: ${path.resolve(envValue)}`,
        };
    }

    const query = registryQuery === null
        ? (platform === "win32" ? queryWindowsRegistry : () => null)
        : registryQuery;

    for (const entry of REGISTRY_INSTALL_ENTRIES) {
        const installDir = safeRegistryQuery(query, entry.key, entry.value);
        if (!installDir) continue;
        const mediaDir = checkMediaDir(installDir);
        if (mediaDir) {
            return { found: true, mediaDir, source: "registry", reason: null };
        }
    }

    const steamRootsFromRegistry = [];
    const addRegistryRoot = (value) => {
        if (typeof value !== "string" || value.trim() === "") return;
        const resolved = path.resolve(value);
        if (!steamRootsFromRegistry.includes(resolved)) steamRootsFromRegistry.push(resolved);
    };
    for (const entry of REGISTRY_STEAM_ROOTS) {
        const steamRoot = safeRegistryQuery(query, entry.key, entry.value);
        if (steamRoot) addRegistryRoot(steamRoot);
    }
    for (const steamRoot of steamRootsFromRegistry) {
        const mediaDir = mediaForSteamRoot(steamRoot);
        if (mediaDir) {
            return { found: true, mediaDir, source: "registry", reason: null };
        }
    }

    const roots = Array.isArray(steamRoots) ? steamRoots : defaultSteamRoots(env ?? {}, platform);
    for (const steamRoot of roots) {
        const mediaDir = mediaForSteamRoot(steamRoot);
        if (mediaDir) {
            return { found: true, mediaDir, source: "steam", reason: null };
        }
    }

    return {
        found: false,
        mediaDir: null,
        source: null,
        reason: "Project Zomboid не найден: укажите --game <ProjectZomboid/media> или установите игру в Steam.",
    };
}

/**
 * Отдаёт список тел и поз (из набора v1), доступных в найденном `media`.
 * При отсутствии игры все пункты помечаются `available: false`.
 */
export function scanGameAssets(mediaDir) {
    const bodies = PREVIEW_BODIES.map(({ sex, model }) => {
        const relative = `models_X/Skinned/${model}.x`;
        const file = mediaDir ? path.join(mediaDir, "models_X", "Skinned", `${model}.x`) : null;
        return {
            sex,
            model,
            file: relative,
            available: Boolean(file && fs.existsSync(file)),
        };
    });
    const poses = PREVIEW_POSES.map((id) => {
        const relative = `anims_X/Bob/${id}.x`;
        const file = mediaDir ? path.join(mediaDir, "anims_X", "Bob", `${id}.x`) : null;
        return {
            id,
            file: relative,
            available: Boolean(file && fs.existsSync(file)),
        };
    });
    return { bodies, poses };
}
