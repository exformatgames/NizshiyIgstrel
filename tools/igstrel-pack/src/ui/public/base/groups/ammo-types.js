/**
 * Base editor group module: Типы патронов (`ammoType`).
 */

export function renderAmmoTypeForm(container, entry, ctx) {
    const entity = ctx.base.data.ammoTypes[entry.id];
    const descriptors = ctx.meta.meta?.entityFields?.ammoType ?? {};

    for (const [key, descriptor] of Object.entries(descriptors)) {
        if (key === "extends") {
            ctx.renderSelect(container, {
                label: descriptor.label,
                value: entity.extends,
                path: `ammoTypes.${entry.id}.extends`,
                options: (ctx.meta.options?.ammoTypes ?? []).filter((id) => id !== entry.id),
                allowEmpty: true,
                emptyLabel: "— не наследовать (базовые значения) —",
                onChange: (next) => {
                    if (next === undefined) delete entity.extends;
                    else entity.extends = next;
                    ctx.markDirty();
                },
            });
        } else {
            ctx.renderDescriptor(container, {
                entity,
                key,
                descriptor,
                path: `ammoTypes.${entry.id}.${key}`,
                onChange: () => ctx.markDirty(),
            });
        }
    }

    ctx.renderIgUiPair(
        container,
        entity.nameKey,
        "Название типа патронов (IG_UI)",
        `ammoTypes.${entry.id}.nameKey`,
    );
}

export const ammoTypesGroup = {
    id: "ammoTypes",
    title: "Типы патронов",
    kinds: ["ammoType"],
    render: renderAmmoTypeForm,
};
