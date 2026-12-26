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
IgstrelImpact.recentParts = IgstrelImpact.recentParts or {}

local function clamp(value, minValue, maxValue)
    local n = tonumber(value) or minValue
    if n < minValue then
        n = minValue
    end
    if n > maxValue then
        n = maxValue
    end
    return n
end

local function targetId(target)
    if not target or type(target.getID) ~= "function" then
        return nil
    end
    local ok, id = pcall(function()
        return target:getID()
    end)
    if ok then
        return id
    end
    return nil
end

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
        caliberId = state.caliberId,
        effects = effects,
        player = player,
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

-- ============================ Armor ============================

local function sandboxArmorSettings()
    local factor = 1
    local maxDefense = 100
    if SandboxOptions ~= nil then
        local okOptions, options = pcall(function()
            if SandboxOptions.instance ~= nil then
                return SandboxOptions.instance
            end
            if type(SandboxOptions.getInstance) == "function" then
                return SandboxOptions.getInstance()
            end
            return nil
        end)
        if okOptions and options ~= nil then
            local okLore, lore = pcall(function()
                return options.lore
            end)
            if okLore and lore ~= nil then
                pcall(function()
                    if lore.zombiesArmorFactor ~= nil then
                        factor = tonumber(lore.zombiesArmorFactor:getValue()) or factor
                    end
                end)
                pcall(function()
                    if lore.zombiesMaxDefense ~= nil then
                        maxDefense = tonumber(lore.zombiesMaxDefense:getValue()) or maxDefense
                    end
                end)
            end
        end
    end
    return factor, clamp(maxDefense, 0, 100)
end

local function bodyPartIndexFor(target)
    local id = targetId(target)
    if id ~= nil then
        local entry = IgstrelImpact.recentParts[id]
        if type(entry) == "table" and IgstrelImpact.tick - (tonumber(entry.tick) or 0) <= 5 then
            return entry.index
        end
    end
    -- Fallback: try the target's last hit part field.
    local okPart, part = pcall(function()
        return target.lastHitPart
    end)
    if okPart and part ~= nil and BodyPartType ~= nil then
        local okIndex, index = pcall(function()
            return BodyPartType.ToIndex(part)
        end)
        if okIndex and type(index) == "number" then
            return index
        end
    end
    if BodyPartType ~= nil and BodyPartType.Torso_Upper ~= nil then
        local okIndex, index = pcall(function()
            return BodyPartType.ToIndex(BodyPartType.Torso_Upper)
        end)
        if okIndex and type(index) == "number" then
            return index
        end
    end
    return nil
end

-- Effective armor of the target at the hit body part, 0..100,
-- following vanilla calculateTotalDefense() for ranged attacks.
function IgstrelImpact.getTargetArmor(target, bodyPartIndex)
    if not target or bodyPartIndex == nil then
        return 0
    end
    if type(target.getBodyPartClothingDefense) ~= "function" then
        return 0
    end
    local okA, defenseA = pcall(function()
        return target:getBodyPartClothingDefense(bodyPartIndex, false, true)
    end)
    local okB, defenseB = pcall(function()
        return target:getBodyPartClothingDefense(bodyPartIndex, true, true)
    end)
    local armor = 0
    if okA then
        armor = armor + (tonumber(defenseA) or 0) * 0.5
    end
    if okB then
        armor = armor + (tonumber(defenseB) or 0)
    end
    if armor <= 0 then
        return 0
    end
    local factor, maxDefense = sandboxArmorSettings()
    armor = armor * factor
    if armor > maxDefense then
        armor = maxDefense
    end
    return clamp(armor, 0, 100)
end

-- OnHitZombie handler: remembers the body part for the upcoming hit.
function IgstrelImpact.onHitZombie(zombie, wielder, bodyPart, weapon)
    if isClient() or not zombie or not weapon then
        return
    end
    if not IgstrelImpact.getContext(weapon) then
        return
    end
    local id = targetId(zombie)
    if id == nil or bodyPart == nil or BodyPartType == nil then
        return
    end
    local okIndex, index = pcall(function()
        return BodyPartType.ToIndex(bodyPart)
    end)
    if okIndex and type(index) == "number" then
        IgstrelImpact.recentParts[id] = {
            index = index,
            tick = IgstrelImpact.tick,
        }
    end
end

