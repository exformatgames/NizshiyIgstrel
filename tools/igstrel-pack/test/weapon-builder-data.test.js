import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    AMMO_EFFECT_DEFAULTS,
    buildCatalog,
    catalogDisplayName,
    catalogPrice,
    CONFIG_SCALAR_DEFAULTS,
    ECONOMY_SCALAR_DEFAULTS,
} from "../src/ui/public/modules/weapon-builder/data.js";
import { loadBaseState } from "../src/base/state.js";
import { parseLuaAssignment, toPlain } from "../src/base/lua-data.js";
import { hasIssue, readRifleKitFixture, repoRoot } from "./helpers.js";

let cachedBase = null;
function realBase() {
    if (!cachedBase) cachedBase = loadBaseState(repoRoot);
    return cachedBase;
}

function readCompiledPack(relativePath) {
    const source = fs.readFileSync(path.join(repoRoot, ...relativePath.split("/")), "utf8");
    // The generated file assigns IgstrelPacks["<PackId>"] = {...}; parse the value directly.
    const eq = source.indexOf("= {", source.indexOf("IgstrelPacks["));
    assert.ok(eq > 0, "compiled lua assignment not found");
    const valueSource = source.slice(eq + 2);
    const { node } = parseLuaAssignment(`X = ${valueSource}`, "X");
    return toPlain(node);
}

test("base catalog: platforms, stats, mods, bodies, calibers, magazines, ammo, batteries, prices", () => {
    const catalog = buildCatalog({ base: realBase() });
    assert.equal(catalog.ok, true);
    assert.deepEqual(catalog.platformOrder, ["pistol", "rifle"]);
    assert.equal(catalog.platforms.rifle.itemType, "NizshiyIgstrel.IgstrelMk2");
    assert.equal(catalog.platforms.rifle.defaultBody, "IgstrelBodyRifleStd");
    assert.equal(catalog.platforms.pistol.fixedCaliber, "Pistol");

    // Weapon base stats come from igstrel_items.txt scripts.
    const pistol = catalog.weaponStats.pistol;
    const rifle = catalog.weaponStats.rifle;
    assert.equal(pistol.minDamage, 0.7);
    assert.equal(pistol.maxDamage, 1.1);
    assert.equal(pistol.aimingTime, 25);
    assert.equal(pistol.conditionLowerChance, 250);
    assert.equal(pistol.weight, 1.8);
    assert.equal(rifle.minDamage, 1.2);
    assert.equal(rifle.maxDamage, 1.9);
    assert.equal(rifle.recoilDelay, 22);
    assert.equal(rifle.weight, 2.2);

    // Mods: slotType default, modifiers, order preserved.
    assert.equal(catalog.modOrder[0], "IgstrelModEmitterTuned");
    const ap = catalog.mods.IgstrelModEmitterAP;
    assert.equal(ap.slotType, "mod");
    assert.deepEqual(ap.modifiers, { energyPercent: 25 });
    assert.deepEqual(ap.requiresAll, ["IgstrelModEmitterTuned"]);
    assert.equal(ap.hotSwap, false);
    assert.equal(ap.stationPrice, 0);
    assert.equal(catalog.mods.IgstrelModMuzzle.slotType, "muzzle");
    assert.equal(catalog.mods.IgstrelModMuzzle.name.ru, "Дуло «Игстрел»");

    // Bodies: slots/rules normalized as in IgstrelBodies.
    const dual = catalog.bodies.IgstrelBodyRifleDual;
    assert.deepEqual(dual.slots, { magazine: 2, battery: 2, mod: 4, muzzle: 1, scope: 1, stock: 1 });
    assert.deepEqual(dual.rules, { allowLoadedMagSwap: true, batteryHotSwap: true, fireModes: ["Single", "Auto"] });
    assert.deepEqual(dual.calibers, ["RifleA", "RifleB", "RifleC"]);
    assert.equal(catalog.bodies.IgstrelBodyPistolStd.rules.fireModes.length, 1);

    // Calibers / magazines / ammo.
    assert.equal(catalog.calibers.RifleA.piercingN, 2);
    assert.equal(catalog.calibers.RifleA.weightPerRound, 0.03);
    assert.equal(catalog.magazines.IgstrelMagRifleA.capacity, 3);
    assert.equal(catalog.magazines.IgstrelMagRifleA.baseWeight, 0.4);
    assert.equal(catalog.magazines.IgstrelMagRifleA.caliberId, "RifleA");
    assert.equal(catalog.magazines.IgstrelMagRifleA.scriptWeight, 0.4);
    assert.equal(catalog.ammoTypes.ArmorPiercing.effects.damagePercent, -20);
    assert.equal(catalog.ammoTypes.ArmorPiercing.effects.pierceFromCaliber, true);
    assert.equal(catalog.ammoDefaults.explosionFalloff, true);
    assert.equal(catalog.ammoDefaults.armorDamageScale, 1);

    // Batteries: capacities in centi-units, weight from item script.
    assert.equal(catalog.batteries["NizshiyIgstrel.IgstrelBattery45"].capacity, 4500);
    assert.equal(catalog.batteries["NizshiyIgstrel.IgstrelBattery45"].weight, 0.5);
    assert.equal(catalog.batteries["NizshiyIgstrel.IgstrelBattery45"].weightMissing, false);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelBattery45"), 220);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelMk2"), 600);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelBodyRifleDual"), 260);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.NoSuchThing"), null);

    // Scalars from Lua config/economy.
    assert.equal(catalog.config.BASE_SHOT_COST, 100);
    assert.equal(catalog.config.BUILTIN_BATTERY_CAPACITY, 3000);
    assert.equal(catalog.config.MIN_SHOT_COST, 10);
    assert.equal(catalog.config.MAG_SWAP_BASE_TICKS, 25);
    assert.equal(catalog.config.MAG_SWAP_MIN_TICKS, 5);
    assert.equal(catalog.economy.MOD_INSTALL_PRICE, 20);
    assert.equal(catalog.economy.BODY_SWAP_PRICE, 30);
    assert.equal(catalog.economy.MOD_REMOVE_PRICE, 0);
    assert.deepEqual(catalog.warnings, []);
});

