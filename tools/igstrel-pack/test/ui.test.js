import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createUiServer } from "../src/ui/server.js";
import { compilePack } from "../src/core/compile.js";
import { createAssetReader } from "../src/cli/io.js";
import { makeItemPlaceholder } from "../src/icons/placeholder.js";
import { cloneExamplePack, examplePackPath, makeTempDir, testDir } from "./helpers.js";

const MODEL_FIXTURES = path.join(testDir, "fixtures", "models");
const FBX_ASSET = fs.readFileSync(path.join(MODEL_FIXTURES, "igstrel_base_rifle.fbx"));
const PNG_ASSET = fs.readFileSync(path.join(MODEL_FIXTURES, "igstrel_rifle_base.png"));

async function withServer(t, packFile, options = {}) {
    const server = createUiServer({ packFile, ...options });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const request = async (method, urlPath, body) => {
        const init = { method, headers: {} };
        if (body !== undefined) {
            init.headers["Content-Type"] = "application/json";
            init.body = JSON.stringify(body);
        }
        const response = await fetch(`${base}${urlPath}`, init);
        const type = response.headers.get("content-type") ?? "";
        const payload = type.includes("application/json")
            ? await response.json()
            : await response.text();
        return { status: response.status, payload, type };
    };
    return { server, base, request };
}

function copyExample(t, prefix = "ui-") {
    const directory = makeTempDir(t, prefix);
    const packFile = path.join(directory, "pack.json");
    fs.copyFileSync(examplePackPath, packFile);
    return { directory, packFile };
}