-- Applies armor ignore and armor damage scale by adding the missing damage
-- before vanilla's own armor reduction/hit consequences run.
--   armorEff = armor * (1 - armorIgnorePercent / 100)
--   desired  = damage * (1 - armorEff/100) * (1 + (scale - 1) * (1 - armorEff/100))
--   vanilla  = damage * (1 - armor/100)
function IgstrelImpact.applyArmorEffects(context, target, damage)
    local effects = context and context.effects or nil
    if not effects or not target then
        return 0
    end
    local ignore = clamp(effects.armorIgnorePercent, 0, 100)
    local scale = tonumber(effects.armorDamageScale) or 1
    if ignore <= 0 and math.abs(scale - 1) < 0.0001 then
        return 0
    end
    local raw = tonumber(damage) or 0
    if raw <= 0 then
        return 0
    end
    local partIndex = bodyPartIndexFor(target)
    local armor = IgstrelImpact.getTargetArmor(target, partIndex)
    local armorEff = armor * (1 - ignore / 100)
    local remaining = 1 - armorEff / 100
    local desired = raw * remaining * (1 + (scale - 1) * remaining)
    local vanilla = raw * (1 - armor / 100)
    local extra = desired - vanilla
    if extra <= 0.0001 then
        log("impact armor weapon=" .. tostring(context.ammoType)
            .. " armor=" .. string.format("%.1f", armor)
            .. " armorEff=" .. string.format("%.1f", armorEff)
            .. " scale=" .. tostring(scale)
            .. " raw=" .. string.format("%.2f", raw)
            .. " desired=" .. string.format("%.2f", desired)
            .. " extra=0")
        return 0
    end
    local dead = false
    if type(target.isDead) == "function" then
        local okDead, value = pcall(function()
            return target:isDead()
        end)
        dead = okDead and value == true
    end
    if dead then
        return 0
    end
    local applied = false
    if CombatManager ~= nil and type(CombatManager.getInstance) == "function" then
        local ok, value = pcall(function()
            CombatManager.getInstance():applyDamage(target, extra)
        end)
        applied = ok
    end
    if not applied and type(target.applyDamage) == "function" then
        local ok = pcall(function()
            target:applyDamage(extra)
        end)
        applied = ok
    end
    log("impact armor weapon=" .. tostring(context.ammoType)
        .. " armor=" .. string.format("%.1f", armor)
        .. " armorEff=" .. string.format("%.1f", armorEff)
        .. " scale=" .. tostring(scale)
        .. " raw=" .. string.format("%.2f", raw)
        .. " desired=" .. string.format("%.2f", desired)
        .. " extra=" .. string.format("%.2f", extra)
        .. " applied=" .. tostring(applied))
    return extra
end

-- ============================ Ignition ============================

local function targetSquare(target)
    if not target then
        return nil
    end
    local methods = { "getSquare", "getCurrentSquare" }
    for _, method in ipairs(methods) do
        if type(target[method]) == "function" then
            local ok, square = pcall(function()
                return target[method](target)
            end)
            if ok and square ~= nil then
                return square
            end
        end
    end
    return nil
end

local function startGroundFire(target)
    local square = targetSquare(target)
    if not square or IsoFireManager == nil or type(IsoFireManager.StartFire) ~= "function" then
        return false
    end
    local cell = nil
    if type(square.getCell) == "function" then
        local ok, value = pcall(function()
            return square:getCell()
        end)
        if ok then
            cell = value
        end
    end
    if not cell and type(getCell) == "function" then
        local ok, value = pcall(getCell)
        if ok then
            cell = value
        end
    end
    if not cell then
        return false
    end
    local ok = pcall(function()
        IsoFireManager.StartFire(cell, square, false, 100, 250)
    end)
    return ok
end

-- Applies igniteChance / ignitePartBurn / groundFireChance to a hit target.
function IgstrelImpact.applyIgnition(context, target)
    local effects = context and context.effects or nil
    if not effects or not target or isClient() then
        return
    end
    local igniteChance = tonumber(effects.igniteChance) or 0
    if igniteChance > 0 and IgstrelImpact.rollChance(igniteChance) then
        local already = false
        if type(target.isOnFire) == "function" then
            local ok, value = pcall(function()
                return target:isOnFire()
            end)
            already = ok and value == true
        end
        if not already then
            local lit = false
            if type(target.SetOnFire) == "function" then
                lit = pcall(function()
                    target:SetOnFire()
                end)
            elseif type(target.setOnFire) == "function" then
                lit = pcall(function()
                    target:setOnFire(true)
                end)
            end
            log("impact ignite ammo=" .. tostring(context.ammoType)
                .. " target=" .. tostring(target)
                .. " lit=" .. tostring(lit))
        end
        if effects.ignitePartBurn and target.getBodyDamage ~= nil and BodyPartType ~= nil then
            local partIndex = bodyPartIndexFor(target)
            if partIndex ~= nil then
                pcall(function()
                    local part = target:getBodyDamage():getBodyPart(BodyPartType.FromIndex(partIndex))
                    if part ~= nil and type(part.setBurned) == "function" then
                        part:setBurned()
                    end
                end)
            end
        end
    end
    local groundChance = tonumber(effects.groundFireChance) or 0
    if groundChance > 0 and IgstrelImpact.rollChance(groundChance) then
        local started = startGroundFire(target)
        log("impact groundFire ammo=" .. tostring(context.ammoType)
            .. " target=" .. tostring(target)
            .. " started=" .. tostring(started))
    end
