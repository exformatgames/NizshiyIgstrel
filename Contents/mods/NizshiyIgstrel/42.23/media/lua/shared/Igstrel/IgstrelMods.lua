-- Nizshiy: Igstrel - mods and attachments data (schema v2).
-- All installed mods/attachments live in state.mods[modId] = true. Every entry
-- has a slot type: "mod" (universal) or a typed body slot (muzzle/scope/stock).
-- Mods and attachments are physical items: installing consumes the item from
-- the inventory, removing/body swap returns a new item to the inventory.
-- How to add a new mod/attachment: docs/CONTENT_GUIDE.md.
--
-- Fields:
--   id, nameKey, descriptionKey, branch/branchKey, slotType ("mod" by default)
--   requiresAll, requiresAny, conflicts, exclusiveGroup
--   platforms / compatibleBodies / compatibleCalibers (nil = all)
--   hotSwap (install/remove in the field), fieldTool ("none" | "screwdriver")
--   modifiers = { damagePercent = 5, energyPercent = 20, ... } (signed, additive)
--   weight (kg, data weight used by the weapon formula, matches the item script)
--   grants = { batteryHotSwap = true }
--   stationPrice (0 = use IgstrelEconomy.MOD_INSTALL_PRICE), caliberId

IgstrelMods = IgstrelMods or {}

IgstrelMods.ORDER = {
    "IgstrelModEmitterTuned",
    "IgstrelModEmitterEco",
    "IgstrelModEmitterAP",
    "IgstrelModCoilEfficient",
    "IgstrelModCoilOverdrive",
    "IgstrelModBatteryHotSwap",
    "IgstrelModCaliberRifleB",
    "IgstrelModCaliberRifleC",
    "IgstrelModStabilizer",
    "IgstrelModMuzzle",
    "IgstrelModScope",
    "IgstrelModStock",
}

