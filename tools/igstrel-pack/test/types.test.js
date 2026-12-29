import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { compilePack } from "../src/core/compile.js";
import { preparePack, validatePack } from "../src/core/schema.js";
import { buildPackData } from "../src/emitters/lua-data.js";
import { inspectPng } from "../src/icons/png.js";
import {
    filesByPath,
    hasIssue,
    packageRoot,
    textOf,
} from "./helpers.js";

const RIFLE_KIT_PATH = path.join(packageRoot, "test", "fixtures", "rifle-kit", "pack.json");
const DATA_PATH = "42.23/media/lua/shared/IgstrelPacks/IgstrelPackRifleD.lua";
const SCRIPT_PATH = "42.23/media/scripts/IgstrelPackRifleD_items.txt";
const LOOT_PATH = "42.23/media/lua/server/Items/IgstrelPackRifleD_Distributions.lua";
const RU_NAMES = "42.23/media/lua/shared/Translate/RU/ItemName.json";
const EN_NAMES = "42.23/media/lua/shared/Translate/EN/ItemName.json";
const RU_UI = "42.23/media/lua/shared/Translate/RU/IG_UI.json";
const EN_UI = "42.23/media/lua/shared/Translate/EN/IG_UI.json";

function readRifleKit() {
    return JSON.parse(fs.readFileSync(RIFLE_KIT_PATH, "utf8"));
}

function cloneRifleKit() {
    return structuredClone(readRifleKit());
}

function assertInvalid(kit, code, expectedPath) {
    const issues = validatePack(kit);
    assert.equal(hasIssue(issues, code), true, `expected ${code}, got ${JSON.stringify(issues)}`);
    if (expectedPath !== undefined) {
        assert.equal(issues.find((entry) => entry.code === code).path, expectedPath);
    }
    return issues;
}

test("rifle-kit example validates and contains all six detail types", () => {
    const kit = readRifleKit();
    assert.deepEqual(validatePack(kit), []);
    assert.deepEqual(kit.items.map((item) => item.type),
        ["battery", "body", "magazine", "caliber", "ammoType", "mod"]);
    const { model, issues } = preparePack(kit);
    assert.deepEqual(issues, []);
    assert.equal(model.physicalItems.length, 13);
    assert.deepEqual(
        model.physicalItems.map((item) => item.kind),
        ["battery", "body", "mod", "magazine",
            "ammo", "ammo", "ammo", "ammo", "ammo",
            "ammo", "ammo", "ammo", "ammo"],
    );
});

