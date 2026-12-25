import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { test } from "node:test";
import {
    cloneExamplePack,
    examplePackPath,
    makeTempDir,
    packageRoot,
    readExamplePack,
} from "./helpers.js";

const CLI = path.join(packageRoot, "src", "cli", "index.js");

function runCli(args) {
    // Use temp files instead of pipes for stdio: this also runs in restricted
    // sandboxes where Node child_process pipes are not available.
    const root = path.join(packageRoot, ".tmp");
    fs.mkdirSync(root, { recursive: true });
    const directory = fs.mkdtempSync(path.join(root, "cli-io-"));
    const stdoutFile = path.join(directory, "stdout.txt");
    const stderrFile = path.join(directory, "stderr.txt");
    const stdoutFd = fs.openSync(stdoutFile, "w");
    const stderrFd = fs.openSync(stderrFile, "w");
    try {
        const result = spawnSync(process.execPath, [CLI, ...args], {
            stdio: ["ignore", stdoutFd, stderrFd],
        });
        if (result.error) {
            throw result.error;
        }
        return {
            status: result.status,
            signal: result.signal,
            stdout: fs.readFileSync(stdoutFile, "utf8"),
            stderr: fs.readFileSync(stderrFile, "utf8"),
        };
    } finally {
        fs.closeSync(stdoutFd);
        fs.closeSync(stderrFd);
        fs.rmSync(directory, { recursive: true, force: true });
    }
}

test("validate reports the valid example with exit code 0", () => {
    const result = runCli(["validate", examplePackPath]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /ошибок 0, предупреждений 0/);
});

test("validate --json returns structured diagnostics and exit code 1 on errors", (t) => {
    const directory = makeTempDir(t, "cli-invalid-");
    const pack = cloneExamplePack();
    pack.items[0].params.modifiers.energyProcent = 1;
    const file = path.join(directory, "pack.json");
    fs.writeFileSync(file, JSON.stringify(pack));
    const result = runCli(["validate", file, "--json"]);
    assert.equal(result.status, 1);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.ok, false);
    assert.equal(payload.issues.some((entry) => entry.code === "unknown_modifier"), true);
});

test("compile writes all generated files and is idempotent on repeat", (t) => {
    const directory = makeTempDir(t, "cli-compile-");
    const outDir = path.join(directory, "IgstrelPackCoils");
    const first = runCli(["compile", examplePackPath, "--out", outDir]);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    assert.match(first.stdout, /Собрано файлов: 10/);
    assert.equal(fs.existsSync(path.join(outDir, "pack.manifest.json")), true);
    assert.equal(fs.existsSync(path.join(outDir, "42.23", "mod.info")), true);
    assert.equal(fs.existsSync(path.join(outDir, "42.23", "media", "lua", "shared",
        "IgstrelPacks", "IgstrelPackCoils.lua")), true);
    assert.equal(fs.existsSync(path.join(outDir, "common", "media", "textures",
        "Item_IgstrelModCoilBalanced.png")), true);

    const second = runCli(["compile", examplePackPath, "--out", outDir, "--json"]);
    assert.equal(second.status, 0, second.stderr + second.stdout);
    const payload = JSON.parse(second.stdout);
    assert.equal(payload.ok, true);
    assert.equal(payload.changed, 0);
    assert.equal(payload.unchanged, 10);
});

test("compile without --out finds Contents/mods above pack.json", (t) => {
    const directory = makeTempDir(t, "cli-default-out-");
    const packDirectory = path.join(directory, "packs", "IgstrelPackCoils");
    fs.mkdirSync(packDirectory, { recursive: true });
    fs.mkdirSync(path.join(directory, "Contents", "mods"), { recursive: true });
    const file = path.join(packDirectory, "pack.json");
    fs.writeFileSync(file, fs.readFileSync(examplePackPath));

    const result = runCli(["compile", file]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /IgstrelPackCoils/);
    assert.equal(fs.existsSync(path.join(directory, "Contents", "mods", "IgstrelPackCoils",
        "42.23", "mod.info")), true);
});

