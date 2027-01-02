import assert from "node:assert/strict";
import { test } from "node:test";
import {
    allocate,
    ammoEffects,
    applyShotModifiers,
    batteryHotSwap,
    collectModifiers,
    computeEffective,
    computeWeight,
    derivedMetrics,
    energyPlan,
    evaluateBuild,
    finalizeEffective,
    finalizeStat,
    getBodyRules,
    getBodySlots,
    getFireModes,
    isFireModeSupported,
    magazineWeight,
    modAvailability,
    priceBreakdown,
    resolvePierceCount,
    roundFloat,
    roundInt,
    roundWeight,
    sanitizeBuild,
    shotCost,
    swapDuration,
} from "../src/ui/public/modules/weapon-builder/calc.js";
import { AMMO_EFFECT_DEFAULTS, buildCatalog } from "../src/ui/public/modules/weapon-builder/data.js";
import { loadBaseState } from "../src/base/state.js";
import { repoRoot } from "./helpers.js";

let cachedBase = null;
function baseState() {
    if (!cachedBase) cachedBase = loadBaseState(repoRoot);
    return cachedBase;
}
let cachedCatalog = null;
function baseCatalog() {
    if (!cachedCatalog) cachedCatalog = buildCatalog({ base: baseState() });
    return cachedCatalog;
}

/** Clone the base catalog and add one synthetic mod (edge cases). */
function catalogWithMod(definition) {
    const catalog = structuredClone(baseCatalog());
    const mod = {
        id: definition.id,
        name: { ru: definition.id, en: definition.id },
        descriptionKey: null,
        itemType: `NizshiyIgstrel.${definition.id}`,
        weight: 0.1,
        slotType: "mod",
        branch: "test",
        branchKey: null,
        requiresAll: [],
        requiresAny: [],
        conflicts: [],
        exclusiveGroup: null,
        platforms: null,
        compatibleBodies: null,
        compatibleCalibers: null,
        hotSwap: false,
        fieldTool: "none",
        modifiers: {},
        grants: {},
        caliberId: null,
        stationPrice: 0,
        source: "test",
        packId: null,
        ...definition,
    };
    catalog.mods[mod.id] = mod;
    catalog.modOrder.push(mod.id);
    return catalog;
}

/* ------------------------------ helpers / modifiers ------------------------------ */

test("rounding helpers match Lua (int floor(v+0.5), float 0.001, weight 0.001)", () => {
    assert.equal(roundInt(2.5), 3);
    assert.equal(roundInt(2.4999), 2);
    assert.equal(roundInt(-0.5), 0);
    assert.equal(roundFloat(1.2345), 1.235);
    assert.equal(roundFloat(1.2344), 1.234);
    assert.equal(roundWeight(0.46), 0.46);
    assert.equal(roundWeight(0.4115), 0.412);
    assert.equal(roundWeight("0.3"), 0.3);
    assert.equal(roundWeight(null), 0);
});

test("collectModifiers: body + installed mods, percent vs flat keys", () => {
    const catalog = baseCatalog();
    const mods = collectModifiers(catalog, {
        bodyId: "IgstrelBodyRifleDual",
        mods: { IgstrelModEmitterTuned: true, IgstrelModCoilOverdrive: true },
    });
    assert.equal(mods.energyPercent.percent, 5 + 20 + 40);
    assert.equal(mods.damagePercent.percent, 5);
    assert.equal(mods.weightPercent.percent, 10);
    assert.equal(mods.magSwapSpeedPercent.percent, 10);
    // Body only.
    const bodyOnly = collectModifiers(catalog, { bodyId: "IgstrelBodyPistolStd", mods: {} });
    assert.equal(bodyOnly.aimingTimePercent.percent, -5);
    assert.equal(bodyOnly.energyPercent.percent, -10);

    // Flat keys go to `flat`, everything else to `percent`.
    const edge = catalogWithMod({
        id: "TestFlat",
        modifiers: { energyFlat: -30, weightFlat: 0.25, damagePercent: 10, energyPercent: 5 },
    });
    const flatMods = collectModifiers(edge, { bodyId: "IgstrelBodyRifleStd", mods: { TestFlat: true } });
    assert.equal(flatMods.energyFlat.flat, -30);
    assert.equal(flatMods.weightFlat.flat, 0.25);
    assert.equal(flatMods.energyFlat.percent, 0);
    assert.equal(flatMods.damagePercent.percent, 10);
    assert.equal(flatMods.energyPercent.percent, 5);
});

test("computeEffective + finalize: applyPercent + flat, rounding and PARAMS clamps", () => {
    const catalog = baseCatalog();
    const base = catalog.weaponStats.rifle;
    const mods = collectModifiers(catalog, {
        bodyId: "IgstrelBodyRifleStd",
        mods: { IgstrelModMuzzle: true, IgstrelModScope: true, IgstrelModStock: true },
    });
    const raw = computeEffective(base, mods);
    // Rifle Std: recoil -5%, aiming +5%, range +5%; Muzzle damage +5%; Scope aiming -10%; Stock recoil -15%.
    assert.ok(Math.abs(raw.recoilDelay - 22 * 0.8) < 1e-9);
    assert.ok(Math.abs(raw.aimingTime - 40 * 0.95) < 1e-9);
    assert.ok(Math.abs(raw.minDamage - 1.2 * 1.05) < 1e-9);
    assert.ok(Math.abs(raw.maxRange - 28 * 1.05) < 1e-9);
    const stats = finalizeEffective(raw);
    assert.equal(stats.recoilDelay, 18); // floor(17.6 + 0.5)
    assert.equal(stats.aimingTime, 38);
    assert.equal(stats.minDamage, 1.26);
    assert.equal(stats.maxRange, 29.4);

    // Clamps.
    assert.equal(finalizeStat("minDamage", -5), 0.01);
    assert.equal(finalizeStat("maxDamage", 0), 0.01);
    assert.equal(finalizeStat("hitChance", 250), 100);
    assert.equal(finalizeStat("hitChance", -3), 1);
    assert.equal(finalizeStat("criticalChance", -20), 0);
    assert.equal(finalizeStat("criticalChance", 150), 100);
    assert.equal(finalizeStat("minAngle", 1.5), 1);
    assert.equal(finalizeStat("minAngle", -0.5), 0);
    assert.equal(finalizeStat("critDmgMultiplier", 0.5), 1);
    assert.equal(finalizeStat("recoilDelay", -1), 4);
    assert.equal(finalizeStat("aimingTime", 2), 10);
    assert.equal(finalizeStat("conditionMax", 0), 1);
    assert.equal(finalizeStat("conditionLowerChance", 0), 1);
    assert.equal(finalizeStat("soundRadius", -10), 0);
    assert.equal(finalizeStat("soundGain", -1), 0);
    assert.equal(finalizeStat("maxRange", 0.5), 1);
    assert.equal(finalizeStat("minRange", -1), 0);
    assert.equal(finalizeStat("knockdownMod", -1), 0);
    assert.equal(finalizeStat("pushBackMod", -1), 0);
});

