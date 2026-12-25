-- ШАБЛОН: новый калибр + магазин + патроны + (опционально) мод-калибр.
-- Шаги:
-- 1) IgstrelCalibers.LIST: добавьте блок ниже (weightPerRound — вес одного патрона, кг);
--    в MAG_TO_CALIBER добавьте строку
--      ["NizshiyIgstrel.IgstrelMagRifle<X>"] = "Rifle<X>",
--    в MAG_CAPACITY и MAG_BASE_WEIGHT добавьте ёмкость (патронов) и базовый вес (кг) магазина,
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
    weightPerRound = 0.03,                                 -- вес одного патрона, кг
    ammoPrefix = "Rifle<X>",                               -- ID патронов: IgstrelAmmoRifle<X><Type>
}

-- Строки для IgstrelCalibers:
--     ["NizshiyIgstrel.IgstrelMagRifle<X>"] = "Rifle<X>",   -- MAG_TO_CALIBER
--     ["NizshiyIgstrel.IgstrelMagRifle<X>"] = 3,            -- MAG_CAPACITY (патронов)
--     ["NizshiyIgstrel.IgstrelMagRifle<X>"] = 0.4,          -- MAG_BASE_WEIGHT (кг)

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
