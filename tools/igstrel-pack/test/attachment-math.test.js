import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import * as THREE from "../src/ui/public/vendor/three.module.js";
import { repoRoot } from "./helpers.js";
import {
    attachmentMatrixRow,
    composeAttachmentChain,
    findAttachment,
    getAttachmentMatrixRow,
    identity4,
    modelAttachmentsFromScript,
    mulMat4,
    resolveAttachmentMatrix,
    rotationXRow,
    rotationXYZRow,
    rotationYRow,
    rotationZRow,
    scalingMatrix,
    transformPoint,
    translationMatrix,
    transposeMat4,
} from "../src/preview/attachment-math.js";

function approx(actual, expected, tolerance = 1e-4, label = "") {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `${label ? `${label}: ` : ""}${actual} не близко к ${expected} (допуск ${tolerance})`,
    );
}

function assertVec(actual, expected, tolerance = 1e-4) {
    assert.equal(actual.length, expected.length);
    for (let i = 0; i < expected.length; i += 1) {
        approx(actual[i], expected[i], tolerance, `[${i}]`);
    }
}

function assertMatrix(actual, expected, tolerance = 1e-4) {
    assert.equal(actual.length, 16);
    assert.equal(expected.length, 16);
    for (let i = 0; i < 16; i += 1) {
        approx(actual[i], expected[i], tolerance, `m[${i}]`);
    }
}

const PZ_CANDIDATES = [
    process.env.IGSTREL_PZ_MEDIA,
    "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media",
    "C:/Program Files/Steam/steamapps/common/ProjectZomboid/media",
    "D:/Steam/steamapps/common/ProjectZomboid/media",
].filter(Boolean);

const pzMedia = PZ_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "scripts", "generated", "models_characters.txt")));

const packModelsScriptPath = path.join(
    repoRoot,
    "Contents",
    "mods",
    "NizshiyIgstrel",
    "42.23",
    "media",
    "scripts",
    "igstrel_models.txt",
);

test("attachmentMatrixRow repeats PZ makeAttachmentTransform (Probe6 reference)", () => {
    const attachment = { offset: [1, 3, 3], rotate: [90, 0, 0], scale: 2 };
    const matrix = attachmentMatrixRow(attachment);
    assertMatrix(matrix, [
        2, 0, 0, 0,
        0, 0, 2, 0,
        0, -2, 0, 0,
        1, 3, 3, 1,
    ]);
    assertVec(transformPoint(matrix, 0, 0, 0), [1, 3, 3]);
    assertVec(transformPoint(matrix, 0, 1, 0), [1, 3, 5]);
    assertVec(transformPoint(matrix, 1, 0, 0), [3, 3, 3]);
    assertVec(transformPoint(matrix, 0, 0, 1), [1, 1, 3]);

    // getAttachmentMatrix (ModelInstance.java): только translation + rotateXYZ, без scale.
    const noScale = getAttachmentMatrixRow(attachment);
    assertMatrix(noScale, [
        1, 0, 0, 0,
        0, 0, 1, 0,
        0, -1, 0, 0,
        1, 3, 3, 1,
    ]);
    assertVec(transformPoint(noScale, 0, 1, 0), [1, 3, 4]);

    // Пустая/отсутствующая спека — единичная матрица.
    assert.deepEqual(attachmentMatrixRow(null), identity4());
    assert.deepEqual(attachmentMatrixRow(undefined), identity4());
    assert.deepEqual(attachmentMatrixRow({}), identity4());
    assert.deepEqual(transposeMat4(transposeMat4(matrix)), matrix);
});

