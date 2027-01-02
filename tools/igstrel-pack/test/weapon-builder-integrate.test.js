import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    activePackIdOf,
    applyBuilderPacksPayload,
    baseEntryToEditing,
    editingEntityKey,
    normalizePacksCatalogPayload,
    packItemToEditing,
    packsCatalogRequest,
} from "../src/ui/public/modules/weapon-builder/integrate.js";
import { createWeaponBuilderVM } from "../src/ui/public/modules/weapon-builder/vm.js";
import { loadBaseState } from "../src/base/state.js";
import { packageRoot, readRifleKitFixture, repoRoot } from "./helpers.js";

let cachedBase = null;
function baseState() {
    if (!cachedBase) cachedBase = loadBaseState(repoRoot);
    return cachedBase;
}

function createMockStorage() {
    const map = new Map();
    return {
        map,
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
        removeItem(key) {
            map.delete(key);
        },
    };
}

function readyVM(storage = createMockStorage()) {
    const vm = createWeaponBuilderVM({ storage });
    vm.setCatalog(baseState());
    return vm;
}

test("activePackIdOf, packItemToEditing and editingEntityKey normalize editor selections", () => {
    assert.equal(activePackIdOf({ pack: { id: "PackA" } }), "PackA");
    assert.equal(activePackIdOf({ id: "PackB" }), "PackB");
    assert.equal(activePackIdOf({ pack: { id: "  " } }), null);
    assert.equal(activePackIdOf(null), null);

    assert.deepEqual(packItemToEditing({ type: "mod", id: "IgstrelModMuzzle" }), { kind: "mod", id: "IgstrelModMuzzle" });
    assert.deepEqual(packItemToEditing({ type: "body", id: "IgstrelBodyRifleD" }), { kind: "body", id: "IgstrelBodyRifleD" });
    assert.deepEqual(packItemToEditing({ type: "battery", id: "IgstrelBattery60" }), { kind: "battery", id: "IgstrelBattery60" });
    assert.equal(packItemToEditing({ type: "mod", id: "" }), null);
    assert.equal(packItemToEditing({ id: "NoType" }), null);
    assert.equal(packItemToEditing(null), null);

    assert.notEqual(
        editingEntityKey({ kind: "mod", id: "IgstrelModMuzzle" }),
        editingEntityKey({ kind: "body", id: "IgstrelModMuzzle" }),
    );
    assert.notEqual(
        editingEntityKey({ kind: "mod", id: "A" }),
        editingEntityKey({ kind: "mod", id: "B" }),
    );
    assert.equal(editingEntityKey(null), "");
});

test("baseEntryToEditing maps base list entries and physical items to VM entities", () => {
    // Entries from the base list (trimmed shapes used by base-app.js).
    assert.deepEqual(baseEntryToEditing({ kind: "caliber", id: "RifleA" }), { kind: "caliber", id: "RifleA" });
    assert.deepEqual(baseEntryToEditing({ kind: "ammoType", id: "Explosive" }), { kind: "ammoType", id: "Explosive" });
    assert.equal(baseEntryToEditing({ kind: "economy", id: "__economy__" }), null);
    assert.equal(baseEntryToEditing({ kind: "config", id: "__config__" }), null);
    assert.equal(baseEntryToEditing({ kind: "translations", id: "__translations__" }), null);
    assert.equal(baseEntryToEditing({ kind: "station", id: "IgstrelStation" }), null);
    assert.equal(baseEntryToEditing(null), null);

    // Every physical base item maps to an input the VM resolves in the catalog.
    const base = baseState();
    const items = Object.values(base.physicalItems);
    assert.ok(items.length > 0);
    for (const item of items) {
        const input = baseEntryToEditing(item);
        if (["economy", "config", "translations", "station", "carrier"].includes(item.kind)) {
            assert.equal(input, null, item.key);
            continue;
        }
        assert.ok(input, `no mapping for ${item.kind} ${item.key}`);
        assert.equal(input.kind, item.kind === "weapon" ? "weapon" : input.kind);
    }
    const vm = readyVM();
    const byKind = (kind) => items.find((item) => item.kind === kind);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(byKind("weapon"))).inCatalog, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(byKind("weapon"))).id, "pistol");
    assert.equal(vm.setEditingEntity(baseEntryToEditing(byKind("body"))).inCatalog, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(byKind("mod"))).inCatalog, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(byKind("magazine"))).inCatalog, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(byKind("battery"))).inCatalog, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(byKind("ammo"))).inCatalog, true);

    // Installed base entities are reported as affecting the build.
    vm.setPlatform("rifle");
    vm.toggleMod("IgstrelModEmitterTuned");
    vm.setMagazine(1, "IgstrelMagRifleA");
    vm.setBattery(1, "NizshiyIgstrel.IgstrelBattery15");
    assert.equal(vm.setEditingEntity(baseEntryToEditing(items.find((i) => i.itemType === "NizshiyIgstrel.IgstrelModEmitterTuned"))).installed, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(items.find((i) => i.itemType === "NizshiyIgstrel.IgstrelMagRifleA"))).installed, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing(items.find((i) => i.itemType === "NizshiyIgstrel.IgstrelBattery15"))).installed, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing({ kind: "caliber", id: "RifleA" })).installed, true);
    assert.equal(vm.setEditingEntity(baseEntryToEditing({ kind: "ammoType", id: "Simple" })).installed, true);
});

