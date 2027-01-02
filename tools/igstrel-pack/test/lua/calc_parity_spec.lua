-- Parity harness for the weapon-builder calculator (WB-2).
-- The host loads the real shared Lua modules and runs this file once per case
-- in a fresh Kahlua environment. Each case prints `RESULT <case> <key>=<value>`
-- lines; test/weapon-builder-calc-parity.test.js runs the same builds through
-- JS calc.js and compares the numbers (skip when PZ is not installed).
-- See tools/igstrel-pack/test/lua/README.md.

local BATTERY_WEIGHT = {
    ["NizshiyIgstrel.IgstrelBattery15"] = 0.2,
    ["NizshiyIgstrel.IgstrelBattery30"] = 0.35,
    ["NizshiyIgstrel.IgstrelBattery45"] = 0.5,
}

local BASE_STATS = {
    pistol = {
        minDamage = 0.7, maxDamage = 1.1, recoilDelay = 10, aimingTime = 25,
        conditionMax = 12, conditionLowerChance = 250, soundRadius = 70,
        soundVolume = 25, soundGain = 1.5, maxRange = 16, minRange = 0.61,
        hitChance = 50, minAngle = 0.95, criticalChance = 20,
        critDmgMultiplier = 4, knockdownMod = 1.5, pushBackMod = 0.3,
        weight = 1.8,
    },
    rifle = {
        minDamage = 1.2, maxDamage = 1.9, recoilDelay = 22, aimingTime = 40,
        conditionMax = 14, conditionLowerChance = 200, soundRadius = 130,
        soundVolume = 35, soundGain = 2, maxRange = 28, minRange = 0.61,
        hitChance = 45, minAngle = 0.965, criticalChance = 25,
        critDmgMultiplier = 4, knockdownMod = 4, pushBackMod = 0.4,
        weight = 2.2,
    },
}

local STAT_KEYS = {
    "minDamage", "maxDamage", "recoilDelay", "aimingTime", "conditionMax",
    "conditionLowerChance", "soundRadius", "soundVolume", "soundGain",
    "maxRange", "minRange", "hitChance", "minAngle", "criticalChance",
    "critDmgMultiplier", "knockdownMod", "pushBackMod",
}

local EFFECT_KEYS = {
    "damagePercent", "pierceTargets", "pierceFromCaliber", "knockdownPercent",
    "pushBackPercent", "alwaysKnockdown", "armorIgnorePercent", "armorDamageScale",
    "stickChance", "igniteChance", "explosionRadius", "explosionDamagePercent",
    "explosionKnockdownPercent", "explosionFireChance",
}

local function out(caseName, key, value)
    if type(value) == "number" then
        value = string.format("%.6f", value)
    else
        value = tostring(value)
    end
    print("RESULT " .. caseName .. " " .. key .. "=" .. value)
end

local function round(value, kind)
    if kind == "int" then
        return math.floor(value + 0.5)
    end
    return math.floor(value * 1000 + 0.5) / 1000
end

local function finalize(key, value)
    local spec = IgstrelStats.PARAMS[key]
    if not spec or type(value) ~= "number" then
        return value
    end
    value = round(value, spec.kind)
    if spec.min and value < spec.min then
        value = spec.min
    end
    if spec.max and value > spec.max then
        value = spec.max
    end
    return value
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

-- Mirrors the compatible-body filter applied by the builder (a caliber mod is
-- only loaded if it is compatible with the body and the platform).
local function sanitizedMods(state)
    local body = IgstrelBodies.get(state.bodyId)
    local slots = IgstrelBodies.getSlots(body)
    local result = {}
    local used = {}
    for _, modId in ipairs(IgstrelMods.ORDER or {}) do
        if state.mods and state.mods[modId] then
            local mod = IgstrelMods.LIST[modId]
            local keep = mod ~= nil and state.mods[modId] == true
            if keep and type(mod.platforms) == "table" and not listContains(mod.platforms, state.platform) then
                keep = false
            end
            if keep and type(mod.compatibleBodies) == "table" and not listContains(mod.compatibleBodies, state.bodyId) then
                keep = false
            end
            if keep and mod.caliberId and not IgstrelState.bodySupportsCaliber(body, mod.caliberId) then
                keep = false
            end
            local slotType = IgstrelMods.getSlotType(mod)
            local limit = slots[slotType] or 0
            if keep and (limit <= 0 or (used[slotType] or 0) >= limit) then
                keep = false
            end
            if keep then
                used[slotType] = (used[slotType] or 0) + 1
                result[modId] = true
            end
        end
    end
    return result
end

