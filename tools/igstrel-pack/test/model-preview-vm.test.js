import assert from "node:assert/strict";
import { test } from "node:test";
import {
    attachmentMatrixRow as serverAttachmentMatrixRow,
    composeAttachmentChain,
    identity4,
    mulMat4,
    transformPoint,
} from "../src/preview/attachment-math.js";
import {
    baseAvailableSlots,
    collectBaseModels,
    collectPackModels,
    computePreviewTransforms,
    createModelPreviewVM,
    diagnosticsFor,
    getBaseSlot,
    hasBagVariant,
    isBackAttachmentName,
    listBackLocations,
    listModelOptions,
    markerAttachmentNames,
    packAvailableSlots,
    pickDefaultBone,
    resolveBackLocation,
    resolveEffectiveModel,
    resolveFlipY,
    resolveRequest,
    stepNumberText,
} from "../src/ui/public/modules/model-preview/vm.js";
import {
    attachmentMatrixRow,
    composeAttachmentChain as browserChain,
    mirrorXMatrix,
    transformPoint as browserTransformPoint,
} from "../src/ui/public/modules/model-preview/transform.js";

function approx(actual, expected, tolerance = 1e-4, label = "") {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} != ${expected}`);
}

function approxVec(actual, expected, tolerance = 1e-4, label = "") {
    assert.equal(actual.length, expected.length, label);
    for (let i = 0; i < expected.length; i += 1) {
        approx(actual[i], expected[i], tolerance, `${label}[${i}]`);
    }
}

function makePack() {
    return {
        pack: { id: "TestPack" },
        items: [
            {
                type: "mod",
                id: "Rifle",
                model: {
                    target: "both",
                    file: "models/rifle.fbx",
                    scale: 0.25,
                    attachment: { muzzle: { offset: [0, 0.4, 0], rotate: [-90, 0, 180] } },
                },
            },
            {
                type: "mod",
                id: "Reused",
                model: { target: "static", reuse: "AssaultRifle" },
            },
            { type: "battery", id: "NoModel" },
        ],
    };
}

function makeBase() {
    return {
        data: {
            modelScript: [
                { name: "IgstrelBase_IgstrelMk2", mesh: "NizshiyIgstrel/igstrel_base_rifle_v0_8", scale: 0.01, attachments: {} },
            ],
        },
        physicalItems: {
            IgstrelMk2: {
                key: "IgstrelMk2",
                kind: "weapon",
                name: { ru: "Игстрел", en: "Igstrel" },
                scriptName: "IgstrelMk2",
                model: {
                    static: { reuse: "IgstrelBase_IgstrelMk2", scale: 0.02, attachment: { muzzle: { offset: [0, 0.41, 0] } } },
                    world: { reuse: "IgstrelBase_IgstrelMk2" },
                },
            },
            Igstrel: {
                key: "Igstrel",
                kind: "weapon",
                name: { ru: "Пигги", en: "Piggi" },
                scriptName: "Igstrel",
                model: {
                    static: { reuse: "Handgun03" },
                    world: { reuse: "IgstrelBase_IgstrelMk2" },
                },
            },
        },
    };
}

test("browser transform.js matches server attachment-math.js", () => {
    const attachment = { offset: [1, 3, 3], rotate: [90, 45, 30], scale: 2 };
    const serverAtt = serverAttachmentMatrixRow(attachment);
    const browserAtt = attachmentMatrixRow(attachment);
    assert.deepEqual(browserAtt, serverAtt);
    assert.deepEqual(browserTransformPoint(browserAtt, 0.25, 1.5, -0.5), transformPoint(serverAtt, 0.25, 1.5, -0.5));

    const chainOptions = {
        weaponScale: 0.01,
        weaponAttachment: { offset: [0, 0.4, 0.02], rotate: [-90, 0, -180] },
        characterAttachment: { offset: [-0.0032, 0, 0] },
        bone: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.1, 0.2, 0.3, 1],
        characterScale: 1.5,
    };
    assert.deepEqual(browserChain(chainOptions), composeAttachmentChain(chainOptions));
    assert.deepEqual(browserChain({}), identity4());
});

test("collectors list pack/base models and slots", () => {
    const pack = makePack();
    const packModels = collectPackModels(pack);
    assert.deepEqual(packModels.map((entry) => entry.id), ["Rifle", "Reused"]);
    assert.equal(packModels[0].entry?.id ?? packModels[0].id, "Rifle");
    assert.equal(packModels[0].item.id, "Rifle");
    assert.deepEqual(packAvailableSlots(packModels[0].model), ["static", "world"]);
    assert.deepEqual(packAvailableSlots(packModels[1].model), ["static"]);

    const base = makeBase();
    const baseModels = collectBaseModels(base);
    assert.deepEqual(baseModels.map((entry) => entry.id), ["IgstrelMk2", "Igstrel"]);
    assert.deepEqual(baseModels[0].slots, ["static", "world"]);
    assert.equal(getBaseSlot(base.physicalItems.IgstrelMk2, "static").scale, 0.02);
    assert.equal(getBaseSlot(base.physicalItems.IgstrelMk2, "world").attachment, undefined);
    assert.deepEqual(baseAvailableSlots(base.physicalItems.IgstrelMk2), ["static", "world"]);

    // Legacy-плоский model (target) тоже читается.
    const legacy = { model: { target: "world", reuse: "Shotgun" } };
    assert.equal(getBaseSlot(legacy, "world").reuse, "Shotgun");
    assert.equal(getBaseSlot(legacy, "static"), null);
    assert.deepEqual(baseAvailableSlots(legacy), ["world"]);
});

test("VM chooses a default source and selection, and exposes editable targets", () => {
    const vm = createModelPreviewVM();
    vm.setContext({
        pack: makePack(),
        base: makeBase(),
        baseMeta: {
            baseModelDefs: {
                AssaultRifle: ["weapons/firearm/M16_Rifle", 0, 1.035, {}],
                Handgun03: ["weapons/firearm/M9_Pistol", 0, 0.85, {}],
            },
        },
    });
    let state = vm.getState();
    assert.equal(state.source, "pack");
    assert.equal(state.selectionId, "Rifle");
    assert.equal(state.mode, "weapon");
    assert.equal(state.slot, "static");
    assert.equal(state.request.kind, "pack-item");
    assert.equal(state.request.source, "pack");
    assert.equal(state.target.editable, true);

    vm.setSelection("Reused");
    state = vm.getState();
    assert.equal(state.request.source, "pack");
    assert.equal(state.target.editable, false);
    assert.match(state.target.editDisabledReason, /reuse/);
    assert.equal(state.slot, "static");

    // Правка недоступна для reuse.
    assert.equal(vm.setScale(0.5).ok, false);

    vm.setSource("base");
    state = vm.getState();
    assert.equal(state.selectionId, "IgstrelMk2");
    assert.equal(state.request.source, "base");
    assert.equal(state.request.id, "IgstrelBase_IgstrelMk2");
    assert.equal(state.request.kind, "base-slot");
    assert.equal(state.slot, "static");
    assert.equal(state.target.editable, true);

    vm.setSlot("world");
    state = vm.getState();
    assert.equal(state.request.slot, "world");
    assert.equal(state.request.source, "base");
    vm.setSelection("Igstrel");
    state = vm.getState();
    assert.equal(state.request.source, "base");
    vm.setSlot("static");
    state = vm.getState();
    assert.equal(state.request.source, "game");
    assert.equal(state.request.id, "Handgun03");
    // game-слот всё ещё редактируемый (это слот base-элемента, а не игра).
    assert.equal(state.target.editable, true);
    assert.equal(requestId(state), "Handgun03");

    vm.setSource("game");
    state = vm.getState();
    assert.equal(state.request.source, "game");
    assert.equal(state.target.editable, false);
    assert.ok(state.options.some((entry) => entry.id === "AssaultRifle"));

    // Пустой пак/база: остаётся game.
    const emptyVm = createModelPreviewVM();
    emptyVm.setContext({ pack: { items: [] }, base: { physicalItems: {} }, status: { game: { found: false, reason: "нет игры" } } });
    assert.equal(emptyVm.getState().source, "game");
    assert.equal(emptyVm.getState().selectionId, "AssaultRifle");
    const diagnostics = emptyVm.getDiagnostics();
    assert.match(diagnostics.join(" "), /нет игры/);
});

function requestId(state) {
    return state.request?.id;
}

test("resolveRequest returns null when selection is missing or source has no options", () => {
    const context = { pack: makePack(), base: makeBase() };
    assert.equal(resolveRequest({ source: "pack", selectionId: "NoModel" }, context), null);
    assert.equal(resolveRequest({ source: "base", selectionId: "Missing" }, context), null);
    assert.equal(resolveRequest({ source: "game", selectionId: "AssaultRifle" }, context)?.id, "AssaultRifle");
    assert.equal(resolveRequest(null, context), null);
});

test("resolveEffectiveModel overlays in-memory edits, merges base attachments and ignores game/reuse overrides", () => {
    const pack = makePack();
    const base = makeBase();
    const context = { pack, base };
    const serverModel = {
        scale: 0.5,
        attachments: {
            muzzle: { offset: [0, 0.4, 0], rotate: [-90, 0, 180] },
            scope: { offset: [0, 0.01, 0.07] },
        },
    };
    // pack file: берём scale/attachment из in-memory модели (пустой attachment => {}).
    let effective = resolveEffectiveModel({
        state: { source: "pack", selectionId: "Rifle", slot: "static" },
        context,
        serverModel,
    });
    assert.equal(effective.editable, true);
    assert.equal(effective.scale, 0.25);
    assert.deepEqual(Object.keys(effective.attachments), ["muzzle"]);
    assert.deepEqual(effective.attachments.muzzle.rotate, [-90, 0, 180]);

    // pack reuse: только то, что вернул сервер.
    effective = resolveEffectiveModel({
        state: { source: "pack", selectionId: "Reused", slot: "static" },
        context,
        serverModel,
    });
    assert.equal(effective.editable, false);
    assert.equal(effective.scale, 0.5);
    assert.deepEqual(Object.keys(effective.attachments), ["muzzle", "scope"]);

    // base slot: scale/attachment из слота + наследование остальных attachment'ов.
    effective = resolveEffectiveModel({
        state: { source: "base", selectionId: "IgstrelMk2", slot: "static" },
        context,
        serverModel,
    });
    assert.equal(effective.editable, true);
    assert.equal(effective.scale, 0.02);
    assert.deepEqual(effective.attachments.muzzle.offset, [0, 0.41, 0]);
    // override для muzzle заменяет исходный; scope наследуется.
    assert.ok(effective.attachments.scope);
    assert.equal(effective.attachments.scope.offset[0], 0);

    // base slot без override: исходные scale/attachment сервера.
    effective = resolveEffectiveModel({
        state: { source: "base", selectionId: "IgstrelMk2", slot: "world" },
        context,
        serverModel,
    });
    assert.equal(effective.scale, 0.5);
    assert.ok(effective.attachments.muzzle);

    // game: только сервер.
    effective = resolveEffectiveModel({
        state: { source: "game", selectionId: "AssaultRifle", slot: "static" },
        context,
        serverModel,
    });
    assert.equal(effective.editable, false);
    assert.equal(effective.scale, 0.5);
});

test("computePreviewTransforms: weapon static/world, both with character, markers and warnings", () => {
    const attachments = {
        muzzle: { offset: [0, 0.4, 0.02], rotate: [-90, 0, -180] },
        world: { offset: [0.02, 0.13, 0], rotate: [180, 0, 180] },
    };
    const charBone = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.1, 0.2, 0.3, 1];
    const characterData = {
        bones: {
            Bip01_Prop1: {
                name: "Bip01_Prop1",
                attachment: { offset: [-0.0032, 0, 0], rotate: [0, 0, 0], bone: "Bip01_Prop1" },
                attachmentFound: true,
                boneWorld: charBone,
                matrix: mulMat4(attachmentMatrixRow({ offset: [-0.0032, 0, 0] }), charBone),
            },
            Bip01_Prop2: {
                name: "Bip01_Prop2",
                attachment: { offset: [0, 0, 0], rotate: [0, 0, 0], bone: "Bip01_Prop2" },
                attachmentFound: true,
                boneWorld: charBone,
                matrix: charBone,
            },
        },
    };

    const weaponOnly = computePreviewTransforms({ mode: "weapon", slot: "static", weaponScale: 0.5, attachments });
    assert.deepEqual(weaponOnly.weaponMatrix, [0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1]);
    assert.equal(weaponOnly.characterMatrix, null);
    assert.equal(weaponOnly.markers.length, 2);
    const muzzleMarker = weaponOnly.markers.find((entry) => entry.name === "muzzle");
    assert.deepEqual(muzzleMarker.position, transformPoint(mulMat4(scalingMatrixLocal(0.5), attachmentMatrixRow(attachments.muzzle)), 0, 0, 0));

    const worldOnly = computePreviewTransforms({ mode: "weapon", slot: "world", weaponScale: 2, attachments });
    const expectedWorld = mulMat4(scalingMatrixLocal(2), attachmentMatrixRow(attachments.world));
    assert.deepEqual(worldOnly.weaponMatrix, expectedWorld);

    const charOnly = computePreviewTransforms({ mode: "character", characterScale: 1.5, characterData });
    assert.equal(charOnly.weaponMatrix, null);
    // Персонаж зеркалится по X относительно игры: S(charScale) * MirrorX.
    assert.deepEqual(charOnly.characterMatrix, [
        -1.5, 0, 0, 0,
        0, 1.5, 0, 0,
        0, 0, 1.5, 0,
        0, 0, 0, 1,
    ]);
    assert.deepEqual(charOnly.warnings, []);

    // both: у оружия есть Bip01_Prop1 (без явного offset) — цепочка S * weaponAtt * charAtt * bone * S(char).
    const bothAttachments = { ...attachments, Bip01_Prop1: { offset: [0, 0.05, 0], rotate: [90, 0, 0] } };
    const both = computePreviewTransforms({
        mode: "both",
        slot: "static",
        bone: "Bip01_Prop1",
        characterScale: 1.5,
        weaponScale: 0.01,
        attachments: bothAttachments,
        characterData,
    });
    const expectedChain = mulMat4(composeAttachmentChain({
        weaponScale: 0.01,
        weaponAttachment: bothAttachments.Bip01_Prop1,
        characterAttachment: characterData.bones.Bip01_Prop1.attachment,
        bone: charBone,
        characterScale: 1.5,
    }), mirrorXMatrix());
    assert.deepEqual(both.weaponMatrix, expectedChain);
    assert.equal(both.attachmentName, "Bip01_Prop1");
    assert.equal(both.attachmentFound, true);
    assert.deepEqual(both.warnings, []);

    // both без attachment оружия: identity weaponAttachment + предупреждение.
    const noWeaponAtt = computePreviewTransforms({
        mode: "both",
        slot: "static",
        bone: "Bip01_Prop2",
        characterScale: 1.5,
        weaponScale: 1.035,
        attachments: { muzzle: { offset: [0, 0.4, 0] } },
        characterData,
    });
    const expectedNoAtt = mulMat4(composeAttachmentChain({
        weaponScale: 1.035,
        weaponAttachment: null,
        characterAttachment: characterData.bones.Bip01_Prop2.attachment,
        bone: charBone,
        characterScale: 1.5,
    }), mirrorXMatrix());
    assert.deepEqual(noWeaponAtt.weaponMatrix, expectedNoAtt);
    assert.match(noWeaponAtt.warnings.join(" "), /нет attachment Bip01_Prop2/);

    // Нет attachment world — identity + предупреждение.
    const noWorld = computePreviewTransforms({ mode: "weapon", slot: "world", weaponScale: 1, attachments: {} });
    assert.deepEqual(noWorld.weaponMatrix, identity4());
    assert.match(noWorld.warnings.join(" "), /attachment world/);
});

function scalingMatrixLocal(value) {
    return [value, 0, 0, 0, 0, value, 0, 0, 0, 0, value, 0, 0, 0, 0, 1];
}

test("attachment helpers choose bone/markers and diagnostics include game/model warnings", () => {
    assert.equal(pickDefaultBone({ Bip01_Prop2: { offset: [0, 0, 0] } }), "Bip01_Prop2");
    assert.equal(pickDefaultBone({ Bip01_Prop1: {}, Bip01_Prop2: {} }, "Bip01_Prop2"), "Bip01_Prop2");
    assert.equal(pickDefaultBone({ muzzle: {} }), "Bip01_Prop1");
    assert.deepEqual(markerAttachmentNames({ muzzle: {}, scope: {}, world: {}, something: {} }), ["muzzle", "scope", "world"]);

    const warnings = diagnosticsFor({
        state: { source: "game", mode: "both", slot: "static", bone: "Bip01_Prop1" },
        context: { status: { game: { found: false, reason: "PZ не найден" } } },
        request: { kind: "game-model", source: "game", editable: false },
        effective: { attachments: {} },
        serverModel: { ok: true, warnings: ["w1"], texture: null },
        characterData: { warnings: ["c1"] },
        transforms: { attachmentName: "Bip01_Prop1", warnings: ["t1"] },
    });
    assert.ok(warnings.some((entry) => entry.includes("PZ не найден")));
    assert.ok(warnings.includes("w1"));
    assert.ok(warnings.includes("c1"));
    assert.ok(warnings.includes("t1"));
    assert.ok(warnings.some((entry) => entry.includes("нет текстуры")));
    assert.ok(warnings.some((entry) => entry.includes("нет attachment Bip01_Prop1")));
    assert.equal(new Set(warnings).size, warnings.length);
});

test("VM live editing goes through model-editor VM, seeds base attachments and reports changes", () => {
    const pack = makePack();
    const base = makeBase();
    const edits = [];
    const vm = createModelPreviewVM({
        onModelEdit: (edit) => {
            edits.push(edit);
            // Интеграция в app.js записывает отредактированную модель в сессию.
            const replaceInPlace = (target) => {
                if (!target) return;
                for (const key of Object.keys(target)) delete target[key];
                Object.assign(target, JSON.parse(JSON.stringify(edit.model)));
            };
            if (edit.target.kind === "pack-item") {
                const item = pack.items.find((entry) => entry.id === edit.target.key);
                if (item) replaceInPlace(item.model);
            } else if (edit.target.kind === "base-slot") {
                const entry = base.physicalItems[edit.target.key];
                if (entry?.model) replaceInPlace(entry.model[edit.target.slot]);
            }
        },
    });
    vm.setContext({
        pack,
        base,
        baseMeta: {
            baseModelDefs: {
                AssaultRifle: ["weapons/firearm/M16_Rifle", 0, 1.035, {}],
                Handgun03: ["weapons/firearm/M9_Pistol", 0, 0.85, {}],
            },
        },
    });

    // pack file scale
    assert.equal(vm.setScale(0.5).ok, true);
    assert.equal(pack.items[0].model.scale, 0.5);
    assert.equal(edits.at(-1).target.kind, "pack-item");
    assert.equal(edits.at(-1).change, "scale");
    assert.equal(edits.at(-1).target.key, "Rifle");
    assert.equal(edits.at(-1).model.scale, 0.5);

    // attachment vectors: меняются только offset, rotate сохраняется, пустые поля не появляются.
    const result = vm.setAttachmentVectors("muzzle", { offset: [0, 0.45, 0] });
    assert.equal(result.ok, true);
    assert.deepEqual(pack.items[0].model.attachment.muzzle.offset, [0, 0.45, 0]);
    assert.deepEqual(pack.items[0].model.attachment.muzzle.rotate, [-90, 0, 180]);
    assert.equal(edits.at(-1).change, "attachment");

    // JSON: валидный меняет модель, невалидный не затирает.
    const parsed = vm.setRawJson('{"muzzle":{"offset":[0,0.5,0]},"scope":{"offset":[0,0.01,0.05]}}');
    assert.equal(parsed.ok, true);
    assert.deepEqual(pack.items[0].model.attachment.scope.offset, [0, 0.01, 0.05]);
    const beforeInvalid = JSON.stringify(pack.items[0].model.attachment);
    const invalid = vm.setRawJson("{broken");
    assert.equal(invalid.ok, false);
    assert.equal(JSON.stringify(pack.items[0].model.attachment), beforeInvalid);

    // base slot world: в слоте ещё нет override muzzle, поэтому seedSpec копирует
    // исходные поля (rotate/scale/bone) перед изменением offset.
    vm.setSource("base");
    vm.setSelection("IgstrelMk2");
    vm.setSlot("world");
    const seeded = vm.setAttachmentVectors(
        "muzzle",
        { offset: [0, 0.42, 0] },
        { offset: [0, 0.3998, 0.0386], rotate: [-90.35, 1.93, -180], bone: "muzzle" },
    );
    assert.equal(seeded.ok, true);
    const slot = base.physicalItems.IgstrelMk2.model.world;
    assert.deepEqual(slot.attachment.muzzle.offset, [0, 0.42, 0]);
    assert.deepEqual(slot.attachment.muzzle.rotate, [-90.35, 1.93, -180]);
    assert.equal(slot.attachment.muzzle.bone, "muzzle");
    assert.equal(edits.at(-1).target.kind, "base-slot");
    assert.equal(edits.at(-1).target.key, "IgstrelMk2");
    assert.equal(edits.at(-1).target.slot, "world");

    // base scale (world slot)
    assert.equal(vm.setScale(0.03).ok, true);
    assert.equal(slot.scale, 0.03);
    assert.equal(slot.reuse, "IgstrelBase_IgstrelMk2");
    // Статический слот не затронут.
    assert.equal(base.physicalItems.IgstrelMk2.model.static.scale, 0.02);

    // static-слот: существующий override не затирается, а дополняется.
    vm.setSlot("static");
    const staticEdit = vm.setAttachmentVectors("muzzle", { offset: [0, 0.43, 0] }, {
        offset: [0, 0.3998, 0.0386],
        rotate: [-90.35, 1.93, -180],
    });
    assert.equal(staticEdit.ok, true);
    assert.deepEqual(base.physicalItems.IgstrelMk2.model.static.attachment.muzzle.offset, [0, 0.43, 0]);
    assert.equal(base.physicalItems.IgstrelMk2.model.static.attachment.muzzle.rotate, undefined);

    // game source: редактирование запрещено, onChange не вызывается с ошибкой.
    vm.setSource("game");
    const gameEdit = vm.setScale(2);
    assert.equal(gameEdit.ok, false);
    assert.match(gameEdit.error, /только для просмотра/);
});

test("VM flags, mode/sex/pose/bone/characterScale update state and emit onChange", () => {
    let changes = 0;
    const vm = createModelPreviewVM({ onChange: () => { changes += 1; } });
    vm.setContext({ pack: makePack() });
    const initial = changes;
    vm.setMode("both");
    vm.setSex("F");
    vm.setPose("Bob_IdleAimHandgun");
    vm.setBone("Bip01_Prop2");
    vm.setCharacterScale(2);
    vm.setFlag("wireframe", true);
    vm.setFlag("unknown", true);
    vm.setActiveAttachment("muzzle");
    const state = vm.getState();
    assert.equal(state.mode, "both");
    assert.equal(state.sex, "F");
    assert.equal(state.pose, "Bob_IdleAimHandgun");
    assert.equal(state.bone, "Bip01_Prop2");
    assert.equal(state.characterScale, 2);
    assert.equal(state.flags.wireframe, true);
    assert.equal("unknown" in state.flags, false);
    assert.equal(state.activeAttachment, "muzzle");
    assert.ok(changes >= initial + 7);

    // Неверные значения игнорируются.
    vm.setSex("X");
    vm.setMode("nope");
    vm.setBone("Bip01_Head");
    vm.setCharacterScale(-1);
    const same = vm.getState();
    assert.equal(same.sex, "F");
    assert.equal(same.mode, "both");
    assert.equal(same.bone, "Bip01_Prop2");
    assert.equal(same.characterScale, 2);

    // Выбор активного attachment не падает, если имени нет в модели.
    vm.chooseActiveAttachment({ attachments: { muzzle: {}, scope: {} } });
    assert.ok(["muzzle", "scope"].includes(vm.getState().activeAttachment));
});

test("VM effective model and diagnostics use serverModel/characterData", () => {
    const vm = createModelPreviewVM();
    vm.setContext({ pack: makePack(), status: { game: { found: true } } });
    const serverModel = {
        ok: true,
        scale: 1,
        attachments: { muzzle: { offset: [0, 0.4, 0] } },
        texture: { url: "/api/model3d/texture?source=pack&path=textures%2Fa.png" },
        warnings: [],
    };
    const effective = vm.getEffectiveModel(serverModel);
    assert.equal(effective.scale, 0.25);
    assert.ok(effective.attachments.muzzle);

    const transforms = vm.getTransforms({ serverModel, characterData: null });
    assert.equal(transforms.transforms.weaponMatrix[0], 0.25);
    assert.ok(transforms.transforms.markers.some((entry) => entry.name === "muzzle"));

    const char = {
        bones: {
            Bip01_Prop1: {
                attachment: { offset: [-0.0032, 0, 0] },
                attachmentFound: true,
                boneWorld: identity4(),
            },
            Bip01_Prop2: { attachment: { offset: [0, 0, 0] }, attachmentFound: true, boneWorld: identity4() },
        },
        warnings: [],
    };
    vm.setMode("both");
    vm.setBone("Bip01_Prop1");
    const both = vm.getTransforms({ serverModel, characterData: char });
    assert.equal(both.effective.editable, true);
    const bothDiagnostics = vm.getDiagnostics({ serverModel, characterData: char });
    // у pack-модели нет Bip01_Prop1 => предупреждение
    assert.ok(bothDiagnostics.some((entry) => entry.includes("Bip01_Prop1")));
    assert.ok(both.transforms.markers.some((entry) => entry.name === "muzzle"));
});

test("resolveFlipY: auto flips FBX (base/pack) and keeps game .x untouched; manual overrides", () => {
    assert.equal(resolveFlipY(undefined, "fbx"), true);
    assert.equal(resolveFlipY("auto", "fbx"), true);
    assert.equal(resolveFlipY("auto", "FBX"), true);
    assert.equal(resolveFlipY("auto", "x"), false);
    assert.equal(resolveFlipY("auto", null), false);
    assert.equal(resolveFlipY("flip", "x"), true);
    assert.equal(resolveFlipY("flip", "fbx"), true);
    assert.equal(resolveFlipY("normal", "fbx"), false);
    assert.equal(resolveFlipY("normal", "x"), false);

    const vm = createModelPreviewVM();
    vm.setContext({ pack: makePack() });
    assert.equal(vm.getState().flags.vFlip, "auto");
    vm.setFlag("vFlip", "flip");
    assert.equal(vm.getState().flags.vFlip, "flip");
    vm.setFlag("vFlip", "normal");
    assert.equal(vm.getState().flags.vFlip, "normal");
    vm.setFlag("vFlip", "bogus");
    assert.equal(vm.getState().flags.vFlip, "normal");
    // Булев setFlag для остальных флагов не сломан.
    vm.setFlag("grid", 0);
    assert.equal(vm.getState().flags.grid, false);
});

test("stepNumberText: ±1 к последней видимой цифре и пустое поле → 0 + шаг", () => {
    assert.equal(stepNumberText("0.0041", 1), "0.0042");
    assert.equal(stepNumberText("0.0041", -1), "0.004");
    assert.equal(stepNumberText("0.004", 1), "0.005");
    assert.equal(stepNumberText("0.004", -1), "0.003");
    assert.equal(stepNumberText("90", 1), "91");
    assert.equal(stepNumberText("90", -1), "89");
    assert.equal(stepNumberText("-90", -1), "-91");
    assert.equal(stepNumberText("-0.5", 1), "-0.4");
    assert.equal(stepNumberText("0", 1), "1");
    assert.equal(stepNumberText("0", -1), "-1");
    assert.equal(stepNumberText("0.05", -1), "0.04");
    assert.equal(stepNumberText("1.25", 1), "1.26");
    assert.equal(stepNumberText("1.500", 1), "1.501");
    assert.equal(stepNumberText("0.0040", 1), "0.0041");
    assert.equal(stepNumberText(" 0.0041 ", 1), "0.0042");
    assert.equal(stepNumberText("1e-3", 1), "0.002");
    assert.equal(stepNumberText("1.", 1), "2");
    assert.equal(stepNumberText("0.0001", -1), "0");
    // Пустое/временно невалидное поле: 0 + шаг поля.
    assert.equal(stepNumberText("", 1, 0.001), "0.001");
    assert.equal(stepNumberText("", -1, 0.001), "-0.001");
    assert.equal(stepNumberText("", 1, 0.5), "0.5");
    assert.equal(stepNumberText("", 1, 0.0001), "0.0001");
    assert.equal(stepNumberText("", -1, 0.05), "-0.05");
    assert.equal(stepNumberText("-", 1, 0.001), "0.001");
    assert.equal(stepNumberText("abc", -1, 1), "-1");
    assert.equal(stepNumberText("0.0041", 0), "0.0041");
});

test("mirror X only affects character and weapon attached to character", () => {
    const charBone = identity4();
    const characterData = {
        bones: {
            Bip01_Prop1: {
                name: "Bip01_Prop1",
                attachment: { offset: [0, 0, 0], rotate: [0, 0, 0], bone: "Bip01_Prop1" },
                attachmentFound: true,
                boneWorld: charBone,
            },
        },
    };
    const attachedAttachments = { Bip01_Prop1: { offset: [1, 0, 0], rotate: [0, 0, 0] } };
    const both = computePreviewTransforms({
        mode: "both",
        slot: "static",
        bone: "Bip01_Prop1",
        characterScale: 1,
        weaponScale: 1,
        attachments: attachedAttachments,
        characterData,
    });
    // Точка меша (0,0,0) после weaponAtt offset [1,0,0] → [1,0,0], затем зеркало → [-1,0,0].
    assert.deepEqual(transformPoint(both.weaponMatrix, 0, 0, 0), [-1, 0, 0]);
    assert.deepEqual(transformPoint(both.characterMatrix, 1, 2, 3), [-1, 2, 3]);

    // Оружие без персонажа не зеркалится (static и world).
    const weaponStatic = computePreviewTransforms({
        mode: "weapon",
        slot: "static",
        weaponScale: 1,
        attachments: attachedAttachments,
    });
    assert.deepEqual(weaponStatic.weaponMatrix, identity4());
    assert.equal(weaponStatic.characterMatrix, null);
    assert.deepEqual(transformPoint(weaponStatic.weaponMatrix, 1, 2, 3), [1, 2, 3]);

    const worldAttachments = { world: { offset: [0.02, 0.13, 0], rotate: [180, 0, 180] } };
    const weaponWorld = computePreviewTransforms({
        mode: "weapon",
        slot: "world",
        weaponScale: 1,
        attachments: worldAttachments,
    });
    assert.deepEqual(
        weaponWorld.weaponMatrix,
        mulMat4(scalingMatrixLocal(1), attachmentMatrixRow(worldAttachments.world)),
    );

    // В режиме «Оба» + world персонаж зеркалится, а attachment world оружия — нет.
    const bothWorld = computePreviewTransforms({
        mode: "both",
        slot: "world",
        characterScale: 1,
        weaponScale: 1,
        attachments: worldAttachments,
        characterData,
    });
    assert.deepEqual(
        bothWorld.weaponMatrix,
        mulMat4(scalingMatrixLocal(1), attachmentMatrixRow(worldAttachments.world)),
    );
    assert.deepEqual(transformPoint(bothWorld.characterMatrix, 1, 2, 3), [-1, 2, 3]);
    // Исходные attachment'ы не мутируют.
    assert.deepEqual(worldAttachments.world.rotate, [180, 0, 180]);
    assert.deepEqual(attachedAttachments.Bip01_Prop1.offset, [1, 0, 0]);
});

test("back/holster locations: universal list, bag toggle and default rifle_back", () => {
    assert.equal(isBackAttachmentName("rifle_back"), true);
    assert.equal(isBackAttachmentName("rifle_back_bag"), true);
    assert.equal(isBackAttachmentName("holster_right"), true);
    assert.equal(isBackAttachmentName("ShoulderHolster"), true);
    assert.equal(isBackAttachmentName("big_blade_back_bag"), true);
    assert.equal(isBackAttachmentName("backpack_left"), false);
    assert.equal(isBackAttachmentName("Bip01_Prop1"), false);

    const character = {
        attachments: {
            Bip01_Prop1: { offset: [0, 0, 0], bone: "Bip01_Prop1" },
            Bip01_Prop2: { offset: [0, 0, 0], bone: "Bip01_Prop2" },
            rifle_back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            rifle_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            holster_right: { offset: [0, 0, 0], bone: "Bip01_Pelvis" },
            holster_left: { offset: [0, 0, 0], bone: "Bip01_Pelvis" },
            big_blade_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            shovel_back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            shovel_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
        },
    };
    const list = listBackLocations(character);
    assert.deepEqual(list.map((entry) => entry.id), [
        "rifle_back", "holster_left", "holster_right", "back",
        "big_blade_back_bag", "shovel_back",
    ]);
    assert.equal(list[0].hasBag, true);
    assert.equal(list.find((entry) => entry.id === "holster_right").hasBag, false);
    assert.equal(list.find((entry) => entry.id === "big_blade_back_bag").hasBag, false);
    // _bag-вариант не дублируется отдельным пунктом, если есть базовый.
    assert.equal(list.some((entry) => entry.id === "rifle_back_bag"), false);

    assert.equal(hasBagVariant("rifle_back", character), true);
    assert.equal(hasBagVariant("shovel_back", character), true);
    assert.equal(hasBagVariant("holster_right", character), false);
    assert.equal(hasBagVariant("big_blade_back_bag", character), true);

    assert.equal(resolveBackLocation("rifle_back", false, character), "rifle_back");
    assert.equal(resolveBackLocation("rifle_back", true, character), "rifle_back_bag");
    assert.equal(resolveBackLocation("shovel_back", true, character), "shovel_back_bag");
    assert.equal(resolveBackLocation("holster_right", true, character), "holster_right");
    // Осиротевший _bag остаётся собой, даже если переключатель выключен.
    assert.equal(resolveBackLocation("big_blade_back_bag", false, character), "big_blade_back_bag");
    assert.equal(resolveBackLocation(undefined, false, character), "rifle_back");

    // Fallback без загруженного персонажа всё равно даёт список лок и rifle_back.
    const fallback = listBackLocations(null);
    assert.ok(fallback.some((entry) => entry.id === "rifle_back" && entry.hasBag));
    assert.ok(fallback.some((entry) => entry.id === "holster_right"));
});

test("back/holster locations depend on weapon AttachmentType (pistol vs rifle vs melee)", () => {
    const character = {
        attachments: {
            rifle_back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            rifle_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            holster_right: { offset: [0, 0, 0], bone: "Bip01_Pelvis" },
            holster_left: { offset: [0, 0, 0], bone: "Bip01_Pelvis" },
            ShoulderHolster: { offset: [0, 0, 0], bone: "Bip01_Spine1" },
            AnkleHolster: { offset: [0, 0, 0], bone: "Bip01_R_Calf" },
            blade_back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            big_blade_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            big_w_back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            big_w_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            axe_back: { offset: [0, 0, 0], bone: "Bip01_Spine1" },
            crowbar_back: { offset: [0, 0, 0], bone: "Bip01_Spine1" },
        },
    };
    // Пистолет (Holster): кобуры и наплечная, без спины и без AnkleHolster.
    const pistol = listBackLocations(character, { attachmentType: "Holster" });
    assert.deepEqual(pistol.map((entry) => entry.id), ["holster_right", "holster_left", "ShoulderHolster"]);
    assert.ok(pistol.every((entry) => entry.hasBag === false));
    // Компактный пистолет (HolsterSmall) — плюс AnkleHolster.
    assert.deepEqual(
        listBackLocations(character, { attachmentType: "HolsterSmall" }).map((entry) => entry.id),
        ["holster_right", "holster_left", "ShoulderHolster", "AnkleHolster"],
    );
    // Винтовка (Rifle): только rifle_back.
    const rifle = listBackLocations(character, { attachmentType: "Rifle" });
    assert.deepEqual(rifle.map((entry) => entry.id), ["rifle_back"]);
    assert.equal(rifle[0].hasBag, true);
    assert.ok(!rifle.some((entry) => /holster/i.test(entry.id)));
    // Ближний бой: свои back-точки, без кобур.
    assert.deepEqual(
        listBackLocations(character, { attachmentType: "BigWeapon" }).map((entry) => entry.id),
        ["big_w_back", "axe_back"],
    );
    assert.equal(listBackLocations(character, { attachmentType: "BigWeapon" })[0].hasBag, true);
    assert.deepEqual(
        listBackLocations(character, { attachmentType: "BigBlade" }).map((entry) => entry.id),
        ["blade_back", "crowbar_back"],
    );
    // Sword: blade_back + сумка даёт big_blade_back_bag (BackReplacement в PZ).
    const sword = listBackLocations(character, { attachmentType: "Sword" });
    assert.deepEqual(sword.map((entry) => entry.id), ["blade_back"]);
    assert.equal(sword[0].hasBag, true);
    assert.equal(hasBagVariant("blade_back", character, { attachmentType: "Sword" }), true);
    assert.equal(resolveBackLocation("blade_back", true, character, { attachmentType: "Sword" }), "big_blade_back_bag");
    assert.equal(resolveBackLocation("blade_back", false, character, { attachmentType: "Sword" }), "blade_back");
    // Тип Back — все back-точки без кобур.
    const allBack = listBackLocations(character, { attachmentType: "Back" }).map((entry) => entry.id);
    assert.ok(allBack.includes("rifle_back"));
    assert.ok(!allBack.some((entry) => /holster/i.test(entry)));
    // Недопустимая для типа локация заменяется на допустимую по умолчанию.
    assert.equal(resolveBackLocation("holster_right", false, character, { attachmentType: "Rifle" }), "rifle_back");
    assert.equal(resolveBackLocation("rifle_back", false, character, { attachmentType: "Holster" }), "holster_right");
    assert.equal(resolveBackLocation("rifle_back_bag", false, character, { attachmentType: "Rifle" }), "rifle_back");
    assert.equal(resolveBackLocation("rifle_back", true, character, { attachmentType: "Rifle" }), "rifle_back_bag");
    assert.equal(resolveBackLocation("holster_right", true, character, { attachmentType: "Holster" }), "holster_right");
    // Без типа — универсальный список со всеми локациями.
    assert.ok(listBackLocations(character).length >= 8);
});

test("computePreviewTransforms: back mode attaches weapon to back loc with bag toggle and warnings", () => {
    const bone = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.1, 0.2, 0.3, 1];
    const characterData = {
        attachments: {
            rifle_back: { offset: [-0.022, -0.101, 0.049], rotate: [-49, 11, 0], bone: "Bip01_BackPack" },
            rifle_back_bag: { offset: [-0.002, -0.076, 0.104], rotate: [-170, -80, -73], bone: "Bip01_BackPack" },
            holster_right: { offset: [0.0975, -0.0929, -0.0299], rotate: [-180, -2, 86], bone: "Bip01_Pelvis" },
        },
        bones: {
            rifle_back: {
                name: "rifle_back",
                attachment: { offset: [-0.022, -0.101, 0.049], rotate: [-49, 11, 0], bone: "Bip01_BackPack" },
                attachmentFound: true,
                boneWorld: bone,
            },
            rifle_back_bag: {
                name: "rifle_back_bag",
                attachment: { offset: [-0.002, -0.076, 0.104], rotate: [-170, -80, -73], bone: "Bip01_BackPack" },
                attachmentFound: true,
                boneWorld: bone,
            },
            holster_right: {
                name: "holster_right",
                attachment: { offset: [0.0975, -0.0929, -0.0299], rotate: [-180, -2, 86], bone: "Bip01_Pelvis" },
                attachmentFound: true,
                boneWorld: bone,
            },
        },
    };
    const weaponBackAttachment = { offset: [0.01, 0.02, 0.03], rotate: [10, 20, 30] };
    const attachments = { rifle_back: weaponBackAttachment };
    const expected = mulMat4(
        composeAttachmentChain({
            weaponScale: 1.2,
            weaponAttachment: weaponBackAttachment,
            characterAttachment: characterData.attachments.rifle_back,
            bone,
            characterScale: 1.5,
        }),
        mirrorXMatrix(),
    );

    const back = computePreviewTransforms({
        mode: "back",
        backLocation: "rifle_back",
        backWithBag: false,
        characterScale: 1.5,
        weaponScale: 1.2,
        attachments,
        characterData,
    });
    assert.equal(back.attachmentName, "rifle_back");
    assert.equal(back.attachmentFound, true);
    approxVec(back.weaponMatrix, expected, 1e-9, "back.weaponMatrix");
    assert.deepEqual(back.warnings, []);
    approxVec(back.characterMatrix, [
        -1.5, 0, 0, 0,
        0, 1.5, 0, 0,
        0, 0, 1.5, 0,
        0, 0, 0, 1,
    ], 1e-9, "back.characterMatrix");

    // Тумблер «С сумкой» → rifle_back_bag, цепочка строится от неё же.
    const bag = computePreviewTransforms({
        mode: "back",
        backLocation: "rifle_back",
        backWithBag: true,
        characterScale: 1.5,
        weaponScale: 1.2,
        attachments: { rifle_back_bag: weaponBackAttachment },
        characterData,
    });
    assert.equal(bag.attachmentName, "rifle_back_bag");
    approxVec(
        bag.weaponMatrix,
        mulMat4(
            composeAttachmentChain({
                weaponScale: 1.2,
                weaponAttachment: weaponBackAttachment,
                characterAttachment: characterData.attachments.rifle_back_bag,
                bone,
                characterScale: 1.5,
            }),
            mirrorXMatrix(),
        ),
        1e-9,
        "bag.weaponMatrix",
    );

    // У оружия нет attachment одноимённого локации → нулевое смещение + предупреждение.
    const missingWeaponAtt = computePreviewTransforms({
        mode: "back",
        backLocation: "rifle_back",
        characterScale: 1,
        weaponScale: 1,
        attachments: { muzzle: { offset: [0, 0.4, 0] } },
        characterData,
    });
    approxVec(
        missingWeaponAtt.weaponMatrix,
        mulMat4(
            composeAttachmentChain({
                weaponScale: 1,
                weaponAttachment: null,
                characterAttachment: characterData.attachments.rifle_back,
                bone,
                characterScale: 1,
            }),
            mirrorXMatrix(),
        ),
        1e-9,
        "missingWeaponAtt.weaponMatrix",
    );
    assert.equal(missingWeaponAtt.warnings.length, 1);
    assert.match(missingWeaponAtt.warnings[0], /У модели оружия нет attachment rifle_back/);

    // Локация holster_right без _bag-варианта не переключается тумблером.
    const holster = computePreviewTransforms({
        mode: "back",
        backLocation: "holster_right",
        backWithBag: true,
        characterScale: 1,
        weaponScale: 1,
        attachments: {},
        characterData,
    });
    assert.equal(holster.attachmentName, "holster_right");
    assert.match(holster.warnings.join(" "), /нет attachment holster_right/);

    // Нет локации у персонажа → предупреждение.
    const noLocation = computePreviewTransforms({
        mode: "back",
        backLocation: "custom_back",
        characterScale: 1,
        weaponScale: 1,
        attachments: {},
        characterData,
    });
    assert.equal(noLocation.attachmentFound, false);
    assert.match(noLocation.warnings.join(" "), /У персонажа нет/);
});

test("VM back mode state, bag toggle, locations and diagnostics warning", () => {
    let changes = 0;
    const vm = createModelPreviewVM({ onChange: () => { changes += 1; } });
    vm.setContext({ pack: makePack(), status: { game: { found: true } } });
    const initial = changes;
    vm.setMode("back");
    assert.equal(vm.getState().mode, "back");
    assert.equal(vm.getState().backLocation, "rifle_back");
    assert.equal(vm.getState().backWithBag, false);
    vm.setBackLocation("rifle_back_bag");
    assert.equal(vm.getState().backLocation, "rifle_back_bag");
    assert.equal(vm.getState().backWithBag, true);
    vm.setBackLocation("holster_right");
    assert.equal(vm.getState().backLocation, "holster_right");
    vm.setBackLocation("rifle_back");
    vm.setBackWithBag(false);
    assert.equal(vm.getState().backLocation, "rifle_back");
    assert.equal(vm.getState().backWithBag, false);
    vm.setBackLocation("");
    assert.equal(vm.getState().backLocation, "rifle_back");
    assert.ok(changes >= initial + 5);

    const characterData = {
        attachments: {
            rifle_back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            rifle_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
        },
        bones: {
            Bip01_Prop1: { attachment: { offset: [0, 0, 0] }, attachmentFound: true, boneWorld: identity4() },
            Bip01_Prop2: { attachment: { offset: [0, 0, 0] }, attachmentFound: true, boneWorld: identity4() },
            rifle_back: {
                attachment: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
                attachmentFound: true,
                boneWorld: identity4(),
            },
            rifle_back_bag: {
                attachment: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
                attachmentFound: true,
                boneWorld: identity4(),
            },
        },
        warnings: [],
    };
    const locations = vm.getBackLocations(characterData);
    assert.deepEqual(locations.map((entry) => entry.id), ["rifle_back"]);
    assert.equal(locations[0].hasBag, true);

    // У pack-модели нет attachment rifle_back → предупреждение в диагностике.
    const diagnostics = vm.getDiagnostics({
        serverModel: { ok: true, scale: 1, attachments: { muzzle: { offset: [0, 0.4, 0] } }, warnings: [] },
        characterData,
    });
    assert.ok(diagnostics.some((entry) => entry.includes("нет attachment rifle_back")));
    const transforms = vm.getTransforms({
        serverModel: { ok: true, scale: 1, attachments: { rifle_back: { offset: [0, 0, 0] } }, warnings: [] },
        characterData,
    });
    assert.equal(transforms.transforms.attachmentName, "rifle_back");
    assert.ok(transforms.transforms.weaponMatrix.every(Number.isFinite));
    assert.ok(transforms.transforms.characterMatrix.every(Number.isFinite));
});

test("VM filters back locations by weapon script AttachmentType (base pistol vs rifle, game refs)", () => {
    const characterData = {
        attachments: {
            rifle_back: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            rifle_back_bag: { offset: [0, 0, 0], bone: "Bip01_BackPack" },
            holster_right: { offset: [0, 0, 0], bone: "Bip01_Pelvis" },
            holster_left: { offset: [0, 0, 0], bone: "Bip01_Pelvis" },
            ShoulderHolster: { offset: [0, 0, 0], bone: "Bip01_Spine1" },
        },
        bones: {
            rifle_back: { attachment: { offset: [0, 0, 0], bone: "Bip01_BackPack" }, attachmentFound: true, boneWorld: identity4() },
            holster_right: { attachment: { offset: [0, 0, 0], bone: "Bip01_Pelvis" }, attachmentFound: true, boneWorld: identity4() },
            holster_left: { attachment: { offset: [0, 0, 0], bone: "Bip01_Pelvis" }, attachmentFound: true, boneWorld: identity4() },
            ShoulderHolster: { attachment: { offset: [0, 0, 0], bone: "Bip01_Spine1" }, attachmentFound: true, boneWorld: identity4() },
            Bip01_Prop1: { attachment: { offset: [0, 0, 0] }, attachmentFound: true, boneWorld: identity4() },
            Bip01_Prop2: { attachment: { offset: [0, 0, 0] }, attachmentFound: true, boneWorld: identity4() },
        },
        warnings: [],
    };
    const base = makeBase();
    base.physicalItems.Igstrel.script = { AttachmentType: "Holster", IsAimedFirearm: true };
    base.physicalItems.IgstrelMk2.script = { AttachmentType: "Rifle", IsAimedFirearm: true };
    const vm = createModelPreviewVM();
    vm.setContext({ pack: makePack(), base, status: { game: { found: true } } });
    vm.setSource("base");
    vm.setMode("back");

    // Пистолет Igstrel (Holster) — кобуры, rifle_back недоступен.
    vm.setSelection("Igstrel");
    let selection = vm.getBackSelection(characterData);
    assert.equal(selection.attachmentType, "Holster");
    assert.deepEqual(selection.locations.map((entry) => entry.id), ["holster_right", "holster_left", "ShoulderHolster"]);
    assert.equal(selection.baseLocation, "holster_right");
    assert.equal(selection.location, "holster_right");
    let transforms = vm.getTransforms({
        serverModel: { ok: true, scale: 1, attachments: { holster_right: { offset: [0, 0, 0] }, muzzle: { offset: [0, 0, 0] } }, warnings: [] },
        characterData,
    }).transforms;
    assert.equal(transforms.attachmentName, "holster_right");
    // В режиме спины по умолчанию для правки выбран attachment текущей локации.
    vm.chooseActiveAttachment({
        attachments: { holster_right: { offset: [0, 0, 0] }, muzzle: { offset: [0, 0, 0] } },
    }, null);
    assert.equal(vm.getState().activeAttachment, "holster_right");
    vm.setBackLocation("holster_left");
    assert.equal(vm.getBackSelection(characterData).location, "holster_left");

    // Винтовка IgstrelMk2 (Rifle) — только rifle_back, даже если выбрана кобура.
    vm.setSelection("IgstrelMk2");
    selection = vm.getBackSelection(characterData);
    assert.equal(selection.attachmentType, "Rifle");
    assert.deepEqual(selection.locations.map((entry) => entry.id), ["rifle_back"]);
    assert.equal(selection.baseLocation, "rifle_back");
    assert.equal(selection.hasBag, true);
    vm.setBackLocation("rifle_back");
    vm.setBackWithBag(true);
    assert.equal(vm.getBackSelection(characterData).location, "rifle_back_bag");
    transforms = vm.getTransforms({
        serverModel: { ok: true, scale: 1, attachments: { rifle_back_bag: { offset: [0, 0, 0] } }, warnings: [] },
        characterData,
    }).transforms;
    assert.equal(transforms.attachmentName, "rifle_back_bag");

    // Игровые эталоны: Handgun03 — кобуры, AssaultRifle — rifle_back.
    vm.setSource("game");
    vm.setMode("back");
    vm.setSelection("Handgun03");
    selection = vm.getBackSelection(characterData);
    assert.equal(selection.attachmentType, "Holster");
    assert.deepEqual(selection.locations.map((entry) => entry.id), ["holster_right", "holster_left", "ShoulderHolster"]);
    vm.setSelection("AssaultRifle");
    selection = vm.getBackSelection(characterData);
    assert.equal(selection.attachmentType, "Rifle");
    assert.deepEqual(selection.locations.map((entry) => entry.id), ["rifle_back"]);

    // В режиме спины выбирается attachment локации, даже если у модели его ещё
    // нет: правка offset/rotate создаёт его (UI показывает «<локация> (создать)»).
    // В режиме спины выбирается attachment локации, даже если у модели его ещё
    // нет: правка offset/rotate создаёт его (UI показывает «<локация> (создать)»).
    let lastEdit = null;
    const editVm = createModelPreviewVM({ onModelEdit: (edit) => { lastEdit = edit; } });
    editVm.setContext({ pack: makePack(), status: { game: { found: true } } });
    editVm.setSource("pack");
    editVm.setSelection("Rifle");
    editVm.setMode("back");
    editVm.setBackLocation("rifle_back");
    editVm.setBackWithBag(false);
    editVm.chooseActiveAttachment({ attachments: { muzzle: { offset: [0, 0.4, 0] } } });
    assert.equal(editVm.getState().activeAttachment, "rifle_back");
    const created = editVm.setAttachmentVectors("rifle_back", { offset: [0.1, 0, 0] });
    assert.equal(created.ok, true);
    assert.ok(lastEdit);
    assert.deepEqual(lastEdit.model.attachment.rifle_back.offset, [0.1, 0, 0]);
    // Смена сумки сбрасывает активный attachment — выберется новый (с локацией _bag).
    editVm.setBackWithBag(true);
    assert.equal(editVm.getState().activeAttachment, null);
    // Смена сумки сбрасывает активный attachment — выберется новый (с локацией _bag).
    vm.setBackWithBag(true);
    assert.equal(vm.getState().activeAttachment, null);
});
