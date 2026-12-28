/**
 * Optional --base check: reads the actual base mod files and returns collision
 * facts (entity IDs, item types, icons, battery capacities, catalog item types).
 *
 * It supplements the snapshot in core/base-contract.js for collision checks;
 * references/names/branches still come from the snapshot and should be updated
 * when the base contract changes.
 */

import fs from "node:fs";
import path from "node:path";
import { error } from "../core/diagnostics.js";

function readRequired(filePath) {
    return fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
}

/**
 * Finds the first opening brace at/after a marker and returns the text between
 * its matching braces. Skips Lua strings and -- line / --[[ ]] comments.
 */
function extractTableBody(source, marker) {
    const markerIndex = source.indexOf(marker);
    if (markerIndex < 0) {
        throw new Error(`marker not found: ${marker}`);
    }
    const open = source.indexOf("{", markerIndex + marker.length);
    if (open < 0) {
        throw new Error(`opening brace not found after: ${marker}`);
    }
    let depth = 0;
    let state = "code";
    for (let index = open; index < source.length; index += 1) {
        const char = source[index];
        const next = source[index + 1];
        if (state === "code") {
            if (char === "-" && next === "-") {
                if (source[index + 2] === "[" && source[index + 3] === "[") {
                    state = "long-comment";
                    index += 3;
                } else {
                    state = "line-comment";
                    index += 1;
                }
            } else if (char === "\"") {
                state = "double-string";
            } else if (char === "'") {
                state = "single-string";
            } else if (char === "{") {
                depth += 1;
            } else if (char === "}") {
                depth -= 1;
                if (depth === 0) {
                    return source.slice(open + 1, index);
                }
            }
        } else if (state === "line-comment") {
            if (char === "\n") {
                state = "code";
            }
        } else if (state === "long-comment") {
            if (char === "]" && next === "]") {
                state = "code";
                index += 1;
            }
        } else if (state === "double-string" || state === "single-string") {
            if (char === "\\") {
                index += 1;
            } else if ((state === "double-string" && char === "\"")
                || (state === "single-string" && char === "'")) {
                state = "code";
            }
        }
    }
    throw new Error(`unclosed table after: ${marker}`);
}

function uniqueSorted(values) {
    return [...new Set(values)].sort();
}

function listEntryKeys(body) {
    return [...body.matchAll(/^ {4}([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\{/gm)].map((match) => match[1]);
}

function collectModelNamesFromScripts(dir, result) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) {
        const absolute = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            collectModelNamesFromScripts(absolute, result);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".txt")) {
            try {
                const text = readRequired(absolute);
                for (const match of text.matchAll(/^\s*model\s+([A-Za-z0-9_]+)\s*$/gm)) {
                    result.add(match[1]);
                }
            } catch {
                // unreadable script is ignored by the optional --base reader
            }
        }
    }
}

