-- Nizshiy: Igstrel - magazine definitions (separate from calibers, schema v2).
-- A magazine is its own data entity: item type, compatible caliber, capacity
-- (rounds) and base weight (kg, without rounds). A caliber may have any number
-- of magazines with different capacity/weight/icon/price. Calibers only define
-- the round (piercingN, weightPerRound, ammoPrefix).
-- How to add a magazine: docs/CONTENT_GUIDE.md §2, docs/templates/magazine_entry.lua.
--
-- Fields:
--   id         unique id (also key in LIST)
--   itemType   full item type "NizshiyIgstrel.<Id>" (script in igstrel_items.txt)
--   caliberId  caliber id from IgstrelCalibers.LIST
--   capacity   rounds (positive integer)
--   baseWeight kg without rounds (positive number)

IgstrelMagazineTypes = IgstrelMagazineTypes or {}

IgstrelMagazineTypes.ORDER = {
    "IgstrelMagPistol",
    "IgstrelMagPistolExt",
    "IgstrelMagRifleA",
    "IgstrelMagRifleAExt",
    "IgstrelMagRifleB",
    "IgstrelMagRifleC",
}

IgstrelMagazineTypes.LIST = {
    IgstrelMagPistol = {
        id = "IgstrelMagPistol",
        itemType = "NizshiyIgstrel.IgstrelMagPistol",
        caliberId = "Pistol",
        capacity = 5,
        baseWeight = 0.3,
    },
    -- Demo magazine of the same caliber with higher capacity/weight (draft balance).
    IgstrelMagPistolExt = {
        id = "IgstrelMagPistolExt",
        itemType = "NizshiyIgstrel.IgstrelMagPistolExt",
        caliberId = "Pistol",
        capacity = 8,
        baseWeight = 0.45,
    },
    IgstrelMagRifleA = {
        id = "IgstrelMagRifleA",
        itemType = "NizshiyIgstrel.IgstrelMagRifleA",
        caliberId = "RifleA",
        capacity = 3,
        baseWeight = 0.4,
    },
    -- Demo magazine of the same caliber with higher capacity/weight (draft balance).
    IgstrelMagRifleAExt = {
        id = "IgstrelMagRifleAExt",
        itemType = "NizshiyIgstrel.IgstrelMagRifleAExt",
        caliberId = "RifleA",
        capacity = 5,
        baseWeight = 0.5,
    },
    IgstrelMagRifleB = {
        id = "IgstrelMagRifleB",
        itemType = "NizshiyIgstrel.IgstrelMagRifleB",
        caliberId = "RifleB",
        capacity = 3,
        baseWeight = 0.4,
    },
    IgstrelMagRifleC = {
        id = "IgstrelMagRifleC",
        itemType = "NizshiyIgstrel.IgstrelMagRifleC",
        caliberId = "RifleC",
        capacity = 3,
        baseWeight = 0.4,
    },
}

function IgstrelMagazineTypes.get(id)
    if not id then
        return nil
    end
    return IgstrelMagazineTypes.LIST[id]
end

function IgstrelMagazineTypes.getByItemType(fullType)
    if type(fullType) ~= "string" or fullType == "" then
        return nil
    end
    for _, magId in ipairs(IgstrelMagazineTypes.ORDER) do
        local def = IgstrelMagazineTypes.LIST[magId]
        if def and def.itemType == fullType then
            return def
        end
    end
    return nil
end

function IgstrelMagazineTypes.list()
    local result = {}
    for _, magId in ipairs(IgstrelMagazineTypes.ORDER) do
        local def = IgstrelMagazineTypes.LIST[magId]
        if def then
            table.insert(result, def)
        end
    end
    return result
end

function IgstrelMagazineTypes.listByCaliber(caliberId)
    local result = {}
    if not caliberId then
        return result
    end
    for _, def in ipairs(IgstrelMagazineTypes.list()) do
        if def.caliberId == caliberId then
            table.insert(result, def)
        end
    end
    return result
end

function IgstrelMagazineTypes.orderIndex(id)
    for index, magId in ipairs(IgstrelMagazineTypes.ORDER) do
        if magId == id then
            return index
        end
    end
    return nil
end

return IgstrelMagazineTypes
