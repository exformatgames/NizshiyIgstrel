import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createUiServer } from "../src/ui/server.js";
import { makeItemPlaceholder } from "../src/icons/placeholder.js";
import { cloneExamplePack, makeTempDir } from "./helpers.js";

async function withServer(t, options) {
    const server = createUiServer(options);
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const { port } = server.address();
    const request = async (method, urlPath, body) => {
        const init = { method, headers: {} };
        if (body !== undefined) {
            init.headers["Content-Type"] = "application/json";
            init.body = JSON.stringify(body);
        }
        const response = await fetch(`http://127.0.0.1:${port}${urlPath}`, init);
        return { status: response.status, payload: await response.json() };
    };
    return { request };
}

function makeWorkspace(t, prefix = "projects-") {
    const directory = makeTempDir(t, prefix);
    const projectsDir = path.join(directory, "packs");
    const exampleDir = path.join(directory, "examples", "demo");
    fs.mkdirSync(exampleDir, { recursive: true });
    const examplePack = cloneExamplePack();
    examplePack.pack.id = "ExamplePack";
    examplePack.pack.name = { ru: "Пример", en: "Example" };
    fs.writeFileSync(path.join(exampleDir, "pack.json"), JSON.stringify(examplePack, null, 2));
    return {
        directory,
        projectsDir,
        exampleDir,
        exampleFile: path.join(exampleDir, "pack.json"),
    };
}

const NEW_PROJECT = {
    id: "IgstrelPackHOM",
    name: { ru: "Гибрид Мурроса", en: "Murros Hybrid" },
    description: { ru: "Пак про гибрид", en: "Hybrid pack" },
    author: "exformat",
    version: "0.2.0",
};

test("GET /api/projects lists project folders and examples separately", async (t) => {
    const ws = makeWorkspace(t);
    const { request } = await withServer(t, { packFile: ws.exampleFile, projectsDir: ws.projectsDir });
    const before = await request("GET", "/api/projects");
    assert.equal(before.payload.ok, true);
    assert.equal(before.payload.projects.length, 0);

    const created = await request("POST", "/api/projects/create", NEW_PROJECT);
    assert.equal(created.status, 200, JSON.stringify(created.payload));
    assert.equal(created.payload.ok, true);
    assert.equal(created.payload.packFile, path.join(ws.projectsDir, "IgstrelPackHOM", "pack.json"));

    const after = await request("GET", "/api/projects");
    assert.equal(after.payload.projects.length, 1);
    assert.equal(after.payload.projects[0].id, "IgstrelPackHOM");
    assert.equal(after.payload.projects[0].group, "projects");
    assert.equal(after.payload.projects[0].active, true);
    // The example project is listed in its own group, not among projects.
    assert.equal(after.payload.projects.some((entry) => entry.id === "IgstrelPackHOM" && entry.group === "examples"), false);
});

test("POST /api/projects/create creates a clean pack with prefix map and icons folder", async (t) => {
    const ws = makeWorkspace(t);
    const { request } = await withServer(t, { packFile: ws.exampleFile, projectsDir: ws.projectsDir });
    const created = await request("POST", "/api/projects/create", NEW_PROJECT);
    assert.equal(created.payload.ok, true);
    const packFile = created.payload.packFile;
    const raw = JSON.parse(fs.readFileSync(packFile, "utf8"));
    assert.equal(raw.schemaVersion, 2);
    assert.equal(raw.pack.id, "IgstrelPackHOM");
    assert.equal(raw.pack.name.ru, "Гибрид Мурроса");
    assert.equal(raw.pack.author, "exformat");
    assert.equal(raw.pack.version, "0.2.0");
    assert.deepEqual(raw.items, []);
    assert.deepEqual(raw.folders, []);
    assert.deepEqual(raw.pack.prefixes, {
        mod: "IgstrelPackHOMMod",
        body: "IgstrelPackHOMBody",
        magazine: "IgstrelPackHOMMag",
        battery: "IgstrelPackHOMBattery",
        caliber: "Caliber",
        ammoType: "Ammo",
    });
    assert.equal(fs.existsSync(path.join(ws.projectsDir, "IgstrelPackHOM", "icons")), true);
    // Active project switched to the new one; describe exposes its prefixes.
    const described = await request("GET", "/api/describe");
    assert.equal(described.payload.packFile, packFile);
    assert.equal(described.payload.prefixes.mod, "IgstrelPackHOMMod");
    assert.equal(described.payload.prefixes.caliber, "Caliber");
    assert.equal(described.payload.prefixes.ammoType, "Ammo");
    const loaded = await request("GET", "/api/pack");
    assert.deepEqual(loaded.payload.pack.items, []);
    const validated = await request("POST", "/api/validate", { pack: loaded.payload.pack });
    assert.equal(validated.payload.ok, true);
    assert.equal(validated.payload.summary.errors, 0);
});

