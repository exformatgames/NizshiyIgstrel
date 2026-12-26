import fs from "node:fs";
import path from "node:path";

export function readJsonFile(filePath) {
    try {
        const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
        return { value: JSON.parse(text), error: null };
    } catch (cause) {
        return { value: null, error: cause };
    }
}

/**
 * Asset reader confined to the pack.json directory.
 */
export function createAssetReader(sourceDir) {
    const root = path.resolve(sourceDir);
    return (relativePath) => {
        const target = path.resolve(root, ...relativePath.split("/"));
        const relative = path.relative(root, target);
        if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`)
            || path.isAbsolute(relative)) {
            return null;
        }
        try {
            const stat = fs.statSync(target);
            if (!stat.isFile()) {
                return null;
            }
            return fs.readFileSync(target);
        } catch {
            return null;
        }
    };
}

/**
 * Looks for Contents/mods in pack.json's ancestors (packs/<PackId>/pack.json
 * is two levels below the repository root).
 */
export function findDefaultOutDir(packFilePath, packId) {
    let directory = path.dirname(path.resolve(packFilePath));
    for (;;) {
        const candidate = path.join(directory, "Contents", "mods");
        try {
            if (fs.statSync(candidate).isDirectory()) {
                return path.join(candidate, packId);
            }
        } catch {
            // keep walking up
        }
        const parent = path.dirname(directory);
        if (parent === directory) {
            return null;
        }
        directory = parent;
    }
}
