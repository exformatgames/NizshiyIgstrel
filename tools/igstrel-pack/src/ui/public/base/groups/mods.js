/**
 * Base editor group module: Моды и навесное (`mod`).
 */

import { renderLuaEntityFields, renderPhysicalItemForm } from "./physical-item.js";

export function renderModForm(container, entry, ctx) {
    renderPhysicalItemForm(container, entry, ctx, {
        renderEntityFields: (body, current, context) => {
            renderLuaEntityFields(body, current, context);
        },
    });
}

export const modsGroup = {
    id: "mods",
    title: "Моды и навесное",
    kinds: ["mod"],
    render: renderModForm,
};
