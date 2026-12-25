-- Nizshiy: Igstrel - weapon stat resolver (flexible slots branch, step 2).
-- Base stats are read from the vanilla weapon script; body/mods provide
-- percent/flat modifiers (additive, signed); effective stats are applied to
-- the HandWeapon via Java setters. See docs/SLOT_SYSTEM_PLAN.md §3-§4.
--
-- Modifier keys (all optional, defaults 0):
--   damagePercent          -> MinDamage & MaxDamage
--   recoilDelayPercent     -> RecoilDelay
--   aimingTimePercent      -> AimingTime
--   magSwapSpeedPercent    -> time of magazine swap (R)
--   energyPercent/energyFlat -> shot cost C (used by IgstrelEnergy)
--   durabilityPercent      -> ConditionMax
--   wearPercent            -> ConditionLowerChance (1 in N chance)
--   weightPercent/weightFlat -> final weapon weight
--   noisePercent           -> SoundRadius, SoundVolume, SoundGain
--   rangePercent           -> MaxRange (and MinRange if present)
--   hitChancePercent       -> HitChance
--   spreadPercent          -> MinAngle (spread; lower is tighter)
--   critChancePercent      -> CriticalChance
--   critDamagePercent      -> CriticalDamageMultiplier
--   knockdownPercent       -> KnockdownMod, PushBackMod

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"

IgstrelStats = IgstrelStats or {}

-- Parameter registry: key -> { get = function(w), set = function(w, v), kind, min, max }
IgstrelStats.PARAMS = {
    minDamage = {
        get = function(w) return w:getMinDamage() end,
        set = function(w, v) w:setMinDamage(v) end,
        kind = "float", min = 0.01,
    },
    maxDamage = {
        get = function(w) return w:getMaxDamage() end,
        set = function(w, v) w:setMaxDamage(v) end,
        kind = "float", min = 0.01,
    },
    recoilDelay = {
        get = function(w) return w:getRecoilDelay() end,
        set = function(w, v) w:setRecoilDelay(v) end,
        kind = "int", min = 4,
    },
    aimingTime = {
        get = function(w) return w:getAimingTime() end,
        set = function(w, v) w:setAimingTime(v) end,
        kind = "int", min = 10,
    },
    conditionMax = {
        get = function(w) return w:getConditionMax() end,
        set = function(w, v) w:setConditionMax(v) end,
        kind = "int", min = 1,
    },
    conditionLowerChance = {
        get = function(w) return w:getConditionLowerChance() end,
        set = function(w, v) w:setConditionLowerChance(v) end,
        kind = "int", min = 1,
    },
    soundRadius = {
        get = function(w) return w:getSoundRadius() end,
        set = function(w, v) w:setSoundRadius(v) end,
        kind = "int", min = 0,
    },
    soundVolume = {
        get = function(w) return w:getSoundVolume() end,
        set = function(w, v) w:setSoundVolume(v) end,
        kind = "int", min = 0,
    },
    soundGain = {
        get = function(w) return w:getSoundGain() end,
        set = function(w, v) w:setSoundGain(v) end,
        kind = "float", min = 0.0,
    },
    maxRange = {
        get = function(w) return w:getMaxRange() end,
        set = function(w, v) w:setMaxRange(v) end,
        kind = "float", min = 1.0,
    },
    minRange = {
        get = function(w) return w:getMinRange() end,
        set = function(w, v) w:setMinRange(v) end,
        kind = "float", min = 0.0,
    },
    hitChance = {
        get = function(w) return w:getHitChance() end,
        set = function(w, v) w:setHitChance(v) end,
        kind = "int", min = 1, max = 100,
    },
    minAngle = {
        get = function(w) return w:getMinAngle() end,
        set = function(w, v) w:setMinAngle(v) end,
        kind = "float", min = 0.0, max = 1.0,
    },
    criticalChance = {
        get = function(w) return w:getCriticalChance() end,
        set = function(w, v) w:setCriticalChance(v) end,
        kind = "float", min = 0.0, max = 100.0,
    },
    critDmgMultiplier = {
        get = function(w) return w:getCriticalDamageMultiplier() end,
        set = function(w, v) w:setCriticalDamageMultiplier(v) end,
        kind = "float", min = 1.0,
    },
    knockdownMod = {
        get = function(w) return w:getKnockdownMod() end,
        set = function(w, v) w:setKnockdownMod(v) end,
        kind = "float", min = 0.0,
    },
    pushBackMod = {
        get = function(w) return w:getPushBackMod() end,
        set = function(w, v) w:setPushBackMod(v) end,
        kind = "float", min = 0.0,
    },

    weight = {
        get = function(w) return w:getWeight() end,
        set = function(w, v) w:setWeight(v) end,
        kind = "float", min = 0.1,
    },
}

local function round(value, kind)
    if kind == "int" then
        return math.floor(value + 0.5)
    end
    return math.floor(value * 1000 + 0.5) / 1000
