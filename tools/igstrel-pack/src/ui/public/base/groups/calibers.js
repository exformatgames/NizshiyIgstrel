/**
 * Base editor group module: Калибры (`caliber`).
 */

export function renderCaliberForm(container, entry, ctx) {
    const entity = ctx.base.data.calibers[entry.id];
    const descriptors = ctx.meta.meta?.entityFields?.caliber ?? {};

    for (const [key, descriptor] of Object.entries(descriptors)) {
        ctx.renderDescriptor(container, {
            entity,
            key,
            descriptor,
            path: `calibers.${entry.id}.${key}`,
            onChange: () => ctx.markDirty(),
        });
    }

    ctx.renderIgUiPair(
        container,
        entity.nameKey,
        "Название калибра (IG_UI)",
        `calibers.${entry.id}.nameKey`,
    );
}

export const calibersGroup = {
    id: "calibers",
    title: "Калибры",
    kinds: ["caliber"],
    render: renderCaliberForm,
};
