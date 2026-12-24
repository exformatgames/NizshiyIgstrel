-- ШАБЛОН: новый мод.
-- 1) Добавьте ID мода в IgstrelMods.ORDER (в нужное место списка):
--      "IgstrelMod<Name>",
-- 2) Вставьте блок ниже в IgstrelMods.LIST (раскомментируйте/замените <...>).
-- Поля и их влияние описаны в docs/CONTENT_GUIDE.md §1.
-- Для мода-калибра добавьте строку caliberId = "<TargetC>" и compatibleBodies.

IgstrelModTemplate = {
    id = "IgstrelMod<Name>",
    nameKey = "IGUI_Igstrel_Mod_<Name>",
    descriptionKey = "IGUI_Igstrel_ModDesc_<Name>",
    itemType = "NizshiyIgstrel.IgstrelMod<Name>",   -- предмет для каталога/лута (в дереве ставится без расхода предмета)
    branch = "<branch>",
    branchKey = "IGUI_Igstrel_Branch_<Branch>",      -- Emitter / Coil / Power / Stabilizer / Caliber
    requiresAll = {},                                -- { "IgstrelModOther" }
    requiresAny = {},                                -- { "IgstrelModA", "IgstrelModB" } — достаточно одного
    conflicts = {},                                  -- { "IgstrelModRival" }
    exclusiveGroup = nil,                            -- строка, например "emitter" (только один из группы)
    -- platforms = { "rifle" },                     -- nil = все платформы
    -- compatibleBodies = { "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" }, -- nil = все корпуса
    -- compatibleCalibers = { "RifleA" },           -- nil = все калибры
    hotSwap = false,                                 -- true = можно ставить/снимать в поле
    fieldTool = "screwdriver",                       -- "none" или "screwdriver" (для поля)
    costModifierPercent = 0,                         -- +20 = C +20%, -10 = C -10% (аддитивно)
    -- costModifierFlat = 0,                        -- добавка к C в сотых (100 = 1.0 ед.)
    -- batterySlot = "IgstrelBattery",              -- для держателя АКБ (слот из IgstrelConfig.BATTERY_SLOTS)
    -- batterySlots = 1,
    -- allowBatterySwapInCombat = true,             -- для мода быстрой замены АКБ
    -- caliberId = "<TargetC>",                     -- для мода ветки калибров
    stationPrice = 20,                               -- цена установки на станции (0 = MOD_INSTALL_PRICE)
}
