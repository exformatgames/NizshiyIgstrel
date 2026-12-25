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

const RIFLE_KIT_PATH = path.join(packageRoot, "examples", "rifle-kit", "pack.json");
const DATA_PATH = "42.23/media/lua/shared/IgstrelPacks/IgstrelPackRifleD.lua";
const SCRIPT_PATH = "42.23/media/scripts/IgstrelPackRifleD_items.txt";
const LOOT_PATH = "42.23/media/lua/server/Items/IgstrelPackRifleD_Distributions.lua";
const RU_NAMES = "42.23/media/lua/shared/Translate/RU/IgstrelPackRifleD_ItemName.json";
const EN_NAMES = "42.23/media/lua/shared/Translate/EN/IgstrelPackRifleD_ItemName.json";
const RU_UI = "42.23/media/lua/shared/Translate/RU/IgstrelPackRifleD_IG_UI.json";
const EN_UI = "42.23/media/lua/shared/Translate/EN/IgstrelPackRifleD_IG_UI.json";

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

test("rifle-kit example validates and contains all five detail types", () => {
    const kit = readRifleKit();
    assert.deepEqual(validatePack(kit), []);
    assert.deepEqual(kit.items.map((item) => item.type),
        ["battery", "body", "caliber", "ammoType", "mod"]);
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

test("all-types example compiles to data, scripts, translations, icons, loot and manifest", () => {
    const result = compilePack(readRifleKit());
    assert.deepEqual(result.issues, []);
    assert.equal(result.files.length, 15);
    const paths = result.files.map((file) => file.path);
    assert.equal(new Set(paths).size, paths.length);
    for (const required of [DATA_PATH, SCRIPT_PATH, LOOT_PATH, RU_NAMES, EN_NAMES, RU_UI, EN_UI,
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
    assert.equal(result.manifest.files.length, 14);
    assert.equal(result.manifest.files.some((entry) => entry.path === LOOT_PATH), true);
    assert.equal(result.manifest.files.some((entry) => entry.path === "pack.manifest.json"), false);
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
    assert.equal(caliber.magazineType, "NizshiyIgstrel.IgstrelMagRifleD");
    assert.equal(data.calibers.MAG_TO_CALIBER["NizshiyIgstrel.IgstrelMagRifleD"], "RifleD");
    assert.equal(data.calibers.MAG_CAPACITY["NizshiyIgstrel.IgstrelMagRifleD"], 4);
    assert.equal(data.calibers.MAG_BASE_WEIGHT["NizshiyIgstrel.IgstrelMagRifleD"], 0.4);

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
    assert.match(text, /\["NizshiyIgstrel\.IgstrelMagRifleD"\] = "RifleD",/);
    assert.match(text, /MAG_CAPACITY = \{\n\s+\["NizshiyIgstrel\.IgstrelMagRifleD"\] = 4,/);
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
    delete kit.items[2].params.ammoPrefix;
    delete kit.items[2].params.ammo.name;
    delete kit.items[3].params;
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
    const issues = assertInvalid(unsupported, "caliber_not_supported_by_body", "items[2].params");
    assert.equal(hasIssue(issues, "caliber_not_supported_by_compatible_body"), true);

    const unknown = cloneRifleKit();
    unknown.items[1].params.calibers.push("RifleZ");
    assertInvalid(unknown, "unknown_caliber_reference", "items[1].params.calibers[4]");
});

test("mod slot types may be provided by a pack body and are otherwise rejected", () => {
    const withoutBodySlot = cloneRifleKit();
    withoutBodySlot.items[4].params.slotType = "grip";
    assertInvalid(withoutBodySlot, "unknown_slot_type", "items[4].params.slotType");

    const withBodySlot = cloneRifleKit();
    withBodySlot.items[1].params.slots.grip = 1;
    withBodySlot.items[4].params.slotType = "grip";
    assert.deepEqual(validatePack(withBodySlot), []);
});

test("ammo type overrides must exist; generated item collisions are rejected", () => {
    const unknownOverride = cloneRifleKit();
    unknownOverride.items[2].params.ammo.types.NoSuchType = { price: 9 };
    assertInvalid(unknownOverride, "unknown_ammo_type",
        "items[2].params.ammo.types.NoSuchType");

    const collidingPrefix = cloneRifleKit();
    collidingPrefix.items[2].params.ammoPrefix = "Pistol";
    assertInvalid(collidingPrefix, "item_type_collision", "items[2].params.ammoPrefix");

    const collidingMagazine = cloneRifleKit();
    collidingMagazine.items[2].params.magazine.id = "IgstrelModMuzzle";
    assertInvalid(collidingMagazine, "item_type_collision", "items[2].params.magazine.id");

    const collidingType = cloneRifleKit();
    collidingType.items[3].id = "Simple";
    assertInvalid(collidingType, "entity_id_collision", "items[3].id");
});

test("templates require their differentiating placeholders", () => {
    const caliber = cloneRifleKit();
    caliber.items[2].params.ammo.name.ru = "Иглы игстрела ({caliber})";
    assertInvalid(caliber, "invalid_value", "items[2].params.ammo.name.ru");

    const ammoType = cloneRifleKit();
    ammoType.items[3].params.nameTemplate.en = "Igstrel Needles ({ammo})";
    assertInvalid(ammoType, "invalid_value", "items[3].params.nameTemplate.en");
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
