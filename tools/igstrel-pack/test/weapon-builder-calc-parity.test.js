import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildCatalog } from "../src/ui/public/modules/weapon-builder/data.js";
import { evaluateBuild } from "../src/ui/public/modules/weapon-builder/calc.js";
import { loadBaseState } from "../src/base/state.js";
import { repoRoot } from "./helpers.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const runnerScript = path.join(testDir, "lua", "run.ps1");

function findPzDir() {
    const candidates = [
        process.env.PZ_DIR,
        "C:\\Program Files (x86)\\Steam\\steamapps\\common\\ProjectZomboid",
        "C:\\Program Files\\Steam\\steamapps\\common\\ProjectZomboid",
    ].filter(Boolean);
    for (const candidate of candidates) {
        if (
            fs.existsSync(path.join(candidate, "projectzomboid.jar"))
            && fs.existsSync(path.join(candidate, "stdlib.lua"))
            && fs.existsSync(path.join(candidate, "jre64", "bin", "java.exe"))
        ) {
            return candidate;
        }
    }
    return null;
}

function findShell() {
    const candidates = ["pwsh", "powershell"];
    for (const candidate of candidates) {
        const probe = spawnSync(candidate, ["-NoProfile", "-Command", "exit 0"], { encoding: "utf8" });
        if (!probe.error && probe.status === 0) return candidate;
    }
    return null;
}

function hasJavac() {
    const probe = spawnSync("javac", ["-version"], { encoding: "utf8" });
    return !probe.error && probe.status === 0;
}

const pzDir = findPzDir();
const shell = findShell();
const canRun = Boolean(pzDir && shell && hasJavac());

function buildBaseCatalog() {
    return buildCatalog({ base: loadBaseState(repoRoot) });
}

function edgeCatalog() {
    const catalog = structuredClone(buildBaseCatalog());
    catalog.mods.TestEdgeMod = {
        id: "TestEdgeMod",
        name: { ru: "Test", en: "Test" },
        descriptionKey: null,
        itemType: "NizshiyIgstrel.TestEdgeMod",
        weight: 0.1,
        slotType: "mod",
        branch: "test",
        branchKey: null,
        requiresAll: [],
        requiresAny: [],
        conflicts: [],
        exclusiveGroup: null,
        platforms: null,
        compatibleBodies: null,
        compatibleCalibers: null,
        hotSwap: false,
        fieldTool: "none",
        modifiers: {
            energyPercent: -95,
            energyFlat: -50,
            weightPercent: -80,
            weightFlat: -2.0,
            damagePercent: -110,
            hitChancePercent: 200,
            critChancePercent: -150,
            critDamagePercent: -100,
            recoilDelayPercent: -100,
            aimingTimePercent: -100,
            spreadPercent: 100,
            noisePercent: -100,
            rangePercent: -100,
        },
        grants: {},
        caliberId: null,
        stationPrice: 0,
        source: "test",
        packId: null,
    };
    catalog.modOrder.push("TestEdgeMod");
    return catalog;
}

const CASES = {
    pistol_std_minimal: {
        catalog: buildBaseCatalog,
        build: {
            platformId: "pistol",
            bodyId: "IgstrelBodyPistolStd",
            caliberId: "Pistol",
            mods: {},
            magazines: {},
            batteries: {},
            fireMode: "Single",
            previewAmmoType: "Simple",
        },
    },
    pistol_dual_loaded: {
        catalog: buildBaseCatalog,
        build: {
            platformId: "pistol",
            bodyId: "IgstrelBodyPistolDual",
            caliberId: "Pistol",
            mods: { IgstrelModEmitterEco: true, IgstrelModScope: true },
            magazines: {
                1: { magId: "IgstrelMagPistol", ammoType: "Simple", ammo: 5 },
                2: { magId: "IgstrelMagPistolExt", ammoType: "Explosive", ammo: 3 },
            },
            batteries: {
                1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 2000 },
            },
            fireMode: "Single",
            previewAmmoType: "Simple",
        },
    },
    rifle_std_mods: {
        catalog: buildBaseCatalog,
        build: {
            platformId: "rifle",
            bodyId: "IgstrelBodyRifleStd",
            caliberId: "RifleA",
            mods: {
                IgstrelModEmitterTuned: true,
                IgstrelModEmitterAP: true,
                IgstrelModMuzzle: true,
                IgstrelModScope: true,
                IgstrelModStock: true,
            },
            magazines: {
                1: { magId: "IgstrelMagRifleA", ammoType: "Simple", ammo: 3 },
            },
            batteries: {
                1: { batteryId: "NizshiyIgstrel.IgstrelBattery30", charge: 1500 },
            },
            fireMode: "Single",
            previewAmmoType: "ArmorPiercing",
        },
    },
    rifle_dual_full: {
        catalog: buildBaseCatalog,
        build: {
            platformId: "rifle",
            bodyId: "IgstrelBodyRifleDual",
            caliberId: "RifleB",
            fireMode: "Auto",
            mods: {
                IgstrelModEmitterTuned: true,
                IgstrelModCoilOverdrive: true,
                IgstrelModStabilizer: true,
                IgstrelModCaliberRifleB: true,
                IgstrelModMuzzle: true,
                IgstrelModScope: true,
                IgstrelModStock: true,
            },
            magazines: {
                1: { magId: "IgstrelMagRifleB", ammoType: "Simple", ammo: 2 },
                2: { magId: "IgstrelMagRifleB", ammoType: "ArmorPiercing", ammo: 3 },
            },
            batteries: {
                1: { batteryId: "NizshiyIgstrel.IgstrelBattery45", charge: 1000 },
                2: { batteryId: "NizshiyIgstrel.IgstrelBattery15", charge: 0 },
            },
            previewAmmoType: "Explosive",
        },
    },
    rifle_dual_edge: {
        catalog: edgeCatalog,
        build: {
            platformId: "rifle",
            bodyId: "IgstrelBodyRifleDual",
            caliberId: "RifleA",
            mods: { TestEdgeMod: true },
            magazines: {},
            batteries: {},
            fireMode: "Single",
            previewAmmoType: "Simple",
        },
    },
};

