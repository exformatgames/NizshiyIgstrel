export function modTranslationKeys(pack, item) {
    const prefix = `IGUI_IgstrelPack_${pack.id}_${item.id}`;
    return {
        nameKey: `${prefix}_Name`,
        descriptionKey: `${prefix}_Desc`,
    };
}