/* ------------------------------ weight ------------------------------ */

test("magazineWeight: baseWeight + ammo * caliber weightPerRound, 3-decimal rounding", () => {
    const catalog = baseCatalog();
    assert.equal(magazineWeight(catalog, "IgstrelMagRifleA", 0), 0.4);
    assert.equal(magazineWeight(catalog, "IgstrelMagRifleA", 3), 0.49);
    assert.equal(magazineWeight(catalog, "IgstrelMagPistol", 5), 0.4);
    assert.equal(magazineWeight(catalog, "IgstrelMagPistolExt", 3), 0.51);
    assert.equal(magazineWeight(catalog, "IgstrelMagRifleB", 2), 0.46);
    assert.equal(magazineWeight(catalog, "IgstrelMagRifleB", 3), 0.49);
    assert.equal(magazineWeight(catalog, "NoSuchMag", 5), 0);
});

test("computeWeight: base + body + mods + mags(+ammo) + batteries, percent/flat, min 0.1, 0.01 round", () => {
    const catalog = baseCatalog();
    // Rifle Dual full build from the parity fixtures.
    const full = computeWeight(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        mods: {
            IgstrelModEmitterTuned: true,
            IgstrelModCoilOverdrive: true,
            IgstrelModStabilizer: true,
            IgstrelModCaliberRifleB: true,
            IgstrelModMuzzle: true,
            IgstrelModScope: true,
            IgstrelModStock: true,
        },
        magazines: {
            1: { magId: "IgstrelMagRifleB", ammo: 2, ammoType: "Simple" },
            2: { magId: "IgstrelMagRifleB", ammo: 3, ammoType: "ArmorPiercing" },
        },
        batteries: {
            1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 1000 },
            2: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 0 },
        },
    });
    assert.ok(Math.abs(full.subtotal - 6.35) < 1e-9);
    assert.equal(full.percent, 10);
    assert.equal(full.flat, 0);
    assert.equal(full.final, 6.99); // 6.35 * 1.1 = 6.985 -> 6.99
    assert.ok(Math.abs(full.breakdown.weapon - 2.2) < 1e-9);
    assert.ok(Math.abs(full.breakdown.body - 1.2) < 1e-9);
    assert.ok(Math.abs(full.breakdown.mods - 1.3) < 1e-9);
    assert.ok(Math.abs(full.breakdown.magazines - 0.95) < 1e-9);
    assert.ok(Math.abs(full.breakdown.batteries - 0.7) < 1e-9);

    // Weight flat + percent and the 0.1 minimum.
    const flatCatalog = catalogWithMod({
        id: "TestWeight",
        weight: 0.1,
        modifiers: { weightPercent: -100, weightFlat: -5 },
    });
    const light = computeWeight(flatCatalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        mods: { TestWeight: true },
    });
    assert.equal(light.percent, 10 - 100);
    assert.equal(light.flat, -5);
    assert.equal(light.final, 0.1);

    // Negative percent without going below minimum.
    const pistolDual = computeWeight(catalog, { platformId: "pistol", bodyId: "IgstrelBodyPistolDual", mods: {} });
    assert.equal(pistolDual.subtotal, 1.8 + 0.7);
    assert.equal(pistolDual.percent, -5);
    assert.equal(pistolDual.final, 2.38); // 2.5 * 0.95 = 2.375 -> 2.38
});

/* ------------------------------ energy ------------------------------ */

test("shotCost: body + mods energy percent/flat, MIN_SHOT_COST clamp, config overrides", () => {
    const catalog = baseCatalog();
    assert.equal(shotCost(catalog, { bodyId: "IgstrelBodyPistolStd", mods: {} }), 90);
    assert.equal(shotCost(catalog, { bodyId: "IgstrelBodyPistolDual", mods: {} }), 100);
    assert.equal(shotCost(catalog, {
        bodyId: "IgstrelBodyRifleDual",
        mods: { IgstrelModEmitterTuned: true, IgstrelModEmitterAP: true },
    }), 150); // 5 + 20 + 25 = +50%
    assert.equal(shotCost(catalog, {
        bodyId: "IgstrelBodyPistolStd",
        mods: { IgstrelModEmitterEco: true },
    }), 75); // -25%

    const flatCatalog = catalogWithMod({ id: "TestEnergyFlat", modifiers: { energyFlat: -35 } });
    assert.equal(shotCost(flatCatalog, { bodyId: "IgstrelBodyPistolDual", mods: { TestEnergyFlat: true } }), 65);

    const minCatalog = catalogWithMod({ id: "TestCheap", modifiers: { energyPercent: -95, energyFlat: -50 } });
    assert.equal(shotCost(minCatalog, { bodyId: "IgstrelBodyPistolDual", mods: { TestCheap: true } }), 10);

    const customConfig = structuredClone(catalog);
    customConfig.config.BASE_SHOT_COST = 50;
    customConfig.config.MIN_SHOT_COST = 20;
    assert.equal(shotCost(customConfig, { bodyId: "IgstrelBodyPistolStd", mods: {} }), 45);
    const customMin = catalogWithMod({ id: "TestCheap2", modifiers: { energyPercent: -95 } });
    customMin.config.MIN_SHOT_COST = 25;
    assert.equal(shotCost(customMin, { bodyId: "IgstrelBodyPistolDual", mods: { TestCheap2: true } }), 25);
});