end

-- ============================ Sticking ============================

local function createItemInInventory(player, itemType)
    if not player or not itemType then
        return nil
    end
    local okInv, inventory = pcall(function()
        return player:getInventory()
    end)
    if not okInv or not inventory then
        return nil
    end
    local okAdd, item = pcall(function()
        return inventory:AddItem(itemType)
    end)
    if not okAdd or not item then
        return nil
    end
    pcall(function()
        inventory:Remove(item)
    end)
    return item
end

-- Queues a surviving stuck round for the corpse loot (zombies only).
function IgstrelImpact.addStuckRound(target, player, caliberId, ammoType)
    if not target or isClient() then
        return false
    end
    if type(target.isZombie) == "function" then
        local okZ, isZ = pcall(function()
            return target:isZombie()
        end)
        if not okZ or not isZ then
            return false
        end
    end
    if type(target.addItemToSpawnAtDeath) ~= "function" then
        return false
    end
    local itemType = IgstrelAmmo.getItemType(caliberId, ammoType)
    if not itemType then
        return false
    end
    local item = createItemInInventory(player, itemType)
    if not item then
        return false
    end
    local ok = pcall(function()
        target:addItemToSpawnAtDeath(item)
    end)
    return ok
end

-- Applies stickChance / stickSurviveChance to a hit target.
function IgstrelImpact.applyStick(context, target, player)
    local effects = context and context.effects or nil
    if not effects or not target or isClient() then
        return
    end
    local stickChance = tonumber(effects.stickChance) or 0
    if stickChance <= 0 then
        return
    end
    if not IgstrelImpact.rollChance(stickChance) then
        return
    end
    local surviveChance = tonumber(effects.stickSurviveChance) or 0
    local survived = surviveChance > 0 and IgstrelImpact.rollChance(surviveChance)
    local looted = false
    if survived then
        looted = IgstrelImpact.addStuckRound(target, player or context.player,
            context.caliberId, context.ammoType)
    end
    log("impact stick ammo=" .. tostring(context.ammoType)
        .. " target=" .. tostring(target)
        .. " survive=" .. tostring(survived)
        .. " loot=" .. tostring(looted))
end

-- ============================ Explosion ============================

local function isLivingTarget(obj)
    if not obj then
        return false
    end
    if type(obj.getBodyDamage) ~= "function" then
        return false
    end
    if type(obj.isDead) == "function" then
        local ok, dead = pcall(function()
            return obj:isDead()
        end)
        if ok and dead then
            return false
        end
    end
    return true
end

local function weaponBaseDamage(weapon)
    local minDamage = 0
    local maxDamage = 0
    if weapon and type(weapon.getMinDamage) == "function" then
        local ok, value = pcall(function()
            return weapon:getMinDamage()
        end)
        if ok then
            minDamage = tonumber(value) or 0
        end
    end
    if weapon and type(weapon.getMaxDamage) == "function" then
        local ok, value = pcall(function()
            return weapon:getMaxDamage()
        end)
        if ok then
            maxDamage = tonumber(value) or 0
        end
    end
    if minDamage <= 0 and maxDamage <= 0 then
        return 1.0
    end
    return (math.max(0, minDamage) + math.max(0, maxDamage)) * 0.5
end

local function igniteTargetSilently(target)
    if not target then
        return
    end
    if type(target.isOnFire) == "function" then
        local ok, already = pcall(function()
            return target:isOnFire()
        end)
        if ok and already then
            return
        end
    end
    if type(target.SetOnFire) == "function" then
        pcall(function()
            target:SetOnFire()
        end)
    elseif type(target.setOnFire) == "function" then
        pcall(function()
            target:setOnFire(true)
        end)
    end
end

local function knockDownTarget(target)
    if not target then
        return
    end
    if type(target.knockDown) == "function" then
        pcall(function()
            target:knockDown(false)
        end)
    elseif type(target.setKnockedDown) == "function" then
        pcall(function()
            target:setKnockedDown(true)
        end)
    end
end

