import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { expandXMesh, meshBounds, parseXModel } from "../src/preview/x-model.js";

const SYNTHETIC_X = `xof 0303txt 0032
// Небольшая синтетическая модель: Frame-иерархия, Mesh с нормалями/UV/материалом,
// SkinWeights внутри Mesh, AnimTicksPerSecond и AnimationSet.
template Mesh {
 <3d82ab44-62da-11cf-ab39-0020af71e433>
 DWORD nVertices;
 array Vector vertices[nVertices];
 DWORD nFaces;
 array MeshFace faces[nFaces];
 [...]
}

Material Mat_Body {
 1.000000;1.000000;1.000000;1.000000;;
 10.000000;
 0.000000;0.000000;0.000000;;
 0.000000;0.000000;0.000000;;

 TextureFilename {
  "body.png";
 }
}

Frame Root {
 FrameTransformMatrix {
  1.000000,0.000000,0.000000,0.000000,0.000000,1.000000,0.000000,0.000000,0.000000,0.000000,1.000000,0.000000,10.000000,20.000000,30.000000,1.000000;;
 }

 Frame Child {
  FrameTransformMatrix {
   1.000000,0.000000,0.000000,0.000000,0.000000,1.000000,0.000000,0.000000,0.000000,0.000000,1.000000,0.000000,0.000000,0.000000,0.000000,1.000000;;
  }

  Mesh ChildMesh {
   4;
   0.000000;0.000000;0.000000;,
   1.000000;0.000000;0.000000;,
   1.000000;1.000000;0.000000;,
   0.000000;1.000000;0.000000;;
   2;
   3;0,1,2;,
   3;0,2,3;;

   MeshNormals {
    2;
    0.000000;0.000000;1.000000;,
    0.000000;0.000000;1.000000;;
    2;
    3;0,0,0;,
    3;1,1,1;;
   }

   MeshTextureCoords {
    4;
    0.000000;0.000000;,
    1.000000;0.000000;,
    1.000000;1.000000;,
    0.000000;1.000000;;
   }

   MeshMaterialList {
    1;
    2;
    0,
    0;
    { Mat_Body }
   }

   SkinWeights {
    "BoneA";
    2;
    0,
    2;
    1.000000,
    0.500000;
    1.000000,0.000000,0.000000,0.000000,0.000000,1.000000,0.000000,0.000000,0.000000,0.000000,1.000000,0.000000,5.000000,6.000000,7.000000,1.000000;;
   }
  }
 }
}

AnimTicksPerSecond {
 4800;
}

AnimationSet TestSet {
 Animation {

  { Child }

  AnimationKey R {
   0;
   2;
   0;4;0.707107,0.000000,0.000000,0.707107;;,
   3200;4;0.000000,0.000000,0.000000,1.000000;;;
  }

  AnimationKey S {
   1;
   2;
   0;3;1.000000,1.000000,1.000000;;,
   3200;3;1.000000,1.000000,1.000000;;;
  }

  AnimationKey T {
   2;
   2;
   0;3;1.000000,2.000000,3.000000;;,
   3200;3;4.000000,5.000000,6.000000;;;
  }
 }
}
`;

const PZ_CANDIDATES = [
    process.env.IGSTREL_PZ_MEDIA,
    "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media",
    "C:/Program Files/Steam/steamapps/common/ProjectZomboid/media",
    "D:/Steam/steamapps/common/ProjectZomboid/media",
].filter(Boolean);

const pzMedia = PZ_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "models_X", "weapons", "firearm", "M16_Rifle.x")));