end

local function clampValue(value, spec)
    if spec.min and value < spec.min then
        value = spec.min
    end
    if spec.max and value > spec.max then
        value = spec.max
    end
    return value
end

local function readParam(weapon, key)
    local spec = IgstrelStats.PARAMS[key]
    if not spec then
        return nil
    end
    local ok, value = pcall(spec.get, weapon)
    if ok and type(value) == "number" then
        return value
    end
    return nil
end

local function writeParam(weapon, key, value)
    local spec = IgstrelStats.PARAMS[key]
    if not spec then
        return
    end
    value = clampValue(round(value, spec.kind), spec)
    pcall(spec.set, weapon, value)
end

-- Build the effective modifier table for a mods table and optional extra modifiers
-- (body modifiers). Returns map key -> { percent = number, flat = number }.
function IgstrelStats.collectModifiers(mods, extraModifiers)
    local result = {}
    local function add(source)
        if type(source) ~= "table" then
            return
        end
        for key, value in pairs(source) do
            if type(value) == "number" then
                local entry = result[key]
                if not entry then
                    entry = { percent = 0, flat = 0 }
                    result[key] = entry
                end
                if key == "energyFlat" or key == "weightFlat" or key == "costModifierFlat" then
                    entry.flat = entry.flat + value
                else
                    entry.percent = entry.percent + value
                end
            end
        end
    end
    add(extraModifiers)
    if type(mods) == "table" then
        for modId, installed in pairs(mods) do
            if installed then
                local mod = IgstrelMods and IgstrelMods.LIST and IgstrelMods.LIST[modId] or nil
                if mod and type(mod.modifiers) == "table" then
                    add(mod.modifiers)
                end
            end
        end
    end
    return result
end

local function percentOf(mods, key)
    local entry = mods and mods[key]
    return entry and entry.percent or 0
end

local function flatOf(mods, key)
    local entry = mods and mods[key]
    return entry and entry.flat or 0
end

local function applyPercent(base, percent)
    if not base then
        return nil
    end
    return base * (1 + (percent or 0) / 100)
end

-- Weight formula (SLOT_SYSTEM_PLAN §1.6):
--   subtotal = baseWeight(weapon) + bodyWeight + modsWeight + magsWeight(+ammo) + batteriesWeight
--   final = subtotal * (1 + sum(weightPercent)/100) + sum(weightFlat)
-- parts: optional list of { weight = kg } (bodies/mods/mags/batteries) used for subtotal.
function IgstrelStats.computeWeight(weapon, state, parts)
    local baseWeight = 0
    if weapon then
        local ok, value = pcall(function()
            return weapon:getWeight()
        end)
        if ok and type(value) == "number" then
            baseWeight = value
        end
    end
    local subtotal = baseWeight
    if type(parts) == "table" then
        for _, part in ipairs(parts) do
            if part and type(part.weight) == "number" then
                subtotal = subtotal + part.weight
            end
        end
    end
    local mods = state and IgstrelStats.collectModifiers(state.mods, state.bodyModifiers) or {}
    local percent = percentOf(mods, "weightPercent")
    local flat = flatOf(mods, "weightFlat")
    local final = subtotal * (1 + percent / 100) + flat
    if final < 0.1 then
        final = 0.1
    end
    return math.floor(final * 100 + 0.5) / 100, subtotal, percent, flat
end

function IgstrelStats.getMagSwapSpeedPercent(state)
    local mods = state and IgstrelStats.collectModifiers(state.mods, state.bodyModifiers) or {}
    return percentOf(mods, "magSwapSpeedPercent")
end

-- Snapshot base values for all known params from a weapon (before any modifiers).
function IgstrelStats.readBase(weapon)
    local base = {}
    for key, _ in pairs(IgstrelStats.PARAMS) do
        base[key] = readParam(weapon, key)
    end
    return base
end

-- Compute effective values from a base snapshot and collected modifiers (no weapon needed).
function IgstrelStats.computeEffective(base, modifiers)
    local effective = {}
    local mods = modifiers or {}
    local function calc(baseKey, modKey)
        local b = base[baseKey]
        if b == nil then
            return nil
        end
        return applyPercent(b, percentOf(mods, modKey or baseKey)) + flatOf(mods, modKey or baseKey)
    end
    effective.minDamage = calc("minDamage", "damagePercent")
    effective.maxDamage = calc("maxDamage", "damagePercent")
    effective.recoilDelay = calc("recoilDelay", "recoilDelayPercent")
    effective.aimingTime = calc("aimingTime", "aimingTimePercent")
    effective.conditionMax = calc("conditionMax", "durabilityPercent")
    effective.conditionLowerChance = calc("conditionLowerChance", "wearPercent")
    effective.soundRadius = calc("soundRadius", "noisePercent")
    effective.soundVolume = calc("soundVolume", "noisePercent")
    effective.soundGain = calc("soundGain", "noisePercent")
    effective.maxRange = calc("maxRange", "rangePercent")
    effective.minRange = calc("minRange", "rangePercent")
    effective.hitChance = calc("hitChance", "hitChancePercent")
    effective.minAngle = calc("minAngle", "spreadPercent")
    effective.criticalChance = calc("criticalChance", "critChancePercent")
    effective.critDmgMultiplier = calc("critDmgMultiplier", "critDamagePercent")
    effective.knockdownMod = calc("knockdownMod", "knockdownPercent")
    effective.pushBackMod = calc("pushBackMod", "knockdownPercent")
    return effective
