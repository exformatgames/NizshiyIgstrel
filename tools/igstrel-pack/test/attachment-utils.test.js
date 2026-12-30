import assert from "node:assert/strict";
import { test } from "node:test";
import {
    normalizeAttachmentMap,
    readAttachmentVectors,
    readWorldAttachment,
    updateAttachmentVectors,
    updateWorldAttachment,
} from "../src/ui/public/attachment-utils.js";

test("attachment helpers normalize base-game compact keys and read world vectors", () => {
    const expanded = normalizeAttachmentMap({
        muzzle: { o: [0, 0.4, 0.02], r: [-90, 0, -180], s: 1.1, b: "Dummy01" },
        empty: {},
    });
    assert.deepEqual(expanded, {
        muzzle: { offset: [0, 0.4, 0.02], rotate: [-90, 0, -180], scale: 1.1, bone: "Dummy01" },
    });
    assert.deepEqual(readWorldAttachment({}), { offset: [null, null, null], rotate: [null, null, null] });
    assert.deepEqual(readWorldAttachment({
        world: { o: [0.02, 0.13, 0], r: [180, 0, 180] },
    }), {
        offset: [0.02, 0.13, 0],
        rotate: [180, 0, 180],
    });
});

test("updateWorldAttachment sets, preserves and clears attachment world fields", () => {
    const created = updateWorldAttachment(undefined, {
        offset: [0.02, 0.13, 0],
        rotate: [180, 0, 180],
    });
    assert.deepEqual(created, {
        ok: true,
        attachment: { world: { offset: [0.02, 0.13, 0], rotate: [180, 0, 180] } },
    });

    // Extra world fields and other attachments survive structured edits.
    const preserved = updateWorldAttachment({
        world: { scale: 2, bone: "Bip01", offset: [0, 0, 0] },
        muzzle: { offset: [0, 0.4, 0] },
    }, { rotate: [180, 0, 180] });
    assert.deepEqual(preserved, {
        ok: true,
        attachment: {
            muzzle: { offset: [0, 0.4, 0] },
            world: { scale: 2, bone: "Bip01", offset: [0, 0, 0], rotate: [180, 0, 180] },
        },
    });

    // Empty world vectors remove the world block; empty map removes attachment entirely.
    const removedWorld = updateWorldAttachment({
        world: { offset: [0, 0.1, 0], rotate: [180, 0, 180] },
    }, { offset: null, rotate: null });
    assert.deepEqual(removedWorld, { ok: true, attachment: undefined });
    const keptOther = updateWorldAttachment({
        world: { offset: [0, 0.1, 0] },
        scope: { offset: [0, 0.2, 0] },
    }, { offset: null });
    assert.deepEqual(keptOther, {
        ok: true,
        attachment: { scope: { offset: [0, 0.2, 0] } },
    });

    // Partial or non-numeric vectors are rejected without touching the model.
    const partial = updateWorldAttachment(undefined, { offset: [0, null, 0] });
    assert.equal(partial.ok, false);
    assert.match(partial.error, /offset/);
    const nonNumeric = updateWorldAttachment(undefined, { rotate: [180, Number.NaN, 180] });
    assert.equal(nonNumeric.ok, false);
    assert.match(nonNumeric.error, /rotate/);
});

test("generic attachment vector helpers edit held-hand bones independently", () => {
    const merged = {
        Bip01_Prop1: { o: [0.01, 0.02, 0.03], r: [0, 90, 0] },
        Bip01_Prop2: { offset: [0, 0.1, 0], scale: 0.5, bone: "Bip01_L_Hand" },
        world: { offset: [0, 0.2, 0], rotate: [180, 0, 180] },
    };
    assert.deepEqual(readAttachmentVectors(merged, "Bip01_Prop1"), {
        offset: [0.01, 0.02, 0.03],
        rotate: [0, 90, 0],
    });
    assert.deepEqual(readAttachmentVectors(merged, "Bip01_Prop2"), {
        offset: [0, 0.1, 0],
        rotate: [null, null, null],
    });
    assert.deepEqual(readAttachmentVectors(merged, "missing"), {
        offset: [null, null, null],
        rotate: [null, null, null],
    });

    const updated = updateAttachmentVectors(merged, "Bip01_Prop1", {
        offset: [1, 2, 3],
        rotate: [10, 20, 30],
    });
    assert.equal(updated.ok, true);
    assert.deepEqual(updated.attachment.Bip01_Prop1, {
        offset: [1, 2, 3],
        rotate: [10, 20, 30],
    });
    // Other bones and extra fields of other attachments are preserved.
    assert.deepEqual(updated.attachment.Bip01_Prop2, {
        offset: [0, 0.1, 0],
        scale: 0.5,
        bone: "Bip01_L_Hand",
    });
    assert.deepEqual(updated.attachment.world, { offset: [0, 0.2, 0], rotate: [180, 0, 180] });

    // A cleared vector removes only that vector; removing the last field removes the entry.
    const clearedOffset = updateAttachmentVectors(merged, "Bip01_Prop1", { offset: null });
    assert.equal(clearedOffset.ok, true);
    assert.deepEqual(clearedOffset.attachment.Bip01_Prop1, { rotate: [0, 90, 0] });
    const clearedAll = updateAttachmentVectors({ Bip01_Prop2: { offset: [0, 0.1, 0] } }, "Bip01_Prop2", { offset: null });
    assert.deepEqual(clearedAll, { ok: true, attachment: undefined });

    const partial = updateAttachmentVectors(merged, "Bip01_Prop2", { offset: [0, null, 0] });
    assert.equal(partial.ok, false);
    assert.match(partial.error, /Bip01_Prop2/);
    assert.equal(updateAttachmentVectors(merged, "", { offset: null }).ok, false);
});

test("baseline: normalizeAttachmentMap and updateAttachmentVectors currently drop unknown spec keys", () => {
    const withUnknown = {
        world: { offset: [0, 0.1, 0], customFlag: true, meta: { note: "keep-me-in-vm" } },
        other: { customOnly: 42 },
    };
    assert.deepEqual(normalizeAttachmentMap(withUnknown), {
        world: { offset: [0, 0.1, 0] },
    });
    const updated = updateAttachmentVectors(withUnknown, "world", { rotate: [0, 90, 0] });
    assert.equal(updated.ok, true);
    assert.deepEqual(updated.attachment, {
        world: { offset: [0, 0.1, 0], rotate: [0, 90, 0] },
    });
});
