import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    applyItemScriptEdits,
    parseItemScript,
    parseModelScript,
    renderBaseModelScript,
    removeItemScriptKey,
    setItemScriptKey,
} from "../src/base/item-scripts.js";
import { parseLuaAssignment, toPlain } from "../src/base/lua-data.js";
import { renderValueLike, replaceNode, valuesEqual } from "../src/base/lua-write.js";
import {
    createBaseAssetReader,
    loadBaseState,
    normalizePending,
    resolveBaseDir,
} from "../src/base/state.js";
import {
    applyBasePlan,
    buildBasePlan,
    resolveStaticModels,
    validateBaseState,
} from "../src/base/validate.js";
import { WEAPON_SCRIPT_FIELDS } from "../src/base/field-registry.js";
import { BASE_GAME_MODEL_DEFS } from "../src/core/base-model-defs.js";
import { encodePng } from "../src/icons/png.js";
import { createUiServer } from "../src/ui/server.js";
import { packageRoot, makeTempDir, testDir } from "./helpers.js";

const ACTUAL_BASE = path.resolve(packageRoot, "..", "..", "Contents", "mods", "NizshiyIgstrel");
const MODEL_FIXTURES = path.join(testDir, "fixtures", "models");
const FBX_ASSET = fs.readFileSync(path.join(MODEL_FIXTURES, "igstrel_base_rifle.fbx"));
const PNG_ASSET = fs.readFileSync(path.join(MODEL_FIXTURES, "igstrel_rifle_base.png"));
const EXAMPLE_PACK = path.join(packageRoot, "examples", "coil-balanced", "pack.json");

/* ------------------------------ helpers ------------------------------ */

function copyBase(t, prefix = "base-editor-") {
    const directory = makeTempDir(t, prefix);
    const root = path.join(directory, "NizshiyIgstrel");
    fs.cpSync(ACTUAL_BASE, root, { recursive: true });
    return { directory, root };
}

function loadState(root, pending = {}) {
    return loadBaseState(root, { pending });
}

function planAndApply(root, state, pending = {}) {
    const plan = buildBasePlan(state, pending);
    assert.equal(plan.issues.some((issue) => issue.severity === "error"), false,
        `unexpected errors: ${JSON.stringify(plan.issues.filter((i) => i.severity === "error"))}`);
    const applied = applyBasePlan(root, plan);
    return { plan, applied };
}

function errorsOf(issues) {
    return issues.filter((issue) => issue.severity === "error");
}

function warningsOf(issues) {
    return issues.filter((issue) => issue.severity === "warning");
}

function diffLines(before, after) {
    const a = before.replace(/\r\n/g, "\n").split("\n");
    const b = after.replace(/\r\n/g, "\n").split("\n");
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
            dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
    }
    const changed = [];
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
        if (i < n && j < m && a[i] === b[j]) {
            i += 1;
            j += 1;
        } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
            changed.push({ line: j + 1, after: b[j] });
            j += 1;
        } else {
            changed.push({ line: i + 1, before: a[i] });
            i += 1;
        }
    }
    return changed;
}

async function withBaseServer(t, root) {
    const server = createUiServer({ packFile: EXAMPLE_PACK, baseDir: root });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    t.after(() => new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
    }));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const request = async (method, urlPath, body) => {
        const init = { method, headers: { Connection: "close" } };
        if (body !== undefined) {
            init.headers["Content-Type"] = "application/json";
            init.body = JSON.stringify(body);
        }
        const response = await fetch(`${base}${urlPath}`, init);
        const type = response.headers.get("content-type") ?? "";
        const payload = type.includes("application/json") ? await response.json() : await response.text();
        return { status: response.status, payload, type };
    };
    const upload = async (urlPath, data) => {
        const response = await fetch(`${base}${urlPath}`, {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream", Connection: "close" },
            body: data,
        });
        return { status: response.status, payload: await response.json() };
    };
    return { base, request, upload };
}

/* ------------------------------ parsing / round-trip ------------------------------ */

test("Lua table round-trip keeps untouched data files byte-for-byte identical", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const luaFiles = {
        mods: "42.23/media/lua/shared/Igstrel/IgstrelMods.lua",
        bodies: "42.23/media/lua/shared/Igstrel/IgstrelBodies.lua",
        calibers: "42.23/media/lua/shared/Igstrel/IgstrelCalibers.lua",
        magazines: "42.23/media/lua/shared/Igstrel/IgstrelMagazineTypes.lua",
        ammo: "42.23/media/lua/shared/Igstrel/IgstrelAmmo.lua",
        config: "42.23/media/lua/shared/Igstrel/IgstrelConfig.lua",
        economy: "42.23/media/lua/shared/Igstrel/IgstrelEconomy.lua",
    };
    const names = [
        "IgstrelMods.LIST", "IgstrelMods.ORDER", "IgstrelBodies.LIST", "IgstrelCalibers.LIST",
        "IgstrelMagazineTypes.LIST", "IgstrelMagazineTypes.ORDER", "IgstrelAmmo.TYPES",
        "IgstrelAmmo.ORDER", "IgstrelAmmo.EFFECT_DEFAULTS", "IgstrelAmmo.EFFECT_RANGES",
        "IgstrelConfig.PLATFORMS", "IgstrelConfig.WEAPON_TO_PLATFORM", "IgstrelConfig.BATTERY_CAPACITIES",
        "IgstrelConfig.BATTERY_ITEM_BY_CAPACITY", "IgstrelEconomy.CATALOG",
    ];
    for (const [key, rel] of Object.entries(luaFiles)) {
        const source = state.fileTexts[rel];
        for (const name of names) {
            const prefix = name.split(".")[0];
            const fileKey = { IgstrelMods: "mods", IgstrelBodies: "bodies", IgstrelCalibers: "calibers", IgstrelMagazineTypes: "magazines", IgstrelAmmo: "ammo", IgstrelConfig: "config", IgstrelEconomy: "economy" }[prefix];
            if (fileKey !== key) continue;
            const parsed = parseLuaAssignment(source, name);
            const plain = toPlain(parsed.node);
            assert.equal(renderValueLike(source, parsed.node, plain), source.slice(parsed.node.start, parsed.node.end),
                `${key}:${name} must render identically`);
        }
    }
    // Untouched state plans no changes.
    const plan = buildBasePlan(state, normalizePending({}));
    assert.deepEqual(plan.changed, []);
    assert.deepEqual(plan.removed, []);
});

test("Lua table edits touch only modified keys and keep comments and formatting", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const rel = "42.23/media/lua/shared/Igstrel/IgstrelMods.lua";
    const before = state.fileTexts[rel];
    state.data.mods.IgstrelModEmitterTuned.weight = 0.12;
    state.data.mods.IgstrelModEmitterTuned.modifiers.energyPercent = 25;
    const plan = buildBasePlan(state, normalizePending({}));
    const file = plan.files.find((entry) => entry.path === rel);
    assert.ok(file);
    const changed = diffLines(before, file.content);
    assert.equal(changed.length, 4);
    assert.equal(changed.some((entry) => entry.before === "        weight = 0.1,"), true);
    assert.equal(changed.some((entry) => entry.after === "        weight = 0.12,"), true);
    assert.equal(changed.some((entry) => entry.before === "        modifiers = { energyPercent = 20 },"), true);
    assert.equal(changed.some((entry) => entry.after === "        modifiers = { energyPercent = 25 },"), true);
    // Header comments survive.
    assert.match(file.content, /^-- Nizshiy: Igstrel - mods and attachments data/);
    assert.equal(parseItemScript.length > 0, true);
});

