import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    createModelSource,
    isInside,
    ModelSourceError,
    resolveInsidePath,
} from "../src/preview/model-source.js";
import { makeTempDir, repoRoot, testDir } from "./helpers.js";

const MODEL_FIXTURES = path.join(testDir, "fixtures", "models");
const FBX_FIXTURE = path.join(MODEL_FIXTURES, "igstrel_base_rifle.fbx");
const PNG_FIXTURE = path.join(MODEL_FIXTURES, "igstrel_rifle_base.png");
const BASE_MODEL_DIR = path.join(repoRoot, "Contents", "mods", "NizshiyIgstrel");

const PZ_MEDIA_CANDIDATES = [
    process.env.IGSTREL_PZ_MEDIA,
    "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media",
    "C:/Program Files/Steam/steamapps/common/ProjectZomboid/media",
    "D:/Steam/steamapps/common/ProjectZomboid/media",
].filter(Boolean);
const pzMedia = PZ_MEDIA_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "models_X"))) ?? null;

function writeFakePack(t, { reuse = null, file = "models/rifle.fbx", texture = "textures/custom.png" } = {}) {
    const packDir = makeTempDir(t, "model-source-pack-");
    const modelSpec = reuse !== null
        ? { reuse }
        : { file, ...(texture ? { texture } : {}) };
    const pack = {
        schemaVersion: 2,
        pack: { id: "TestPack", name: { ru: "Тест", en: "Test" }, author: "t", version: "0.1.0" },
        items: [
            {
                type: "mod",
                id: "DigItemA",
                name: { ru: "Предмет", en: "Item" },
                model: modelSpec,
            },
        ],
    };
    fs.writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack, null, 2));
    fs.mkdirSync(path.join(packDir, "models"), { recursive: true });
    fs.mkdirSync(path.join(packDir, "textures"), { recursive: true });
    fs.copyFileSync(FBX_FIXTURE, path.join(packDir, "models", "rifle.fbx"));
    fs.copyFileSync(PNG_FIXTURE, path.join(packDir, "textures", "custom.png"));
    fs.copyFileSync(PNG_FIXTURE, path.join(packDir, "textures", "igstrel_rifle_base.png"));
    return packDir;
}

