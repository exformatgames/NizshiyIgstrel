import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    CHARACTER_BODIES,
    CharacterSourceError,
    createCharacterSource,
    poseFrameMatrix,
    quaternionToRowMatrix,
} from "../src/preview/character-model.js";
import { parseXModel } from "../src/preview/x-model.js";
import { makeTempDir } from "./helpers.js";

const PZ_CANDIDATES = [
    process.env.IGSTREL_PZ_MEDIA,
    "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media",
    "C:/Program Files/Steam/steamapps/common/ProjectZomboid/media",
    "D:/Steam/steamapps/common/ProjectZomboid/media",
].filter(Boolean);
const pzMedia = PZ_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "models_X", "Skinned", "MaleBody.x"))) ?? null;

const PNG_BYTES = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "models", "igstrel_rifle_base.png"));

// Компактная синтетическая модель тела и позы: одна кость, один треугольник,
// SkinWeights с matrixOffset-переносом на (1, 0, 0), поза поворачивает на 90° вокруг Z.
function makeFakeGame(t, { withFemale = false, poseName = "Bob_Idle", rotateZ = 90 } = {}) {
    const media = makeTempDir(t, "character-game-");
    for (const relative of [
        "models_X/Skinned",
        "anims_X/Bob",
        "textures/Body",
        "scripts/generated",
    ]) {
        fs.mkdirSync(path.join(media, ...relative.split("/")), { recursive: true });
    }
    const bodyX = (modelName, textureName) => `xof 0303txt 0032
Material Mat_Body {
 1.000000;1.000000;1.000000;1.000000;;
 10.000000;
 0.000000;0.000000;0.000000;;
 0.000000;0.000000;0.000000;;

 TextureFilename {
  "${textureName}";
 }
}

Frame Dummy01 {
 FrameTransformMatrix {
  1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
 }
 Frame Bip01 {
  FrameTransformMatrix {
   1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
  }
  Frame Bip01_Pelvis {
   FrameTransformMatrix {
    1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
   }
   Frame Bip01_Prop1 {
    FrameTransformMatrix {
     1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
    }
   }
   Frame Bip01_Prop2 {
    FrameTransformMatrix {
     1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
    }
   }
   Mesh Body {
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
     Material Mat_Body {
      1.0;1.0;1.0;1.0;;
      0.0;
      TextureFilename { "${textureName}"; }
     }
    }
    SkinWeights {
     "Bip01_Pelvis";
     3;
     0,1,2;
     1.0,1.0,1.0;
     1,0,0,0, 0,1,0,0, 0,0,1,0, 1,0,0,1;;
    }
   }
  }
 }
}
`;
    fs.writeFileSync(path.join(media, "models_X", "Skinned", "MaleBody.x"), bodyX("MaleBody", "body.png"));
    fs.writeFileSync(path.join(media, "textures", "Body", "body.png"), PNG_BYTES);
    if (withFemale) {
        fs.writeFileSync(path.join(media, "models_X", "Skinned", "FemaleBody.x"), bodyX("FemaleBody", "body.png"));
    }
    // Поза: Dummy01 → Bip01 → Bip01_Pelvis (поворот rotateZ) → Prop1/Prop2.
    const rad = (rotateZ * Math.PI) / 180;
    const half = rad / 2;
    const cos = Number(Math.cos(rad).toFixed(6));
    const sin = Number(Math.sin(rad).toFixed(6));
    // Кватернион (w, x, y, z) для поворота вокруг Z: (cos(θ/2), 0, 0, sin(θ/2)).
    const q = `${Number(Math.cos(half).toFixed(6))},0.0,0.0,${Number(Math.sin(half).toFixed(6))}`;
    // Для rotateZ = 90: q = (0.707107, 0, 0, 0.707107).
    // (Проверка формулы: quaternionToRowMatrix(q) даёт поворот (x,y) → (y,-x).)
    const poseX = `xof 0303txt 0032
Frame Dummy01 {
 FrameTransformMatrix {
  1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
 }
 Frame Bip01 {
  FrameTransformMatrix {
   1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
  }
  Frame Bip01_Pelvis {
   FrameTransformMatrix {
    ${cos},${sin},0,0, ${-sin},${cos},0,0, 0,0,1,0, 0,0,0,1;;
   }
   Frame Bip01_Prop1 {
    FrameTransformMatrix {
     1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
    }
   }
   Frame Bip01_Prop2 {
    FrameTransformMatrix {
     1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1;;
    }
   }
  }
 }
}
AnimTicksPerSecond {
 4800;
}
AnimationSet TestPose {
 Animation {
  { Bip01_Pelvis }
  AnimationKey R {
   0;
   1;
   0;4;${q};;
  }
  AnimationKey S {
   1;
   1;
   0;3;1.0,1.0,1.0;;
  }
  AnimationKey T {
   2;
   1;
   0;3;0.0,0.0,0.0;;
  }
 }
}
`;
    fs.writeFileSync(path.join(media, "anims_X", "Bob", `${poseName}.x`), poseX);
    return media;
}