test("allocate: IgstrelEnergy.selfTest cases", () => {
    const cases = [
        [[3000], 100, [100]],
        [[3000], 3000, [3000]],
        [[3000], 3001, null],
        [[3000, 1000], 2500, [1500, 1000]],
        [[3000, 1000], 4000, [3000, 1000]],
        [[5, 5], 15, null],
        [[0, 0], 1, null],
        [[0, 10], 10, [0, 10]],
        [[101, 101], 101, [51, 50]],
        [[100, 100, 100], 100, [34, 33, 33]],
        [[1, 100], 5, [1, 4]],
        [[5, 5, 5], 12, [4, 4, 4]],
        [[10, 10, 10], 25, [9, 8, 8]],
        [[1, 1, 100], 10, [1, 1, 8]],
        [[10, 10, 10], 0, [0, 0, 0]],
        [[0], 0, [0]],
    ];
    for (const [charges, cost, expected] of cases) {
        assert.deepEqual(allocate(charges, cost), expected, `charges=${charges} cost=${cost}`);
    }
    assert.equal(allocate([], 10), null);
    assert.equal(allocate([10], -1), null);
    assert.deepEqual(allocate([10], 10.9), [10]); // floor(cost)
    assert.deepEqual(allocate([10.9, 5], 10), [5, 5]);
});

test("energyPlan: builtin + batteries with partial charge, shots/remainder/allocation", () => {
    const catalog = baseCatalog();
    const plan = energyPlan(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolDual",
        mods: {},
        batteries: {
            1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 2000 },
        },
    });
    assert.equal(plan.cost, 100);
    assert.equal(plan.sources.length, 2);
    assert.deepEqual(plan.sources[0], {
        id: "builtin", kind: "builtin", capacity: 3000, charge: 3000,
    });
    assert.equal(plan.sources[1].batteryId, "NizshiyIgstrel.IgstrelBattery45");
    assert.equal(plan.sources[1].capacity, 4500);
    assert.equal(plan.sources[1].charge, 2000);
    assert.equal(plan.total, 5000);
    assert.equal(plan.shots, 50);
    assert.equal(plan.remainder, 0);
    assert.equal(plan.canFire, true);
    assert.deepEqual(plan.firstShot, [50, 50]);

    // Partial charge clamped to capacity, no battery slots on PistolStd.
    const clamped = energyPlan(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleStd",
        mods: {},
        batteries: {
            1: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 99999 },
            2: { batteryId: "NizshiyIgstrel.IgstrelBattery30", charge: 1000 },
        },
    });
    assert.equal(clamped.sources.length, 2);
    assert.equal(clamped.sources[1].charge, 1500);
    // Rifle Std cost = 100 * (1 + 0) = 100.
    assert.equal(clamped.cost, 100);
    assert.equal(clamped.total, 4500);
    assert.equal(clamped.shots, 45);
    assert.equal(clamped.remainder, 0);

    // Empty builtin (cost overrides only in tests) -> cannot fire.
    const noBattery = energyPlan(catalog, { platformId: "pistol", bodyId: "IgstrelBodyPistolStd", mods: {} }, 5000);
    assert.equal(noBattery.total, 3000);
    assert.equal(noBattery.shots, 0);
    assert.equal(noBattery.canFire, false);
    assert.equal(noBattery.firstShot, null);
});

/* ------------------------------ magazines / R swap ------------------------------ */

test("swapDuration: round(base*(1+percent/100)), min ticks, defaults and config overrides", () => {
    const catalog = baseCatalog();
    // PistolDual: -10% => 25*0.9 = 22.5 -> 23.
    const fast = swapDuration(catalog, { bodyId: "IgstrelBodyPistolDual", mods: {} });
    assert.deepEqual(fast, { ticks: 23, percent: -10 });
    // RifleDual: +10% => 27.5 -> 28.
    const slow = swapDuration(catalog, { bodyId: "IgstrelBodyRifleDual", mods: {} });
    assert.deepEqual(slow, { ticks: 28, percent: 10 });
    // Default: 25.
    assert.deepEqual(swapDuration(catalog, { bodyId: "IgstrelBodyPistolStd", mods: {} }), { ticks: 25, percent: 0 });

    const slowCatalog = catalogWithMod({ id: "TestSwap", modifiers: { magSwapSpeedPercent: -95 } });
    const clamped = swapDuration(slowCatalog, { bodyId: "IgstrelBodyRifleStd", mods: { TestSwap: true } });
    assert.equal(clamped.percent, -95);
    assert.equal(clamped.ticks, 5);

    const custom = structuredClone(catalog);
    custom.config.MAG_SWAP_BASE_TICKS = 40;
    custom.config.MAG_SWAP_MIN_TICKS = 10;
    assert.equal(swapDuration(custom, { bodyId: "IgstrelBodyPistolStd", mods: {} }).ticks, 40);
    assert.equal(swapDuration(custom, { bodyId: "IgstrelBodyPistolDual", mods: {} }).ticks, 36);
});

/* ------------------------------ ammo effects / pierce / shot ------------------------------ */

