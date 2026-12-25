-- ШАБЛОН: новый корпус (схема v2, гибкие слоты).
-- 1) Вставьте запись в IgstrelBodies.LIST (ключ = id).
-- 2) igstrel_items.txt: item IgstrelBody<Name> (base:weaponpart, PartType = IgstrelBody,
--    MountOn = нужный ствол / стволы через ';').
-- 3) ItemName.json (RU/EN): "NizshiyIgstrel.IgstrelBody<Name>".
-- 4) IG_UI.json (RU/EN): IGUI_Igstrel_Body_<Name>.
-- 5) По желанию: IgstrelEconomy.CATALOG (цена), NizshiyIgstrel_Distributions.lua (лут).
-- Реальные ограничения модов задаются у самих модов (compatibleBodies / platforms / compatibleCalibers);
-- поле branches — описательное.

IgstrelBodyTemplate = {
    id = "IgstrelBody<Name>",
    nameKey = "IGUI_Igstrel_Body_<Name>",
    itemType = "NizshiyIgstrel.IgstrelBody<Name>",
    platform = "rifle",                                 -- "pistol" или "rifle" (или id своей платформы)
    calibers = { "RifleA", "RifleB" },                  -- какие калибры поддерживает корпус
    slots = {                                           -- числа слотов (0 = слота нет)
        magazine = 2,                                   -- IgstrelMag1..N
        battery = 2,                                    -- IgstrelBattery1..M
        mod = 4,                                        -- общий лимит универсальных модов (slotType = "mod")
        muzzle = 1,                                     -- типизированные слоты навесного (0 = нет)
        scope = 1,
        stock = 1,
        -- grip = 1, bipod = 1, ...                    -- новые типы добавляются здесь же
    },
    rules = {
        allowLoadedMagSwap = false,                     -- true = можно снимать/менять непустой магазин
        batteryHotSwap = false,                         -- true = замена АКБ в бою без мода
        fireModes = { "Single" },                       -- { "Single" } или { "Single", "Auto" }
    },
    modifiers = {                                       -- те же ключи, что у модов (проценты со знаком)
        damagePercent = 5,
        weightPercent = -10,
        energyPercent = -5,
        durabilityPercent = 10,
        recoilDelayPercent = 0,
        aimingTimePercent = 0,
        magSwapSpeedPercent = -10,
        noisePercent = 0,
        rangePercent = 5,
    },
    weight = 0.8,                                       -- вес корпуса (кг) для формулы веса оружия (из данных)
    branches = { "emitter", "coil", "power", "stabilizer", "caliber" },
}