test("creating a project with explicit prefixes and validation errors", async (t) => {
    const ws = makeWorkspace(t);
    const { request } = await withServer(t, { packFile: ws.exampleFile, projectsDir: ws.projectsDir });
    const badId = await request("POST", "/api/projects/create", { ...NEW_PROJECT, id: "Bad Pack Id" });
    assert.equal(badId.status, 400);
    const reserved = await request("POST", "/api/projects/create", { ...NEW_PROJECT, id: "NizshiyIgstrel" });
    assert.equal(reserved.status, 400);
    const noName = await request("POST", "/api/projects/create", { ...NEW_PROJECT, name: { ru: "Имя" } });
    assert.equal(noName.status, 400);
    const badVersion = await request("POST", "/api/projects/create", { ...NEW_PROJECT, version: "x" });
    assert.equal(badVersion.status, 400);
    const badPrefix = await request("POST", "/api/projects/create", {
        ...NEW_PROJECT, prefixes: { mod: "Bad Prefix" },
    });
    assert.equal(badPrefix.status, 400);

    const custom = await request("POST", "/api/projects/create", {
        ...NEW_PROJECT,
        prefixes: { mod: "HOMMod", body: "HOMBody", magazine: "HOMMag", battery: "HOMBattery", caliber: "Cal", ammoType: "Amm" },
    });
    assert.equal(custom.payload.ok, true, JSON.stringify(custom.payload));
    const raw = JSON.parse(fs.readFileSync(custom.payload.packFile, "utf8"));
    assert.deepEqual(raw.pack.prefixes, {
        mod: "HOMMod", body: "HOMBody", magazine: "HOMMag", battery: "HOMBattery", caliber: "Cal", ammoType: "Amm",
    });
    // Same id again must not overwrite the existing project.
    const duplicate = await request("POST", "/api/projects/create", NEW_PROJECT);
    assert.equal(duplicate.status, 400);
    assert.match(duplicate.payload.error, /уже существует/);
});

test("POST /api/projects/open switches the active project and blocks escapes", async (t) => {
    const ws = makeWorkspace(t);
    const { request } = await withServer(t, { packFile: ws.exampleFile, projectsDir: ws.projectsDir });
    const created = await request("POST", "/api/projects/create", NEW_PROJECT);
    const createdFile = created.payload.packFile;

    // Switching back to the example (outside packs/ and examples/) is allowed by
    // absolute path and shows it in the "other" group.
    const openedExample = await request("POST", "/api/projects/open", { packFile: ws.exampleFile });
    assert.equal(openedExample.payload.ok, true, JSON.stringify(openedExample.payload));
    assert.equal(openedExample.payload.pack.pack.id, "ExamplePack");
    assert.equal(openedExample.payload.describe.packFile, ws.exampleFile);
    const listing = await request("GET", "/api/projects");
    assert.equal(listing.payload.other.length, 1);
    assert.equal(listing.payload.other[0].packFile, ws.exampleFile);

    // Switch back to the project by absolute path is allowed (it's inside the projects dir).
    const openedProject = await request("POST", "/api/projects/open", { packFile: createdFile });
    assert.equal(openedProject.payload.ok, true);
    assert.equal(openedProject.payload.pack.pack.id, "IgstrelPackHOM");

    // Examples group resolves relative to the repository examples dir; an
    // unknown example is simply not found.
    const missingExample = await request("POST", "/api/projects/open", {
        group: "examples", packFile: path.join("demo", "pack.json"),
    });
    assert.equal(missingExample.status, 404);

    // Escapes: a pack outside the project/example folders (even inside the
    // workspace dir or the repo) is refused; missing file and broken JSON fail too.
    for (const outside of [
        path.join(ws.directory, "elsewhere", "pack.json"),
        path.join(ws.directory, "elsewhere", "nested", "pack.json"),
        path.resolve("tools", "igstrel-pack", "examples", "coil-balanced", "pack.json"),
    ]) {
        const escape = await request("POST", "/api/projects/open", { packFile: outside });
        assert.equal(escape.status, 403, outside);
    }
    const listEscape = await request("POST", "/api/projects/open", { group: "projects", packFile: "../../elsewhere/pack.json" });
    assert.notEqual(listEscape.status, 200);
    const missing = await request("POST", "/api/projects/open", { packFile: path.join(ws.projectsDir, "Nope", "pack.json") });
    assert.equal(missing.status, 404);
    const brokenDir = path.join(ws.projectsDir, "Broken");
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, "pack.json"), "{oops");
    const broken = await request("POST", "/api/projects/open", { group: "projects", packFile: "Broken/pack.json" });
    assert.equal(broken.status, 400);
});

