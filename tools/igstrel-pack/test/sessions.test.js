import assert from "node:assert/strict";
import { test } from "node:test";
import { createBaseSession } from "../src/ui/public/sessions/base-session.js";
import { createPackSession, formatDirtyIndicator, isAnySessionDirty } from "../src/ui/public/sessions/pack-session.js";

test("editing one tab session never marks the other session dirty", () => {
    const pack = createPackSession({ initialData: { id: "PackA" } });
    const base = createBaseSession({ initialData: { weapons: [] } });

    assert.equal(pack.isDirty(), false);
    assert.equal(base.isDirty(), false);
    assert.equal(isAnySessionDirty([pack, base]), false);

    pack.markDirty(true);
    assert.equal(pack.isDirty(), true);
    assert.equal(base.isDirty(), false);
    assert.equal(isAnySessionDirty([pack, base]), true);

    pack.markDirty(false);
    base.markDirty(true);
    assert.equal(pack.isDirty(), false);
    assert.equal(base.isDirty(), true);
    assert.equal(isAnySessionDirty([pack, base]), true);
});

test("subscribe notifies listeners and save clears dirty only on that session", async () => {
    let packCalls = 0;
    let baseCalls = 0;
    const pack = createPackSession({
        initialData: { v: 1 },
        saveFn: async (data) => ({ saved: data.v }),
    });
    const base = createBaseSession({
        initialData: { v: 2 },
        saveFn: async (data) => ({ saved: data.v }),
    });

    const offPack = pack.subscribe(() => { packCalls += 1; });
    base.subscribe(() => { baseCalls += 1; });

    pack.markDirty(true);
    base.markDirty(true);
    assert.equal(packCalls, 1);
    assert.equal(baseCalls, 1);

    await pack.save();
    assert.equal(pack.isDirty(), false);
    assert.equal(base.isDirty(), true);

    offPack();
    const callsAfterUnsub = packCalls;
    pack.markDirty(true);
    assert.equal(packCalls, callsAfterUnsub);
});

test("base session stores UI fields separately from pack session", () => {
    const base = createBaseSession();
    base.setUiState({
        search: "rifle",
        selected: "Igstrel",
        groupFilter: "weapons",
        previewPath: "common/media/lua/shared/Igstrel.lua",
    });
    base.setOpenSection("weapon:Igstrel:model", true);
    const snap = base.getState();
    assert.equal(snap.search, "rifle");
    assert.equal(snap.selected, "Igstrel");
    assert.equal(snap.groupFilter, "weapons");
    assert.equal(snap.previewPath, "common/media/lua/shared/Igstrel.lua");
    assert.equal(snap.openSections["weapon:Igstrel:model"], true);
    assert.equal(snap.dirty, false);
});

test("formatDirtyIndicator lists only sessions with unsaved changes", () => {
    const pack = createPackSession();
    const base = createBaseSession();
    const entries = [
        { label: "Паки", session: pack },
        { label: "База", session: base },
    ];

    assert.deepEqual(formatDirtyIndicator(entries), {
        dirty: false,
        labels: [],
        text: "",
        title: "",
    });

    pack.markDirty(true);
    assert.deepEqual(formatDirtyIndicator(entries), {
        dirty: true,
        labels: ["Паки"],
        text: "не сохранено: Паки",
        title: "Несохранённые изменения: Паки",
    });

    base.markDirty(true);
    assert.deepEqual(formatDirtyIndicator(entries), {
        dirty: true,
        labels: ["Паки", "База"],
        text: "не сохранено: Паки, База",
        title: "Несохранённые изменения: Паки, База",
    });

    pack.markDirty(false);
    assert.deepEqual(formatDirtyIndicator(entries), {
        dirty: true,
        labels: ["База"],
        text: "не сохранено: База",
        title: "Несохранённые изменения: База",
    });
});
