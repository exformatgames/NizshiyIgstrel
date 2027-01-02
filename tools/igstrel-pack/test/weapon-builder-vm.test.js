import assert from "node:assert/strict";
import { test } from "node:test";
import { createWeaponBuilderVM } from "../src/ui/public/modules/weapon-builder/vm.js";
import {
    BUILD_STORAGE_VERSION,
    createWeaponBuilderStorage,
    DEFAULT_PANEL_STATE,
    PANEL_STORAGE_VERSION,
} from "../src/ui/public/modules/weapon-builder/persist.js";
import { loadBaseState } from "../src/base/state.js";
import { readRifleKitFixture, repoRoot } from "./helpers.js";

let cachedBase = null;
function baseState() {
    if (!cachedBase) cachedBase = loadBaseState(repoRoot);
    return cachedBase;
}

function createMockStorage() {
    const map = new Map();
    return {
        map,
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
        removeItem(key) {
            map.delete(key);
        },
    };
}

function createThrowingStorage() {
    return {
        getItem() {
            throw new Error("storage blocked");
        },
        setItem() {
            throw new Error("quota exceeded");
        },
        removeItem() {
            throw new Error("storage blocked");
        },
    };
}

function modWarnings(state, modId, reason) {
    return state.warnings.filter((warning) => warning.code === "mod_removed" && warning.modId === modId
        && (reason === undefined || warning.reason === reason));
}

/* ------------------------------ initial state / defaults ------------------------------ */

test("VM before setCatalog is not ready and rejects operations without throwing", () => {
    const storage = createMockStorage();
    const vm = createWeaponBuilderVM({ storage });
    const state = vm.getState();
    assert.equal(state.ready, false);
    assert.equal(state.stats, null);
    assert.equal(state.dirty, false);
    assert.deepEqual(state.catalogOptions.platforms, []);
    assert.deepEqual(state.deltas, { available: false, cause: "initial", changed: false, changes: [], byGroup: {} });
    assert.equal(vm.setPlatform("rifle").ok, false);
    assert.equal(vm.setPlatform("rifle").reason, "catalog_not_ready");
    assert.equal(vm.toggleMod("IgstrelModEmitterTuned").ok, false);
    assert.equal(vm.setMagazine(1, "IgstrelMagPistol").ok, false);
    assert.equal(vm.setBattery(1, "NizshiyIgstrel.IgstrelBattery15").ok, false);
    assert.equal(vm.setFireMode("Auto").ok, false);
    assert.equal(vm.reset().ok, false);
});

test("setCatalog(base) picks defaults, evaluates and exposes catalogOptions with reasons", () => {
    const storage = createMockStorage();
    const vm = createWeaponBuilderVM({ storage });
    const state = vm.setCatalog(baseState());

    assert.equal(state.ready, true);
    assert.equal(state.ok, true);
    assert.deepEqual(state.build, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "Pistol",
        mods: {},
        magazines: {},
        batteries: {},
        fireMode: "Single",
        previewAmmoType: "Simple",
    });
    assert.deepEqual(state.warnings, []);
    assert.equal(state.dirty, false);
    assert.deepEqual(state.deltas, { available: false, cause: "initial", changed: false, changes: [], byGroup: {} });

    // Evaluation is present and matches calc defaults.
    assert.equal(state.stats.minDamage, 0.7);
    assert.equal(state.stats.maxDamage, 1.1);
    assert.equal(state.stats.aimingTime, 24); // pistol 25 * 0.95
    assert.equal(state.weight.final, 2.3);
    assert.equal(state.energy.cost, 90);
    assert.equal(state.energy.total, 3000);
    assert.equal(state.energy.shots, 33);
    assert.equal(state.energy.remainder, 30);
    assert.equal(state.energy.sources.length, 1);
    assert.equal(state.swap.ticks, 25);
    assert.equal(state.price.total, state.price.catalogTotal + 30);
    assert.deepEqual(state.price.entries.map((entry) => entry.kind), ["platform", "body"]);
    assert.equal(state.price.install.bodySwap, 30);
    assert.equal(state.price.install.modsTotal, 0);
    assert.ok(state.breakdown.weight.weapon === 1.8 && state.breakdown.weight.body === 0.5);

    // Catalog options reflect the current build.
    const options = state.catalogOptions;
    assert.deepEqual(options.platforms.map((p) => [p.id, p.selected]), [["pistol", true], ["rifle", false]]);
    assert.deepEqual(options.bodies.map((b) => b.id), ["IgstrelBodyPistolStd", "IgstrelBodyPistolDual"]);
    assert.equal(options.bodies[0].selected, true);
    assert.deepEqual(options.calibers.map((c) => [c.id, c.selected]), [["Pistol", true]]);
    assert.deepEqual(options.fireModes.map((m) => [m.id, m.selected]), [["Single", true]]);
    assert.equal(options.magazineSlots.length, 1);
    assert.deepEqual(options.magazineSlots[0].options.map((m) => m.magId), ["IgstrelMagPistol", "IgstrelMagPistolExt"]);
    assert.equal(options.batterySlots.length, 0);
    assert.deepEqual(options.ammoTypes.map((a) => a.id), ["Simple", "Explosive", "Incendiary", "ArmorPiercing"]);
    assert.equal(options.ammoTypes[0].selected, true);
    assert.equal(options.batteries.length, 3);

    // Mod availability with reason codes/texts.
    const byId = new Map(options.mods.map((mod) => [mod.id, mod]));
    assert.equal(byId.get("IgstrelModEmitterAP").available, false);
    assert.equal(byId.get("IgstrelModEmitterAP").reason, "incompatible_body");
    assert.equal(byId.get("IgstrelModEmitterAP").reasonText, "несовместим с корпусом");
    assert.equal(byId.get("IgstrelModEmitterTuned").available, true);
    assert.equal(byId.get("IgstrelModEmitterTuned").reason, "ok");
    assert.equal(byId.get("IgstrelModCaliberRifleB").available, false);
    assert.equal(byId.get("IgstrelModCaliberRifleB").reason, "incompatible_body");
    // Mod slots: PistolStd has 2 mod slots, 0 stock slots, no battery slot.
    const modSlot = options.modSlots.find((slot) => slot.slotType === "mod");
    assert.equal(modSlot.limit, 2);
    assert.equal(modSlot.used, 0);
    const stockSlot = options.modSlots.find((slot) => slot.slotType === "stock");
    assert.equal(stockSlot.limit, 0);
    assert.deepEqual(options.extraPacks, []);
    assert.deepEqual(state.extraPacks, []);
});

