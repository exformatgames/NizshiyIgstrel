/**
 * Base editor group module: Магазины (`magazine`).
 */

import { renderLuaEntityFields, renderPhysicalItemForm } from "./physical-item.js";

export function renderMagazineForm(container, entry, ctx) {
    renderPhysicalItemForm(container, entry, ctx, {
        renderEntityFields: (body, current, context) => {
            renderLuaEntityFields(body, current, context, { skipKeys: ["itemType"] });
        },
    });
}

export const magazinesGroup = {
    id: "magazines",
    title: "Магазины",
    kinds: ["magazine"],
    render: renderMagazineForm,
};
