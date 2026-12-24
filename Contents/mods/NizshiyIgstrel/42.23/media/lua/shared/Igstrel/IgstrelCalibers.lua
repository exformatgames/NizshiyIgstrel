-- Nizshiy: Igstrel - calibers (Mod-1 data + Mod-3 RifleB/RifleC draft).
-- How to add a new caliber, magazine and ammo items: docs/CONTENT_GUIDE.md.

IgstrelCalibers = IgstrelCalibers or {}

IgstrelCalibers.DEFAULT_PISTOL = "Pistol"
IgstrelCalibers.DEFAULT_RIFLE = "RifleA"

IgstrelCalibers.LIST = {
    Pistol = {
        id = "Pistol",
        nameKey = "IGUI_Igstrel_Caliber_Pistol",
        piercingN = 1,
        magazineType = "NizshiyIgstrel.IgstrelMagPistol",
        capacity = 5,
        ammoPrefix = "Pistol",
    },
    RifleA = {
        id = "RifleA",
        nameKey = "IGUI_Igstrel_Caliber_RifleA",
        piercingN = 2,
        magazineType = "NizshiyIgstrel.IgstrelMagRifleA",
        capacity = 3,
        ammoPrefix = "RifleA",
    },
    RifleB = {
        id = "RifleB",
        nameKey = "IGUI_Igstrel_Caliber_RifleB",
        piercingN = 3,
        magazineType = "NizshiyIgstrel.IgstrelMagRifleB",
        capacity = 3,
        ammoPrefix = "RifleB",
    },
    RifleC = {
        id = "RifleC",
        nameKey = "IGUI_Igstrel_Caliber_RifleC",
        piercingN = 4,
        magazineType = "NizshiyIgstrel.IgstrelMagRifleC",
        capacity = 3,
        ammoPrefix = "RifleC",
    },
}

IgstrelCalibers.MAG_TO_CALIBER = {
    ["NizshiyIgstrel.IgstrelMagPistol"] = "Pistol",
    ["NizshiyIgstrel.IgstrelMagRifleA"] = "RifleA",
    ["NizshiyIgstrel.IgstrelMagRifleB"] = "RifleB",
    ["NizshiyIgstrel.IgstrelMagRifleC"] = "RifleC",
}

function IgstrelCalibers.get(caliberId)
    if not caliberId then
        return nil
    end
    return IgstrelCalibers.LIST[caliberId]
end

function IgstrelCalibers.isValid(caliberId)
    return caliberId ~= nil and IgstrelCalibers.LIST[caliberId] ~= nil
end

function IgstrelCalibers.forMagazine(itemType)
    if not itemType then
        return nil
    end
    return IgstrelCalibers.MAG_TO_CALIBER[itemType]
end

function IgstrelCalibers.ammoPrefix(caliberId)
    local caliber = IgstrelCalibers.LIST[caliberId]
    return caliber and caliber.ammoPrefix or nil
end

return IgstrelCalibers