/* ------------------------------ operations / sanitization ------------------------------ */

test("operations build a rifle configuration and update evaluation + deltas", () => {
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());

    assert.equal(vm.setPlatform("rifle").ok, true);
    assert.equal(vm.getState().build.bodyId, "IgstrelBodyRifleStd");
    assert.equal(vm.getState().build.caliberId, "RifleA");
    assert.equal(vm.getState().deltas.cause, "build");
    assert.ok(vm.getState().deltas.changes.some((change) => change.path === "stats.minDamage"));

    assert.equal(vm.setBody("IgstrelBodyRifleDual").ok, true);
    assert.equal(vm.getState().build.bodyId, "IgstrelBodyRifleDual");
    assert.deepEqual(vm.getState().rules, {
        fireModes: ["Single", "Auto"],
        allowLoadedMagSwap: true,
        batteryHotSwap: true,
    });
    assert.deepEqual(vm.getState().catalogOptions.fireModes.map((m) => m.id), ["Single", "Auto"]);

    assert.equal(vm.setBody("IgstrelBodyPistolStd").ok, false);
    assert.equal(vm.setBody("IgstrelBodyPistolStd").reason, "incompatible_platform");
    assert.equal(vm.setBody("NoSuchBody").reason, "unknown_body");

    assert.equal(vm.toggleMod("IgstrelModEmitterTuned").installed, true);
    assert.equal(vm.toggleMod("IgstrelModEmitterAP").ok, true);
    assert.equal(vm.toggleMod("IgstrelModCoilOverdrive").ok, true);
    assert.equal(vm.toggleMod("IgstrelModStabilizer").ok, true);

    assert.equal(vm.setCaliber("RifleB").ok, true);
    assert.equal(vm.getState().build.caliberId, "RifleB");
    assert.equal(vm.setCaliber("NoSuchCaliber").reason, "unknown_caliber");

    assert.equal(vm.setMagazine(1, "IgstrelMagRifleB").ok, true);
    // New magazine starts full with the preview ammo type.
    assert.deepEqual(vm.getState().build.magazines[1], {
        magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 3,
    });
    assert.equal(vm.setAmmo(1, 2, "ArmorPiercing").ok, true);
    assert.deepEqual(vm.getState().build.magazines[1], {
        magId: "IgstrelMagRifleB", ammoType: "ArmorPiercing", ammo: 2,
    });
    assert.equal(vm.setMagazine(2, "IgstrelMagRifleA").reason, "incompatible_caliber");
    assert.equal(vm.setMagazine(2, "IgstrelMagRifleB").ok, true);
    assert.equal(vm.setMagazine(3, "IgstrelMagRifleB").reason, "slot_unavailable");
    assert.equal(vm.setMagazine(1, "NoSuchMag").reason, "unknown_magazine");

    assert.equal(vm.setBattery(1, "NizshiyIgstrel.IgstrelBattery45").ok, true);
    assert.deepEqual(vm.getState().build.batteries[1], {
        batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 4500,
    });
    assert.equal(vm.setBatteryCharge(1, 1000).ok, true);
    assert.equal(vm.getState().build.batteries[1].charge, 1000);
    assert.ok(vm.getState().deltas.changes.some((change) => change.path === "energy.total"));
    assert.equal(vm.setBattery(2, "NizshiyIgstrel.IgstrelBattery15", 500).ok, true);
    assert.equal(vm.getState().build.batteries[2].charge, 500);
    assert.equal(vm.setBattery(3, "NizshiyIgstrel.IgstrelBattery15").reason, "slot_unavailable");
    assert.equal(vm.setBattery(1, "NoSuchBattery").reason, "unknown_battery");
    assert.equal(vm.setBatteryCharge(3, 100).reason, "no_battery");

    assert.equal(vm.setFireMode("Auto").ok, true);
    assert.equal(vm.setPreviewAmmo("Explosive").ok, true);
    assert.equal(vm.setPreviewAmmo("NoSuchAmmo").reason, "unknown_ammo_type");

    const state = vm.getState();
    assert.equal(state.dirty, true);
    // Energy: Dual +5%, Tuned +20%, AP +25%, Overdrive +40% => 190;
    // sources 3000 + 1000 + 500 = 4500 => 23 shots, remainder 130.
    assert.equal(state.energy.cost, 190);
    assert.equal(state.energy.total, 4500);
    assert.equal(state.energy.shots, 23);
    assert.equal(state.energy.remainder, 130);
    assert.equal(state.energy.sources.length, 3);
    assert.equal(state.ammo.typeId, "Explosive");
    // Deltas compare against the previous recalculation (here: preview ammo switch).
    assert.equal(state.deltas.cause, "build");
    assert.ok(state.deltas.changes.some((change) => change.path === "shot.minDamage"));
    assert.equal(state.deltas.byGroup.shot.damagePercent.to, 10);
    // Editing highlight picks up installed state.
    const modsById = new Map(state.catalogOptions.mods.map((mod) => [mod.id, mod]));
    assert.equal(modsById.get("IgstrelModEmitterTuned").installed, true);
    assert.equal(modsById.get("IgstrelModEmitterTuned").available, false);
    assert.equal(modsById.get("IgstrelModEmitterTuned").reason, "already_installed");
    // Slot check happens before conflict check (same order as the Lua runtime).
    assert.equal(modsById.get("IgstrelModEmitterEco").reason, "slot_full");
    assert.equal(modsById.get("IgstrelModEmitterEco").reasonText, "слот занят");
    const modSlot = state.catalogOptions.modSlots.find((slot) => slot.slotType === "mod");
    assert.equal(modSlot.limit, 4);
    assert.equal(modSlot.used, 4);

    // reset() returns to defaults of the current catalog.
    assert.equal(vm.reset().ok, true);
    const afterReset = vm.getState();
    assert.equal(afterReset.build.platformId, "pistol");
    assert.equal(afterReset.build.bodyId, "IgstrelBodyPistolStd");
    assert.equal(afterReset.build.caliberId, "Pistol");
    assert.deepEqual(afterReset.build.mods, {});
    assert.deepEqual(afterReset.build.magazines, {});
    assert.deepEqual(afterReset.build.batteries, {});
    assert.equal(afterReset.dirty, false);
    assert.equal(afterReset.deltas.cause, "build");
    assert.ok(afterReset.deltas.changed);
});