test("item script edits replace/insert/remove lines in place and keep the rest intact", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const source = state.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    let edited = applyItemScriptEdits(source, [
        { item: "Igstrel", key: "MaxDamage", rawValue: "2.5" },
        { item: "Igstrel", key: "ImpactSound", rawValue: "BodyHit" },
        { item: "Igstrel", key: "StaticModel", rawValue: "Shotgun" },
        { item: "Igstrel", key: "WorldStaticModel", rawValue: "Shotgun" },
    ]);
    const changed = diffLines(source, edited);
    assert.equal(changed.length, 6);
    assert.equal(changed.filter((entry) => entry.after?.includes("StaticModel")).length, 2);
    assert.equal(edited.split("\n").length, source.split("\n").length + 2);
    // Remove keys: back to the weight-only diff size.
    edited = applyItemScriptEdits(edited, [
        { item: "Igstrel", key: "StaticModel", rawValue: null },
        { item: "Igstrel", key: "WorldStaticModel", rawValue: null },
    ]);
    assert.equal(parseItemScript(edited).items.get("Igstrel").entries.has("StaticModel"), false);
    assert.equal(edited.split("\n").length, source.split("\n").length);
    // removeItemScriptKey equals a single-key edit through the batch API.
    const one = removeItemScriptKey(source, "Igstrel", "ImpactSound");
    assert.equal(one.split("\n").length, source.split("\n").length - 1);
    // Unknown items are rejected; synthetic empty blocks get the new key inserted.
    assert.throws(() => setItemScriptKey(source, "NoSuchItem", "Weight", "1.0"), /не найден/);
    const synthetic = "module NizshiyIgstrel\r\n{\r\n    item Empty\r\n    {\r\n    }\r\n}\r\n";
    const withKey = setItemScriptKey(synthetic, "Empty", "Weight", "1.0");
    assert.equal(parseItemScript(withKey).items.get("Empty").entries.get("Weight").value.value, 1);
});

test("model script parser and renderer round-trip existing base model scripts", () => {
    const source = renderBaseModelScript([
        {
            name: "IgstrelBase_Test",
            meshRef: "NizshiyIgstrel/test_mesh",
            textureRef: "NizshiyIgstrel/test_tex",
            block: {
                scale: 0.5,
                attachments: {
                    world: { offset: [0, 0.1, 0], rotate: [-180, 0, 0], scale: 0.75, bone: "Dummy01" },
                },
            },
        },
    ], { moduleName: "NizshiyIgstrel" });
    assert.match(source, /^\/\* Nizshiy: Igstrel/);
    const parsed = parseModelScript(source);
    assert.equal(parsed.models.length, 1);
    const model = parsed.models[0];
    assert.equal(model.name, "IgstrelBase_Test");
    assert.equal(model.mesh, "NizshiyIgstrel/test_mesh");
    assert.equal(model.texture, "NizshiyIgstrel/test_tex");
    assert.equal(model.scale, 0.5);
    assert.deepEqual(model.attachments.world, { offset: [0, 0.1, 0], rotate: [-180, 0, 0], scale: 0.75, bone: "Dummy01" });
    // No string escapes in generated script: quotes would break PZ parser.
    assert.doesNotMatch(source, /"/);
});

/* ------------------------------ validation baseline ------------------------------ */

test("baseline base state validates with no errors and only debug-flag warnings", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const issues = validateBaseState(state, normalizePending({}));
    assert.deepEqual(errorsOf(issues), []);
    assert.deepEqual(warningsOf(issues).map((issue) => issue.code).sort(), ["debug_flag", "debug_flag"]);
    assert.equal(state.physicalItems.Igstrel.script.MaxDamage, 1.1);
    assert.equal(state.physicalItems.IgstrelMk2.script.MaxDamage, 1.9);
    assert.equal(Object.keys(state.physicalItems).filter((key) => state.physicalItems[key].kind === "ammo").length, 16);
});

test("weapon script fields use integer kind for AimingPerkCritModifier and float for SplatSize", (t) => {
    assert.equal(WEAPON_SCRIPT_FIELDS.AimingPerkCritModifier.kind, "integer");
    assert.equal(WEAPON_SCRIPT_FIELDS.SplatSize.kind, "number");
    // PZ parses AimingPerkCritModifier with Integer.parseInt: fractional values
    // abort script loading (InvalidParameterException), so validation must flag them.
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.physicalItems.Igstrel.script.AimingPerkCritModifier = 5.5;
    const issues = validateBaseState(state, normalizePending({}));
    assert.equal(issues.some((issue) => issue.code === "invalid_value" && issue.path === "items.Igstrel.script.AimingPerkCritModifier"), true);
    assert.equal(buildBasePlan(state, normalizePending({})).hasErrors, true);
    // Float field accepts fractional values.
    state.physicalItems.Igstrel.script.AimingPerkCritModifier = 5;
    state.physicalItems.Igstrel.script.SplatSize = 3.5;
    const okIssues = validateBaseState(state, normalizePending({}));
    assert.deepEqual(errorsOf(okIssues), []);
});

test("base game model definitions snapshot has all model names and Shotgun attachments", () => {
    assert.equal(Object.keys(BASE_GAME_MODEL_DEFS).length, 3683);
    assert.equal(BASE_GAME_MODEL_DEFS.Shotgun[0], "weapons/firearm/PumpAction_Shotgun");
    assert.equal(BASE_GAME_MODEL_DEFS.Shotgun[2], 1.2998);
    assert.equal(typeof BASE_GAME_MODEL_DEFS.Shotgun[3], "object");
    assert.deepEqual(BASE_GAME_MODEL_DEFS.Shotgun[3].muzzle.o, [0, 0.4461, 0.0262]);
    assert.equal(BASE_GAME_MODEL_DEFS.Battery[0], "WorldItems/Battery");
});

/* ------------------------------ saving edits ------------------------------ */

test("saving an edited base writes only changed files and preserves edits for re-reading", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.physicalItems.Igstrel.script.MaxDamage = 2.5;
    state.physicalItems.Igstrel.script.ImpactSound = "BodyHit";
    state.data.mods.IgstrelModEmitterTuned.weight = 0.12;
    state.data.mods.IgstrelModEmitterTuned.modifiers.energyPercent = 25;
    state.data.bodies.IgstrelBodyRifleStd.slots.mod = 5;
    state.data.configScalars.STATION_ACCESS_DEBUG = false;
    state.data.economyScalars.MOD_INSTALL_PRICE = 25;
    state.data.catalog[0].price = 260;
    state.data.translations.itemName.ru["NizshiyIgstrel.Igstrel"] = "Игстрел (тест)";
    const { plan } = planAndApply(root, state, normalizePending({}));
    assert.deepEqual(plan.changed.sort(), [
        "42.23/media/lua/shared/Igstrel/IgstrelBodies.lua",
        "42.23/media/lua/shared/Igstrel/IgstrelConfig.lua",
        "42.23/media/lua/shared/Igstrel/IgstrelEconomy.lua",
        "42.23/media/lua/shared/Igstrel/IgstrelMods.lua",
        "42.23/media/lua/shared/Translate/RU/ItemName.json",
        "42.23/media/scripts/igstrel_items.txt",
    ].sort());
    // Reload: edits are visible and the state is clean again.
    const reloaded = loadBaseState(root);
    assert.equal(reloaded.physicalItems.Igstrel.script.MaxDamage, 2.5);
    assert.equal(reloaded.physicalItems.Igstrel.script.ImpactSound, "BodyHit");
    assert.equal(reloaded.data.mods.IgstrelModEmitterTuned.weight, 0.12);
    assert.equal(reloaded.data.mods.IgstrelModEmitterTuned.modifiers.energyPercent, 25);
    assert.equal(reloaded.data.bodies.IgstrelBodyRifleStd.slots.mod, 5);
    assert.equal(reloaded.data.configScalars.STATION_ACCESS_DEBUG, false);
    assert.equal(reloaded.data.economyScalars.MOD_INSTALL_PRICE, 25);
    assert.equal(reloaded.data.catalog[0].price, 260);
    assert.equal(reloaded.data.translations.itemName.ru["NizshiyIgstrel.Igstrel"], "Игстрел (тест)");
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
    assert.deepEqual(buildBasePlan(reloaded, normalizePending({})).changed, []);
});

