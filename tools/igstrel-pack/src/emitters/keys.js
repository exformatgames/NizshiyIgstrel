export function uiNameKey(pack, itemId) {
    return `IGUI_IgstrelPack_${pack.id}_${itemId}_Name`;
}

export function modTranslationKeys(pack, item) {
    const prefix = `IGUI_IgstrelPack_${pack.id}_${item.id}`;
    return {
        nameKey: uiNameKey(pack, item.id),
        descriptionKey: `${prefix}_Desc`,
    };
}

export function bodyNameKey(pack, itemId) {
    return uiNameKey(pack, itemId);
}

export function caliberNameKey(pack, caliberId) {
    return `IGUI_IgstrelPack_${pack.id}_Caliber_${caliberId}`;
}

export function ammoTypeNameKey(pack, ammoTypeId) {
    return `IGUI_IgstrelPack_${pack.id}_Ammo_${ammoTypeId}`;
}
