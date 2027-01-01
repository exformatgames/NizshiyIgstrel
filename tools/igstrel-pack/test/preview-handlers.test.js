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

const MODEL_FIXTURES = path.join(packageRoot, "test", "fixtures", "models");
const FBX_FIXTURE = path.join(MODEL_FIXTURES, "igstrel_base_rifle.fbx");
const PNG_FIXTURE = path.join(MODEL_FIXTURES, "igstrel_rifle_base.png");
const PZ_CANDIDATES = [
    process.env.IGSTREL_PZ_MEDIA,
    "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media",
    "C:/Program Files/Steam/steamapps/common/ProjectZomboid/media",
    "D:/Steam/steamapps/common/ProjectZomboid/media",
].filter(Boolean);
const pzMedia = PZ_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "models_X"))) ?? null;

function makePackWithModel(t, model, { withFile = true, withTexture = true } = {}) {
    const packDir = makeTempDir(t, "preview-pack-");
    const pack = {
        schemaVersion: 2,
        pack: {
            id: "TestPack",
            name: { ru: "Тест", en: "Test" },
            author: "t",
            version: "0.1.0",
        },
        items: [
            {
                type: "mod",
                id: "DigItemA",
                name: { ru: "Предмет", en: "Item" },
                model,
            },
        ],
    };
    fs.writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack, null, 2));
    if (withFile) {
        fs.mkdirSync(path.join(packDir, "models"), { recursive: true });
        fs.copyFileSync(FBX_FIXTURE, path.join(packDir, "models", "rifle.fbx"));
    }
    if (withTexture) {
        fs.mkdirSync(path.join(packDir, "textures"), { recursive: true });
        fs.copyFileSync(PNG_FIXTURE, path.join(packDir, "textures", "custom.png"));
    }
    return { packDir, packFile: path.join(packDir, "pack.json") };
}

function makeFakeBase(t) {
    const baseDir = makeTempDir(t, "preview-base-");
    const scriptsDir = path.join(baseDir, "42.23", "media", "scripts");
    const modelsDir = path.join(baseDir, "common", "media", "models_X", "NizshiyIgstrel");
    const texturesDir = path.join(baseDir, "common", "media", "textures", "NizshiyIgstrel");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.mkdirSync(texturesDir, { recursive: true });
    fs.writeFileSync(
        path.join(scriptsDir, "igstrel_models.txt"),
        `module NizshiyIgstrel\n{\n    model IgstrelBase_Test\n    {\n        mesh = NizshiyIgstrel/rifle,\n        texture = NizshiyIgstrel/custom,\n        scale = 0.5,\n        attachment Bip01_Prop1\n        {\n            rotate = 90 0 0,\n        }\n    }\n}\n`,
    );
    fs.copyFileSync(FBX_FIXTURE, path.join(modelsDir, "rifle.fbx"));
    fs.copyFileSync(PNG_FIXTURE, path.join(texturesDir, "custom.png"));
    return baseDir;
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

test("GET /api/model3d serves pack geometry, attachments, scale and texture", async (t) => {
    const { packDir, packFile } = makePackWithModel(t, {
        file: "models/rifle.fbx",
        texture: "textures/custom.png",
        scale: 0.25,
        attachment: {
            muzzle: { offset: [0, 0.4, 0.02], rotate: [-90, 0, -180] },
            Bip01_Prop1: { rotate: [90, 0, 0] },
        },
    });
    const { base, request } = await withServer(t, packFile, { gameDir: null });
    const response = await request("/api/model3d?source=pack&id=DigItemA");
    assert.equal(response.status, 200);
    const model = response.payload;
    assert.equal(model.ok, true);
    assert.equal(model.source, "pack");
    assert.equal(model.resolvedSource, "pack");
    assert.equal(model.format, "fbx");
    assert.equal(model.name, "TestPack_DigItemA");
    assert.equal(model.scale, 0.25);
    assert.deepEqual(model.attachments.muzzle.offset, [0, 0.4, 0.02]);
    assert.deepEqual(model.attachments.Bip01_Prop1.rotate, [90, 0, 0]);
    assert.equal(model.meshes.length, 1);
    const mesh = model.meshes[0];
    assert.equal(mesh.name, "Body1");
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.equal(mesh.positions.length / 3, model.vertexCount);
    assert.equal(mesh.uvs.length, (mesh.positions.length / 3) * 2);
    assert.equal(mesh.indices.length, 154 * 3);
    assert.equal(model.triangleCount, 154);
    assert.ok(Math.abs(model.bounds.min[0] - -66.015) < 0.05);
    assert.ok(Math.abs(model.bounds.min[2] - -56.692) < 0.05);
    assert.equal(model.texture.source, "pack");
    assert.equal(model.texture.path, "textures/custom.png");
    assert.equal(model.texture.name, "custom.png");
    assert.equal(model.texture.url, "/api/model3d/texture?source=pack&path=textures%2Fcustom.png");
    assert.ok(model.warnings.some((warning) => /Body3/.test(warning)));

    const texture = await fetch(`${base}${model.texture.url}`);
    assert.equal(texture.status, 200);
    assert.equal(texture.headers.get("content-type"), "image/png");
    const bytes = new Uint8Array(await texture.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x89, 0x50, 0x4e, 0x47]);
    assert.ok(bytes.length > 1000);
    assert.ok(fs.existsSync(packDir));
});

