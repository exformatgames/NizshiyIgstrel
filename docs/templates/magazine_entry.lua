-- ШАБЛОН: новый магазин (в т.ч. второй магазин того же калибра).
-- Магазин — отдельная сущность (IgstrelMagazineTypes); калибр задаёт только патрон.
-- Шаги:
-- 1) Добавьте ID в IgstrelMagazineTypes.ORDER и запись в IgstrelMagazineTypes.LIST:
--      "IgstrelMag<Name>",
-- 2) igstrel_items.txt: item IgstrelMag<Name> (base:weaponpart, PartType = IgstrelMag,
--    Weight = baseWeight, Icon = IgstrelMag<Name>, MountOn = нужный ствол).
-- 3) Иконка: common/media/textures/Item_IgstrelMag<Name>.png (32x32 ARGB), можно
--    сгенерировать: tools/make_mag_icon.ps1 -Name IgstrelMag<Name> -Color '#RRGGBB' -Capacity <N> [-Style ext]
--    или временно использовать Icon = IgstrelMag (общая иконка).
-- 4) ItemName.json (RU/EN): "NizshiyIgstrel.IgstrelMag<Name>": "Магазин игстрела (<калибр>, <N>)".
-- 5) По желанию: IgstrelEconomy.CATALOG (цена), NizshiyIgstrel_Distributions.lua (лут).

IgstrelMagTemplate = {
    id = "IgstrelMag<Name>",
    itemType = "NizshiyIgstrel.IgstrelMag<Name>",
    caliberId = "Pistol",       -- калибр из IgstrelCalibers.LIST, к которому подходит магазин
    capacity = 8,               -- патронов (целое > 0)
    baseWeight = 0.45,          -- кг без патронов (число > 0; совпадает с Weight скрипта)
}

-- Скрипт предмета для igstrel_items.txt:
-- item IgstrelMag<Name>
-- {
--     DisplayName = Igstrel Magazine (<Name text>),
--     DisplayCategory = WeaponPart,
--     ItemType = base:weaponpart,
--     Weight = 0.45,
--     Icon = IgstrelMag<Name>,
--     MetalValue = 6.0,
--     PartType = IgstrelMag,
--     MountOn = NizshiyIgstrel.Igstrel,
--     Tags = base:hasmetal;base:pistolmagazine,
-- }
-- Для винтовки: MountOn = NizshiyIgstrel.IgstrelMk2, тег base:riflemagazine.
-- Вес с патронами считается автоматически: baseWeight + ammo * weightPerRound калибра.