test("compile does not write files when validation fails", (t) => {
    const directory = makeTempDir(t, "cli-no-write-");
    const pack = cloneExamplePack();
    pack.items[0].icon = { file: "icons/missing.png" };
    const file = path.join(directory, "pack.json");
    fs.writeFileSync(file, JSON.stringify(pack));
    const outDir = path.join(directory, "out");
    const result = runCli(["compile", file, "--out", outDir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /icon_file_missing/);
    assert.equal(fs.existsSync(outDir), false);
});

test("list-types prints all supported detail types", () => {
    const result = runCli(["list-types"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, / mod — /);
    assert.match(result.stdout, / body — /);
    assert.match(result.stdout, / battery — /);
    assert.match(result.stdout, / caliber — /);
    assert.match(result.stdout, / ammoType — /);
    assert.equal(result.stdout.includes(" weapon — "), false);
});

test("--help prints usage and unknown commands exit with code 2", () => {
    const help = runCli(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /igstrel-pack/);
    const unknown = runCli(["frobnicate"]);
    assert.equal(unknown.status, 2);
});

function twoModPack() {
    const pack = cloneExamplePack();
    const second = structuredClone(pack.items[0]);
    second.id = "IgstrelModCoilBalancedII";
    second.name = { ru: "Мод игстрела: второй балансир", en: "Igstrel Mod: Second Balanced Coil" };
    second.desc = { ru: "Второй тестовый мод.", en: "Second test mod." };
    pack.items.push(second);
    return pack;
}

function addThirdMod(pack) {
    const third = structuredClone(pack.items[0]);
    third.id = "IgstrelModCoilBalancedIII";
    third.name = { ru: "Мод игстрела: третий балансир", en: "Igstrel Mod: Third Balanced Coil" };
    third.desc = { ru: "Третий тестовый мод.", en: "Third test mod." };
    pack.items.push(third);
    return pack;
}

function treeSnapshot(root) {
    const result = {};
    const visit = (directory, prefix) => {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })
            .sort((a, b) => a.name.localeCompare(b.name))) {
            const absolute = path.join(directory, entry.name);
            const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
            if (entry.isDirectory()) {
                visit(absolute, relative);
            } else {
                const bytes = fs.readFileSync(absolute);
                result[relative] = {
                    sha256: createHash("sha256").update(bytes).digest("hex"),
                    mtimeMs: fs.statSync(absolute).mtimeMs,
                };
            }
        }
    };
    visit(root, "");
    return result;
}

const EXTRA_ICON_B = "common/media/textures/Item_IgstrelModCoilBalancedII.png";
const EXTRA_ICON_C = "common/media/textures/Item_IgstrelModCoilBalancedIII.png";

test("first compile reports added files and never touches foreign files", (t) => {
    const directory = makeTempDir(t, "cli-first-");
    const outDir = path.join(directory, "out");
    fs.mkdirSync(path.join(outDir, "42.23"), { recursive: true });
    fs.writeFileSync(path.join(outDir, "42.23", "user-note.txt"), "mine");
    fs.writeFileSync(path.join(outDir, "keep-me.txt"), "also mine");

    const result = runCli(["compile", examplePackPath, "--out", outDir, "--json"]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.dryRun, false);
    assert.equal(payload.added, 10);
    assert.equal(payload.changed, 0);
    assert.equal(payload.unchanged, 0);
    assert.equal(payload.removed, 0);
    assert.equal(payload.files.added.length, 10);
    assert.equal(fs.readFileSync(path.join(outDir, "42.23", "user-note.txt"), "utf8"), "mine");
    assert.equal(fs.readFileSync(path.join(outDir, "keep-me.txt"), "utf8"), "also mine");
});