test("ammoEffects: defaults, own effects, extends chain (oldest first), cycle safety, type checks", () => {
    const catalog = baseCatalog();
    assert.deepEqual(ammoEffects(catalog, "Simple"), {
        ...AMMO_EFFECT_DEFAULTS,
        ...catalog.ammoDefaults,
        stickChance: 60,
        stickSurviveChance: 35,
    });
    assert.equal(ammoEffects(catalog, "Explosive").explosionRadius, 2);
    assert.equal(ammoEffects(catalog, "Explosive").explosionDamagePercent, 45);
    assert.equal(ammoEffects(catalog, "ArmorPiercing").damagePercent, -20);
    assert.equal(ammoEffects(catalog, "ArmorPiercing").pierceFromCaliber, true);
    assert.equal(ammoEffects(catalog, "ArmorPiercing").armorIgnorePercent, 100);
    assert.deepEqual(ammoEffects(catalog, "NoSuchType"), { ...AMMO_EFFECT_DEFAULTS, ...catalog.ammoDefaults });

    const extended = structuredClone(catalog);
    extended.ammoTypes.ExplosiveHeavy = {
        id: "ExplosiveHeavy",
        extends: "Explosive",
        effects: { damagePercent: 25, stickChance: "not-a-number", unknownKey: 5 },
    };
    extended.ammoTypes.GrandChild = {
        id: "GrandChild",
        extends: "ExplosiveHeavy",
        effects: { igniteChance: 10 },
    };
    const merged = ammoEffects(extended, "GrandChild");
    assert.equal(merged.damagePercent, 25); // ExplosiveHeavy overrides Explosive (+10)
    assert.equal(merged.stickChance, 100); // invalid override ignored, inherited from Explosive
    assert.equal(merged.igniteChance, 10);
    assert.equal(merged.explosionRadius, 2);
    assert.equal(Object.hasOwn(merged, "unknownKey"), false);

    // Cycle: A extends B, B extends A — terminates, applies both once.
    extended.ammoTypes.CycleA = { id: "CycleA", extends: "CycleB", effects: { damagePercent: 5 } };
    extended.ammoTypes.CycleB = { id: "CycleB", extends: "CycleA", effects: { damagePercent: 7 } };
    const cycle = ammoEffects(extended, "CycleA");
    assert.equal(typeof cycle.damagePercent, "number");
    assert.ok(cycle.damagePercent === 5 || cycle.damagePercent === 7);
});

test("resolvePierceCount: pierceTargets, pierceFromCaliber fallback, rounding and clamp", () => {
    const catalog = baseCatalog();
    assert.equal(resolvePierceCount(catalog, "RifleC", { pierceTargets: 0, pierceFromCaliber: false }), 0);
    assert.equal(resolvePierceCount(catalog, "RifleA", { pierceTargets: 3 }), 3);
    assert.equal(resolvePierceCount(catalog, "RifleC", { pierceTargets: 0, pierceFromCaliber: true }), 4);
    assert.equal(resolvePierceCount(catalog, "Pistol", { pierceTargets: 0, pierceFromCaliber: true }), 1);
    assert.equal(resolvePierceCount(catalog, "RifleC", { pierceTargets: 2, pierceFromCaliber: true }), 2);
    assert.equal(resolvePierceCount(catalog, "RifleC", { pierceTargets: 2.4 }), 2);
    assert.equal(resolvePierceCount(catalog, "RifleC", { pierceTargets: 2.5 }), 3);
    assert.equal(resolvePierceCount(catalog, "RifleC", { pierceTargets: -2, pierceFromCaliber: true }), 4);
    assert.equal(resolvePierceCount(catalog, "NoSuchCaliber", { pierceTargets: 0, pierceFromCaliber: true }), 0);
});

test("applyShotModifiers: damage/knockdown/pushback scaling, clamps, pierce, alwaysKnockdown", () => {
    const catalog = baseCatalog();
    const stats = { minDamage: 1.0, maxDamage: 2.0, knockdownMod: 4, pushBackMod: 0.4 };
    const explosive = applyShotModifiers(stats, catalog, "RifleA", {
        damagePercent: 10,
        knockdownPercent: 50,
        pushBackPercent: 25,
        alwaysKnockdown: true,
    });
    assert.ok(Math.abs(explosive.minDamage - 1.1) < 1e-9);
    assert.ok(Math.abs(explosive.maxDamage - 2.2) < 1e-9);
    assert.equal(explosive.knockdownMod, 6);
    assert.equal(explosive.pushBackMod, 0.5);
    assert.equal(explosive.alwaysKnockdown, true);
    assert.equal(explosive.maxHitCount, 1);

    const armorPiercing = applyShotModifiers(stats, catalog, "RifleB", {
        ...ammoEffects(catalog, "ArmorPiercing"),
    });
    assert.ok(Math.abs(armorPiercing.minDamage - 0.8) < 1e-9);
    assert.ok(Math.abs(armorPiercing.maxDamage - 1.6) < 1e-9);
    assert.equal(armorPiercing.pierce, 3);
    assert.equal(armorPiercing.maxHitCount, 3);
    assert.equal(armorPiercing.alwaysKnockdown, false);

    // Negative damage percent floors at 0.01; negative percent mods floor at 0.
    const weak = applyShotModifiers(stats, catalog, "Pistol", { damagePercent: -99, knockdownPercent: -100, pushBackPercent: -100 });
    assert.ok(Math.abs(weak.minDamage - 0.01) < 1e-9);
    assert.ok(Math.abs(weak.maxDamage - 0.02) < 1e-9);
    assert.equal(weak.knockdownMod, 0);
    assert.equal(weak.pushBackMod, 0);
});

/* ------------------------------ body helpers ------------------------------ */

test("body slots/rules: defaults, fire modes, battery hot-swap grant", () => {
    const catalog = baseCatalog();
    assert.deepEqual(getBodySlots(catalog, "IgstrelBodyRifleDual"), {
        magazine: 2, battery: 2, mod: 4, muzzle: 1, scope: 1, stock: 1,
    });
    assert.deepEqual(getBodySlots(catalog, "NoSuchBody"), { magazine: 0, battery: 0, mod: 0 });
    assert.deepEqual(getBodyRules(catalog, "NoSuchBody"), {
        allowLoadedMagSwap: false, batteryHotSwap: false, fireModes: ["Single"],
    });
    assert.deepEqual(getFireModes(catalog, "IgstrelBodyRifleDual"), ["Single", "Auto"]);
    assert.equal(isFireModeSupported(catalog, "IgstrelBodyRifleDual", "Auto"), true);
    assert.equal(isFireModeSupported(catalog, "IgstrelBodyRifleStd", "Auto"), false);
    assert.equal(isFireModeSupported(catalog, "IgstrelBodyRifleDual", "Burst"), false);

    assert.equal(batteryHotSwap(catalog, { bodyId: "IgstrelBodyRifleDual", mods: {} }), true);
    assert.equal(batteryHotSwap(catalog, { bodyId: "IgstrelBodyPistolStd", mods: {} }), false);
    assert.equal(batteryHotSwap(catalog, {
        bodyId: "IgstrelBodyPistolStd",
        mods: { IgstrelModBatteryHotSwap: true },
    }), true);

    const weird = structuredClone(catalog);
    weird.bodies.IgstrelBodyRifleStd.rules.fireModes = ["Burst", "Auto", "Auto"];
    assert.deepEqual(getBodyRules(weird, "IgstrelBodyRifleStd").fireModes, ["Single", "Auto"]);
});

