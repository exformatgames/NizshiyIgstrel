/**
 * Shared editor frame for physical item groups in "База":
 * translations -> entity fields -> optional icon -> 3D model -> script sections -> raw script view.
 */

export function renderLuaEntityFields(container, entry, ctx, { skipKeys = [] } = {}) {
    const entity = ctx.base.data[entry.luaKind]?.[entry.luaKey];
    const descriptors = ctx.meta.meta?.entityFields?.[entry.kind] ?? {};
    const skip = new Set(skipKeys);
    for (const [key, descriptor] of Object.entries(descriptors)) {
        if (skip.has(key)) continue;
        const path = `${entry.luaKind}.${entry.luaKey}.params.${key}`
            .replace(".params.capacity", ".capacity")
            .replace(".params.baseWeight", ".baseWeight");
        ctx.renderDescriptor(container, {
            entity,
            key,
            descriptor,
            path,
            onChange: () => ctx.markDirty(),
        });
    }
}

export function renderPhysicalItemForm(container, entry, ctx, { showIcon = true, renderEntityFields = null } = {}) {
    ctx.renderTranslationsBlock(container, entry);
    if (typeof renderEntityFields === "function") {
        renderEntityFields(container, entry, ctx);
    }
    if (showIcon) ctx.renderIconBlock(container, entry);
    ctx.renderModelBlock(container, entry);
    ctx.renderScriptSections(container, entry);

    const raw = document.createElement("details");
    raw.className = "extra";
    raw.style.gridColumn = "1 / -1";
    const rawSummary = document.createElement("summary");
    rawSummary.textContent = "Текущие поля скрипта (только чтение)";
    const pre = document.createElement("pre");
    pre.textContent = Object.entries(entry.script ?? {}).map(([k, v]) => `${k} = ${v}`).join("\n");
    raw.append(rawSummary, pre);
    container.append(raw);
}
