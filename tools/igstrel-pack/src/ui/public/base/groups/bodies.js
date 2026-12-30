/**
 * Base editor group module: Корпуса (`body`).
 */

import { renderLuaEntityFields, renderPhysicalItemForm } from "./physical-item.js";

export function renderBodyForm(container, entry, ctx) {
    renderPhysicalItemForm(container, entry, ctx, {
        renderEntityFields: (body, current, context) => {
            renderLuaEntityFields(body, current, context);
        },
    });
}

export const bodiesGroup = {
    id: "bodies",
    title: "Корпуса",
    kinds: ["body"],
    render: renderBodyForm,
};