test("row-vector rotations and JOML rotateXYZ order (Rz*Ry*Rx)", () => {
    const rx = rotationXRow(90);
    assertVec(transformPoint(rx, 0, 1, 0), [0, 0, 1]);
    assertVec(transformPoint(rx, 0, 0, 1), [0, -1, 0]);

    const ry = rotationYRow(90);
    assertVec(transformPoint(ry, 1, 0, 0), [0, 0, -1]);
    assertVec(transformPoint(ry, 0, 0, 1), [1, 0, 0]);

    const rz = rotationZRow(90);
    assertVec(transformPoint(rz, 1, 0, 0), [0, 1, 0]);
    assertVec(transformPoint(rz, 0, 1, 0), [-1, 0, 0]);

    // rotateXYZ(90, 45, 30): строки матрицы из Probe (JOML printed).
    const xyz = rotationXYZRow(90, 45, 30);
    assertMatrix(xyz, [
        0.6124, 0.6124, 0.5, 0,
        -0.3536, -0.3536, 0.8660, 0,
        0.7071, -0.7071, 0, 0,
        0, 0, 0, 1,
    ], 1e-4);
    assertMatrix(xyz, mulMat4(mulMat4(rotationZRow(30), rotationYRow(45)), rotationXRow(90)), 1e-12);
    // Порядок FBX (Rx*Ry*Rz) даёт другую матрицу — его здесь использовать нельзя.
    const fbxOrder = mulMat4(mulMat4(rotationXRow(90), rotationYRow(45)), rotationZRow(30));
    assert.ok(Math.abs(xyz[1] - fbxOrder[1]) > 0.1);
    assertMatrix(rotationXYZRow([90, 45, 30]), xyz, 0);
});

test("Prop1 attachments: rotation 90 0 0 and 90 -90 180", () => {
    const prop1 = attachmentMatrixRow({ rotate: [90, 0, 0] });
    assertMatrix(prop1, [
        1, 0, 0, 0,
        0, 0, 1, 0,
        0, -1, 0, 0,
        0, 0, 0, 1,
    ]);
    assertVec(transformPoint(prop1, 0, 1, 0), [0, 0, 1]);
    assertVec(transformPoint(prop1, 0, 0, 1), [0, -1, 0]);

    const prop1Hip = attachmentMatrixRow({ offset: [0.005, 0.01, 0], rotate: [90, -90, 180] });
    assertMatrix(prop1Hip, [
        0, 1, 0, 0,
        0, 0, -1, 0,
        -1, 0, 0, 0,
        0.005, 0.01, 0, 1,
    ]);
    assertVec(transformPoint(prop1Hip, 1, 0, 0), [0.005, 1.01, 0]);
    assertVec(transformPoint(prop1Hip, 0, 1, 0), [0.005, 0.01, -1]);
    assertVec(transformPoint(prop1Hip, 0, 0, 1), [-0.995, 0.01, 0]);
});

/** Достаёт offset/rotate attachment'а из сырого текста скрипта (независимо от парсера). */
function rawAttachmentVectors(source, modelName, attachmentName) {
    const modelMatch = new RegExp(`\\bmodel\\s+${modelName}\\s*\\{`).exec(source);
    if (!modelMatch) return null;
    const blockBody = (text, fromIndex) => {
        const open = text.indexOf("{", fromIndex);
        let depth = 0;
        for (let i = open; i < text.length; i += 1) {
            if (text[i] === "{") depth += 1;
            else if (text[i] === "}") {
                depth -= 1;
                if (depth === 0) return text.slice(open + 1, i);
            }
        }
        return null;
    };
    const modelBody = blockBody(source, modelMatch.index);
    if (modelBody === null) return null;
    const attMatch = new RegExp(`\\battachment\\s+${attachmentName}\\s*\\{`).exec(modelBody);
    if (!attMatch) return null;
    const attBody = blockBody(modelBody, attMatch.index);
    if (attBody === null) return null;
    const readVec = (key) => {
        const match = new RegExp(`\\b${key}\\s*=\\s*([-+0-9.eE]+)\\s+([-+0-9.eE]+)\\s+([-+0-9.eE]+)`).exec(attBody);
        return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
    };
    return { offset: readVec("offset"), rotate: readVec("rotate") };
}