function makeFakeBase(t) {
    const baseDir = makeTempDir(t, "model-source-base-");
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

test("isInside and resolveInsidePath reject traversal and absolute paths", (t) => {
    const root = makeTempDir(t, "model-source-path-");
    const inside = path.join(root, "models", "a.fbx");
    fs.mkdirSync(path.dirname(inside), { recursive: true });
    fs.writeFileSync(inside, "x");
    const outside = path.join(root, "..", "outside.fbx");

    assert.equal(isInside(root, inside), true);
    assert.equal(isInside(root, root), false);
    assert.equal(isInside(root, outside), false);
    assert.equal(resolveInsidePath(root, "models/a.fbx"), inside);
    assert.equal(resolveInsidePath(root, "models\\a.fbx"), inside);
    assert.equal(resolveInsidePath(root, "../outside.fbx"), null);
    assert.equal(resolveInsidePath(root, "models/../../outside.fbx"), null);
    assert.equal(resolveInsidePath(root, "/etc/passwd"), null);
    assert.equal(resolveInsidePath(root, "C:/Windows/win.ini"), null);
    assert.equal(resolveInsidePath(root, ""), null);
    assert.equal(resolveInsidePath(root, "models//a.fbx"), null);
    assert.equal(resolveInsidePath(root, "models/./a.fbx"), null);
    assert.equal(resolveInsidePath(root, "models/a.fbx\0.png"), null);
    assert.equal(resolveInsidePath(root, ".."), null);
});

test("model-source resolves pack file model, auto texture and parses geometry with cache", (t) => {
    const packDir = writeFakePack(t);
    const source = createModelSource({ packDir });

    const model = source.resolve({ source: "pack", id: "DigItemA" });
    assert.equal(model.ok, true);
    assert.equal(model.source, "pack");
    assert.equal(model.resolvedSource, "pack");
    assert.equal(model.format, "fbx");
    assert.equal(model.name, "TestPack_DigItemA");
    assert.equal(model.scale, 1);
    assert.equal(model.attachments && typeof model.attachments, "object");
    assert.equal(model.meshes.length, 1);
    assert.equal(model.meshes[0].name, "Body1");
    assert.equal(model.vertexCount, model.meshes[0].positions.length / 3);
    assert.equal(model.triangleCount, 154);
    assert.equal(model.meshes[0].positions.length, model.meshes[0].normals.length);
    assert.equal(model.meshes[0].uvs.length, (model.meshes[0].positions.length / 3) * 2);
    assert.equal(model.meshes[0].indices.length, 154 * 3);
    // pzAxes = мир PZ (зеркало Z): у фикстуры x [-66..44], y [-3.0..3.8], z [-56.7..-38.8].
    assert.ok(Math.abs(model.bounds.min[0] - -66.015) < 0.05);
    assert.ok(Math.abs(model.bounds.max[0] - 44.032) < 0.05);
    assert.ok(Math.abs(model.bounds.min[1] - -3.024) < 0.05);
    assert.ok(Math.abs(model.bounds.max[1] - 3.763) < 0.05);
    assert.ok(Math.abs(model.bounds.min[2] - -56.692) < 0.05);
    assert.ok(Math.abs(model.bounds.max[2] - -38.829) < 0.05);
    assert.equal(model.texture.source, "pack");
    assert.equal(model.texture.path, "textures/custom.png");
    assert.equal(model.texture.name, "custom.png");
    assert.equal(model.texture.file, path.join(packDir, "textures", "custom.png"));

    // Второй вызов берёт распарсенную геометрию из кэша по mtimeMs.
    const before = source.cacheSize;
    const second = source.resolve({ source: "pack", id: "DigItemA" });
    assert.equal(second.meshes[0], model.meshes[0]);
    assert.equal(source.cacheSize, before);

    // Изменение файла (mtimeMs/размер) инвалидирует кэш распарсенной геометрии.
    const mtime = fs.statSync(FBX_FIXTURE).mtimeMs;
    fs.writeFileSync(path.join(packDir, "models", "rifle.fbx"), Buffer.concat([
        fs.readFileSync(FBX_FIXTURE),
        Buffer.from([0]),
    ]));
    fs.utimesSync(path.join(packDir, "models", "rifle.fbx"), new Date(mtime + 2000), new Date(mtime + 2000));
    const afterChange = source.resolve({ source: "pack", id: "DigItemA" });
    assert.notEqual(afterChange.meshes[0], model.meshes[0]);
    assert.equal(afterChange.meshes.length, 1);
});

test("model-source resolves pack texture fallback and handles missing texture", (t) => {
    const packDir = writeFakePack(t, { texture: null });
    const source = createModelSource({ packDir });
    const model = source.resolve({ source: "pack", id: "DigItemA" });
    assert.equal(model.texture.source, "pack");
    assert.equal(model.texture.name, "igstrel_rifle_base.png");
    assert.equal(model.texture.path, "textures/igstrel_rifle_base.png");

    // Без текстуры модель всё равно отдаётся, но с предупреждением и texture=null.
    fs.rmSync(path.join(packDir, "textures", "igstrel_rifle_base.png"));
    const noTexture = createModelSource({ packDir }).resolve({ source: "pack", id: "DigItemA" });
    assert.equal(noTexture.texture, null);
    assert.match(noTexture.warnings.join(" "), /Текстура/);
});

test("model-source resolves pack reuse from base and game", (t) => {
    const baseDir = makeFakeBase(t);
    const packDir = writeFakePack(t, { reuse: "IgstrelBase_Test" });
    const gameRoot = makeTempDir(t, "model-source-game-");
    const media = path.join(gameRoot, "media");
    const scriptsDir = path.join(media, "scripts", "generated");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.mkdirSync(path.join(media, "models_X", "weapons"), { recursive: true });
    fs.mkdirSync(path.join(media, "textures", "weapons"), { recursive: true });
    // Простейший синтетический .x с одним треугольником.
    const xSource = `xof 0303txt 0032
Mesh Tri {
 3;
 0.0;0.0;0.0;,
 1.0;0.0;0.0;,
 0.0;1.0;0.0;;
 1;
 3;0,1,2;;
 MeshNormals {
  3;
  0.0;0.0;1.0;,
  0.0;0.0;1.0;,
  0.0;0.0;1.0;;
  1;
  3;0,1,2;;
 }
 MeshTextureCoords {
  3;
  0.0;0.0;,
  1.0;0.0;,
  0.0;1.0;;
 }
 MeshMaterialList {
  1;
  1;
  0;
  Material Mat {
   1.0;1.0;1.0;1.0;;
   0.0;
   TextureFilename { "tri.png"; }
  }
 }
}
`;
    fs.writeFileSync(path.join(media, "scripts", "generated", "models_weapons.txt"),
        `module Base\n{\n    model GameTri\n    {\n        mesh = weapons/Tri,\n        texture = weapons/tri,\n        scale = 1.5,\n        attachment muzzle\n        {\n            offset = 0.0 0.4 0.02,\n            rotate = -90.0 0.0 -180.0,\n        }\n    }\n}\n`);
    fs.writeFileSync(path.join(media, "models_X", "weapons", "Tri.x"), xSource);
    fs.writeFileSync(path.join(media, "textures", "weapons", "tri.png"), fs.readFileSync(PNG_FIXTURE));

    const source = createModelSource({ packDir, baseDir, gameMediaDir: media });
    const fromBase = source.resolve({ source: "pack", id: "DigItemA" });
    assert.equal(fromBase.source, "pack");
    assert.equal(fromBase.resolvedSource, "base");
    assert.equal(fromBase.reusedFrom, "base");
    assert.equal(fromBase.format, "fbx");
    assert.equal(fromBase.scale, 0.5);
    assert.equal(fromBase.attachments.Bip01_Prop1.rotate[0], 90);
    assert.equal(fromBase.texture.path, "common/media/textures/NizshiyIgstrel/custom.png");

    // reuse игры, если база не содержит имя
    const packGameDir = writeFakePack(t, { reuse: "GameTri" });
    const sourceGame = createModelSource({ packDir: packGameDir, gameMediaDir: media });
    const fromGame = sourceGame.resolve({ source: "pack", id: "DigItemA" });
    assert.equal(fromGame.resolvedSource, "game");
    assert.equal(fromGame.format, "x");
    assert.equal(fromGame.scale, 1.5);
    assert.equal(fromGame.meshes.length, 1);
    assert.equal(fromGame.triangleCount, 1);
    assert.equal(fromGame.meshes[0].texture, "tri.png");
    // Текстура игры ищется по texture = weapons/tri (без .png) в textures/.
    assert.equal(fromGame.texture.path, "textures/weapons/tri.png");
    assert.equal(fromGame.texture.source, "game");
    assert.equal(fromGame.warnings.length, 0);
});

test("model-source rejects traversal, bad sources, unknown models and missing files", (t) => {
    const packDir = writeFakePack(t);
    const source = createModelSource({ packDir, baseDir: makeTempDir(t, "empty-base-"), gameMediaDir: null });

    assert.throws(() => source.resolve({ source: "nope", id: "DigItemA" }),
        (error) => error instanceof ModelSourceError && error.status === 400 && error.code === "invalid_source");
    assert.throws(() => source.resolve({ source: "pack", id: "" }),
        (error) => error instanceof ModelSourceError && error.status === 400 && error.code === "invalid_id");
    assert.throws(() => source.resolve({ source: "pack", id: "missing" }),
        (error) => error instanceof ModelSourceError && error.status === 404 && error.code === "model_not_found");
    assert.throws(() => source.resolve({ source: "pack", id: "../pack.json" }),
        (error) => error instanceof ModelSourceError && error.status === 404);

    // Путь с ../ в pack.json отклоняется как недопустимый, а не читается.
    const pack = JSON.parse(fs.readFileSync(path.join(packDir, "pack.json"), "utf8"));
    pack.items[0].model.file = "models/../../outside.fbx";
    fs.writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack));
    assert.throws(() => source.resolve({ source: "pack", id: "DigItemA" }),
        (error) => error instanceof ModelSourceError && error.status === 400 && error.code === "invalid_model_path");

    // Явный id модели (имя сгенерированного блока) тоже работает.
    pack.items[0].model.file = "models/rifle.fbx";
    fs.writeFileSync(path.join(packDir, "pack.json"), JSON.stringify(pack));
    const byModelName = source.resolve({ source: "pack", id: "TestPack_DigItemA" });
    assert.equal(byModelName.name, "TestPack_DigItemA");

    // Нет игры — понятная ошибка game_not_found.
    assert.throws(() => source.resolve({ source: "game", id: "AssaultRifle" }),
        (error) => error instanceof ModelSourceError && error.status === 404 && error.code === "game_not_found");
    // Нет базы — base_not_found / model_not_found.
    assert.throws(() => source.resolve({ source: "base", id: "IgstrelBase_Test" }),
        (error) => error instanceof ModelSourceError && error.status === 404);
});

