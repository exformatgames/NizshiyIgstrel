-- Nizshiy: Igstrel - shared configuration constants and platform definitions.
-- Values are working constants; balance numbers live in data/config.
-- State schema v2 (flexible body slots): docs/SLOT_SYSTEM_PLAN.md §2.

IgstrelConfig = IgstrelConfig or {}

IgstrelConfig.MOD_ID = "NizshiyIgstrel"
IgstrelConfig.VERSION = 2
IgstrelConfig.DEBUG = true

-- Energy is stored in integer hundredths of a unit (1 unit = 100).
IgstrelConfig.CENTI = 100
IgstrelConfig.BASE_SHOT_COST = 100          -- C = 1.0 unit
IgstrelConfig.BUILTIN_BATTERY_CAPACITY = 3000 -- 30 units, fixed for all weapons
IgstrelConfig.MIN_SHOT_COST = 10            -- C >= 0.1 unit

-- Base WeaponPart types of items in the inventory (attached slots are dynamic:
-- IgstrelMag1..N, IgstrelBattery1..M, IgstrelBody).
IgstrelConfig.PART_TYPE_MAG_INVENTORY = "IgstrelMag"
IgstrelConfig.PART_TYPE_BATTERY_INVENTORY = "IgstrelBattery"
IgstrelConfig.PART_TYPE_BODY = "IgstrelBody"

function IgstrelConfig.magSlotType(index)
    return "IgstrelMag" .. tostring(math.floor(tonumber(index) or 0))
end

function IgstrelConfig.batterySlotType(index)
    return "IgstrelBattery" .. tostring(math.floor(tonumber(index) or 0))
end

function IgstrelConfig.magSlotIndex(slotType)
    if type(slotType) == "number" then
        return math.floor(slotType)
    end
    if type(slotType) ~= "string" then
        return nil
    end
    local index = slotType:match("^IgstrelMag(%d+)$")
    if index then
        return tonumber(index)
    end
    if slotType == "IgstrelMag" then
        return 1
    end
    if slotType == "primary" then
        return 1
    end
    if slotType == "secondary" then
        return 2
    end
    return nil
end

function IgstrelConfig.batterySlotIndex(slotType)
    if type(slotType) == "number" then
        return math.floor(slotType)
    end
    if type(slotType) ~= "string" then
        return nil
    end
    local index = slotType:match("^IgstrelBattery(%d+)$")
    if index then
        return tonumber(index)
    end
    if slotType == "IgstrelBattery" then
        return 1
    end
    return nil
end

IgstrelConfig.PLATFORMS = {
    pistol = {
        id = "pistol",
        itemType = "NizshiyIgstrel.Igstrel",
        magazineSize = 5,
        twoHanded = false,
        fixedCaliber = "Pistol",
        defaultBody = "IgstrelBodyPistolStd",
        defaultCaliber = "Pistol",
    },
    rifle = {
        id = "rifle",
        itemType = "NizshiyIgstrel.IgstrelMk2",
        magazineSize = 3,
        twoHanded = true,
        fixedCaliber = nil,
        defaultBody = "IgstrelBodyRifleStd",
        defaultCaliber = "RifleA",
    },
}

IgstrelConfig.WEAPON_TO_PLATFORM = {
    ["NizshiyIgstrel.Igstrel"] = "pistol",
    ["NizshiyIgstrel.IgstrelMk2"] = "rifle",
}

-- Default capacities (centi-units) for battery items without modData.
IgstrelConfig.BATTERY_CAPACITIES = {
    ["NizshiyIgstrel.IgstrelBattery15"] = 1500,
    ["NizshiyIgstrel.IgstrelBattery30"] = 3000,
    ["NizshiyIgstrel.IgstrelBattery45"] = 4500,
}
IgstrelConfig.BATTERY_ITEM_BY_CAPACITY = {
    [1500] = "NizshiyIgstrel.IgstrelBattery15",
    [3000] = "NizshiyIgstrel.IgstrelBattery30",
    [4500] = "NizshiyIgstrel.IgstrelBattery45",
}
IgstrelConfig.DEFAULT_BATTERY_PART_TYPE = "IgstrelBattery"

-- Installation modes (MODIFICATIONS 3).
IgstrelConfig.FIELD_ACTION_TICKS = 25         -- field action duration (~1 second)
IgstrelConfig.ELECTRICAL_MODE_ENABLED = true  -- optional "workbench anywhere" feature
IgstrelConfig.ELECTRICAL_LEVEL_THRESHOLD = 5  -- Perks.Electricity level
-- Temporary until Mod-4 adds physical station objects: allows testing the
-- "station" mode from the UI while DEBUG is on.
IgstrelConfig.STATION_ACCESS_DEBUG = true

-- R-key magazine swap timed action (SLOT_SYSTEM_PLAN §12.4).
IgstrelConfig.MAG_SWAP_BASE_TICKS = 25
IgstrelConfig.MAG_SWAP_MIN_TICKS = 5

-- Battery hot-swap grant key (mods with grants.batteryHotSwap = true).
IgstrelConfig.BATTERY_HOTSWAP_GRANT = "batteryHotSwap"

-- Mod-4 stations: one separate station item based on the vending machine model
-- (Java tile objects cannot be subclassed from Lua; the vending machine sprite
-- is reused and the object is marked via IsoObject modData).
IgstrelConfig.STATION_ITEM_TYPE = "NizshiyIgstrel.IgstrelStation"
IgstrelConfig.STATION_SPRITE = "location_shop_accessories_01_19"
IgstrelConfig.STATION_MAX_DISTANCE = 3

function IgstrelConfig.log(message)
    print("[Igstrel] " .. tostring(message))
end

function IgstrelConfig.formatUnits(centi)
    local value = (tonumber(centi) or 0) / 100
    return string.format("%.1f", value)
end

return IgstrelConfig