test("editing a body weight and magazine weight synchronizes the script Weight after save", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.data.bodies.IgstrelBodyRifleStd.weight = 0.95;
    state.data.magazines.IgstrelMagPistol.baseWeight = 0.35;
    const { plan } = planAndApply(root, state);
    assert.ok(plan.changed.includes("42.23/media/lua/shared/Igstrel/IgstrelBodies.lua"));
    assert.ok(plan.changed.includes("42.23/media/lua/shared/Igstrel/IgstrelMagazineTypes.lua"));
    assert.ok(plan.changed.includes("42.23/media/scripts/igstrel_items.txt"));
    const reloaded = loadBaseState(root);
    const bodyItem = reloaded.physicalItems.IgstrelBodyRifleStd;
    assert.equal(bodyItem.script.Weight, 0.95);
    assert.equal(reloaded.physicalItems.IgstrelMagPistol.script.Weight, 0.35);
    assert.equal(Object.values(reloaded.physicalItems).find((item) => item.kind === "ammo").script.Weight, 0.02);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
});

/* ------------------------------ 3D models ------------------------------ */

test("reusing a base game model writes StaticModel/WorldStaticModel without creating a model script", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.physicalItems.IgstrelModEmitterTuned.model = { target: "world", reuse: "Shotgun" };
    state.physicalItems.IgstrelMk2.model = { target: "static", reuse: "Pocketwatch" };
    const { plan } = planAndApply(root, state);
    assert.ok(plan.changed.includes("42.23/media/scripts/igstrel_items.txt"));
    assert.equal(fs.existsSync(path.join(root, "42.23/media/scripts/igstrel_models.txt")), false);
    const reloaded = loadBaseState(root);
    assert.deepEqual(reloaded.physicalItems.IgstrelModEmitterTuned.model, {
        static: null,
        world: { reuse: "Shotgun" },
    });
    assert.deepEqual(reloaded.physicalItems.IgstrelMk2.model, {
        static: { reuse: "Pocketwatch" },
        world: null,
    });
    const script = reloaded.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    const modBlock = /item IgstrelModEmitterTuned\s*\{([\s\S]*?)\n    \}/.exec(script)[1];
    assert.doesNotMatch(modBlock, /(^|\n)\s*StaticModel =/);
    assert.match(modBlock, /WorldStaticModel = Shotgun,/);
    const weaponBlock = /item IgstrelMk2\s*\{([\s\S]*?)\n    \}/.exec(script)[1];
    assert.match(weaponBlock, /StaticModel = Pocketwatch,/);
    assert.doesNotMatch(weaponBlock, /(^|\n)\s*WorldStaticModel =/);
});

