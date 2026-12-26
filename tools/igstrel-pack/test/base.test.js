import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readBaseFacts } from "../src/cli/base.js";
import { BASE_CONTRACT } from "../src/core/base-contract.js";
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

function luaTableBodyAt(source, marker) {
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `marker not found: ${marker}`);
    const open = source.indexOf("{", start + marker.length);
    let depth = 0;
    for (let index = open; index < source.length; index += 1) {
        if (source[index] === "{") {
            depth += 1;
        } else if (source[index] === "}") {
            depth -= 1;
            if (depth === 0) {
                return source.slice(open + 1, index);
            }
        }
    }
    throw new Error(`unclosed Lua table: ${marker}`);
}

function luaScalar(raw) {
    if (raw === "true") return true;
    if (raw === "false") return false;
    if (raw.startsWith("\"")) return raw.slice(1, -1);
    return Number(raw);
}

test("base contract ammo effect snapshot matches IgstrelAmmo.lua", () => {
    const ammoPath = path.join(ACTUAL_BASE, "42.23", "media", "lua", "shared", "Igstrel", "IgstrelAmmo.lua");
    const lua = fs.readFileSync(ammoPath, "utf8").replace(/--[^\n]*/g, "");

    const defaultsBody = luaTableBodyAt(lua, "IgstrelAmmo.EFFECT_DEFAULTS =");
    const defaults = {};
    for (const match of defaultsBody.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*("[^"]*"|true|false|-?\d+(?:\.\d+)?)\s*,?/g)) {
        defaults[match[1]] = luaScalar(match[2]);
    }
    assert.deepEqual(defaults, { ...BASE_CONTRACT.ammoEffectDefaults });

    const rangesBody = luaTableBodyAt(lua, "IgstrelAmmo.EFFECT_RANGES =");
    const ranges = {};
    for (const match of rangesBody.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\{\s*min\s*=\s*(-?\d+(?:\.\d+)?)\s*,\s*max\s*=\s*(-?\d+(?:\.\d+)?)\s*(?:,\s*integer\s*=\s*(true|false))?\s*,?\s*\}/g)) {
        ranges[match[1]] = { min: Number(match[2]), max: Number(match[3]) };
        if (match[4] === "true") {
            ranges[match[1]].integer = true;
        }
    }
    assert.deepEqual(ranges, { ...BASE_CONTRACT.ammoEffectRanges });

    const boolKeys = [...luaTableBodyAt(lua, "IgstrelAmmo.EFFECT_BOOL_KEYS =")
        .matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*true/g)].map((match) => match[1]);
    assert.deepEqual(boolKeys, [...BASE_CONTRACT.ammoEffectBoolKeys]);
    const stringKeys = [...luaTableBodyAt(lua, "IgstrelAmmo.EFFECT_STRING_KEYS =")
        .matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*true/g)].map((match) => match[1]);
    assert.deepEqual(stringKeys, [...BASE_CONTRACT.ammoEffectStringKeys]);

    const typesBody = luaTableBodyAt(lua, "IgstrelAmmo.TYPES =");
    const baseEffects = {};
    const nameRe = /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\{/g;
    let match;
    while ((match = nameRe.exec(typesBody)) !== null) {
        let depth = 0;
        let end = -1;
        for (let index = match.index + match[0].length - 1; index < typesBody.length; index += 1) {
            if (typesBody[index] === "{") {
                depth += 1;
            } else if (typesBody[index] === "}") {
                depth -= 1;
                if (depth === 0) {
                    end = index;
                    break;
                }
            }
        }
        if (end < 0) break;
        const typeBody = typesBody.slice(match.index + match[0].length, end);
        nameRe.lastIndex = end + 1;
        const effectsMatch = /effects\s*=\s*\{([\s\S]*?)\}/.exec(typeBody);
        if (!effectsMatch) continue;
        const effects = {};
        for (const entry of effectsMatch[1].matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*("[^"]*"|true|false|-?\d+(?:\.\d+)?)\s*,?/g)) {
            effects[entry[1]] = luaScalar(entry[2]);
        }
        baseEffects[match[1]] = effects;
    }
    assert.deepEqual(baseEffects, { ...BASE_CONTRACT.ammoTypeEffects });
    assert.deepEqual(Object.keys(BASE_CONTRACT.ammoTypeEffects), [...BASE_CONTRACT.ammoTypes]);
});
