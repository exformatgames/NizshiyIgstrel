-- ШАБЛОН: новый мод или навесное (схема v2, гибкие слоты).
-- Моды и навесное — физические предметы: установка изымает предмет мода из
-- инвентаря, снятие/смена корпуса возвращает предмет в инвентарь.
-- 1) Добавьте ID мода в IgstrelMods.ORDER (в нужное место списка):
--      "IgstrelMod<Name>",
-- 2) Вставьте блок ниже в IgstrelMods.LIST (раскомментируйте/замените <...>).
-- Поля и их влияние описаны в docs/CONTENT_GUIDE.md §1.
-- Для мода-калибра добавьте строку caliberId = "<TargetC>" и compatibleBodies.

IgstrelModTemplate = {
    id = "IgstrelMod<Name>",
    nameKey = "IGUI_Igstrel_Mod_<Name>",
    descriptionKey = "IGUI_Igstrel_ModDesc_<Name>",
    itemType = "NizshiyIgstrel.IgstrelMod<Name>",   -- физический предмет (скрипт, иконка, ItemName)
    slotType = "mod",                                -- "mod" (универсальный) | "muzzle" | "scope" | "stock" | ...
    weight = 0.15,                                   -- вес (кг) в формуле веса оружия = Weight скрипта предмета
    branch = "<branch>",
    branchKey = "IGUI_Igstrel_Branch_<Branch>",      -- Emitter / Coil / Power / Stabilizer / Caliber / Muzzle / Scope / Stock
    requiresAll = {},                                -- { "IgstrelModOther" }
    requiresAny = {},                                -- { "IgstrelModA", "IgstrelModB" } — достаточно одного
    conflicts = {},                                  -- { "IgstrelModRival" }
    exclusiveGroup = nil,                            -- строка, например "emitter" (только один из группы)
    -- platforms = { "rifle" },                     -- nil = все платформы
    -- compatibleBodies = { "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" }, -- nil = все корпуса
    -- compatibleCalibers = { "RifleA" },           -- nil = все калибры
    hotSwap = false,                                 -- true = можно ставить/снимать в поле
    fieldTool = "screwdriver",                       -- "none" или "screwdriver" (для поля)
    -- Модификаторы параметров оружия (проценты со знаком, аддитивно; flat — плоские):
    modifiers = {
        -- damagePercent = 5,                       -- урон (Min/MaxDamage)
        -- recoilDelayPercent = -15,                -- задержка отдачи (темп)
        -- aimingTimePercent = -10,                 -- время прицеливания
        -- magSwapSpeedPercent = -10,               -- время смены магазина по R
        -- energyPercent = 20,                      -- стоимость выстрела C (energyFlat — в сотых)
        -- durabilityPercent = 10, wearPercent = -20,
        -- weightPercent = -5, weightFlat = 0.3,
        -- noisePercent = -10, rangePercent = 5,
        -- hitChancePercent = 5, spreadPercent = -10,
        -- critChancePercent = 5, critDamagePercent = 10, knockdownPercent = 10,
    },
    grants = {
        -- batteryHotSwap = true,                   -- разрешает замену АКБ в бою (IgstrelModBatteryHotSwap)
    },
    -- caliberId = "<TargetC>",                     -- для мода ветки калибров
    stationPrice = 0,                                -- цена установки на станции (0 = IgstrelEconomy.MOD_INSTALL_PRICE)
}