test("reusing a base game model with a texture/scale override creates a new base model block", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({ textures: { "textures/igstrel_rifle_base_test.png": PNGBuffer() } });
    state.physicalItems.IgstrelBattery30.model = {
        target: "both",
        reuse: "Battery",
        texture: "textures/igstrel_rifle_base_test.png",
        scale: 0.55,
        attachment: { world: { offset: [0, 0.2, 0] } },
    };
    const { plan } = planAndApply(root, state, pending);
    assert.ok(plan.changed.includes("42.23/media/scripts/igstrel_models.txt"));
    assert.ok(plan.changed.includes("common/media/textures/NizshiyIgstrel/igstrel_rifle_base_test.png"));
    const models = fs.readFileSync(path.join(root, "42.23/media/scripts/igstrel_models.txt"), "utf8");
    assert.match(models, /model IgstrelBase_IgstrelBattery30\s*\{/);
    assert.match(models, /mesh = WorldItems\/Battery,/);
    assert.match(models, /texture = NizshiyIgstrel\/igstrel_rifle_base_test,/);
    assert.match(models, /scale = 0\.55,/);
    assert.match(models, /attachment world\s*\{\s*offset = 0 0\.2 0,/);
    assert.doesNotMatch(models, /Battery_2/);
    assert.deepEqual(fs.readFileSync(path.join(root, "common/media/textures/NizshiyIgstrel/igstrel_rifle_base_test.png")), PNG_ASSET);
    const reloaded = loadBaseState(root);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
    assert.deepEqual(reloaded.physicalItems.IgstrelBattery30.model, {
        static: { reuse: "IgstrelBase_IgstrelBattery30" },
        world: { reuse: "IgstrelBase_IgstrelBattery30" },
    });
    const script = reloaded.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    const block = /item IgstrelBattery30\s*\{([\s\S]*?)\n    \}/.exec(script)[1];
    assert.match(block, /StaticModel = IgstrelBase_IgstrelBattery30,/);
    assert.match(block, /WorldStaticModel = IgstrelBase_IgstrelBattery30,/);
    // Editing the own block again updates it in place instead of creating _2.
    const again = loadBaseState(root);
    const pendingTextures = normalizePending({ textures: { "textures/igstrel_rifle_base_test.png": PNGBuffer() } });
    again.physicalItems.IgstrelBattery30.model = {
        target: "world",
        reuse: "IgstrelBase_IgstrelBattery30",
        texture: "textures/igstrel_rifle_base_test.png",
        scale: 0.9,
    };
    // The own block is a base-model (non-game) entry: its spec.source is "base" and
    // its name is the item's own block name, so it can be overridden.
    const plan2 = buildBasePlan(again, pendingTextures);
    assert.deepEqual(errorsOf(plan2.issues), []);
    const modelsFile = plan2.files.find((entry) => entry.path.endsWith("igstrel_models.txt"));
    assert.match(modelsFile.content, /model IgstrelBase_IgstrelBattery30\s*\{\s*mesh = WorldItems\/Battery,\s*texture = NizshiyIgstrel\/igstrel_rifle_base_test,\s*scale = 0\.9,/);
    assert.doesNotMatch(modelsFile.content, /IgstrelBase_IgstrelBattery30_2/);
});

function PNGBuffer() {
    return Buffer.from(PNG_ASSET);
}

test("uploaded FBX model and companion texture become model script + assets and reload cleanly", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({
        models: { "models/igstrel_base_rifle_test.fbx": FBX_ASSET },
        textures: { "textures/igstrel_rifle_base_test.png": PNG_ASSET },
    });
    state.physicalItems.IgstrelBattery15.model = {
        target: "static",
        file: "models/igstrel_base_rifle_test.fbx",
        texture: "textures/igstrel_rifle_base_test.png",
        scale: 0.4,
    };
    state.physicalItems.IgstrelAmmoPistolSimple.model = {
        target: "world",
        file: "models/igstrel_base_rifle_test.fbx",
        texture: "textures/igstrel_rifle_base_test.png",
    };
    const { plan } = planAndApply(root, state, pending);
    assert.ok(plan.changed.includes("common/media/models_X/NizshiyIgstrel/igstrel_base_rifle_test.fbx"));
    assert.ok(plan.changed.includes("common/media/textures/NizshiyIgstrel/igstrel_rifle_base_test.png"));
    assert.deepEqual(fs.readFileSync(path.join(root, "common/media/models_X/NizshiyIgstrel/igstrel_base_rifle_test.fbx")), FBX_ASSET);
    assert.deepEqual(fs.readFileSync(path.join(root, "common/media/textures/NizshiyIgstrel/igstrel_rifle_base_test.png")), PNG_ASSET);
    const models = fs.readFileSync(path.join(root, "42.23/media/scripts/igstrel_models.txt"), "utf8");
    assert.match(models, /model IgstrelBase_IgstrelBattery15\s*\{\s*mesh = NizshiyIgstrel\/igstrel_base_rifle_test,\s*texture = NizshiyIgstrel\/igstrel_rifle_base_test,\s*scale = 0\.4,/);
    assert.match(models, /model IgstrelBase_IgstrelAmmoPistolSimple\s*\{\s*mesh = NizshiyIgstrel\/igstrel_base_rifle_test,\s*texture = NizshiyIgstrel\/igstrel_rifle_base_test,/);
    const reloaded = loadBaseState(root);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
    assert.deepEqual(reloaded.physicalItems.IgstrelBattery15.model, {
        static: { reuse: "IgstrelBase_IgstrelBattery15" },
        world: null,
    });
    assert.deepEqual(reloaded.physicalItems.IgstrelAmmoPistolSimple.model, {
        static: null,
        world: { reuse: "IgstrelBase_IgstrelAmmoPistolSimple" },
    });
    // Same FBX is shared (one mesh asset), models differ per item.
    assert.equal((models.match(/mesh = NizshiyIgstrel\/igstrel_base_rifle_test,/g) ?? []).length, 2);
});

test("file model with chosen texture and structured attachment world compiles and reloads", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({
        models: { "models/igstrel_editor_world_test.fbx": FBX_ASSET },
        textures: { "textures/igstrel_editor_world_test.png": PNG_ASSET },
    });
    state.physicalItems.IgstrelBattery15.model = {
        target: "both",
        file: "models/igstrel_editor_world_test.fbx",
        texture: "textures/igstrel_editor_world_test.png",
        scale: 0.5,
        attachment: { world: { offset: [0.02, 0.13, 0], rotate: [180, 0, 180] } },
    };
    const { plan } = planAndApply(root, state, pending);
    assert.ok(plan.changed.includes("common/media/models_X/NizshiyIgstrel/igstrel_editor_world_test.fbx"));
    assert.ok(plan.changed.includes("common/media/textures/NizshiyIgstrel/igstrel_editor_world_test.png"));
    const models = fs.readFileSync(path.join(root, "42.23/media/scripts/igstrel_models.txt"), "utf8");
    assert.match(models, /model IgstrelBase_IgstrelBattery15\s*\{\s*mesh = NizshiyIgstrel\/igstrel_editor_world_test,\s*texture = NizshiyIgstrel\/igstrel_editor_world_test,\s*scale = 0\.5,\s*attachment world\s*\{\s*offset = 0\.02 0\.13 0,\s*rotate = 180 0 180,/);
    assert.deepEqual(fs.readFileSync(path.join(root, "common/media/textures/NizshiyIgstrel/igstrel_editor_world_test.png")), PNG_ASSET);
    const reloaded = loadBaseState(root);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
    assert.deepEqual(reloaded.physicalItems.IgstrelBattery15.model, {
        static: { reuse: "IgstrelBase_IgstrelBattery15" },
        world: { reuse: "IgstrelBase_IgstrelBattery15" },
    });
    const own = reloaded.data.modelScript.find((entry) => entry.name === "IgstrelBase_IgstrelBattery15");
    assert.equal(own.texture, "NizshiyIgstrel/igstrel_editor_world_test");
    assert.deepEqual(own.attachments, { world: { offset: [0.02, 0.13, 0], rotate: [180, 0, 180] } });
});

test("model validation rejects bad reuse, bad attachment, missing uploads and bad file types", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({
        models: { "models/not-fbx.fbx": Buffer.from("nope") },
        textures: { "textures/bad.png": Buffer.from("nope") },
    });
    const cases = [
        [{ target: "both", reuse: "NoSuchModelXYZ" }, "unknown_reuse_model"],
        [{ target: "both", reuse: "" }, "invalid_value"],
        [{ target: "world", reuse: "Shotgun", texture: "textures/missing.png" }, "model_texture_missing"],
        [{ target: "world", reuse: "Shotgun", texture: "textures/bad.png" }, "model_texture_not_png"],
        [{ target: "world", reuse: "Shotgun", texture: "../evil.png" }, "invalid_model_texture_path"],
        [{ target: "world", reuse: "Shotgun", scale: 0 }, "invalid_value"],
        [{ target: "world", reuse: "Shotgun", attachment: [] }, "invalid_type"],
        [{ target: "world", reuse: "Shotgun", attachment: { "bad name": { offset: [0, 0, 0] } } }, "invalid_value"],
        [{ target: "world", reuse: "Shotgun", attachment: { world: { offset: [0, 1] } } }, "invalid_value"],
        [{ target: "world", reuse: "Shotgun", attachment: { world: { nope: 1 } } }, "unknown_field"],
        [{ target: "weird", reuse: "Shotgun" }, "invalid_value"],
        [{ target: "both", file: "models/not-fbx.fbx" }, "model_not_fbx"],
        [{ target: "both", file: "models/missing.fbx" }, "model_file_missing"],
        [{ target: "both", file: "../escape.fbx" }, "invalid_model_path"],
        [{ target: "both", file: "models/rifle.obj" }, "invalid_model_path"],
        [{ target: "both", reuse: "Shotgun", foo: 1 }, "unknown_field"],
    ];
    for (const [model, code] of cases) {
        state.physicalItems.IgstrelMk2.model = model;
        const issues = validateBaseState(state, pending);
        assert.equal(issues.some((issue) => issue.code === code), true,
            `${JSON.stringify(model)} -> ${code}; got ${issues.map((i) => i.code).join(",")}`);
    }
});

function scriptItemBlock(script, itemName) {
    const match = new RegExp(`item ${itemName}\\s*\\{([\\s\\S]*?)\\n    \\}`).exec(script);
    assert.ok(match, `item ${itemName} block not found`);
    return match[1];
}

function modelBlock(script, modelName) {
    const match = new RegExp(`model ${modelName}\\s*\\{([\\s\\S]*?)\\n    \\}`).exec(script);
    assert.ok(match, `model ${modelName} block not found`);
    return match[1];
}

test("aimed firearms without a muzzle attachment on the held model warn before save", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    // Held model reuses a model block that has no `muzzle` attachment.
    state.physicalItems.Igstrel.model = { target: "both", reuse: "Pocketwatch" };
    state.physicalItems.IgstrelMk2.model = { target: "both", reuse: "Pocketwatch" };
    let issues = validateBaseState(state, normalizePending({}));
    const muzzleWarnings = issues.filter((issue) => issue.code === "firearm_muzzle_missing");
    assert.deepEqual(muzzleWarnings.map((issue) => issue.path).sort(), [
        "items.Igstrel.model.static",
        "items.IgstrelMk2.model.static",
    ]);
    assert.equal(muzzleWarnings.every((issue) => issue.severity === "warning"), true);
    // Adding `muzzle` to the reused model block (override) silences the warning.
    state.physicalItems.Igstrel.model = {
        target: "both",
        reuse: "Pocketwatch",
        attachment: { muzzle: { offset: [0, 0.45, 0], rotate: [-90, 0, -180] } },
    };
    state.physicalItems.IgstrelMk2.model = {
        target: "both",
        reuse: "Pocketwatch",
        attachment: { muzzle: { offset: [0, 0.45, 0], rotate: [-90, 0, -180] } },
    };
    issues = validateBaseState(state, normalizePending({}));
    assert.equal(issues.some((issue) => issue.code === "firearm_muzzle_missing"), false);
    // A base-game aimed firearm with a muzzle attachment never warns.
    state.physicalItems.Igstrel.model = { target: "both", reuse: "AssaultRifle" };
    state.physicalItems.IgstrelMk2.model = { target: "both", reuse: "AssaultRifle" };
    issues = validateBaseState(state, normalizePending({}));
    assert.equal(issues.some((issue) => issue.code === "firearm_muzzle_missing"), false);
    // Non-aimed weapons (melee) are not checked.
    state.physicalItems.Igstrel.model = { target: "both", reuse: "Pocketwatch" };
    state.physicalItems.IgstrelMk2.model = { target: "both", reuse: "Pocketwatch" };
    state.physicalItems.IgstrelMk2.script.IsAimedFirearm = false;
    issues = validateBaseState(state, normalizePending({}));
    assert.deepEqual(issues.filter((issue) => issue.code === "firearm_muzzle_missing").map((issue) => issue.path), [
        "items.Igstrel.model.static",
    ]);
});

test("adding and renaming a 3D model of a weapon synchronizes WeaponSprite", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({ textures: { "textures/weapon_sync_test.png": PNG_ASSET } });
    // Igstrel had no model: a reuse-override creates IgstrelBase_Igstrel.
    state.physicalItems.Igstrel.model = {
        target: "both",
        reuse: "Battery",
        texture: "textures/weapon_sync_test.png",
        scale: 0.5,
    };
    planAndApply(root, state, pending);
    let reloaded = loadBaseState(root);
    assert.deepEqual(reloaded.physicalItems.Igstrel.model, {
        static: { reuse: "IgstrelBase_Igstrel" },
        world: { reuse: "IgstrelBase_Igstrel" },
    });
    let script = reloaded.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    assert.match(scriptItemBlock(script, "Igstrel"), /WeaponSprite = NizshiyIgstrel\.IgstrelBase_Igstrel,/);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
    assert.deepEqual(buildBasePlan(reloaded, normalizePending({})).changed, []);

    // Renaming the model to a base-game model updates WeaponSprite to that bare name.
    reloaded.physicalItems.Igstrel.model = { target: "static", reuse: "Pocketwatch" };
    planAndApply(root, reloaded, normalizePending({}));
    reloaded = loadBaseState(root);
    assert.equal(reloaded.physicalItems.Igstrel.script.WeaponSprite, "Pocketwatch");
    script = reloaded.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    assert.match(scriptItemBlock(script, "Igstrel"), /WeaponSprite = Pocketwatch,/);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
});

test("manual WeaponSprite edits are preserved when the weapon model is unchanged", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.physicalItems.IgstrelMk2.script.WeaponSprite = "CustomSprite";
    planAndApply(root, state, normalizePending({}));
    const reloaded = loadBaseState(root);
    assert.equal(reloaded.physicalItems.IgstrelMk2.script.WeaponSprite, "CustomSprite");
    // An explicit manual value is kept even when the model changes in the same edit.
    reloaded.physicalItems.IgstrelMk2.script.WeaponSprite = "AnotherCustomSprite";
    reloaded.physicalItems.IgstrelMk2.model = { target: "both", reuse: "Shotgun" };
    const plan = buildBasePlan(reloaded, normalizePending({}));
    const script = plan.files.find((entry) => entry.path.endsWith("igstrel_items.txt"))?.content
        ?? reloaded.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    assert.match(scriptItemBlock(script, "IgstrelMk2"), /WeaponSprite = AnotherCustomSprite,/);
});