test("body switch removes incompatible/surplus mods and magazines like the game", () => {
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleDual");
    assert.equal(vm.toggleMod("IgstrelModEmitterTuned").ok, true);
    assert.equal(vm.toggleMod("IgstrelModEmitterAP").ok, true);
    assert.equal(vm.toggleMod("IgstrelModCoilOverdrive").ok, true);
    assert.equal(vm.toggleMod("IgstrelModStabilizer").ok, true);
    assert.equal(vm.toggleMod("IgstrelModMuzzle").ok, true);
    assert.equal(vm.setCaliber("RifleB").ok, true);
    assert.equal(vm.setMagazine(1, "IgstrelMagRifleB").ok, true);
    assert.equal(vm.setMagazine(2, "IgstrelMagRifleB").ok, true);
    assert.equal(vm.setBattery(2, "NizshiyIgstrel.IgstrelBattery15").ok, true);

    // RifleDual has 4 mod slots; RifleStd has 3 -> one mod is dropped (slot_full).
    // The muzzle attachment stays (own slot), so 3 slot mods + muzzle remain.
    assert.equal(vm.setBody("IgstrelBodyRifleStd").ok, true);
    let state = vm.getState();
    assert.equal(state.build.bodyId, "IgstrelBodyRifleStd");
    assert.equal(Object.keys(state.build.mods).length, 4);
    const modSlot = state.catalogOptions.modSlots.find((slot) => slot.slotType === "mod");
    assert.equal(modSlot.limit, 3);
    assert.equal(modSlot.used, 3);
    assert.ok(state.warnings.some((warning) => warning.code === "mod_removed" && warning.reason === "slot_full"));
    // Attachments stay (each has its own slot); caliber RifleB is still supported.
    assert.equal(state.build.mods.IgstrelModMuzzle, true);
    assert.equal(state.build.caliberId, "RifleB");
    // Magazine slot 2 and battery slot 2 do not exist on RifleStd.
    assert.equal(state.build.magazines[1].magId, "IgstrelMagRifleB");
    assert.equal(state.build.magazines[2], undefined);
    assert.equal(state.build.batteries[2], undefined);

    // Switching platform to pistol falls back to PistolStd, drops rifle-only
    // mods, RifleB caliber/magazines and battery slots.
    assert.equal(vm.setPlatform("pistol").ok, true);
    state = vm.getState();
    assert.equal(state.build.platformId, "pistol");
    assert.equal(state.build.bodyId, "IgstrelBodyPistolStd");
    assert.equal(state.build.caliberId, "Pistol");
    assert.equal(state.build.mods.IgstrelModEmitterAP, undefined);
    assert.ok(modWarnings(state, "IgstrelModEmitterAP", "incompatible_body").length > 0);
    assert.deepEqual(state.build.magazines, {});
    assert.ok(state.warnings.some((warning) => warning.code === "magazine_removed"
        && warning.reason === "incompatible_caliber"));
    assert.deepEqual(state.build.batteries, {});
});

test("caliber mod changes the caliber; explicit setCaliber replaces conflicting caliber mods", () => {
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleDual");

    assert.equal(vm.toggleMod("IgstrelModCaliberRifleB").ok, true);
    let state = vm.getState();
    assert.equal(state.build.caliberId, "RifleB");
    assert.equal(state.build.mods.IgstrelModCaliberRifleB, true);
    assert.deepEqual(state.catalogOptions.calibers.filter((c) => c.selected).map((c) => c.id), ["RifleB"]);

    assert.equal(vm.setMagazine(1, "IgstrelMagRifleB").ok, true);
    assert.equal(vm.setMagazine(2, "IgstrelMagRifleB").ok, true);

    // Explicit caliber choice removes the RifleB caliber mod and its magazines.
    assert.equal(vm.setCaliber("RifleA").ok, true);
    state = vm.getState();
    assert.equal(state.build.caliberId, "RifleA");
    assert.equal(state.build.mods.IgstrelModCaliberRifleB, undefined);
    assert.deepEqual(state.build.magazines, {});
    assert.ok(state.warnings.some((warning) => warning.code === "magazine_removed"));

    // Caliber mod RifleC changes the caliber as well.
    assert.equal(vm.toggleMod("IgstrelModCaliberRifleC").ok, true);
    state = vm.getState();
    assert.equal(state.build.caliberId, "RifleC");
    assert.deepEqual(
        state.catalogOptions.magazineSlots[0].options.map((option) => option.magId),
        ["IgstrelMagRifleC"],
    );

    // RifleC mod is RifleDual-only and RifleStd does not support RifleC.
    assert.equal(vm.setBody("IgstrelBodyRifleStd").ok, true);
    state = vm.getState();
    assert.equal(state.build.mods.IgstrelModCaliberRifleC, undefined);
    assert.equal(state.build.caliberId, "RifleA");
    assert.ok(modWarnings(state, "IgstrelModCaliberRifleC", "incompatible_body").length > 0);
    assert.equal(vm.toggleMod("IgstrelModCaliberRifleC").reason, "incompatible_body");
    assert.equal(vm.setCaliber("RifleC").ok, false);
    assert.equal(vm.setCaliber("RifleC").reason, "incompatible_caliber");
});

