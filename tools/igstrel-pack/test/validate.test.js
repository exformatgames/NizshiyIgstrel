import assert from "node:assert/strict";
import { test } from "node:test";
import { encodePng } from "../src/icons/png.js";
import { preparePack, validatePack } from "../src/core/schema.js";
import { cloneExamplePack, findIssue, hasIssue, memoryAssets, readExamplePack } from "./helpers.js";

function solidPng(width, height) {
    const rgba = new Uint8Array(width * height * 4);
    for (let index = 0; index < width * height; index += 1) {
        rgba[index * 4] = 80;
        rgba[index * 4 + 1] = 140;
        rgba[index * 4 + 2] = 200;
        rgba[index * 4 + 3] = 255;
    }
    return encodePng(width, height, rgba);
}

test("example pack validates without diagnostics", () => {
    assert.deepEqual(validatePack(readExamplePack()), []);
});

test("schemaVersion must be 2", () => {
    const pack = cloneExamplePack();
    pack.schemaVersion = 1;
    const issues = validatePack(pack);
    assert.equal(hasIssue(issues, "unsupported_schema_version"), true);
    assert.equal(findIssue(issues, "unsupported_schema_version").path, "schemaVersion");
});

test("unknown top-level field is reported", () => {
    const pack = cloneExamplePack();
    pack.extra = true;
    const issue = findIssue(validatePack(pack), "unknown_field");
    assert.equal(issue.path, "$.extra");
});

test("virtual folders and item.folder validate and are kept as model metadata", () => {
    const legacy = cloneExamplePack();
    assert.deepEqual(validatePack(legacy), []);

    const pack = cloneExamplePack();
    pack.folders = ["mods", "mods/bodies"];
    pack.items[0].folder = "mods/bodies";
    assert.deepEqual(validatePack(pack), []);
    const { model, issues } = preparePack(pack);
    assert.deepEqual(issues, []);
    assert.deepEqual(model.folders, ["mods", "mods/bodies"]);
    assert.equal(model.parts.find((part) => part.itemPath === "items[0]").folder, "mods/bodies");
});

test("folders list rejects non-arrays, bad paths, duplicates and missing parents", () => {
    const notArray = cloneExamplePack();
    notArray.folders = "mods";
    assert.equal(findIssue(validatePack(notArray), "invalid_type").path, "folders");

    const notString = cloneExamplePack();
    notString.folders = [42];
    assert.equal(findIssue(validatePack(notString), "invalid_type").path, "folders[0]");

    for (const bad of ["", " mods", "mods ", "mods//bodies", "mods/ bodies", "mods\\bodies",
        "mods/./x", "mods/../x", "/mods", "mods/", "a".repeat(81), `mods/${"b".repeat(81)}`]) {
        const pack = cloneExamplePack();
        pack.folders = [bad];
        assert.equal(hasIssue(validatePack(pack), "invalid_folder_path"), true,
            `path must be rejected: ${JSON.stringify(bad)}`);
        assert.equal(findIssue(validatePack(pack), "invalid_folder_path").path, "folders[0]");
    }

    const duplicate = cloneExamplePack();
    duplicate.folders = ["mods", "mods"];
    assert.equal(findIssue(validatePack(duplicate), "duplicate_folder").path, "folders[1]");

    const missingParent = cloneExamplePack();
    missingParent.folders = ["mods/bodies"];
    assert.equal(findIssue(validatePack(missingParent), "missing_parent_folder").path, "folders[0]");
});