test("removing a model reverts an auto-synced WeaponSprite to the pristine value", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({ textures: { "textures/weapon_sync_test.png": PNG_ASSET } });
    state.physicalItems.Igstrel.model = {
        target: "both",
        reuse: "Battery",
        texture: "textures/weapon_sync_test.png",
        scale: 0.5,
    };
    const addedPlan = buildBasePlan(state, pending);
    const addedScript = addedPlan.files.find((entry) => entry.path.endsWith("igstrel_items.txt"))?.content ?? "";
    assert.match(scriptItemBlock(addedScript, "Igstrel"), /WeaponSprite = NizshiyIgstrel\.IgstrelBase_Igstrel,/);
    // Emulate the UI: the model is removed and the auto-synced value is tracked in-session.
    const item = state.physicalItems.Igstrel;
    item.script.WeaponSprite = "NizshiyIgstrel.IgstrelBase_Igstrel";
    item._weaponSpriteAutoValue = "NizshiyIgstrel.IgstrelBase_Igstrel";
    item.model = null;
    const removedPlan = buildBasePlan(state, pending);
    // Reverting the model restores the original WeaponSprite, so the item script
    // matches the pristine file and is not scheduled for writing.
    assert.equal(removedPlan.files.some((entry) => entry.path.endsWith("igstrel_items.txt")), false);
});

test("ammo models are separate per caliber x type and can reuse another item's model", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.physicalItems.IgstrelMk2.model = { target: "both", reuse: "Shotgun" };
    state.physicalItems.IgstrelAmmoPistolSimple.model = { target: "both", reuse: "Shotgun" };
    state.physicalItems.IgstrelAmmoRifleASimple.model = { target: "world", reuse: "Shotgun" };
    state.physicalItems.IgstrelAmmoPistolExplosive.model = { target: "both", reuse: "Pocketwatch" };
    const { plan } = planAndApply(root, state);
    assert.ok(plan.changed.includes("42.23/media/scripts/igstrel_items.txt"));
    const reloaded = loadBaseState(root);
    assert.deepEqual(reloaded.physicalItems.IgstrelAmmoPistolSimple.model, {
        static: { reuse: "Shotgun" },
        world: { reuse: "Shotgun" },
    });
    assert.deepEqual(reloaded.physicalItems.IgstrelAmmoRifleASimple.model, {
        static: null,
        world: { reuse: "Shotgun" },
    });
    assert.deepEqual(reloaded.physicalItems.IgstrelAmmoPistolExplosive.model, {
        static: { reuse: "Pocketwatch" },
        world: { reuse: "Pocketwatch" },
    });
    assert.equal(reloaded.physicalItems.IgstrelAmmoRifleAExplosive.model, null);
    // No new blocks needed: all reuse base game models.
    assert.equal(fs.existsSync(path.join(root, "42.23/media/scripts/igstrel_models.txt")), false);
});

/* ------------------------------ icons ------------------------------ */

