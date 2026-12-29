-- Nizshiy: Igstrel - weapon stat/weight resolver (flexible slots, schema v2).
-- Base stats are captured once from the vanilla weapon script and stored in
-- weapon:getModData().IgstrelBaseStats; body + installed mods provide additive
-- percent/flat modifiers. Effective stats are applied to the HandWeapon via
-- Java setters. Final weight is applied through the hidden weight carrier part
-- (HandWeapon.setWeight is ignored by PZ). See docs/SLOT_SYSTEM_PLAN.md §3-§4.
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
--   rangePercent           -> MaxRange, MinRange
--   hitChancePercent       -> HitChance
--   spreadPercent          -> MinAngle (spread; lower is tighter)
--   critChancePercent      -> CriticalChance
--   critDamagePercent      -> CriticalDamageMultiplier
--   knockdownPercent       -> KnockdownMod, PushBackMod

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelMods"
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

-- Declarative modifier keys accepted from bodies and mods.
IgstrelStats.MODIFIER_KEYS = {
    damagePercent = true,
    recoilDelayPercent = true,
    aimingTimePercent = true,
    magSwapSpeedPercent = true,
    energyPercent = true,
    energyFlat = true,
    durabilityPercent = true,
    wearPercent = true,
    weightPercent = true,
    weightFlat = true,
    noisePercent = true,
    rangePercent = true,
    hitChancePercent = true,
    spreadPercent = true,
    critChancePercent = true,
    critDamagePercent = true,
    knockdownPercent = true,
}

function IgstrelStats.isKnownModifierKey(key)
    return IgstrelStats.MODIFIER_KEYS[key] == true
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

local function valuesEqual(a, b)
    if type(a) ~= "number" or type(b) ~= "number" then
        return a == b
    end
    return math.abs(a - b) < 0.0005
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
                if key == "energyFlat" or key == "weightFlat" then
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

function IgstrelStats.getBody(state)
    if not state then
        return nil
    end
    return IgstrelBodies.get(state.bodyId)
end

function IgstrelStats.getBodyModifiers(state)
    local body = IgstrelStats.getBody(state)
    return body and body.modifiers or nil
end

function IgstrelStats.getModifiers(state, modsOverride)
    if not state then
        return IgstrelStats.collectModifiers(modsOverride, nil)
    end
    local mods = modsOverride
    if mods == nil then
        mods = state.mods
    end
    return IgstrelStats.collectModifiers(mods, IgstrelStats.getBodyModifiers(state))
end

function IgstrelStats.getMagSwapSpeedPercent(state, modsOverride)
    local mods = IgstrelStats.getModifiers(state, modsOverride)
    return percentOf(mods, "magSwapSpeedPercent")
end

function IgstrelStats.getWeightPercent(state, modsOverride)
    return percentOf(IgstrelStats.getModifiers(state, modsOverride), "weightPercent")
end

function IgstrelStats.getWeightFlat(state, modsOverride)
    return flatOf(IgstrelStats.getModifiers(state, modsOverride), "weightFlat")
end

-- Snapshot base values for all known params from a weapon (before any modifiers).
function IgstrelStats.readBase(weapon)
    local base = {}
    for key, _ in pairs(IgstrelStats.PARAMS) do
        base[key] = readParam(weapon, key)
    end
    -- The weight carrier boosts getWeight(); subtract its modifier so the
    -- snapshot is the script base weight, never the current effective weight.
    if type(base.weight) == "number" then
        local ok, carrier = pcall(function()
            return weapon:getWeaponPart(IgstrelStats.WEIGHT_PART_TYPE)
        end)
        if ok and carrier and type(carrier.getWeightModifier) == "function" then
            local okMod, modifier = pcall(function()
                return carrier:getWeightModifier()
            end)
            if okMod and type(modifier) == "number" then
                base.weight = math.max(0.1, base.weight - modifier)
            end
        end
    end
    return base
end

function IgstrelStats.getStoredBase(weapon)
    if not weapon or type(weapon.getModData) ~= "function" then
        return nil
    end
    local modData = weapon:getModData()
    if type(modData) ~= "table" then
        return nil
    end
    return modData.IgstrelBaseStats
end

function IgstrelStats.getBaseWeight(weapon, base)
    if type(base) == "table" and type(base.weight) == "number" then
        return base.weight
    end
    local stored = IgstrelStats.getStoredBase(weapon)
    if type(stored) == "table" and type(stored.weight) == "number" then
        return stored.weight
    end
    if not weapon then
        return 0
    end
    local ok, weight = pcall(function()
        return weapon:getWeight()
    end)
    weight = (ok and type(weight) == "number") and weight or 0
    local okCarrier, carrier = pcall(function()
        return weapon:getWeaponPart(IgstrelStats.WEIGHT_PART_TYPE)
    end)
    if okCarrier and carrier and type(carrier.getWeightModifier) == "function" then
        local okMod, modifier = pcall(function()
            return carrier:getWeightModifier()
        end)
        if okMod and type(modifier) == "number" then
            weight = weight - modifier
        end
    end
    return math.max(0, weight)
