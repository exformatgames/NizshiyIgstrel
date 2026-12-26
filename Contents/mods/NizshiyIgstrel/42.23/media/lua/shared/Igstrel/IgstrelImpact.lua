-- Nizshiy: Igstrel - ammo effect execution (per-shot context, server/SP only).
-- All ammo types share the same effect pipeline: IgstrelAmmo.getEffects(ammoType)
-- returns the full parameter set (disabled by default). The shot context lives
-- in weapon:getModData().IgstrelShot while the attack is resolving, so hit
-- events (OnWeaponHitCharacter) and explosion/ignition/sticking see which ammo
-- type and effects were used for this exact shot.
-- See docs/AMMO_EFFECTS_PLAN.md.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelStats"

IgstrelImpact = IgstrelImpact or {}

IgstrelImpact.SHOT_CONTEXT_KEY = "IgstrelShot"
IgstrelImpact.TTL_TICKS = 240
IgstrelImpact.tick = IgstrelImpact.tick or 0
IgstrelImpact.active = IgstrelImpact.active or {}

local function log(message)
    if IgstrelConfig.DEBUG then
        IgstrelConfig.log(message)
    end
end

IgstrelImpact.log = log

local function weaponModData(weapon)
    if not weapon or type(weapon.getModData) ~= "function" then
        return nil
    end
    local ok, modData = pcall(function()
        return weapon:getModData()
    end)
    if ok and type(modData) == "table" then
        return modData
    end
    return nil
end

function IgstrelImpact.getContext(weapon)
    local modData = weaponModData(weapon)
    if not modData then
        return nil
    end
    local context = modData[IgstrelImpact.SHOT_CONTEXT_KEY]
    if type(context) ~= "table" then
        return nil
    end
    return context
end

function IgstrelImpact.isActiveShot(weapon)
    return IgstrelImpact.getContext(weapon) ~= nil
end

local function hasAnyEffect(effects)
    if type(effects) ~= "table" then
        return false
    end
    for key, value in pairs(effects) do
        local default = IgstrelAmmo.EFFECT_DEFAULTS[key]
        if default ~= nil and value ~= default then
            return true
        end
    end
    return false
end

IgstrelImpact.hasAnyEffect = hasAnyEffect

-- Engine RNG helper: returns true with the given percent chance (0..100).
function IgstrelImpact.rollChance(percent)
    percent = tonumber(percent) or 0
    if percent <= 0 then
        return false
    end
    if percent >= 100 then
        return true
    end
    local roll = nil
    if type(ZombRandFloat) == "function" then
        roll = ZombRandFloat(0.0, 100.0)
    elseif type(ZombRand) == "function" then
        roll = ZombRand(100)
    else
        return false
    end
    return roll < percent
end

-- Resolve piercing target count for the shot.
function IgstrelImpact.resolvePierceCount(state, effects)
    local pierce = tonumber(effects.pierceTargets) or 0
    if pierce <= 0 and effects.pierceFromCaliber then
        local caliber = state and IgstrelCalibers.get(state.caliberId) or nil
        pierce = caliber and tonumber(caliber.piercingN) or 0
    end
    pierce = math.floor(pierce + 0.5)
    if pierce < 0 then
        pierce = 0
    end
    return pierce
end

-- Temporarily apply per-shot weapon modifiers. Restored by IgstrelStats.apply
-- in endShot (or by vanilla/reapply after TTL).
local function applyShotModifiers(weapon, state, effects)
    if not weapon then
        return
    end
    if (tonumber(effects.damagePercent) or 0) ~= 0 then
        local mult = 1 + (tonumber(effects.damagePercent) or 0) / 100
        pcall(function()
            local minDamage = tonumber(weapon:getMinDamage()) or 0
            local maxDamage = tonumber(weapon:getMaxDamage()) or 0
            weapon:setMinDamage(math.max(0.01, minDamage * mult))
            weapon:setMaxDamage(math.max(0.01, maxDamage * mult))
        end)
    end
    local pierce = IgstrelImpact.resolvePierceCount(state, effects)
    if pierce > 0 then
        pcall(function()
            weapon:setPiercingBullets(true)
            weapon:setMaxHitCount(math.max(1, pierce))
        end)
    end
    if (tonumber(effects.knockdownPercent) or 0) ~= 0 then
        local mult = 1 + (tonumber(effects.knockdownPercent) or 0) / 100
        pcall(function()
            local value = tonumber(weapon:getKnockdownMod()) or 0
            weapon:setKnockdownMod(math.max(0, value * mult))
        end)
    end
    if (tonumber(effects.pushBackPercent) or 0) ~= 0 then
        local mult = 1 + (tonumber(effects.pushBackPercent) or 0) / 100
        pcall(function()
            local value = tonumber(weapon:getPushBackMod()) or 0
            weapon:setPushBackMod(math.max(0, value * mult))
        end)
    end
    if effects.alwaysKnockdown then
        pcall(function()
            weapon:setAlwaysKnockdown(true)
        end)
    end
end

IgstrelImpact.applyShotModifiers = applyShotModifiers