test("packsCatalogRequest only fetches missing selected pack data", () => {
    assert.equal(packsCatalogRequest({ selected: [], options: [] }), null);
    assert.equal(packsCatalogRequest({}), null);
    assert.deepEqual(packsCatalogRequest({ forceList: true }), { ids: [], url: "/api/packs-catalog" });

    const options = [
        { id: "PackA", loaded: false },
        { id: "PackB", loaded: true },
        { id: "PackC", loaded: false },
    ];
    assert.deepEqual(packsCatalogRequest({ selected: ["PackB"], options }), null);
    assert.deepEqual(
        packsCatalogRequest({ selected: ["PackA", "PackB", "PackA"], options }),
        { ids: ["PackA"], url: "/api/packs-catalog?packs=PackA" },
    );
    assert.deepEqual(
        packsCatalogRequest({ selected: ["PackC", "PackA", "Active"], options, activeId: "Active" }),
        { ids: ["PackC", "PackA"], url: "/api/packs-catalog?packs=PackC&packs=PackA" },
    );
    assert.deepEqual(
        packsCatalogRequest({ selected: ["PackB"], options, forceList: true }),
        { ids: [], url: "/api/packs-catalog" },
    );
    assert.deepEqual(
        packsCatalogRequest({ selected: ["PackA", "PackB"], options, forceList: true }),
        { ids: ["PackA"], url: "/api/packs-catalog?packs=PackA" },
    );
});