/* ------------------------------ sanitization ------------------------------ */

test("sanitizeBuild: valid build is kept unchanged", () => {
    const catalog = baseCatalog();
    const raw = {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleB",
        fireMode: "Auto",
        mods: {
            IgstrelModEmitterTuned: true,
            IgstrelModCoilOverdrive: true,
            IgstrelModStabilizer: true,
            IgstrelModCaliberRifleB: true,
            IgstrelModMuzzle: true,
            IgstrelModScope: true,
            IgstrelModStock: true,
        },
        magazines: {
            1: { magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 2 },
            2: { magId: "IgstrelMagRifleB", ammoType: "ArmorPiercing", ammo: 3 },
        },
        batteries: {
            1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 1000 },
            2: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 0 },
        },
        previewAmmoType: "Explosive",
    };
    const { build, warnings, changed } = sanitizeBuild(catalog, raw);
    assert.equal(changed, false);
    assert.deepEqual(warnings, []);
    assert.deepEqual(build.mods, raw.mods);
    assert.deepEqual(build.magazines, raw.magazines);
    assert.deepEqual(build.batteries, raw.batteries);
    assert.equal(build.caliberId, "RifleB");
    assert.equal(build.previewAmmoType, "Explosive");
});

test("sanitizeBuild: platform/body/caliber fallbacks and their warnings", () => {
    const catalog = baseCatalog();
    const noPlatform = sanitizeBuild(catalog, { platformId: "tank" });
    assert.equal(noPlatform.build.platformId, "pistol");
    assert.equal(noPlatform.build.bodyId, "IgstrelBodyPistolStd");
    assert.equal(noPlatform.build.caliberId, "Pistol");
    assert.ok(noPlatform.warnings.some((w) => w.code === "platform_fallback"));
    assert.deepEqual(noPlatform.warnings.map((w) => w.code), ["platform_fallback"]);
    assert.equal(noPlatform.changed, true);

    // Body of another platform falls back to platform default.
    const wrongBody = sanitizeBuild(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleA",
    });
    assert.equal(wrongBody.build.bodyId, "IgstrelBodyPistolStd");
    assert.equal(wrongBody.build.caliberId, "Pistol");
    assert.ok(wrongBody.warnings.some((w) => w.code === "body_fallback" && w.to === "IgstrelBodyPistolStd"));

    // Unsupported caliber falls back to the first body caliber.
    const wrongCaliber = sanitizeBuild(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "RifleC",
    });
    assert.equal(wrongCaliber.build.caliberId, "Pistol");
    assert.ok(wrongCaliber.warnings.some((w) => w.code === "caliber_fallback"));
    assert.equal(wrongCaliber.changed, true);
});

test("sanitizeBuild: incompatible mods, unknown mods, slot limits, slot type checks", () => {
    const catalog = baseCatalog();
    const result = sanitizeBuild(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "Pistol",
        // AP is rifle-only, unknown mod doesn't exist, 3 mods for 2 mod slots,
        // 2 muzzle attachments for 1 muzzle slot, fake flag value.
        mods: {
            IgstrelModEmitterAP: true,
            NoSuchMod: true,
            IgstrelModEmitterTuned: true,
            IgstrelModCoilEfficient: true,
            IgstrelModBatteryHotSwap: true,
            IgstrelModMuzzle: true,
            IgstrelModStabilizer: true,
            IgstrelModScope: "yes",
        },
    });
    const reasons = result.warnings.map((w) => `${w.modId}:${w.reason}`);
    assert.ok(reasons.includes("NoSuchMod:unknown_mod"));
    assert.ok(reasons.includes("IgstrelModEmitterAP:incompatible_body"));
    assert.ok(reasons.includes("IgstrelModScope:invalid_flag"));
    // Order: Tuned, CoilEfficient, BatteryHotSwap keep 2 mod slots (Stabilizer is 3rd -> slot_full).
    assert.ok(reasons.includes("IgstrelModStabilizer:slot_full"));
    assert.ok(reasons.includes("IgstrelModBatteryHotSwap:slot_full"));
    assert.deepEqual(Object.keys(result.build.mods), [
        "IgstrelModEmitterTuned",
        "IgstrelModCoilEfficient",
        "IgstrelModMuzzle",
    ]);
    assert.equal(result.changed, true);
});

