/**
 * Base editor group module: Экономика (`economy`).
 */

export function renderEconomyForm(container, _entry, ctx) {
    const data = ctx.base.data;
    const descriptors = ctx.meta.meta?.entityFields?.economy ?? {};

    for (const [key, descriptor] of Object.entries(descriptors)) {
        ctx.renderNumber(container, {
            label: descriptor.label,
            value: data.economyScalars?.[key],
            path: `economy.${key}`,
            descriptor,
            onChange: (next) => {
                data.economyScalars[key] = next;
                ctx.markDirty();
            },
        });
    }

    const title = document.createElement("div");
    title.className = "section-title span2";
    title.textContent = "Каталог станции (покупка)";
    container.append(title);

    (data.catalog ?? []).forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "span2 base-catalog-row";
        row.dataset.fieldKey = `catalog.${index}`;

        const code = document.createElement("code");
        code.className = "base-catalog-item";
        code.textContent = item.itemType;
        code.title = item.itemType;

        const category = document.createElement("input");
        category.type = "text";
        category.value = item.category ?? "";
        category.placeholder = "категория";
        category.title = "Категория: weapon, mod, body, magazine, ammo, battery, attachment, station";
        category.addEventListener("input", () => {
            item.category = category.value.trim();
            ctx.markDirty();
        });

        const price = ctx.numberInput(item.price, { min: 1, step: 1, integer: true });
        price.title = "Цена покупки, кр.";
        price.addEventListener("input", () => {
            const value = ctx.readNumber(price);
            if (value === null || Number.isNaN(value)) {
                price.classList.add("invalid");
                return;
            }
            price.classList.remove("invalid");
            item.price = value;
            ctx.markDirty();
        });

        row.append(code, category, price);
        container.append(row);
    });
}

export const economyGroup = {
    id: "economy",
    title: "Экономика",
    kinds: ["economy"],
    render: renderEconomyForm,
};
