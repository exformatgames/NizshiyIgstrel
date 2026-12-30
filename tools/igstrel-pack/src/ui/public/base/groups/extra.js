/**
 * Base editor group module: Прочее (`station`, `carrier`, `extra`).
 */

import { renderPhysicalItemForm } from "./physical-item.js";

export function renderExtraForm(container, entry, ctx) {
    renderPhysicalItemForm(container, entry, ctx);
}

export const extraGroup = {
    id: "extra",
    title: "Прочее",
    kinds: ["station", "carrier", "extra"],
    render: renderExtraForm,
};