test("conflict / requirement / slot checks reject installation and do not notify", () => {
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleStd");

    let notifications = 0;
    const unsubscribe = vm.subscribe(() => {
        notifications += 1;
    });

    // EmitterAP requires EmitterTuned.
    const missingReq = vm.toggleMod("IgstrelModEmitterAP");
    assert.equal(missingReq.ok, false);
    assert.equal(missingReq.reason, "missing_requirement");
    assert.equal(missingReq.detail, "IgstrelModEmitterTuned");
    assert.equal(missingReq.reasonText, "нужен другой мод");
    assert.deepEqual(vm.getState().build.mods, {});
    assert.equal(notifications, 0);

    assert.equal(vm.toggleMod("IgstrelModEmitterTuned").ok, true);
    assert.equal(notifications, 1);

    // EmitterEco conflicts with EmitterTuned (exclusive group + conflicts).
    const conflict = vm.toggleMod("IgstrelModEmitterEco");
    assert.equal(conflict.ok, false);
    assert.equal(conflict.reason, "conflict");
    assert.equal(conflict.detail, "IgstrelModEmitterTuned");
    assert.equal(notifications, 1);

    assert.equal(vm.toggleMod("IgstrelModEmitterAP").ok, true);
    assert.equal(vm.toggleMod("IgstrelModCoilOverdrive").ok, true);

    // All 3 mod slots of RifleStd are occupied now.
    const slotFull = vm.toggleMod("IgstrelModStabilizer");
    assert.equal(slotFull.ok, false);
    assert.equal(slotFull.reason, "slot_full");
    assert.equal(slotFull.detail, "mod");
    assert.equal(notifications, 3);

    // Attachments use separate slots and are still installable.
    assert.equal(vm.toggleMod("IgstrelModMuzzle").ok, true);
    assert.equal(vm.toggleMod("IgstrelModScope").ok, true);
    assert.equal(notifications, 5);
    const state = vm.getState();
    assert.equal(state.build.mods.IgstrelModStabilizer, undefined);
    assert.equal(state.build.mods.IgstrelModEmitterEco, undefined);

    // Removing a dependency removes dependants via sanitization (with warnings).
    assert.equal(vm.toggleMod("IgstrelModEmitterTuned").ok, true);
    const afterRemove = vm.getState();
    assert.equal(afterRemove.build.mods.IgstrelModEmitterTuned, undefined);
    assert.equal(afterRemove.build.mods.IgstrelModEmitterAP, undefined);
    assert.equal(afterRemove.build.mods.IgstrelModCoilOverdrive, undefined);
    assert.ok(modWarnings(afterRemove, "IgstrelModEmitterAP", "missing_requirement").length > 0);
    assert.ok(modWarnings(afterRemove, "IgstrelModCoilOverdrive", "missing_requirement").length > 0);
    unsubscribe();
    assert.equal(vm.toggleMod("IgstrelModEmitterEco").ok, true);
});

test("editing mod data changes stats and produces a data delta", () => {
    const base = structuredClone(baseState());
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(base);
    assert.equal(vm.toggleMod("IgstrelModMuzzle").ok, true);
    assert.equal(vm.getState().stats.minDamage, 0.735); // 0.7 * 1.05

    // Live edit of the base mod (as in the "База"/"Паки" editor) + refresh.
    base.data.mods.IgstrelModMuzzle.modifiers.damagePercent = 20;
    vm.refresh();
    const state = vm.getState();
    assert.ok(Math.abs(state.stats.minDamage - 0.84) < 1e-9); // 0.7 * 1.2
    assert.equal(state.deltas.available, true);
    assert.equal(state.deltas.cause, "data");
    assert.equal(state.deltas.changed, true);
    const change = state.deltas.byGroup.stats.minDamage;
    assert.equal(change.from, 0.735);
    assert.ok(Math.abs(change.to - 0.84) < 1e-9);
    assert.ok(Math.abs(change.delta - 0.105) < 1e-9);
    assert.ok(state.deltas.changes.some((entry) => entry.path === "stats.minDamage"));
    // Weight price did not change but other groups can be checked via byGroup.
    assert.equal(state.build.mods.IgstrelModMuzzle, true);

    // Refreshing identical data keeps the last meaningful delta.
    vm.refresh();
    assert.equal(vm.getState().deltas.cause, "data");
    assert.ok(vm.getState().deltas.changed);

    // A build change is distinguished from a data change.
    assert.equal(vm.toggleMod("IgstrelModEmitterTuned").ok, true);
    const afterBuild = vm.getState();
    assert.equal(afterBuild.deltas.cause, "build");
    assert.ok(afterBuild.deltas.byGroup.energy.cost);
    assert.equal(afterBuild.deltas.byGroup.energy.cost.from, 90);
    assert.equal(afterBuild.deltas.byGroup.energy.cost.to, 110);

    // Combined build + data change in one recalculation is reported as "both":
    // removing an extra pack changes the catalog and sanitizes the build at once.
    const vm2 = createWeaponBuilderVM({ storage: createMockStorage() });
    vm2.setCatalog(structuredClone(baseState()));
    vm2.setExtraPackData("IgstrelPackRifleD", readRifleKitFixture());
    vm2.setExtraPacks(["IgstrelPackRifleD"]);
    vm2.setPlatform("rifle");
    vm2.setBody("IgstrelBodyRifleD");
    vm2.getState(); // previous snapshot with the pack loaded
    assert.equal(vm2.setExtraPacks([]).ok, true);
    const both = vm2.getState();
    assert.equal(both.build.bodyId, "IgstrelBodyRifleStd");
    assert.equal(both.deltas.cause, "both");
    assert.ok(both.deltas.byGroup.weight.final);
    assert.ok(both.deltas.changes.some((change) => change.path === "weight.final"));
});