test("quaternionToRowMatrix matches PZ .x FrameTransformMatrix and poseFrameMatrix = S*R*T", () => {
    // Dummy01 из Bob_IdleAimRifle: R = (0.707107, 0.707107, 0, 0) → Rx(-90°) в printed row-vector.
    const dummy = quaternionToRowMatrix([0.707107, 0.707107, 0, 0]);
    const expected = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
    for (let i = 0; i < 16; i += 1) assert.ok(Math.abs(dummy[i] - expected[i]) < 2e-6, `index ${i}`);

    const frame = poseFrameMatrix({
        R: [0.707107, 0.707107, 0, 0],
        S: [2, 3, 4],
        T: [5, 6, 7],
    });
    assert.deepEqual(frame.slice(12, 15), [5, 6, 7]);
    assert.ok(Math.abs(frame[0] - 2) < 2e-6);
    // S * R: строка 1 (Y) умножается на 3, строка 2 (Z) матрицы поворота — на 4.
    assert.ok(Math.abs(frame[6] - -3) < 2e-5);
    assert.ok(Math.abs(frame[9] - 4) < 2e-5);
    assert.equal(poseFrameMatrix(null), null);
});

test("character source skins a synthetic body, applies pose frame and attachments", (t) => {
    const media = makeFakeGame(t, { rotateZ: 90 });
    fs.writeFileSync(
        path.join(media, "scripts", "generated", "models_characters.txt"),
        `module Base\n{\n    model MaleBody\n    {\n        mesh = Skinned/MaleBody,\n        attachment Bip01_Prop1\n        {\n            offset = 0.0 1.0 0.0,\n            rotate = 0.0 0.0 0.0,\n            bone = Bip01_Prop1,\n        }\n        attachment Bip01_Prop2\n        {\n            offset = -0.0032 0.0 0.0,\n            rotate = 0.0 0.0 0.0,\n            bone = Bip01_Prop2,\n        }\n        attachment rifle_back\n        {\n            offset = 0.5 0.0 0.0,\n            rotate = 0.0 0.0 0.0,\n            bone = Bip01_Pelvis,\n        }\n        attachment rifle_back_bag\n        {\n            offset = 0.25 0.0 0.0,\n            rotate = 0.0 0.0 0.0,\n            bone = Bip01_Pelvis,\n        }\n    }\n}\n`,
    );
    const source = createCharacterSource({ gameMediaDir: media });
    const result = source.resolveCharacter({ sex: "M", pose: "Bob_Idle" });
    assert.equal(result.ok, true);
    assert.equal(result.sex, "M");
    assert.equal(result.model, "MaleBody");
    assert.equal(result.pose, "Bob_Idle");
    assert.equal(result.characterScale, 1.5);
    assert.equal(result.vertexCount, 3);
    assert.equal(result.triangleCount, 1);
    assert.equal(result.meshes.length, 1);
    const mesh = result.meshes[0];
    assert.deepEqual(Array.from(mesh.indices), [0, 1, 2]);
    assert.deepEqual(Array.from(mesh.uvs), [0, 0, 1, 0, 0, 1]);
    // matrixOffset сдвигает на +X, поза поворачивает на 90° вокруг Z.
    // quaternionToRowMatrix(q) для q=(cos45,0,0,sin45) даёт row-vector матрицу
    // [[0,-1,0],[1,0,0],[0,0,1]], т.е. (x,y) → (y,-x). Проверим итог:
    // (0,0,0) → (1,0,0) → (0,-1,0); (1,0,0) → (2,0,0) → (0,-2,0); (0,1,0) → (1,1,0) → (1,-1,0).
    const p = Array.from(mesh.positions);
    const approx = (actual, expected) => {
        for (let i = 0; i < 3; i += 1) assert.ok(Math.abs(actual[i] - expected[i]) < 2e-5, `${actual} vs ${expected}`);
    };
    approx(p.slice(0, 3), [0, -1, 0]);
    approx(p.slice(3, 6), [0, -2, 0]);
    approx(p.slice(6, 9), [1, -1, 0]);
    assert.ok(Math.abs(mesh.bounds.min[1] - -2) < 2e-5);
    assert.ok(Math.abs(mesh.bounds.max[0] - 1) < 2e-5);
    // Нормали (0,0,1) при повороте вокруг Z остаются (0,0,1).
    for (let i = 0; i < mesh.normals.length; i += 3) {
        assert.ok(Math.abs(mesh.normals[i + 2] - 1) < 1e-4);
    }
    assert.equal(result.texture.source, "game");
    assert.equal(result.texture.path, "textures/Body/body.png");
    assert.equal(result.texture.name, "body.png");
    assert.equal(result.bones.Bip01_Prop1.attachmentFound, true);
    // Prop1 offset (0,1,0) после поворота на 90° → (1,0,0).
    const p1 = result.bones.Bip01_Prop1.translation;
    assert.ok(Math.abs(p1[0] - 1) < 2e-5 && Math.abs(p1[1]) < 2e-5 && Math.abs(p1[2]) < 2e-5);
    // Prop2 offset (-0.0032,0,0) после поворота → (0, 0.0032, 0).
    assert.ok(Math.abs(result.bones.Bip01_Prop2.translation[1] - 0.0032) < 2e-5);
    assert.ok(Math.abs(result.bones.Bip01_Prop2.translation[0]) < 2e-5);
    // Back/holster-локации персонажа тоже отдаются в bones с мировой матрицей
    // attachmentMatrix * W_bone (кость локации — Bip01_Pelvis).
    assert.equal(result.attachments.rifle_back.bone, "Bip01_Pelvis");
    assert.equal(result.bones.rifle_back.attachmentFound, true);
    assert.equal(result.bones.rifle_back_bag.attachmentFound, true);
    // offset (0.5, 0, 0) повёрнут на 90° вокруг Z → (0, -0.5, 0).
    assert.ok(Math.abs(result.bones.rifle_back.translation[0]) < 2e-5);
    assert.ok(Math.abs(result.bones.rifle_back.translation[1] - -0.5) < 2e-5);
    assert.ok(Math.abs(result.bones.rifle_back_bag.translation[1] - -0.25) < 2e-5);
    assert.equal(result.warnings.length, 0);
});

