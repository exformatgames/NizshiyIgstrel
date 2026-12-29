import assert from "node:assert/strict";
import { test } from "node:test";
import {
    normalizeAttachmentMap,
    readWorldAttachment,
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
