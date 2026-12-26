-- Nizshiy: Igstrel - calibers (Mod-1 data + Mod-3 RifleB/RifleC draft).
-- A caliber defines the round only: piercingN, weightPerRound, ammoPrefix and
-- its name key. Magazines are separate entities (IgstrelMagazineTypes.lua):
-- one caliber may have several magazines with different capacity/weight/icons.
-- How to add a new caliber / magazine / ammo items: docs/CONTENT_GUIDE.md.

IgstrelCalibers = IgstrelCalibers or {}

IgstrelCalibers.DEFAULT_PISTOL = "Pistol"
IgstrelCalibers.DEFAULT_RIFLE = "RifleA"

IgstrelCalibers.LIST = {
    Pistol = {
        id = "Pistol",
        nameKey = "IGUI_Igstrel_Caliber_Pistol",
        piercingN = 1,
        weightPerRound = 0.02,
        ammoPrefix = "Pistol",
    },
    RifleA = {
        id = "RifleA",
        nameKey = "IGUI_Igstrel_Caliber_RifleA",
        piercingN = 2,
        weightPerRound = 0.03,
        ammoPrefix = "RifleA",
    },
    RifleB = {
        id = "RifleB",
        nameKey = "IGUI_Igstrel_Caliber_RifleB",
        piercingN = 3,
        weightPerRound = 0.03,
        ammoPrefix = "RifleB",
    },
    RifleC = {
        id = "RifleC",
        nameKey = "IGUI_Igstrel_Caliber_RifleC",
        piercingN = 4,
        weightPerRound = 0.03,
        ammoPrefix = "RifleC",
    },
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

function IgstrelCalibers.ammoPrefix(caliberId)
    local caliber = IgstrelCalibers.LIST[caliberId]
    return caliber and caliber.ammoPrefix or nil
end

function IgstrelCalibers.getWeightPerRound(caliberId)
    local caliber = IgstrelCalibers.LIST[caliberId]
    return caliber and tonumber(caliber.weightPerRound) or 0
end

return IgstrelCalibers
