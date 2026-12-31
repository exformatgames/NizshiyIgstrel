import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    checkMediaDir,
    isGameMediaDir,
    resolveGameDir,
    scanGameAssets,
} from "../src/preview/game-dir.js";
import { makeTempDir } from "./helpers.js";

function makeFakeGame(t, { withBodies = true, withPoses = true } = {}) {
    const root = makeTempDir(t, "game-dir-");
    const gameRoot = path.join(root, "ProjectZomboid");
    const media = path.join(gameRoot, "media");
    const skinned = path.join(media, "models_X", "Skinned");
    const bob = path.join(media, "anims_X", "Bob");
    fs.mkdirSync(skinned, { recursive: true });
    fs.mkdirSync(bob, { recursive: true });
    if (withBodies) {
        fs.writeFileSync(path.join(skinned, "MaleBody.x"), "xof 0303txt 0032\n");
    }
    if (withPoses) {
        fs.writeFileSync(path.join(bob, "Bob_Idle.x"), "xof 0303txt 0032\n");
        fs.writeFileSync(path.join(bob, "Bob_IdleAimRifle.x"), "xof 0303txt 0032\n");
    }
    return { root, gameRoot, media };
}

test("checkMediaDir accepts a media dir or a ProjectZomboid root", (t) => {
    const { gameRoot, media } = makeFakeGame(t);
    assert.equal(isGameMediaDir(media), true);
    assert.equal(isGameMediaDir(gameRoot), false);
    assert.equal(isGameMediaDir(path.join(media, "missing")), false);
    assert.equal(checkMediaDir(media), media);
    assert.equal(checkMediaDir(gameRoot), media);
    assert.equal(checkMediaDir(""), null);
    assert.equal(checkMediaDir(null), null);
    assert.equal(checkMediaDir(path.join(gameRoot, "nope")), null);

    const empty = makeTempDir(t, "game-empty-");
    fs.mkdirSync(path.join(empty, "media"), { recursive: true });
    assert.equal(checkMediaDir(empty), null);
    // файл вместо каталога models_X не считается валидным
    fs.writeFileSync(path.join(empty, "media", "models_X"), "not a dir");
    assert.equal(checkMediaDir(empty), null);
});

test("resolveGameDir prefers explicit --game path and reports invalid explicit path", (t) => {
    const { gameRoot, media } = makeFakeGame(t);
    const fromMedia = resolveGameDir({
        explicit: media,
        env: { IGSTREL_PZ_MEDIA: "C:/does/not/exist" },
        platform: "linux",
        registryQuery: () => { throw new Error("registry must not be called"); },
        steamRoots: [],
    });
    assert.deepEqual(fromMedia, {
        found: true,
        mediaDir: media,
        source: "explicit",
        reason: null,
    });

    const fromRoot = resolveGameDir({
        explicit: gameRoot,
        platform: "linux",
        registryQuery: () => null,
        steamRoots: [],
    });
    assert.equal(fromRoot.found, true);
    assert.equal(fromRoot.mediaDir, media);
    assert.equal(fromRoot.source, "explicit");

    const invalid = resolveGameDir({
        explicit: path.join(gameRoot, "not-media"),
        platform: "linux",
        registryQuery: () => null,
        steamRoots: [],
    });
    assert.equal(invalid.found, false);
    assert.equal(invalid.mediaDir, null);
    assert.equal(invalid.source, "explicit");
    assert.match(invalid.reason, /media\/models_X/);
    assert.ok(invalid.reason.includes(path.resolve(gameRoot, "not-media")));
});

test("resolveGameDir uses IGSTREL_PZ_MEDIA when --game is absent", (t) => {
    const { media } = makeFakeGame(t);
    const found = resolveGameDir({
        env: { IGSTREL_PZ_MEDIA: media },
        platform: "linux",
        registryQuery: () => null,
        steamRoots: [],
    });
    assert.deepEqual(found, {
        found: true,
        mediaDir: media,
        source: "env",
        reason: null,
    });

    const invalid = resolveGameDir({
        env: { IGSTREL_PZ_MEDIA: path.join(media, "nope") },
        platform: "linux",
        registryQuery: () => null,
        steamRoots: [],
    });
    assert.equal(invalid.found, false);
    assert.equal(invalid.source, "env");
    assert.match(invalid.reason, /IGSTREL_PZ_MEDIA/);
});

