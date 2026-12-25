-- Nizshiy: Igstrel - weapon state schema v2 (flexible body slots).
-- Storage: weapon:getModData().Igstrel. Old v1 saves are not migrated: a v1
-- state is replaced with a fresh v2 state on first use.
-- Allowed value types: String, Double (any Lua number), Boolean, nested tables.
-- See docs/SLOT_SYSTEM_PLAN.md §2.1.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelMods"

IgstrelState = IgstrelState or {}

IgstrelState.CURRENT_VERSION = 2

local function log(message)
    IgstrelConfig.log(message)
end

local function isPosInt(value)
    if type(value) ~= "number" then
        return false
    end
    return value >= 0
end

local function toInt(value, default)
    local n = tonumber(value)
    if n == nil then
        return default or 0
    end
    return math.floor(n)
end

local function listContains(list, value)
    if type(list) ~= "table" then
        return false
    end
    for _, entry in ipairs(list) do
        if entry == value then
            return true
        end
    end
    return false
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

local function bodySupportsCaliber(body, caliberId)
    if not body or not IgstrelCalibers.isValid(caliberId) then
        return false
    end
    return type(body.calibers) == "table" and listContains(body.calibers, caliberId)
end

function IgstrelState.bodySupportsCaliber(body, caliberId)
    return bodySupportsCaliber(body, caliberId)
end

function IgstrelState.getMagSlotCount(state)
    local body = state and IgstrelBodies.get(state.bodyId) or nil
    local slots = body and IgstrelBodies.getSlots(body) or nil
    return (slots and toInt(slots.magazine, 0)) or 0
end

function IgstrelState.getBatterySlotCount(state)
    local body = state and IgstrelBodies.get(state.bodyId) or nil
    local slots = body and IgstrelBodies.getSlots(body) or nil
    return (slots and toInt(slots.battery, 0)) or 0
end

local function newState(platform)
    local defaultBodyId = platform.defaultBody
    local body = IgstrelBodies.get(defaultBodyId)
    local defaultCaliber = platform.defaultCaliber
    if body and type(body.calibers) == "table" and body.calibers[1] then
        defaultCaliber = body.calibers[1]
    end
    return {
        version = IgstrelState.CURRENT_VERSION,
        platform = platform.id,
        bodyId = defaultBodyId,
        caliberId = defaultCaliber,
        mods = {},
        magazineSelection = "slot",
        activeMagSlot = 1,
        cycleNextSlot = 1,
        fireMode = "Single",
        builtInBattery = {
            capacity = IgstrelConfig.BUILTIN_BATTERY_CAPACITY,
            charge = IgstrelConfig.BUILTIN_BATTERY_CAPACITY,
        },
    }
end

-- Keep only valid installed mods for platform/body; enforce slot counts.
local function sanitizeMods(data, platform, body, changed)
    if type(data.mods) ~= "table" then
        data.mods = {}
        changed = true
    end
    local slots = IgstrelBodies.getSlots(body)
    local usedByType = {}

    -- Deterministic order from IgstrelMods.ORDER plus any unknown keys.
    local ordered = {}
    for _, modId in ipairs(IgstrelMods.ORDER or {}) do
        if data.mods[modId] then
            table.insert(ordered, modId)
        end
    end
    for modId, flag in pairs(data.mods) do
        if flag and not IgstrelMods.LIST[modId] then
            data.mods[modId] = nil
            changed = true
        end
    end
    for _, modId in ipairs(IgstrelMods.ORDER or {}) do
        local installed = data.mods[modId]
        if installed then
            local mod = IgstrelMods.LIST[modId]
            local keep = mod ~= nil and installed == true
            if keep then
                if type(mod.platforms) == "table" and not listContains(mod.platforms, platform.id) then
                    keep = false
                end
                if type(mod.compatibleBodies) == "table" and not listContains(mod.compatibleBodies, data.bodyId) then
                    keep = false
                end
                if mod.caliberId and not bodySupportsCaliber(body, mod.caliberId) then
                    keep = false
                end
                local slotType = IgstrelMods.getSlotType(mod)
                local limit = toInt(slots[slotType], 0)
                if limit <= 0 then
                    keep = false
                end
                if keep then
                    local used = usedByType[slotType] or 0
                    if used >= limit then
                        keep = false
                    else
                        usedByType[slotType] = used + 1
                    end
                end
            end
            if not keep then
                data.mods[modId] = nil
                changed = true
            end
        end
    end
    -- Caliber branch mods define the current caliber.
    for _, modId in ipairs(IgstrelMods.ORDER or {}) do
        if data.mods[modId] then
            local mod = IgstrelMods.LIST[modId]
            if mod and mod.caliberId and bodySupportsCaliber(body, mod.caliberId) then
                if data.caliberId ~= mod.caliberId then
                    data.caliberId = mod.caliberId
                    changed = true
                end
                break
            end
        end
    end
    -- Caliber compatibility after the caliber is final.
    for _, modId in ipairs(IgstrelMods.ORDER or {}) do
        if data.mods[modId] then
            local mod = IgstrelMods.LIST[modId]
            if mod and type(mod.compatibleCalibers) == "table"
                and not listContains(mod.compatibleCalibers, data.caliberId) then
                data.mods[modId] = nil
                changed = true
            end
        end
    end
    return changed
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

    local caliberId = data.caliberId
    if not bodySupportsCaliber(body, caliberId) then
        local bodyCalibers = (body and body.calibers) or {}
        caliberId = bodyCalibers[1] or platform.defaultCaliber
    end
    if data.caliberId ~= caliberId then
        data.caliberId = caliberId
        changed = true
    end

    if type(data.mods) ~= "table" then
        data.mods = {}
        changed = true
    end
    changed = sanitizeMods(data, platform, body, changed)

    local rules = IgstrelBodies.getRules(body)
    local modes = rules.fireModes or { "Single" }
    if not listContains(modes, data.fireMode) then
        data.fireMode = "Single"
        changed = true
    end

    local magCount = math.max(1, IgstrelState.getMagSlotCount(data))
    if data.magazineSelection ~= "slot" and data.magazineSelection ~= "alternate" then
        data.magazineSelection = "slot"
        changed = true
    end
    local activeMagSlot = toInt(data.activeMagSlot, 1)
    if activeMagSlot < 1 then
        activeMagSlot = 1
    end
    if activeMagSlot > magCount then
        activeMagSlot = magCount
    end
    if data.activeMagSlot ~= activeMagSlot then
        data.activeMagSlot = activeMagSlot
        changed = true
    end
    local cycleNextSlot = toInt(data.cycleNextSlot, 1)
    if cycleNextSlot < 1 then
        cycleNextSlot = 1
    end
    if cycleNextSlot > magCount then
        cycleNextSlot = magCount
    end
    if data.cycleNextSlot ~= cycleNextSlot then
        data.cycleNextSlot = cycleNextSlot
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

    return changed
end

-- No migrations: v1 test saves are intentionally not carried over.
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
        if version ~= nil and version > IgstrelState.CURRENT_VERSION then
            if IgstrelConfig.DEBUG then
                log("state version " .. tostring(version)
                    .. " is newer than supported " .. tostring(IgstrelState.CURRENT_VERSION)
                    .. "; keeping state unchanged")
            end
            return data
        end
        if version ~= IgstrelState.CURRENT_VERSION then
            -- Old test state (v1) is discarded per SLOT_SYSTEM_PLAN §1.5.
            data = newState(platform)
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