function parseLuaResults(stdout) {
    const results = {};
    for (const line of stdout.split(/\r?\n/)) {
        const match = /^RESULT (\S+) (\S+)=(.*)$/.exec(line.trim());
        if (!match) continue;
        const [, caseName, key, value] = match;
        results[caseName] ??= {};
        results[caseName][key] = value;
    }
    return results;
}

function expectedValues(evaluation) {
    const { stats, weight, energy, swap, ammo, shot } = evaluation;
    const result = {};
    for (const [key, value] of Object.entries(stats)) {
        result[`stat.${key}`] = value;
    }
    result["weight.final"] = weight.final;
    result["weight.subtotal"] = weight.subtotal;
    result["weight.percent"] = weight.percent;
    result["weight.flat"] = weight.flat;
    result["energy.cost"] = energy.cost;
    result["energy.total"] = energy.total;
    result["energy.shots"] = energy.shots;
    result["energy.remainder"] = energy.remainder;
    result["energy.allocation"] = energy.firstShot ? energy.firstShot.join(",") : "nil";
    result["swap.ticks"] = swap.ticks;
    result["swap.percent"] = swap.percent;
    for (const key of [
        "damagePercent", "pierceTargets", "pierceFromCaliber", "knockdownPercent",
        "pushBackPercent", "alwaysKnockdown", "armorIgnorePercent", "armorDamageScale",
        "stickChance", "igniteChance", "explosionRadius", "explosionDamagePercent",
        "explosionKnockdownPercent", "explosionFireChance",
    ]) {
        result[`effect.${key}`] = ammo.effects[key];
    }
    result["ammo.pierce"] = ammo.pierce;
    result["shot.minDamage"] = shot.minDamage;
    result["shot.maxDamage"] = shot.maxDamage;
    result["shot.knockdownMod"] = shot.knockdownMod;
    result["shot.pushBackMod"] = shot.pushBackMod;
    return result;
}

const skipReason = !pzDir
    ? "Project Zomboid is not installed"
    : !shell
        ? "no PowerShell available"
        : !hasJavac()
            ? "javac is not available"
            : false;

test("Lua parity: calc.js matches Kahlua on control builds", { skip: skipReason }, () => {
    const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "igstrel-lua-parity-"));
    try {
        const run = spawnSync(
            shell,
            ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", runnerScript,
                "-PzDir", pzDir, "-BuildDir", buildDir, "-Spec", "calc_parity_spec.lua"],
            { encoding: "utf8", timeout: 120000 },
        );
        assert.equal(run.error, undefined, `runner failed to start: ${run.error}`);
        assert.equal(run.status, 0, `Lua parity runner exited with ${run.status}:\n${run.stdout}\n${run.stderr}`);
        const luaResults = parseLuaResults(run.stdout);
        for (const caseName of Object.keys(CASES)) {
            assert.ok(luaResults[caseName], `Lua case ${caseName} produced no results`);
        }

        for (const [caseName, { catalog: makeCatalog, build }] of Object.entries(CASES)) {
            const evaluation = evaluateBuild(makeCatalog(), build);
            const expected = expectedValues(evaluation);
            const actual = luaResults[caseName];
            for (const [key, jsValue] of Object.entries(expected)) {
                const luaRaw = actual[key];
                assert.notEqual(luaRaw, undefined, `${caseName}: Lua did not report ${key}`);
                if (typeof jsValue === "number") {
                    const luaNumber = Number(luaRaw);
                    assert.ok(Number.isFinite(luaNumber), `${caseName}.${key}: bad Lua number ${luaRaw}`);
                    assert.ok(
                        Math.abs(luaNumber - jsValue) <= 1e-6,
                        `${caseName}.${key}: JS=${jsValue} Lua=${luaNumber}`,
                    );
                } else if (typeof jsValue === "boolean") {
                    assert.equal(luaRaw, String(jsValue), `${caseName}.${key}`);
                } else {
                    assert.equal(luaRaw, String(jsValue), `${caseName}.${key}`);
                }
            }
        }
    } finally {
        fs.rmSync(buildDir, { recursive: true, force: true });
    }
});