test("changing an icon of one item to a unique name warns about sharing and keeps other items unchanged", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const item = state.physicalItems.IgstrelBattery15;
    // Shared icon: renaming only this item to the same shared name changes nothing.
    // Instead give a unique name with an uploaded icon.
    const pending = normalizePending({ icons: { IgstrelBattery15: { data: makeIcon(32) } } });
    item.iconName = "IgstrelBattery15";
    const issues = validateBaseState(state, pending);
    assert.deepEqual(errorsOf(issues), []);
    assert.equal(issues.some((issue) => issue.code === "shared_icon"), false);
    const { plan } = planAndApply(root, state, pending);
    assert.ok(plan.changed.includes("common/media/textures/Item_IgstrelBattery15.png"));
    assert.ok(plan.changed.includes("42.23/media/scripts/igstrel_items.txt"));
    const reloaded = loadBaseState(root);
    assert.equal(reloaded.physicalItems.IgstrelBattery15.iconName, "IgstrelBattery15");
    // Other batteries still use the shared icon file.
    assert.equal(reloaded.physicalItems.IgstrelBattery30.iconName, "IgstrelBattery");
    assert.equal(reloaded.physicalItems.IgstrelBattery45.iconName, "IgstrelBattery");
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
});

test("shared icon warning appears when an item is pointed at a shared icon, and bad icon uploads fail", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.physicalItems.IgstrelModEmitterTuned.iconName = "IgstrelBattery";
    const issues = validateBaseState(state, normalizePending({}));
    const shared = issues.find((issue) => issue.code === "shared_icon");
    assert.ok(shared);
    assert.match(shared.message, /IgstrelBattery15/);
    // Icon file missing.
    state.physicalItems.IgstrelModEmitterTuned.iconName = "NoSuchIcon";
    assert.equal(validateBaseState(state, normalizePending({})).some((issue) => issue.code === "missing_icon"), true);
    // Pending icon that is not a PNG.
    const pending = normalizePending({ icons: { IgstrelModEmitterTuned: { data: Buffer.from("bad") } } });
    assert.equal(validateBaseState(state, pending).some((issue) => issue.code === "missing_icon"), true);
});

function makeIcon(size = 32) {
    const rgba = new Uint8Array(size * size * 4);
    for (let index = 0; index < size * size; index += 1) {
        rgba[index * 4] = 30;
        rgba[index * 4 + 1] = 110;
        rgba[index * 4 + 2] = 200;
        rgba[index * 4 + 3] = 255;
    }
    return encodePng(size, size, rgba);
}
/* ------------------------------ validation errors ------------------------------ */

test("validation reports unknown modifier, bad references, bad ammo effect and duplicate catalog", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.data.mods.IgstrelModEmitterTuned.modifiers.nope = 5;
    state.data.mods.IgstrelModEmitterTuned.requiresAll = ["IgstrelModGhost"];
    state.data.mods.IgstrelModEmitterTuned.weight = 0;
    state.data.ammoTypes.Explosive.effects.explosionRadius = 99;
    state.data.ammoTypes.Explosive.effects.nope = 1;
    state.data.catalog.push({ ...state.data.catalog[0] });
    state.data.economyScalars.SELL_PRICE_PERCENT = 250;
    state.data.configScalars.ELECTRICAL_LEVEL_THRESHOLD = 50;
    state.data.bodies.IgstrelBodyRifleStd.calibers = ["RifleA", "RifleGhost"];
    state.data.magazines.IgstrelMagPistol.capacity = 0;
    state.data.platforms.pistol.defaultBody = "IgstrelBodyGhost";
    const issues = validateBaseState(state, normalizePending({}));
    const codes = new Set(issues.map((issue) => issue.code));
    for (const code of [
        "unknown_modifier", "unknown_reference", "invalid_value", "unknown_ammo_effect",
        "duplicate_catalog_item",
    ]) {
        assert.equal(codes.has(code), true, `expected ${code}`);
    }
    const paths = issues.filter((issue) => issue.severity === "error").map((issue) => issue.path);
    assert.ok(paths.includes("mods.IgstrelModEmitterTuned.params.modifiers.nope"));
    assert.ok(paths.includes("mods.IgstrelModEmitterTuned.params.requiresAll"));
    assert.ok(paths.includes("mods.IgstrelModEmitterTuned.params.weight"));
    assert.ok(paths.includes("ammoTypes.Explosive.effects.explosionRadius"));
    assert.ok(paths.includes("ammoTypes.Explosive.effects.nope"));
    assert.ok(paths.includes("catalog.44"));
    assert.ok(paths.includes("economy.SELL_PRICE_PERCENT"));
    assert.ok(paths.includes("config.ELECTRICAL_LEVEL_THRESHOLD"));
    assert.ok(paths.includes("bodies.IgstrelBodyRifleStd.params.calibers"));
    assert.ok(paths.includes("magazines.IgstrelMagPistol.capacity"));
    assert.ok(paths.includes("items.Igstrel.platform.defaultBody"));
    // Save refuses when there are errors, even if a plan can be built.
    const plan = buildBasePlan(state, normalizePending({}));
    assert.equal(plan.hasErrors, true);
});

test("removing a model clears StaticModel/WorldStaticModel and removes an orphaned model script", (t) => {
    const { root } = copyBase(t);
    let state = loadBaseState(root);
    state.physicalItems.IgstrelMk2.model = { target: "both", reuse: "Pocketwatch" };
    // Create the model script via a reuse-override first.
    state.physicalItems.IgstrelBattery15.model = { target: "both", reuse: "Battery", scale: 0.7 };
    const pending = normalizePending({});
    let result = planAndApply(root, state, pending);
    assert.ok(result.plan.changed.includes("42.23/media/scripts/igstrel_models.txt"));
    state = loadBaseState(root);
    assert.deepEqual(state.physicalItems.IgstrelBattery15.model, {
        static: { reuse: "IgstrelBase_IgstrelBattery15" },
        world: { reuse: "IgstrelBase_IgstrelBattery15" },
    });
    // Remove both models and save: script fields go away.
    state.physicalItems.IgstrelMk2.model = null;
    state.physicalItems.IgstrelBattery15.model = null;
    result = planAndApply(root, state, pending);
    const reloaded = loadBaseState(root);
    assert.equal(reloaded.physicalItems.IgstrelMk2.model, null);
    assert.equal(reloaded.physicalItems.IgstrelBattery15.model, null);
    const script = reloaded.fileTexts["42.23/media/scripts/igstrel_items.txt"];
    assert.doesNotMatch(script, /StaticModel|WorldStaticModel/);
    // Orphaned model script is removed (no blocks remain).
    assert.deepEqual(result.plan.removed, ["42.23/media/scripts/igstrel_models.txt"]);
    assert.equal(fs.existsSync(path.join(root, "42.23/media/scripts/igstrel_models.txt")), false);
});