test("item.folder must reference a declared virtual folder", () => {
    const valid = cloneExamplePack();
    valid.folders = ["mods"];
    valid.items[0].folder = "mods";
    assert.deepEqual(validatePack(valid), []);

    const unknown = cloneExamplePack();
    unknown.folders = ["mods"];
    unknown.items[0].folder = "mods/bodies";
    assert.equal(findIssue(validatePack(unknown), "unknown_folder").path, "items[0].folder");

    const undeclared = cloneExamplePack();
    undeclared.items[0].folder = "mods";
    assert.equal(findIssue(validatePack(undeclared), "unknown_folder").path, "items[0].folder");

    const notString = cloneExamplePack();
    notString.folders = ["mods"];
    notString.items[0].folder = 42;
    assert.equal(findIssue(validatePack(notString), "invalid_type").path, "items[0].folder");

    const badPath = cloneExamplePack();
    badPath.items[0].folder = "mods//bodies";
    assert.equal(findIssue(validatePack(badPath), "invalid_folder_path").path, "items[0].folder");
});

test("invalid pack id and reserved pack id are rejected", () => {
    const bad = cloneExamplePack();
    bad.pack.id = "Igstrel Pack Coils";
    assert.equal(hasIssue(validatePack(bad), "invalid_id"), true);

    const reserved = cloneExamplePack();
    reserved.pack.id = "NizshiyIgstrel";
    assert.equal(hasIssue(validatePack(reserved), "reserved_pack_id"), true);
});

test("both item languages are required", () => {
    const pack = cloneExamplePack();
    delete pack.items[0].name.en;
    const issue = findIssue(validatePack(pack), "missing_translation");
    assert.equal(issue.path, "items[0].name.en");
});

test("unknown modifier and non-numeric modifier are rejected", () => {
    const unknown = cloneExamplePack();
    unknown.items[0].params.modifiers = { energyPercent: 5, energyProcent: 5 };
    assert.equal(findIssue(validatePack(unknown), "unknown_modifier").path,
        "items[0].params.modifiers.energyProcent");

    const wrongType = cloneExamplePack();
    wrongType.items[0].params.modifiers.energyPercent = "5";
    assert.equal(hasIssue(validatePack(wrongType), "invalid_type"), true);
});

test("grants, hotSwap and fieldTool are type/enum checked", () => {
    const grant = cloneExamplePack();
    grant.items[0].params.grants = { batteryHotSwap: "yes" };
    assert.equal(hasIssue(validatePack(grant), "invalid_type"), true);

    const hotSwap = cloneExamplePack();
    hotSwap.items[0].params.hotSwap = "true";
    assert.equal(hasIssue(validatePack(hotSwap), "invalid_type"), true);

    const tool = cloneExamplePack();
    tool.items[0].params.fieldTool = "wrench";
    assert.equal(findIssue(validatePack(tool), "invalid_value").path, "items[0].params.fieldTool");
});

test("weight, branch and slotType are validated", () => {
    const weight = cloneExamplePack();
    weight.items[0].params.weight = 0;
    assert.equal(hasIssue(validatePack(weight), "invalid_value"), true);

    const branch = cloneExamplePack();
    branch.items[0].params.branch = "laser";
    assert.equal(findIssue(validatePack(branch), "unknown_branch").path, "items[0].params.branch");

    const slot = cloneExamplePack();
    slot.items[0].params.slotType = "cup_holder";
    assert.equal(hasIssue(validatePack(slot), "unknown_slot_type"), true);
});

test("mod references, self-reference and duplicate list entries are validated", () => {
    const self = cloneExamplePack();
    self.items[0].params.requiresAll = ["IgstrelModCoilBalanced"];
    assert.equal(findIssue(validatePack(self), "self_reference").path, "items[0].params.requiresAll[0]");

    const unknown = cloneExamplePack();
    unknown.items[0].params.conflicts = ["IgstrelModDoesNotExist"];
    assert.equal(hasIssue(validatePack(unknown), "unknown_mod_reference"), true);

    const duplicate = cloneExamplePack();
    duplicate.items[0].params.requiresAny = ["IgstrelModEmitterTuned", "IgstrelModEmitterTuned"];
    assert.equal(hasIssue(validatePack(duplicate), "duplicate_list_entry"), true);
});