test("GET /api/model3d resolves pack reuse and base/game sources", async (t) => {
    const baseDir = makeFakeBase(t);
    const { packFile } = makePackWithModel(t, { reuse: "IgstrelBase_Test" });
    const { base, request } = await withServer(t, packFile, { baseDir, gameDir: null });

    const packReuse = await request("/api/model3d?source=pack&id=DigItemA");
    assert.equal(packReuse.status, 200);
    assert.equal(packReuse.payload.source, "pack");
    assert.equal(packReuse.payload.resolvedSource, "base");
    assert.equal(packReuse.payload.reusedFrom, "base");
    assert.equal(packReuse.payload.format, "fbx");
    assert.equal(packReuse.payload.scale, 0.5);
    assert.deepEqual(packReuse.payload.attachments.Bip01_Prop1.rotate, [90, 0, 0]);
    assert.equal(packReuse.payload.texture.path, "common/media/textures/NizshiyIgstrel/custom.png");
    assert.equal(packReuse.payload.texture.url,
        "/api/model3d/texture?source=base&path=common%2Fmedia%2Ftextures%2FNizshiyIgstrel%2Fcustom.png");

    const baseResponse = await request("/api/model3d?source=base&id=IgstrelBase_Test");
    assert.equal(baseResponse.status, 200);
    assert.equal(baseResponse.payload.source, "base");
    assert.equal(baseResponse.payload.triangleCount, 154);

    const baseTexture = await fetch(`${base}${baseResponse.payload.texture.url}`);
    assert.equal(baseTexture.status, 200);
    assert.equal(baseTexture.headers.get("content-type"), "image/png");

    // reuse не генерирует собственный блок пака: у него нет имени TestPack_DigItemA.
    const byReuseBlockName = await request("/api/model3d?source=pack&id=TestPack_DigItemA");
    assert.equal(byReuseBlockName.status, 404);

    // Явный id сгенерированного блока пака принимается для file-модели.
    const filePack = makePackWithModel(t, { file: "models/rifle.fbx", texture: "textures/custom.png" });
    const fileServer = await withServer(t, filePack.packFile, { gameDir: null });
    const byName = await fileServer.request("/api/model3d?source=pack&id=TestPack_DigItemA");
    assert.equal(byName.status, 200);
    assert.equal(byName.payload.resolvedSource, "pack");
});

test("GET /api/model3d reports clear errors for bad source/id/path/missing pack", async (t) => {
    const { packDir, packFile } = makePackWithModel(t, { file: "models/rifle.fbx", texture: "textures/custom.png" });
    const missingGame = path.join(packDir, "no-game", "ProjectZomboid", "media");
    const { request } = await withServer(t, packFile, {
        baseDir: path.join(packDir, "no-base"),
        gameDir: missingGame,
    });

    const badSource = await request("/api/model3d?source=nope&id=x");
    assert.equal(badSource.status, 400);
    assert.equal(badSource.payload.code, "invalid_source");
    const badId = await request("/api/model3d?source=pack");
    assert.equal(badId.status, 400);
    assert.equal(badId.payload.code, "invalid_id");
    const unknown = await request("/api/model3d?source=pack&id=Missing");
    assert.equal(unknown.status, 404);
    assert.equal(unknown.payload.code, "model_not_found");
    const gameMissing = await request("/api/model3d?source=game&id=AssaultRifle");
    assert.equal(gameMissing.status, 404);
    assert.equal(gameMissing.payload.code, "game_not_found");
    const baseMissing = await request("/api/model3d?source=base&id=IgstrelBase_Test");
    assert.equal(baseMissing.status, 404);
    assert.equal(baseMissing.payload.code, "model_not_found");

    const traversal = await request("/api/model3d/texture?source=pack&path=textures%2F..%2F..%2Fpack.json");
    assert.equal(traversal.status, 400);
    assert.equal(traversal.payload.code, "invalid_texture_path");
    const wrongExt = await request("/api/model3d/texture?source=pack&path=textures%2Fcustom.jpg");
    assert.equal(wrongExt.status, 400);
    const wrongArea = await request("/api/model3d/texture?source=pack&path=common%2Fmedia%2Ftextures%2Fcustom.png");
    assert.equal(wrongArea.status, 400);
    const missingTexture = await request("/api/model3d/texture?source=pack&path=textures%2Fmissing.png");
    assert.equal(missingTexture.status, 404);
    assert.equal(missingTexture.payload.code, "texture_not_found");
    const gameTextureMissing = await request("/api/model3d/texture?source=game&path=textures%2Fweapons%2Ffirearm%2FM16_Rifle.png");
    assert.equal(gameTextureMissing.status, 404);
    assert.equal(gameTextureMissing.payload.code, "game_not_found");

    // Путь с ../ в самом pack.json не выходит за корень пака.
    const pack = JSON.parse(fs.readFileSync(packFile, "utf8"));
    pack.items[0].model.file = "models/../../outside.fbx";
    fs.writeFileSync(packFile, JSON.stringify(pack));
    const invalidPath = await request("/api/model3d?source=pack&id=DigItemA");
    assert.equal(invalidPath.status, 400);
    assert.equal(invalidPath.payload.code, "invalid_model_path");
});