test("pack model script attachments (IgstrelBase_IgstrelMk2 / IgstrelBase_Igstrel)", () => {
    const source = fs.readFileSync(packModelsScriptPath, "utf8");

    // Значения в igstrel_models.txt могут правиться в редакторе, поэтому тест
    // сверяет парсер с сырым текстом скрипта, а не с зашитыми числами.
    for (const modelName of ["IgstrelBase_IgstrelMk2", "IgstrelBase_Igstrel"]) {
        const attachments = modelAttachmentsFromScript(source, modelName);
        assert.ok(attachments, modelName);
        for (const [attName, spec] of Object.entries(attachments)) {
            const raw = rawAttachmentVectors(source, modelName, attName);
            assert.ok(raw, `${modelName}.${attName}`);
            for (const key of ["offset", "rotate"]) {
                if (raw[key] === null) {
                    assert.equal(spec[key], undefined, `${modelName}.${attName}.${key}`);
                } else {
                    assertVec(spec[key], raw[key], 1e-6);
                }
            }
            const matrix = attachmentMatrixRow(spec);
            assert.ok(matrix.every(Number.isFinite), `${modelName}.${attName} matrix`);
            const origin = transformPoint(matrix, 0, 0, 0);
            assertVec(origin, spec.offset ?? [0, 0, 0], 1e-6);
        }
    }

    // Attachment'ы пистолета и винтовки в базе: muzzle + Bip01_Prop1 (для руки).
    for (const modelName of ["IgstrelBase_IgstrelMk2", "IgstrelBase_Igstrel"]) {
        const attachments = modelAttachmentsFromScript(source, modelName);
        assert.ok(attachments && typeof attachments === "object");
        assert.ok(Object.keys(attachments).length > 0, modelName);
    }

    // Точная матрица attachment'а проверена на эталоне Prop1 (rotate 90 0 0).
    assertMatrix(attachmentMatrixRow({ rotate: [90, 0, 0] }), rotationXRow(90), 1e-9);

    assert.equal(modelAttachmentsFromScript(source, "NoSuchModel"), null);
    assert.equal(modelAttachmentsFromScript(source, ""), null);
});

test("game scripts: MaleBody/FemaleBody Bip01_Prop2 and AssaultRifle attachments", { skip: !pzMedia ? "Project Zomboid не найден" : false }, () => {
    const characters = fs.readFileSync(path.join(pzMedia, "scripts", "generated", "models_characters.txt"), "utf8");
    const male = modelAttachmentsFromScript(characters, "MaleBody");
    const female = modelAttachmentsFromScript(characters, "FemaleBody");
    assert.ok(male && female);

    assertVec(male.Bip01_Prop2.offset, [-0.0032, 0, 0], 1e-6);
    assertVec(male.Bip01_Prop2.rotate, [0, 0, 0], 1e-6);
    assert.equal(male.Bip01_Prop2.bone, "Bip01_Prop2");
    assertVec(male.Bip01_Prop1.offset, [0, 0, 0], 1e-6);
    assertVec(female.Bip01_Prop2.offset, [0, 0, 0], 1e-6);
    assertVec(female.Bip01_Prop1.offset, [0, 0, 0], 1e-6);
    assertMatrix(attachmentMatrixRow(male.Bip01_Prop2), [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        -0.0032, 0, 0, 1,
    ], 1e-6);
    assertMatrix(attachmentMatrixRow(female.Bip01_Prop2), identity4(), 1e-9);

    const weapons = fs.readFileSync(path.join(pzMedia, "scripts", "generated", "models_weapons.txt"), "utf8");
    const rifle = modelAttachmentsFromScript(weapons, "AssaultRifle");
    assert.ok(rifle);
    assertVec(rifle.muzzle.offset, [0, 0.3993, 0.0237], 1e-5);
    assertVec(rifle.muzzle.rotate, [-90, 0, -180], 1e-5);
    assertVec(rifle.world.offset, [0.02, 0.13, 0], 1e-5);
    assertVec(rifle.world.rotate, [180, 0, 180], 1e-5);
    const muzzle = attachmentMatrixRow(rifle.muzzle);
    assertMatrix(muzzle, [
        -1, 0, 0, 0,
        0, 0, 1, 0,
        0, 1, 0, 0,
        0, 0.3993, 0.0237, 1,
    ], 1e-5);
    assertMatrix(attachmentMatrixRow(rifle.world), [
        -1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, -1, 0,
        0.02, 0.13, 0, 1,
    ], 1e-5);
});

