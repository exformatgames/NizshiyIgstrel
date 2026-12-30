/**
 * Base editor group module: АКБ (`battery`).
 */

import { renderPhysicalItemForm } from "./physical-item.js";

export function renderBatteryForm(container, entry, ctx) {
    renderPhysicalItemForm(container, entry, ctx, {
        renderEntityFields: (body, current, context) => {
            const capacity = context.base.data.batteryCapacities?.[current.itemType] ?? 0;
            context.renderNumber(body, {
                label: "Ёмкость, единиц (capacityUnits)",
                value: capacity / 100,
                path: `${context.itemPath(current)}.battery.capacityUnits`,
                descriptor: { min: 1, step: 1, integer: true },
                onChange: (next) => {
                    const centi = Math.round(next * 100);
                    context.base.data.batteryCapacities[current.itemType] = centi;
                    const map = context.base.data.batteryByCapacity;
                    for (const [cap, itemType] of Object.entries(map)) {
                        if (itemType === current.itemType) delete map[cap];
                    }
                    map[centi] = current.itemType;
                    context.markDirty();
                },
            });
        },
    });
}

export const batteriesGroup = {
    id: "batteries",
    title: "АКБ",
    kinds: ["battery"],
    render: renderBatteryForm,
};
