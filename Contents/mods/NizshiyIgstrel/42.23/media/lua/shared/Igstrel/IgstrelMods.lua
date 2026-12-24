-- Nizshiy: Igstrel - mod tree data (Mod-2; draft catalog from MODIFICATIONS 4.3).
-- How to add a new mod (script, icon, translations, prices, loot): docs/CONTENT_GUIDE.md.
-- Fields:
--   id, nameKey, descriptionKey, branch, branchKey
--   requiresAll, requiresAny, conflicts, exclusiveGroup
--   platforms / compatibleBodies / compatibleCalibers (nil = all)
--   hotSwap (can install/remove in the field), fieldTool ("none" | "screwdriver")
--   costModifierPercent, costModifierFlat (shot cost C modifiers)
--   batterySlot (slot provided by a battery holder mod)
--   allowBatterySwapInCombat (allows battery swap in combat)
--   stationPrice (placeholder, economy is Mod-4)

IgstrelMods = IgstrelMods or {}

IgstrelMods.ORDER = {
    "IgstrelModEmitterTuned",
    "IgstrelModEmitterEco",
    "IgstrelModEmitterAP",
    "IgstrelModCoilEfficient",
    "IgstrelModCoilOverdrive",
    "IgstrelModBatteryHolder",
    "IgstrelModBatteryHolderII",
    "IgstrelModBatteryHotSwap",
    "IgstrelModCaliberRifleB",
    "IgstrelModCaliberRifleC",
    "IgstrelModStabilizer",
}

