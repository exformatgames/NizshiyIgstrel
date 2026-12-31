import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { createUiServer } from "../src/ui/server.js";
import { examplePackPath, makeTempDir, packageRoot } from "./helpers.js";

async function withServer(t, packFile, options = {}) {
    const server = createUiServer({ packFile, ...options });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const request = async (urlPath) => {
        const response = await fetch(`${base}${urlPath}`);
        const type = response.headers.get("content-type") ?? "";
        const payload = type.includes("application/json")
            ? await response.json()
            : await response.text();
        return { status: response.status, payload, type };
    };
    return { base, request };
}

function copyExamplePack(t) {
    const directory = makeTempDir(t, "preview-api-");
    const packFile = path.join(directory, "pack.json");
    fs.copyFileSync(examplePackPath, packFile);
    return packFile;
}

function makeFakeGame(t) {
    const gameRoot = path.join(makeTempDir(t, "preview-game-"), "ProjectZomboid");
    const media = path.join(gameRoot, "media");
    fs.mkdirSync(path.join(media, "models_X", "Skinned"), { recursive: true });
    fs.mkdirSync(path.join(media, "anims_X", "Bob"), { recursive: true });
    fs.writeFileSync(path.join(media, "models_X", "Skinned", "MaleBody.x"), "xof 0303txt 0032\n");
    fs.writeFileSync(path.join(media, "anims_X", "Bob", "Bob_IdleAimRifle.x"), "xof 0303txt 0032\n");
    return { gameRoot, media };
}

test("GET /api/preview/status reports explicit game media and available bodies/poses", async (t) => {
    const packFile = copyExamplePack(t);
    const { gameRoot, media } = makeFakeGame(t);
    const { request } = await withServer(t, packFile, { gameDir: gameRoot });

    const status = await request("/api/preview/status");
    assert.equal(status.status, 200);
    assert.equal(status.payload.ok, true);
    assert.deepEqual(status.payload.game, {
        found: true,
        mediaDir: media,
        source: "explicit",
        reason: null,
    });
    assert.deepEqual(
        status.payload.bodies.map((entry) => [entry.sex, entry.available]),
        [["M", true], ["F", false]],
    );
    assert.deepEqual(
        status.payload.poses.map((pose) => [pose.id, pose.available]),
        [
            ["Bob_Idle", false],
            ["Bob_Idle2H_Heavy", false],
            ["Bob_IdleAimRifle", true],
            ["Bob_IdleAimHandgun", false],
            ["Bob_IdleNoAimRifle", false],
        ],
    );
});

test("GET /api/preview/status reports a missing explicit game path without failing", async (t) => {
    const packFile = copyExamplePack(t);
    const missingGame = path.join(makeTempDir(t, "preview-missing-"), "ProjectZomboid", "media");
    const { request } = await withServer(t, packFile, { gameDir: missingGame });

    const status = await request("/api/preview/status");
    assert.equal(status.status, 200);
    assert.equal(status.payload.ok, true);
    assert.equal(status.payload.game.found, false);
    assert.equal(status.payload.game.mediaDir, null);
    assert.equal(status.payload.game.source, "explicit");
    assert.match(status.payload.game.reason, /media\/models_X/);
    assert.equal(status.payload.bodies.every((entry) => entry.available === false), true);
    assert.equal(status.payload.poses.every((pose) => pose.available === false), true);
});

test("CLI help documents the --game option", () => {
    const result = spawnSync(process.execPath, [path.join(packageRoot, "src", "cli", "index.js"), "--help"], {
        encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--game <dir>/);
});