end

-- Apply computed effective values to the weapon (Condition is clamped to the new max,
-- current Condition value is not scaled - SLOT_SYSTEM_PLAN §3).
function IgstrelStats.applyEffective(weapon, effective)
    if not weapon or type(effective) ~= "table" then
        return
    end
    for key, param in pairs(IgstrelStats.PARAMS) do
        if key ~= "weight" and effective[key] ~= nil then
            writeParam(weapon, key, effective[key])
        end
    end
    -- clamp current condition if the new max is lower
    if effective.conditionMax ~= nil and type(weapon.getCondition) == "function" and type(weapon.setCondition) == "function" then
        local ok, current = pcall(function()
            return weapon:getCondition()
        end)
        if ok and type(current) == "number" then
            local maxSpec = IgstrelStats.PARAMS.conditionMax
            local newMax = clampValue(round(effective.conditionMax, maxSpec.kind), maxSpec)
            if current > newMax then
                pcall(function()
                    weapon:setCondition(newMax)
                end)
            end
        end
    end
end

-- Recompute and apply all stats for a weapon from its current state.
-- Returns effective table (may be partial if base is unavailable).
function IgstrelStats.apply(weapon, state, baseOverride)
    if not weapon or not state then
        return nil
    end
    local base = baseOverride
    if not base then
        if type(weapon.getModData) ~= "function" then
            return nil
        end
        local data = weapon:getModData()
        if type(data) ~= "table" then
            return nil
        end
        if type(data.IgstrelBaseStats) ~= "table" then
            data.IgstrelBaseStats = IgstrelStats.readBase(weapon)
        end
        base = data.IgstrelBaseStats
    end
    local modifiers = IgstrelStats.collectModifiers(state.mods, state.bodyModifiers)
    local effective = IgstrelStats.computeEffective(base, modifiers)
    IgstrelStats.applyEffective(weapon, effective)
    state.effectiveModifiers = modifiers
    state.baseStats = base
    return effective
end

-- Hidden weapon part used as a per-instance weight carrier: HandWeapon.getActualWeight()
-- = script weight + attached parts weight modifiers; setWeight on HandWeapon is ignored.
-- Re-apply on every sync/load (attachment weightModifier is not serialized by PZ).
IgstrelStats.WEIGHT_PART_TYPE = "IgstrelWeight"
IgstrelStats.WEIGHT_CARRIER_ITEM = "NizshiyIgstrel.IgstrelWeightCarrier"

function IgstrelStats.canAttachCarrier()
    return false
end

function IgstrelStats.canDetachCarrier()
    return false
end

function IgstrelStats.getWeightCarrier(weapon)
    if not weapon then
        return nil
    end
    local ok, part = pcall(function()
        return weapon:getWeaponPart(IgstrelStats.WEIGHT_PART_TYPE)
    end)
    if ok then
        return part
    end
    return nil
end

-- Set extra weapon weight in kg (final weight - script base weight).
-- Returns actual extra weight after the call (0 on failure).
-- Create the hidden carrier via a player inventory (then detach it into the weapon).
local function createCarrier(player)
    if not player then
        return nil
    end
    local inv = player:getInventory()
    if not inv then
        return nil
    end
    local item = inv:AddItem(IgstrelStats.WEIGHT_CARRIER_ITEM)
    if item then
        inv:Remove(item)
    end
    return item
end

function IgstrelStats.setWeaponExtraWeight(weapon, extra, player)
    if not weapon then
        return 0
    end
    extra = tonumber(extra) or 0
    if extra < 0 then
        extra = 0
    end
    local ok = pcall(function()
        local part = weapon:getWeaponPart(IgstrelStats.WEIGHT_PART_TYPE)
        if not part and extra > 0 then
            part = createCarrier(player)
            if part then
                weapon:setWeaponPart(part)
            end
        end
        if part then
            part:setWeightModifier(extra)
            -- keep the carrier out of attachmentList (tooltip/save iterate it) while it
            -- stays in the attachments map used by HandWeapon.getActualWeight()
            if type(weapon.getAllWeaponParts) == "function" then
                local list = weapon:getAllWeaponParts()
                if list then
                    while list:contains(part) do
                        list:remove(part)
                    end
                end
            end
        end
    end)
    if not ok then
        return 0
    end
    return extra
end

return IgstrelStats