-- AoE explosion around the hit target (server/SP only).
-- Uses target:Hit(weapon, attacker, dmg, false, 1.0) inside phase = "blast" so
-- our own hit hooks ignore the secondary impacts.
function IgstrelImpact.explode(context, attacker, weapon, target)
    if isClient() or not context or not target or context.exploded then
        return
    end
    local effects = context.effects or {}
    local radius = clamp(effects.explosionRadius, 0, 15)
    if radius <= 0 then
        return
    end
    context.exploded = true
    local center = targetSquare(target)
    if not center then
        log("impact explosion skipped: no square ammo=" .. tostring(context.ammoType))
        return
    end
    local cell = nil
    if type(center.getCell) == "function" then
        local ok, value = pcall(function()
            return center:getCell()
        end)
        if ok then
            cell = value
        end
    end
    if not cell and type(getCell) == "function" then
        local ok, value = pcall(getCell)
        if ok then
            cell = value
        end
    end
    if not cell then
        log("impact explosion skipped: no cell ammo=" .. tostring(context.ammoType))
        return
    end
    local cx = center:getX()
    local cy = center:getY()
    local cz = center:getZ()
    local baseDamage = weaponBaseDamage(weapon)
    local damagePercent = tonumber(effects.explosionDamagePercent) or 0
    local baseExplosionDamage = baseDamage * damagePercent / 100
    local knockChance = tonumber(effects.explosionKnockdownPercent) or 0
    local fireChance = tonumber(effects.explosionFireChance) or 0
    local falloff = effects.explosionFalloff ~= false
    local player = context.player or attacker
    local hitTargets = 0
    local previousPhase = context.phase
    context.phase = "blast"
    for dx = -radius, radius do
        for dy = -radius, radius do
            local distance = math.sqrt(dx * dx + dy * dy)
            if distance <= radius then
                local square = cell:getGridSquare(cx + dx, cy + dy, cz)
                if square ~= nil then
                    local objects = nil
                    local okObjects, value = pcall(function()
                        return square:getMovingObjects()
                    end)
                    if okObjects then
                        objects = value
                    end
                    if objects ~= nil then
                        local count = objects:size()
                        for i = 0, count - 1 do
                            local obj = objects:get(i)
                            if obj ~= nil and obj ~= player and obj ~= attacker
                                and isLivingTarget(obj) then
                                local mult = 1
                                if falloff then
                                    mult = math.max(0.25, 1 - distance / radius)
                                end
                                local dmg = baseExplosionDamage * mult
                                if dmg > 0 and weapon ~= nil then
                                    pcall(function()
                                        obj:Hit(weapon, attacker, dmg, false, 1.0)
                                    end)
                                end
                                if knockChance > 0 and IgstrelImpact.rollChance(knockChance) then
                                    knockDownTarget(obj)
                                end
                                if fireChance > 0 and IgstrelImpact.rollChance(fireChance) then
                                    igniteTargetSilently(obj)
                                end
                                hitTargets = hitTargets + 1
                                log("impact explosion target=" .. tostring(obj)
                                    .. " ammo=" .. tostring(context.ammoType)
                                    .. " dist=" .. string.format("%.2f", distance)
                                    .. " damage=" .. string.format("%.2f", dmg)
                                    .. " knockChance=" .. tostring(knockChance)
                                    .. " fireChance=" .. tostring(fireChance))
                            end
                        end
                    end
                end
            end
        end
    end
    context.phase = previousPhase or "attack"
    local sound = effects.explosionSound
    if type(sound) ~= "string" or sound == "" then
        sound = "explode"
    end
    if attacker ~= nil and type(attacker.playSound) == "function" then
        pcall(function()
            attacker:playSound(sound)
        end)
    end
    log("impact explosion done ammo=" .. tostring(context.ammoType)
        .. " radius=" .. tostring(radius)
        .. " targets=" .. tostring(hitTargets)
        .. " sound=" .. tostring(sound))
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
    local id = targetId(target)
    if type(context.hitTargets) == "table" and id ~= nil then
        context.hitTargets[id] = true
    end
    log("impact hit weapon=" .. tostring(weapon:getFullType())
        .. " ammo=" .. tostring(context.ammoType)
        .. " target=" .. tostring(target)
        .. " damage=" .. tostring(damage)
        .. " hit=" .. tostring(context.hitCount))
    IgstrelImpact.applyArmorEffects(context, target, damage)
    IgstrelImpact.applyIgnition(context, target)
    IgstrelImpact.applyStick(context, target, attacker or context.player)
    if (tonumber(context.effects.explosionRadius) or 0) > 0 and not context.exploded then
        IgstrelImpact.explode(context, attacker, weapon, target)
    end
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
