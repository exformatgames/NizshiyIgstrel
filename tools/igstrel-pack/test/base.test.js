import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { readBaseFacts } from "../src/cli/base.js";
import { validatePack } from "../src/core/schema.js";
import {
    cloneExamplePack,
    hasIssue,
    packageRoot,
    readExamplePack,
} from "./helpers.js";

const ACTUAL_BASE = path.resolve(packageRoot, "..", "..", "Contents", "mods", "NizshiyIgstrel");

test("readBaseFacts extracts collision facts from real base files", () => {
    const { facts, root, issues } = readBaseFacts(ACTUAL_BASE);
    assert.deepEqual(issues, []);
    assert.equal(path.resolve(root), ACTUAL_BASE);
    assert.equal(facts.modIds.includes("IgstrelModCaliberRifleC"), true);
    assert.equal(facts.modIds.includes("IgstrelModMuzzle"), true);
    assert.equal(facts.bodyIds.includes("IgstrelBodyRifleDual"), true);
    assert.equal(facts.caliberIds.includes("RifleC"), true);
    assert.equal(facts.ammoTypeIds.includes("ArmorPiercing"), true);
    assert.equal(facts.entityIds.includes("IgstrelModMuzzle"), true);
    assert.equal(facts.itemTypes.includes("NizshiyIgstrel.IgstrelBodyRifleDual"), true);
    assert.equal(facts.itemTypes.includes("NizshiyIgstrel.IgstrelWeightCarrier"), true);
    assert.equal(facts.icons.includes("IgstrelBody"), true);
    assert.equal(facts.icons.includes("IgstrelModMuzzle"), true);
    assert.equal(facts.capacities.includes(3000), true);
    assert.equal(facts.capacities.includes(4500), true);
    assert.equal(facts.catalogItemTypes.includes("NizshiyIgstrel.IgstrelBattery30"), true);
    assert.equal(facts.catalogItemTypes.includes("NizshiyIgstrel.IgstrelWeightCarrier"), false);
});

test("readBaseFacts accepts the Workshop repository root and rejects unknown paths", () => {
    const repoRoot = path.resolve(packageRoot, "..", "..");
    const fromRepo = readBaseFacts(repoRoot);
    assert.deepEqual(fromRepo.issues, []);
    assert.equal(path.resolve(fromRepo.root), ACTUAL_BASE);

    const missing = readBaseFacts(path.join(ACTUAL_BASE, "no-such-base"));
    assert.equal(missing.facts, null);
    assert.equal(hasIssue(missing.issues, "base_read_error"), true);
});

test("baseFacts from --base enable extra collision checks", () => {
    const pack = readExamplePack();

    const entity = validatePack(pack, {
        baseFacts: { entityIds: ["IgstrelModCoilBalanced"] },
    });
    assert.equal(hasIssue(entity, "entity_id_collision"), true);

    const item = validatePack(pack, {
        baseFacts: { itemTypes: ["NizshiyIgstrel.IgstrelModCoilBalanced"] },
    });
    assert.equal(hasIssue(item, "item_type_collision"), true);

    const priced = cloneExamplePack();
    priced.items[0].price = 50;
    const catalog = validatePack(priced, {
        baseFacts: { catalogItemTypes: ["NizshiyIgstrel.IgstrelModCoilBalanced"] },
    });
    assert.equal(hasIssue(catalog, "catalog_item_collision"), true);

    const iconReuse = cloneExamplePack();
    iconReuse.items[0].icon = { reuse: "FutureBaseIcon" };
    assert.equal(hasIssue(validatePack(iconReuse), "unknown_reuse_icon"), true);
    assert.deepEqual(validatePack(iconReuse, { baseFacts: { icons: ["FutureBaseIcon"] } }), []);
});

test("baseFacts can block a battery capacity that appeared in a newer base", () => {
    const pack = JSON.parse(JSON.stringify(readExamplePack()));
    // A battery with a unique-in-snapshot capacity: add it in-memory only for
    // this collision check (the base contract is not mutated).
    pack.items = [{
        type: "battery",
        id: "IgstrelBatterySnapshotTest",
        name: { ru: "АКБ тест", en: "Test battery" },
        params: { capacityUnits: 77, weight: 0.7 },
        icon: { reuse: "IgstrelBattery" },
    }];
    assert.deepEqual(validatePack(pack), []);
    const issues = validatePack(pack, { baseFacts: { capacities: [7700] } });
    assert.equal(hasIssue(issues, "battery_capacity_collision"), true);
    assert.equal(issues.find((entry) => entry.code === "battery_capacity_collision").path,
        "items[0].params.capacityUnits");
});
