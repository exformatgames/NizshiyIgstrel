/**
 * Base editor group module: Патроны (`ammo`).
 */

import { renderPhysicalItemForm } from "./physical-item.js";

export function renderAmmoForm(container, entry, ctx) {
    renderPhysicalItemForm(container, entry, ctx, { showIcon: false });
}

export const ammoGroup = {
    id: "ammo",
    title: "Патроны",
    kinds: ["ammo"],
    render: renderAmmoForm,
};
