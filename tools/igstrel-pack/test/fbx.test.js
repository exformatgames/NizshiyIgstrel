import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FbxError, isBinaryFbx, parseFbx } from "../src/preview/fbx.js";
import { testDir } from "./helpers.js";

const fixturePath = path.join(testDir, "fixtures", "models", "igstrel_base_rifle.fbx");

function approx(actual, expected, tolerance = 1e-3) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} не близко к ${expected} (допуск ${tolerance})`);
}

test("parseFbx parses binary FBX 7.4 fixture into render-ready mesh", () => {
    const buffer = fs.readFileSync(fixturePath);
    assert.equal(isBinaryFbx(buffer), true);
    assert.equal(isBinaryFbx(Buffer.from("xof 0303txt 0032")), false);
    const model = parseFbx(buffer);
    assert.equal(model.version, 7400);
    assert.equal(model.meshes.length, 1);
    assert.equal(model.warnings.length, 1);
    assert.match(model.warnings[0], /Body3/);

    const mesh = model.meshes[0];
    assert.equal(mesh.name, "Body1");
    assert.equal(mesh.geometryName, "Body1");
    assert.equal(mesh.materialName, "Steel - Satin");
    assert.equal(mesh.texture, "igstrel_rifle_base.png");
    assert.equal(mesh.sourceVertexCount, 77);
    assert.equal(mesh.polygonCount, 154);
    assert.equal(mesh.triangleCount, 154);
    assert.equal(mesh.positions.length, 154 * 3 * 3);
    assert.equal(mesh.normals.length, 154 * 3 * 3);
    assert.equal(mesh.uvs.length, 154 * 3 * 2);
    assert.equal(mesh.indices.length, 154 * 3);
    assert.deepEqual(Array.from(mesh.indices.slice(0, 6)), [0, 1, 2, 3, 4, 5]);
    assert.equal(mesh.groups.length, 1);
    assert.deepEqual(mesh.groups[0], {
        materialSlot: 0,
        materialName: "Steel - Satin",
        texture: "igstrel_rifle_base.png",
        start: 0,
        count: 462,
    });

    // Model-иерархия: Body1 (scale 10) под Null-родителем (scale 0.1) => масштаб 1,
    // трансляция Body1 (33.5234, ~0, 1.7395) * 0.1 = (3.3523, 0, 0.174).
    approx(mesh.transform[0], 1, 1e-5);
    approx(mesh.transform[5], 1, 1e-5);
    approx(mesh.transform[10], 1, 1e-5);
    approx(mesh.transform[12], 3.3523, 1e-3);
    approx(mesh.transform[13], 0, 1e-3);
    approx(mesh.transform[14], 0.174, 1e-3);

    approx(mesh.bounds.min[0], -66.015, 0.02);
    approx(mesh.bounds.max[0], 44.032, 0.02);
    approx(mesh.bounds.min[1], -3.024, 0.02);
    approx(mesh.bounds.max[1], 3.763, 0.02);
    approx(mesh.bounds.min[2], 38.829, 0.02);
    approx(mesh.bounds.max[2], 56.692, 0.02);
    assert.deepEqual(model.bounds, mesh.bounds);

    for (let i = 0; i < mesh.normals.length; i += 3) {
        const length = Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]);
        approx(length, 1, 1e-3);
    }
    for (let i = 0; i < mesh.uvs.length; i += 2) {
        assert.ok(Number.isFinite(mesh.uvs[i]) && Number.isFinite(mesh.uvs[i + 1]));
    }
    assert.ok(mesh.uvs.some((value) => value !== 0));
});

test("parseFbx pzAxes swaps Y/Z to match Project Zomboid model coordinates", () => {
    const buffer = fs.readFileSync(fixturePath);
    const fbx = parseFbx(buffer);
    const pz = parseFbx(buffer, { pzAxes: true });
    const fbxMesh = fbx.meshes[0];
    const pzMesh = pz.meshes[0];
    assert.equal(pzMesh.positions.length, fbxMesh.positions.length);

    for (let axis = 0; axis < 3; axis += 1) {
        assert.equal(pz.bounds.min[axis], axis === 0 ? fbx.bounds.min[0] : fbx.bounds.min[axis === 1 ? 2 : 1]);
        assert.equal(pz.bounds.max[axis], axis === 0 ? fbx.bounds.max[0] : fbx.bounds.max[axis === 1 ? 2 : 1]);
    }
    // Композиция W * Swap: трансляция (tx, ty, tz) -> (tx, tz, ty).
    approx(pzMesh.transform[12], 3.3523, 1e-3);
    approx(pzMesh.transform[13], 0.174, 1e-3);
    approx(pzMesh.transform[14], 0, 1e-3);

    // Нормали после обмена осей остаются единичными.
    for (let i = 0; i < pzMesh.normals.length; i += 3) {
        const length = Math.hypot(pzMesh.normals[i], pzMesh.normals[i + 1], pzMesh.normals[i + 2]);
        approx(length, 1, 1e-3);
    }
});

test("parseFbx rejects non-binary, ASCII and truncated FBX", () => {
    assert.throws(() => parseFbx(Buffer.from("not an fbx file")), FbxError);
    assert.throws(
        () => parseFbx(Buffer.from("; FBX 7.4.0 project file\nFBXHeaderExtension: {\n")),
        /только бинарный FBX/,
    );
    const buffer = Buffer.from(fs.readFileSync(fixturePath));
    assert.throws(() => parseFbx(buffer.subarray(0, 40)), FbxError);
    const oldVersion = Buffer.from(buffer);
    oldVersion.writeUInt32LE(6100, 23);
    assert.throws(() => parseFbx(oldVersion), /версия FBX 6100/);
});
