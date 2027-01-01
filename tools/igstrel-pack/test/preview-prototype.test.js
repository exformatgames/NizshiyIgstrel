import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createPrototypeServer } from "../src/preview/prototype/server.js";

const PZ_CANDIDATES = [
    process.env.IGSTREL_PZ_MEDIA,
    "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media",
    "C:/Program Files/Steam/steamapps/common/ProjectZomboid/media",
    "D:/Steam/steamapps/common/ProjectZomboid/media",
].filter(Boolean);

const pzMedia = PZ_CANDIDATES.find((dir) => fs.existsSync(path.join(dir, "models_X", "weapons", "firearm", "M16_Rifle.x")));

async function startServer(t, options = {}) {
    const instance = createPrototypeServer({ port: 0, host: "127.0.0.1", ...options });
    const info = await instance.listen();
    t.after(() => instance.close());
    return { info, baseUrl: `http://${info.host}:${info.port}` };
}

test("prototype server serves page, asset modules and FBX fixture with texture", async (t) => {
    const { baseUrl } = await startServer(t);

    const pageResponse = await fetch(`${baseUrl}/`);
    assert.equal(pageResponse.status, 200);
    assert.match(pageResponse.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await pageResponse.text(), /Спайк 0\.6/);

    for (const asset of ["/client.js", "/orbit.js", "/vendor/three.module.js"]) {
        const response = await fetch(`${baseUrl}${asset}`);
        assert.equal(response.status, 200, asset);
        assert.match(response.headers.get("content-type") ?? "", /javascript/, asset);
    }

    const listResponse = await fetch(`${baseUrl}/api/prototype/models`);
    assert.equal(listResponse.status, 200);
    const list = await listResponse.json();
    assert.equal(list.ok, true);
    assert.deepEqual(list.models.map((model) => model.id), ["m16-rifle", "igstrel-mk2", "igstrel-fixture"]);
    const fixtureSummary = list.models.find((model) => model.id === "igstrel-fixture");
    assert.equal(fixtureSummary.available, true);
    assert.equal(fixtureSummary.format, "fbx");
    assert.equal(fixtureSummary.suggestedScale, 1);
    assert.equal(list.models.find((model) => model.id === "igstrel-mk2").available, true);
    assert.equal(list.models.find((model) => model.id === "m16-rifle").available, Boolean(pzMedia));

    const modelResponse = await fetch(`${baseUrl}/api/prototype/model/igstrel-fixture`);
    assert.equal(modelResponse.status, 200);
    const model = await modelResponse.json();
    assert.equal(model.ok, true);
    assert.equal(model.format, "fbx");
    assert.equal(model.pzAxes, true);
    assert.equal(model.meshes.length, 1);
    const mesh = model.meshes[0];
    assert.equal(mesh.name, "Body1");
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.equal(mesh.uvs.length, (mesh.positions.length / 3) * 2);
    assert.equal(mesh.indices.length, 154 * 3);
    assert.equal(model.vertexCount, mesh.positions.length / 3);
    assert.equal(model.triangleCount, 154);
    assert.equal(model.texture.name, "igstrel_rifle_base.png");
    assert.equal(model.texture.url, "/api/prototype/texture/igstrel-fixture");

    // pzAxes=0 отключает зеркало Z: bbox возвращается к сырым осям FBX.
    const rawResponse = await fetch(`${baseUrl}/api/prototype/model/igstrel-fixture?pzAxes=0`);
    assert.equal(rawResponse.status, 200);
    const raw = await rawResponse.json();
    assert.equal(raw.pzAxes, false);
    assert.ok(Math.abs(model.bounds.min[0] - raw.bounds.min[0]) < 1e-6);
    assert.ok(Math.abs(model.bounds.max[0] - raw.bounds.max[0]) < 1e-6);
    assert.ok(Math.abs(model.bounds.min[1] - raw.bounds.min[1]) < 1e-6);
    assert.ok(Math.abs(model.bounds.max[1] - raw.bounds.max[1]) < 1e-6);
    assert.ok(Math.abs(model.bounds.min[2] + raw.bounds.max[2]) < 1e-6);
    assert.ok(Math.abs(model.bounds.max[2] + raw.bounds.min[2]) < 1e-6);

    const textureResponse = await fetch(`${baseUrl}${model.texture.url}`);
    assert.equal(textureResponse.status, 200);
    assert.equal(textureResponse.headers.get("content-type"), "image/png");
    const textureBytes = new Uint8Array(await textureResponse.arrayBuffer());
    assert.ok(textureBytes.length > 1000);
    assert.deepEqual(Array.from(textureBytes.slice(0, 4)), [0x89, 0x50, 0x4e, 0x47]);

    const missingResponse = await fetch(`${baseUrl}/api/prototype/model/nope`);
    assert.equal(missingResponse.status, 404);
    assert.equal((await missingResponse.json()).ok, false);
});

test("prototype server returns IgstrelMk2 FBX in PZ axes (barrel along -Z, scale 0.01)", async (t) => {
    const { baseUrl } = await startServer(t);
    const response = await fetch(`${baseUrl}/api/prototype/model/igstrel-mk2`);
    assert.equal(response.status, 200);
    const model = await response.json();
    assert.equal(model.ok, true);
    assert.equal(model.format, "fbx");
    assert.equal(model.pzAxes, true);
    assert.equal(model.suggestedScale, 0.01);
    assert.equal(model.meshes.length, 1);
    assert.equal(model.triangleCount, 154);
    assert.equal(model.texture.name, "igstrel_rifle_base.png");
    assert.equal(model.meshes[0].positions.length, model.meshes[0].normals.length);
    // В PZ-осях (Assimp MAKE_LEFT_HANDED) ствол идёт вдоль −Z: z min ≈ -39.979,
    // при scale 0.01 это -0.39979 (а не +Y, как ошибочно давал обмен Y↔Z).
    assert.ok(model.bounds.min[2] < -39.9 && model.bounds.min[2] > -40.05);
    assert.ok(Math.abs(model.bounds.min[2] * model.suggestedScale - (-0.3998)) < 1e-3);
    assert.ok(model.bounds.max[1] < 6);
});

test("prototype server returns game M16_Rifle.x model and texture", { skip: !pzMedia ? "Project Zomboid не найден" : false }, async (t) => {
    const { baseUrl } = await startServer(t);
    const response = await fetch(`${baseUrl}/api/prototype/model/m16-rifle`);
    assert.equal(response.status, 200);
    const model = await response.json();
    assert.equal(model.ok, true);
    assert.equal(model.format, "x");
    assert.equal(model.pzAxes, false);
    assert.equal(model.meshes.length, 1);
    assert.equal(model.triangleCount, 1056);
    assert.equal(model.vertexCount, 1056 * 3);
    const mesh = model.meshes[0];
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.equal(mesh.positions.length, mesh.uvs.length / 2 * 3);
    assert.equal(mesh.indices.length, 1056 * 3);
    assert.ok(Math.abs(model.bounds.max[1] - 0.399733) < 1e-3);
    assert.ok(Math.abs(model.bounds.min[1] - -0.146188) < 1e-3);
    assert.equal(model.texture.name, "M16_Rifle.png");

    const textureResponse = await fetch(`${baseUrl}${model.texture.url}`);
    assert.equal(textureResponse.status, 200);
    assert.equal(textureResponse.headers.get("content-type"), "image/png");
});