test("sanitizeBuild: requirements, conflicts, exclusiveGroup and caliber mods", () => {
    const catalog = baseCatalog();
    // EmitterAP requires EmitterTuned; without it -> removed.
    const missingReq = sanitizeBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleStd",
        caliberId: "RifleA",
        mods: { IgstrelModEmitterAP: true },
    });
    assert.deepEqual(missingReq.build.mods, {});
    assert.ok(missingReq.warnings.some((w) => w.modId === "IgstrelModEmitterAP" && w.reason === "missing_requirement"));

    // EmitterTuned conflicts with EmitterEco (and exclusiveGroup emitter): later in ORDER (Eco) dropped.
    const conflict = sanitizeBuild(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "Pistol",
        mods: { IgstrelModEmitterTuned: true, IgstrelModEmitterEco: true },
    });
    assert.deepEqual(conflict.build.mods, { IgstrelModEmitterTuned: true });
    assert.ok(conflict.warnings.some((w) => w.modId === "IgstrelModEmitterEco" && w.reason === "conflict"));

    // Caliber mod sets caliber (RifleB), other caliber mod conflicts (RifleC later -> dropped).
    const caliberMod = sanitizeBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleA",
        mods: { IgstrelModCaliberRifleB: true, IgstrelModCaliberRifleC: true },
    });
    assert.equal(caliberMod.build.caliberId, "RifleB");
    assert.deepEqual(caliberMod.build.mods, { IgstrelModCaliberRifleB: true });
    assert.ok(caliberMod.warnings.some((w) => w.modId === "IgstrelModCaliberRifleC" && w.reason === "conflict"));

    // Caliber mod unsupported by body -> removed; body with only RifleA/RifleB not compatible with RifleC.
    const badCaliberBody = sanitizeBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleStd",
        caliberId: "RifleA",
        mods: { IgstrelModCaliberRifleC: true },
    });
    assert.equal(badCaliberBody.build.caliberId, "RifleA");
    assert.deepEqual(badCaliberBody.build.mods, {});

    // compatibleCalibers: mod requiring P2 (from pack fixture) is dropped when caliber is not P2.
    const withCompatible = structuredClone(catalog);
    withCompatible.mods.IgstrelModCaliberOnly = {
        ...withCompatible.mods.IgstrelModStabilizer,
        id: "IgstrelModCaliberOnly",
        compatibleCalibers: ["RifleC"],
        exclusiveGroup: null,
    };
    withCompatible.modOrder.push("IgstrelModCaliberOnly");
    const dropped = sanitizeBuild(withCompatible, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleA",
        mods: { IgstrelModCaliberOnly: true },
    });
    assert.deepEqual(dropped.build.mods, {});
    assert.ok(dropped.warnings.some((w) => w.modId === "IgstrelModCaliberOnly" && w.reason === "incompatible_caliber"));

    // RequiresAny: synthetic mod with requiresAny [Eco, Tuned] is satisfied by Tuned.
    const withAny = structuredClone(catalog);
    withAny.mods.IgstrelModAny = {
        ...withAny.mods.IgstrelModStabilizer,
        id: "IgstrelModAny",
        requiresAny: ["IgstrelModEmitterEco", "IgstrelModEmitterTuned"],
        exclusiveGroup: null,
    };
    withAny.modOrder.push("IgstrelModAny");
    const anyOk = sanitizeBuild(withAny, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "Pistol",
        mods: { IgstrelModEmitterTuned: true, IgstrelModAny: true },
    });
    assert.deepEqual(Object.keys(anyOk.build.mods).sort(), ["IgstrelModAny", "IgstrelModEmitterTuned"]);
    const anyMissing = sanitizeBuild(withAny, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "Pistol",
        mods: { IgstrelModAny: true },
    });
    assert.deepEqual(anyMissing.build.mods, {});
});

test("sanitizeBuild: fire mode, magazines, batteries, preview ammo", () => {
    const catalog = baseCatalog();
    const result = sanitizeBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleA",
        fireMode: "Burst",
        previewAmmoType: "NoSuchAmmo",
        mods: {},
        magazines: {
            1: { magId: "IgstrelMagRifleA", ammoType: "Simple", ammo: 999 }, // clamped to capacity 3
            2: { magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 1 }, // wrong caliber -> removed
            3: { magId: "IgstrelMagRifleA", ammoType: "Simple", ammo: 1 }, // no such slot -> dropped
        },
        batteries: {
            1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 99999 }, // clamped to 4500
            2: { batteryId: "NoSuchBattery", charge: 100 },
            3: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 100 }, // no battery slot 3
        },
    });
    assert.equal(result.build.fireMode, "Single");
    assert.ok(result.warnings.some((w) => w.code === "fire_mode_fallback"));
    assert.equal(result.build.previewAmmoType, "Simple");
    assert.ok(result.warnings.some((w) => w.code === "preview_ammo_fallback"));
    assert.deepEqual(result.build.magazines, {
        1: { magId: "IgstrelMagRifleA", ammoType: "Simple", ammo: 3 },
    });
    assert.ok(result.warnings.some((w) => w.code === "magazine_removed" && w.reason === "incompatible_caliber"));
    assert.deepEqual(result.build.batteries, {
        1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 4500 },
    });
    assert.ok(result.warnings.some((w) => w.code === "battery_removed" && w.reason === "unknown_battery"));

    // Unknown ammo type with rounds -> magazine emptied; ammo 0 clears type.
    const ammoResult = sanitizeBuild(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolDual",
        caliberId: "Pistol",
        magazines: {
            1: { magId: "IgstrelMagPistol", ammoType: "NoSuchType", ammo: 4 },
            2: { magId: "IgstrelMagPistolExt", ammoType: "Simple", ammo: 0 },
        },
    });
    assert.deepEqual(ammoResult.build.magazines[1], { magId: "IgstrelMagPistol", ammoType: null, ammo: 0 });
    assert.ok(ammoResult.warnings.some((w) => w.code === "ammo_cleared"));
    assert.deepEqual(ammoResult.build.magazines[2], { magId: "IgstrelMagPistolExt", ammoType: null, ammo: 0 });

    // Changing caliber removes magazines of the old caliber.
    const caliberSwitch = sanitizeBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleB",
        mods: { IgstrelModCaliberRifleB: true },
        magazines: {
            1: { magId: "IgstrelMagRifleA", ammoType: "Simple", ammo: 3 },
            2: { magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 2 },
        },
    });
    assert.equal(caliberSwitch.build.caliberId, "RifleB");
    assert.deepEqual(caliberSwitch.build.magazines, {
        2: { magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 2 },
    });

    // Battery without explicit charge gets full capacity.
    const fullBattery = sanitizeBuild(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolDual",
        caliberId: "Pistol",
        batteries: { 1: { batteryId: "NizshiyIgstrel.IgstrelBattery15" } },
    });
    assert.deepEqual(fullBattery.build.batteries, {
        1: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 1500 },
    });
});

/* ------------------------------ mod availability ------------------------------ */

