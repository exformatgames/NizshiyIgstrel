import assert from "node:assert/strict";
import { test } from "node:test";
import {
    addCaliber,
    addFolder,
    addFolderPath,
    addListItem,
    adjustSlot,
    availableReferenceChoices,
    ammoEffectInputIssue,
    ammoEffectPlaceholder,
    ammoEffectsSummary,
    ammoExtendsChoices,
    buildProjectTree,
    composeId,
    declaredItemFolder,
    defaultPrefixForType,
    defaultSlotCounts,
    deleteFolder,
    effectiveBranches,
    fireModeDisabledReason,
    folderAfterDelete,
    folderBaseName,
    folderDepth,
    folderNameError,
    folderOptions,
    folderParent,
    folderPathError,
    formatAttachmentJson,
    hasPrefixes,
    isFolderInside,
    lootEditorRows,
    lootSummary,
    modelModeForUi,
    modelSummary,
    modelTargetForUi,
    moveItemToFolder,
    normalizeRules,
    parseAttachmentJson,
    prefixForType,
    prefixMapForPack,
    recommendedLootContainers,
    referenceChoices,
    referencesTo,
    remapFolderPath,
    removeCaliber,
    removeListItem,
    renameFolder,
    renameItemId,
    resolveAmmoInheritedEffects,
    setAmmoEffect,
    setLootWeight,
    setModifierValue,
    slotRows,
    slotsSummary,
    splitId,
    toggleAmmoBoolEffect,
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

test("availableReferenceChoices includes a newly added pack caliber and hides selected ones", () => {
    const describe = { calibers: ["Pistol", "RifleA"], base: {} };
    const pack = {
        items: [
            { type: "caliber", id: "CaliberRifleZ", name: { ru: "Новый", en: "New" } },
            { type: "body", id: "IgstrelBodyRifleDual", params: { calibers: ["RifleA"] } },
        ],
    };
    const all = availableReferenceChoices(describe, pack, "caliber", []);
    assert.deepEqual(all.map((entry) => entry.id), ["CaliberRifleZ", "Pistol", "RifleA"]);
    const afterAdd = availableReferenceChoices(describe, pack, "caliber", ["RifleA", "CaliberRifleZ"]);
    assert.deepEqual(afterAdd.map((entry) => entry.id), ["Pistol"]);
    const afterRemove = availableReferenceChoices(describe, pack, "caliber", ["Pistol"]);
    assert.deepEqual(afterRemove.map((entry) => entry.id), ["CaliberRifleZ", "RifleA"]);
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

/* ----------------------------- ammo type effects ----------------------------- */

const AMMO_DESCRIBE = {
    base: {
        ammoTypes: ["Simple", "Explosive", "Incendiary", "ArmorPiercing"],
        ammoTypeInfo: {
            Simple: { label: { ru: "Простой", en: "Simple" } },
            Explosive: { label: { ru: "Разрывной", en: "Explosive" } },
            Incendiary: { label: { ru: "Зажигательный", en: "Incendiary" } },
            ArmorPiercing: { label: { ru: "Бронебойный", en: "Armor-Piercing" } },
        },
        ammoTypeEffects: {
            Simple: { stickChance: 60, stickSurviveChance: 35 },
            Explosive: {
                damagePercent: 10,
                stickChance: 100,
                stickSurviveChance: 50,
                explosionRadius: 2,
                explosionDamagePercent: 45,
                explosionKnockdownPercent: 80,
                explosionFireChance: 25,
            },
            Incendiary: { damagePercent: 10, igniteChance: 50 },
            ArmorPiercing: { damagePercent: -20, armorIgnorePercent: 100, pierceFromCaliber: true },
        },
        ammoEffectDefaults: {
            damagePercent: 0,
            pierceTargets: 0,
            pierceFromCaliber: false,
            knockdownPercent: 0,
            pushBackPercent: 0,
            alwaysKnockdown: false,
            armorIgnorePercent: 0,
            armorDamageScale: 1,
            stickChance: 0,
            stickSurviveChance: 0,
            igniteChance: 0,
            ignitePartBurn: false,
            groundFireChance: 0,
            explosionRadius: 0,
            explosionDamagePercent: 0,
            explosionFalloff: true,
            explosionKnockdownPercent: 0,
            explosionFireChance: 0,
            explosionSound: "",
        },
    },
};

function ammoPack() {
    return {
        pack: { id: "PACK" },
        items: [
            { type: "ammoType", id: "AmmoBase", name: { ru: "База", en: "Base" }, params: { effects: { damagePercent: 25, alwaysKnockdown: true } } },
            { type: "ammoType", id: "AmmoChild", name: { ru: "Дитя", en: "Child" }, params: { extends: "AmmoBase", effects: { damagePercent: 30 } } },
            { type: "ammoType", id: "AmmoGrand", name: { ru: "Внук", en: "Grand" }, params: { extends: "AmmoChild" } },
            { type: "ammoType", id: "AmmoFree", name: { ru: "Свободный", en: "Free" }, params: {} },
            { type: "body", id: "BodyX", name: { ru: "К", en: "B" }, params: {} },
        ],
    };
}

test("ammoExtendsChoices lists base and pack types, excluding self and descendants", () => {
    const pack = ammoPack();
    const choices = ammoExtendsChoices(AMMO_DESCRIBE, pack, "AmmoBase");
    assert.deepEqual(choices.map((entry) => entry.id), ["Simple", "Explosive", "Incendiary", "ArmorPiercing", "AmmoFree"]);
    assert.equal(choices[0].label, "Простой (Simple)");
    assert.equal(choices[0].source, "base");
    assert.equal(choices.find((entry) => entry.id === "AmmoFree").source, "pack");
    assert.match(choices.find((entry) => entry.id === "AmmoFree").label, /AmmoFree .* Свободный/);

    // For a child the parent stays available, but its own child (grandchild) is excluded.
    const childChoices = ammoExtendsChoices(AMMO_DESCRIBE, pack, "AmmoChild");
    const childIds = childChoices.map((entry) => entry.id);
    assert.equal(childIds.includes("AmmoBase"), true);
    assert.equal(childIds.includes("AmmoChild"), false);
    assert.equal(childIds.includes("AmmoGrand"), false);
    assert.equal(childIds.includes("AmmoFree"), true);
});

test("resolveAmmoInheritedEffects merges defaults, base effects and pack chains", () => {
    const pack = ammoPack();
    const free = resolveAmmoInheritedEffects(AMMO_DESCRIBE, pack, pack.items[3]);
    assert.equal(free.damagePercent, 0);
    assert.equal(free.armorDamageScale, 1);
    assert.equal(free.explosionFalloff, true);
    assert.equal(free.explosionSound, "");

    // Base parent.
    const onBase = resolveAmmoInheritedEffects(AMMO_DESCRIBE, pack, {
        id: "AmmoBaseParent", params: { extends: "Explosive" },
    });
    assert.equal(onBase.damagePercent, 10);
    assert.equal(onBase.explosionRadius, 2);
    assert.equal(onBase.explosionFalloff, true);
    assert.equal(onBase.armorIgnorePercent, 0);

    // Pack chain: root effects first, nearest parent wins; own effects excluded.
    const grand = resolveAmmoInheritedEffects(AMMO_DESCRIBE, pack, pack.items[2]);
    assert.equal(grand.damagePercent, 30);
    assert.equal(grand.alwaysKnockdown, true);
    const child = resolveAmmoInheritedEffects(AMMO_DESCRIBE, pack, pack.items[1]);
    assert.equal(child.damagePercent, 25);
    assert.equal(child.alwaysKnockdown, true);

    // Pack parent extending a base type also inherits base effects.
    const chained = ammoPack();
    chained.items[0].params.extends = "ArmorPiercing";
    const inherited = resolveAmmoInheritedEffects(AMMO_DESCRIBE, chained, chained.items[1]);
    assert.equal(inherited.armorIgnorePercent, 100);
    assert.equal(inherited.pierceFromCaliber, true);
    assert.equal(inherited.damagePercent, 25);

    // Cycles stop safely instead of recursing forever (the other side of the
    // cycle is still applied once, like IgstrelAmmo.getEffects' seen guard).
    const cyclic = ammoPack();
    cyclic.items[0].params.extends = "AmmoChild";
    const cyclicInherited = resolveAmmoInheritedEffects(AMMO_DESCRIBE, cyclic, cyclic.items[0]);
    assert.equal(cyclicInherited.damagePercent, 30);
    assert.equal(cyclicInherited.alwaysKnockdown, false);
    const unknown = resolveAmmoInheritedEffects(AMMO_DESCRIBE, pack, { id: "X", params: { extends: "Nope" } });
    assert.equal(unknown.damagePercent, 0);
});

test("setAmmoEffect / toggleAmmoBoolEffect keep sparse overrides", () => {
    assert.deepEqual(setAmmoEffect(undefined, "damagePercent", 15), { damagePercent: 15 });
    assert.deepEqual(setAmmoEffect({ damagePercent: 15, stickChance: 5 }, "damagePercent", 20),
        { damagePercent: 20, stickChance: 5 });
    assert.deepEqual(setAmmoEffect({ damagePercent: 15 }, "damagePercent", undefined), undefined);
    assert.deepEqual(setAmmoEffect({ damagePercent: 15 }, "stickChance", 0), { damagePercent: 15, stickChance: 0 });
    const source = { damagePercent: 15 };
    setAmmoEffect(source, "damagePercent", 30);
    assert.equal(source.damagePercent, 15, "input must not be mutated");

    // Inherited false -> checking stores true; unchecking drops the override.
    assert.deepEqual(toggleAmmoBoolEffect({}, "alwaysKnockdown", true, false), { alwaysKnockdown: true });
    assert.deepEqual(toggleAmmoBoolEffect({ alwaysKnockdown: true }, "alwaysKnockdown", false, false), undefined);
    // Inherited true (explosionFalloff default) -> unchecking stores false; checking drops override.
    assert.deepEqual(toggleAmmoBoolEffect({}, "explosionFalloff", false, true), { explosionFalloff: false });
    assert.deepEqual(toggleAmmoBoolEffect({ explosionFalloff: false }, "explosionFalloff", true, true), undefined);
    // Unrelated keys survive.
    assert.deepEqual(toggleAmmoBoolEffect({ damagePercent: 5 }, "alwaysKnockdown", true, false),
        { damagePercent: 5, alwaysKnockdown: true });
});

test("ammo effect input helpers report ranges/integers and inherited placeholders", () => {
    const damage = { kind: "number", min: -90, max: 500, integer: false };
    assert.equal(ammoEffectInputIssue(damage, 500), null);
    assert.equal(ammoEffectInputIssue(damage, -91), "Минимум: -90.");
    assert.equal(ammoEffectInputIssue(damage, 501), "Максимум: 500.");
    const targets = { kind: "number", min: 0, max: 10, integer: true };
    assert.equal(ammoEffectInputIssue(targets, 2.5), "Ожидается целое число.");
    assert.equal(ammoEffectInputIssue(targets, 3), null);
    assert.equal(ammoEffectInputIssue({ kind: "boolean" }, true), null);

    assert.equal(ammoEffectPlaceholder({ kind: "number" }, 10), "10");
    assert.equal(ammoEffectPlaceholder({ kind: "number", default: 1 }, undefined), "1");
    assert.equal(ammoEffectPlaceholder({ kind: "string", placeholder: "explode" }, ""), "explode");
    assert.equal(ammoEffectPlaceholder({ kind: "string" }, "custom"), "custom");

    assert.equal(ammoEffectsSummary({}), "по умолчанию");
    assert.equal(ammoEffectsSummary({ extends: "Explosive" }), "от Explosive");
    assert.equal(ammoEffectsSummary({ extends: "Explosive", effects: { damagePercent: 1, stickChance: 2 } }),
        "от Explosive · своих: 2");
    assert.equal(ammoEffectsSummary({ effects: { damagePercent: 1 } }), "своих: 1");
});

test("renaming an ammo type updates extends references and referencesTo finds them", () => {
    const pack = ammoPack();
    assert.deepEqual(referencesTo(pack, "AmmoBase"), [
        { index: 1, itemType: "ammoType", itemId: "AmmoChild", field: "extends" },
    ]);
    const renamed = renameItemId(pack, "AmmoBase", "AmmoRoot");
    assert.equal(renamed.items[0].id, "AmmoRoot");
    assert.equal(renamed.items[1].params.extends, "AmmoRoot");
    assert.equal(pack.items[1].params.extends, "AmmoBase", "input must not be mutated");
});

test("virtual folder path helpers compute parents, names, depth and nesting", () => {
    assert.equal(folderParent("mods/bodies/rifles"), "mods/bodies");
    assert.equal(folderParent("mods"), "");
    assert.equal(folderParent(""), "");
    assert.equal(folderBaseName("mods/bodies"), "bodies");
    assert.equal(folderBaseName("mods"), "mods");
    assert.equal(folderDepth("mods/bodies"), 2);
    assert.equal(folderDepth(""), 0);
    assert.equal(isFolderInside("mods/bodies", "mods"), true);
    assert.equal(isFolderInside("mods", "mods"), true);
    assert.equal(isFolderInside("mods2", "mods"), false);
    assert.equal(isFolderInside("mods", ""), false);
    assert.equal(folderNameError("  bodies  ", ["mods"], "mods"), null);
    assert.match(folderNameError("bodies/rifles", ["mods"], "mods"), /не должно содержать/);
    assert.match(folderNameError("bodies", ["mods", "mods/bodies"], "mods"), /уже существует/);
});

test("addFolder creates child folders and rejects bad names or missing parents", () => {
    const base = ["mods"];
    const result = addFolder(base, "mods", "  bodies ");
    assert.deepEqual(result, { folders: ["mods", "mods/bodies"], path: "mods/bodies", error: null });
    assert.deepEqual(base, ["mods"], "input must not be mutated");
    assert.match(addFolder(base, "missing", "bodies").error, /не найдена/);
    assert.match(addFolder(base, "", "..").error, /не должно содержать/);
    assert.match(addFolder(base, "", "").error, /Введите/);
    assert.equal(folderPathError("mods/bodies", []), null);
});

test("addFolderPath auto-creates missing ancestors and rejects duplicates or bad paths", () => {
    const result = addFolderPath([], " mods / bodies / rifles ");
    assert.equal(result.error, null);
    assert.equal(result.path, "mods/bodies/rifles");
    assert.deepEqual(result.folders, ["mods", "mods/bodies", "mods/bodies/rifles"]);
    assert.deepEqual(result.added, ["mods", "mods/bodies", "mods/bodies/rifles"]);

    const partial = addFolderPath(["mods"], "mods/bodies");
    assert.equal(partial.error, null);
    assert.deepEqual(partial.folders, ["mods", "mods/bodies"]);
    assert.deepEqual(partial.added, ["mods/bodies"]);

    const duplicate = addFolderPath(["mods", "mods/bodies"], "mods/bodies");
    assert.match(duplicate.error, /уже существует/);
    assert.deepEqual(duplicate.folders, ["mods", "mods/bodies"]);

    for (const bad of ["", "   ", "mods//bodies", "mods\\bodies", "../x", "mods/./x",
        "/mods", "mods/", "a".repeat(81), `mods/${"b".repeat(81)}`]) {
        assert.ok(addFolderPath([], bad).error, `bad path must be rejected: ${JSON.stringify(bad)}`);
    }
});

test("renameFolder renames descendants and rejects collisions", () => {
    const original = ["mods", "mods/bodies", "mods/bodies/rifles", "other"];
    const renamed = renameFolder(original, "mods", "  parts ");
    assert.equal(renamed.error, null);
    assert.equal(renamed.path, "parts");
    assert.deepEqual(renamed.folders, ["parts", "parts/bodies", "parts/bodies/rifles", "other"]);
    assert.deepEqual(original, ["mods", "mods/bodies", "mods/bodies/rifles", "other"], "input must not be mutated");

    assert.equal(renameFolder(original, "mods", "mods").path, "mods");
    assert.deepEqual(renameFolder(original, "mods", "mods").folders, original);
    assert.match(renameFolder(original, "other", "mods").error, /уже существует/);
    assert.match(renameFolder(original, "missing", "x").error, /не найдена/);
    assert.equal(remapFolderPath("mods/bodies/rifles", "mods", "x"), "x/bodies/rifles");
    assert.equal(remapFolderPath("mods2", "mods", "x"), "mods2");
});

test("deleteFolder drops nested folders and folderAfterDelete moves items to the parent", () => {
    const folders = ["mods", "mods/bodies", "mods/bodies/rifles", "other"];
    assert.deepEqual(deleteFolder(folders, "mods/bodies"), ["mods", "other"]);
    assert.deepEqual(deleteFolder(folders, "mods"), ["other"]);
    assert.deepEqual(deleteFolder(folders, "missing"), folders);
    assert.equal(folderAfterDelete("mods/bodies", "mods/bodies"), "mods");
    assert.equal(folderAfterDelete("mods/bodies/rifles", "mods/bodies"), "mods");
    assert.equal(folderAfterDelete("other", "mods/bodies"), "other");
    assert.equal(folderAfterDelete("mods/bodies", "mods"), "");
});

test("buildProjectTree places items into declared folders, keeps roots and synthesizes invalid paths", () => {
    const pack = {
        folders: ["mods", "mods/bodies", "empty"],
        items: [
            { id: "rootA", type: "mod" },
            { id: "bodyB", type: "body", folder: "mods" },
            { id: "child", type: "mod", folder: "mods/bodies" },
            { id: "root2", type: "mod" },
            { id: "ghost", type: "mod", folder: "ghost/sub" },
        ],
    };
    const tree = buildProjectTree(pack);
    assert.deepEqual(tree.roots.map((node) => node.path), ["mods", "empty", "ghost"]);
    assert.equal(tree.roots[0].declared, true);
    assert.deepEqual(tree.roots[0].folders.map((node) => node.path), ["mods/bodies"]);
    assert.deepEqual(tree.roots[0].items.map((entry) => entry.item.id), ["bodyB"]);
    assert.deepEqual(tree.roots[0].folders[0].items.map((entry) => entry.item.id), ["child"]);
    assert.deepEqual(tree.rootItems.map((entry) => [entry.index, entry.item.id]), [[0, "rootA"], [3, "root2"]]);

    const ghost = tree.roots[2];
    assert.equal(ghost.declared, false);
    assert.equal(ghost.path, "ghost");
    assert.equal(ghost.folders[0].path, "ghost/sub");
    assert.equal(ghost.folders[0].declared, false);
    assert.deepEqual(ghost.folders[0].items.map((entry) => entry.item.id), ["ghost"]);

    assert.deepEqual(folderOptions(pack), [
        { path: "mods", name: "mods", depth: 1 },
        { path: "mods/bodies", name: "bodies", depth: 2 },
        { path: "empty", name: "empty", depth: 1 },
    ]);
});

test("buildProjectTree keeps legacy packs without folders flat at the root", () => {
    const tree = buildProjectTree({ items: [{ id: "a" }, { id: "b" }] });
    assert.equal(tree.roots.length, 0);
    assert.deepEqual(tree.rootItems.map((entry) => entry.item.id), ["a", "b"]);
    assert.deepEqual(folderOptions({ items: [] }), []);
});

test("declaredItemFolder resolves root, declared and undeclared item folders", () => {
    const folders = ["mods", "mods/bodies"];
    assert.equal(declaredItemFolder({ id: "a" }, folders), "");
    assert.equal(declaredItemFolder({ id: "a", folder: "" }, folders), "");
    assert.equal(declaredItemFolder({ id: "a", folder: "mods/bodies" }, folders), "mods/bodies");
    assert.equal(declaredItemFolder({ id: "a", folder: "ghost" }, folders), null);
    assert.equal(declaredItemFolder({ id: "a", folder: "mods" }, undefined), null);
    assert.equal(declaredItemFolder(null, folders), "");
});

test("moveItemToFolder moves items between folders and back to the project root", () => {
    const folders = ["mods", "mods/bodies"];
    const item = { id: "bodyA", type: "body" };
    const toFolder = moveItemToFolder(item, "mods/bodies", folders);
    assert.deepEqual(toFolder, { moved: true, from: "", to: "mods/bodies", error: null });
    assert.equal(item.folder, "mods/bodies");

    const same = moveItemToFolder(item, "mods/bodies", folders);
    assert.deepEqual(same, { moved: false, from: "mods/bodies", to: "mods/bodies", error: null });
    assert.equal(item.folder, "mods/bodies");

    const toParent = moveItemToFolder(item, "mods", folders);
    assert.equal(toParent.moved, true);
    assert.equal(item.folder, "mods");

    const toRoot = moveItemToFolder(item, "", folders);
    assert.deepEqual(toRoot, { moved: true, from: "mods", to: "", error: null });
    assert.equal(Object.hasOwn(item, "folder"), false, "root items carry no folder field");

    const undeclared = { id: "ghost", folder: "ghost" };
    const rescued = moveItemToFolder(undeclared, "", folders);
    assert.equal(rescued.moved, true);
    assert.equal(Object.hasOwn(undeclared, "folder"), false);
});

test("moveItemToFolder rejects unknown target folders and missing items without mutation", () => {
    const folders = ["mods"];
    const item = { id: "a", folder: "mods" };
    const result = moveItemToFolder(item, "mods/unknown", folders);
    assert.equal(result.moved, false);
    assert.match(result.error, /не найдена/);
    assert.equal(item.folder, "mods");

    const noFolders = { id: "b" };
    assert.match(moveItemToFolder(noFolders, "mods", undefined).error, /не найдена/);
    assert.equal(Object.hasOwn(noFolders, "folder"), false);

    const missing = moveItemToFolder(null, "mods", folders);
    assert.equal(missing.moved, false);
    assert.match(missing.error, /не найдена/);
});

test("model UI helpers map target/mode, summarize and parse attachment JSON", () => {
    assert.deepEqual(modelTargetForUi(undefined), { target: "static", both: true });
    assert.deepEqual(modelTargetForUi({ target: "static", file: "models/a.fbx" }), { target: "static", both: false });
    assert.deepEqual(modelTargetForUi({ target: "world", reuse: "Shotgun" }), { target: "world", both: false });
    assert.deepEqual(modelTargetForUi({ target: "both", file: "models/a.fbx" }), { target: "static", both: true });

    assert.equal(modelModeForUi(undefined), "file");
    assert.equal(modelModeForUi({ file: "models/a.fbx" }), "file");
    assert.equal(modelModeForUi({ reuse: "Shotgun" }), "reuse");

    assert.equal(modelSummary(undefined), "нет");
    assert.equal(modelSummary(null), "нет");
    assert.equal(modelSummary("models/a.fbx"), "некорректно");
    assert.match(modelSummary({ file: "models/riffle.fbx", target: "static" }), /riffle\.fbx.*StaticModel/);
    assert.match(modelSummary({ reuse: "Shotgun", target: "world" }), /reuse: Shotgun.*WorldStaticModel/);
    assert.match(modelSummary({ file: "" }), /файл не выбран/);

    assert.deepEqual(parseAttachmentJson(""), { ok: true, value: undefined });
    assert.deepEqual(parseAttachmentJson("  "), { ok: true, value: undefined });
    assert.deepEqual(parseAttachmentJson('{"world":{"offset":[0,0.25,0]}}'), {
        ok: true,
        value: { world: { offset: [0, 0.25, 0] } },
    });
    const bad = parseAttachmentJson("{oops");
    assert.equal(bad.ok, false);
    assert.match(bad.error, /JSON/);
    assert.equal(formatAttachmentJson(undefined), "");
    assert.equal(formatAttachmentJson(null), "");
    assert.equal(formatAttachmentJson({ world: { scale: 2 } }), '{\n  "world": {\n    "scale": 2\n  }\n}');
    // Baseline: parseAttachmentJson currently accepts any valid JSON value (VM in step 2.2 will require a plain object).
    assert.deepEqual(parseAttachmentJson("[1,2,3]"), { ok: true, value: [1, 2, 3] });
    assert.deepEqual(parseAttachmentJson("null"), { ok: true, value: null });
    assert.deepEqual(parseAttachmentJson('"str"'), { ok: true, value: "str" });
});
