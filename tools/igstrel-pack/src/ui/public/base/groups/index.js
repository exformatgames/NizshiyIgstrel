/**
 * Registry of "База" editor groups (Step 6).
 *
 * Group module contract:
 *   {
 *     id: string,
 *     title: string,
 *     kinds: string[],
 *     render: ((container, entry, ctx) => void) | null
 *   }
 *
 * Groups are registered in display order; every entry provides a `render` function.
 */

import { ammoGroup } from "./ammo.js";
import { ammoTypesGroup } from "./ammo-types.js";
import { batteriesGroup } from "./batteries.js";
import { bodiesGroup } from "./bodies.js";
import { calibersGroup } from "./calibers.js";
import { configGroup } from "./config.js";
import { economyGroup } from "./economy.js";
import { extraGroup } from "./extra.js";
import { magazinesGroup } from "./magazines.js";
import { modsGroup } from "./mods.js";
import { translationsGroup } from "./translations.js";
import { weaponsGroup } from "./weapons.js";

export const BASE_GROUPS = [
    weaponsGroup,
    bodiesGroup,
    modsGroup,
    calibersGroup,
    magazinesGroup,
    ammoGroup,
    batteriesGroup,
    extraGroup,
    ammoTypesGroup,
    economyGroup,
    configGroup,
    translationsGroup,
];

export function findGroupByKind(kind) {
    return BASE_GROUPS.find((group) => group.kinds.includes(kind)) ?? null;
}

export function findGroupById(id) {
    return BASE_GROUPS.find((group) => group.id === id) ?? null;
}
