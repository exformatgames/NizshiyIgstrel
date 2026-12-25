import assert from "node:assert/strict";
import { test } from "node:test";
import {
    addCaliber,
    addListItem,
    adjustSlot,
    composeId,
    defaultPrefixForType,
    defaultSlotCounts,
    effectiveBranches,
    fireModeDisabledReason,
    hasPrefixes,
    lootEditorRows,
    lootSummary,
    normalizeRules,
    prefixForType,
    prefixMapForPack,
    recommendedLootContainers,
    referenceChoices,
    removeCaliber,
    removeListItem,
    renameItemId,
    setLootWeight,
    setModifierValue,
    slotRows,
    slotsSummary,
    splitId,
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

/* ---------------------- prefixes, ID rename, references ---------------------- */

const PACK_ID = "IgstrelPackHOM";

test("default prefixes: packId+Tag for items, bare tag for calibers and ammo types", () => {
    assert.equal(defaultPrefixForType(PACK_ID, "mod"), "IgstrelPackHOMMod");
    assert.equal(defaultPrefixForType(PACK_ID, "body"), "IgstrelPackHOMBody");
    assert.equal(defaultPrefixForType(PACK_ID, "magazine"), "IgstrelPackHOMMag");
    assert.equal(defaultPrefixForType(PACK_ID, "battery"), "IgstrelPackHOMBattery");
    assert.equal(defaultPrefixForType(PACK_ID, "caliber"), "Caliber");
    assert.equal(defaultPrefixForType(PACK_ID, "ammoType"), "Ammo");
});

test("prefixMapForPack: explicit prefixes override defaults; legacy packs have no prefixes", () => {
    const pack = { pack: { id: PACK_ID, prefixes: { caliber: "Cal", battery: "Bat" } } };
    assert.equal(hasPrefixes(pack), true);
    const map = prefixMapForPack(pack);
    assert.equal(map.mod, "IgstrelPackHOMMod");
    assert.equal(map.caliber, "Cal");
    assert.equal(map.battery, "Bat");
    assert.equal(map.ammoType, "Ammo");

    const legacy = { pack: { id: PACK_ID } };
    assert.equal(hasPrefixes(legacy), false);
    assert.deepEqual(prefixMapForPack(legacy), {
        mod: "", body: "", magazine: "", battery: "", caliber: "", ammoType: "",
    });
    assert.equal(prefixForType(legacy, "mod"), "");
});

test("splitId / composeId keep the prefix and expose the editable suffix", () => {
    assert.deepEqual(splitId("IgstrelPackHOMMod", "IgstrelPackHOMModCoil"), {
        prefix: "IgstrelPackHOMMod", suffix: "Coil", matches: true,
    });
    assert.deepEqual(splitId("Caliber", "CalRifleH"), {
        prefix: "Caliber", suffix: "CalRifleH", matches: false,
    });
    assert.equal(composeId("IgstrelPackHOMMod", "Coil"), "IgstrelPackHOMModCoil");
    assert.equal(composeId("Caliber", "RifleH"), "CaliberRifleH");
});

function samplePack() {
    return {
        pack: { id: PACK_ID },
        items: [
            { type: "caliber", id: "CaliberRifleH", name: { ru: "К", en: "C" }, params: { ammoPrefix: "PACKRifleH" } },
            { type: "ammoType", id: "AmmoSpecial", name: { ru: "С", en: "S" }, params: {} },
            { type: "magazine", id: "IgstrelPackHOMMagRifleH", name: { ru: "М", en: "M" }, params: { caliberId: "CaliberRifleH", capacity: 4, weight: 0.4 } },
            { type: "body", id: "IgstrelPackHOMBodyRifleH", name: { ru: "К", en: "B" }, params: { platform: "rifle", calibers: ["CaliberRifleH", "RifleA"], weight: 0.8, slots: {}, rules: { fireModes: ["Single"] } } },
            { type: "mod", id: "IgstrelPackHOMModCal", name: { ru: "М", en: "M" }, params: { branch: "caliber", weight: 0.1, caliberId: "CaliberRifleH", compatibleCalibers: ["CaliberRifleH"], compatibleBodies: ["IgstrelPackHOMBodyRifleH"], requiresAll: ["IgstrelPackHOMModBase"], conflicts: ["IgstrelPackHOMModOld"], requiresAny: [] } },
            { type: "mod", id: "IgstrelPackHOMModBase", name: { ru: "Б", en: "B" }, params: { branch: "coil", weight: 0.1, requiresAll: [], requiresAny: [], conflicts: [] } },
            { type: "mod", id: "IgstrelPackHOMModOld", name: { ru: "О", en: "O" }, params: { branch: "coil", weight: 0.1, requiresAll: [], requiresAny: [], conflicts: [] } },
            { type: "battery", id: "IgstrelBattery60", name: { ru: "А", en: "A" }, params: { capacityUnits: 60, weight: 0.6 } },
        ],
    };
}

test("renameItemId renames the item and every in-pack reference to it", () => {
    const pack = samplePack();
    const original = JSON.stringify(pack);

    // Caliber rename cascades to magazine.caliberId, body.calibers, mod.caliberId/compatibleCalibers.
    const afterCaliber = renameItemId(pack, "CaliberRifleH", "CaliberRifleX");
    assert.equal(JSON.stringify(pack), original, "input must not be mutated");
    assert.equal(afterCaliber.items[0].id, "CaliberRifleX");
    assert.equal(afterCaliber.items[2].params.caliberId, "CaliberRifleX");
    assert.deepEqual(afterCaliber.items[3].params.calibers, ["CaliberRifleX", "RifleA"]);
    assert.equal(afterCaliber.items[4].params.caliberId, "CaliberRifleX");
    assert.deepEqual(afterCaliber.items[4].params.compatibleCalibers, ["CaliberRifleX"]);

    // Body rename cascades to mod.compatibleBodies.
    const afterBody = renameItemId(pack, "IgstrelPackHOMBodyRifleH", "IgstrelPackHOMBodyRifleZ");
    assert.equal(afterBody.items[3].id, "IgstrelPackHOMBodyRifleZ");
    assert.deepEqual(afterBody.items[4].params.compatibleBodies, ["IgstrelPackHOMBodyRifleZ"]);

    // Mod rename cascades to requiresAll/conflicts/requiresAny of other mods.
    const afterMod = renameItemId(pack, "IgstrelPackHOMModBase", "IgstrelPackHOMModCore");
    assert.equal(afterMod.items[5].id, "IgstrelPackHOMModCore");
    assert.deepEqual(afterMod.items[4].params.requiresAll, ["IgstrelPackHOMModCore"]);
    const afterOld = renameItemId(pack, "IgstrelPackHOMModOld", "IgstrelPackHOMModLegacy");
    assert.deepEqual(afterOld.items[4].params.conflicts, ["IgstrelPackHOMModLegacy"]);
    // Unrelated references stay untouched.
    assert.deepEqual(afterOld.items[3].params.calibers, ["CaliberRifleH", "RifleA"]);

    // No-op cases.
    assert.deepEqual(renameItemId(pack, "", "X"), pack);
    assert.deepEqual(renameItemId(pack, "IgstrelBattery60", "IgstrelBattery60"), pack);
});

test("referenceChoices merges base and pack choices with labels", () => {
    const describe = {
        calibers: ["Pistol", "RifleA", "CaliberRifleH"],
        base: {
            mods: ["IgstrelModEmitterTuned", "IgstrelModCoilEfficient"],
            bodies: [{ id: "IgstrelBodyRifleDual", platform: "rifle", calibers: ["RifleA"] }],
        },
    };
    const pack = samplePack();
    const modChoices = referenceChoices(describe, pack, "mod");
    const ids = modChoices.map((entry) => entry.id);
    assert.equal(ids.includes("IgstrelModEmitterTuned"), true);
    assert.equal(ids.includes("IgstrelPackHOMModCal"), true);
    assert.equal(ids.length, 5);
    assert.equal(ids.some((id) => id === "IgstrelPackHOMBodyRifleH"), false, "bodies are not mods");
    const calChoices = referenceChoices(describe, pack, "caliber");
    assert.deepEqual(calChoices.map((entry) => entry.id), ["CaliberRifleH", "Pistol", "RifleA"]);
    const bodyChoices = referenceChoices(describe, pack, "body");
    assert.deepEqual(bodyChoices.map((entry) => entry.id).sort(), ["IgstrelBodyRifleDual", "IgstrelPackHOMBodyRifleH"]);
});

test("addListItem / removeListItem manage unique reference lists", () => {
    assert.deepEqual(addListItem([], "RifleA"), { list: ["RifleA"], error: null });
    assert.match(addListItem(["RifleA"], "RifleA").error, /уже добавлено/);
    assert.match(addListItem(["RifleA"], "   ").error, /Введите/);
    assert.deepEqual(removeListItem(["a", "b", "c"], 1), ["a", "c"]);
    assert.deepEqual(removeListItem(["a"], 9), ["a"]);
});

/* ------------------------------- loot editor ------------------------------- */

const LOOT_BASE = ["GunStorePistols", "GunStoreRifles", "GunStoreMagsAmmo", "PoliceStorageGuns", "ArmyStorageGuns", "ArmyStorageAmmunition"];

test("recommended loot containers put the matching container first and keep all base containers", () => {
    const rifleBody = recommendedLootContainers({ type: "body", params: { platform: "rifle" } }, LOOT_BASE);
    assert.equal(rifleBody[0], "GunStoreRifles");
    assert.equal(rifleBody.length, LOOT_BASE.length);
    const pistolBody = recommendedLootContainers({ type: "body", params: { platform: "pistol" } }, LOOT_BASE);
    assert.equal(pistolBody[0], "GunStorePistols");
    const rifleMag = recommendedLootContainers({ type: "magazine", params: { mountOn: ["rifle"] } }, LOOT_BASE);
    assert.equal(rifleMag[0], "GunStoreRifles");
    const bothMag = recommendedLootContainers({ type: "magazine", params: { mountOn: ["pistol", "rifle"] } }, LOOT_BASE);
    assert.equal(bothMag[0], "GunStoreMagsAmmo");
    const battery = recommendedLootContainers({ type: "battery", params: {} }, LOOT_BASE);
    assert.equal(battery[0], "GunStoreMagsAmmo");
    const mod = recommendedLootContainers({ type: "mod", params: {} }, LOOT_BASE);
    assert.equal(mod[0], "GunStoreMagsAmmo");
    const attachment = recommendedLootContainers({ type: "mod", params: { slotType: "scope" } }, LOOT_BASE);
    assert.equal(attachment[0], "ArmyStorageGuns");
    for (const list of [rifleBody, pistolBody, rifleMag, bothMag, battery, mod, attachment]) {
        assert.deepEqual([...list].sort(), [...LOOT_BASE].sort());
    }
});

test("lootEditorRows lists recommended first, keeps weights and appends custom containers", () => {
    const item = {
        type: "body",
        params: { platform: "rifle" },
        loot: [{ container: "ArmyStorageGuns", weight: 1 }, { container: "CustomBox", weight: 4 }],
    };
    const rows = lootEditorRows(item, LOOT_BASE);
    assert.equal(rows[0].container, "GunStoreRifles");
    assert.equal(rows[0].weight, null);
    assert.equal(rows[0].recommended, true);
    const army = rows.find((row) => row.container === "ArmyStorageGuns");
    assert.equal(army.weight, 1);
    assert.equal(army.recommended, true);
    const custom = rows.find((row) => row.container === "CustomBox");
    assert.equal(custom.weight, 4);
    assert.equal(custom.recommended, false);
    assert.equal(rows.filter((row) => LOOT_BASE.includes(row.container)).length, LOOT_BASE.length);
});

test("setLootWeight sets, updates and removes entries without mutating the input", () => {
    const original = [{ container: "GunStoreRifles", weight: 2 }];
    const added = setLootWeight(original, "ArmyStorageGuns", 1);
    assert.deepEqual(added, [
        { container: "GunStoreRifles", weight: 2 },
        { container: "ArmyStorageGuns", weight: 1 },
    ]);
    assert.equal(original.length, 1, "input must not be mutated");
    const updated = setLootWeight(added, "GunStoreRifles", 5);
    assert.equal(updated.find((entry) => entry.container === "GunStoreRifles").weight, 5);
    const removed = setLootWeight(updated, "GunStoreRifles", 0);
    assert.equal(removed.some((entry) => entry.container === "GunStoreRifles"), false);
    assert.equal(setLootWeight(removed, "ArmyStorageGuns", undefined), undefined);
    assert.equal(setLootWeight(undefined, "ArmyStorageGuns", 2).length, 1);
    assert.equal(lootSummary(added), "2");
    assert.equal(lootSummary(undefined), "");
});