test("resolveGameDir finds the game through Windows registry entries", (t) => {
    const { gameRoot, media } = makeFakeGame(t);
    const installEntry = {
        key: "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 108600",
        value: "InstallLocation",
    };
    const byInstall = resolveGameDir({
        env: {},
        platform: "win32",
        registryQuery: (key, value) => (
            key === installEntry.key && value === installEntry.value ? gameRoot : null
        ),
        steamRoots: [],
    });
    assert.deepEqual(byInstall, {
        found: true,
        mediaDir: media,
        source: "registry",
        reason: null,
    });

    // SteamPath из реестра + libraryfolders.vdf указывает на отдельную библиотеку.
    const steamRoot = path.join(makeTempDir(t, "steam-root-"), "Steam");
    const libraryRoot = path.join(makeTempDir(t, "steam-lib-"), "Library");
    const libraryMedia = path.join(libraryRoot, "steamapps", "common", "ProjectZomboid", "media");
    fs.mkdirSync(path.join(libraryMedia, "models_X"), { recursive: true });
    fs.mkdirSync(path.join(steamRoot, "steamapps"), { recursive: true });
    fs.writeFileSync(
        path.join(steamRoot, "steamapps", "libraryfolders.vdf"),
        `"libraryfolders"\n{\n    "0"\n    {\n        "path"        "${libraryRoot.replace(/\\/g, "\\\\")}"\n    }\n}\n`,
    );
    const bySteamPath = resolveGameDir({
        env: {},
        platform: "win32",
        registryQuery: (key, value) => (
            key === "HKCU\\Software\\Valve\\Steam" && value === "SteamPath" ? steamRoot : null
        ),
        steamRoots: [],
    });
    assert.deepEqual(bySteamPath, {
        found: true,
        mediaDir: libraryMedia,
        source: "registry",
        reason: null,
    });
});

test("resolveGameDir falls back to Steam roots and reports not found honestly", (t) => {
    const root = makeTempDir(t, "steam-default-");
    const steamRoot = path.join(root, "Steam");
    const media = path.join(steamRoot, "steamapps", "common", "ProjectZomboid", "media");
    fs.mkdirSync(path.join(media, "models_X"), { recursive: true });
    const found = resolveGameDir({
        env: {},
        platform: "linux",
        registryQuery: () => null,
        steamRoots: [steamRoot],
    });
    assert.deepEqual(found, {
        found: true,
        mediaDir: media,
        source: "steam",
        reason: null,
    });

    const missing = resolveGameDir({
        env: {},
        platform: "linux",
        registryQuery: () => null,
        steamRoots: [path.join(root, "NoGame")],
    });
    assert.equal(missing.found, false);
    assert.equal(missing.mediaDir, null);
    assert.equal(missing.source, null);
    assert.match(missing.reason, /--game <ProjectZomboid\/media>/);
});

test("scanGameAssets lists v1 bodies and poses availability", (t) => {
    const { media } = makeFakeGame(t);
    const assets = scanGameAssets(media);
    assert.deepEqual(assets.bodies, [
        { sex: "M", model: "MaleBody", file: "models_X/Skinned/MaleBody.x", available: true },
        { sex: "F", model: "FemaleBody", file: "models_X/Skinned/FemaleBody.x", available: false },
    ]);
    assert.deepEqual(
        assets.poses.map((pose) => [pose.id, pose.available]),
        [
            ["Bob_Idle", true],
            ["Bob_Idle2H_Heavy", false],
            ["Bob_IdleAimRifle", true],
            ["Bob_IdleAimHandgun", false],
            ["Bob_IdleNoAimRifle", false],
        ],
    );

    const noGame = scanGameAssets(null);
    assert.equal(noGame.bodies.every((entry) => entry.available === false), true);
    assert.equal(noGame.poses.every((entry) => entry.available === false), true);
    assert.equal(noGame.poses.length, 5);
});

test("resolveGameDir finds the installed game (skipped when PZ is absent)", (t) => {
    const result = resolveGameDir();
    if (!result.found) {
        t.skip(result.reason ?? "Project Zomboid не установлен");
        return;
    }
    assert.equal(result.found, true);
    assert.equal(isGameMediaDir(result.mediaDir), true);
    assert.equal(result.source !== null, true);
    assert.equal(result.reason, null);
    const assets = scanGameAssets(result.mediaDir);
    assert.equal(assets.bodies.find((entry) => entry.sex === "M").available, true);
    assert.equal(assets.bodies.find((entry) => entry.sex === "F").available, true);
    assert.equal(assets.poses.find((entry) => entry.id === "Bob_IdleAimRifle").available, true);
});