test("raw pack merges into base: mods, bodies, calibers, magazines, ammo, battery, prices", () => {
    const pack = readRifleKitFixture();
    const catalog = buildCatalog({ base: realBase(), pack });

    // Pack entities appended after base ones.
    assert.ok(catalog.modOrder.includes("IgstrelModCaliberRifleD"));
    assert.ok(catalog.modOrder.indexOf("IgstrelModCaliberRifleD") > catalog.modOrder.indexOf("IgstrelModStock"));
    assert.equal(catalog.mods.IgstrelModCaliberRifleD.caliberId, "RifleD");
    assert.equal(catalog.mods.IgstrelModCaliberRifleD.stationPrice, 100);
    assert.equal(catalog.mods.IgstrelModCaliberRifleD.name.en, "Igstrel Mod: Caliber Rifle D");
    assert.deepEqual(catalog.mods.IgstrelModCaliberRifleD.compatibleBodies, ["IgstrelBodyRifleD"]);

    const body = catalog.bodies.IgstrelBodyRifleD;
    assert.equal(body.platform, "rifle");
    assert.deepEqual(body.calibers, ["RifleA", "RifleB", "RifleC", "RifleD"]);
    assert.deepEqual(body.slots, { magazine: 2, battery: 1, mod: 4, muzzle: 1, scope: 1, stock: 1 });
    assert.deepEqual(body.rules.fireModes, ["Single", "Auto"]);
    assert.deepEqual(body.modifiers, { aimingTimePercent: -5, rangePercent: 5 });
    assert.equal(body.weight, 0.9);

    assert.equal(catalog.calibers.RifleD.piercingN, 5);
    assert.equal(catalog.calibers.RifleD.ammoPrefix, "RifleD");

    const mag = catalog.magazines.IgstrelMagRifleD;
    assert.equal(mag.caliberId, "RifleD");
    assert.equal(mag.capacity, 4);
    assert.equal(mag.baseWeight, 0.4);
    assert.deepEqual(mag.mountOn, ["rifle"]);

    assert.equal(catalog.ammoTypes.PackSpecial.id, "PackSpecial");
    assert.equal(catalog.ammoOrder.at(-1), "PackSpecial");

    const battery = catalog.batteries["NizshiyIgstrel.IgstrelBattery60"];
    assert.equal(battery.capacity, 6000);
    assert.equal(battery.weight, 0.6);
    assert.deepEqual(battery.mountOn, ["pistol", "rifle"]);
    assert.equal(battery.name.en, "Igstrel Battery (60)");

    // Prices from the pack catalog.
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelBodyRifleD"), 240);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelModCaliberRifleD"), 180);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelBattery60"), 240);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelMagRifleD"), 70);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.PackSpecial"), 12);
    // Calibers are not sold; no price.
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.RifleD"), null);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelMk2"), 600, "base prices preserved");
    assert.equal(catalog.packs.length, 1);
    assert.equal(catalog.packs[0].applied, true);
    assert.equal(catalog.packs[0].source, "raw");
    assert.deepEqual(catalog.warnings, []);

    // Base data is not mutated by merging.
    assert.equal(catalog.mods.IgstrelModCaliberRifleD !== undefined, true);
    assert.equal(realBase().data.mods.IgstrelModCaliberRifleD, undefined);
    assert.equal(realBase().data.magazines.IgstrelMagRifleD, undefined);
});