test("applyBuilderPacksPayload resolves a restored extra-pack build or reconciles it", () => {
    const base = baseState();
    const extra = readRifleKitFixture();
    const storage = createMockStorage();

    // Save a build that uses entities from the extra pack.
    const first = createWeaponBuilderVM({ storage });
    first.setCatalog(base);
    first.applyPacksCatalog({ ok: true, packs: [{ id: "IgstrelPackRifleD", name: "Rifle Kit", active: false, data: extra }] });
    first.setExtraPacks(["IgstrelPackRifleD"]);
    first.setPlatform("rifle");
    first.setBody("IgstrelBodyRifleD");
    first.setCaliber("RifleD");
    first.setMagazine(1, "IgstrelMagRifleD");
    assert.equal(first.getState().build.bodyId, "IgstrelBodyRifleD");

    // Reload: the VM waits for the extra pack data before sanitizing.
    const restored = createWeaponBuilderVM({ storage });
    restored.setCatalog(base);
    assert.deepEqual(restored.getSelectedExtraPacks(), ["IgstrelPackRifleD"]);
    const applied = applyBuilderPacksPayload(restored, {
        ok: true,
        packs: [{
            id: "IgstrelPackRifleD", name: "Rifle Kit", source: "raw", group: "examples",
            active: false, data: extra,
        }],
    });
    assert.equal(applied.ok, true);
    assert.equal(restored.getState().build.bodyId, "IgstrelBodyRifleD");
    assert.equal(restored.getState().build.caliberId, "RifleD");
    assert.deepEqual(restored.getState().build.magazines[1], { magId: "IgstrelMagRifleD", ammoType: "Simple", ammo: 4 });
    assert.equal(restored.getState().catalogOptions.extraPacks.find((pack) => pack.id === "IgstrelPackRifleD").loaded, true);

    // A missing selected pack drops the selection and reconciles the build.
    const storage2 = createMockStorage();
    const first2 = createWeaponBuilderVM({ storage: storage2 });
    first2.setCatalog(base);
    first2.applyPacksCatalog({ ok: true, packs: [{ id: "IgstrelPackRifleD", name: "Rifle Kit", active: false, data: extra }] });
    first2.setExtraPacks(["IgstrelPackRifleD"]);
    first2.setPlatform("rifle");
    first2.setBody("IgstrelBodyRifleD");
    first2.setCaliber("RifleD");

    const restored2 = createWeaponBuilderVM({ storage: storage2 });
    restored2.setCatalog(base);
    applyBuilderPacksPayload(restored2, {
        ok: true,
        packs: [{ id: "IgstrelPackRifleD", name: "Rifle Kit", active: false }],
        missing: ["IgstrelPackRifleD"],
    });
    assert.deepEqual(restored2.getSelectedExtraPacks(), []);
    assert.equal(restored2.getState().build.bodyId, "IgstrelBodyRifleStd");
    assert.equal(restored2.getState().build.caliberId, "RifleA");

    // Invalid payloads are rejected without touching the VM.
    assert.deepEqual(applyBuilderPacksPayload(restored2, null), { ok: false, reason: "invalid_payload" });
    assert.deepEqual(applyBuilderPacksPayload(null, { ok: true, packs: [] }), { ok: false, reason: "invalid_payload" });

    // Real /api/packs-catalog responses carry summaries in `packs` and the
    // requested pack data in `selected`; the helper merges them for the VM.
    const storage3 = createMockStorage();
    const first3 = createWeaponBuilderVM({ storage: storage3 });
    first3.setCatalog(base);
    first3.applyPacksCatalog({ ok: true, packs: [{ id: "IgstrelPackRifleD", name: "Rifle Kit", active: false, data: extra }] });
    first3.setExtraPacks(["IgstrelPackRifleD"]);
    first3.setPlatform("rifle");
    first3.setBody("IgstrelBodyRifleD");
    first3.setCaliber("RifleD");

    const restored3 = createWeaponBuilderVM({ storage: storage3 });
    restored3.setCatalog(base);
    const serverPayload = {
        ok: true,
        packs: [
            { id: "IgstrelPackRifleD", name: "Rifle Kit", source: "raw", group: "examples", active: false },
            { id: "IgstrelPackCoils", name: "Coils", source: "raw", group: "examples", active: false },
        ],
        selected: [
            { id: "IgstrelPackRifleD", name: "Rifle Kit", source: "raw", group: "examples", active: false, data: extra },
        ],
        missing: [],
    };
    const normalized = normalizePacksCatalogPayload(serverPayload);
    assert.deepEqual(normalized.packs.map((pack) => [pack.id, Object.hasOwn(pack, "data")]), [
        ["IgstrelPackRifleD", true],
        ["IgstrelPackCoils", false],
    ]);
    // Selected data is merged over the summary without losing its name/source.
    assert.equal(normalized.packs[0].data, extra);
    assert.equal(normalized.packs[0].name, "Rifle Kit");
    assert.equal(normalized.packs[0].source, "raw");
    assert.deepEqual(normalized.missing, []);
    assert.equal(normalizePacksCatalogPayload(null), null);
    assert.equal(normalizePacksCatalogPayload([1, 2]), null);

    applyBuilderPacksPayload(restored3, serverPayload);
    assert.equal(restored3.getState().build.bodyId, "IgstrelBodyRifleD");
    assert.equal(restored3.getState().catalogOptions.extraPacks.find((pack) => pack.id === "IgstrelPackRifleD").loaded, true);
});

