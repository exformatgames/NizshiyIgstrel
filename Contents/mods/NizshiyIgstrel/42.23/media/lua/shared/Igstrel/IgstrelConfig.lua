-- Nizshiy: Igstrel - shared configuration constants and platform definitions.
-- M1 skeleton: values are working constants; balance numbers stay in config/data.

IgstrelConfig = IgstrelConfig or {}

IgstrelConfig.MOD_ID = "NizshiyIgstrel"
IgstrelConfig.VERSION = 1

-- Energy is stored in integer hundredths of a unit (1 unit = 100).
IgstrelConfig.CENTI = 100
IgstrelConfig.BASE_SHOT_COST = 100          -- C = 1.0 unit
IgstrelConfig.BUILTIN_BATTERY_CAPACITY = 3000 -- 30 units
IgstrelConfig.MIN_SHOT_COST = 10            -- C >= 0.1 unit

IgstrelConfig.PLATFORMS = {
    pistol = {
        id = "pistol",
        itemType = "NizshiyIgstrel.Igstrel",
        magazineSize = 5,
        twoHanded = false,
        fixedCaliber = "Pistol",
    },
    rifle = {
        id = "rifle",
        itemType = "NizshiyIgstrel.IgstrelMk2",
        magazineSize = 3,
        twoHanded = true,
        fixedCaliber = nil,
    },
}

return IgstrelConfig