test("modAvailability: reasons match IgstrelInstall.canInstall", () => {
    const catalog = baseCatalog();
    const build = sanitizeBuild(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "Pistol",
        mods: { IgstrelModEmitterTuned: true, IgstrelModMuzzle: true },
    }).build;
    assert.deepEqual(modAvailability(catalog, build, "NoSuchMod"), { ok: false, reason: "unknown_mod" });
    assert.deepEqual(modAvailability(catalog, build, "IgstrelModEmitterTuned"), { ok: false, reason: "already_installed" });
    assert.equal(modAvailability(catalog, build, "IgstrelModEmitterAP").reason, "incompatible_body");
    assert.equal(modAvailability(catalog, build, "IgstrelModCaliberRifleB").reason, "incompatible_body");
    assert.equal(modAvailability(catalog, build, "IgstrelModEmitterEco").reason, "conflict");
    // Second muzzle attachment: slot full.
    const twoMuzzles = structuredClone(catalog);
    twoMuzzles.mods.IgstrelModMuzzleB = {
        ...twoMuzzles.mods.IgstrelModMuzzle,
        id: "IgstrelModMuzzleB",
        itemType: "NizshiyIgstrel.IgstrelModMuzzleB",
    };
    twoMuzzles.modOrder.push("IgstrelModMuzzleB");
    assert.deepEqual(modAvailability(twoMuzzles, build, "IgstrelModMuzzleB"), {
        ok: false, reason: "slot_full", detail: "muzzle",
    });
    // AP without Tuned: missing requirement (on rifle body where AP is compatible).
    const rifle = sanitizeBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleStd",
        caliberId: "RifleA",
        mods: {},
    }).build;
    assert.deepEqual(modAvailability(catalog, rifle, "IgstrelModEmitterAP"), {
        ok: false, reason: "missing_requirement", detail: "IgstrelModEmitterTuned",
    });
    assert.deepEqual(modAvailability(catalog, rifle, "IgstrelModEmitterTuned"), { ok: true, reason: "ok" });
    assert.deepEqual(modAvailability(catalog, rifle, "IgstrelModCoilOverdrive"), {
        ok: false, reason: "missing_requirement", detail: "IgstrelModEmitterTuned",
    });

    // Slot unavailable: synthetic mod on a slot the body does not define.
    const noSlot = structuredClone(catalog);
    noSlot.mods.IgstrelModBayonet = {
        ...noSlot.mods.IgstrelModStabilizer,
        id: "IgstrelModBayonet",
        slotType: "bayonet",
        exclusiveGroup: null,
    };
    noSlot.modOrder.push("IgstrelModBayonet");
    const pistol = sanitizeBuild(noSlot, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        caliberId: "Pistol",
        mods: {},
    }).build;
    assert.deepEqual(modAvailability(noSlot, pistol, "IgstrelModBayonet"), {
        ok: false, reason: "slot_full", detail: "bayonet",
    });

    // Platform restriction and caliber compatibility.
    noSlot.mods.IgstrelModStock.platforms = ["rifle"];
    assert.deepEqual(modAvailability(noSlot, pistol, "IgstrelModStock"), {
        ok: false, reason: "incompatible_platform", detail: "pistol",
    });
    const caliberRestricted = structuredClone(noSlot);
    caliberRestricted.mods.IgstrelModCaliberOnly = {
        ...caliberRestricted.mods.IgstrelModStabilizer,
        id: "IgstrelModCaliberOnly",
        exclusiveGroup: null,
        compatibleCalibers: ["RifleC"],
    };
    caliberRestricted.modOrder.push("IgstrelModCaliberOnly");
    assert.deepEqual(modAvailability(caliberRestricted, pistol, "IgstrelModCaliberOnly"), {
        ok: false, reason: "incompatible_caliber", detail: "Pistol",
    });
});

/* ------------------------------ price ------------------------------ */

test("priceBreakdown: catalog sum + install (stationPrice or MOD_INSTALL_PRICE + BODY_SWAP_PRICE)", () => {
    const catalog = baseCatalog();
    const price = priceBreakdown(catalog, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolDual",
        mods: { IgstrelModEmitterTuned: true, IgstrelModScope: true },
        magazines: {
            1: { magId: "IgstrelMagPistol", ammo: 5 },
            2: { magId: "IgstrelMagPistolExt", ammo: 0 },
        },
        batteries: {
            1: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 1500 },
        },
    });
    const expectedCatalog = 250 + 180 + 60 + 90 + 40 + 65 + 80;
    assert.equal(price.catalogTotal, expectedCatalog);
    assert.equal(price.install.bodySwap, 30);
    assert.equal(price.install.modsTotal, 40);
    assert.equal(price.install.removePerMod, 0);
    assert.equal(price.install.total, 70);
    assert.equal(price.total, expectedCatalog + 70);
    assert.deepEqual(price.unpriced, []);
    assert.deepEqual(price.entries.map((e) => e.kind), [
        "platform", "body", "mod", "attachment", "magazine", "magazine", "battery",
    ]);

    // Custom stationPrice > 0 replaces the default install cost.
    const withStation = structuredClone(catalog);
    withStation.mods.IgstrelModEmitterTuned.stationPrice = 55;
    const custom = priceBreakdown(withStation, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        mods: { IgstrelModEmitterTuned: true },
    });
    assert.deepEqual(custom.install.mods, [{ id: "IgstrelModEmitterTuned", cost: 55, custom: true }]);
    assert.equal(custom.install.modsTotal, 55);
    assert.equal(custom.install.total, 85);

    // Missing prices are reported as unpriced and contribute 0.
    const noPrice = structuredClone(catalog);
    delete noPrice.prices["NizshiyIgstrel.IgstrelModMuzzle"];
    noPrice.catalog = noPrice.catalog.filter((e) => e.itemType !== "NizshiyIgstrel.IgstrelModMuzzle");
    const unpriced = priceBreakdown(noPrice, {
        platformId: "pistol",
        bodyId: "IgstrelBodyPistolStd",
        mods: { IgstrelModMuzzle: true },
    });
    assert.deepEqual(unpriced.unpriced, ["NizshiyIgstrel.IgstrelModMuzzle"]);
    assert.equal(unpriced.entries.find((e) => e.id === "IgstrelModMuzzle").priced, false);
});

/* ------------------------------ derived / evaluation ------------------------------ */