test("character source validates sex/pose and reports missing files clearly", (t) => {
    const media = makeFakeGame(t);
    const source = createCharacterSource({ gameMediaDir: media });
    assert.throws(() => source.resolveCharacter({ sex: "X", pose: "Bob_Idle" }),
        (error) => error instanceof CharacterSourceError && error.status === 400 && error.code === "invalid_sex");
    assert.throws(() => source.resolveCharacter({ sex: "M", pose: "../evil" }),
        (error) => error instanceof CharacterSourceError && error.status === 400 && error.code === "invalid_pose");
    assert.throws(() => source.resolveCharacter({ sex: "M", pose: "NoSuchPose" }),
        (error) => error instanceof CharacterSourceError && error.status === 404 && error.code === "pose_not_found");
    assert.throws(() => source.resolveCharacter({ sex: "F", pose: "Bob_Idle" }),
        (error) => error instanceof CharacterSourceError && error.status === 404 && error.code === "body_not_found");

    const noGame = createCharacterSource({ gameMediaDir: null });
    assert.throws(() => noGame.resolveCharacter({ sex: "M", pose: "Bob_Idle" }),
        (error) => error instanceof CharacterSourceError && error.status === 404 && error.code === "game_not_found");

    // Поза без общих костей с телом отклоняется.
    const badPoseMedia = makeFakeGame(t, { poseName: "AlienPose" });
    const alienPose = fs.readFileSync(path.join(badPoseMedia, "anims_X", "Bob", "AlienPose.x"), "utf8")
        .replaceAll("Bip01_Pelvis", "Alien_Bone")
        .replace("{ Bip01_Pelvis }", "{ Alien_Bone }");
    fs.writeFileSync(path.join(badPoseMedia, "anims_X", "Bob", "AlienPose.x"), alienPose);
    const badSource = createCharacterSource({ gameMediaDir: badPoseMedia });
    assert.throws(() => badSource.resolveCharacter({ sex: "M", pose: "AlienPose" }),
        (error) => error instanceof CharacterSourceError && error.status === 422 && error.code === "pose_skeleton_mismatch");
});

