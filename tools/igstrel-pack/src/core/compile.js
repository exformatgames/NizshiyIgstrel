import { hasErrors } from "./diagnostics.js";
import { preparePack, validatePack } from "./schema.js";
import { emitPackFiles } from "../emitters/index.js";
import { createManifest, MANIFEST_PATH, manifestContent } from "../emitters/manifest.js";

function byPath(a, b) {
    return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

export { validatePack };

/**
 * Pure-ish compile: validation and emitters only read the supplied pack.json
 * and assets through options.readAsset. Returns a virtual file map.
 *
 * @param {unknown} packJson parsed pack.json
 * @param {{readAsset?: (path: string) => Uint8Array | null}} [options]
 * @returns {{files: Array<{path:string, content:string|Uint8Array}>, issues: object[], manifest: object|null}}
 */
export function compilePack(packJson, options = {}) {
    const { model, issues } = preparePack(packJson, options);
    if (model === null || hasErrors(issues)) {
        return { files: [], issues, manifest: null };
    }

    const files = emitPackFiles(model).sort(byPath);
    const seen = new Set();
    for (const file of files) {
        if (seen.has(file.path)) {
            issues.push({
                severity: "error",
                code: "duplicate_output_path",
                path: file.path,
                message: `Два эмиттера сформировали один и тот же путь ${file.path}.`,
            });
        }
        seen.add(file.path);
    }
    if (hasErrors(issues)) {
        return { files: [], issues, manifest: null };
    }

    const manifest = createManifest(model.pack.id, files);
    files.push({ path: MANIFEST_PATH, content: manifestContent(manifest) });
    files.sort(byPath);
    return { files, issues, manifest };
}