test("derivedMetrics: average damage, shots, total damage, ratios", () => {
    const derived = derivedMetrics({
        shot: { minDamage: 1.2, maxDamage: 2.0 },
        energy: { total: 5000, shots: 25 },
        weight: { final: 5 },
        price: { total: 1000 },
    });
    assert.ok(Math.abs(derived.averageDamage - 1.6) < 1e-9);
    assert.equal(derived.shots, 25);
    assert.ok(Math.abs(derived.totalDamage - 40) < 1e-9);
    assert.ok(Math.abs(derived.damagePerWeight - 0.32) < 1e-9);
    assert.ok(Math.abs(derived.damagePerPrice - 0.0016) < 1e-9);
    assert.ok(Math.abs(derived.energyPerWeight - 1000) < 1e-9);
    const zero = derivedMetrics({ shot: {}, energy: {}, weight: { final: 0 }, price: { total: 0 } });
    assert.deepEqual(zero, {
        averageDamage: 0, shots: 0, totalDamage: 0, damagePerWeight: 0, damagePerPrice: 0, energyPerWeight: 0,
    });
});

test("evaluateBuild: full rifle build incl. preview ammo, rules, price and derived metrics", () => {
    const catalog = baseCatalog();
    const evaluation = evaluateBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleB",
        fireMode: "Auto",
        mods: {
            IgstrelModEmitterTuned: true,
            IgstrelModCoilOverdrive: true,
            IgstrelModStabilizer: true,
            IgstrelModCaliberRifleB: true,
            IgstrelModMuzzle: true,
            IgstrelModScope: true,
            IgstrelModStock: true,
        },
        magazines: {
            1: { magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 2 },
            2: { magId: "IgstrelMagRifleB", ammoType: "ArmorPiercing", ammo: 3 },
        },
        batteries: {
            1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 1000 },
            2: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 0 },
        },
        previewAmmoType: "Explosive",
    });
    assert.deepEqual(evaluation.warnings, []);
    // Damage: 1.2*(1+5% body+5% muzzle), 1.9*1.1; recoil 22*(1-15% stock)=18.7 -> 19;
    // aiming 40*(1-10% scope) = 36.
    assert.equal(evaluation.stats.minDamage, 1.32);
    assert.equal(evaluation.stats.maxDamage, 2.09);
    assert.equal(evaluation.stats.recoilDelay, 19);
    assert.equal(evaluation.stats.aimingTime, 36);
    // Preview Explosive: +10% damage, pierce from pierceTargets = 0.
    assert.equal(evaluation.ammo.typeId, "Explosive");
    assert.ok(Math.abs(evaluation.shot.minDamage - 1.452) < 1e-9);
    assert.ok(Math.abs(evaluation.shot.maxDamage - 2.299) < 1e-9);
    assert.equal(evaluation.shot.pierce, 0);
    // Energy: cost 165 (Dual +5%, Tuned +20%, Overdrive +40%); total 3000+1000+0.
    assert.equal(evaluation.energy.cost, 165);
    assert.equal(evaluation.energy.total, 4000);
    assert.equal(evaluation.energy.shots, 24);
    assert.equal(evaluation.energy.remainder, 40);
    assert.equal(evaluation.swap.ticks, 28);
    assert.deepEqual(evaluation.rules, {
        fireModes: ["Single", "Auto"],
        allowLoadedMagSwap: true,
        batteryHotSwap: true,
    });
    assert.equal(evaluation.price.total, 2100);
    assert.ok(Math.abs(evaluation.derived.averageDamage - (evaluation.shot.minDamage + evaluation.shot.maxDamage) / 2) < 1e-9);
    assert.equal(evaluation.derived.shots, 24);
    assert.ok(Math.abs(evaluation.derived.totalDamage - 24 * evaluation.derived.averageDamage) < 1e-9);
});

test("evaluateBuild: minimal pistol uses defaults and exposes catalog warnings", () => {
    const catalog = structuredClone(baseCatalog());
    catalog.warnings.push({ code: "test_warning", message: "catalog issue" });
    const evaluation = evaluateBuild(catalog, {});
    assert.equal(evaluation.build.platformId, "pistol");
    assert.equal(evaluation.build.bodyId, "IgstrelBodyPistolStd");
    assert.equal(evaluation.build.caliberId, "Pistol");
    assert.equal(evaluation.build.fireMode, "Single");
    assert.equal(evaluation.build.previewAmmoType, "Simple");
    assert.equal(evaluation.energy.cost, 90);
    assert.equal(evaluation.energy.total, 3000);
    assert.equal(evaluation.energy.shots, 33);
    assert.equal(evaluation.weight.final, 2.3);
    assert.equal(evaluation.stats.aimingTime, 24);
    assert.equal(evaluation.rules.allowLoadedMagSwap, false);
    assert.equal(evaluation.rules.batteryHotSwap, false);
    assert.deepEqual(evaluation.rules.fireModes, ["Single"]);
    assert.deepEqual(evaluation.warnings, [{ code: "test_warning", message: "catalog issue" }]);
});

test("evaluateBuild: armor-piercing preview uses caliber piercing", () => {
    const catalog = baseCatalog();
    const evaluation = evaluateBuild(catalog, {
        platformId: "rifle",
        bodyId: "IgstrelBodyRifleDual",
        caliberId: "RifleC",
        mods: { IgstrelModCaliberRifleC: true },
        previewAmmoType: "ArmorPiercing",
    });
    assert.equal(evaluation.build.caliberId, "RifleC");
    assert.ok(evaluation.build.mods.IgstrelModCaliberRifleC);
    assert.equal(evaluation.ammo.effects.pierceFromCaliber, true);
    assert.equal(evaluation.ammo.pierce, 4);
    assert.equal(evaluation.shot.maxHitCount, 4);
    // Stats: body Dual +5% damage => 1.26 / 1.99? 1.9*1.05 = 1.995.
    assert.ok(Math.abs(evaluation.stats.minDamage - 1.26) < 1e-9);
    assert.ok(Math.abs(evaluation.stats.maxDamage - 1.995) < 1e-9);
    // ArmorPiercing preview: damage -20% applied to finalized stats: 1.26*0.8, 1.995*0.8.
    assert.ok(Math.abs(evaluation.shot.minDamage - 1.008) < 1e-9);
    assert.ok(Math.abs(evaluation.shot.maxDamage - 1.596) < 1e-9);
});
