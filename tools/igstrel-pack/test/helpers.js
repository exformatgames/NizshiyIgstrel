import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const testDir = path.dirname(fileURLToPath(import.meta.url));
export const packageRoot = path.resolve(testDir, "..");
export const repoRoot = path.resolve(packageRoot, "..", "..");
export const examplePackPath = path.join(packageRoot, "examples", "coil-balanced", "pack.json");

// The shared `examples/rifle-kit/pack.json` in the working tree can be edited by
// the GUI (users add their own items there), so tests that depend on the exact
// baseline fixture use a frozen snapshot instead.
export const rifleKitFixturePath = path.join(testDir, "fixtures", "rifle-kit", "pack.json");

export function readRifleKitFixture() {
    return JSON.parse(fs.readFileSync(rifleKitFixturePath, "utf8"));
}

export function readExamplePack() {
    return JSON.parse(fs.readFileSync(examplePackPath, "utf8"));
}

export function cloneExamplePack() {
    return structuredClone(readExamplePack());
}

export function findIssue(issues, code) {
    return issues.find((entry) => entry.code === code);
}

export function hasIssue(issues, code) {
    return findIssue(issues, code) !== undefined;
}

export function memoryAssets(entries = {}) {
    const map = new Map(Object.entries(entries));
    return (relativePath) => map.get(relativePath) ?? null;
}

export function makeTempDir(t, prefix = "case-") {
    const root = path.join(packageRoot, ".tmp", "tests");
    fs.mkdirSync(root, { recursive: true });
    const directory = fs.mkdtempSync(path.join(root, prefix));
    t.after(() => {
        fs.rmSync(directory, { recursive: true, force: true });
    });
    return directory;
}

export function filesByPath(result) {
    return new Map(result.files.map((file) => [file.path, file.content]));
}

export function textOf(result, filePath) {
    const content = filesByPath(result).get(filePath);
    if (typeof content !== "string") {
        throw new Error(`Expected text file ${filePath}`);
    }
    return content;
}