test("setEditingEntity resolves catalog entities and marks whether they are installed", () => {
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleDual");

    assert.equal(vm.setEditingEntity({ kind: "mod", id: "IgstrelModMuzzle" }).installed, false);
    vm.toggleMod("IgstrelModMuzzle");
    let editing = vm.setEditingEntity({ kind: "mod", id: "IgstrelModMuzzle" });
    assert.equal(editing.kind, "mod");
    assert.equal(editing.id, "IgstrelModMuzzle");
    assert.equal(editing.installed, true);
    assert.equal(editing.affectsBuild, true);
    assert.equal(editing.inCatalog, true);
    assert.equal(editing.name, "Дуло «Игстрел»");

    // Physical base item shape (luaKey/itemType) and pack item shape (type/id).
    editing = vm.setEditingEntity({ kind: "mod", luaKey: "IgstrelModMuzzle", itemType: "NizshiyIgstrel.IgstrelModMuzzle" });
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ type: "mod", id: "IgstrelModScope" });
    assert.equal(editing.installed, false);
    assert.equal(editing.inCatalog, true);

    // Weapon/platform, body, caliber.
    editing = vm.setEditingEntity({ kind: "weapon", platformId: "rifle", itemType: "NizshiyIgstrel.IgstrelMk2" });
    assert.equal(editing.kind, "platform");
    assert.equal(editing.id, "rifle");
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ kind: "platform", id: "pistol" });
    assert.equal(editing.installed, false);
    editing = vm.setEditingEntity({ kind: "body", luaKey: "IgstrelBodyRifleDual" });
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ kind: "body", luaKey: "IgstrelBodyRifleStd" });
    assert.equal(editing.installed, false);
    editing = vm.setEditingEntity({ kind: "caliber", id: "RifleA" });
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ kind: "caliber", id: "RifleC" });
    assert.equal(editing.installed, false);

    // Magazine, ammo type (preview or loaded in a magazine), ammo item shape.
    vm.setMagazine(1, "IgstrelMagRifleA");
    vm.setAmmo(1, 2, "ArmorPiercing");
    vm.setEditingEntity({ kind: "ammoType", id: "Simple" });
    editing = vm.setEditingEntity({ kind: "magazine", id: "IgstrelMagRifleA" });
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ kind: "magazine", id: "IgstrelMagRifleC" });
    assert.equal(editing.installed, false);
    editing = vm.setEditingEntity({ kind: "ammoType", id: "ArmorPiercing" });
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ kind: "ammoType", id: "Explosive" });
    assert.equal(editing.installed, false);
    editing = vm.setEditingEntity({ kind: "ammo", caliberId: "RifleA", ammoTypeId: "ArmorPiercing" });
    assert.equal(editing.kind, "ammoType");
    assert.equal(editing.id, "ArmorPiercing");
    assert.equal(editing.installed, true);

    // Batteries (by item type, luaKey, script id fallback via prefix).
    vm.setBattery(1, "NizshiyIgstrel.IgstrelBattery45", 1000);
    editing = vm.setEditingEntity({ kind: "battery", itemType: "NizshiyIgstrel.IgstrelBattery45" });
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ kind: "battery", id: "IgstrelBattery45" });
    assert.equal(editing.id, "NizshiyIgstrel.IgstrelBattery45");
    assert.equal(editing.installed, true);
    editing = vm.setEditingEntity({ kind: "battery", id: "IgstrelBattery15" });
    assert.equal(editing.installed, false);

    // Unknown / removed mods are reported as not in catalog.
    editing = vm.setEditingEntity({ kind: "mod", id: "NoSuchMod" });
    assert.equal(editing.installed, false);
    assert.equal(editing.inCatalog, false);

    // Removing the installed mod updates editing.installed on the next state.
    vm.setEditingEntity({ kind: "mod", id: "IgstrelModMuzzle" });
    assert.equal(vm.getState().editing.installed, true);
    vm.toggleMod("IgstrelModMuzzle");
    assert.equal(vm.getState().editing.installed, false);
    // Caliber fallback can flip installed flags too.
    vm.setEditingEntity({ kind: "caliber", id: "RifleA" });
    assert.equal(vm.getState().editing.installed, true);
    vm.setCaliber("RifleC");
    assert.equal(vm.getState().build.caliberId, "RifleC");
    // RifleA is not active anymore, but the editing entity still resolves.
    assert.equal(vm.getState().editing.installed, false);

    assert.equal(vm.setEditingEntity(null), null);
    assert.equal(vm.getState().editing, null);
});