test("ID collision with the base skips the whole pack and reports warnings", () => {
    const pack = readRifleKitFixture();
    // Rename one mod to an existing base id.
    pack.items.find((item) => item.type === "mod").id = "IgstrelModEmitterTuned";
    const catalog = buildCatalog({ base: realBase(), pack });

    assert.ok(hasIssue(catalog.warnings, "entity_id_collision"));
    assert.equal(catalog.packs[0].applied, false);
    // Nothing from the colliding pack was merged.
    assert.equal(catalog.bodies.IgstrelBodyRifleD, undefined);
    assert.equal(catalog.calibers.RifleD, undefined);
    assert.equal(catalog.magazines.IgstrelMagRifleD, undefined);
    assert.equal(catalog.ammoTypes.PackSpecial, undefined);
    assert.equal(catalog.batteries["NizshiyIgstrel.IgstrelBattery60"], undefined);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelBodyRifleD"), null);
    // Base entry untouched.
    assert.deepEqual(catalog.mods.IgstrelModEmitterTuned.modifiers, { energyPercent: 20 });
});

test("extra packs apply in sorted packId order and collide with earlier packs", () => {
    const packA = readRifleKitFixture();
    packA.pack.id = "PackA";
    const packB = structuredClone(packA);
    packB.pack.id = "PackB";
    // Give PackB a different body id, but reuse a mod id from PackA.
    packB.items = packB.items.filter((item) => item.type !== "body" && item.type !== "battery");
    packB.items.find((item) => item.type === "mod").id = "IgstrelModCaliberRifleD";

    const catalog = buildCatalog({ base: realBase(), extraPacks: [packB, packA] });
    // Active-less: both are extras, sorted PackA then PackB.
    assert.deepEqual(catalog.packs.map((entry) => [entry.id, entry.applied]), [["PackA", true], ["PackB", false]]);
    assert.ok(hasIssue(catalog.warnings, "entity_id_collision"));
    assert.ok(catalog.bodies.IgstrelBodyRifleD, "PackA merged");
    assert.equal(catalog.bodies.IgstrelBodyRifleD.packId, "PackA");
    assert.equal(catalog.calibers.RifleD.packId, "PackA");
    // PackB was skipped entirely, not merged partially.
    assert.equal(catalog.mods.IgstrelModCaliberRifleD.packId, "PackA");
});

