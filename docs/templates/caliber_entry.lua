-- ШАБЛОН: новый калибр + магазин + патроны + (опционально) мод-калибр.
-- Шаги:
-- 1) IgstrelCalibers.LIST: добавьте блок ниже; в MAG_TO_CALIBER добавьте строку
--      ["NizshiyIgstrel.IgstrelMagRifle<X>"] = "Rifle<X>",
-- 2) IgstrelBodies.LIST: добавьте "Rifle<X>" в calibers нужного корпуса (например, IgstrelBodyRifleDual),
-- 3) igstrel_items.txt: магазин + 4 патрона (см. docs/templates/item_scripts.txt),
-- 4) ItemName.json (RU/EN): магазин и 4 патрона; IG_UI.json: IGUI_Igstrel_Caliber_Rifle<X>,
-- 5) для переключения калибра модом — запись мода-калибра (см. ниже и mod_entry.lua),
-- 6) по желанию — IgstrelEconomy.CATALOG и NizshiyIgstrel_Distributions.lua.

IgstrelCaliberTemplate = {
    id = "Rifle<X>",
    nameKey = "IGUI_Igstrel_Caliber_Rifle<X>",
    piercingN = 5,                                         -- черновой параметр пробития
    magazineType = "NizshiyIgstrel.IgstrelMagRifle<X>",
    capacity = 3,                                          -- ёмкость магазина этого калибра
    ammoPrefix = "Rifle<X>",                               -- ID патронов: IgstrelAmmoRifle<X><Type>
}

-- Строка для IgstrelCalibers.MAG_TO_CALIBER:
--     ["NizshiyIgstrel.IgstrelMagRifle<X>"] = "Rifle<X>",

-- Мод ветки калибров (в IgstrelMods.LIST + ORDER):
IgstrelModCaliberTemplate = {
    id = "IgstrelModCaliberRifle<X>",
    nameKey = "IGUI_Igstrel_Mod_CaliberRifle<X>",
    descriptionKey = "IGUI_Igstrel_ModDesc_CaliberRifle<X>",
    itemType = "NizshiyIgstrel.IgstrelModCaliberRifle<X>",
    branch = "caliber",
    branchKey = "IGUI_Igstrel_Branch_Caliber",
    requiresAll = {},
    requiresAny = {},
    conflicts = {},                                        -- перечислите другие моды-калибры
    exclusiveGroup = "caliber",
    compatibleBodies = { "IgstrelBodyRifleDual" },         -- корпуса, поддерживающие калибр
    hotSwap = false,
    fieldTool = "screwdriver",
    costModifierPercent = 0,
    caliberId = "Rifle<X>",
    stationPrice = 150,
}
