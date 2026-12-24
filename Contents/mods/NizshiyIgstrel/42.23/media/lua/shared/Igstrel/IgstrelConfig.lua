-- Nizshiy: Igstrel - shared configuration constants and platform definitions.
-- Values are working constants; balance numbers live in data/config.

IgstrelConfig = IgstrelConfig or {}

IgstrelConfig.MOD_ID = "NizshiyIgstrel"
IgstrelConfig.VERSION = 1
IgstrelConfig.DEBUG = true

-- Energy is stored in integer hundredths of a unit (1 unit = 100).
IgstrelConfig.CENTI = 100
IgstrelConfig.BASE_SHOT_COST = 100          -- C = 1.0 unit
IgstrelConfig.BUILTIN_BATTERY_CAPACITY = 3000 -- 30 units
IgstrelConfig.MIN_SHOT_COST = 10            -- C >= 0.1 unit

-- WeaponPart slots (WeaponPart.PartType).
IgstrelConfig.PART_TYPE_MAG = "IgstrelMag"
IgstrelConfig.PART_TYPE_MAG2 = "IgstrelMag2"
IgstrelConfig.PART_TYPE_BODY = "IgstrelBody"
IgstrelConfig.PART_TYPE_BATTERY = "IgstrelBattery"
IgstrelConfig.PART_TYPE_BATTERY2 = "IgstrelBattery2"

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

-- Extra battery holders (Mod-2). Each installed holder mod exposes one slot;
-- the physical battery item is read from the attached WeaponPart in that slot.
IgstrelConfig.BATTERY_SLOTS = {
    { modId = "IgstrelModBatteryHolder", slot = "IgstrelBattery" },
    { modId = "IgstrelModBatteryHolderII", slot = "IgstrelBattery2" },
}

-- Default capacities (centi-units) for battery items without modData.
IgstrelConfig.BATTERY_CAPACITIES = {
    ["NizshiyIgstrel.IgstrelBattery15"] = 1500,
    ["NizshiyIgstrel.IgstrelBattery30"] = 3000,
    ["NizshiyIgstrel.IgstrelBattery45"] = 4500,
}

function IgstrelConfig.log(message)
    print("[Igstrel] " .. tostring(message))
end

function IgstrelConfig.formatUnits(centi)
    local value = (tonumber(centi) or 0) / 100
    return string.format("%.1f", value)
end

return IgstrelConfig