test("held and world models use separate blocks with independent transforms and reload distinctly", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const pending = normalizePending({
        textures: {
            "textures/hold_tex.png": PNG_ASSET,
            "textures/world_tex.png": PNG_ASSET,
        },
    });
    state.physicalItems.IgstrelBattery15.model = {
        static: {
            reuse: "Battery",
            texture: "textures/hold_tex.png",
            scale: 0.25,
            attachment: {
                Bip01_Prop1: { offset: [0.01, 0.02, 0.03], rotate: [0, 90, 0] },
            },
        },
        world: {
            reuse: "Battery",
            texture: "textures/world_tex.png",
            scale: 0.5,
            attachment: {
                world: { offset: [0, 0.1, 0], rotate: [180, 0, 180] },
            },
        },
    };
    const { plan } = planAndApply(root, state, pending);
    const modelsScript = "42.23/media/scripts/igstrel_models.txt";
    const itemsScript = "42.23/media/scripts/igstrel_items.txt";
    assert.ok(plan.changed.includes(modelsScript));
    assert.ok(plan.changed.includes("common/media/textures/NizshiyIgstrel/hold_tex.png"));
    assert.ok(plan.changed.includes("common/media/textures/NizshiyIgstrel/world_tex.png"));
    const models = fs.readFileSync(path.join(root, modelsScript), "utf8");
    const held = modelBlock(models, "IgstrelBase_IgstrelBattery15");
    assert.match(held, /mesh = WorldItems\/Battery,/);
    assert.match(held, /texture = NizshiyIgstrel\/hold_tex,/);
    assert.match(held, /scale = 0\.25,/);
    assert.match(held, /attachment Bip01_Prop1\s*\{[\s\S]*?offset = 0\.01 0\.02 0\.03,[\s\S]*?rotate = 0 90 0,/);
    assert.doesNotMatch(held, /attachment world/);
    const world = modelBlock(models, "IgstrelBase_IgstrelBattery15_World");
    assert.match(world, /mesh = WorldItems\/Battery,/);
    assert.match(world, /texture = NizshiyIgstrel\/world_tex,/);
    assert.match(world, /scale = 0\.5,/);
    assert.match(world, /attachment world\s*\{[\s\S]*?offset = 0 0\.1 0,[\s\S]*?rotate = 180 0 180,/);
    assert.doesNotMatch(world, /Bip01_Prop1/);
    const script = fs.readFileSync(path.join(root, itemsScript), "utf8");
    const itemBlock = scriptItemBlock(script, "IgstrelBattery15");
    assert.match(itemBlock, /StaticModel = IgstrelBase_IgstrelBattery15,/);
    assert.match(itemBlock, /WorldStaticModel = IgstrelBase_IgstrelBattery15_World,/);

    const reloaded = loadBaseState(root);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
    assert.deepEqual(reloaded.physicalItems.IgstrelBattery15.model, {
        static: { reuse: "IgstrelBase_IgstrelBattery15" },
        world: { reuse: "IgstrelBase_IgstrelBattery15_World" },
    });
    const info = reloaded.modelInfo.IgstrelBattery15;
    assert.equal(info.staticModel, "IgstrelBase_IgstrelBattery15");
    assert.equal(info.worldStaticModel, "IgstrelBase_IgstrelBattery15_World");
    assert.equal(info.static.blockName, "IgstrelBase_IgstrelBattery15");
    assert.equal(info.world.blockName, "IgstrelBase_IgstrelBattery15_World");
    assert.equal(info.static.createBlock, false);
    assert.equal(info.world.createBlock, false);
    const parsed = reloaded.data.modelScript.find((entry) => entry.name === "IgstrelBase_IgstrelBattery15_World");
    assert.deepEqual(parsed.attachments, { world: { offset: [0, 0.1, 0], rotate: [180, 0, 180] } });

    // Editing only the world slot updates its own block in place and keeps the
    // held block (and the item script) unchanged.
    reloaded.physicalItems.IgstrelBattery15.model = {
        static: { reuse: "IgstrelBase_IgstrelBattery15" },
        world: { reuse: "IgstrelBase_IgstrelBattery15_World", scale: 0.75 },
    };
    const plan2 = buildBasePlan(reloaded, normalizePending({}));
    assert.deepEqual(errorsOf(plan2.issues), []);
    assert.ok(plan2.changed.includes(modelsScript));
    assert.equal(plan2.changed.includes(itemsScript), false);
    const modelsAfter = plan2.files.find((entry) => entry.path === modelsScript).content;
    assert.match(modelBlock(modelsAfter, "IgstrelBase_IgstrelBattery15"), /scale = 0\.25,/);
    assert.match(modelBlock(modelsAfter, "IgstrelBase_IgstrelBattery15_World"), /scale = 0\.75,/);
    assert.doesNotMatch(modelsAfter, /IgstrelBase_IgstrelBattery15_World_2/);
    assert.doesNotMatch(modelsAfter, /IgstrelBase_IgstrelBattery15_2/);
});

test("overrides on any reused model are allowed and get the item's own block", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    const sourceBefore = state.data.modelScript.find((entry) => entry.name === "IgstrelBase_IgstrelMk2");
    assert.ok(sourceBefore, "expected the base mod model block to exist");
    state.physicalItems.IgstrelBattery15.model = {
        static: {
            reuse: "IgstrelBase_IgstrelMk2",
            scale: 0.9,
            attachment: { Bip01_Prop2: { offset: [0, 0.01, 0], rotate: [0, 0, 45] } },
        },
        world: null,
    };
    planAndApply(root, state);
    const reloaded = loadBaseState(root);
    assert.deepEqual(errorsOf(validateBaseState(reloaded, normalizePending({}))), []);
    assert.deepEqual(reloaded.physicalItems.IgstrelBattery15.model, {
        static: { reuse: "IgstrelBase_IgstrelBattery15" },
        world: null,
    });
    // The shared source block stays intact for its original item.
    const sourceAfter = reloaded.data.modelScript.find((entry) => entry.name === "IgstrelBase_IgstrelMk2");
    assert.deepEqual(
        {
            mesh: sourceAfter.mesh,
            texture: sourceAfter.texture,
            scale: sourceAfter.scale,
            attachments: sourceAfter.attachments,
        },
        {
            mesh: sourceBefore.mesh,
            texture: sourceBefore.texture,
            scale: sourceBefore.scale,
            attachments: sourceBefore.attachments,
        },
    );
    const own = reloaded.data.modelScript.find((entry) => entry.name === "IgstrelBase_IgstrelBattery15");
    assert.equal(own.mesh, sourceBefore.mesh);
    assert.equal(own.texture, sourceBefore.texture);
    assert.equal(own.scale, 0.9);
    assert.deepEqual(own.attachments.Bip01_Prop2, {
        offset: [0, 0.01, 0],
        rotate: [0, 0, 45],
    });
});

test("world-only custom model keeps the base block name and slot validation paths are explicit", (t) => {
    const { root } = copyBase(t);
    const state = loadBaseState(root);
    state.physicalItems.IgstrelBattery30.model = {
        static: null,
        world: { reuse: "Battery", scale: 0.6 },
    };
    planAndApply(root, state);
    const modelsScript = "42.23/media/scripts/igstrel_models.txt";
    const models = fs.readFileSync(path.join(root, modelsScript), "utf8");
    assert.match(modelBlock(models, "IgstrelBase_IgstrelBattery30"), /scale = 0\.6,/);
    let reloaded = loadBaseState(root);
    assert.deepEqual(reloaded.physicalItems.IgstrelBattery30.model, {
        static: null,
        world: { reuse: "IgstrelBase_IgstrelBattery30" },
    });

    reloaded.physicalItems.IgstrelBattery15.model = { static: { reuse: "NoSuchModelXYZ" }, world: null };
    const issues = validateBaseState(reloaded, normalizePending({}));
    assert.equal(issues.some((issue) => issue.code === "unknown_reuse_model"
        && issue.path === "items.IgstrelBattery15.model.static.reuse"), true);
    reloaded.physicalItems.IgstrelBattery15.model = { static: null, world: null };
    const emptyIssues = validateBaseState(reloaded, normalizePending({}));
    assert.equal(emptyIssues.some((issue) => issue.code === "invalid_value"
        && issue.path === "items.IgstrelBattery15.model"), true);
});

/* ------------------------------ HTTP API ------------------------------ */

