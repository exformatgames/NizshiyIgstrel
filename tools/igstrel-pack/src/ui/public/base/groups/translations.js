/**
 * Base editor group module: Переводы (`translations`).
 */

export const MAX_VISIBLE_TRANSLATIONS = 400;

export function filterTranslationRows(translations, query = "") {
    const igUiRu = translations?.igUi?.ru ?? {};
    const igUiEn = translations?.igUi?.en ?? {};
    const itemRu = translations?.itemName?.ru ?? {};
    const itemEn = translations?.itemName?.en ?? {};
    const needle = String(query ?? "").trim().toLowerCase();
    const keys = [...new Set([...Object.keys(igUiRu), ...Object.keys(itemRu)])];
    const rows = [];

    for (const key of keys) {
        const inUi = Object.hasOwn(igUiRu, key);
        const ru = (inUi ? igUiRu[key] : itemRu[key]) ?? "";
        const en = (inUi ? igUiEn[key] : itemEn[key]) ?? "";
        if (
            needle !== ""
            && !key.toLowerCase().includes(needle)
            && !String(ru).toLowerCase().includes(needle)
            && !String(en).toLowerCase().includes(needle)
        ) {
            continue;
        }
        rows.push({
            key,
            ru,
            en,
            table: inUi || Object.hasOwn(igUiEn, key) ? "igUi" : "itemName",
        });
    }

    return rows;
}

export function renderTranslationsForm(container, _entry, ctx) {
    const tr = ctx.base.data.translations;
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Поиск по ключу или тексту (RU/EN)";
    search.style.gridColumn = "1 / -1";
    container.append(search);

    const box = document.createElement("div");
    box.className = "span2 base-translations-list";
    container.append(box);

    const renderList = () => {
        box.innerHTML = "";
        const rows = filterTranslationRows(tr, search.value);
        const visible = rows.slice(0, MAX_VISIBLE_TRANSLATIONS);
        for (const item of visible) {
            const row = document.createElement("div");
            row.className = "base-translation-row";
            row.dataset.fieldKey = `translations.${item.key}`;
            const code = document.createElement("code");
            code.textContent = item.key;
            const ruInput = document.createElement("input");
            ruInput.type = "text";
            ruInput.value = item.ru;
            ruInput.title = "RU";
            const enInput = document.createElement("input");
            enInput.type = "text";
            enInput.value = item.en;
            enInput.title = "EN";
            const commit = () => {
                const group = item.table === "igUi" ? tr.igUi : tr.itemName;
                group.ru[item.key] = ruInput.value;
                group.en[item.key] = enInput.value;
                ctx.markDirty();
            };
            ruInput.addEventListener("input", commit);
            enInput.addEventListener("input", commit);
            row.append(code, ruInput, enInput);
            box.append(row);
        }
        if (rows.length > MAX_VISIBLE_TRANSLATIONS) {
            const note = document.createElement("div");
            note.className = "field-hint";
            note.textContent = `Показаны первые ${MAX_VISIBLE_TRANSLATIONS} из ${rows.length} совпадений — уточните поиск.`;
            box.append(note);
        }
    };

    search.addEventListener("input", renderList);
    renderList();
}

export const translationsGroup = {
    id: "translations",
    title: "Переводы",
    kinds: ["translations"],
    render: renderTranslationsForm,
};