test("GET /api/model3d reports game_not_found when game media is absent", async (t) => {
    const { packDir, packFile } = makePackWithModel(t, { file: "models/rifle.fbx", texture: "textures/custom.png" });
    const missingGame = path.join(packDir, "no-game", "ProjectZomboid", "media");
    const { request } = await withServer(t, packFile, { gameDir: missingGame });
    const response = await request("/api/model3d?source=game&id=AssaultRifle");
    assert.equal(response.status, 404);
    assert.equal(response.payload.code, "game_not_found");
    const texture = await request("/api/model3d/texture?source=game&path=textures%2Fweapons%2Ffirearm%2FM16_Rifle.png");
    assert.equal(texture.status, 404);
    assert.equal(texture.payload.code, "game_not_found");
});

test("GET /api/model3d/texture works for installed game textures (skip without PZ)", { skip: !pzMedia ? "Project Zomboid не найден" : false }, async (t) => {
    const { packFile } = makePackWithModel(t, { file: "models/rifle.fbx", texture: "textures/custom.png" });
    const { base, request } = await withServer(t, packFile, { gameDir: pzMedia });
    const status = await request("/api/preview/status");
    assert.equal(status.payload.game.found, true);
    assert.equal(status.payload.game.source, "explicit");
    assert.equal(status.payload.game.mediaDir, path.resolve(pzMedia));

    const response = await request("/api/model3d?source=game&id=AssaultRifle");
    assert.equal(response.status, 200);
    const model = response.payload;
    assert.equal(model.ok, true);
    assert.equal(model.source, "game");
    assert.equal(model.format, "x");
    assert.equal(model.scale, 1.035);
    assert.equal(model.name, "AssaultRifle");
    assert.equal(model.meshes[0].name, "M16_Rifle");
    assert.equal(model.triangleCount, 1056);
    assert.equal(model.vertexCount, 1056 * 3);
    assert.equal(model.meshes[0].positions.length, model.meshes[0].normals.length);
    assert.equal(model.meshes[0].uvs.length, (model.meshes[0].positions.length / 3) * 2);
    assert.ok(Math.abs(model.bounds.max[1] - 0.399733) < 1e-3);
    assert.ok(Math.abs(model.bounds.min[1] - -0.146188) < 1e-3);
    assert.equal(model.attachments.muzzle.offset[1], 0.3993);
    assert.equal(model.texture.path, "textures/weapons/firearm/M16_Rifle.png");
    assert.equal(model.texture.name, "M16_Rifle.png");

    const texture = await fetch(`${base}${model.texture.url}`);
    assert.equal(texture.status, 200);
    assert.equal(texture.headers.get("content-type"), "image/png");
    const bytes = new Uint8Array(await texture.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x89, 0x50, 0x4e, 0x47]);
});