local function collectParts(state)
    local parts = {}
    local body = IgstrelBodies.get(state.bodyId)
    if body and type(body.weight) == "number" then
        table.insert(parts, { kind = "body", weight = body.weight })
    end
    for _, mod in ipairs(IgstrelMods.list()) do
        if state.mods and state.mods[mod.id] and type(mod.weight) == "number" then
            table.insert(parts, { kind = "mod", weight = mod.weight })
        end
    end
    local magCount = IgstrelState.getMagSlotCount(state)
    for index = 1, magCount do
        local entry = state.magazines and state.magazines[index]
        if entry then
            local def = IgstrelMagazineTypes.get(entry.magId)
            if def then
                local weight = IgstrelMagazines.getWeightForData({
                    baseWeight = def.baseWeight,
                    ammo = entry.ammo or 0,
                    caliberId = def.caliberId,
                })
                table.insert(parts, { kind = "magazine", weight = weight })
            end
        end
    end
    local batteryCount = IgstrelState.getBatterySlotCount(state)
    for index = 1, batteryCount do
        local entry = state.batteries and state.batteries[index]
        if entry then
            table.insert(parts, { kind = "battery", weight = BATTERY_WEIGHT[entry.batteryId] or 0 })
        end
    end
    return parts
end

local function runCase(name, state, previewAmmoType, inject)
    if inject then
        inject()
    end
    local mods = sanitizedMods(state)
    local effectiveState = {
        platform = state.platform,
        bodyId = state.bodyId,
        caliberId = state.caliberId,
        mods = mods,
        fireMode = state.fireMode or "Single",
    }
    local base = BASE_STATS[state.platform]

    -- Effective stats (modifiers -> computeEffective -> round/clamp).
    local modifiers = IgstrelStats.getModifiers(effectiveState)
    local effective = IgstrelStats.computeEffective(base, modifiers)
    for _, key in ipairs(STAT_KEYS) do
        out(name, "stat." .. key, finalize(key, effective[key]))
    end

    -- Weight.
    local parts = collectParts({ bodyId = state.bodyId, mods = mods, magazines = state.magazines, batteries = state.batteries })
    local finalWeight, subtotal, weightPercent, weightFlat =
        IgstrelStats.computeWeight(nil, effectiveState, parts, base.weight)
    out(name, "weight.final", finalWeight)
    out(name, "weight.subtotal", subtotal)
    out(name, "weight.percent", weightPercent)
    out(name, "weight.flat", weightFlat)

    -- Energy: shot cost + sources + shots/remainder/allocation.
    local cost = IgstrelEnergy.getShotCostWithMods(effectiveState)
    out(name, "energy.cost", cost)
    local charges = { IgstrelConfig.BUILTIN_BATTERY_CAPACITY }
    local batteryCount = IgstrelState.getBatterySlotCount(effectiveState)
    for index = 1, batteryCount do
        local entry = state.batteries and state.batteries[index]
        if entry then
            local capacity = IgstrelConfig.BATTERY_CAPACITIES[entry.batteryId] or 0
            local charge = tonumber(entry.charge) or capacity
            if charge < 0 then charge = 0 end
            if charge > capacity then charge = capacity end
            table.insert(charges, math.floor(charge))
        end
    end
    local total = 0
    for _, charge in ipairs(charges) do
        total = total + charge
    end
    local shots = 0
    if cost > 0 then
        shots = math.floor(total / cost)
    end
    local remainder = total - shots * cost
    local alloc = IgstrelEnergy.allocate(charges, cost)
    out(name, "energy.total", total)
    out(name, "energy.shots", shots)
    out(name, "energy.remainder", remainder)
    out(name, "energy.allocation", alloc and table.concat(alloc, ",") or "nil")

    -- Magazine swap duration.
    local ticks, swapPercent = IgstrelMagazines.getSwapDuration(nil, effectiveState)
    out(name, "swap.ticks", ticks)
    out(name, "swap.percent", swapPercent)

    -- Ammo effects + pierce + per-shot modifiers.
    local effects = IgstrelAmmo.getEffects(previewAmmoType)
    for _, key in ipairs(EFFECT_KEYS) do
        out(name, "effect." .. key, effects[key])
    end
    local pierceState = { caliberId = effectiveState.caliberId }
    out(name, "ammo.pierce", IgstrelImpact.resolvePierceCount(pierceState, effects))
    local mult = 1 + (tonumber(effects.damagePercent) or 0) / 100
    local shotMin, shotMax = effective.minDamage, effective.maxDamage
    if (tonumber(effects.damagePercent) or 0) ~= 0 then
        shotMin = math.max(0.01, finalize("minDamage", effective.minDamage) * mult)
        shotMax = math.max(0.01, finalize("maxDamage", effective.maxDamage) * mult)
    else
        shotMin = finalize("minDamage", effective.minDamage)
        shotMax = finalize("maxDamage", effective.maxDamage)
    end
    local shotKnockdown = finalize("knockdownMod", effective.knockdownMod)
    local shotPushBack = finalize("pushBackMod", effective.pushBackMod)
    local kdPercent = tonumber(effects.knockdownPercent) or 0
    if kdPercent ~= 0 then
        shotKnockdown = math.max(0, shotKnockdown * (1 + kdPercent / 100))
    end
    local pbPercent = tonumber(effects.pushBackPercent) or 0
    if pbPercent ~= 0 then
        shotPushBack = math.max(0, shotPushBack * (1 + pbPercent / 100))
    end
    out(name, "shot.minDamage", shotMin)
    out(name, "shot.maxDamage", shotMax)
    out(name, "shot.knockdownMod", shotKnockdown)
    out(name, "shot.pushBackMod", shotPushBack)