function quotedStrings(body) {
    return [...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

function resolveBaseRoot(input) {
    const direct = path.resolve(input);
    const candidates = [
        direct,
        path.join(direct, "Contents", "mods", "NizshiyIgstrel"),
        path.join(direct, "NizshiyIgstrel"),
        path.join(direct, "mods", "NizshiyIgstrel"),
    ];
    for (const candidate of candidates) {
        const marker = path.join(candidate, "42.23", "media", "scripts", "igstrel_items.txt");
        if (fs.existsSync(marker)) {
            return candidate;
        }
    }
    return null;
}

/**
 * @param {string} input path to Contents/mods/NizshiyIgstrel (also accepts the
 *   Workshop repo root or Contents/mods)
 * @returns {{facts: object|null, root: string|null, issues: object[]}}
 */
export function readBaseFacts(input) {
    const root = resolveBaseRoot(input);
    if (root === null) {
        return {
            facts: null,
            root: null,
            issues: [error("base_read_error", "--base",
                `Не найдена база NizshiyIgstrel по пути ${path.resolve(input)} `
                + "(ожидается папка с 42.23/media/scripts/igstrel_items.txt).")],
        };
    }
    try {
        const luaRoot = path.join(root, "42.23", "media", "lua");
        const shared = path.join(luaRoot, "shared", "Igstrel");
        const modsSource = readRequired(path.join(shared, "IgstrelMods.lua"));
        const bodiesSource = readRequired(path.join(shared, "IgstrelBodies.lua"));
        const calibersSource = readRequired(path.join(shared, "IgstrelCalibers.lua"));
        const ammoSource = readRequired(path.join(shared, "IgstrelAmmo.lua"));
        const configSource = readRequired(path.join(shared, "IgstrelConfig.lua"));
        const economySource = readRequired(path.join(shared, "IgstrelEconomy.lua"));
        const scriptsSource = readRequired(path.join(root, "42.23", "media", "scripts", "igstrel_items.txt"));
        const texturesDir = path.join(root, "common", "media", "textures");

        const modsOrder = quotedStrings(extractTableBody(modsSource, "IgstrelMods.ORDER"));
        const modsList = listEntryKeys(extractTableBody(modsSource, "IgstrelMods.LIST"));
        const modIds = uniqueSorted([...modsOrder, ...modsList]);

        const bodyIds = uniqueSorted(listEntryKeys(extractTableBody(bodiesSource, "IgstrelBodies.LIST")));
        const caliberIds = uniqueSorted(listEntryKeys(extractTableBody(calibersSource, "IgstrelCalibers.LIST")));

        const ammoOrder = quotedStrings(extractTableBody(ammoSource, "IgstrelAmmo.ORDER"));
        const ammoTypes = listEntryKeys(extractTableBody(ammoSource, "IgstrelAmmo.TYPES"));
        const ammoTypeIds = uniqueSorted([...ammoOrder, ...ammoTypes]);

        // Magazines are a separate registry (IgstrelMagazineTypes), not part of
        // calibers; fall back to an empty list for older base checkouts.
        let magazineIds = [];
        const magazineSourceFile = path.join(shared, "IgstrelMagazineTypes.lua");
        if (fs.existsSync(magazineSourceFile)) {
            const magazineSource = readRequired(magazineSourceFile);
            const magazineOrder = quotedStrings(extractTableBody(magazineSource, "IgstrelMagazineTypes.ORDER"));
            const magazineList = listEntryKeys(extractTableBody(magazineSource, "IgstrelMagazineTypes.LIST"));
            magazineIds = uniqueSorted([...magazineOrder, ...magazineList]);
        }

        const moduleMatch = scriptsSource.match(/^\s*module\s+([A-Za-z_][A-Za-z0-9_]*)/m);
        if (!moduleMatch) {
            throw new Error("module declaration not found in igstrel_items.txt");
        }
        const itemNames = [...scriptsSource.matchAll(/^\s*item\s+([A-Za-z_][A-Za-z0-9_]*)/gm)]
            .map((match) => match[1]);
        const itemTypes = uniqueSorted(itemNames.map((name) => `${moduleMatch[1]}.${name}`));

        const iconNames = uniqueSorted(fs.readdirSync(texturesDir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && entry.name.startsWith("Item_") && entry.name.endsWith(".png"))
            .map((entry) => entry.name.slice("Item_".length, -".png".length)));

        const capacitiesBody = extractTableBody(configSource, "IgstrelConfig.BATTERY_CAPACITIES");
        const byCapacityBody = extractTableBody(configSource, "IgstrelConfig.BATTERY_ITEM_BY_CAPACITY");
        const capacities = [];
        const batteryItemTypes = [];
        for (const match of capacitiesBody.matchAll(/\["([^"]+)"\]\s*=\s*(\d+)/g)) {
            batteryItemTypes.push(match[1]);
            capacities.push(Number(match[2]));
        }
        for (const match of byCapacityBody.matchAll(/\[(\d+)\]\s*=\s*"([^"]+)"/g)) {
            capacities.push(Number(match[1]));
            batteryItemTypes.push(match[2]);
        }

        const catalogBody = extractTableBody(economySource, "IgstrelEconomy.CATALOG");
        const catalogItemTypes = uniqueSorted(
            [...catalogBody.matchAll(/itemType\s*=\s*"([^"]+)"/g)].map((match) => match[1]),
        );

        const modelNames = new Set();
        collectModelNamesFromScripts(path.join(root, "42.23", "media", "scripts"), modelNames);
        collectModelNamesFromScripts(path.join(root, "common", "media", "scripts"), modelNames);
        const models = uniqueSorted([...modelNames]);

        const entityIds = uniqueSorted([...modIds, ...bodyIds, ...caliberIds, ...ammoTypeIds, ...magazineIds]);
        const facts = {
            modIds,
            bodyIds,
            caliberIds,
            ammoTypeIds,
            magazineIds,
            entityIds,
            itemTypes,
            models,
            icons: iconNames,
            capacities: uniqueSorted(capacities.map((value) => String(value))).map(Number),
            catalogItemTypes,
            batteryItemTypes: uniqueSorted(batteryItemTypes),
        };
        return { facts, root, issues: [] };
    } catch (cause) {
        return {
            facts: null,
            root,
            issues: [error("base_parse_error", "--base", `Не удалось прочитать базу: ${cause.message}`)],
        };
    }
}
