import { emitAmmoTypes } from "./ammo-types.js";
import { emitItemIcons, emitPoster } from "./icons.js";
import { emitItemScripts } from "./item-scripts.js";
import { emitLuaData } from "./lua-data.js";
import { emitLoot } from "./loot.js";
import { emitModels } from "./models.js";
import { emitModInfo } from "./mod-info.js";
import { emitTranslations } from "./translations.js";

/**
 * @param {object} model normalized pack model from preparePack
 * @returns {Array<{path:string, content:string|Uint8Array}>}
 */
export function emitPackFiles(model) {
    const files = [];
    const add = (entry) => {
        if (entry !== null && entry !== undefined) {
            files.push(entry);
        }
    };
    add(emitLuaData(model));
    add(emitItemScripts(model));
    for (const entry of emitAmmoTypes(model)) {
        add(entry);
    }
    for (const entry of emitTranslations(model)) {
        add(entry);
    }
    add(emitModInfo(model));
    add(emitPoster(model));
    add(emitLoot(model));
    for (const entry of emitItemIcons(model)) {
        add(entry);
    }
    for (const entry of emitModels(model)) {
        add(entry);
    }
    return files;
}
