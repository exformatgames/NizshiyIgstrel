import assert from "node:assert/strict";
import { test } from "node:test";
import {
    areSlotsEquivalent,
    createModelEditorVM,
    createWeaponSpriteTracker,
    dedupeModelSlots,
    isModelSlotFileMode,
    normalizeAttachmentMapPreserveUnknown,
    parseAttachmentObjectJson,
} from "../src/ui/public/modules/model-editor/vm.js";

test("isModelSlotFileMode keeps new-FBX mode before a file is chosen", () => {
    assert.equal(isModelSlotFileMode({ file: "" }), true);
    assert.equal(isModelSlotFileMode({ file: "models/rifle.fbx" }), true);
    assert.equal(isModelSlotFileMode({ reuse: "" }), false);
    assert.equal(isModelSlotFileMode({ reuse: "Shotgun" }), false);
    assert.equal(isModelSlotFileMode(null), false);
});

test("JSON -> fields -> JSON preserves unknown attachment keys and custom entries", () => {
    const initialJson = JSON.stringify({
        world: {
            offset: [0.1, 0.2, 0.3],
            customFlag: true,
            meta: { author: "tester" },
        },
        customEntry: { extra: 42 },
    }, null, 2);

    const vm = createModelEditorVM({ reuse: "Shotgun", target: "both" });
    const parsed = vm.setRawJson(initialJson);
    assert.equal(parsed.ok, true);

    const updated = vm.setAttachmentVectors("world", { rotate: [0, 90, 180] });
    assert.equal(updated.ok, true);

    const roundTripped = JSON.parse(vm.getState().rawJson);
    assert.deepEqual(roundTripped, {
        world: {
            offset: [0.1, 0.2, 0.3],
            rotate: [0, 90, 180],
            customFlag: true,
            meta: { author: "tester" },
        },
        customEntry: { extra: 42 },
    });

    // Clearing known vectors keeps unknown keys intact.
    vm.setAttachmentVectors("world", { offset: null, rotate: null });
    assert.deepEqual(vm.getState().model.attachment.world, {
        customFlag: true,
        meta: { author: "tester" },
    });
});

test("invalid or non-object JSON never overwrites last valid attachment data", () => {
    const vm = createModelEditorVM({
        reuse: "Shotgun",
        attachment: { world: { offset: [0, 0.2, 0] } },
    });

    const badSyntax = vm.setRawJson("{broken");
    assert.equal(badSyntax.ok, false);
    assert.equal(vm.getState().valid, false);
    assert.deepEqual(vm.getState().model.attachment, { world: { offset: [0, 0.2, 0] } });

    const arrayJson = vm.setRawJson("[1,2,3]");
    assert.equal(arrayJson.ok, false);
    assert.deepEqual(vm.getState().model.attachment, { world: { offset: [0, 0.2, 0] } });

    assert.equal(parseAttachmentObjectJson("null").ok, false);
    assert.equal(parseAttachmentObjectJson('"text"').ok, false);

    // Recovering with valid JSON clears the error.
    const fixed = vm.setRawJson('{"world":{"offset":[1,2,3]}}');
    assert.equal(fixed.ok, true);
    assert.equal(vm.getState().valid, true);
    assert.deepEqual(vm.getState().model.attachment, { world: { offset: [1, 2, 3] } });
});

test("normalizeAttachmentMapPreserveUnknown expands compact keys and keeps unknown fields", () => {
    assert.deepEqual(normalizeAttachmentMapPreserveUnknown({
        world: { o: [0, 1, 2], r: [0, 90, 0], unknownKey: "keep" },
    }), {
        world: { offset: [0, 1, 2], rotate: [0, 90, 0], unknownKey: "keep" },
    });
});

test("areSlotsEquivalent and dedupeModelSlots collapse identical static/world blocks", () => {
    const sameA = { reuse: "Shotgun", scale: 0.9, attachment: { world: { offset: [0, 0.1, 0] } } };
    const sameB = { reuse: "Shotgun", scale: 0.9, attachment: { world: { o: [0, 0.1, 0] } } };
    assert.equal(areSlotsEquivalent(sameA, sameB), true);
    assert.deepEqual(dedupeModelSlots({ static: sameA, world: sameB }), {
        reuse: "Shotgun",
        scale: 0.9,
        attachment: { world: { offset: [0, 0.1, 0] } },
        target: "both",
    });

    const diff = { reuse: "Shotgun", scale: 1.2 };
    assert.equal(areSlotsEquivalent(sameA, diff), false);
    assert.deepEqual(dedupeModelSlots({ static: sameA, world: diff }), { static: sameA, world: diff });
});

test("createWeaponSpriteTracker syncs, preserves manual edits and reverts when model resets", () => {
    const tracker = createWeaponSpriteTracker();
    const base = {
        pristine: {
            items: {
                Igstrel: { model: null, script: { WeaponSprite: "OldSprite" } },
            },
        },
        physicalItems: {
            Igstrel: {
                kind: "weapon",
                model: { reuse: "Shotgun" },
                script: { WeaponSprite: "OldSprite" },
                scriptOrder: ["WeaponSprite"],
            },
        },
        modelInfo: {
            Igstrel: { weaponSprite: "Shotgun" },
        },
    };

    assert.deepEqual(tracker.sync(base), ["Igstrel"]);
    assert.equal(base.physicalItems.Igstrel.script.WeaponSprite, "Shotgun");

    // Reverting model restores pristine sprite.
    base.physicalItems.Igstrel.model = null;
    assert.deepEqual(tracker.sync(base), ["Igstrel"]);
    assert.equal(base.physicalItems.Igstrel.script.WeaponSprite, "OldSprite");

    // Manual edit is never overridden.
    base.physicalItems.Igstrel.script.WeaponSprite = "ManualSprite";
    base.physicalItems.Igstrel.model = { reuse: "Shotgun" };
    assert.deepEqual(tracker.sync(base), []);
    assert.equal(base.physicalItems.Igstrel.script.WeaponSprite, "ManualSprite");
});

test("model VM validates scale and target and rejects partial vectors", () => {
    const vm = createModelEditorVM({ reuse: "Shotgun", scale: -1, target: "bad" });
    assert.equal(vm.validate().valid, false);
    assert.equal(vm.validate().errors.length, 2);

    vm.setScale(0.5);
    vm.setTarget("world");
    assert.equal(vm.validate().valid, true);

    const partial = vm.setAttachmentVectors("world", { offset: [0, null, 0] });
    assert.equal(partial.ok, false);
    assert.equal(vm.getState().valid, false);
});
