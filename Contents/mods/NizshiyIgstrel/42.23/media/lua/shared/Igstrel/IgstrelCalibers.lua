-- Nizshiy: Igstrel - calibers (Mod-1 data + Mod-3 RifleB/RifleC draft).
-- Capacity belongs to the magazine item (see IgstrelCalibers.MAG_CAPACITY);
-- ammo weight per round is a caliber/ammo data value (SLOT_SYSTEM_PLAN §2.4).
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
        weightPerRound = 0.02,
        ammoPrefix = "Pistol",
    },
    RifleA = {
        id = "RifleA",
        nameKey = "IGUI_Igstrel_Caliber_RifleA",
        piercingN = 2,
        magazineType = "NizshiyIgstrel.IgstrelMagRifleA",
        weightPerRound = 0.03,
        ammoPrefix = "RifleA",
    },
    RifleB = {
        id = "RifleB",
        nameKey = "IGUI_Igstrel_Caliber_RifleB",
        piercingN = 3,
        magazineType = "NizshiyIgstrel.IgstrelMagRifleB",
        weightPerRound = 0.03,
        ammoPrefix = "RifleB",
    },
    RifleC = {
        id = "RifleC",
        nameKey = "IGUI_Igstrel_Caliber_RifleC",
        piercingN = 4,
        magazineType = "NizshiyIgstrel.IgstrelMagRifleC",
        weightPerRound = 0.03,
        ammoPrefix = "RifleC",
    },
}

IgstrelCalibers.MAG_TO_CALIBER = {
    ["NizshiyIgstrel.IgstrelMagPistol"] = "Pistol",
    ["NizshiyIgstrel.IgstrelMagRifleA"] = "RifleA",
    ["NizshiyIgstrel.IgstrelMagRifleB"] = "RifleB",
    ["NizshiyIgstrel.IgstrelMagRifleC"] = "RifleC",
}

-- Default magazine capacity (rounds) and base weight (kg) per magazine item.
IgstrelCalibers.MAG_CAPACITY = {
    ["NizshiyIgstrel.IgstrelMagPistol"] = 5,
    ["NizshiyIgstrel.IgstrelMagRifleA"] = 3,
    ["NizshiyIgstrel.IgstrelMagRifleB"] = 3,
    ["NizshiyIgstrel.IgstrelMagRifleC"] = 3,
}

IgstrelCalibers.MAG_BASE_WEIGHT = {
    ["NizshiyIgstrel.IgstrelMagPistol"] = 0.3,
    ["NizshiyIgstrel.IgstrelMagRifleA"] = 0.4,
    ["NizshiyIgstrel.IgstrelMagRifleB"] = 0.4,
    ["NizshiyIgstrel.IgstrelMagRifleC"] = 0.4,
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

function IgstrelCalibers.getWeightPerRound(caliberId)
    local caliber = IgstrelCalibers.LIST[caliberId]
    return caliber and tonumber(caliber.weightPerRound) or 0
end

return IgstrelCalibers