test("model-source finds base IgstrelMk2 model from repository base", (t) => {
    const scripts = path.join(BASE_MODEL_DIR, "42.23", "media", "scripts", "igstrel_models.txt");
    const modelFile = path.join(BASE_MODEL_DIR, "common", "media", "models_X", "NizshiyIgstrel", "igstrel_base_rifle_v0_8.fbx");
    if (!fs.existsSync(scripts) || !fs.existsSync(modelFile)) {
        t.skip("база/модель IgstrelMk2 отсутствуют в рабочей копии");
        return;
    }
    const source = createModelSource({ baseDir: BASE_MODEL_DIR });
    const model = source.resolve({ source: "base", id: "IgstrelBase_IgstrelMk2" });
    assert.equal(model.format, "fbx");
    assert.equal(model.scale, 0.01);
    assert.equal(model.attachments.muzzle.offset[1], 0.3998);
    assert.equal(model.attachments.Bip01_Prop1.rotate[0], 90);
    assert.equal(model.triangleCount, 154);
    // В PZ-осях ствол FBX направлен вдоль −Z: z min * 0.01 = -0.3998.
    assert.ok(Math.abs(model.bounds.min[2] * model.scale - (-0.3998)) < 1e-3);
    assert.equal(model.texture.path, "common/media/textures/NizshiyIgstrel/igstrel_rifle_base.png");
    assert.equal(model.texture.name, "igstrel_rifle_base.png");
    assert.equal(model.warnings.length, 0);
});