test("parseXModel parses frames, mesh, normals, UV, material and skin weights", () => {
    const model = parseXModel(SYNTHETIC_X);
    assert.deepEqual(model.frames.map((frame) => frame.name), ["Root", "Child"]);
    assert.equal(model.frames[0].parent, null);
    assert.equal(model.frames[1].parent, "Root");
    assert.deepEqual(model.frames[0].children, ["Child"]);
    assert.deepEqual(model.frames[0].local.slice(12, 15), [10, 20, 30]);
    assert.equal(model.framesByName.Child, model.frames[1]);

    assert.equal(model.meshes.length, 1);
    const mesh = model.meshes[0];
    assert.equal(mesh.name, "ChildMesh");
    assert.equal(mesh.frameName, "Child");
    assert.equal(mesh.vertices.length, 12);
    assert.deepEqual(mesh.faces, [[0, 1, 2], [0, 2, 3]]);
    assert.equal(mesh.normals.normals.length, 6);
    assert.deepEqual(mesh.normals.faceNormals, [[0, 0, 0], [1, 1, 1]]);
    assert.equal(mesh.uvs.length, 8);
    assert.deepEqual(mesh.uvs, [0, 0, 1, 0, 1, 1, 0, 1]);
    assert.deepEqual(mesh.materialNames, ["Mat_Body"]);
    assert.equal(mesh.texture, "body.png");
    assert.deepEqual(mesh.skinWeightIndexes, [0]);
    assert.equal(model.materials.Mat_Body.texture, "body.png");

    assert.equal(model.skinWeights.length, 1);
    const skin = model.skinWeights[0];
    assert.equal(skin.bone, "BoneA");
    assert.deepEqual(skin.vertexIndices, [0, 2]);
    assert.deepEqual(skin.weights, [1, 0.5]);
    assert.equal(skin.matrixOffset.length, 16);
    assert.deepEqual(skin.matrixOffset.slice(12, 15), [5, 6, 7]);
    assert.equal(skin.frameName, "Child");
    assert.equal(skin.meshName, "ChildMesh");

    assert.equal(model.animTicksPerSecond, 4800);
    assert.deepEqual(Object.keys(model.animations), ["TestSet"]);
    const anim = model.animations.TestSet.frames.Child;
    assert.deepEqual(anim.R.map((value) => Number(value.toFixed(6))), [0.707107, 0, 0, 0.707107]);
    assert.deepEqual(anim.S, [1, 1, 1]);
    assert.deepEqual(anim.T, [1, 2, 3]);
    assert.equal(anim.keyCount, 2);
});