test("resolveAttachmentMatrix: missing attachment gives identity + warning, lookup is case-insensitive", () => {
    const missing = resolveAttachmentMatrix({}, "Bip01_Prop1");
    assert.equal(missing.found, false);
    assert.equal(missing.attachment, null);
    assert.deepEqual(missing.matrix, identity4());
    assert.match(missing.warning, /Bip01_Prop1/);
    assert.match(missing.warning, /единичная привязка/);

    const fromNull = resolveAttachmentMatrix(null, "Bip01_Prop2");
    assert.equal(fromNull.found, false);
    assert.deepEqual(fromNull.matrix, identity4());

    const found = resolveAttachmentMatrix({ bip01_prop1: { rotate: [90, 0, 0] } }, "Bip01_Prop1");
    assert.equal(found.found, true);
    assert.equal(found.warning, null);
    assertMatrix(found.matrix, attachmentMatrixRow({ rotate: [90, 0, 0] }));

    assert.ok(findAttachment({ muzzle: {} }, "MUZZLE"));
    assert.equal(findAttachment(null, "muzzle"), null);
    assert.equal(findAttachment({}, ""), null);
});

test("composeAttachmentChain: weapon scale does not scale attachment offsets, character scale 1.5 scales both", () => {
    assertMatrix(composeAttachmentChain({ weaponScale: 1.5 }), scalingMatrix(1.5), 1e-6);

    const scaled = composeAttachmentChain({ weaponScale: 0.01 });
    assertVec(transformPoint(scaled, 0, 40, 0), [0, 0.4, 0]);

    // 0.01 масштабирует меш (40 → 0.4), затем offset attachment'а (0.4) складывается без масштабирования.
    const withOffset = composeAttachmentChain({
        weaponScale: 0.01,
        weaponAttachment: { offset: [0, 0.4, 0.02] },
    });
    assertVec(transformPoint(withOffset, 0, 40, 0), [0, 0.8, 0.02]);

    const base = {
        weaponScale: 0.01,
        weaponAttachment: { offset: [0, 0.4, 0] },
        characterAttachment: { offset: [0.1, 0.2, 0] },
    };
    const unscaled = composeAttachmentChain(base);
    assertVec(transformPoint(unscaled, 0, 0, 0), [0.1, 0.6, 0]);
    assertVec(transformPoint(unscaled, 0, 40, 0), [0.1, 1.0, 0]);

    // characterScale 1.5 (как у персонажа PZ) масштабирует и offset'ы attachment'ов, и длину оружия.
    const inHand = composeAttachmentChain({ ...base, characterScale: 1.5 });
    assertVec(transformPoint(inHand, 0, 0, 0), [0.15, 0.9, 0]);
    assertVec(transformPoint(inHand, 0, 40, 0), [0.15, 1.5, 0]);

    const withBone = composeAttachmentChain({
        characterAttachment: { offset: [1, 0, 0] },
        bone: translationMatrix(10, 0, 0),
    });
    assertVec(transformPoint(withBone, 0, 0, 0), [11, 0, 0]);
});

test("FBX в PZ-осях (ствол −Z) + Bip01_Prop1 rotate 90 0 0 даёт ствол +Y, как у .x", () => {
    // В PZ FBX приходит зеркалом Z (Assimp MAKE_LEFT_HANDED): ствол вдоль −Z.
    const barrelTipMesh = [0, 0, -39.9795];
    const chain = composeAttachmentChain({
        weaponScale: 0.01,
        weaponAttachment: { rotate: [90, 0, 0] },
    });
    const tip = transformPoint(chain, ...barrelTipMesh);
    assertVec(tip, [0, 0.399795, 0], 1e-4);
    // Прежний обмен Y↔Z давал ствол +Y в меше и +Z после поворота — расхождение 90°.
    const oldSwapTip = transformPoint(chain, 0, 39.9795, 0);
    assertVec(oldSwapTip, [0, 0, 0.399795], 1e-4);
});

test("row-vector matrices match three.js Matrix4.fromArray (column-vector transpose)", () => {
    const matrix = attachmentMatrixRow({ offset: [1, 3, 3], rotate: [90, 45, 30], scale: 2 });
    const threeMatrix = new THREE.Matrix4().fromArray(matrix);
    assert.deepEqual(threeMatrix.elements, matrix);

    const point = [0.25, 1.5, -0.5];
    const expected = transformPoint(matrix, point[0], point[1], point[2]);
    const transformed = new THREE.Vector3(point[0], point[1], point[2]).applyMatrix4(threeMatrix);
    approx(transformed.x, expected[0], 1e-5, "x");
    approx(transformed.y, expected[1], 1e-5, "y");
    approx(transformed.z, expected[2], 1e-5, "z");
});