end

-- Physical parts that contribute to the weapon weight formula:
-- body + installed mods (mod.weight if present) + attached magazines (+ammo)
-- + attached batteries. Base weapon weight is passed separately.
function IgstrelStats.collectParts(weapon, state, modsOverride)
    local parts = {}
    if not state then
        return parts
    end
    local body = IgstrelStats.getBody(state)
    if body and type(body.weight) == "number" then
        table.insert(parts, { kind = "body", weight = body.weight })
    end
    local activeMods = modsOverride ~= nil and modsOverride or state.mods
    if type(activeMods) == "table" then
        for _, mod in ipairs(IgstrelMods.list()) do
            if activeMods[mod.id] and type(mod.weight) == "number" then
                table.insert(parts, { kind = "mod", id = mod.id, weight = mod.weight })
            end
        end
    end
    if not weapon then
        return parts
    end

    local mags = IgstrelMagazines
    if not mags then
        local ok, module = pcall(require, "Igstrel/IgstrelMagazines")
        if ok then
            mags = module
        end
    end
    if mags and type(mags.getSlot) == "function" then
        local count = IgstrelState.getMagSlotCount(state)
        for index = 1, count do
            local slotType = IgstrelConfig.magSlotType(index)
            local mag = mags.getSlot(weapon, slotType)
            if mag then
                local data = mags.peek(mag)
                if data then
                    table.insert(parts, {
                        kind = "magazine",
                        slot = slotType,
                        weight = mags.getWeightForData(data),
                    })
                end
            end
        end
    end

    local batteryCount = IgstrelState.getBatterySlotCount(state)
    for index = 1, batteryCount do
        local slotType = IgstrelConfig.batterySlotType(index)
        local ok, part = pcall(function()
            return weapon:getWeaponPart(slotType)
        end)
        if ok and part then
            local weight = 0
            local okWeight, value = pcall(function()
                return part:getWeight()
            end)
            if okWeight and type(value) == "number" then
                weight = value
            end
            table.insert(parts, { kind = "battery", slot = slotType, weight = weight })
        end
    end
    return parts
end

-- Weight formula (SLOT_SYSTEM_PLAN §1.6):
--   subtotal = baseWeight(weapon) + bodyWeight + modsWeight + magsWeight(+ammo) + batteriesWeight
--   final = subtotal * (1 + sum(weightPercent)/100) + sum(weightFlat)
function IgstrelStats.computeWeight(weapon, state, parts, baseWeight, modsOverride)
    baseWeight = tonumber(baseWeight) or IgstrelStats.getBaseWeight(weapon)
    local subtotal = baseWeight
    if type(parts) == "table" then
        for _, part in ipairs(parts) do
            if part and type(part.weight) == "number" then
                subtotal = subtotal + part.weight
            end
        end
    end
    local mods = IgstrelStats.getModifiers(state, modsOverride)
    local percent = percentOf(mods, "weightPercent")
    local flat = flatOf(mods, "weightFlat")
    local final = subtotal * (1 + percent / 100) + flat
    if final < 0.1 then
        final = 0.1
    end
    return math.floor(final * 100 + 0.5) / 100, subtotal, percent, flat
end

-- Preview effective modifiers/stats for a hypothetical mods table (UI).
function IgstrelStats.previewEffective(weapon, state, modsOverride)
    if not state then
        return nil, nil
    end
    local base = IgstrelStats.getStoredBase(weapon)
    if type(base) ~= "table" and weapon then
        base = IgstrelStats.readBase(weapon)
    end
    if type(base) ~= "table" then
        return nil, nil
    end
    local modifiers = IgstrelStats.getModifiers(state, modsOverride)
    return IgstrelStats.computeEffective(base, modifiers), modifiers
end

-- Preview final weight for a hypothetical mods table (UI "was -> will be").
function IgstrelStats.previewWeight(weapon, state, modsOverride)
    if not state then
        return nil
    end
    local baseWeight = IgstrelStats.getBaseWeight(weapon)
    local parts = IgstrelStats.collectParts(weapon, state, modsOverride)
    return IgstrelStats.computeWeight(weapon, state, parts, baseWeight, modsOverride)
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
    for key, _ in pairs(IgstrelStats.PARAMS) do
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