test("rebuild removes stale generated files but keeps foreign files", (t) => {
    const directory = makeTempDir(t, "cli-stale-");
    const packFile = path.join(directory, "pack.json");
    const outDir = path.join(directory, "out");
    const pack = twoModPack();
    fs.writeFileSync(packFile, JSON.stringify(pack));

    const first = runCli(["compile", packFile, "--out", outDir, "--json"]);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    const firstPayload = JSON.parse(first.stdout);
    assert.equal(firstPayload.added, 11);
    assert.equal(fs.existsSync(path.join(outDir, EXTRA_ICON_B)), true);

    const foreign = [
        ["README.user.md", "keep"],
        ["42.23/user-manual.txt", "keep 42"],
        ["common/media/textures/user-custom.png", "not a png but foreign"],
    ];
    for (const [relative, text] of foreign) {
        fs.writeFileSync(path.join(outDir, ...relative.split("/")), text);
    }

    pack.items.pop();
    fs.writeFileSync(packFile, JSON.stringify(pack));
    const second = runCli(["compile", packFile, "--out", outDir, "--json"]);
    assert.equal(second.status, 0, second.stderr + second.stdout);
    const payload = JSON.parse(second.stdout);
    assert.equal(payload.removed, 1);
    assert.deepEqual(payload.files.removed, [EXTRA_ICON_B]);
    assert.equal(payload.added, 0);
    assert.equal(payload.changed > 0, true);
    assert.equal(fs.existsSync(path.join(outDir, EXTRA_ICON_B)), false);

    const lua = fs.readFileSync(path.join(outDir, "42.23", "media", "lua", "shared",
        "IgstrelPacks", "IgstrelPackCoils.lua"), "utf8");
    assert.equal(lua.includes("IgstrelModCoilBalancedII"), false);
    const names = fs.readFileSync(path.join(outDir, "42.23", "media", "lua", "shared",
        "Translate", "RU", "IgstrelPackCoils_ItemName.json"), "utf8");
    assert.equal(names.includes("IgstrelModCoilBalancedII"), false);
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "pack.manifest.json"), "utf8"));
    assert.equal(manifest.files.some((entry) => entry.path === EXTRA_ICON_B), false);

    for (const [relative, text] of foreign) {
        assert.equal(fs.readFileSync(path.join(outDir, ...relative.split("/")), "utf8"), text, relative);
    }
});

test("--dry-run reports added, changed and removed files without writing", (t) => {
    const directory = makeTempDir(t, "cli-dry-");
    const packFile = path.join(directory, "pack.json");
    const outDir = path.join(directory, "out");
    const pack = twoModPack();
    fs.writeFileSync(packFile, JSON.stringify(pack));
    const first = runCli(["compile", packFile, "--out", outDir, "--json"]);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    const before = treeSnapshot(outDir);

    // Remove the second mod and add a third one in the same edit.
    pack.items.pop();
    addThirdMod(pack);
    fs.writeFileSync(packFile, JSON.stringify(pack));

    const dry = runCli(["compile", packFile, "--out", outDir, "--dry-run", "--json"]);
    assert.equal(dry.status, 0, dry.stderr + dry.stdout);
    const payload = JSON.parse(dry.stdout);
    assert.equal(payload.dryRun, true);
    assert.deepEqual(payload.files.added, [EXTRA_ICON_C]);
    assert.deepEqual(payload.files.removed, [EXTRA_ICON_B]);
    assert.equal(payload.files.changed.length > 0, true);
    assert.deepEqual(treeSnapshot(outDir), before);
    assert.equal(fs.existsSync(path.join(outDir, EXTRA_ICON_B)), true);
    assert.equal(fs.existsSync(path.join(outDir, EXTRA_ICON_C)), false);

    const real = runCli(["compile", packFile, "--out", outDir, "--json"]);
    assert.equal(real.status, 0, real.stderr + real.stdout);
    const realPayload = JSON.parse(real.stdout);
    assert.equal(realPayload.added, 1);
    assert.equal(realPayload.removed, 1);
    assert.equal(fs.existsSync(path.join(outDir, EXTRA_ICON_B)), false);
    assert.equal(fs.existsSync(path.join(outDir, EXTRA_ICON_C)), true);
});