test("POST /api/icon-copy copies a library icon into the project icons folder", async (t) => {
    const ws = makeWorkspace(t);
    const { request } = await withServer(t, { packFile: ws.exampleFile, projectsDir: ws.projectsDir });
    await request("POST", "/api/projects/create", NEW_PROJECT);
    const packFile = path.join(ws.projectsDir, "IgstrelPackHOM", "pack.json");
    const png = makeItemPlaceholder("mod", "LibraryIcon");

    // Create a fake library through a dedicated server bound to a temp library? The
    // library is fixed to assets/icons, so an unknown name must 404.
    const missing = await request("POST", "/api/icon-copy", { from: "no-such-icon.png" });
    assert.equal(missing.status, 404);
    const escape = await request("POST", "/api/icon-copy", { from: "../package.json" });
    assert.equal(escape.status, 400);
    assert.equal(fs.existsSync(path.join(ws.projectsDir, "IgstrelPackHOM", "icons")), true);

    // Add a file to the real library, copy it, then clean it up.
    const libraryDir = path.resolve("assets", "icons");
    const libName = `__test_${Date.now()}.png`;
    const libFile = path.join(libraryDir, libName);
    fs.mkdirSync(libraryDir, { recursive: true });
    fs.writeFileSync(libFile, png);
    t.after(() => fs.rmSync(libFile, { force: true }));
    const copied = await request("POST", "/api/icon-copy", { from: libName });
    assert.equal(copied.payload.ok, true, JSON.stringify(copied.payload));
    assert.equal(copied.payload.file, `icons/${libName}`);
    const target = path.join(ws.projectsDir, "IgstrelPackHOM", "icons", libName);
    assert.equal(fs.existsSync(target), true);
    assert.equal(Buffer.compare(fs.readFileSync(target), png), 0);
    assert.equal(fs.existsSync(packFile), true);
    // Copying again reuses the same file (identical content).
    const again = await request("POST", "/api/icon-copy", { from: libName });
    assert.equal(again.payload.file, `icons/${libName}`);
});

test("pack prefixes are validated in pack.json", async (t) => {
    const { validatePack } = await import("../src/core/schema.js");
    const pack = cloneExamplePack();
    pack.pack.prefixes = {
        mod: "IgstrelPackCoilsMod",
        body: "IgstrelPackCoilsBody",
        magazine: "IgstrelPackCoilsMag",
        battery: "IgstrelPackCoilsBattery",
        caliber: "Caliber",
        ammoType: "Ammo",
    };
    assert.deepEqual(validatePack(pack), []);

    const badType = cloneExamplePack();
    badType.pack.prefixes = { weapon: "X" };
    const unknown = validatePack(badType);
    assert.equal(unknown.some((entry) => entry.code === "unknown_field" && entry.path === "pack.prefixes.weapon"), true);

    const badValue = cloneExamplePack();
    badValue.pack.prefixes = { mod: "Bad Prefix" };
    const invalid = validatePack(badValue);
    assert.equal(invalid.some((entry) => entry.code === "invalid_value" && entry.path === "pack.prefixes.mod"), true);

    const empty = cloneExamplePack();
    empty.pack.prefixes = { caliber: "" };
    const emptyIssue = validatePack(empty);
    assert.equal(emptyIssue.some((entry) => entry.code === "invalid_value" && entry.path === "pack.prefixes.caliber"), true);
});
