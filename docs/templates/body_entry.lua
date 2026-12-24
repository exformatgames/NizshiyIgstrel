-- ШАБЛОН: новый корпус.
-- 1) Вставьте запись в IgstrelBodies.LIST (ключ = id).
-- 2) igstrel_items.txt: item IgstrelBody<Name> (base:weaponpart, PartType = IgstrelBody,
--    MountOn = нужный ствол / стволы через ';').
-- 3) ItemName.json (RU/EN): "NizshiyIgstrel.IgstrelBody<Name>".
-- 4) IG_UI.json (RU/EN): IGUI_Igstrel_Body_<Name>.
-- 5) По желанию: IgstrelEconomy.CATALOG (цена), NizshiyIgstrel_Distributions.lua (лут),
--    debug-список корпусов в IgstrelClient.lua (addMagazineMenu, поиск по IgstrelBodyRifleDual).
-- Реальные ограничения модов задаются у самих модов (compatibleBodies / platforms / compatibleCalibers);
-- поле branches — описательное.

IgstrelBodyTemplate = {
    id = "IgstrelBody<Name>",
    nameKey = "IGUI_Igstrel_Body_<Name>",
    itemType = "NizshiyIgstrel.IgstrelBody<Name>",
    platform = "rifle",                                 -- "pistol" или "rifle" (или id своей платформы)
    calibers = { "RifleA", "RifleB" },                  -- какие калибры поддерживает корпус
    dualMagazine = false,                               -- true = открывает второй слот магазина (IgstrelMag2)
    allowRemoveLoadedMag = false,                       -- true = можно снимать непустой магазин при двух установленных
    branches = { "emitter", "coil", "power", "stabilizer", "caliber" },
}