test("active pack is applied before extra packs regardless of id sorting", () => {
    const active = readRifleKitFixture();
    active.pack.id = "ZetaPack";
    const extra = readRifleKitFixture();
    extra.pack.id = "AlphaPack";
    const catalog = buildCatalog({ base: realBase(), pack: active, extraPacks: [{ id: "AlphaPack", data: extra }] });
    assert.equal(catalog.packs[0].id, "ZetaPack");
    assert.equal(catalog.packs[0].applied, true);
    assert.equal(catalog.packs[1].id, "AlphaPack");
    assert.equal(catalog.packs[1].applied, false);
    assert.equal(catalog.bodies.IgstrelBodyRifleD.packId, "ZetaPack");
});

test("duplicate of the active pack in extras is ignored", () => {
    const active = readRifleKitFixture();
    const catalog = buildCatalog({ base: realBase(), pack: active, extraPacks: [{ id: active.pack.id, data: active }] });
    assert.equal(catalog.warnings.length, 0);
    assert.equal(catalog.packs.length, 1);
});

test("compiled Lua pack data merges (IgstrelPackRifleD) and reports missing battery weight", () => {
    const compiled = readCompiledPack("Contents/mods/IgstrelPackRifleD/42.23/media/lua/shared/IgstrelPacks/IgstrelPackRifleD.lua");
    assert.equal(compiled.protocolVersion, 2);
    const catalog = buildCatalog({ base: realBase(), extraPacks: [{ id: "IgstrelPackRifleD", data: compiled, source: "compiled" }] });
    assert.equal(catalog.packs[0].applied, true);
    assert.equal(catalog.mods.IgstrelModCaliberRifleD.caliberId, "RifleD");
    // Compiled Lua has no localized names: display name falls back to the id.
    assert.equal(catalogDisplayName(catalog.mods.IgstrelModCaliberRifleD), "IgstrelModCaliberRifleD");
    assert.equal(catalog.bodies.IgstrelBodyRifleD.platform, "rifle");
    assert.equal(catalog.calibers.RifleD.piercingN, 5);
    assert.equal(catalog.magazines.IgstrelMagRifleD.capacity, 4);
    assert.equal(catalog.ammoTypes.PackSpecial.id, "PackSpecial");
    assert.equal(catalog.batteries["NizshiyIgstrel.IgstrelBattery60"].capacity, 6000);
    assert.equal(catalog.batteries["NizshiyIgstrel.IgstrelBattery60"].weightMissing, true);
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.IgstrelBodyRifleD"), 240);
});

test("unsupported pack protocol is skipped", () => {
    const compiled = readCompiledPack("Contents/mods/IgstrelPackRifleD/42.23/media/lua/shared/IgstrelPacks/IgstrelPackRifleD.lua");
    compiled.protocolVersion = 1;
    const catalog = buildCatalog({ base: realBase(), extraPacks: [{ id: "Old", data: compiled }] });
    assert.equal(catalog.packs[0].applied, false);
    assert.ok(hasIssue(catalog.warnings, "unsupported_protocol"));
    assert.equal(catalog.bodies.IgstrelBodyRifleD, undefined);
});

