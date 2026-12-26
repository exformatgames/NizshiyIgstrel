import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectPng, encodePng } from "../src/icons/png.js";
import {
    makeItemPlaceholder,
    makePackPoster,
    monogramForItem,
    monogramForPack,
} from "../src/icons/placeholder.js";

test("encodePng produces an inspectable RGBA PNG", () => {
    const rgba = new Uint8Array([
        255, 0, 0, 255, 0, 255, 0, 255,
        0, 0, 255, 255, 255, 255, 255, 255,
    ]);
    const png = encodePng(2, 2, rgba);
    const info = inspectPng(png);
    assert.equal(info.ok, true);
    assert.equal(info.width, 2);
    assert.equal(info.height, 2);
    assert.equal(info.bitDepth, 8);
    assert.equal(info.colorType, 6);
    assert.equal(inspectPng(Buffer.from("not a png")).ok, false);
});

test("item placeholder is deterministic 32x32 and depends on id", () => {
    const a = makeItemPlaceholder("mod", "IgstrelModCoilBalanced");
    const b = makeItemPlaceholder("mod", "IgstrelModCoilBalanced");
    const c = makeItemPlaceholder("mod", "IgstrelModCoilOther");
    const d = makeItemPlaceholder("battery", "IgstrelModCoilBalanced");
    const info = inspectPng(a);
    assert.equal(info.ok, true);
    assert.equal(info.width, 32);
    assert.equal(info.height, 32);
    assert.equal(Buffer.compare(a, b), 0);
    assert.notEqual(Buffer.compare(a, c), 0);
    assert.notEqual(Buffer.compare(a, d), 0);
});

test("poster placeholder is deterministic 512x512 and depends on pack id", () => {
    const a = makePackPoster("IgstrelPackCoils");
    const b = makePackPoster("IgstrelPackCoils");
    const c = makePackPoster("IgstrelPackOther");
    const info = inspectPng(a);
    assert.equal(info.ok, true);
    assert.equal(info.width, 512);
    assert.equal(info.height, 512);
    assert.equal(Buffer.compare(a, b), 0);
    assert.notEqual(Buffer.compare(a, c), 0);
});

test("monograms are short and derived from the id", () => {
    assert.equal(monogramForItem("mod", "IgstrelModCoilBalanced"), "CB");
    assert.equal(monogramForItem("mod", "IgstrelModStabilizer"), "STA");
    assert.equal(monogramForItem("mod", "IgstrelModX"), "X");
    assert.ok(monogramForItem("mod", "IgstrelModWithAVeryLongName").length <= 3);
    assert.equal(monogramForPack("IgstrelPackCoils"), "COI");
    assert.ok(monogramForPack("IgstrelPackWithVeryLongName").length <= 3);
});