test("UI server serves the page and static assets from 127.0.0.1", async (t) => {
    const { packFile } = copyExample(t);
    const { request } = await withServer(t, packFile);
    const page = await request("GET", "/");
    assert.equal(page.status, 200);
    assert.match(page.type, /text\/html/);
    assert.match(page.payload, /igstrel-pack/);
    assert.match(page.payload, /\/app\.js/);
    assert.match(page.payload, /id="tabModel"/);
    assert.match(page.payload, /id="modelView"/);
    const script = await request("GET", "/app.js");
    assert.equal(script.status, 200);
    assert.match(script.payload, /\/api\/validate/);
    assert.match(script.payload, /\/shared\/model-ops\.js/);
    assert.match(script.payload, /\/modules\/model-preview\/vm\.js/);
    for (const asset of [
        "/modules/model-preview/vm.js",
        "/modules/model-preview/view.js",
        "/modules/model-preview/scene.js",
        "/modules/model-preview/transform.js",
        "/modules/model-preview/orbit.js",
    ]) {
        const moduleResponse = await request("GET", asset);
        assert.equal(moduleResponse.status, 200, asset);
        assert.match(moduleResponse.type, /javascript/, asset);
    }
    const shared = await request("GET", "/shared/model-ops.js");
    assert.equal(shared.status, 200);
    assert.match(shared.payload, /export function adjustSlot/);
    const notShared = await request("GET", "/shared/server.js");
    assert.equal(notShared.status, 404);
    const style = await request("GET", "/style.css");
    assert.equal(style.status, 200);

    // Weapon builder (WB-4c/WB-5): one panel node mounted into slot containers
    // in both right columns, moved by app.js depending on the active tab.
    assert.match(page.payload, /id="weaponBuilderPanel" class="weapon-builder-host hidden"/);
    assert.match(page.payload, /id="weaponBuilderBase" class="weapon-builder-slot" data-wb-host="base"/);
    assert.match(page.payload, /id="weaponBuilderPacks" class="weapon-builder-slot" data-wb-host="packs"/);
    assert.equal((page.payload.match(/id="weaponBuilderPanel"/g) || []).length, 1, "single panel node");
    const baseOutput = page.payload.slice(page.payload.indexOf('<aside class="output base-output">'));
    assert.match(baseOutput.slice(0, baseOutput.indexOf("</aside>")), /id="weaponBuilderBase"/);
    const packsOutput = page.payload.slice(page.payload.indexOf('<aside class="output">'));
    assert.match(packsOutput.slice(0, packsOutput.indexOf("</aside>")), /id="weaponBuilderPacks"/);
    assert.equal(
        page.payload.indexOf('id="weaponBuilderPacks"') < page.payload.indexOf('<h2>Сборка</h2>'),
        true,
        "builder slot must be the first block in the packs right column",
    );
    assert.equal(
        page.payload.indexOf('id="weaponBuilderBase"') < page.payload.indexOf("<h2>Сборка базы</h2>"),
        true,
        "builder slot must be the first block in the base right column",
    );
    assert.match(style.payload, /\.weapon-builder-host\s*\{/);
    assert.match(style.payload, /\.weapon-builder-slot\s*\{/);
    assert.match(style.payload, /\.weapon-builder-slot:empty\s*\{/);
    assert.match(style.payload, /\.wb-toggle\s*\{/);
    assert.match(style.payload, /\.wb-row\.wb-changed\s*\{/);
    assert.match(style.payload, /\.wb-row\.wb-editing\s*\{/);
    assert.match(style.payload, /\.wb-editing-banner\s*\{/);
    assert.match(style.payload, /\.wb-mod-reason\s*\{/);

    // WB-5 integration references in app.js (VM/view, editing sync, packs endpoint).
    assert.match(script.payload, /\/modules\/weapon-builder\/vm\.js/);
    assert.match(script.payload, /\/modules\/weapon-builder\/view\.js/);
    assert.match(script.payload, /\/modules\/weapon-builder\/integrate\.js/);
    assert.match(script.payload, /createWeaponBuilderVM/);
    assert.match(script.payload, /mountWeaponBuilder/);
    assert.match(script.payload, /\/api\/packs-catalog/);
    assert.match(script.payload, /weaponBuilderPacks/);
    assert.match(script.payload, /weaponBuilderBase/);
    assert.match(script.payload, /notifyWeaponBuilderProjectChanged/);
    const baseScript = await request("GET", "/base-app.js");
    assert.equal(baseScript.status, 200);
    assert.match(baseScript.payload, /onBuilderSelection/);
    assert.match(baseScript.payload, /onBuilderDataChanged/);
    assert.match(baseScript.payload, /onTabChange/);

    for (const asset of [
        "/modules/weapon-builder/data.js",
        "/modules/weapon-builder/calc.js",
        "/modules/weapon-builder/persist.js",
        "/modules/weapon-builder/vm.js",
        "/modules/weapon-builder/view.js",
        "/modules/weapon-builder/integrate.js",
    ]) {
        const moduleResponse = await request("GET", asset);
        assert.equal(moduleResponse.status, 200, asset);
        assert.match(moduleResponse.type, /javascript/, asset);
    }
    const view = await request("GET", "/modules/weapon-builder/view.js");
    assert.match(view.payload, /export function mountWeaponBuilder/);
    assert.match(view.payload, /return \{ render, refresh, destroy \}/);
    const integrate = await request("GET", "/modules/weapon-builder/integrate.js");
    for (const fn of ["activePackIdOf", "packItemToEditing", "baseEntryToEditing", "editingEntityKey",
        "packsCatalogRequest", "normalizePacksCatalogPayload", "applyBuilderPacksPayload"]) {
        assert.match(integrate.payload, new RegExp(`export function ${fn}`), fn);
    }

    const missing = await request("GET", "/../server.js");
    assert.equal(missing.status, 404);
});

test("GET /api/pack reads the file and GET /api/describe exposes schema descriptors", async (t) => {
    const { packFile } = copyExample(t);
    const { request } = await withServer(t, packFile);
    const loaded = await request("GET", "/api/pack");
    assert.equal(loaded.status, 200);
    assert.equal(loaded.payload.ok, true);
    assert.equal(loaded.payload.pack.pack.id, "IgstrelPackCoils");

    const described = await request("GET", "/api/describe");
    assert.equal(described.payload.ok, true);
    assert.deepEqual(described.payload.types.map((entry) => entry.id),
        ["mod", "body", "battery", "magazine", "caliber", "ammoType"]);
    const mod = described.payload.types.find((entry) => entry.id === "mod");
    assert.equal(described.payload.rootFields.folder.kind, "folder");
    assert.equal(mod.topFields.includes("folder"), true);
    assert.equal(mod.fields["params.modifiers"].kind, "modifiers");
    assert.equal(mod.fields["params.grants"].kind, "grants");
    assert.equal(mod.fields["params.branch"].kind, "select");
    assert.equal(mod.fields["params.requiresAll"].kind, "refList");
    assert.equal(mod.fields["params.requiresAll"].refType, "mod");
    assert.equal(mod.fields["params.compatibleBodies"].kind, "refList");
    assert.equal(mod.fields["params.compatibleBodies"].refType, "body");
    assert.equal(mod.fields["params.compatibleCalibers"].kind, "refList");
    assert.equal(mod.fields["params.compatibleCalibers"].refType, "caliber");
    assert.equal(mod.fields["params.caliberId"].kind, "select");
    assert.equal(mod.fields["params.caliberId"].dynamicOptions, "calibers");
    const body = described.payload.types.find((entry) => entry.id === "body");
    assert.equal(body.fields["params.calibers"].kind, "refList");
    assert.equal(body.fields["params.calibers"].refType, "caliber");
    assert.equal(body.fields["params.slots"].kind, "slotCounts");
    assert.equal(body.fields["params.rules"].kind, "bodyRules");
    assert.equal(body.fields["params.modifiers"].kind, "modifiers");
    assert.equal(body.fields["params.branches"].kind, "checkList");
    assert.deepEqual(body.fields["params.branches"].options, ["emitter", "coil", "power", "stabilizer", "caliber", "muzzle", "scope", "stock"]);
    const magazine = described.payload.types.find((entry) => entry.id === "magazine");
    assert.equal(magazine.fields["params.caliberId"].kind, "select");
    assert.equal(magazine.fields["params.caliberId"].dynamicOptions, "calibers");
    assert.equal(magazine.fields["params.caliberId"].required, true);
    assert.equal(magazine.fields["params.capacity"].kind, "number");
    assert.equal(magazine.fields["params.weight"].kind, "number");
    assert.equal(magazine.fields["params.mountOn"].kind, "checkList");
    const ammoType = described.payload.types.find((entry) => entry.id === "ammoType");
    assert.equal(ammoType.fields["params.extends"].kind, "select");
    assert.equal(ammoType.fields["params.extends"].hidden, true);
    assert.equal(ammoType.fields["params.effects"].kind, "ammoEffects");
    assert.equal(ammoType.fields["params.effects"].hidden, true);
    assert.deepEqual(ammoType.fields["params.effects"].groups.map((group) => group.key),
        ["shot", "armor", "stick", "ignite", "explosion"]);
    const damageMeta = ammoType.fields["params.effects"].groups[0].items[0];
    assert.equal(damageMeta.key, "damagePercent");
    assert.equal(damageMeta.kind, "number");
    assert.equal(damageMeta.min, -90);
    assert.equal(damageMeta.max, 500);
    assert.equal(damageMeta.default, 0);
    const caliber = described.payload.types.find((entry) => entry.id === "caliber");
    assert.equal(caliber.fields["params.magazine"], undefined, "caliber no longer embeds a magazine");
    assert.equal(described.payload.base.ammoTypeEffects.Explosive.explosionRadius, 2);
    assert.equal(described.payload.base.ammoEffectDefaults.explosionFalloff, true);
    assert.equal(described.payload.base.ammoEffectRanges.pierceTargets.integer, true);
    assert.equal(described.payload.base.ammoTypes.includes("ArmorPiercing"), true);
    assert.deepEqual(described.payload.base.ammoEffectBoolKeys,
        ["pierceFromCaliber", "alwaysKnockdown", "ignitePartBurn", "explosionFalloff"]);
    assert.equal(typeof described.payload.base.modifierInfo.energyPercent.label, "string");
    assert.equal(described.payload.base.modifierInfo.energyPercent.unit, "%");
    assert.deepEqual(described.payload.base.modifiers, [
        "damagePercent", "recoilDelayPercent", "aimingTimePercent", "magSwapSpeedPercent",
        "energyPercent", "energyFlat", "durabilityPercent", "wearPercent",
        "weightPercent", "weightFlat", "noisePercent", "rangePercent",
        "hitChancePercent", "spreadPercent", "critChancePercent", "critDamagePercent",
        "knockdownPercent",
    ]);
    assert.equal(described.payload.calibers.includes("RifleA"), true);
    assert.deepEqual(described.payload.base.magazines, [
        "IgstrelMagPistol", "IgstrelMagPistolExt", "IgstrelMagRifleA",
        "IgstrelMagRifleAExt", "IgstrelMagRifleB", "IgstrelMagRifleC",
    ]);
    assert.equal(typeof described.payload.base.branches, "object");
    assert.equal(described.payload.packFile, packFile);
    assert.equal(described.payload.defaultOutDir.endsWith(path.join("Contents", "mods", "IgstrelPackCoils")), true);
});

test("PUT /api/pack saves only pack.json atomically and validates JSON body", async (t) => {
    const { directory, packFile } = copyExample(t);
    const { request } = await withServer(t, packFile);
    const pack = JSON.parse(fs.readFileSync(packFile, "utf8"));
    pack.pack.description = { ru: "Новое описание", en: "New description" };
    const saved = await request("PUT", "/api/pack", { pack });
    assert.equal(saved.status, 200);
    assert.equal(saved.payload.ok, true);
    const stored = JSON.parse(fs.readFileSync(packFile, "utf8"));
    assert.equal(stored.pack.description.ru, "Новое описание");
    assert.deepEqual(fs.readdirSync(directory), ["pack.json"]);

    const bad = await request("PUT", "/api/pack", { nope: true });
    assert.equal(bad.status, 400);
    assert.equal(bad.payload.ok, false);
});

test("POST /api/validate returns diagnostics with paths and file plan", async (t) => {
    const { packFile } = copyExample(t);
    const outDir = path.join(path.dirname(packFile), "out", "IgstrelPackCoils");
    const { request } = await withServer(t, packFile, { outDir });
    const pack = cloneExamplePack();
    const ok = await request("POST", "/api/validate", { pack });
    assert.equal(ok.status, 200);
    assert.equal(ok.payload.ok, true);
    assert.deepEqual(ok.payload.summary, { errors: 0, warnings: 0 });
    assert.equal(ok.payload.files.length, 10);
    assert.deepEqual(ok.payload.changes.added.length, 10);
    assert.equal(ok.payload.outDir, outDir);

    pack.items[0].params.modifiers.energyProcent = 1;
    const invalid = await request("POST", "/api/validate", { pack });
    assert.equal(invalid.payload.ok, false);
    assert.equal(invalid.payload.summary.errors > 0, true);
    const issue = invalid.payload.issues.find((entry) => entry.code === "unknown_modifier");
    assert.equal(issue.path, "items[0].params.modifiers.energyProcent");
    assert.equal(typeof issue.text, "string");
    assert.equal(invalid.payload.files.length, 0);
});

test("POST /api/compile dry-run changes nothing; real compile matches CLI output", async (t) => {
    const { directory, packFile } = copyExample(t, "ui-compile-");
    const outDir = path.join(directory, "out", "IgstrelPackCoils");
    const { request } = await withServer(t, packFile, { outDir });
    const pack = cloneExamplePack();

    const dry = await request("POST", "/api/compile", { pack, dryRun: true });
    assert.equal(dry.status, 200);
    assert.equal(dry.payload.ok, true);
    assert.equal(dry.payload.payload.dryRun, true);
    assert.equal(dry.payload.payload.changes.added.length, 10);
    assert.equal(fs.existsSync(outDir), false, "dry-run must not create the out dir");

    const built = await request("POST", "/api/compile", { pack, dryRun: false });
    assert.equal(built.status, 200);
    assert.equal(built.payload.ok, true);
    assert.equal(built.payload.payload.written, 10);
    assert.equal(built.payload.payload.changes.added.length, 10);
    assert.equal(fs.existsSync(path.join(outDir, "pack.manifest.json")), true);

    const reference = compilePack(pack, { readAsset: createAssetReader(path.dirname(packFile)) });
    for (const file of reference.files) {
        const onDisk = fs.readFileSync(path.join(outDir, ...file.path.split("/")));
        const expected = typeof file.content === "string" ? Buffer.from(file.content, "utf8") : Buffer.from(file.content);
        assert.equal(Buffer.compare(onDisk, expected), 0, file.path);
    }

    const again = await request("POST", "/api/compile", { pack, dryRun: true });
    assert.equal(again.payload.payload.changes.added.length, 0);
    assert.equal(again.payload.payload.changes.changed.length, 0);
    assert.equal(again.payload.payload.changes.unchanged.length, 10);
});

test("compile refuses invalid packs and supports outDir override", async (t) => {
    const { directory, packFile } = copyExample(t, "ui-override-");
    const { request } = await withServer(t, packFile);
    const pack = cloneExamplePack();
    const customOut = path.join(directory, "custom", "out");
    const result = await request("POST", "/api/compile", { pack, dryRun: false, outDir: customOut });
    assert.equal(result.payload.ok, true);
    assert.equal(result.payload.payload.outDir, customOut);
    assert.equal(fs.existsSync(path.join(customOut, "42.23", "mod.info")), true);

    const invalid = cloneExamplePack();
    delete invalid.items[0].id;
    const before = fs.readdirSync(customOut).sort();
    const failed = await request("POST", "/api/compile", { pack: invalid, dryRun: false, outDir: customOut });
    assert.equal(failed.payload.ok, false);
    assert.equal(failed.payload.payload.summary.errors > 0, true);
    assert.deepEqual(fs.readdirSync(customOut).sort(), before);
});

test("POST /api/files returns generated text files and binary marker", async (t) => {
    const { packFile } = copyExample(t);
    const { request } = await withServer(t, packFile);
    const pack = cloneExamplePack();
    const text = await request("POST", "/api/files", { pack, path: "42.23/mod.info" });
    assert.equal(text.status, 200);
    assert.equal(text.payload.kind, "text");
    assert.match(text.payload.text, /id=IgstrelPackCoils/);
    const binary = await request("POST", "/api/files", { pack, path: "42.23/poster.png" });
    assert.equal(binary.payload.kind, "binary");
    assert.equal(binary.payload.text, null);
    const missing = await request("POST", "/api/files", { pack, path: "nope.txt" });
    assert.equal(missing.status, 404);
});

test("placeholder, icon file and base icon endpoints serve PNG bytes", async (t) => {
    const { directory, packFile } = copyExample(t);
    const iconsDir = path.join(directory, "icons");
    fs.mkdirSync(iconsDir, { recursive: true });
    const png = makeItemPlaceholder("mod", "CustomIcon");
    fs.writeFileSync(path.join(iconsDir, "custom.png"), png);
    const { request } = await withServer(t, packFile, { outDir: path.join(directory, "out") });

    const placeholder = await request("GET", "/api/placeholder?type=mod&id=IgstrelModTest");
    assert.equal(placeholder.status, 200);
    assert.equal(placeholder.type, "image/png");
    const list = await request("GET", "/api/icons");
    assert.deepEqual(list.payload.pack, ["icons/custom.png"]);
    assert.equal(Array.isArray(list.payload.library), true);
    assert.equal(list.payload.base.includes("IgstrelBattery"), true);

    const custom = await request("GET", "/api/icon?file=icons/custom.png");
    assert.equal(custom.status, 200);
    const outside = await request("GET", "/api/icon?file=../pack.json");
    assert.equal(outside.status, 403);

    const baseIcon = await request("GET", "/api/base-icon?name=IgstrelBattery");
    if (baseIcon.status === 200) {
        assert.equal(baseIcon.type, "image/png");
    }
    const badBase = await request("GET", "/api/base-icon?name=../../etc/passwd");
    assert.equal(badBase.status, 404);
});

test("model and texture endpoints import binary assets, dedupe, list and compile", async (t) => {
    const { directory, packFile } = copyExample(t, "ui-models-");
    const { base, request } = await withServer(t, packFile, { outDir: path.join(directory, "out") });
    const postRaw = async (kind, name, bytes) => {
        const response = await fetch(`${base}/api/${kind}-import?name=${encodeURIComponent(name)}`, {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: bytes,
        });
        return { status: response.status, payload: await response.json() };
    };

    const initialModels = await request("GET", "/api/models");
    assert.deepEqual(initialModels.payload.pack, []);
    assert.equal(initialModels.payload.reuse.includes("Shotgun"), true);
    assert.deepEqual((await request("GET", "/api/textures")).payload.pack, []);

    // Validation: wrong extension, bad FBX header and bad PNG bytes are rejected.
    assert.equal((await postRaw("model", "rifle.png", PNG_ASSET)).status, 400);
    assert.equal((await postRaw("model", "bad.fbx", Buffer.from("not an fbx"))).status, 400);
    assert.equal((await postRaw("texture", "bad.png", Buffer.from("not a png"))).status, 400);
    assert.equal((await postRaw("texture", "rifle.fbx", FBX_ASSET)).status, 400);

    const model = await postRaw("model", "igstrel_base_rifle.fbx", FBX_ASSET);
    assert.equal(model.status, 200);
    assert.equal(model.payload.file, "models/igstrel_base_rifle.fbx");
    assert.equal(model.payload.existed, false);
    assert.equal(model.payload.size, FBX_ASSET.length);
    assert.deepEqual(model.payload.textureNames, ["igstrel_rifle_base.png"]);
    assert.deepEqual(fs.readFileSync(path.join(directory, "models", "igstrel_base_rifle.fbx")), FBX_ASSET);

    // Same bytes dedupe to the existing file; different bytes get a numeric suffix.
    const sameModel = await postRaw("model", "igstrel_base_rifle.fbx", FBX_ASSET);
    assert.equal(sameModel.payload.file, "models/igstrel_base_rifle.fbx");
    assert.equal(sameModel.payload.existed, true);
    const otherFbx = Buffer.concat([FBX_ASSET, Buffer.from([0])]);
    const otherModel = await postRaw("model", "igstrel_base_rifle.fbx", otherFbx);
    assert.equal(otherModel.payload.file, "models/igstrel_base_rifle_2.fbx");
    assert.equal(otherModel.payload.existed, false);

    // Directory components in the uploaded name never escape the pack asset folder.
    const traversal = await postRaw("model", "../../Evil.fbx", FBX_ASSET);
    assert.equal(traversal.status, 200);
    assert.equal(traversal.payload.file, "models/Evil.fbx");
    assert.equal(fs.existsSync(path.join(directory, "Evil.fbx")), false);
    assert.equal(fs.existsSync(path.join(path.dirname(directory), "Evil.fbx")), false);

    const texture = await postRaw("texture", "igstrel_rifle_base.png", PNG_ASSET);
    assert.equal(texture.status, 200);
    assert.equal(texture.payload.file, "textures/igstrel_rifle_base.png");
    assert.equal(texture.payload.existed, false);
    assert.deepEqual(fs.readFileSync(path.join(directory, "textures", "igstrel_rifle_base.png")), PNG_ASSET);
    assert.equal((await postRaw("texture", "igstrel_rifle_base.png", PNG_ASSET)).payload.existed, true);
    const otherTexture = makeItemPlaceholder("mod", "OtherTexture");
    const texture2 = await postRaw("texture", "igstrel_rifle_base.png", otherTexture);
    assert.equal(texture2.payload.file, "textures/igstrel_rifle_base_2.png");

    const listedModels = await request("GET", "/api/models");
    const entries = new Map(listedModels.payload.pack.map((entry) => [entry.file, entry]));
    assert.equal(entries.get("models/igstrel_base_rifle.fbx").size, FBX_ASSET.length);
    assert.deepEqual(entries.get("models/igstrel_base_rifle.fbx").textureNames, ["igstrel_rifle_base.png"]);
    assert.equal(entries.has("models/igstrel_base_rifle_2.fbx"), true);
    assert.equal(entries.has("models/Evil.fbx"), true);
    assert.equal(listedModels.payload.reuse.includes("Shotgun"), true);

    const listedTextures = await request("GET", "/api/textures");
    assert.deepEqual(listedTextures.payload.pack, [
        "textures/igstrel_rifle_base.png",
        "textures/igstrel_rifle_base_2.png",
    ]);

    // Texture preview reuses /api/icon and stays confined to the pack directory.
    const preview = await fetch(`${base}/api/icon?file=textures/igstrel_rifle_base.png`);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), PNG_ASSET);
    assert.equal((await request("GET", "/api/icon?file=../pack.json")).status, 403);

    // An imported model can be referenced from pack.json and compiles through the server.
    const pack = cloneExamplePack();
    pack.items[0].model = { file: model.payload.file, scale: 0.4 };
    const saved = await request("PUT", "/api/pack", { pack });
    assert.equal(saved.status, 200);
    const validated = await request("POST", "/api/validate", { pack });
    assert.equal(validated.status, 200);
    assert.equal(validated.payload.ok, true);
    const paths = validated.payload.files.map((entry) => entry.path);
    assert.equal(paths.includes("42.23/media/scripts/IgstrelPackCoils_models.txt"), true);
    assert.equal(paths.includes("common/media/models_X/IgstrelPackCoils/IgstrelPackCoils_IgstrelModCoilBalanced.fbx"), true);
    assert.equal(paths.includes("common/media/textures/IgstrelPackCoils/igstrel_rifle_base.png"), true);

    const dry = await request("POST", "/api/compile", { pack, dryRun: true });
    assert.equal(dry.status, 200);
    assert.equal(dry.payload.ok, true);
    assert.equal(dry.payload.payload.summary.errors, 0);
    assert.equal(dry.payload.payload.fileCount, validated.payload.files.length);

    const built = await request("POST", "/api/compile", { pack, dryRun: false });
    assert.equal(built.payload.ok, true);
    const modelScript = fs.readFileSync(
        path.join(directory, "out", "42.23", "media", "scripts", "IgstrelPackCoils_models.txt"),
        "utf8",
    );
    assert.match(modelScript, /texture = IgstrelPackCoils\/igstrel_rifle_base,/);
    assert.match(modelScript, /scale = 0\.4,/);
    assert.deepEqual(
        fs.readFileSync(path.join(
            directory,
            "out",
            "common",
            "media",
            "models_X",
            "IgstrelPackCoils",
            "IgstrelPackCoils_IgstrelModCoilBalanced.fbx",
        )),
        FBX_ASSET,
    );
});

test("server works when pack.json is missing and reports it on GET /api/pack", async (t) => {
    const directory = makeTempDir(t, "ui-missing-");
    const packFile = path.join(directory, "pack.json");
    const { request } = await withServer(t, packFile);
    const loaded = await request("GET", "/api/pack");
    assert.equal(loaded.status, 200);
    assert.equal(loaded.payload.ok, false);
    assert.match(loaded.payload.error, /не найден/i);
});

test("POST /api/translate proxies to the free provider, keeps placeholders and caches", async (t) => {
    const { packFile } = copyExample(t);
    const calls = [];
    const translateFetch = async (url) => {
        calls.push(url);
        if (url.startsWith("https://translate.googleapis.com/")) {
            const q = new URL(url).searchParams.get("q");
            const translated = q.replace("Иглы игстрела", "Igstrel Needles");
            return {
                ok: true,
                status: 200,
                json: async () => [[[translated, q]]],
            };
        }
        return { ok: false, status: 503, json: async () => ({}) };
    };
    const { request } = await withServer(t, packFile, { translateFetch, translateTimeoutMs: 1000 });
    const first = await request("POST", "/api/translate", {
        text: "Иглы игстрела ({caliber}, {ammo})",
        from: "ru",
        to: "en",
    });
    assert.equal(first.status, 200);
    assert.deepEqual(first.payload, {
        ok: true,
        translation: "Igstrel Needles ({caliber}, {ammo})",
        provider: "google",
        from: "ru",
        to: "en",
    });
    assert.equal(calls.length, 1);
    // Repeated text is served from the translation cache.
    const second = await request("POST", "/api/translate", {
        text: "Иглы игстрела ({caliber}, {ammo})",
        from: "ru",
        to: "en",
    });
    assert.equal(second.status, 200);
    assert.equal(second.payload.translation, "Igstrel Needles ({caliber}, {ammo})");
    assert.equal(calls.length, 1);

    const invalidLang = await request("POST", "/api/translate", { text: "Привет", from: "de", to: "en" });
    assert.equal(invalidLang.status, 400);
    assert.equal(invalidLang.payload.ok, false);
    const emptyText = await request("POST", "/api/translate", { text: "   ", from: "ru", to: "en" });
    assert.equal(emptyText.status, 400);
    assert.equal(calls.length, 1);
});

test("POST /api/translate reports provider failure as 502 without breaking the UI", async (t) => {
    const { packFile } = copyExample(t);
    const translateFetch = async (url) => {
        if (url.startsWith("https://api.mymemory.translated.net/")) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS" },
                    responseStatus: 200,
                }),
            };
        }
        throw new Error("offline");
    };
    const { request } = await withServer(t, packFile, { translateFetch, translateTimeoutMs: 1000 });
    const failed = await request("POST", "/api/translate", { text: "Привет", from: "ru", to: "en" });
    assert.equal(failed.status, 502);
    assert.equal(failed.payload.ok, false);
    assert.match(failed.payload.error, /недоступен/i);
    // The regular pack API keeps working after a failed translation.
    const loaded = await request("GET", "/api/pack");
    assert.equal(loaded.status, 200);
    assert.equal(loaded.payload.ok, true);
});