test("character source applies game MaleBody/FemaleBody attachments and caches models", { skip: !pzMedia ? "Project Zomboid не найден" : false }, (t) => {
    const source = createCharacterSource({ gameMediaDir: pzMedia });
    const male = source.resolveCharacter({ sex: "M", pose: "Bob_IdleAimRifle" });
    assert.equal(male.ok, true);
    assert.equal(male.model, "MaleBody");
    assert.equal(male.pose, "Bob_IdleAimRifle");
    assert.equal(male.animation, "Bob_IdleAimRifle");
    // Развёрнутые буферы: 3 вершины на треугольник.
    assert.equal(male.vertexCount, 916 * 3);
    assert.equal(male.triangleCount, 916);
    assert.equal(male.meshes.length, 1);
    assert.equal(male.meshes[0].positions.length, male.meshes[0].normals.length);
    assert.equal(male.meshes[0].uvs.length, (male.meshes[0].positions.length / 3) * 2);
    assert.ok(Math.abs(male.bounds.min[1] - -0.004) < 0.02);
    assert.ok(Math.abs(male.bounds.max[1] - 0.95) < 0.02);
    assert.equal(male.texture.path, "textures/Body/MaleBody02a.png");
    assert.equal(male.bones.Bip01_Prop1.attachmentFound, true);
    assert.equal(male.bones.Bip01_Prop2.attachmentFound, true);
    assert.equal(male.bones.rifle_back.attachmentFound, true);
    assert.equal(male.bones.rifle_back_bag.attachmentFound, true);
    assert.equal(male.attachments.rifle_back.bone, "Bip01_BackPack");
    assert.ok(male.bones.rifle_back.translation.every(Number.isFinite));
    // MaleBody.Bip01_Prop2.offset = -0.0032: позиция отличается от «чистой» кости.
    assert.deepEqual(male.bones.Bip01_Prop2.attachment.offset, [-0.0032, -0, 0]);
    assert.ok(male.bones.Bip01_Prop1.translation.every(Number.isFinite));
    assert.ok(male.bones.Bip01_Prop2.translation.every(Number.isFinite));
    // В позе прицеливания Prop1 и Prop2 разнесены (правая/левая руки).
    const distance = Math.hypot(
        male.bones.Bip01_Prop1.translation[0] - male.bones.Bip01_Prop2.translation[0],
        male.bones.Bip01_Prop1.translation[1] - male.bones.Bip01_Prop2.translation[1],
        male.bones.Bip01_Prop1.translation[2] - male.bones.Bip01_Prop2.translation[2],
    );
    assert.ok(distance > 0.1 && distance < 0.4);
    assert.equal(male.warnings.length, 0);

    const cacheBefore = source.cacheSize;
    const maleAgain = source.resolveCharacter({ sex: "M", pose: "Bob_IdleAimRifle" });
    assert.equal(source.cacheSize, cacheBefore);
    assert.ok(Math.abs(maleAgain.bounds.max[1] - male.bounds.max[1]) < 1e-9);

    const female = source.resolveCharacter({ sex: "F", pose: "Bob_IdleAimHandgun" });
    assert.equal(female.model, "FemaleBody");
    assert.equal(female.vertexCount, 984 * 3);
    assert.equal(female.triangleCount, 984);
    assert.deepEqual(female.bones.Bip01_Prop2.attachment.offset, [0, 0, 0]);
    assert.equal(female.texture.path, "textures/Body/FemaleBody01.png");
    assert.ok(female.bones.Bip01_Prop1.translation.every(Number.isFinite));
    assert.ok(female.bones.Bip01_Prop2.translation.every(Number.isFinite));

    // Первый кадр AnimationSet совпадает с FrameTransformMatrix позы (проверка на реальном файле).
    const anim = parseXModel(fs.readFileSync(path.join(pzMedia, "anims_X", "Bob", "Bob_IdleAimRifle.x"), "utf8"));
    const set = Object.values(anim.animations)[0];
    let maxDiff = 0;
    let checked = 0;
    for (const [name, frame] of Object.entries(set.frames)) {
        const matrix = poseFrameMatrix(frame);
        const staticFrame = anim.framesByName[name];
        if (!matrix || !staticFrame) continue;
        for (let i = 0; i < 16; i += 1) {
            maxDiff = Math.max(maxDiff, Math.abs(matrix[i] - staticFrame.local[i]));
        }
        checked += 1;
    }
    assert.ok(checked >= 40);
    assert.ok(maxDiff < 1e-4, `maxDiff=${maxDiff}`);

    // Все стандартные позы v1 загружаются для M и F.
    for (const sex of ["M", "F"]) {
        for (const pose of ["Bob_Idle", "Bob_Idle2H_Heavy", "Bob_IdleAimRifle", "Bob_IdleAimHandgun", "Bob_IdleNoAimRifle"]) {
            const character = source.resolveCharacter({ sex, pose });
            assert.equal(character.pose, pose);
            assert.ok(character.vertexCount > 1000, `${sex}/${pose}`);
            assert.ok(character.bones.Bip01_Prop1.translation.every(Number.isFinite), `${sex}/${pose}`);
            assert.ok(character.bones.Bip01_Prop2.translation.every(Number.isFinite), `${sex}/${pose}`);
            assert.equal(character.meshes[0].indices.length, character.triangleCount * 3);
            assert.equal(character.texture !== null, true, `${sex}/${pose} texture`);
        }
    }
    assert.equal(CHARACTER_BODIES.M.model, "MaleBody");
    assert.equal(CHARACTER_BODIES.F.model, "FemaleBody");
});
