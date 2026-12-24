-- Nizshiy: Igstrel - weapon state v1 (Mod-1).
-- Storage: weapon:getModData().Igstrel (see MODIFICATIONS 2 "Состояние v1").
-- Allowed value types: String, Double (any Lua number), Boolean, nested tables.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelMods"

IgstrelState = IgstrelState or {}

IgstrelState.CURRENT_VERSION = 1

local function log(message)
    IgstrelConfig.log(message)
end

local function isPosInt(value)
    if type(value) ~= "number" then
        return false
    end
    return value >= 0
end

function IgstrelState.getPlatformByType(fullType)
    if not fullType then
        return nil
    end
    local platformId = IgstrelConfig.WEAPON_TO_PLATFORM[fullType]
    if not platformId then
        return nil
    end
    return IgstrelConfig.PLATFORMS[platformId]
end

function IgstrelState.getPlatform(weapon)
    if not weapon or type(weapon.getFullType) ~= "function" then
        return nil
    end
    local ok, fullType = pcall(function()
        return weapon:getFullType()
    end)
    if not ok or fullType == nil then
        return nil
    end
    return IgstrelState.getPlatformByType(fullType)
end

function IgstrelState.isWeapon(item)
    return IgstrelState.getPlatform(item) ~= nil
end

local function newState(platform)
    local defaultCaliber = platform.defaultCaliber
    local defaultBody = IgstrelBodies.get(platform.defaultBody)
    if defaultBody and defaultBody.calibers and defaultBody.calibers[1] then
        defaultCaliber = defaultBody.calibers[1]
    end
    return {
        version = IgstrelState.CURRENT_VERSION,
        platform = platform.id,
        bodyId = platform.defaultBody,
        caliberId = defaultCaliber,
        mods = {},
        dualMode = "first",
        dualNext = "primary",
        builtInBattery = {
            capacity = IgstrelConfig.BUILTIN_BATTERY_CAPACITY,
            charge = IgstrelConfig.BUILTIN_BATTERY_CAPACITY,
        },
        modBatteries = {},
    }
end

-- Fill missing/invalid fields in place. Returns true when something changed.
local function fillDefaults(data, platform)
    local changed = false

    if data.platform ~= platform.id then
        data.platform = platform.id
        changed = true
    end

    local body = IgstrelBodies.get(data.bodyId)
    if not body or body.platform ~= platform.id then
        data.bodyId = platform.defaultBody
        changed = true
        body = IgstrelBodies.get(data.bodyId)
    end

    local bodyCalibers = (body and body.calibers) or {}
    local function bodySupportsCaliber(id)
        if not IgstrelCalibers.isValid(id) then
            return false
        end
        for _, supported in ipairs(bodyCalibers) do
            if supported == id then
                return true
            end
        end
        return false
    end

    local caliberId = data.caliberId
    if platform.fixedCaliber then
        caliberId = platform.fixedCaliber
    end
    if not bodySupportsCaliber(caliberId) then
        caliberId = platform.defaultCaliber
        if bodyCalibers[1] then
            caliberId = bodyCalibers[1]
        end
    end
    if data.caliberId ~= caliberId then
        data.caliberId = caliberId
        changed = true
    end

    if type(data.mods) ~= "table" then
        data.mods = {}
        changed = true
    end

    -- Caliber branch mods define the current caliber; drop them if the body
    -- does not support that caliber.
    for modId, installed in pairs(data.mods) do
        if installed then
            local mod = IgstrelMods and IgstrelMods.LIST and IgstrelMods.LIST[modId] or nil
            if mod and mod.caliberId then
                if bodySupportsCaliber(mod.caliberId) then
                    if data.caliberId ~= mod.caliberId then
                        data.caliberId = mod.caliberId
                        changed = true
                    end
                else
                    data.mods[modId] = nil
                    changed = true
                end
            end
        end
    end

    local validDualMode = false
    for _, mode in ipairs({ "first", "second", "alternate" }) do
        if data.dualMode == mode then
            validDualMode = true
            break
        end
    end
    if not validDualMode then
        data.dualMode = "first"
        changed = true
    end
    if not (body and body.dualMagazine) and data.dualMode ~= "first" then
        data.dualMode = "first"
        changed = true
    end
    if data.dualNext ~= "primary" and data.dualNext ~= "secondary" then
        data.dualNext = "primary"
        changed = true
    end
    if data.dualMode ~= "alternate" and data.dualNext ~= "primary" then
        data.dualNext = "primary"
        changed = true
    end

    local battery = data.builtInBattery
    local capacity = IgstrelConfig.BUILTIN_BATTERY_CAPACITY
    if type(battery) ~= "table" then
        data.builtInBattery = { capacity = capacity, charge = capacity }
        changed = true
    else
        if battery.capacity ~= capacity then
            battery.capacity = capacity
            changed = true
        end
        local charge = battery.charge
        if not isPosInt(charge) then
            charge = capacity
            changed = true
        end
        charge = math.floor(charge)
        if charge > capacity then
            charge = capacity
            changed = true
        end
        if battery.charge ~= charge then
            battery.charge = charge
            changed = true
        end
    end

    if type(data.modBatteries) ~= "table" then
        data.modBatteries = {}
        changed = true
    end

    return changed
end

-- Migrations are sequential functions IgstrelState.migrate_<from>_<to>(data).
-- No migrations exist yet (schema v1 is the first version).

function IgstrelState.normalize(weapon)
    local platform = IgstrelState.getPlatform(weapon)
    if not platform then
        return nil
    end
    local modData = weapon:getModData()
    if not modData then
        return nil
    end

    local data = modData.Igstrel
    local changed = false

    if type(data) ~= "table" then
        data = newState(platform)
        changed = true
    else
        local version = tonumber(data.version)
        if version == nil then
            version = 1
            data.version = 1
            changed = true
        end
        if version > IgstrelState.CURRENT_VERSION then
            if IgstrelConfig.DEBUG then
                log("state version " .. tostring(version)
                    .. " is newer than supported " .. tostring(IgstrelState.CURRENT_VERSION)
                    .. "; keeping state unchanged")
            end
            return data
        end
        while version < IgstrelState.CURRENT_VERSION do
            local migration = IgstrelState["migrate_" .. tostring(version) .. "_" .. tostring(version + 1)]
            if type(migration) == "function" then
                migration(data)
            end
            version = version + 1
            data.version = version
            changed = true
        end
        if fillDefaults(data, platform) then
            changed = true
        end
    end

    if changed then
        modData.Igstrel = data
    end
    return data
end

function IgstrelState.get(weapon)
    if not weapon or type(weapon.getModData) ~= "function" then
        return nil
    end
    local modData = weapon:getModData()
    if not modData then
        return nil
    end
    local data = modData.Igstrel
    if type(data) ~= "table" then
        return nil
    end
    return data
end

function IgstrelState.getBuiltInCharge(weapon)
    local state = IgstrelState.normalize(weapon)
    if not state or type(state.builtInBattery) ~= "table" then
        return 0
    end
    return tonumber(state.builtInBattery.charge) or 0
end

return IgstrelState