test("GET /api/character3d validates query parameters and handles missing game", async (t) => {
    const { packDir, packFile } = makePackWithModel(t, { file: "models/rifle.fbx", texture: "textures/custom.png" });
    const missingGame = path.join(packDir, "no-game", "ProjectZomboid", "media");
    const { request } = await withServer(t, packFile, { gameDir: missingGame });

    const badSex = await request("/api/character3d?sex=X&pose=Bob_Idle");
    assert.equal(badSex.status, 400);
    assert.equal(badSex.payload.code, "invalid_sex");
    const badPose = await request("/api/character3d?sex=M&pose=..%2Fevil");
    assert.equal(badPose.status, 400);
    assert.equal(badPose.payload.code, "invalid_pose");
    const badScale = await request("/api/character3d?sex=M&pose=Bob_Idle&characterScale=-1");
    assert.equal(badScale.status, 400);
    assert.equal(badScale.payload.code, "invalid_character_scale");
    const missing = await request("/api/character3d?sex=M&pose=Bob_Idle");
    assert.equal(missing.status, 404);
    assert.equal(missing.payload.code, "game_not_found");
});

test("GET /api/character3d returns skinned MaleBody/FemaleBody in Bob poses and texture (skip without PZ)", { skip: !pzMedia ? "Project Zomboid не найден" : false }, async (t) => {
    const { packFile } = makePackWithModel(t, { file: "models/rifle.fbx", texture: "textures/custom.png" });
    const { base, request } = await withServer(t, packFile, { gameDir: pzMedia });

    const maleResponse = await request("/api/character3d?sex=M&pose=Bob_IdleAimRifle");
    assert.equal(maleResponse.status, 200);
    const male = maleResponse.payload;
    assert.equal(male.ok, true);
    assert.equal(male.sex, "M");
    assert.equal(male.model, "MaleBody");
    assert.equal(male.pose, "Bob_IdleAimRifle");
    assert.equal(male.characterScale, 1.5);
    assert.equal(male.animation, "Bob_IdleAimRifle");
    assert.equal(male.vertexCount, 916 * 3);
    assert.equal(male.triangleCount, 916);
    assert.equal(male.meshes.length, 1);
    const mesh = male.meshes[0];
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.equal(mesh.uvs.length, (mesh.positions.length / 3) * 2);
    assert.equal(mesh.indices.length, 916 * 3);
    assert.ok(Math.abs(male.bounds.min[1] - -0.004) < 0.02);
    assert.ok(Math.abs(male.bounds.max[1] - 0.95) < 0.02);
    assert.equal(male.texture.path, "textures/Body/MaleBody02a.png");
    assert.equal(male.texture.name, "MaleBody02a.png");
    assert.equal(male.texture.url,
        "/api/model3d/texture?source=game&path=textures%2FBody%2FMaleBody02a.png");
    assert.equal(male.attachments.Bip01_Prop2.offset[0], -0.0032);
    assert.equal(male.bones.Bip01_Prop1.attachmentFound, true);
    assert.equal(male.bones.Bip01_Prop2.attachmentFound, true);
    assert.ok(Math.abs(male.bones.Bip01_Prop2.attachment.offset[0] - -0.0032) < 1e-9);
    for (const name of ["Bip01_Prop1", "Bip01_Prop2"]) {
        assert.ok(male.bones[name].matrix.every(Number.isFinite), name);
        assert.ok(male.bones[name].translation.every(Number.isFinite), name);
        assert.equal(male.bones[name].matrix.length, 16);
    }
    assert.deepEqual(male.warnings, []);

    const texture = await fetch(`${base}${male.texture.url}`);
    assert.equal(texture.status, 200);
    assert.equal(texture.headers.get("content-type"), "image/png");
    const bytes = new Uint8Array(await texture.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x89, 0x50, 0x4e, 0x47]);

    const femaleResponse = await request("/api/character3d?sex=F&pose=Bob_IdleAimHandgun&characterScale=2");
    assert.equal(femaleResponse.status, 200);
    const female = femaleResponse.payload;
    assert.equal(female.model, "FemaleBody");
    assert.equal(female.characterScale, 2);
    assert.equal(female.vertexCount, 984 * 3);
    assert.equal(female.triangleCount, 984);
    assert.equal(female.bones.Bip01_Prop2.attachment.offset[0], 0);
    assert.equal(female.texture.name, "FemaleBody01.png");
    assert.ok(female.bones.Bip01_Prop1.translation.every(Number.isFinite));
    assert.ok(female.bones.Bip01_Prop2.translation.every(Number.isFinite));
    assert.deepEqual(female.warnings, []);

    const poseMissing = await request("/api/character3d?sex=M&pose=NoSuchPose");
    assert.equal(poseMissing.status, 404);
    assert.equal(poseMissing.payload.code, "pose_not_found");
});

test("CLI help documents the --game option", () => {
    const result = spawnSync(process.execPath, [path.join(packageRoot, "src", "cli", "index.js"), "--help"], {
        encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--game <dir>/);
});
