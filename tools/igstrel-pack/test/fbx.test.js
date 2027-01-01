import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FbxError, isBinaryFbx, parseFbx } from "../src/preview/fbx.js";
import { repoRoot, testDir } from "./helpers.js";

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

test("parseFbx pzAxes mirrors Z (Assimp MAKE_LEFT_HANDED) like Project Zomboid", () => {
    const buffer = fs.readFileSync(fixturePath);
    const fbx = parseFbx(buffer);
    const pz = parseFbx(buffer, { pzAxes: true });
    const fbxMesh = fbx.meshes[0];
    const pzMesh = pz.meshes[0];
    assert.equal(pzMesh.positions.length, fbxMesh.positions.length);

    // PZ-мир = мировой FBX с зеркалом Z: x и y не меняются, z отрицается.
    for (let i = 0; i < pzMesh.positions.length; i += 3) {
        approx(pzMesh.positions[i], fbxMesh.positions[i], 1e-4);
        approx(pzMesh.positions[i + 1], fbxMesh.positions[i + 1], 1e-4);
        approx(pzMesh.positions[i + 2], -fbxMesh.positions[i + 2], 1e-4);
    }
    for (let i = 0; i < pzMesh.normals.length; i += 3) {
        approx(pzMesh.normals[i], fbxMesh.normals[i], 1e-5);
        approx(pzMesh.normals[i + 1], fbxMesh.normals[i + 1], 1e-5);
        approx(pzMesh.normals[i + 2], -fbxMesh.normals[i + 2], 1e-5);
        const length = Math.hypot(pzMesh.normals[i], pzMesh.normals[i + 1], pzMesh.normals[i + 2]);
        approx(length, 1, 1e-3);
    }
    // Y и Z не обмениваются: bbox зеркалится только по Z.
    approx(pz.bounds.min[0], fbx.bounds.min[0], 1e-4);
    approx(pz.bounds.max[0], fbx.bounds.max[0], 1e-4);
    approx(pz.bounds.min[1], fbx.bounds.min[1], 1e-4);
    approx(pz.bounds.max[1], fbx.bounds.max[1], 1e-4);
    approx(pz.bounds.min[2], -fbx.bounds.max[2], 1e-4);
    approx(pz.bounds.max[2], -fbx.bounds.min[2], 1e-4);
    // Композиция W * MirrorZ: трансляция (tx, ty, tz) -> (tx, ty, -tz), z-ось -> -1.
    approx(pzMesh.transform[10], -1, 1e-5);
    approx(pzMesh.transform[12], 3.3523, 1e-3);
    approx(pzMesh.transform[13], 0, 1e-3);
    approx(pzMesh.transform[14], -0.174, 1e-3);
});

const baseRifleFbxPath = path.join(
    repoRoot,
    "Contents",
    "mods",
    "NizshiyIgstrel",
    "common",
    "media",
    "models_X",
    "NizshiyIgstrel",
    "igstrel_base_rifle_v0_8.fbx",
);

test("parseFbx pzAxes matches Project Zomboid Assimp world for base rifle FBX (barrel along -Z)", {
    skip: !fs.existsSync(baseRifleFbxPath) ? "нет igstrel_base_rifle_v0_8.fbx" : false,
}, () => {
    const buffer = fs.readFileSync(baseRifleFbxPath);
    const model = parseFbx(buffer, { pzAxes: true });
    const { min, max } = model.bounds;
    // Эталон — Assimp с флагами FileTask_LoadMesh.loadFBX (MAKE_LEFT_HANDED и др.):
    // bbox x[-0.3344, 1.1909] y[-3.3265, 5.3993] z[-39.9795, 14.6129].
    approx(min[0], -0.3344, 0.02);
    approx(max[0], 1.1909, 0.02);
    approx(min[1], -3.3265, 0.02);
    approx(max[1], 5.3993, 0.02);
    approx(min[2], -39.9795, 0.02);
    approx(max[2], 14.6129, 0.02);
    // Длинная ось (ствол) — вдоль −Z, а не +Y: иначе в игре расхождение 90°.
    const extents = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    assert.equal(extents.indexOf(Math.max(...extents)), 2);
    assert.ok(Math.abs(min[2]) > Math.abs(max[2]));

    // Без pzAxes (сырой мировой FBX) Z зеркалится обратно: z[-14.6129, 39.9795].
    const raw = parseFbx(buffer);
    approx(raw.bounds.min[2], -14.6129, 0.02);
    approx(raw.bounds.max[2], 39.9795, 0.02);
});

/**
 * Минимальный бинарный FBX 7.4 для теста: один Geometry (4 вершины, 2 треугольника)
 * с опциональным Deformer, привязанным к геометрии. Формат узлов — как у FBX 7.4.
 */