IgstrelMods.LIST = {
    IgstrelModEmitterTuned = {
        id = "IgstrelModEmitterTuned",
        nameKey = "IGUI_Igstrel_Mod_EmitterTuned",
        descriptionKey = "IGUI_Igstrel_ModDesc_EmitterTuned",
        itemType = "NizshiyIgstrel.IgstrelModEmitterTuned",
        branch = "emitter",
        branchKey = "IGUI_Igstrel_Branch_Emitter",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModEmitterEco" },
        exclusiveGroup = "emitter",
        hotSwap = true,
        fieldTool = "none",
        costModifierPercent = 20,
        stationPrice = 0,
    },
    IgstrelModEmitterEco = {
        id = "IgstrelModEmitterEco",
        nameKey = "IGUI_Igstrel_Mod_EmitterEco",
        descriptionKey = "IGUI_Igstrel_ModDesc_EmitterEco",
        itemType = "NizshiyIgstrel.IgstrelModEmitterEco",
        branch = "emitter",
        branchKey = "IGUI_Igstrel_Branch_Emitter",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModEmitterTuned" },
        exclusiveGroup = "emitter",
        hotSwap = true,
        fieldTool = "screwdriver",
        costModifierPercent = -15,
        stationPrice = 0,
    },
    IgstrelModEmitterAP = {
        id = "IgstrelModEmitterAP",
        nameKey = "IGUI_Igstrel_Mod_EmitterAP",
        descriptionKey = "IGUI_Igstrel_ModDesc_EmitterAP",
        itemType = "NizshiyIgstrel.IgstrelModEmitterAP",
        branch = "emitter",
        branchKey = "IGUI_Igstrel_Branch_Emitter",
        requiresAll = { "IgstrelModEmitterTuned" },
        requiresAny = {},
        conflicts = { "IgstrelModEmitterEco" },
        compatibleBodies = { "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" },
        hotSwap = false,
        fieldTool = "screwdriver",
        costModifierPercent = 25,
        stationPrice = 0,
    },
    IgstrelModCoilEfficient = {
        id = "IgstrelModCoilEfficient",
        nameKey = "IGUI_Igstrel_Mod_CoilEfficient",
        descriptionKey = "IGUI_Igstrel_ModDesc_CoilEfficient",
        itemType = "NizshiyIgstrel.IgstrelModCoilEfficient",
        branch = "coil",
        branchKey = "IGUI_Igstrel_Branch_Coil",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModCoilOverdrive" },
        exclusiveGroup = "coil",
        hotSwap = true,
        fieldTool = "screwdriver",
        costModifierPercent = -10,
        stationPrice = 0,
    },
    IgstrelModCoilOverdrive = {
        id = "IgstrelModCoilOverdrive",
        nameKey = "IGUI_Igstrel_Mod_CoilOverdrive",
        descriptionKey = "IGUI_Igstrel_ModDesc_CoilOverdrive",
        itemType = "NizshiyIgstrel.IgstrelModCoilOverdrive",
        branch = "coil",
        branchKey = "IGUI_Igstrel_Branch_Coil",
        requiresAll = { "IgstrelModEmitterTuned", "IgstrelModBatteryHolder" },
        requiresAny = {},
        conflicts = { "IgstrelModCoilEfficient" },
        exclusiveGroup = "coil",
        hotSwap = false,
        fieldTool = "screwdriver",
        costModifierPercent = 40,
        stationPrice = 0,
    },
    IgstrelModBatteryHolder = {
        id = "IgstrelModBatteryHolder",
        nameKey = "IGUI_Igstrel_Mod_BatteryHolder",
        descriptionKey = "IGUI_Igstrel_ModDesc_BatteryHolder",
        itemType = "NizshiyIgstrel.IgstrelModBatteryHolder",
        branch = "power",
        branchKey = "IGUI_Igstrel_Branch_Power",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        exclusiveGroup = "batteryHolder1",
        hotSwap = true,
        fieldTool = "screwdriver",
        costModifierPercent = 0,
        batterySlots = 1,
        batterySlot = "IgstrelBattery",
        stationPrice = 0,
    },
    IgstrelModBatteryHolderII = {
        id = "IgstrelModBatteryHolderII",
        nameKey = "IGUI_Igstrel_Mod_BatteryHolderII",
        descriptionKey = "IGUI_Igstrel_ModDesc_BatteryHolderII",
        itemType = "NizshiyIgstrel.IgstrelModBatteryHolderII",
        branch = "power",
        branchKey = "IGUI_Igstrel_Branch_Power",
        requiresAll = { "IgstrelModBatteryHolder" },
        requiresAny = {},
        conflicts = {},
        exclusiveGroup = "batteryHolder2",
        hotSwap = false,
        fieldTool = "screwdriver",
        costModifierPercent = 0,
        batterySlots = 1,
        batterySlot = "IgstrelBattery2",
        stationPrice = 0,
    },
    IgstrelModBatteryHotSwap = {
        id = "IgstrelModBatteryHotSwap",
        nameKey = "IGUI_Igstrel_Mod_BatteryHotSwap",
        descriptionKey = "IGUI_Igstrel_ModDesc_BatteryHotSwap",
        itemType = "NizshiyIgstrel.IgstrelModBatteryHotSwap",
        branch = "power",
        branchKey = "IGUI_Igstrel_Branch_Power",
        requiresAll = { "IgstrelModBatteryHolder" },
        requiresAny = {},
        conflicts = {},
        exclusiveGroup = "batteryHotSwap",
        hotSwap = false,
        fieldTool = "screwdriver",
        costModifierPercent = 0,
        allowBatterySwapInCombat = true,
        stationPrice = 0,
    },
    IgstrelModCaliberRifleB = {
        id = "IgstrelModCaliberRifleB",
        nameKey = "IGUI_Igstrel_Mod_CaliberRifleB",
        descriptionKey = "IGUI_Igstrel_ModDesc_CaliberRifleB",
        itemType = "NizshiyIgstrel.IgstrelModCaliberRifleB",
        branch = "caliber",
        branchKey = "IGUI_Igstrel_Branch_Caliber",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModCaliberRifleC" },
        exclusiveGroup = "caliber",
        compatibleBodies = { "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" },
        hotSwap = false,
        fieldTool = "screwdriver",
        costModifierPercent = 0,
        caliberId = "RifleB",
        stationPrice = 0,
    },
    IgstrelModCaliberRifleC = {
        id = "IgstrelModCaliberRifleC",
        nameKey = "IGUI_Igstrel_Mod_CaliberRifleC",
        descriptionKey = "IGUI_Igstrel_ModDesc_CaliberRifleC",
        itemType = "NizshiyIgstrel.IgstrelModCaliberRifleC",
        branch = "caliber",
        branchKey = "IGUI_Igstrel_Branch_Caliber",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModCaliberRifleB" },
        exclusiveGroup = "caliber",
        compatibleBodies = { "IgstrelBodyRifleDual" },
        hotSwap = false,
        fieldTool = "screwdriver",
        costModifierPercent = 0,
        caliberId = "RifleC",
        stationPrice = 0,
    },
    IgstrelModStabilizer = {
        id = "IgstrelModStabilizer",
        nameKey = "IGUI_Igstrel_Mod_Stabilizer",
        descriptionKey = "IGUI_Igstrel_ModDesc_Stabilizer",
        itemType = "NizshiyIgstrel.IgstrelModStabilizer",
        branch = "stabilizer",
        branchKey = "IGUI_Igstrel_Branch_Stabilizer",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModStabilizerHeavy" },
        exclusiveGroup = "stabilizer",
        hotSwap = true,
        fieldTool = "screwdriver",
        costModifierPercent = 0,
        stationPrice = 0,
    },
}

function IgstrelMods.get(modId)
    if not modId then
        return nil
    end
    return IgstrelMods.LIST[modId]
end

function IgstrelMods.list()
    local result = {}
    for _, modId in ipairs(IgstrelMods.ORDER) do
        local mod = IgstrelMods.LIST[modId]
        if mod then
            table.insert(result, mod)
        end
    end
    return result
end

function IgstrelMods.listByBranch(branch)
    local result = {}
    for _, mod in ipairs(IgstrelMods.list()) do
        if mod.branch == branch then
            table.insert(result, mod)
        end
    end
    return result
end

return IgstrelMods