-- Start a shot context after the round and energy have been consumed.
-- Called from IgstrelShoot.performShot inside OnWeaponSwingHitPoint, before
-- vanilla calculates targets/hits for this attack.
function IgstrelImpact.beginShot(player, weapon, ammoType, state)
    if isClient() then
        return nil
    end
    if not weapon or not ammoType then
        return nil
    end
    -- A previous shot must not keep temporary modifiers forever.
    if IgstrelImpact.getContext(weapon) then
        IgstrelImpact.endShot(player, weapon, "superseded")
    end
    local effects = IgstrelAmmo.getEffects(ammoType)
    if not hasAnyEffect(effects) then
        return nil
    end
    state = state or IgstrelState.normalize(weapon)
    if not state then
        return nil
    end
    local context = {
        ammoType = tostring(ammoType),
        effects = effects,
        startedTick = IgstrelImpact.tick,
        hitTargets = {},
        hitCount = 0,
        exploded = false,
        phase = "attack",
    }
    local modData = weaponModData(weapon)
    if not modData then
        return nil
    end
    modData[IgstrelImpact.SHOT_CONTEXT_KEY] = context
    local weaponId = nil
    if type(weapon.getID) == "function" then
        local ok, value = pcall(function()
            return weapon:getID()
        end)
        if ok then
            weaponId = value
        end
    end
    if weaponId ~= nil then
        IgstrelImpact.active[weaponId] = weapon
    end
    applyShotModifiers(weapon, state, effects)
    log("impact begin weapon=" .. tostring(weapon:getFullType())
        .. " ammo=" .. tostring(ammoType)
        .. " damagePercent=" .. tostring(effects.damagePercent)
        .. " pierce=" .. tostring(IgstrelImpact.resolvePierceCount(state, effects))
        .. " knockdownPercent=" .. tostring(effects.knockdownPercent)
        .. " pushBackPercent=" .. tostring(effects.pushBackPercent)
        .. " alwaysKnockdown=" .. tostring(effects.alwaysKnockdown))
    return context
end

-- Remove the shot context and restore permanent weapon stats.
function IgstrelImpact.endShot(player, weapon, reason)
    if not weapon then
        return
    end
    local modData = weaponModData(weapon)
    local context = nil
    if modData then
        context = modData[IgstrelImpact.SHOT_CONTEXT_KEY]
        modData[IgstrelImpact.SHOT_CONTEXT_KEY] = nil
    end
    if type(weapon.getID) == "function" then
        local ok, weaponId = pcall(function()
            return weapon:getID()
        end)
        if ok and weaponId ~= nil then
            IgstrelImpact.active[weaponId] = nil
        end
    end
    if not context then
        return
    end
    local state = IgstrelState.normalize(weapon)
    if state then
        IgstrelStats.apply(weapon, state, nil, player)
    end
    log("impact end weapon=" .. tostring(weapon:getFullType())
        .. " ammo=" .. tostring(context.ammoType)
        .. " reason=" .. tostring(reason or "ok")
        .. " hits=" .. tostring(context.hitCount or 0))
end

-- OnWeaponHitCharacter handler (server/SP).
function IgstrelImpact.onHit(attacker, target, weapon, damage)
    if isClient() then
        return
    end
    if not target or not weapon then
        return
    end
    local context = IgstrelImpact.getContext(weapon)
    if not context or context.phase ~= "attack" then
        return
    end
    context.hitCount = (context.hitCount or 0) + 1
    if type(context.hitTargets) == "table" and type(target.getID) == "function" then
        local ok, targetId = pcall(function()
            return target:getID()
        end)
        if ok and targetId ~= nil then
            context.hitTargets[targetId] = true
        end
    end
    log("impact hit weapon=" .. tostring(weapon:getFullType())
        .. " ammo=" .. tostring(context.ammoType)
        .. " target=" .. tostring(target)
        .. " damage=" .. tostring(damage)
        .. " hit=" .. tostring(context.hitCount))
end

-- OnPlayerAttackFinished handler.
function IgstrelImpact.onAttackFinished(player, weapon)
    if isClient() or not weapon then
        return
    end
    if IgstrelImpact.getContext(weapon) then
        IgstrelImpact.endShot(player, weapon, "attack_finished")
    end
end

-- OnTick safety cleanup: restore stats if attack-finished never arrived.
function IgstrelImpact.onTick()
    IgstrelImpact.tick = (IgstrelImpact.tick or 0) + 1
    local active = IgstrelImpact.active
    if not active or next(active) == nil then
        return
    end
    local stale = nil
    for weaponId, weapon in pairs(active) do
        local context = IgstrelImpact.getContext(weapon)
        if not context then
            if not stale then
                stale = {}
            end
            stale[weaponId] = false
        elseif IgstrelImpact.tick - (tonumber(context.startedTick) or 0) > IgstrelImpact.TTL_TICKS then
            if not stale then
                stale = {}
            end
            stale[weaponId] = weapon
        end
    end
    if stale then
        for weaponId, weapon in pairs(stale) do
            active[weaponId] = nil
            if weapon then
                IgstrelImpact.endShot(nil, weapon, "ttl")
            end
        end
    end
end

return IgstrelImpact