test("--dry-run on a missing output folder creates nothing", (t) => {
    const directory = makeTempDir(t, "cli-dry-new-");
    const outDir = path.join(directory, "never-created");
    const result = runCli(["compile", examplePackPath, "--out", outDir, "--dry-run", "--json"]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.dryRun, true);
    assert.equal(payload.added, 10);
    assert.equal(payload.removed, 0);
    assert.equal(fs.existsSync(outDir), false);
});

test("a stale generated file modified by the user is kept with a warning", (t) => {
    const directory = makeTempDir(t, "cli-modified-stale-");
    const packFile = path.join(directory, "pack.json");
    const outDir = path.join(directory, "out");
    const pack = twoModPack();
    fs.writeFileSync(packFile, JSON.stringify(pack));
    const first = runCli(["compile", packFile, "--out", outDir, "--json"]);
    assert.equal(first.status, 0, first.stderr + first.stdout);

    const stalePath = path.join(outDir, EXTRA_ICON_B);
    fs.writeFileSync(stalePath, "user edit");
    pack.items.pop();
    fs.writeFileSync(packFile, JSON.stringify(pack));
    const second = runCli(["compile", packFile, "--out", outDir, "--json"]);
    assert.equal(second.status, 0, second.stderr + second.stdout);
    const payload = JSON.parse(second.stdout);
    assert.equal(payload.ok, true);
    assert.equal(payload.removed, 0);
    assert.equal(payload.issues.some((entry) => entry.code === "stale_file_modified"
        && entry.severity === "warning" && entry.path === EXTRA_ICON_B), true);
    assert.equal(fs.readFileSync(stalePath, "utf8"), "user edit");
    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "pack.manifest.json"), "utf8"));
    assert.equal(manifest.files.some((entry) => entry.path === EXTRA_ICON_B), false);
});

test("an output manifest of another pack blocks the rebuild without changes", (t) => {
    const directory = makeTempDir(t, "cli-foreign-manifest-");
    const outDir = path.join(directory, "out");
    const first = runCli(["compile", examplePackPath, "--out", outDir, "--json"]);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    const before = treeSnapshot(outDir);

    const otherPack = cloneExamplePack();
    otherPack.pack.id = "IgstrelPackCoilsTwo";
    const packFile = path.join(directory, "other-pack.json");
    fs.writeFileSync(packFile, JSON.stringify(otherPack));
    const result = runCli(["compile", packFile, "--out", outDir, "--json"]);
    assert.equal(result.status, 1);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.ok, false);
    assert.equal(payload.issues.some((entry) => entry.code === "manifest_pack_mismatch"), true);
    assert.deepEqual(treeSnapshot(outDir), before);
});

test("an invalid output manifest blocks the rebuild without changes", (t) => {
    const directory = makeTempDir(t, "cli-invalid-manifest-");
    const outDir = path.join(directory, "out");
    const first = runCli(["compile", examplePackPath, "--out", outDir, "--json"]);
    assert.equal(first.status, 0, first.stderr + first.stdout);
    fs.writeFileSync(path.join(outDir, "pack.manifest.json"), "{not json");
    const before = treeSnapshot(outDir);
    const result = runCli(["compile", examplePackPath, "--out", outDir, "--json"]);
    assert.equal(result.status, 1);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.issues.some((entry) => entry.code === "manifest_invalid"), true);
    assert.deepEqual(treeSnapshot(outDir), before);
});

test("--base validates against real base files and reports an invalid path", () => {
    const actualBase = path.resolve(packageRoot, "..", "..", "Contents", "mods", "NizshiyIgstrel");
    const ok = runCli(["validate", examplePackPath, "--base", actualBase]);
    assert.equal(ok.status, 0, ok.stderr + ok.stdout);
    assert.match(ok.stdout, /ошибок 0/);

    const bad = runCli(["validate", examplePackPath, "--base", path.join(actualBase, "no-such-base"), "--json"]);
    assert.equal(bad.status, 1);
    const payload = JSON.parse(bad.stdout);
    assert.equal(payload.issues.some((entry) => entry.code === "base_read_error"), true);
});
