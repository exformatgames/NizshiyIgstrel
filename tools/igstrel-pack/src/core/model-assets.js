/**
 * Helpers for 3D model assets (FBX meshes + PNG textures). Shared by schema
 * validation, emitters and the local UI server. No external dependencies.
 */

import { inspectPng } from "../icons/png.js";

const FBX_BINARY_MAGIC = Buffer.from("Kaydara FBX Binary  \0", "latin1");
const TEXTURE_NAME_PATTERN = /[A-Za-z0-9_.-]+\.png/gi;

export const MODEL_NAME_PATTERN = /^[A-Za-z0-9_]+$/;

export function bytesOf(data) {
    if (data instanceof Uint8Array) {
        return data;
    }
    if (data instanceof ArrayBuffer) {
        return new Uint8Array(data);
    }
    return null;
}

/** True for binary FBX files (magic "Kaydara FBX Binary  \\0"). */
export function isBinaryFbx(data) {
    const bytes = bytesOf(data);
    if (bytes === null || bytes.length < FBX_BINARY_MAGIC.length) {
        return false;
    }
    for (let index = 0; index < FBX_BINARY_MAGIC.length; index += 1) {
        if (bytes[index] !== FBX_BINARY_MAGIC[index]) {
            return false;
        }
    }
    return true;
}

/**
 * Extracts `.png` file names referenced inside a binary FBX (materials/textures).
 * PZ FBX files store the texture file name as a string; paths are normalized to
 * their basename. Returns unique names in order of appearance.
 */
export function referencedTextureNames(data) {
    const bytes = bytesOf(data);
    if (bytes === null || bytes.length === 0) {
        return [];
    }
    const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
    const seen = new Set();
    const result = [];
    for (const match of text.matchAll(TEXTURE_NAME_PATTERN)) {
        const name = match[0];
        if (name.startsWith(".") || seen.has(name)) {
            continue;
        }
        seen.add(name);
        result.push(name);
    }
    return result;
}

/**
 * Deterministic PZ model block name for a pack item: `<PackId>_<ItemId>` with
 * every character outside [A-Za-z0-9_] replaced by "_". Matches the naming used
 * by schema.js so the UI can offer reuse of generated models.
 */
export function sanitizeModelName(packId, itemId) {
    const raw = `${packId ?? ""}_${itemId ?? ""}`;
    const sanitized = raw.replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+|_+$/g, "");
    return sanitized === "" ? "Model" : sanitized;
}

/** Safe output/file basename for a texture asset (keeps extension `.png`). */
export function safeTextureFileName(sourceFile) {
    const base = String(sourceFile).split("/").pop() ?? "";
    const safe = base.replace(/[^A-Za-z0-9_.-]/g, "_");
    return safe.replace(/\.png$/i, ".png");
}

/**
 * Finds the first texture referenced by the FBX that exists in the pack's
 * `textures/` directory. `readAsset` receives a path relative to pack.json.
 * Returns `{ file, data }` or null when the texture is absent (or invalid).
 */
export function findCompanionTexture(fbxData, readAsset) {
    for (const name of referencedTextureNames(fbxData)) {
        if (name.includes("..") || name.startsWith("/") || /[\\/:]/.test(name)) {
            continue;
        }
        const file = `textures/${name}`;
        let data;
        try {
            data = readAsset(file);
        } catch {
            data = null;
        }
        if (!(data instanceof Uint8Array)) {
            continue;
        }
        const info = inspectPng(data);
        if (info.ok) {
            return { file, data };
        }
    }
    return null;
}
