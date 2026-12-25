-- ШАБЛОН: новый калибр + патроны + магазин(ы) + (опционально) мод-калибр.
-- Калибр задаёт только патрон (piercingN, weightPerRound, ammoPrefix);
-- магазины — отдельные сущности в IgstrelMagazineTypes (см. magazine_entry.lua).
-- Шаги:
-- 1) IgstrelCalibers.LIST: добавьте блок ниже;
-- 2) IgstrelMagazineTypes.lua: минимум один магазин для нового калибра
--    (ORDER + LIST: itemType, caliberId, capacity, baseWeight) — см. magazine_entry.lua;
-- 3) IgstrelBodies.LIST: добавьте "Rifle<X>" в calibers нужного корпуса (например, IgstrelBodyRifleDual),
-- 4) igstrel_items.txt: 4 патрона (см. docs/templates/item_scripts.txt) + предмет(ы) магазина,
-- 5) ItemName.json (RU/EN): патроны и магазин(ы); IG_UI.json: IGUI_Igstrel_Caliber_Rifle<X>,
-- 6) для переключения калибра модом — запись мода-калибра (см. ниже и mod_entry.lua),
-- 7) по желанию — IgstrelEconomy.CATALOG и NizshiyIgstrel_Distributions.lua.

IgstrelCaliberTemplate = {
    id = "Rifle<X>",
    nameKey = "IGUI_Igstrel_Caliber_Rifle<X>",
    piercingN = 5,                                         -- черновой параметр пробития
    weightPerRound = 0.03,                                 -- вес одного патрона, кг
    ammoPrefix = "Rifle<X>",                               -- ID патронов: IgstrelAmmoRifle<X><Type>
}

-- Мод ветки калибров (в IgstrelMods.LIST + ORDER):
IgstrelModCaliberTemplate = {
    id = "IgstrelModCaliberRifle<X>",
    nameKey = "IGUI_Igstrel_Mod_CaliberRifle<X>",
    descriptionKey = "IGUI_Igstrel_ModDesc_CaliberRifle<X>",
    itemType = "NizshiyIgstrel.IgstrelModCaliberRifle<X>",
    slotType = "mod",
    weight = 0.15,
    branch = "caliber",
    branchKey = "IGUI_Igstrel_Branch_Caliber",
    requiresAll = {},
    requiresAny = {},
    conflicts = {},                                        -- перечислите другие моды-калибры
    exclusiveGroup = "caliber",
    compatibleBodies = { "IgstrelBodyRifleDual" },         -- корпуса, поддерживающие калибр
    hotSwap = false,
    fieldTool = "screwdriver",
    modifiers = {},
    grants = {},
    caliberId = "Rifle<X>",
    stationPrice = 150,
}