test("partial magazine load and partial battery charge are accounted for", () => {
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleDual");
    vm.setCaliber("RifleB");

    assert.equal(vm.setMagazine(1, "IgstrelMagRifleB").ok, true);
    assert.deepEqual(vm.getState().build.magazines[1], { magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 3 });
    assert.equal(vm.setAmmo(1, 1, "ArmorPiercing").ok, true);
    assert.equal(vm.setMagazine(2, "IgstrelMagRifleB").ok, true);
    assert.equal(vm.setAmmo(2, 99, "Explosive").ok, true);
    assert.deepEqual(vm.getState().build.magazines[2], { magId: "IgstrelMagRifleB", ammoType: "Explosive", ammo: 3 });

    // Weight: weapon 2.2 + body 1.2 + mag1 (0.4 + 1*0.03) + mag2 (0.4 + 3*0.03) = 4.32
    // body weightPercent +10% => 4.752 -> 4.75.
    let state = vm.getState();
    assert.equal(state.weight.subtotal, 4.32);
    assert.equal(state.weight.final, 4.75);
    assert.ok(Math.abs(state.weight.breakdown.magazines - 0.92) < 1e-9);
    assert.deepEqual(state.weight.parts.filter((part) => part.kind === "magazine").map((part) => part.slotIndex), [1, 2]);

    // Energy: body Dual energyPercent +5% => C = 105.
    // Builtin 3000 + battery45 (3000) + battery15 (1500) = 7500 => 71 shots, remainder 45.
    assert.equal(vm.setBattery(1, "NizshiyIgstrel.IgstrelBattery45", 3000).ok, true);
    assert.equal(vm.setBattery(2, "NizshiyIgstrel.IgstrelBattery15").ok, true);
    state = vm.getState();
    assert.equal(state.energy.cost, 105);
    assert.equal(state.energy.total, 7500);
    assert.equal(state.energy.shots, 71);
    assert.equal(state.energy.remainder, 45);
    assert.deepEqual(state.build.batteries[2], {
        batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 1500,
    });

    // Charge above capacity is clamped; 0 charge keeps the battery in weight with no energy.
    assert.equal(vm.setBatteryCharge(1, 99999).ok, true);
    state = vm.getState();
    assert.equal(state.build.batteries[1].charge, 4500);
    assert.equal(state.energy.total, 9000);
    assert.equal(state.energy.shots, 85);
    assert.equal(state.energy.remainder, 75);

    assert.equal(vm.setBatteryCharge(1, -5).ok, true);
    state = vm.getState();
    assert.equal(state.build.batteries[1].charge, 0);
    assert.equal(state.energy.total, 4500);
    assert.equal(state.energy.shots, 42);
    assert.equal(state.energy.remainder, 90);
    // Weight still includes both batteries: 4.32 + 0.5 + 0.2 = 5.02 * 1.1 = 5.522 -> 5.52.
    assert.equal(state.weight.final, 5.52);

    // Removing the second battery leaves only the builtin source (battery 1 is empty).
    assert.equal(vm.setBattery(2, null).ok, true);
    state = vm.getState();
    assert.equal(state.build.batteries[2], undefined);
    assert.equal(state.energy.total, 3000);
    assert.equal(state.energy.shots, 28);
    assert.equal(state.energy.remainder, 60);

    // Ammo operations: unknown type rejected, empty type clears rounds, clamp to capacity.
    assert.equal(vm.setAmmo(1, 2, "NoSuchAmmo").ok, false);
    assert.equal(vm.setAmmo(1, 2, "NoSuchAmmo").reason, "unknown_ammo_type");
    assert.equal(vm.setAmmo(1, 5, "Simple").ok, true);
    assert.equal(vm.getState().build.magazines[1].ammo, 3); // capacity 3
    assert.equal(vm.setAmmo(1, -4).ok, true);
    assert.deepEqual(vm.getState().build.magazines[1], { magId: "IgstrelMagRifleB", ammoType: null, ammo: 0 });
    assert.equal(vm.setAmmo(1, undefined, "ArmorPiercing").ok, true);
    // Setting a type on an empty magazine keeps it empty (sanitize clears type when ammo = 0).
    assert.deepEqual(vm.getState().build.magazines[1], { magId: "IgstrelMagRifleB", ammoType: null, ammo: 0 });
    assert.equal(vm.setAmmo(1, 2, "ArmorPiercing").ok, true);
    assert.deepEqual(vm.getState().build.magazines[1], { magId: "IgstrelMagRifleB", ammoType: "ArmorPiercing", ammo: 2 });
    assert.equal(vm.setAmmo(5, 1).reason, "slot_unavailable");
    assert.equal(vm.setAmmo(1, 1, null).ok, true);
    assert.deepEqual(vm.getState().build.magazines[1], { magId: "IgstrelMagRifleB", ammoType: null, ammo: 0 });
});

/* ------------------------------ persistence ------------------------------ */

