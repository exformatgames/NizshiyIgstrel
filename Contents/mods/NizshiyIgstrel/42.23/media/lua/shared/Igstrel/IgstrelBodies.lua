-- Nizshiy: Igstrel - bodies (flexible slots, schema v2).
-- A body defines slots, rules, its own modifiers and weight (kg) used by the
-- weapon weight formula. Calibers list is the body compatibility branch.
-- How to add a new body (entry, script, icon, translations, catalog/loot):
-- docs/CONTENT_GUIDE.md.

IgstrelBodies = IgstrelBodies or {}

IgstrelBodies.LIST = {
    IgstrelBodyPistolStd = {
        id = "IgstrelBodyPistolStd",
        nameKey = "IGUI_Igstrel_Body_PistolStd",
        itemType = "NizshiyIgstrel.IgstrelBodyPistolStd",
        platform = "pistol",
        calibers = { "Pistol" },
        slots = {
            magazine = 1,
            battery = 0,
            mod = 2,
            muzzle = 1,
            scope = 1,
            stock = 0,
        },
        rules = {
            allowLoadedMagSwap = false,
            batteryHotSwap = false,
            fireModes = { "Single" },
        },
        modifiers = {
            aimingTimePercent = -5,
            energyPercent = -10,
        },
        weight = 0.5,
        branches = { "emitter", "coil", "power", "stabilizer" },
    },
    IgstrelBodyPistolDual = {
        id = "IgstrelBodyPistolDual",
        nameKey = "IGUI_Igstrel_Body_PistolDual",
        itemType = "NizshiyIgstrel.IgstrelBodyPistolDual",
        platform = "pistol",
        calibers = { "Pistol" },
        slots = {
            magazine = 2,
            battery = 1,
            mod = 3,
            muzzle = 1,
            scope = 1,
            stock = 0,
        },
        rules = {
            allowLoadedMagSwap = true,
            batteryHotSwap = false,
            fireModes = { "Single" },
        },
        modifiers = {
            weightPercent = -5,
            magSwapSpeedPercent = -10,
        },
        weight = 0.7,
        branches = { "emitter", "coil", "power", "stabilizer" },
    },
    IgstrelBodyRifleStd = {
        id = "IgstrelBodyRifleStd",
        nameKey = "IGUI_Igstrel_Body_RifleStd",
        itemType = "NizshiyIgstrel.IgstrelBodyRifleStd",
        platform = "rifle",
        calibers = { "RifleA", "RifleB" },
        slots = {
            magazine = 1,
            battery = 1,
            mod = 3,
            muzzle = 1,
            scope = 1,
            stock = 1,
        },
        rules = {
            allowLoadedMagSwap = false,
            batteryHotSwap = false,
            fireModes = { "Single" },
        },
        modifiers = {
            recoilDelayPercent = -5,
            aimingTimePercent = 5,
            rangePercent = 5,
        },
        weight = 0.8,
        branches = { "emitter", "coil", "power", "stabilizer", "caliber" },
    },
    IgstrelBodyRifleDual = {
        id = "IgstrelBodyRifleDual",
        nameKey = "IGUI_Igstrel_Body_RifleDual",
        itemType = "NizshiyIgstrel.IgstrelBodyRifleDual",
        platform = "rifle",
        calibers = { "RifleA", "RifleB", "RifleC" },
        slots = {
            magazine = 2,
            battery = 2,
            mod = 4,
            muzzle = 1,
            scope = 1,
            stock = 1,
        },
        rules = {
            allowLoadedMagSwap = true,
            batteryHotSwap = true,
            fireModes = { "Single", "Auto" },
        },
        modifiers = {
            damagePercent = 5,
            weightPercent = 10,
            magSwapSpeedPercent = 10,
            energyPercent = 5,
        },
        weight = 1.2,
        branches = { "emitter", "coil", "power", "stabilizer", "caliber" },
    },
}

-- Default slot limits for bodies with missing slot keys.
IgstrelBodies.DEFAULT_SLOTS = {
    magazine = 0,
    battery = 0,
    mod = 0,
}

function IgstrelBodies.get(bodyId)
    if not bodyId then
        return nil
    end
    return IgstrelBodies.LIST[bodyId]
end

-- Numeric slot limits of a body (missing keys default to 0; magazine >= 0).
function IgstrelBodies.getSlots(body)
    local slots = {}
    for slotType, _ in pairs(IgstrelBodies.DEFAULT_SLOTS) do
        slots[slotType] = 0
    end
    if body and type(body.slots) == "table" then
        for slotType, value in pairs(body.slots) do
            local n = tonumber(value)
            if n and n > 0 then
                slots[slotType] = math.floor(n)
            else
                slots[slotType] = 0
            end
        end
    end
    return slots
end

local function listContainsMode(modes, mode)
    for _, value in ipairs(modes) do
        if value == mode then
            return true
        end
    end
    return false
end

-- Rules of a body with safe defaults.
function IgstrelBodies.getRules(body)
    local rules = {
        allowLoadedMagSwap = false,
        batteryHotSwap = false,
        fireModes = { "Single" },
    }
    if body and type(body.rules) == "table" then
        if body.rules.allowLoadedMagSwap ~= nil then
            rules.allowLoadedMagSwap = body.rules.allowLoadedMagSwap == true
        end
        if body.rules.batteryHotSwap ~= nil then
            rules.batteryHotSwap = body.rules.batteryHotSwap == true
        end
        if type(body.rules.fireModes) == "table" and #body.rules.fireModes > 0 then
            local modes = {}
            for _, mode in ipairs(body.rules.fireModes) do
                if (mode == "Single" or mode == "Auto") and not listContainsMode(modes, mode) then
                    table.insert(modes, mode)
                end
            end
            if #modes > 0 then
                if not listContainsMode(modes, "Single") then
                    table.insert(modes, 1, "Single")
                end
                rules.fireModes = modes
            end
        end
    end
    return rules
end

return IgstrelBodies