test("tolerates missing base and broken pack fields without throwing", () => {
    const empty = buildCatalog();
    assert.equal(empty.ok, false);
    assert.deepEqual(empty.platforms, {});
    assert.deepEqual(empty.config, { ...CONFIG_SCALAR_DEFAULTS });
    assert.deepEqual(empty.economy, { ...ECONOMY_SCALAR_DEFAULTS });
    assert.deepEqual(empty.ammoDefaults, { ...AMMO_EFFECT_DEFAULTS });
    assert.ok(hasIssue(empty.warnings, "base_missing"));

    const broken = {
        schemaVersion: 2,
        pack: { id: "BrokenPack" },
        items: [
            null,
            { type: "mod" }, // no id
            { type: "mod", id: "BadParams", params: null },
            { type: "unknownType", id: "X" },
            { type: "battery", id: "BadBattery", params: { capacityUnits: "nope", weight: 1 } },
            { type: "magazine", id: "BadMag", params: { capacity: "x", weight: 1, caliberId: "Pistol" } },
            { type: "ammoType", id: "BadAmmo", params: { effects: { damagePercent: "x", ignition: 4, unknownKey: 1 } } },
            { type: "caliber", id: "NoPrefixCaliber", params: { piercingN: 2 } },
            {
                type: "mod", id: "GoodMod",
                params: {
                    slotType: "mod", weight: 0.1, branch: "emitter",
                    requiresAll: "not-an-array", conflicts: ["A", 5, ""],
                    modifiers: { damagePercent: 5, bogus: "x" },
                },
                price: 10,
                name: { ru: "Хороший", en: "Good" },
            },
        ],
    };
    const catalog = buildCatalog({ base: null, pack: broken });
    assert.equal(catalog.packs[0].applied, true);
    assert.ok(catalog.mods.BadParams, "mod with missing params uses defaults");
    assert.deepEqual(catalog.mods.BadParams.modifiers, {});
    assert.deepEqual(catalog.mods.BadParams.requiresAll, []);
    assert.equal(catalog.mods.BadParams.slotType, "mod");
    assert.equal(catalog.batteries["NizshiyIgstrel.BadBattery"], undefined);
    assert.equal(catalog.magazines.BadMag.capacity, 0);
    assert.deepEqual(catalog.ammoTypes.BadAmmo.effects, {});
    assert.equal(catalog.calibers.NoPrefixCaliber.ammoPrefix, "NoPrefixCaliber");
    assert.deepEqual(catalog.mods.GoodMod.conflicts, ["A"]);
    assert.deepEqual(catalog.mods.GoodMod.modifiers, { damagePercent: 5 });
    assert.equal(catalog.mods.GoodMod.name.ru, "Хороший");
    assert.equal(catalogPrice(catalog, "NizshiyIgstrel.GoodMod"), 10);
    assert.ok(catalog.warnings.length > 0);

    // Non-array items skips the pack with a warning.
    const notArray = buildCatalog({ base: null, pack: { schemaVersion: 2, pack: { id: "X" }, items: {} } });
    assert.equal(notArray.packs[0].applied, false);
    assert.ok(hasIssue(notArray.warnings, "malformed_pack"));

    // Bad base shape does not throw either.
    const badBase = buildCatalog({ base: { data: { mods: { A: null, B: "x" }, bodies: [], calibers: 5, platforms: { p: null } } } });
    assert.equal(badBase.ok, true);
    assert.deepEqual(badBase.mods, {});
});

test("base-only catalog keeps derived scalars and normalizes missing weapon script warning", () => {
    const base = structuredClone(realBase());
    base.physicalItems.IgstrelMk2.script = {};
    const catalog = buildCatalog({ base });
    assert.equal(catalog.ok, true);
    assert.equal(catalog.weaponStats.rifle, undefined);
    assert.ok(catalog.warnings.some((entry) => entry.code === "missing_weapon_script" && entry.platformId === "rifle"));
    assert.ok(catalog.weaponStats.pistol, "other platform stats remain");
});

test("catalogDisplayName falls back between languages and to id", () => {
    assert.equal(catalogDisplayName({ id: "X", name: { ru: "", en: "Name" } }, "ru"), "Name");
    assert.equal(catalogDisplayName({ id: "X", name: { ru: "Имя", en: "" } }, "en"), "Имя");
    assert.equal(catalogDisplayName({ id: "X", name: null }, "ru"), "X");
    assert.equal(catalogDisplayName(null), "");
});
