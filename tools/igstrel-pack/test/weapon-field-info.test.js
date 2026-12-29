import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseItemScript, applyItemScriptEdits } from "../src/base/item-scripts.js";
import { ENTITY_FIELDS, WEAPON_SCRIPT_FIELDS } from "../src/base/field-registry.js";
import {
    WEAPON_FIELD_INFO,
    WEAPON_PLATFORM_INFO,
    describeLimits,
    fieldTooltipInfo,
    formatBoundNumber,
    platformFieldTooltipInfo,
} from "../src/base/weapon-field-info.js";
import { loadBaseState, normalizePending } from "../src/base/state.js";
import { buildBasePlan, validateBaseState } from "../src/base/validate.js";
import { createUiServer } from "../src/ui/server.js";
import { makeTempDir, packageRoot } from "./helpers.js";

const ACTUAL_BASE = path.resolve(packageRoot, "..", "..", "Contents", "mods", "NizshiyIgstrel");
const EXAMPLE_PACK = path.join(packageRoot, "examples", "coil-balanced", "pack.json");

function copyBase(t) {
    const directory = makeTempDir(t, "tooltip-base-");
    const root = path.join(directory, "NizshiyIgstrel");
    fs.cpSync(ACTUAL_BASE, root, { recursive: true });
    return { directory, root };
}

test("formatBoundNumber and describeLimits format ranges for tooltips", () => {
    assert.equal(formatBoundNumber(0.01), "0.01");
    assert.equal(formatBoundNumber(0.5), "0.5");
    assert.equal(formatBoundNumber(1), "1");
    assert.equal(formatBoundNumber(1.23456), "1.2346");
    assert.equal(formatBoundNumber(NaN), "");
    assert.equal(describeLimits(0.01, 20), "0.01…20");
    assert.equal(describeLimits(0, undefined), "≥ 0");
    assert.equal(describeLimits(undefined, 100), "≤ 100");
    assert.equal(describeLimits(undefined, undefined), "без ограничения");
});

test("every weapon script field (except hidden model fields) has a tooltip with a range", () => {
    const missing = [];
    for (const [key, descriptor] of Object.entries(WEAPON_SCRIPT_FIELDS)) {
        if (key === "StaticModel" || key === "WorldStaticModel") continue;
        const tip = fieldTooltipInfo(key, descriptor);
        if (!tip) {
            missing.push(key);
            continue;
        }
        assert.equal(tip.key, key);
        assert.equal(tip.title, descriptor.label);
        assert.equal(typeof tip.range.hard, "string");
        assert.ok(tip.range.hard.length > 0, `${key}: empty hard range`);
        assert.ok(tip.lines.length > 0, `${key}: no explanation lines`);
        if (descriptor.kind === "number" || descriptor.kind === "integer") {
            assert.equal(typeof tip.range.min, "number", `${key}: numeric min`);
            assert.equal(typeof tip.range.max, "number", `${key}: numeric max`);
            assert.ok(tip.range.min <= tip.range.max, `${key}: min <= max`);
            assert.equal(typeof tip.range.soft, "string", `${key}: soft range`);
            assert.equal(
                tip.rangeTitle,
                descriptor.kind === "integer" ? "Целое число" : "Число",
                `${key}: range title`,
            );
        }
    }
    assert.deepEqual(missing, []);
});

test("weapon platform fields (magazineSize/twoHanded/fixedCaliber/defaultBody/defaultCaliber) have tooltips", () => {
    for (const key of ["magazineSize", "twoHanded", "fixedCaliber", "defaultBody", "defaultCaliber"]) {
        const descriptor = ENTITY_FIELDS.weapon[key];
        assert.ok(descriptor, `descriptor ${key}`);
        const tip = platformFieldTooltipInfo(key, descriptor);
        assert.ok(tip, `tooltip ${key}`);
        assert.ok(tip.lines.length > 0);
        if (key === "magazineSize") {
            assert.equal(tip.rangeTitle, "Целое число");
            assert.equal(tip.range.hard, "0…100");
        }
        if (key === "twoHanded") {
            assert.equal(tip.range.hard, "true / false");
        }
        if (key === "fixedCaliber" || key === "defaultBody" || key === "defaultCaliber") {
            assert.match(tip.range.hard, /из списка/);
        }
    }
    assert.equal(platformFieldTooltipInfo("noSuchField"), null);
    assert.equal(WEAPON_PLATFORM_INFO.magazineSize.max, 100);
});