function buildTinyBinaryFbx({ withDeformer = false } = {}) {
    const enc = (text) => Buffer.from(text, "latin1");
    const prop = (type, build) => {
        const body = build();
        return Buffer.concat([enc(type), body]);
    };
    const propI32 = (value) => prop("I", () => { const b = Buffer.alloc(4); b.writeInt32LE(value); return b; });
    const propI64 = (value) => prop("L", () => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(value)); return b; });
    const propStr = (text) => prop("S", () => { const bytes = Buffer.from(text, "utf8"); const len = Buffer.alloc(4); len.writeUInt32LE(bytes.length); return Buffer.concat([len, bytes]); });
    const propF32Array = (values) => prop("f", () => {
        const data = Buffer.alloc(values.length * 4);
        values.forEach((value, index) => data.writeFloatLE(value, index * 4));
        const head = Buffer.alloc(12);
        head.writeUInt32LE(values.length, 0);
        head.writeUInt32LE(0, 4);
        head.writeUInt32LE(data.length, 8);
        return Buffer.concat([head, data]);
    });
    const propI32Array = (values) => prop("i", () => {
        const data = Buffer.alloc(values.length * 4);
        values.forEach((value, index) => data.writeInt32LE(value, index * 4));
        const head = Buffer.alloc(12);
        head.writeUInt32LE(values.length, 0);
        head.writeUInt32LE(0, 4);
        head.writeUInt32LE(data.length, 8);
        return Buffer.concat([head, data]);
    });
    // endOffset в FBX — абсолютный (от начала файла), поэтому узлы собираются с учётом базы.
    const buildNode = (spec, baseOffset) => {
        const propsBuf = Buffer.concat(spec.properties ?? []);
        const nameBytes = enc(spec.name);
        const headerAndProps = 13 + nameBytes.length + propsBuf.length;
        let cursor = baseOffset + headerAndProps;
        const childBuffers = [];
        for (const child of spec.children ?? []) {
            const buffer = buildNode(child, cursor);
            childBuffers.push(buffer);
            cursor += buffer.length;
        }
        const terminator = childBuffers.length > 0 ? Buffer.alloc(13) : Buffer.alloc(0);
        const endOffset = cursor + terminator.length;
        const header = Buffer.alloc(13);
        header.writeUInt32LE(endOffset, 0);
        header.writeUInt32LE((spec.properties ?? []).length, 4);
        header.writeUInt32LE(propsBuf.length, 8);
        header.writeUInt8(nameBytes.length, 12);
        return Buffer.concat([header, nameBytes, propsBuf, ...childBuffers, terminator]);
    };

    const vertices = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
    // Два квада (4 угла каждый): FBX закрывает полигон отрицательным ~index.
    const pvi = [0, 1, 2, -4, 0, 2, 3, -4];
    const normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    const uv = [0, 0, 1, 0, 1, 1, 0, 1];
    const objectsChildren = [
        {
            name: "Geometry",
            properties: [propI64(100), propStr("Tiny\u0000\u0001Geometry"), propStr("Mesh")],
            children: [
                { name: "Vertices", properties: [propF32Array(vertices)] },
                { name: "PolygonVertexIndex", properties: [propI32Array(pvi)] },
                {
                    name: "LayerElementNormal",
                    properties: [propI32(0)],
                    children: [
                        { name: "MappingInformationType", properties: [propStr("ByVertice")] },
                        { name: "ReferenceInformationType", properties: [propStr("Direct")] },
                        { name: "Normals", properties: [propF32Array(normals)] },
                    ],
                },
                {
                    name: "LayerElementUV",
                    properties: [propI32(0)],
                    children: [
                        { name: "MappingInformationType", properties: [propStr("ByVertice")] },
                        { name: "ReferenceInformationType", properties: [propStr("Direct")] },
                        { name: "UV", properties: [propF32Array(uv)] },
                    ],
                },
            ],
        },
        {
            name: "Model",
            properties: [propI64(200), propStr("Tiny\u0000\u0001Mesh"), propStr("Mesh")],
        },
    ];
    const connectionsChildren = [
        { name: "C", properties: [propStr("OO"), propI64(100), propI64(200)] },
    ];
    if (withDeformer) {
        objectsChildren.push({
            name: "Deformer",
            properties: [propI64(300), propStr("Skin"), propStr("Skin")],
        });
        // OO-связь Deformer -> Geometry: геометрия скиннирована.
        connectionsChildren.push({
            name: "C",
            properties: [propStr("OO"), propI64(300), propI64(100)],
        });
    }
    const header = Buffer.alloc(27);
    enc("Kaydara FBX Binary  \u0000\u001a\u0000").copy(header, 0);
    header.writeUInt32LE(7400, 23);
    const objectsBuf = buildNode({ name: "Objects", children: objectsChildren }, 27);
    const connectionsBase = 27 + objectsBuf.length;
    const connectionsBuf = buildNode({ name: "Connections", children: connectionsChildren }, connectionsBase);
    return Buffer.concat([header, objectsBuf, connectionsBuf, Buffer.alloc(13)]);
}

test("parseFbx flags skinned geometry (Deformer on Geometry) with a clear warning", () => {
    const plain = parseFbx(buildTinyBinaryFbx());
    assert.equal(plain.meshes.length, 1);
    assert.deepEqual(plain.warnings, []);
    assert.equal(plain.meshes[0].triangleCount, 4);

    const skinned = parseFbx(buildTinyBinaryFbx({ withDeformer: true }));
    assert.equal(skinned.meshes.length, 1);
    assert.equal(skinned.warnings.length, 1);
    assert.match(skinned.warnings[0], /скиннированный FBX/);
    assert.match(skinned.warnings[0], /bind-позе/);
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
