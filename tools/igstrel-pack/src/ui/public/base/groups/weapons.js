/**
 * Base editor group module: Оружие (`weapon`).
 */

import { renderPhysicalItemForm } from "./physical-item.js";

export function renderWeaponForm(container, entry, ctx) {
    renderPhysicalItemForm(container, entry, ctx, {
        renderEntityFields: (body, current, context) => {
            const platform = context.base.data.platforms[current.platformId];
            const descriptors = context.meta.meta?.entityFields?.weapon ?? {};
            for (const [key, descriptor] of Object.entries(descriptors)) {
                if (key === "itemType") continue;
                context.renderDescriptor(body, {
                    entity: platform,
                    key,
                    descriptor,
                    path: `${context.itemPath(current)}.platform.${key}`,
                    onChange: () => context.markDirty(),
                });
            }
        },
    });
}

export const weaponsGroup = {
    id: "weapons",
    title: "Оружие",
    kinds: ["weapon"],
    render: renderWeaponForm,
};