test("persist.js: versioned build/panel roundtrip, schema reset and broken storage safety", () => {
    const storage = createMockStorage();
    const persistence = createWeaponBuilderStorage(storage);
    assert.equal(persistence.available(), true);
    assert.equal(persistence.loadBuild(), null);
    assert.deepEqual(persistence.loadPanel(), {
        open: true, collapsed: false, sections: {},
    });

    assert.equal(persistence.saveBuild({
        build: { platformId: "rifle", bodyId: "IgstrelBodyRifleDual" },
        extraPacks: ["PackB", "PackA", "PackB", "", null],
    }), true);
    assert.deepEqual(persistence.loadBuild(), {
        build: { platformId: "rifle", bodyId: "IgstrelBodyRifleDual" },
        extraPacks: ["PackB", "PackA"],
    });
    const storedBuild = JSON.parse(storage.getItem(persistence.keys.build));
    assert.equal(storedBuild.version, BUILD_STORAGE_VERSION);
    assert.ok(typeof storedBuild.savedAt === "string");

    assert.equal(persistence.savePanel({ open: false, collapsed: true, sections: { stats: false, price: true, bad: "x" } }), true);
    assert.deepEqual(persistence.loadPanel(), {
        open: false, collapsed: true, sections: { stats: false, price: true },
    });
    const storedPanel = JSON.parse(storage.getItem(persistence.keys.panel));
    assert.equal(storedPanel.version, PANEL_STORAGE_VERSION);

    // Schema version mismatch resets the build and the panel to defaults.
    storage.setItem(persistence.keys.build, JSON.stringify({
        version: BUILD_STORAGE_VERSION + 1, build: { platformId: "rifle" }, extraPacks: [],
    }));
    assert.equal(persistence.loadBuild(), null);
    storage.setItem(persistence.keys.panel, JSON.stringify({
        version: PANEL_STORAGE_VERSION + 1, panel: { open: false },
    }));
    assert.deepEqual(persistence.loadPanel(), { ...DEFAULT_PANEL_STATE, sections: {} });

    // Broken JSON falls back silently.
    storage.setItem(persistence.keys.build, "{not json");
    assert.equal(persistence.loadBuild(), null);
    storage.setItem(persistence.keys.panel, "[1,2,3]");
    assert.deepEqual(persistence.loadPanel(), { ...DEFAULT_PANEL_STATE, sections: {} });

    // clearAll removes both keys.
    persistence.saveBuild({ build: { platformId: "pistol" }, extraPacks: [] });
    persistence.savePanel({ open: false });
    persistence.clearAll();
    assert.equal(storage.map.has(persistence.keys.build), false);
    assert.equal(storage.map.has(persistence.keys.panel), false);

    // Custom prefix.
    const custom = createWeaponBuilderStorage(createMockStorage(), { prefix: "custom.wb" });
    assert.equal(custom.keys.build, "custom.wb.build");
    assert.equal(custom.keys.panel, "custom.wb.panel");

    // Throwing storage degrades to no-op defaults; null storage is unavailable.
    const throwing = createWeaponBuilderStorage(createThrowingStorage());
    assert.equal(throwing.available(), true);
    assert.equal(throwing.loadBuild(), null);
    assert.equal(throwing.saveBuild({ build: { platformId: "pistol" } }), false);
    assert.deepEqual(throwing.loadPanel(), { ...DEFAULT_PANEL_STATE, sections: {} });
    assert.equal(throwing.savePanel({ open: false }), false);
    const missing = createWeaponBuilderStorage(null);
    assert.equal(missing.available(), false);
    assert.equal(missing.loadBuild(), null);
    assert.equal(missing.saveBuild({ build: {} }), false);
    assert.deepEqual(missing.loadPanel(), { ...DEFAULT_PANEL_STATE, sections: {} });
});