test("magazine is a separate entity: own type, own params, caliber has no magazine fields", () => {
    const kit = readRifleKit();
    const magazine = kit.items.find((item) => item.type === "magazine");
    assert.equal(magazine.id, "IgstrelMagRifleD");
    assert.equal(magazine.params.caliberId, "RifleD");
    assert.equal(magazine.params.capacity, 4);
    assert.equal(magazine.params.weight, 0.4);
    const caliber = kit.items.find((item) => item.type === "caliber");
    assert.equal(caliber.params.magazine, undefined);

    // Old nested magazine inside a caliber is rejected.
    const legacy = cloneRifleKit();
    const cal = legacy.items.find((item) => item.type === "caliber");
    cal.params.magazine = { id: "IgstrelMagLegacy", name: { ru: "M", en: "M" }, capacity: 3, weight: 0.3 };
    const issues = validatePack(legacy);
    assert.equal(hasIssue(issues, "unknown_field"), true);
    const legacyUnknown = issues.filter((entry) => entry.code === "unknown_field");
    assert.equal(legacyUnknown.some((entry) => entry.path === `items[${legacy.items.indexOf(cal)}].params.magazine`), true);

    // A new caliber needs at least one magazine.
    const noMagazine = cloneRifleKit();
    noMagazine.items = noMagazine.items.filter((item) => item.type !== "magazine");
    const noMagIssues = assertInvalid(noMagazine, "caliber_has_no_magazine");
    assert.equal(noMagIssues.find((entry) => entry.code === "caliber_has_no_magazine").path, "items[2].params");

    // Magazine references an existing caliber and validates its params.
    const badCaliber = cloneRifleKit();
    badCaliber.items.find((item) => item.type === "magazine").params.caliberId = "Nope";
    assertInvalid(badCaliber, "unknown_caliber_reference", "items[2].params.caliberId");

    const badCapacity = cloneRifleKit();
    badCapacity.items.find((item) => item.type === "magazine").params.capacity = 0;
    assertInvalid(badCapacity, "invalid_value", "items[2].params.capacity");

    const badWeight = cloneRifleKit();
    badWeight.items.find((item) => item.type === "magazine").params.weight = -1;
    assertInvalid(badWeight, "invalid_value", "items[2].params.weight");

    // Two magazines of the same caliber, different capacity are allowed.
    const second = cloneRifleKit();
    const original = second.items.find((item) => item.type === "magazine");
    const twin = structuredClone(original);
    twin.id = "IgstrelMagRifleDExt";
    twin.name = { ru: "Магазин игстрела (винтовка D, 6)", en: "Igstrel Magazine (Rifle D, 6)" };
    twin.params.capacity = 6;
    twin.params.weight = 0.5;
    second.items.push(twin);
    assert.deepEqual(validatePack(second), []);
    const compiled = compilePack(second);
    const dataText = textOf(compiled, DATA_PATH);
    assert.match(dataText, /IgstrelMagRifleDExt = \{/);
    assert.match(dataText, /caliberId = "RifleD",/);
});

test("magazine mountOn defaults to platforms of bodies supporting its caliber", () => {
    const kit = cloneRifleKit();
    const magazine = kit.items.find((item) => item.type === "magazine");
    delete magazine.params.mountOn;
    const { model } = preparePack(kit);
    const physical = model.physicalItems.find((item) => item.kind === "magazine");
    assert.deepEqual(physical.mountOnPlatforms, ["rifle"]);
    assert.equal(physical.baseWeight, 0.4);
    assert.equal(physical.capacity, 4);
    assert.equal(physical.caliberId, "RifleD");
});

test("all-types example compiles to data, scripts, translations, icons, loot and manifest", () => {
    const result = compilePack(readRifleKit());
    assert.deepEqual(result.issues, []);
    assert.equal(result.files.length, 17);
    const paths = result.files.map((file) => file.path);
    assert.equal(new Set(paths).size, paths.length);
    for (const required of [DATA_PATH, SCRIPT_PATH, LOOT_PATH, RU_NAMES, EN_NAMES, RU_UI, EN_UI,
        "42.23/media/registries.lua", "42.23/media/scripts/IgstrelPackRifleD_physics.txt",
        "42.23/mod.info", "42.23/poster.png", "pack.manifest.json"]) {
        assert.equal(paths.includes(required), true, required);
    }
    const icons = paths.filter((entry) => entry.startsWith("common/media/textures/"));
    assert.deepEqual(icons, [
        "common/media/textures/Item_IgstrelAmmoPistolPackSpecial.png",
        "common/media/textures/Item_IgstrelAmmoRifleAPackSpecial.png",
        "common/media/textures/Item_IgstrelAmmoRifleBPackSpecial.png",
        "common/media/textures/Item_IgstrelAmmoRifleCPackSpecial.png",
        "common/media/textures/Item_IgstrelAmmoRifleDPackSpecial.png",
    ]);
    assert.equal(result.manifest.files.length, 16);
    assert.equal(result.manifest.files.some((entry) => entry.path === LOOT_PATH), true);
    assert.equal(result.manifest.files.some((entry) => entry.path === "pack.manifest.json"), false);
});

test("pack caliber registers its own PZ AmmoType and physics hit reaction", () => {
    const result = compilePack(readRifleKit());
    const registries = textOf(result, "42.23/media/registries.lua");
    assert.match(registries, /AmmoType\.register\("nizshiyigstrel:bullets_rifle_d", "NizshiyIgstrel\.IgstrelAmmoRifleDSimple"\)/);
    assert.doesNotMatch(registries, /bullets_pistol|bullets_rifle_a/);
    const physics = textOf(result, "42.23/media/scripts/IgstrelPackRifleD_physics.txt");
    assert.match(physics, /^module Base$/m);
    assert.match(physics, /^    physicsHitReaction nizshiyigstrel:bullets_rifle_d$/m);
    assert.match(physics, /impulse_pelvis = 50\.0,/);
    assert.match(physics, /upwardImpulse_head = 10\.0,/);
});

test("pack data carries body, caliber, battery, ammo type and economy records", () => {
    const { model } = preparePack(readRifleKit());
    const data = buildPackData(model);

    const body = data.bodies.LIST.IgstrelBodyRifleD;
    assert.equal(body.platform, "rifle");
    assert.deepEqual(body.calibers, ["RifleA", "RifleB", "RifleC", "RifleD"]);
    assert.equal(body.slots.magazine, 2);
    assert.equal(body.slots.mod, 4);
    assert.deepEqual(body.rules.fireModes, ["Single", "Auto"]);
    assert.equal(body.rules.allowLoadedMagSwap, true);
    assert.equal(body.rules.batteryHotSwap, false);
    assert.deepEqual(body.modifiers, { aimingTimePercent: -5, rangePercent: 5 });
    assert.equal(body.weight, 0.9);
    assert.deepEqual(body.branches,
        ["emitter", "coil", "power", "stabilizer", "caliber", "muzzle", "scope", "stock"]);

    const caliber = data.calibers.LIST.RifleD;
    assert.equal(caliber.id, "RifleD");
    assert.equal(caliber.piercingN, 5);
    assert.equal(caliber.weightPerRound, 0.03);
    assert.equal(caliber.ammoPrefix, "RifleD");
    // Magazines are separate entities; calibers do not own them anymore.
    assert.equal(caliber.magazineType, undefined);
    assert.equal(data.calibers.MAG_TO_CALIBER, undefined);
    assert.equal(data.calibers.MAG_CAPACITY, undefined);
    assert.equal(data.calibers.MAG_BASE_WEIGHT, undefined);
    assert.deepEqual(data.magazines.ORDER, ["IgstrelMagRifleD"]);
    assert.deepEqual(data.magazines.LIST.IgstrelMagRifleD, {
        id: "IgstrelMagRifleD",
        itemType: "NizshiyIgstrel.IgstrelMagRifleD",
        caliberId: "RifleD",
        capacity: 4,
        baseWeight: 0.4,
    });

    assert.deepEqual(data.ammo.ORDER, ["PackSpecial"]);
    assert.deepEqual(Object.keys(data.ammo.TYPES), ["PackSpecial"]);
    assert.equal(data.ammo.TYPES.PackSpecial.id, "PackSpecial");
    assert.equal(data.ammo.TYPES.PackSpecial.nameKey,
        "IGUI_IgstrelPack_IgstrelPackRifleD_Ammo_PackSpecial");

    assert.equal(data.batteries.CAPACITIES.get("NizshiyIgstrel.IgstrelBattery60"), 6000);
    assert.equal(data.batteries.ITEM_BY_CAPACITY.get(6000), "NizshiyIgstrel.IgstrelBattery60");

    const catalog = new Map(data.economy.CATALOG.map((entry) => [entry.itemType, entry]));
    assert.equal(data.economy.CATALOG.length, 13);
    assert.deepEqual(catalog.get("NizshiyIgstrel.IgstrelBattery60"),
        { itemType: "NizshiyIgstrel.IgstrelBattery60", price: 240, category: "battery" });
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelBodyRifleD").category, "body");
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelModCaliberRifleD").category, "mod");
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelModCaliberRifleD").price, 180);
    assert.deepEqual(catalog.get("NizshiyIgstrel.IgstrelMagRifleD"),
        { itemType: "NizshiyIgstrel.IgstrelMagRifleD", price: 70, category: "magazine" });
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelAmmoRifleDSimple").price, 3);
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelAmmoRifleDArmorPiercing").price, 6);
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelAmmoRifleDPackSpecial").price, 12);
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelAmmoPistolPackSpecial").price, 12);
    assert.equal(catalog.get("NizshiyIgstrel.IgstrelAmmoPistolPackSpecial").category, "ammo");
});

test("generated Lua text includes v2 maps with numeric battery keys", () => {
    const text = textOf(compilePack(readRifleKit()), DATA_PATH);
    assert.match(text, /bodies = \{/);
    assert.match(text, /IgstrelBodyRifleD = \{/);
    assert.match(text, /allowLoadedMagSwap = true,/);
    assert.match(text, /calibers = \{\n\s+"RifleA",\n\s+"RifleB",\n\s+"RifleC",\n\s+"RifleD",/);
    assert.match(text, /magazines = \{\n\s+ORDER = \{\n\s+"IgstrelMagRifleD",\n\s+\},\n\s+LIST = \{\n\s+IgstrelMagRifleD = \{\n\s+id = "IgstrelMagRifleD",\n\s+itemType = "NizshiyIgstrel\.IgstrelMagRifleD",\n\s+caliberId = "RifleD",\n\s+capacity = 4,\n\s+baseWeight = 0\.4,/);
    assert.doesNotMatch(text, /MAG_TO_CALIBER|MAG_CAPACITY|MAG_BASE_WEIGHT/);
    assert.doesNotMatch(text, /RifleD = \{\n\s+id = "RifleD",\n\s+nameKey = "[^"]+",\n\s+piercingN = 5,\n\s+magazineType/);
    assert.match(text, /\[6000\] = "NizshiyIgstrel\.IgstrelBattery60",/);
    assert.match(text, /PackSpecial = \{\n\s+id = "PackSpecial",/);
    assert.match(text, /economy = \{\n\s+CATALOG = \{/);
});

test("generated ammo names and icons follow templates and overrides", () => {
    const { model } = preparePack(readRifleKit());
    const byId = new Map(model.physicalItems.map((item) => [item.id, item]));

    const rifleSimple = byId.get("IgstrelAmmoRifleDSimple");
    assert.equal(rifleSimple.name.ru, "Иглы игстрела (винтовка D, Простой)");
    assert.equal(rifleSimple.name.en, "Igstrel Needles (Rifle D, Simple)");
    assert.equal(rifleSimple.weight, 0.03);
    assert.equal(rifleSimple.icon.kind, "reuse");
    assert.equal(rifleSimple.icon.iconName, "IgstrelAmmoSimple");

    const pistolSpecial = byId.get("IgstrelAmmoPistolPackSpecial");
    assert.equal(pistolSpecial.name.ru, "Иглы игстрела (Пистолетный, Особый)");
    assert.equal(pistolSpecial.weight, 0.02);
    assert.equal(pistolSpecial.icon.kind, "placeholder");
    assert.equal(pistolSpecial.icon.iconName, "IgstrelAmmoPistolPackSpecial");

    const rifleSpecial = byId.get("IgstrelAmmoRifleDPackSpecial");
    assert.equal(rifleSpecial.name.ru, "Иглы игстрела (винтовка D, Особый)");
    assert.equal(rifleSpecial.price, 12);
    assert.equal(rifleSpecial.icon.kind, "placeholder");
    assert.equal(byId.get("IgstrelMagRifleD").mountOnPlatforms[0], "rifle");
    assert.equal(byId.get("IgstrelMagRifleD").icon.iconName, "IgstrelMag");
});

test("scripts describe battery, body, magazine, mod and all ammo items", () => {
    const result = compilePack(readRifleKit());
    const script = textOf(result, SCRIPT_PATH);
    assert.equal((script.match(/^    item /gm) ?? []).length, 13);
    assert.match(script, /item IgstrelBattery60[\s\S]*?PartType = IgstrelBattery,\n\s+MountOn = NizshiyIgstrel\.Igstrel;NizshiyIgstrel\.IgstrelMk2,/);
    assert.match(script, /item IgstrelBodyRifleD[\s\S]*?PartType = IgstrelBody,\n\s+MountOn = NizshiyIgstrel\.IgstrelMk2,/);
    assert.match(script, /item IgstrelMagRifleD[\s\S]*?PartType = IgstrelMag,\n\s+MountOn = NizshiyIgstrel\.IgstrelMk2,\n\s+Tags = base:hasmetal;base:riflemagazine,/);
    assert.match(script, /item IgstrelAmmoRifleDSimple[\s\S]*?Weight = 0\.03,\n\s+Icon = IgstrelAmmoSimple,/);
    assert.match(script, /item IgstrelAmmoPistolPackSpecial[\s\S]*?Weight = 0\.02,\n\s+Icon = IgstrelAmmoPistolPackSpecial,/);
    assert.match(script, /item IgstrelAmmoRifleDPackSpecial[\s\S]*?Weight = 0\.03,/);
    assert.match(script, /item IgstrelModCaliberRifleD[\s\S]*?Icon = IgstrelModCaliberRifleC,/);
});

test("translations cover every physical item and UI key", () => {
    const result = compilePack(readRifleKit());
    const { model } = preparePack(readRifleKit());
    for (const [namesPath, uiPath] of [[RU_NAMES, RU_UI], [EN_NAMES, EN_UI]]) {
        const names = JSON.parse(textOf(result, namesPath));
        const ui = JSON.parse(textOf(result, uiPath));
        for (const item of model.physicalItems) {
            assert.equal(typeof names[`NizshiyIgstrel.${item.id}`], "string", `${namesPath}: ${item.id}`);
        }
        for (const key of [
            "IGUI_IgstrelPack_IgstrelPackRifleD_IgstrelModCaliberRifleD_Name",
            "IGUI_IgstrelPack_IgstrelPackRifleD_IgstrelModCaliberRifleD_Desc",
            "IGUI_IgstrelPack_IgstrelPackRifleD_IgstrelBodyRifleD_Name",
            "IGUI_IgstrelPack_IgstrelPackRifleD_Caliber_RifleD",
            "IGUI_IgstrelPack_IgstrelPackRifleD_Ammo_PackSpecial",
        ]) {
            assert.equal(typeof ui[key], "string", `${uiPath}: ${key}`);
        }
    }
    const ruNames = JSON.parse(textOf(result, RU_NAMES));
    assert.equal(ruNames["NizshiyIgstrel.IgstrelAmmoRifleDSimple"],
        "Иглы игстрела (винтовка D, Простой)");
    assert.equal(ruNames["NizshiyIgstrel.IgstrelAmmoPistolPackSpecial"],
        "Иглы игстрела (Пистолетный, Особый)");
    const ruUi = JSON.parse(textOf(result, RU_UI));
    assert.equal(ruUi["IGUI_IgstrelPack_IgstrelPackRifleD_Caliber_RifleD"], "Винтовочный D");
    assert.equal(ruUi["IGUI_IgstrelPack_IgstrelPackRifleD_Ammo_PackSpecial"], "Особый");
});

test("generated placeholder icons for the new ammo type are valid 32x32 PNGs", () => {
    const result = compilePack(readRifleKit());
    const map = filesByPath(result);
    for (const id of ["Pistol", "RifleA", "RifleB", "RifleC", "RifleD"]) {
        const data = map.get(`common/media/textures/Item_IgstrelAmmo${id}PackSpecial.png`);
        const info = inspectPng(data);
        assert.equal(info.ok, true);
        assert.equal(info.width, 32);
        assert.equal(info.height, 32);
    }
    assert.equal(map.has("common/media/textures/Item_IgstrelMagRifleD.png"), false);
    assert.equal(map.has("common/media/textures/Item_IgstrelBattery60.png"), false);
});

test("loot distribution includes type and caliber defaults, overrides and combined loot", () => {
    const result = compilePack(readRifleKit());
    const text = textOf(result, LOOT_PATH);
    const lines = text.split("\n").filter((line) => line.startsWith("addItem("));
    assert.equal(lines.length, 23);
    assert.equal(lines.includes('addItem("GunStoreMagsAmmo", "NizshiyIgstrel.IgstrelBattery60", 3)'), true);
    assert.equal(lines.includes('addItem("GunStoreMagsAmmo", "NizshiyIgstrel.IgstrelAmmoRifleDSimple", 8)'), true);
    assert.equal(lines.includes('addItem("GunStoreRifles", "NizshiyIgstrel.IgstrelAmmoRifleDPackSpecial", 2)'), true);
    assert.equal(lines.includes('addItem("ArmyStorageAmmunition", "NizshiyIgstrel.IgstrelAmmoRifleDPackSpecial", 3)'), true);
    assert.equal(lines.includes('addItem("GunStoreMagsAmmo", "NizshiyIgstrel.IgstrelAmmoRifleDPackSpecial", 8)'), true);
    assert.match(text, /require "Items\/ProceduralDistributions"/);
    assert.match(text, /return \{\}\n$/);
});

test("templates use defaults when optional ammo settings are omitted", () => {
    const kit = cloneRifleKit();
    delete kit.items[3].params.ammoPrefix;
    delete kit.items[3].params.ammo.name;
    delete kit.items[4].params;
    const { model, issues } = preparePack(kit);
    assert.deepEqual(issues, []);
    const byId = new Map(model.physicalItems.map((item) => [item.id, item]));
    assert.equal(byId.get("IgstrelAmmoRifleDPackSpecial").name.en, "Igstrel Needles (Rifle D, Special)");
    assert.equal(byId.get("IgstrelAmmoPistolPackSpecial").name.ru, "Иглы игстрела (Пистолетный, Особый)");
    assert.equal(byId.has("IgstrelAmmoRifleDSimple"), true);
});

test("battery capacity collisions with base or within pack are rejected", () => {
    const withBase = cloneRifleKit();
    withBase.items[0].params.capacityUnits = 30;
    assertInvalid(withBase, "battery_capacity_collision", "items[0].params.capacityUnits");

    const duplicate = cloneRifleKit();
    const second = structuredClone(duplicate.items[0]);
    second.id = "IgstrelBattery60Duplicate";
    duplicate.items.push(second);
    assertInvalid(duplicate, "battery_capacity_collision");
});

test("new caliber must be supported by a body, and bodies may reference it", () => {
    const unsupported = cloneRifleKit();
    unsupported.items[1].params.calibers = ["RifleA", "RifleB", "RifleC"];
    const issues = assertInvalid(unsupported, "caliber_not_supported_by_body", "items[3].params");
    assert.equal(hasIssue(issues, "caliber_not_supported_by_compatible_body"), true);

    const unknown = cloneRifleKit();
    unknown.items[1].params.calibers.push("RifleZ");
    assertInvalid(unknown, "unknown_caliber_reference", "items[1].params.calibers[4]");
});

test("mod slot types may be provided by a pack body and are otherwise rejected", () => {
    const withoutBodySlot = cloneRifleKit();
    withoutBodySlot.items[5].params.slotType = "grip";
    assertInvalid(withoutBodySlot, "unknown_slot_type", "items[5].params.slotType");

    const withBodySlot = cloneRifleKit();
    withBodySlot.items[1].params.slots.grip = 1;
    withBodySlot.items[5].params.slotType = "grip";
    assert.deepEqual(validatePack(withBodySlot), []);
});

test("ammo type overrides must exist; generated item collisions are rejected", () => {
    const unknownOverride = cloneRifleKit();
    unknownOverride.items[3].params.ammo.types.NoSuchType = { price: 9 };
    assertInvalid(unknownOverride, "unknown_ammo_type",
        "items[3].params.ammo.types.NoSuchType");

    const collidingPrefix = cloneRifleKit();
    collidingPrefix.items[3].params.ammoPrefix = "Pistol";
    assertInvalid(collidingPrefix, "item_type_collision", "items[3].params.ammoPrefix");

    const collidingMagazine = cloneRifleKit();
    collidingMagazine.items[2].id = "IgstrelModMuzzle";
    assertInvalid(collidingMagazine, "item_type_collision", "items[2].id");

    const collidingType = cloneRifleKit();
    collidingType.items[4].id = "Simple";
    assertInvalid(collidingType, "entity_id_collision", "items[4].id");
});

test("templates require their differentiating placeholders", () => {
    const caliber = cloneRifleKit();
    caliber.items[3].params.ammo.name.ru = "Иглы игстрела ({caliber})";
    assertInvalid(caliber, "invalid_value", "items[3].params.ammo.name.ru");

    const ammoType = cloneRifleKit();
    ammoType.items[4].params.nameTemplate.en = "Igstrel Needles ({ammo})";
    assertInvalid(ammoType, "invalid_value", "items[4].params.nameTemplate.en");
});

test("prices, loot, rules and slots are validated", () => {
    const price = cloneRifleKit();
    price.items[0].price = 0;
    assertInvalid(price, "invalid_value", "items[0].price");

    const duplicateLoot = cloneRifleKit();
    duplicateLoot.items[0].loot = [
        { container: "GunStoreMagsAmmo", weight: 1 },
        { container: "GunStoreMagsAmmo", weight: 2 },
    ];
    assertInvalid(duplicateLoot, "duplicate_loot_container", "items[0].loot[1].container");

    const unknownContainer = cloneRifleKit();
    unknownContainer.items[0].loot = [{ container: "SomeUnknownContainer", weight: 1 }];
    const issues = validatePack(unknownContainer);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].code, "unknown_loot_container");
    assert.equal(issues[0].severity, "warning");

    const fireMode = cloneRifleKit();
    fireMode.items[1].params.rules.fireModes = ["Burst"];
    assertInvalid(fireMode, "invalid_value", "items[1].params.rules.fireModes[0]");

    const negativeSlot = cloneRifleKit();
    negativeSlot.items[1].params.slots.scope = -1;
    assertInvalid(negativeSlot, "invalid_value", "items[1].params.slots.scope");

    const unknownRule = cloneRifleKit();
    unknownRule.items[1].params.rules.explosive = true;
    assertInvalid(unknownRule, "unknown_field", "items[1].params.rules.explosive");
});

test("ammo type extends and effects validate, normalize and compile to Lua", () => {
    const kit = cloneRifleKit();
    kit.items[4].params.extends = "Explosive";
    kit.items[4].params.effects = {
        explosionSound: "customBoom",
        stickChance: 75,
        explosionFalloff: false,
        pierceTargets: 2,
        damagePercent: 15,
    };
    assert.deepEqual(validatePack(kit), []);

    const { model } = preparePack(kit);
    const data = buildPackData(model);
    const entry = data.ammo.TYPES.PackSpecial;
    assert.equal(entry.extends, "Explosive");
    // Deterministic key order (contract order), regardless of JSON key order.
    assert.deepEqual(Object.keys(entry.effects), [
        "damagePercent", "pierceTargets", "stickChance", "explosionFalloff", "explosionSound",
    ]);
    assert.deepEqual(entry.effects, {
        damagePercent: 15,
        pierceTargets: 2,
        stickChance: 75,
        explosionFalloff: false,
        explosionSound: "customBoom",
    });

    const compiled = compilePack(kit);
    assert.deepEqual(compiled.issues, []);
    const text = textOf(compiled, DATA_PATH);
    assert.match(text, /PackSpecial = \{\n\s+id = "PackSpecial",\n\s+nameKey = "[^"]+",\n\s+extends = "Explosive",\n\s+effects = \{\n\s+damagePercent = 15,\n\s+pierceTargets = 2,\n\s+stickChance = 75,\n\s+explosionFalloff = false,\n\s+explosionSound = "customBoom",\n\s+\},/);

    // Empty effects/absent extends are omitted from generated data.
    const empty = cloneRifleKit();
    empty.items[4].params.effects = {};
    const { model: emptyModel } = preparePack(empty);
    const emptyEntry = buildPackData(emptyModel).ammo.TYPES.PackSpecial;
    assert.equal(emptyEntry.extends, undefined);
    assert.equal(emptyEntry.effects, undefined);
});

test("ammo type effects accept boundary values and all parameter kinds", () => {
    const kit = cloneRifleKit();
    kit.items[4].params.effects = {
        damagePercent: 500,
        pierceTargets: 10,
        pierceFromCaliber: true,
        knockdownPercent: -90,
        pushBackPercent: 500,
        alwaysKnockdown: true,
        armorIgnorePercent: 100,
        armorDamageScale: 2.5,
        stickChance: 100,
        stickSurviveChance: 0,
        igniteChance: 100,
        ignitePartBurn: true,
        groundFireChance: 100,
        explosionRadius: 15,
        explosionDamagePercent: 500,
        explosionFalloff: false,
        explosionKnockdownPercent: 100,
        explosionFireChance: 100,
        explosionSound: "boom",
    };
    assert.deepEqual(validatePack(kit), []);
});

test("ammo type extends chain accepts pack types and rejects unknown, self and cycles", () => {
    const kit = cloneRifleKit();
    const parent = structuredClone(kit.items[4]);
    parent.id = "PackParent";
    parent.name = { ru: "Родитель", en: "Parent" };
    parent.params.effects = { damagePercent: 20 };
    const child = structuredClone(kit.items[4]);
    child.id = "PackChild";
    child.name = { ru: "Потомок", en: "Child" };
    child.params.extends = "PackParent";
    kit.items.push(parent, child);
    assert.deepEqual(validatePack(kit), []);

    const unknown = cloneRifleKit();
    unknown.items[4].params.extends = "Nope";
    assertInvalid(unknown, "unknown_ammo_type_reference", "items[4].params.extends");

    const self = cloneRifleKit();
    self.items[4].params.extends = "PackSpecial";
    assertInvalid(self, "invalid_value", "items[4].params.extends");

    const badType = cloneRifleKit();
    badType.items[4].params.extends = 5;
    assertInvalid(badType, "invalid_type", "items[4].params.extends");

    const empty = cloneRifleKit();
    empty.items[4].params.extends = "  ";
    assertInvalid(empty, "invalid_type", "items[4].params.extends");

    const cycle = cloneRifleKit();
    const second = structuredClone(cycle.items[4]);
    second.id = "PackOther";
    second.name = { ru: "Другой", en: "Other" };
    second.params.extends = "PackSpecial";
    cycle.items[4].params.extends = "PackOther";
    cycle.items.push(second);
    const cycleIssues = assertInvalid(cycle, "extends_cycle");
    assert.deepEqual(
        cycleIssues.filter((entry) => entry.code === "extends_cycle").map((entry) => entry.path).sort(),
        ["items[4].params.extends", "items[6].params.extends"],
    );
});

test("ammo type effects reject unknown keys, wrong types, ranges and non-integers", () => {
    const unknown = cloneRifleKit();
    unknown.items[4].params.effects = { nope: 1 };
    assertInvalid(unknown, "unknown_ammo_effect", "items[4].params.effects.nope");

    const notObject = cloneRifleKit();
    notObject.items[4].params.effects = [1, 2];
    assertInvalid(notObject, "invalid_type", "items[4].params.effects");

    const badBool = cloneRifleKit();
    badBool.items[4].params.effects = { alwaysKnockdown: 1 };
    assertInvalid(badBool, "invalid_type", "items[4].params.effects.alwaysKnockdown");

    const badNumber = cloneRifleKit();
    badNumber.items[4].params.effects = { damagePercent: "10" };
    assertInvalid(badNumber, "invalid_type", "items[4].params.effects.damagePercent");

    const badString = cloneRifleKit();
    badString.items[4].params.effects = { explosionSound: true };
    assertInvalid(badString, "invalid_type", "items[4].params.effects.explosionSound");

    const high = cloneRifleKit();
    high.items[4].params.effects = { armorIgnorePercent: 101 };
    assertInvalid(high, "invalid_value", "items[4].params.effects.armorIgnorePercent");

    const low = cloneRifleKit();
    low.items[4].params.effects = { damagePercent: -91 };
    assertInvalid(low, "invalid_value", "items[4].params.effects.damagePercent");

    const integer = cloneRifleKit();
    integer.items[4].params.effects = { pierceTargets: 1.5 };
    assertInvalid(integer, "invalid_value", "items[4].params.effects.pierceTargets");

    const radius = cloneRifleKit();
    radius.items[4].params.effects = { explosionRadius: 2.5 };
    assertInvalid(radius, "invalid_value", "items[4].params.effects.explosionRadius");

    const zeroRadius = cloneRifleKit();
    zeroRadius.items[4].params.effects = { explosionRadius: -1 };
    assertInvalid(zeroRadius, "invalid_value", "items[4].params.effects.explosionRadius");
});