IgstrelMods.LIST = {
    IgstrelModEmitterTuned = {
        id = "IgstrelModEmitterTuned",
        nameKey = "IGUI_Igstrel_Mod_EmitterTuned",
        descriptionKey = "IGUI_Igstrel_ModDesc_EmitterTuned",
        itemType = "NizshiyIgstrel.IgstrelModEmitterTuned",
        weight = 0.1,
        slotType = "mod",
        branch = "emitter",
        branchKey = "IGUI_Igstrel_Branch_Emitter",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModEmitterEco" },
        exclusiveGroup = "emitter",
        hotSwap = true,
        fieldTool = "none",
        modifiers = { energyPercent = 20 },
        grants = {},
        stationPrice = 0,
    },
    IgstrelModEmitterEco = {
        id = "IgstrelModEmitterEco",
        nameKey = "IGUI_Igstrel_Mod_EmitterEco",
        descriptionKey = "IGUI_Igstrel_ModDesc_EmitterEco",
        itemType = "NizshiyIgstrel.IgstrelModEmitterEco",
        weight = 0.1,
        slotType = "mod",
        branch = "emitter",
        branchKey = "IGUI_Igstrel_Branch_Emitter",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModEmitterTuned" },
        exclusiveGroup = "emitter",
        hotSwap = true,
        fieldTool = "screwdriver",
        modifiers = { energyPercent = -15 },
        grants = {},
        stationPrice = 0,
    },
    IgstrelModEmitterAP = {
        id = "IgstrelModEmitterAP",
        nameKey = "IGUI_Igstrel_Mod_EmitterAP",
        descriptionKey = "IGUI_Igstrel_ModDesc_EmitterAP",
        itemType = "NizshiyIgstrel.IgstrelModEmitterAP",
        weight = 0.15,
        slotType = "mod",
        branch = "emitter",
        branchKey = "IGUI_Igstrel_Branch_Emitter",
        requiresAll = { "IgstrelModEmitterTuned" },
        requiresAny = {},
        conflicts = { "IgstrelModEmitterEco" },
        compatibleBodies = { "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" },
        hotSwap = false,
        fieldTool = "screwdriver",
        modifiers = { energyPercent = 25 },
        grants = {},
        stationPrice = 0,
    },
    IgstrelModCoilEfficient = {
        id = "IgstrelModCoilEfficient",
        nameKey = "IGUI_Igstrel_Mod_CoilEfficient",
        descriptionKey = "IGUI_Igstrel_ModDesc_CoilEfficient",
        itemType = "NizshiyIgstrel.IgstrelModCoilEfficient",
        weight = 0.15,
        slotType = "mod",
        branch = "coil",
        branchKey = "IGUI_Igstrel_Branch_Coil",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModCoilOverdrive" },
        exclusiveGroup = "coil",
        hotSwap = true,
        fieldTool = "screwdriver",
        modifiers = { energyPercent = -10 },
        grants = {},
        stationPrice = 0,
    },
    IgstrelModCoilOverdrive = {
        id = "IgstrelModCoilOverdrive",
        nameKey = "IGUI_Igstrel_Mod_CoilOverdrive",
        descriptionKey = "IGUI_Igstrel_ModDesc_CoilOverdrive",
        itemType = "NizshiyIgstrel.IgstrelModCoilOverdrive",
        weight = 0.2,
        slotType = "mod",
        branch = "coil",
        branchKey = "IGUI_Igstrel_Branch_Coil",
        requiresAll = { "IgstrelModEmitterTuned" },
        requiresAny = {},
        conflicts = { "IgstrelModCoilEfficient" },
        exclusiveGroup = "coil",
        hotSwap = false,
        fieldTool = "screwdriver",
        modifiers = { energyPercent = 40 },
        grants = {},
        stationPrice = 0,
    },
    IgstrelModBatteryHotSwap = {
        id = "IgstrelModBatteryHotSwap",
        nameKey = "IGUI_Igstrel_Mod_BatteryHotSwap",
        descriptionKey = "IGUI_Igstrel_ModDesc_BatteryHotSwap",
        itemType = "NizshiyIgstrel.IgstrelModBatteryHotSwap",
        weight = 0.1,
        slotType = "mod",
        branch = "power",
        branchKey = "IGUI_Igstrel_Branch_Power",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        exclusiveGroup = "batteryHotSwap",
        hotSwap = false,
        fieldTool = "screwdriver",
        modifiers = {},
        grants = { batteryHotSwap = true },
        stationPrice = 0,
    },
    IgstrelModCaliberRifleB = {
        id = "IgstrelModCaliberRifleB",
        nameKey = "IGUI_Igstrel_Mod_CaliberRifleB",
        descriptionKey = "IGUI_Igstrel_ModDesc_CaliberRifleB",
        itemType = "NizshiyIgstrel.IgstrelModCaliberRifleB",
        weight = 0.15,
        slotType = "mod",
        branch = "caliber",
        branchKey = "IGUI_Igstrel_Branch_Caliber",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModCaliberRifleC" },
        exclusiveGroup = "caliber",
        compatibleBodies = { "IgstrelBodyRifleStd", "IgstrelBodyRifleDual" },
        hotSwap = false,
        fieldTool = "screwdriver",
        modifiers = {},
        grants = {},
        caliberId = "RifleB",
        stationPrice = 0,
    },
    IgstrelModCaliberRifleC = {
        id = "IgstrelModCaliberRifleC",
        nameKey = "IGUI_Igstrel_Mod_CaliberRifleC",
        descriptionKey = "IGUI_Igstrel_ModDesc_CaliberRifleC",
        itemType = "NizshiyIgstrel.IgstrelModCaliberRifleC",
        weight = 0.15,
        slotType = "mod",
        branch = "caliber",
        branchKey = "IGUI_Igstrel_Branch_Caliber",
        requiresAll = {},
        requiresAny = {},
        conflicts = { "IgstrelModCaliberRifleB" },
        exclusiveGroup = "caliber",
        compatibleBodies = { "IgstrelBodyRifleDual" },
        hotSwap = false,
        fieldTool = "screwdriver",
        modifiers = {},
        grants = {},
        caliberId = "RifleC",
        stationPrice = 0,
    },
    IgstrelModStabilizer = {
        id = "IgstrelModStabilizer",
        nameKey = "IGUI_Igstrel_Mod_Stabilizer",
        descriptionKey = "IGUI_Igstrel_ModDesc_Stabilizer",
        itemType = "NizshiyIgstrel.IgstrelModStabilizer",
        weight = 0.2,
        slotType = "mod",
        branch = "stabilizer",
        branchKey = "IGUI_Igstrel_Branch_Stabilizer",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        exclusiveGroup = "stabilizer",
        hotSwap = true,
        fieldTool = "screwdriver",
        modifiers = {},
        grants = {},
        stationPrice = 0,
    },
    -- Test attachments (one per typed slot): draft balance.
    IgstrelModMuzzle = {
        id = "IgstrelModMuzzle",
        nameKey = "IGUI_Igstrel_Mod_Muzzle",
        descriptionKey = "IGUI_Igstrel_ModDesc_Muzzle",
        itemType = "NizshiyIgstrel.IgstrelModMuzzle",
        weight = 0.15,
        slotType = "muzzle",
        branch = "muzzle",
        branchKey = "IGUI_Igstrel_Branch_Muzzle",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        hotSwap = true,
        fieldTool = "none",
        modifiers = { damagePercent = 5 },
        grants = {},
        stationPrice = 0,
    },
    IgstrelModScope = {
        id = "IgstrelModScope",
        nameKey = "IGUI_Igstrel_Mod_Scope",
        descriptionKey = "IGUI_Igstrel_ModDesc_Scope",
        itemType = "NizshiyIgstrel.IgstrelModScope",
        weight = 0.2,
        slotType = "scope",
        branch = "scope",
        branchKey = "IGUI_Igstrel_Branch_Scope",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        hotSwap = true,
        fieldTool = "none",
        modifiers = { aimingTimePercent = -10 },
        grants = {},
        stationPrice = 0,
    },
    IgstrelModStock = {
        id = "IgstrelModStock",
        nameKey = "IGUI_Igstrel_Mod_Stock",
        descriptionKey = "IGUI_Igstrel_ModDesc_Stock",
        itemType = "NizshiyIgstrel.IgstrelModStock",
        weight = 0.3,
        slotType = "stock",
        branch = "stock",
        branchKey = "IGUI_Igstrel_Branch_Stock",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        hotSwap = true,
        fieldTool = "none",
        modifiers = { recoilDelayPercent = -15 },
        grants = {},
        stationPrice = 0,
    },
}

function IgstrelMods.get(modId)
    if not modId then
        return nil
    end
    return IgstrelMods.LIST[modId]
end

function IgstrelMods.getSlotType(mod)
    if type(mod) == "string" then
        mod = IgstrelMods.LIST[mod]
    end
    if mod and type(mod.slotType) == "string" and mod.slotType ~= "" then
        return mod.slotType
    end
    return "mod"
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

function IgstrelMods.listBySlotType(slotType)
    local result = {}
    for _, mod in ipairs(IgstrelMods.list()) do
        if IgstrelMods.getSlotType(mod) == slotType then
            table.insert(result, mod)
        end
    end
    return result
end

-- True when the mod grants battery hot-swap (grants.batteryHotSwap = true).
function IgstrelMods.grantsBatteryHotSwap(mod)
    if type(mod) == "string" then
        mod = IgstrelMods.LIST[mod]
    end
    return mod ~= nil and type(mod.grants) == "table" and mod.grants.batteryHotSwap == true
end

return IgstrelMods
