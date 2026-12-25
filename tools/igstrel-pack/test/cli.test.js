import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