test("base editor HTTP API loads, imports, validates and saves a base copy", async (t) => {
    const { root } = copyBase(t, "base-http-");
    const { base, request, upload } = await withBaseServer(t, root);
    const loaded = await request("GET", "/api/base");
    assert.equal(loaded.status, 200);
    assert.equal(loaded.payload.ok, true);
    assert.equal(loaded.payload.base.moduleName, "NizshiyIgstrel");
    assert.equal(loaded.payload.options.baseModels.includes("Shotgun"), true);
    assert.equal(loaded.payload.meta.weaponScriptFields.MaxDamage.kind, "number");
    assert.equal(loaded.payload.issues.some((issue) => issue.severity === "error"), false);
    const state = loaded.payload.base;

    // Imports
    assert.equal((await upload("/api/base/model-import?name=x.fbx", Buffer.from("bad"))).status, 400);
    assert.equal((await upload("/api/base/model-import?name=x.txt", FBX_ASSET)).status, 400);
    assert.equal((await upload("/api/base/texture-import?name=x.png", Buffer.from("bad"))).status, 400);
    const modelUp = await upload("/api/base/model-import?name=api_test_rifle.fbx", FBX_ASSET);
    assert.equal(modelUp.payload.token, "models/api_test_rifle.fbx");
    assert.deepEqual(modelUp.payload.textureNames, ["igstrel_rifle_base.png"]);
    const modelAgain = await upload("/api/base/model-import?name=api_test_rifle.fbx", FBX_ASSET);
    assert.equal(modelAgain.payload.existed, true);
    const modelOther = await upload("/api/base/model-import?name=api_test_rifle.fbx", Buffer.concat([FBX_ASSET, Buffer.from([0])]));
    assert.equal(modelOther.payload.token, "models/api_test_rifle_2.fbx");
    const textureUp = await upload("/api/base/texture-import?name=api_test_texture.png", PNG_ASSET);
    assert.equal(textureUp.payload.token, "textures/api_test_texture.png");
    const iconUp = await upload("/api/base/icon-import?name=Item_IgstrelBattery15.png", makeIcon(32));
    assert.equal(iconUp.payload.iconName, "IgstrelBattery15");
    assert.equal(typeof iconUp.payload.width, "number");

    // Pending asset preview and base icon bytes (uploaded PNG serves before save).
    const pendingPreview = await fetch(`${base}/api/base/texture?file=${encodeURIComponent("pending:textures/api_test_texture.png")}`);
    assert.equal(pendingPreview.status, 200);
    assert.deepEqual(Buffer.from(await pendingPreview.arrayBuffer()), PNG_ASSET);
    const pendingIcon = await fetch(`${base}/api/base/icon?name=IgstrelBattery15`);
    assert.equal(pendingIcon.status, 200);
    assert.equal(pendingIcon.headers.get("content-type"), "image/png");
    assert.equal((await request("GET", "/api/base/texture?file=../../pack.json")).status, 400);
    const iconsBeforeSave = await request("GET", "/api/base");
    assert.equal(iconsBeforeSave.payload.pendingMeta.icons.length, 1);
    assert.equal(iconsBeforeSave.payload.pendingMeta.icons[0].token, "IgstrelBattery15");

    // Apply edits to the state fetched after uploads (pending assets are server-side).
    const reloaded = await request("GET", "/api/base");
    const work = reloaded.payload.base;
    assert.equal(reloaded.payload.pendingMeta.models.length, 2);
    assert.deepEqual(reloaded.payload.pendingMeta.models[0].textureNames, ["igstrel_rifle_base.png"]);
    work.physicalItems.IgstrelBattery15.model = { target: "static", file: "models/api_test_rifle.fbx", scale: 0.4 };
    work.physicalItems.IgstrelBattery30.model = { target: "both", reuse: "Battery", texture: "textures/api_test_texture.png", scale: 0.55 };
    work.physicalItems.IgstrelBattery15.iconName = "IgstrelBattery15";
    work.physicalItems.Igstrel.script.MaxDamage = 2.2;
    work.data.mods.IgstrelModEmitterTuned.weight = 0.12;

    const validated = await request("POST", "/api/base/validate", { base: work });
    assert.equal(validated.status, 200);
    assert.equal(validated.payload.errors, false, JSON.stringify(validated.payload.issues));
    assert.equal(validated.payload.changed.includes("42.23/media/scripts/igstrel_models.txt"), true);
    assert.equal(validated.payload.changed.includes("common/media/models_X/NizshiyIgstrel/api_test_rifle.fbx"), true);
    assert.equal(validated.payload.changed.includes("common/media/textures/NizshiyIgstrel/api_test_texture.png"), true);
    assert.equal(validated.payload.changed.includes("common/media/textures/Item_IgstrelBattery15.png"), true);
    assert.equal(validated.payload.changed.includes("42.23/media/lua/shared/Igstrel/IgstrelMods.lua"), true);
    assert.equal(validated.payload.changed.includes("42.23/media/lua/shared/Igstrel/IgstrelBodies.lua"), false);
    assert.equal(validated.payload.modelInfo.IgstrelBattery15.staticModel, "IgstrelBase_IgstrelBattery15");
    assert.equal(validated.payload.modelInfo.IgstrelBattery30.worldStaticModel, "IgstrelBase_IgstrelBattery30");
    assert.equal(typeof validated.payload.previews["42.23/media/scripts/igstrel_models.txt"], "string");
    assert.equal(typeof validated.payload.originals["42.23/media/scripts/igstrel_models.txt"], "string");

    const badWork = JSON.parse(JSON.stringify(work));
    badWork.physicalItems.Igstrel.script.MaxDamage = "abc";
    const badVal = await request("POST", "/api/base/validate", { base: badWork });
    assert.equal(badVal.status, 200);
    assert.equal(badVal.payload.errors, true);
    const refused = await request("POST", "/api/base/save", { base: badWork });
    assert.equal(refused.status, 422);
    assert.equal(refused.payload.ok, false);

    const saved = await request("POST", "/api/base/save", { base: work });
    assert.equal(saved.status, 200);
    assert.equal(saved.payload.ok, true, saved.payload.error);
    assert.equal(saved.payload.written.includes("common/media/models_X/NizshiyIgstrel/api_test_rifle.fbx"), true);
    assert.equal(saved.payload.written.includes("common/media/textures/NizshiyIgstrel/api_test_texture.png"), true);
    assert.equal(saved.payload.written.includes("common/media/textures/Item_IgstrelBattery15.png"), true);
    assert.deepEqual(saved.payload.pendingMeta.models, []);
    assert.deepEqual(errorsOf(saved.payload.issues), []);
    // Save response carries fresh meta so the UI shows saved model transforms
    // without reloading the page.
    assert.equal(saved.payload.meta.baseScriptModelDefs.IgstrelBase_IgstrelBattery15.scale, 0.4);
    assert.equal(saved.payload.meta.baseScriptModelDefs.IgstrelBase_IgstrelBattery30.scale, 0.55);
    // Base reloads with the saved models and no changes pending.
    const after = await request("GET", "/api/base");
    assert.deepEqual(after.payload.base.physicalItems.IgstrelBattery15.model, {
        static: { reuse: "IgstrelBase_IgstrelBattery15" },
        world: null,
    });
    const validatedAgain = await request("POST", "/api/base/validate", { base: after.payload.base });
    assert.deepEqual(validatedAgain.payload.changed, []);
});


test("base editor rejects malformed state payloads and invalid base directories", async (t) => {
    const directory = makeTempDir(t, "base-missing-");
    const server = createUiServer({ packFile: EXAMPLE_PACK, baseDir: path.join(directory, "no-base") });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
    }));
    const port = server.address().port;
    const get = await fetch(`http://127.0.0.1:${port}/api/base`);
    const body = await get.json();
    assert.equal(body.ok, false);
    assert.match(body.error, /не найдена/i);
    assert.equal(resolveBaseDir(directory), null);
});
