import { createHash } from "node:crypto";
import { GENERATOR_NAME, GENERATOR_VERSION, MANIFEST_VERSION } from "../version.js";

export const MANIFEST_PATH = "pack.manifest.json";

function bytesOf(content) {
    return typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
}

export function sha256(content) {
    return createHash("sha256").update(bytesOf(content)).digest("hex");
}

export function createManifest(packId, files) {
    const entries = files
        .filter((file) => file.path !== MANIFEST_PATH)
        .map((file) => ({
            path: file.path,
            sha256: sha256(file.content),
            size: bytesOf(file.content).length,
        }))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return {
        manifestVersion: MANIFEST_VERSION,
        generator: GENERATOR_NAME,
        generatorVersion: GENERATOR_VERSION,
        packId,
        files: entries,
    };
}

export function manifestContent(manifest) {
    return `${JSON.stringify(manifest, null, 2)}\n`;
}
