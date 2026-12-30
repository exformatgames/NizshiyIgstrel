/**
 * Base editor group module: Константы (`config`).
 */

export function renderConfigForm(container, _entry, ctx) {
    const data = ctx.base.data;
    const descriptors = ctx.meta.meta?.entityFields?.config ?? {};
    const known = new Set(Object.keys(descriptors));

    for (const [key, descriptor] of Object.entries(descriptors)) {
        if (data.configScalars?.[key] === undefined) continue;
        const path = `config.${key}`;
        if (descriptor.kind === "boolean") {
            ctx.renderBool(container, {
                label: descriptor.label,
                value: data.configScalars[key],
                path,
                onChange: (next) => {
                    data.configScalars[key] = next;
                    ctx.markDirty();
                },
            });
        } else if (descriptor.kind === "number" || descriptor.kind === "integer") {
            ctx.renderNumber(container, {
                label: descriptor.label,
                value: data.configScalars[key],
                path,
                descriptor: { ...descriptor, integer: descriptor.kind === "integer" },
                onChange: (next) => {
                    data.configScalars[key] = next;
                    ctx.markDirty();
                },
            });
        } else {
            ctx.renderText(container, {
                label: descriptor.label,
                value: data.configScalars[key],
                path,
                onChange: (next) => {
                    data.configScalars[key] = next;
                    ctx.markDirty();
                },
            });
        }
    }

    const rest = Object.entries(data.configScalars ?? {})
        .filter(([key, value]) => !known.has(key) && typeof value === "string");
    if (rest.length > 0) {
        const title = document.createElement("div");
        title.className = "section-title span2";
        title.textContent = "Служебные строки";
        container.append(title);
        for (const [key] of rest) {
            ctx.renderText(container, {
                label: key,
                value: data.configScalars[key],
                path: `config.${key}`,
                mono: true,
                onChange: (next) => {
                    data.configScalars[key] = next;
                    ctx.markDirty();
                },
            });
        }
    }
}

export const configGroup = {
    id: "config",
    title: "Константы",
    kinds: ["config"],
    render: renderConfigForm,
};
