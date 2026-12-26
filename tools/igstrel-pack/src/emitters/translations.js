/**
 * Translation JSON emitters. A single % is escaped to %% for PZ getText;
 * an already escaped %% is kept as is (idempotent).
 */

import { BASE_CONTRACT } from "../core/base-contract.js";
import {
    ammoTypeNameKey,
    bodyNameKey,
    caliberNameKey,
    modTranslationKeys,
} from "./keys.js";

export function escapePercents(text) {
    return text.replace(/%%/g, "\u0000").replace(/%/g, "%%").replace(/\u0000/g, "%%");
}

function json(value) {
    return `${JSON.stringify(value, null, 4)}\n`;
}

export function emitTranslations(model) {
    const files = [];
    const languageDirs = { ru: "RU", en: "EN" };
    for (const language of ["ru", "en"]) {
        const itemNames = {};
        const ui = {};
        for (const item of model.physicalItems) {
            itemNames[`${BASE_CONTRACT.baseModId}.${item.id}`] = escapePercents(item.name[language]);
        }
        for (const part of model.parts) {
            if (part.type === "mod") {
                const keys = modTranslationKeys(model.pack, part);
                ui[keys.nameKey] = escapePercents(part.name[language]);
                ui[keys.descriptionKey] = escapePercents(part.desc[language]);
            } else if (part.type === "body") {
                ui[bodyNameKey(model.pack, part.id)] = escapePercents(part.name[language]);
            } else if (part.type === "caliber") {
                ui[caliberNameKey(model.pack, part.id)] = escapePercents(part.name[language]);
            } else if (part.type === "ammoType") {
                ui[ammoTypeNameKey(model.pack, part.id)] = escapePercents(part.name[language]);
            }
        }
        // PZ Translator loads only the fixed translation file names
        // (ItemName.json, IG_UI.json, ...) from each mod's Translate folder.
        // Every mod has its own folder, so keys from different mods merge.
        if (Object.keys(itemNames).length > 0) {
            files.push({
                path: `42.23/media/lua/shared/Translate/${languageDirs[language]}/ItemName.json`,
                content: json(itemNames),
            });
        }
        if (Object.keys(ui).length > 0) {
            files.push({
                path: `42.23/media/lua/shared/Translate/${languageDirs[language]}/IG_UI.json`,
                content: json(ui),
            });
        }
    }
    return files;
}