end

local cases = {}

local function caseBuild(name, build, previewAmmoType, inject)
    return function()
        runCase(name, build, previewAmmoType, inject)
    end
end

cases.pistol_std_minimal = caseBuild("pistol_std_minimal", {
    platform = "pistol",
    bodyId = "IgstrelBodyPistolStd",
    caliberId = "Pistol",
    mods = {},
    magazines = {},
    batteries = {},
}, "Simple")

cases.pistol_dual_loaded = caseBuild("pistol_dual_loaded", {
    platform = "pistol",
    bodyId = "IgstrelBodyPistolDual",
    caliberId = "Pistol",
    mods = { IgstrelModEmitterEco = true, IgstrelModScope = true },
    magazines = {
        [1] = { magId = "IgstrelMagPistol", ammoType = "Simple", ammo = 5 },
        [2] = { magId = "IgstrelMagPistolExt", ammoType = "Explosive", ammo = 3 },
    },
    batteries = {
        [1] = { batteryId = "NizshiyIgstrel.IgstrelBattery45", charge = 2000 },
    },
}, "Simple")

cases.rifle_std_mods = caseBuild("rifle_std_mods", {
    platform = "rifle",
    bodyId = "IgstrelBodyRifleStd",
    caliberId = "RifleA",
    mods = {
        IgstrelModEmitterTuned = true,
        IgstrelModEmitterAP = true,
        IgstrelModMuzzle = true,
        IgstrelModScope = true,
        IgstrelModStock = true,
    },
    magazines = {
        [1] = { magId = "IgstrelMagRifleA", ammoType = "Simple", ammo = 3 },
    },
    batteries = {
        [1] = { batteryId = "NizshiyIgstrel.IgstrelBattery30", charge = 1500 },
    },
}, "ArmorPiercing")

cases.rifle_dual_full = caseBuild("rifle_dual_full", {
    platform = "rifle",
    bodyId = "IgstrelBodyRifleDual",
    caliberId = "RifleB",
    fireMode = "Auto",
    mods = {
        IgstrelModEmitterTuned = true,
        IgstrelModCoilOverdrive = true,
        IgstrelModStabilizer = true,
        IgstrelModCaliberRifleB = true,
        IgstrelModMuzzle = true,
        IgstrelModScope = true,
        IgstrelModStock = true,
    },
    magazines = {
        [1] = { magId = "IgstrelMagRifleB", ammoType = "Simple", ammo = 2 },
        [2] = { magId = "IgstrelMagRifleB", ammoType = "ArmorPiercing", ammo = 3 },
    },
    batteries = {
        [1] = { batteryId = "NizshiyIgstrel.IgstrelBattery45", charge = 1000 },
        [2] = { batteryId = "NizshiyIgstrel.IgstrelBattery15", charge = 0 },
    },
}, "Explosive")

local function injectEdgeMod()
    IgstrelMods.LIST.TestEdgeMod = {
        id = "TestEdgeMod",
        nameKey = "IGUI_Test",
        itemType = "NizshiyIgstrel.TestEdgeMod",
        weight = 0.1,
        slotType = "mod",
        branch = "test",
        requiresAll = {},
        requiresAny = {},
        conflicts = {},
        modifiers = {
            energyPercent = -95,
            energyFlat = -50,
            weightPercent = -80,
            weightFlat = -2.0,
            damagePercent = -110,
            hitChancePercent = 200,
            critChancePercent = -150,
            critDamagePercent = -100,
            recoilDelayPercent = -100,
            aimingTimePercent = -100,
            spreadPercent = 100,
            noisePercent = -100,
            rangePercent = -100,
        },
        grants = {},
        stationPrice = 0,
    }
    table.insert(IgstrelMods.ORDER, "TestEdgeMod")
end

cases.rifle_dual_edge = caseBuild("rifle_dual_edge", {
    platform = "rifle",
    bodyId = "IgstrelBodyRifleDual",
    caliberId = "RifleA",
    mods = { TestEdgeMod = true },
    magazines = {},
    batteries = {},
}, "Simple", injectEdgeMod)

local name = CASE
local fn = cases[name]
if not fn then
    error("unknown case: " .. tostring(name))
end
fn()