test("tooltips expose hard validation limits and soft vanilla ranges for key stats", () => {
    const maxDamage = fieldTooltipInfo("MaxDamage", WEAPON_SCRIPT_FIELDS.MaxDamage);
    assert.equal(maxDamage.range.hard, "0.01…20");
    assert.equal(maxDamage.range.soft, "0.7…3");
    assert.match(maxDamage.what, /урон/i);
    const hitChance = fieldTooltipInfo("HitChance", WEAPON_SCRIPT_FIELDS.HitChance);
    assert.equal(hitChance.rangeTitle, "Целое число");
    assert.equal(hitChance.range.hard, "0…100");
    const critMod = fieldTooltipInfo("AimingPerkCritModifier", WEAPON_SCRIPT_FIELDS.AimingPerkCritModifier);
    assert.match(critMod.lines.join(" "), /целое/i);
    const fireMode = fieldTooltipInfo("FireMode", WEAPON_SCRIPT_FIELDS.FireMode);
    assert.deepEqual(fireMode.range.hard, "Single, Auto");
    const bool = fieldTooltipInfo("Ranged", WEAPON_SCRIPT_FIELDS.Ranged);
    assert.equal(bool.range.hard, "true / false");
    assert.equal(fieldTooltipInfo("NoSuchField"), null);
});

test("weapon field validation enforces tooltip hard limits and integer kind", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({});
    // In range: no errors.
    state.physicalItems.Igstrel.script.MaxDamage = 20;
    state.physicalItems.Igstrel.script.MinDamage = 0.01;
    state.physicalItems.Igstrel.script.RecoilDelay = 0;
    state.physicalItems.Igstrel.script.AimingPerkCritModifier = 50;
    assert.deepEqual(validateBaseState(state, pending).filter((issue) => issue.severity === "error"), []);
    // Out of range: flagged with the range in the message.
    state.physicalItems.Igstrel.script.MaxDamage = 25;
    let errors = validateBaseState(state, pending).filter((issue) => issue.severity === "error");
    const maxDamage = errors.find((issue) => issue.path === "items.Igstrel.script.MaxDamage");
    assert.ok(maxDamage);
    assert.equal(maxDamage.code, "invalid_value");
    assert.match(maxDamage.message, /0\.01…20/);
    assert.match(maxDamage.message, /сейчас 25/);
    state.physicalItems.Igstrel.script.MaxDamage = 1.1;
    // Below min.
    state.physicalItems.Igstrel.script.MinDamage = 0;
    errors = validateBaseState(state, pending).filter((issue) => issue.severity === "error");
    assert.ok(errors.some((issue) => issue.path === "items.Igstrel.script.MinDamage"));
    state.physicalItems.Igstrel.script.MinDamage = 0.7;
    // Integer field with a fractional value.
    state.physicalItems.Igstrel.script.AimingPerkCritModifier = 5.5;
    errors = validateBaseState(state, pending).filter((issue) => issue.severity === "error");
    assert.ok(errors.some((issue) => issue.path === "items.Igstrel.script.AimingPerkCritModifier" && /целым/.test(issue.message)));
    state.physicalItems.Igstrel.script.AimingPerkCritModifier = 6;
    // Boolean field with a number is rejected.
    state.physicalItems.Igstrel.script.Ranged = 1;
    errors = validateBaseState(state, pending).filter((issue) => issue.severity === "error");
    assert.ok(errors.some((issue) => issue.path === "items.Igstrel.script.Ranged"));
    assert.equal(buildBasePlan(state, pending).hasErrors, true);
});