test("WB-5 integration is wired in app.js/base-app.js and the panel node styles are present", () => {
    const publicDir = path.join(packageRoot, "src", "ui", "public");
    const app = fs.readFileSync(path.join(publicDir, "app.js"), "utf8");
    const baseApp = fs.readFileSync(path.join(publicDir, "base-app.js"), "utf8");
    const style = fs.readFileSync(path.join(publicDir, "style.css"), "utf8");
    const html = fs.readFileSync(path.join(publicDir, "index.html"), "utf8");

    // One VM + view created on startup; base loaded for stats; project switches refresh the catalog.
    assert.match(app, /import \{ createWeaponBuilderVM \} from "\.\/modules\/weapon-builder\/vm\.js";/);
    assert.match(app, /import \{ mountWeaponBuilder \} from "\.\/modules\/weapon-builder\/view\.js";/);
    assert.match(app, /function setupWeaponBuilder\(\)/);
    assert.match(app, /createWeaponBuilderVM\(\)/);
    assert.match(app, /mountWeaponBuilder\(panel, weaponBuilderVM/);
    assert.match(app, /setupWeaponBuilder\(\);/);
    assert.match(app, /baseTab\.loadBase\(\)/);
    assert.match(app, /notifyWeaponBuilderProjectChanged\(\)/);
    assert.match(app, /applyLoadedProject[\s\S]*?notifyWeaponBuilderProjectChanged\(\)/);

    // Both editor tabs feed selection/data into the shared VM.
    assert.match(app, /syncWeaponBuilderPackEditing\(\)/);
    assert.match(app, /packItemToEditing\(item\)/);
    assert.match(app, /packSession\.subscribe\(\(\) => \{[\s\S]*?notifyWeaponBuilderDataChanged\(\)/);
    assert.match(app, /baseSession\.subscribe\(\(\) => \{[\s\S]*?notifyWeaponBuilderDataChanged\(\)/);
    assert.match(app, /onBuilderSelection: \(entry\) => \{[\s\S]*?setWeaponBuilderBaseEditing\(entry\)/);
    assert.match(app, /onBuilderDataChanged: \(\) => \{[\s\S]*?notifyWeaponBuilderDataChanged\(\)/);
    assert.match(app, /onTabChange: \(tab\) => \{[\s\S]*?syncWeaponBuilderHost\(\)/);
    assert.match(app, /function syncWeaponBuilderHost\(\)/);
    assert.match(app, /panel\.parentElement !== target/);
    assert.match(app, /\/api\/packs-catalog/);
    assert.match(app, /applyBuilderPacksPayload\(weaponBuilderVM, payload\)/);
    assert.match(app, /packsCatalogRequest\(/);
    assert.match(app, /function notifyWeaponBuilderDataChanged\(\)[\s\S]*?setTimeout\([\s\S]*?80\)/);

    assert.match(baseApp, /builderSelectionHandler\?\.\(entry\)/);
    assert.match(baseApp, /builderDataHandler\?\.\(\)/);
    assert.match(baseApp, /onTabChange = onTabChangeHandler/);
    assert.match(baseApp, /onTabChange\?\.\(tab\)/);
    assert.match(baseApp, /builderSelectionHandler = onBuilderSelection/);
    assert.match(baseApp, /builderDataHandler = onBuilderDataChanged/);
    assert.match(baseApp, /getSelectedEntry: currentEntry/);

    // Markup + CSS for the single moved panel node.
    assert.match(html, /<div id="weaponBuilderPanel" class="weapon-builder-host hidden"/);
    assert.match(html, /<div id="weaponBuilderPacks" class="weapon-builder-slot" data-wb-host="packs"><\/div>/);
    assert.match(html, /<div id="weaponBuilderBase" class="weapon-builder-slot" data-wb-host="base"><\/div>/);
    assert.match(style, /\.weapon-builder-slot:empty \{ display: none; \}/);
});
