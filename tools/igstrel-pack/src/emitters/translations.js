/**
 * Translation JSON emitters. A single % is escaped to %% for PZ getText;
 * an already escaped %% is kept as is (idempotent).
 */

import { BASE_CONTRACT } from "../core/base-contract.js";
import { modTranslationKeys } from "./keys.js";

export function escapePercents(text) {
    return text.replace(/%%/g, "\u0000").replace(/%/g, "%%").replace(/\u0000/g, "%%");
}

function json(value) {
    return `${JSON.stringify(value, null, 4)}\n`;
}

export function emitTranslations(model) {
    const mods = model.items.filter((item) => item.type === "mod");
    const files = [];
    const languageDirs = { ru: "RU", en: "EN" };
    for (const language of ["ru", "en"]) {
        const itemNames = {};
        const ui = {};
        for (const item of mods) {
            itemNames[`${BASE_CONTRACT.baseModId}.${item.id}`] = escapePercents(item.name[language]);
            const keys = modTranslationKeys(model.pack, item);
            ui[keys.nameKey] = escapePercents(item.name[language]);
            ui[keys.descriptionKey] = escapePercents(item.desc[language]);
        }
        if (Object.keys(itemNames).length > 0) {
            files.push({
                path: `42.23/media/lua/shared/Translate/${languageDirs[language]}/${model.pack.id}_ItemName.json`,
                content: json(itemNames),
            });
        }
        if (Object.keys(ui).length > 0) {
            files.push({
                path: `42.23/media/lua/shared/Translate/${languageDirs[language]}/${model.pack.id}_IG_UI.json`,
                content: json(ui),
            });
        }
    }
    return files;
}