function IgstrelStats.getFireModes(state)
    local body = IgstrelStats.getBody(state)
    local rules = IgstrelBodies.getRules(body)
    return rules.fireModes or { "Single" }
end

function IgstrelStats.isFireModeSupported(state, mode)
    if mode ~= "Single" and mode ~= "Auto" then
        return false
    end
    for _, allowed in ipairs(IgstrelStats.getFireModes(state)) do
        if allowed == mode then
            return true
        end
    end
    return false
end

-- Apply state.fireMode + supported fire-mode possibilities to the weapon.
function IgstrelStats.applyFireMode(weapon, state)
    if not weapon or not state then
        return "Single"
    end
    local modes = IgstrelStats.getFireModes(state)
    local desired = state.fireMode
    if not IgstrelStats.isFireModeSupported(state, desired) then
        desired = "Single"
        state.fireMode = desired
    end
    if type(weapon.setFireModePossibilities) == "function" then
        local okList, list = pcall(function()
            if ArrayList ~= nil and type(ArrayList.new) == "function" then
                local values = ArrayList.new()
                for _, mode in ipairs(modes) do
                    values:add(mode)
                end
                return values
            end
            return nil
        end)
        if okList and list then
            pcall(function()
                weapon:setFireModePossibilities(list)
            end)
        end
    end
    pcall(function()
        weapon:setFireMode(desired)
    end)
    return desired
end

-- Sync the item's vanilla AmmoType with the weapon's current caliber: the
-- custom caliber AmmoType registered in media/registries.lua (e.g.
-- nizshiyigstrel:bullets_pistol), resolved by id from Registries.AMMO_TYPE so
-- bodies/calibers swapped at runtime update the weapon immediately.
function IgstrelStats.applyAmmoType(weapon, state)
    if not weapon or not state then
        return nil
    end
    local ammoTypeId = nil
    if IgstrelCalibers ~= nil and IgstrelCalibers.getAmmoTypeId ~= nil then
        ammoTypeId = IgstrelCalibers.getAmmoTypeId(state.caliberId)
    end
    if not ammoTypeId then
        return nil
    end
    local ammoType = nil
    local ok, value = pcall(function()
        if AmmoType ~= nil and type(AmmoType.get) == "function" and ResourceLocation ~= nil
            and type(ResourceLocation.of) == "function" then
            return AmmoType.get(ResourceLocation.of(ammoTypeId))
        end
        return nil
    end)
    if ok then
        ammoType = value
    end
    if ammoType == nil then
        return nil
    end
    if type(weapon.getAmmoType) == "function" then
        local okCurrent, current = pcall(function()
            return weapon:getAmmoType()
        end)
        if okCurrent and current ~= nil then
            local okSame, same = pcall(function()
                return tostring(current) == tostring(ammoType)
            end)
            if okSame and same then
                return ammoType
            end
        end
    end
    pcall(function()
        weapon:setAmmoType(ammoType)
    end)
    return ammoType
end

-- Recompute and apply all stats, fire mode and weight for a weapon from its
-- current state. Returns effective table, finalWeight, weightParts.
function IgstrelStats.apply(weapon, state, baseOverride, player)
    if not weapon or not state then
        return nil
    end
    if type(weapon.getModData) ~= "function" then
        return nil
    end
    local modData = weapon:getModData()
    if type(modData) ~= "table" then
        return nil
    end
    if type(modData.IgstrelBaseStats) ~= "table" then
        modData.IgstrelBaseStats = IgstrelStats.readBase(weapon)
    end
    local base = baseOverride or modData.IgstrelBaseStats
    local modifiers = IgstrelStats.getModifiers(state)
    local effective = IgstrelStats.computeEffective(base, modifiers)
    IgstrelStats.applyEffective(weapon, effective)

    IgstrelStats.applyFireMode(weapon, state)
    IgstrelStats.applyAmmoType(weapon, state)

    local parts = IgstrelStats.collectParts(weapon, state)
    local baseWeight = IgstrelStats.getBaseWeight(weapon, base)
    local finalWeight = IgstrelStats.computeWeight(weapon, state, parts, baseWeight)
    local extra = finalWeight - baseWeight
    if extra < 0 then
        extra = 0
    end
    if not player then
        if type(getSpecificPlayer) == "function" then
            local ok, value = pcall(getSpecificPlayer, 0)
            if ok then
                player = value
            end
        end
        if not player and type(getPlayer) == "function" then
            local ok, value = pcall(getPlayer)
            if ok then
                player = value
            end
        end
    end
    IgstrelStats.setWeaponExtraWeight(weapon, extra, player)

    state.effectiveModifiers = modifiers
    state.baseStats = base
    return effective, finalWeight, parts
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

-- Create the hidden carrier via a player inventory (then attach it to the weapon).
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