test("build survives reload (build, magazines, batteries, preview ammo and extra packs)", () => {
    const storage = createMockStorage();
    const base = baseState();
    const extra = readRifleKitFixture();

    const vm = createWeaponBuilderVM({ storage });
    vm.setCatalog(base);
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleDual");
    vm.setCaliber("RifleB");
    vm.toggleMod("IgstrelModMuzzle");
    vm.toggleMod("IgstrelModCaliberRifleB");
    vm.setMagazine(1, "IgstrelMagRifleB");
    vm.setAmmo(1, 2, "ArmorPiercing");
    vm.setBattery(1, "NizshiyIgstrel.IgstrelBattery45", 1200);
    vm.setFireMode("Auto");
    vm.setPreviewAmmo("Explosive");
    vm.setAvailablePacks([
        { id: "IgstrelPackRifleD", name: "Rifle Kit", source: "raw", group: "examples", active: false },
        { id: "OtherPack", name: "Other", source: "compiled", group: "mods", active: false },
    ]);
    vm.setExtraPackData("IgstrelPackRifleD", extra);
    vm.setExtraPacks(["IgstrelPackRifleD"]);
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleD");
    vm.setCaliber("RifleD");
    vm.setMagazine(1, "IgstrelMagRifleD");
    vm.setAmmo(1, 2, "PackSpecial");
    assert.equal(vm.toggleMod("IgstrelModCaliberRifleD").ok, true);

    const savedState = vm.getState();
    const savedBuild = structuredClone(savedState.build);
    assert.equal(savedBuild.bodyId, "IgstrelBodyRifleD");
    assert.equal(savedBuild.caliberId, "RifleD");

    const options = savedState.catalogOptions.extraPacks;
    assert.deepEqual(options.map((pack) => [pack.id, pack.name, pack.selected, pack.loaded, pack.available]), [
        ["IgstrelPackRifleD", "Rifle Kit", true, true, true],
        ["OtherPack", "Other", false, false, true],
    ]);

    // Reload: new VM with the same storage.
    const vm2 = createWeaponBuilderVM({ storage });
    assert.equal(vm2.getState().ready, false);
    assert.deepEqual(vm2.getSelectedExtraPacks(), ["IgstrelPackRifleD"]);
    vm2.setCatalog(base);
    // Extra pack data is not loaded yet: the saved build must NOT be clobbered
    // and the storage still holds the pack build.
    assert.equal(vm2.getState().ready, true);
    assert.deepEqual(vm2.getState().deltas.changes, []);
    const persisted = JSON.parse(storage.getItem(vm2.storage.keys.build));
    assert.equal(persisted.build.bodyId, "IgstrelBodyRifleD");
    assert.deepEqual(persisted.extraPacks, ["IgstrelPackRifleD"]);

    // Once the extra pack arrives, the restored build is evaluated and kept.
    vm2.setExtraPackData("IgstrelPackRifleD", extra);
    const restored = vm2.getState();
    assert.deepEqual(restored.build, savedBuild);
    assert.equal(restored.dirty, true);
    assert.deepEqual(restored.deltas.changes, []);
    assert.equal(restored.deltas.cause, "initial");
    // Evaluation of the restored build matches the original.
    assert.deepEqual(restored.stats, savedState.stats);
    assert.equal(restored.energy.total, savedState.energy.total);
    assert.equal(restored.weight.final, savedState.weight.final);
    assert.ok(restored.catalogOptions.extraPacks.find((pack) => pack.id === "IgstrelPackRifleD").loaded);

    // If the selected pack data never arrives, finishRestore() reconciles the
    // saved build against the base catalog instead of holding it forever.
    const storage4 = createMockStorage();
    const vm4a = createWeaponBuilderVM({ storage: storage4 });
    vm4a.setCatalog(base);
    vm4a.setExtraPackData("IgstrelPackRifleD", extra);
    vm4a.setExtraPacks(["IgstrelPackRifleD"]);
    vm4a.setPlatform("rifle");
    vm4a.setBody("IgstrelBodyRifleD");
    vm4a.setCaliber("RifleD");
    const vm4b = createWeaponBuilderVM({ storage: storage4 });
    vm4b.setCatalog(base);
    assert.equal(vm4b.getState().build.bodyId, "IgstrelBodyRifleStd"); // sanitized preview only, not saved
    assert.equal(vm4b.finishRestore().ok, true);
    assert.equal(vm4b.getState().build.bodyId, "IgstrelBodyRifleStd");
    assert.equal(vm4b.finishRestore().changed, false);
    assert.equal(JSON.parse(storage4.getItem(vm4b.storage.keys.build)).build.bodyId, "IgstrelBodyRifleStd");

    // Without the extra pack the build is sanitized like in the game.
    const vm3 = createWeaponBuilderVM({ storage: createMockStorage() });
    vm3.setCatalog(base);
    vm3.setAvailablePacks([{ id: "IgstrelPackRifleD", name: "Rifle Kit", active: false }]);
    vm3.setExtraPackData("IgstrelPackRifleD", extra);
    vm3.setExtraPacks(["IgstrelPackRifleD"]);
    vm3.setPlatform("rifle");
    vm3.setBody("IgstrelBodyRifleD");
    vm3.setCaliber("RifleD");
    vm3.setMagazine(1, "IgstrelMagRifleD");
    vm3.toggleMod("IgstrelModCaliberRifleD");
    assert.ok(vm3.getState().catalog.bodies.IgstrelBodyRifleD);
    // Turn the pack off: body/caliber/mod/mag fall back with warnings.
    assert.equal(vm3.setExtraPacks([]).ok, true);
    const withoutPack = vm3.getState();
    assert.equal(withoutPack.build.platformId, "rifle");
    assert.equal(withoutPack.build.bodyId, "IgstrelBodyRifleStd");
    assert.equal(withoutPack.build.caliberId, "RifleA");
    assert.equal(withoutPack.build.mods.IgstrelModCaliberRifleD, undefined);
    assert.deepEqual(withoutPack.build.magazines, {});
    assert.equal(withoutPack.catalog.bodies.IgstrelBodyRifleD, undefined);
    assert.ok(withoutPack.warnings.some((warning) => warning.code === "body_fallback"));
    assert.equal(withoutPack.catalogOptions.extraPacks[0].selected, false);
    // Extra pack data stays cached and can be selected again.
    assert.equal(withoutPack.catalogOptions.extraPacks[0].loaded, true);
    vm3.setExtraPacks(["IgstrelPackRifleD"]);
    assert.ok(vm3.getState().catalog.bodies.IgstrelBodyRifleD);
});

test("applyPacksCatalog fills extra pack options, merges data and drops missing packs", () => {
    const extra = readRifleKitFixture();
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());

    const applied = vm.applyPacksCatalog({
        ok: true,
        packs: [
            {
                id: "IgstrelPackRifleD", name: "Rifle Kit", source: "raw", group: "examples",
                folder: "rifle-kit", file: "examples/rifle-kit/pack.json", active: false, data: extra,
            },
            {
                id: "NoDataPack", name: "No Data", source: "compiled", group: "mods",
                folder: "NoData", file: null, active: false,
            },
        ],
        missing: ["GonePack"],
    });
    assert.equal(applied.ok, true);
    let state = vm.getState();
    assert.equal(state.catalog.bodies.IgstrelBodyRifleD, undefined);
    let options = state.catalogOptions.extraPacks;
    assert.deepEqual(options.map((pack) => [pack.id, pack.selected, pack.loaded, pack.available]), [
        ["IgstrelPackRifleD", false, true, true],
        ["NoDataPack", false, false, true],
    ]);

    vm.setExtraPacks(["IgstrelPackRifleD", "NoDataPack", "GonePack"]);
    state = vm.getState();
    assert.ok(state.catalog.bodies.IgstrelBodyRifleD);
    options = state.catalogOptions.extraPacks;
    assert.deepEqual(options.map((pack) => [pack.id, pack.selected, pack.loaded, pack.available]), [
        ["IgstrelPackRifleD", true, true, true],
        ["NoDataPack", true, false, true],
        ["GonePack", true, false, false],
    ]);

    // The server reports GonePack as missing: selection drops it, data remains.
    vm.applyPacksCatalog({ ok: true, packs: [], missing: ["GonePack"] });
    state = vm.getState();
    assert.deepEqual(state.extraPacks, ["IgstrelPackRifleD", "NoDataPack"]);
    assert.deepEqual(state.catalogOptions.extraPacks.map((pack) => [pack.id, pack.selected, pack.available]), [
        ["IgstrelPackRifleD", true, true],
        ["NoDataPack", true, true],
    ]);

    // Non-object payloads are rejected safely.
    assert.deepEqual(vm.applyPacksCatalog(null), { ok: false, reason: "invalid_payload" });
});