test("the actual base weapons pass range validation and their scripts keep the expected format", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const issues = validateBaseState(state, normalizePending({}));
    assert.deepEqual(issues.filter((issue) => issue.severity === "error"), []);
    // The base script source is untouched by the range check.
    const script = state.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    const parsed = parseItemScript(script);
    assert.equal(parsed.items.get("Igstrel").entries.get("MaxDamage").value.value, 1.1);
    assert.equal(parsed.items.get("IgstrelMk2").entries.get("MaxDamage").value.value, 1.9);
    assert.equal(parsed.items.get("Igstrel").entries.get("Ranged").value.value, true);
    // Editing via the batch API keeps valid literals.
    const edited = applyItemScriptEdits(script, [
        { item: "Igstrel", key: "MaxDamage", rawValue: "1.3" },
        { item: "Igstrel", key: "AimingPerkCritModifier", rawValue: "7" },
    ]);
    assert.equal(parseItemScript(edited).items.get("Igstrel").entries.get("MaxDamage").value.value, 1.3);
    assert.equal(parseItemScript(edited).items.get("Igstrel").entries.get("AimingPerkCritModifier").value.value, 7);
});

async function withBaseServer(t, root) {
    const server = createUiServer({ packFile: EXAMPLE_PACK, baseDir: root });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
    }));
    const port = server.address().port;
    return async (method, urlPath, body) => {
        const init = { method, headers: { Connection: "close" } };
        if (body !== undefined) {
            init.headers["Content-Type"] = "application/json";
            init.body = JSON.stringify(body);
        }
        const response = await fetch(`http://127.0.0.1:${port}${urlPath}`, init);
        return { status: response.status, payload: await response.json() };
    };
}

test("GET /api/base sends tooltips for weapon script and platform fields", async (t) => {
    const { root } = copyBase(t);
    const request = await withBaseServer(t, root);
    const loaded = await request("GET", "/api/base");
    assert.equal(loaded.status, 200);
    const meta = loaded.payload.meta;
    assert.ok(meta.weaponScriptFields.MaxDamage.tooltip);
    assert.equal(meta.weaponScriptFields.MaxDamage.tooltip.range.hard, "0.01…20");
    assert.equal(meta.weaponScriptFields.MaxDamage.tooltip.range.soft, "0.7…3");
    assert.equal(meta.weaponScriptFields.AimingPerkCritModifier.tooltip.rangeTitle, "Целое число");
    assert.ok(meta.weaponScriptFields.FireMode.tooltip.range.hard.includes("Single"));
    assert.equal(meta.weaponScriptFields.StaticModel.tooltip, undefined);
    assert.equal(meta.weaponScriptFields.MaxDamage.label, "Макс. урон");
    assert.ok(meta.entityFields.weapon.magazineSize.tooltip);
    assert.equal(meta.entityFields.weapon.magazineSize.tooltip.range.hard, "0…100");
    // Other sections keep their descriptors without tooltips for now.
    assert.equal(meta.partScriptFields.Weight.tooltip, undefined);
    assert.equal(meta.entityFields.body.weight.tooltip, undefined);
    // Field labels are unchanged and still present.
    assert.equal(meta.weaponScriptFields.MaxDamage.label, "Макс. урон");
});

test("weapon platform/tooltip info is included in the static field registry data", () => {
    assert.equal(WEAPON_FIELD_INFO.MaxDamage.kind, "number");
    assert.equal(WEAPON_FIELD_INFO.FireMode.kind, "select");
    // Every numeric field with soft range provides both bounds.
    for (const [key, info] of Object.entries(WEAPON_FIELD_INFO)) {
        if (info.kind !== "number") continue;
        assert.equal(typeof info.min, "number", `${key} min`);
        if (info.softMin !== undefined) {
            assert.equal(typeof info.softMax, "number", `${key} softMax`);
        }
    }
});
