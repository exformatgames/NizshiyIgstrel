import assert from "node:assert/strict";
import { test } from "node:test";
import {
    addCaliber,
    adjustSlot,
    defaultSlotCounts,
    effectiveBranches,
    fireModeDisabledReason,
    normalizeRules,
    removeCaliber,
    setModifierValue,
    slotRows,
    slotsSummary,
    toggleBranch,
    toggleGrant,
    toggleModifier,
    toggleRule,
} from "../src/ui/model-ops.js";

const SLOTS = ["magazine", "battery", "mod", "muzzle", "scope", "stock"];

test("slotRows lists known slot types in contract order and keeps extra keys", () => {
    const rows = slotRows({ mod: 4, grip: 2, magazine: 1 }, SLOTS);
    assert.deepEqual(rows.map((row) => row.key),
        ["magazine", "battery", "mod", "muzzle", "scope", "stock", "grip"]);
    assert.equal(rows.find((row) => row.key === "mod").count, 4);
    assert.equal(rows.find((row) => row.key === "battery").count, 0);
    assert.equal(rows.find((row) => row.key === "grip").count, 2);
    assert.deepEqual(slotRows(undefined, SLOTS).map((row) => row.count), [0, 0, 0, 0, 0, 0]);
});

test("adjustSlot increments, decrements and clamps at zero without mutating the input", () => {
    const original = { magazine: 1, mod: 2 };
    const plus = adjustSlot(original, "magazine", 1, SLOTS);
    assert.equal(plus.magazine, 2);
    assert.equal(original.magazine, 1, "input must not be mutated");
    assert.equal(plus.battery, 0, "missing known slots are filled with zero");
    const minus = adjustSlot({ magazine: 1 }, "magazine", -1, SLOTS);
    assert.equal(minus.magazine, 0);
    const clamped = adjustSlot({ magazine: 0 }, "magazine", -1, SLOTS);
    assert.equal(clamped.magazine, 0);
    const custom = adjustSlot({}, "grip", 1, SLOTS);
    assert.equal(custom.grip, 1);
    assert.deepEqual(defaultSlotCounts(SLOTS), { magazine: 0, battery: 0, mod: 0, muzzle: 0, scope: 0, stock: 0 });
});

test("slotsSummary lists only non-zero slots", () => {
    assert.equal(slotsSummary({ magazine: 2, mod: 4, battery: 1 }, SLOTS), "magazine 2 · battery 1 · mod 4");
    assert.equal(slotsSummary({}, SLOTS), "");
});

test("addCaliber trims, rejects empty/duplicates/spaces and does not mutate", () => {
    assert.deepEqual(addCaliber(["RifleA"], " RifleD "), { list: ["RifleA", "RifleD"], error: null });
    assert.match(addCaliber(["RifleA"], "RifleA").error, /уже добавлен/);
    assert.match(addCaliber(["RifleA"], "   ").error, /Введите/);
    assert.match(addCaliber(["RifleA"], "Rifle D").error, /пробелы/);
    const source = ["RifleA"];
    addCaliber(source, "RifleD");
    assert.deepEqual(source, ["RifleA"]);
    assert.deepEqual(removeCaliber(["RifleA", "RifleD", "RifleC"], 1), ["RifleA", "RifleC"]);
    assert.deepEqual(removeCaliber(["RifleA"], 5), ["RifleA"]);
});

test("normalizeRules applies defaults and preserves unknown keys", () => {
    assert.deepEqual(normalizeRules(undefined),
        { allowLoadedMagSwap: false, batteryHotSwap: false, fireModes: ["Single"] });
    assert.deepEqual(normalizeRules({ fireModes: [] }),
        { allowLoadedMagSwap: false, batteryHotSwap: false, fireModes: ["Single"] });
    assert.deepEqual(normalizeRules({ allowLoadedMagSwap: true, fireModes: ["Auto", "Single"], custom: 1 }),
        { allowLoadedMagSwap: true, batteryHotSwap: false, fireModes: ["Single", "Auto"], custom: 1 });
});

test("toggleRule toggles booleans; fire modes can never become empty", () => {
    const toggled = toggleRule(undefined, "allowLoadedMagSwap", true);
    assert.equal(toggled.error, null);
    assert.equal(toggled.rules.allowLoadedMagSwap, true);

    const addAuto = toggleRule({ fireModes: ["Single"] }, "Auto", true);
    assert.deepEqual(addAuto.rules.fireModes, ["Single", "Auto"]);
    assert.equal(addAuto.error, null);

    // Turning off Single while Auto is on is allowed.
    const dropSingle = toggleRule({ fireModes: ["Single", "Auto"] }, "Single", false);
    assert.deepEqual(dropSingle.rules.fireModes, ["Auto"]);
    assert.equal(dropSingle.error, null);

    // Turning off the only remaining mode is refused with a message, state stays.
    const refuse = toggleRule({ fireModes: ["Auto"] }, "Auto", false);
    assert.deepEqual(refuse.rules.fireModes, ["Auto"]);
    assert.match(refuse.error, /хотя бы один/);
});

test("fireModeDisabledReason explains why the last mode cannot be unchecked", () => {
    assert.match(fireModeDisabledReason({ fireModes: ["Single"] }, "Single"), /хотя бы один/);
    assert.equal(fireModeDisabledReason({ fireModes: ["Single"] }, "Auto"), null);
    assert.equal(fireModeDisabledReason({ fireModes: ["Single", "Auto"] }, "Single"), null);
    assert.equal(fireModeDisabledReason({ fireModes: ["Single", "Auto"] }, "Auto"), null);
});

test("modifiers toggle and value updates keep other keys", () => {
    assert.deepEqual(toggleModifier({}, "energyPercent", true), { energyPercent: 0 });
    assert.deepEqual(toggleModifier({ energyPercent: -5, weightFlat: 0.1 }, "energyPercent", false),
        { weightFlat: 0.1 });
    assert.deepEqual(toggleModifier({ energyPercent: -5 }, "energyPercent", true), { energyPercent: -5 });
    assert.deepEqual(setModifierValue({ energyPercent: 0 }, "energyPercent", -5), { energyPercent: -5 });
    const source = { energyPercent: -5 };
    toggleModifier(source, "energyPercent", false);
    assert.deepEqual(source, { energyPercent: -5 });
});

test("toggleGrant adds true and removes the key when unchecked", () => {
    assert.deepEqual(toggleGrant({}, "batteryHotSwap", true), { batteryHotSwap: true });
    assert.deepEqual(toggleGrant({ batteryHotSwap: true }, "batteryHotSwap", false), {});
});

test("body branches: missing means all, explicit list can be toggled", () => {
    const all = ["emitter", "coil", "power"];
    assert.deepEqual(effectiveBranches(undefined, all), { list: all, implicit: true });
    assert.deepEqual(effectiveBranches(["coil", "unknown"], all), { list: ["coil"], implicit: false });
    assert.deepEqual(toggleBranch(undefined, "coil", false, all), ["emitter", "power"]);
    assert.deepEqual(toggleBranch(["emitter"], "coil", true, all), ["emitter", "coil"]);
    assert.deepEqual(toggleBranch(["emitter"], "emitter", false, all), []);
    assert.deepEqual(toggleBranch([], "power", true, all), ["power"]);
});