test("expandXMesh expands per-corner normals/UV and triangulates polygons", () => {
    const model = parseXModel(SYNTHETIC_X);
    const expanded = expandXMesh(model.meshes[0]);
    assert.equal(expanded.positions.length, 6 * 3);
    assert.deepEqual(Array.from(expanded.indices), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(Array.from(expanded.normals), [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    assert.deepEqual(Array.from(expanded.uvs), [
        0, 0, 1, 0, 1, 1,
        0, 0, 1, 1, 0, 1,
    ]);
    assert.deepEqual(Array.from(expanded.positions.slice(9, 12)), [0, 0, 0]);
});

test("expandXMesh triangulates a quad and computes normals when MeshNormals is absent", () => {
    const model = parseXModel(`xof 0303txt 0032
Frame Quad {
 Mesh QuadMesh {
  4;
  0;0;0;, 1;0;0;, 1;1;0;, 0;1;0;;
  1;
  4;0,1,2,3;;
 }
}`);
    const mesh = model.meshes[0];
    assert.deepEqual(mesh.normals, null);
    assert.equal(mesh.uvs, null);
    const expanded = expandXMesh(mesh);
    assert.equal(expanded.positions.length / 3, 4);
    assert.deepEqual(Array.from(expanded.indices), [0, 1, 2, 0, 2, 3]);
    assert.equal(expanded.uvs, null);
    assert.equal(expanded.normals.length, 4 * 3);
    for (let i = 0; i < expanded.normals.length; i += 3) {
        const len = Math.hypot(expanded.normals[i], expanded.normals[i + 1], expanded.normals[i + 2]);
        assert.ok(Math.abs(len - 1) < 1e-6);
    }
    assert.deepEqual(meshBounds(mesh), { min: [0, 0, 0], max: [1, 1, 0] });
});

test("parseXModel rejects non-.x input with a clear error", () => {
    assert.throws(() => parseXModel("Kaydara FBX Binary  \u0000\u001a\u0000"), /FBX/);
    assert.throws(() => parseXModel("not a model"), /xof/);
    assert.throws(() => parseXModel("xof 0303txt 0032\nFrame Broken { Mesh M { 1; 0;0;0;; \n}"), /Неожиданные данные|Ожидалось/);
});

test("parseXModel parses PZ M16_Rifle.x, MaleBody.x and Bob_IdleAimRifle.x", { skip: !pzMedia ? "Project Zomboid не найден" : false }, () => {
    const m16 = parseXModel(fs.readFileSync(path.join(pzMedia, "models_X", "weapons", "firearm", "M16_Rifle.x"), "utf8"));
    assert.equal(m16.meshes.length, 1);
    const mesh = m16.meshes[0];
    assert.equal(mesh.name, "M16_Rifle");
    assert.equal(mesh.vertices.length / 3, 1495);
    assert.equal(mesh.faces.length, 1056);
    assert.equal(mesh.normals.normals.length / 3, 1495);
    assert.equal(mesh.normals.faceNormals.length, 1056);
    assert.equal(mesh.uvs.length / 2, 1495);
    assert.deepEqual(mesh.materialNames, ["Mat_M16_Rifle"]);
    assert.equal(mesh.texture, "M16_Rifle.png");
    const bounds = meshBounds(mesh);
    assert.ok(Math.abs(bounds.min[1] - -0.146188) < 1e-4);
    assert.ok(Math.abs(bounds.max[1] - 0.399733) < 1e-4);
    const expanded = expandXMesh(mesh);
    assert.equal(expanded.positions.length / 3, 1056 * 3);
    assert.equal(expanded.indices.length, 1056 * 3);
    for (let i = 0; i < expanded.normals.length; i += 3) {
        const len = Math.hypot(expanded.normals[i], expanded.normals[i + 1], expanded.normals[i + 2]);
        assert.ok(Math.abs(len - 1) < 1e-3);
    }

    const body = parseXModel(fs.readFileSync(path.join(pzMedia, "models_X", "Skinned", "MaleBody.x"), "utf8"));
    assert.equal(body.frames.length, 36);
    assert.equal(body.meshes.length, 1);
    const bodyMesh = body.meshes[0];
    assert.equal(bodyMesh.vertices.length / 3, 617);
    assert.equal(bodyMesh.faces.length, 916);
    assert.equal(body.skinWeights.length, 28);
    assert.equal(bodyMesh.skinWeightIndexes.length, 28);
    assert.equal(body.framesByName.Bip01_Prop1.parent, "Bip01");
    assert.equal(body.framesByName.Bip01_Prop2.parent, "Bip01");
    assert.equal(bodyMesh.texture, "MaleBody02a.png");
    for (const skin of body.skinWeights) {
        assert.equal(skin.vertexIndices.length, skin.weights.length);
        assert.equal(skin.matrixOffset.length, 16);
    }

    const anim = parseXModel(fs.readFileSync(path.join(pzMedia, "anims_X", "Bob", "Bob_IdleAimRifle.x"), "utf8"));
    assert.equal(anim.animTicksPerSecond, 4800);
    assert.ok(anim.animations.Bob_IdleAimRifle);
    assert.equal(Object.keys(anim.animations.Bob_IdleAimRifle.frames).length, 45);
    const bip01 = anim.animations.Bob_IdleAimRifle.frames.Bip01;
    assert.equal(bip01.R.length, 4);
    assert.deepEqual(bip01.S, [1, 1, 1]);
    assert.equal(bip01.T.length, 3);
    assert.ok(Math.abs(bip01.R[0] - -0.301121) < 1e-5);
});
