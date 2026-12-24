-- Nizshiy: Igstrel - calibers (M1/Mod-1 data skeleton).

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
}

IgstrelCalibers.MAG_TO_CALIBER = {
    ["NizshiyIgstrel.IgstrelMagPistol"] = "Pistol",
    ["NizshiyIgstrel.IgstrelMagRifleA"] = "RifleA",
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