test("model-source resolves game models from installed PZ (skip without install)", { skip: !pzMedia ? "Project Zomboid не найден" : false }, (t) => {
    const source = createModelSource({ gameMediaDir: pzMedia });
    const rifle = source.resolve({ source: "game", id: "AssaultRifle" });
    assert.equal(rifle.format, "x");
    assert.equal(rifle.meshRef, "weapons/firearm/M16_Rifle");
    assert.equal(rifle.scale, 1.035);
    assert.equal(rifle.triangleCount, 1056);
    assert.equal(rifle.meshes.length, 1);
    assert.equal(rifle.meshes[0].name, "M16_Rifle");
    assert.ok(Math.abs(rifle.bounds.max[1] - 0.399733) < 1e-3);
    assert.ok(Math.abs(rifle.bounds.min[1] - -0.146188) < 1e-3);
    assert.equal(rifle.attachments.muzzle.offset[1], 0.3993);
    // У AssaultRifle нет texture= в скрипте: имя берётся из Material .x.
    assert.equal(rifle.meshes[0].texture, "M16_Rifle.png");
    assert.equal(rifle.texture.path, "textures/weapons/firearm/M16_Rifle.png");
    assert.equal(rifle.texture.name, "M16_Rifle.png");
    assert.equal(rifle.warnings.length, 0);

    // Модели с texture = weapons/firearm/AssaultRifle (без .png).
    const nomag = source.resolve({ source: "game", id: "AssaultRifle_NoMag" });
    assert.equal(nomag.texture.path, "textures/weapons/firearm/AssaultRifle.png");

    // Handgun03 (M9_Pistol) — эталон этапа 2.
    const pistol = source.resolve({ source: "game", id: "Handgun03" });
    assert.equal(pistol.meshRef, "weapons/firearm/M9_Pistol");
    assert.equal(pistol.texture.name, "M9_Pistol.png");

    // MaleBody.x тоже разбирается как .x (тело персонажа).
    const body = source.resolve({ source: "game", id: "MaleBody" });
    assert.equal(body.format, "x");
    assert.ok(body.meshes.length > 0);
    assert.ok(body.vertexCount > 600);
    assert.equal(body.texture.name, "MaleBody02a.png");
    assert.equal(body.texture.path, "textures/Body/MaleBody02a.png");
});
