-- Nizshiy: Igstrel - calibers (Mod-1 data + Mod-3 RifleB/RifleC draft).
-- A caliber defines the round only: piercingN, weightPerRound, ammoPrefix and
-- its name key. Magazines are separate entities (IgstrelMagazineTypes.lua):
-- one caliber may have several magazines with different capacity/weight/icons.
-- How to add a new caliber / magazine / ammo items: docs/CONTENT_GUIDE.md.

IgstrelCalibers = IgstrelCalibers or {}

IgstrelCalibers.DEFAULT_PISTOL = "Pistol"
IgstrelCalibers.DEFAULT_RIFLE = "RifleA"

-- Each caliber also has its own custom PZ AmmoType (vanilla "ammo type"):
--   nizshiyigstrel:bullets_<ammoPrefix in snake_case>
-- It represents the caliber as a whole; concrete round types (Simple/Explosive/
-- Incendiary/ArmorPiercing) stay in IgstrelAmmo. The AmmoType is registered in
-- 42.23/media/registries.lua and has a physicsHitReaction with the same id in
-- 42.23/media/scripts/igstrel_physics.txt.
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

-- "bullets_<snake_case>" part of the AmmoType id for a caliber/ammoPrefix:
-- "RifleA" -> "bullets_rifle_a".
function IgstrelCalibers.ammoTypePath(caliberId)
    local prefix = IgstrelCalibers.ammoPrefix(caliberId) or caliberId
    if type(prefix) ~= "string" or prefix == "" then
        return nil
    end
    local snake = prefix:gsub("(%l)(%u)", "%1_%2"):lower()
    return "bullets_" .. snake
end

-- Full custom AmmoType id of a caliber: "nizshiyigstrel:bullets_<snake>".
function IgstrelCalibers.getAmmoTypeId(caliberId)
    local path = IgstrelCalibers.ammoTypePath(caliberId)
    if not path then
        return nil
    end
    return "nizshiyigstrel:" .. path
end

return IgstrelCalibers