test("duplicate item id and collisions with the base are rejected", () => {
    const duplicate = cloneExamplePack();
    duplicate.items.push(structuredClone(duplicate.items[0]));
    assert.equal(findIssue(validatePack(duplicate), "duplicate_item_id").path, "items[1].id");

    const baseMod = cloneExamplePack();
    baseMod.items[0].id = "IgstrelModMuzzle";
    const baseModIssues = validatePack(baseMod);
    assert.equal(hasIssue(baseModIssues, "entity_id_collision"), true);
    assert.equal(hasIssue(baseModIssues, "item_type_collision"), true);

    const baseItem = cloneExamplePack();
    baseItem.items[0].id = "IgstrelStation";
    assert.equal(hasIssue(validatePack(baseItem), "item_type_collision"), true);
});

test("compatibility lists and caliberId are checked against the base", () => {
    const body = cloneExamplePack();
    body.items[0].params.compatibleBodies = ["IgstrelBodyNoSuch"];
    assert.equal(hasIssue(validatePack(body), "unknown_body_reference"), true);

    const platform = cloneExamplePack();
    platform.items[0].params.platforms = ["tank"];
    assert.equal(hasIssue(validatePack(platform), "unknown_platform"), true);

    const badCaliber = cloneExamplePack();
    badCaliber.items[0].params.caliberId = "RifleC";
    badCaliber.items[0].params.compatibleBodies = ["IgstrelBodyRifleStd"];
    assert.equal(hasIssue(validatePack(badCaliber), "caliber_not_supported_by_compatible_body"), true);

    const goodCaliber = cloneExamplePack();
    goodCaliber.items[0].params.caliberId = "RifleC";
    goodCaliber.items[0].params.compatibleBodies = ["IgstrelBodyRifleDual"];
    assert.deepEqual(validatePack(goodCaliber), []);
});

test("icon.file requires a PNG; non-32x32 is only a warning", () => {
    const pack = cloneExamplePack();
    pack.items[0].icon = { file: "icons/mod.png" };
    const missing = validatePack(pack, { readAsset: memoryAssets({}) });
    assert.equal(hasIssue(missing, "icon_file_missing"), true);

    const invalid = validatePack(pack, { readAsset: memoryAssets({ "icons/mod.png": Buffer.from("nope") }) });
    assert.equal(hasIssue(invalid, "icon_not_png"), true);

    const big = validatePack(pack, { readAsset: memoryAssets({ "icons/mod.png": solidPng(64, 64) }) });
    assert.equal(hasIssue(big, "icon_size"), true);
    assert.equal(big.every((entry) => entry.severity === "warning"), true);

    const good = validatePack(pack, { readAsset: memoryAssets({ "icons/mod.png": solidPng(32, 32) }) });
    assert.deepEqual(good, []);
});

test("icon.reuse accepts base or generated icons and rejects unknown names", () => {
    const baseReuse = cloneExamplePack();
    baseReuse.items[0].icon = { reuse: "IgstrelModMuzzle" };
    assert.deepEqual(validatePack(baseReuse), []);

    const unknownReuse = cloneExamplePack();
    unknownReuse.items[0].icon = { reuse: "NoSuchIcon" };
    assert.equal(hasIssue(validatePack(unknownReuse), "unknown_reuse_icon"), true);
});

test("unsupported types/fields and empty packs are reported", () => {
    const weapon = cloneExamplePack();
    weapon.items[0].type = "weapon";
    assert.equal(hasIssue(validatePack(weapon), "unsupported_item_type"), true);

    const unknown = cloneExamplePack();
    unknown.items[0].params.mystery = 1;
    assert.equal(findIssue(validatePack(unknown), "unknown_field").path, "items[0].params.mystery");

    const unknownItem = cloneExamplePack();
    unknownItem.items[0].mystery = true;
    assert.equal(findIssue(validatePack(unknownItem), "unknown_field").path, "items[0].mystery");

    const empty = cloneExamplePack();
    empty.items = [];
    const emptyIssues = validatePack(empty);
    assert.equal(emptyIssues.length, 1);
    assert.equal(emptyIssues[0].code, "empty_pack");
    assert.equal(emptyIssues[0].severity, "warning");
});
