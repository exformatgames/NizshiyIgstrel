-- Nizshiy: Igstrel - shot gate and server-side shot execution (schema v2).
-- Uses vanilla ranged attack as transport (Mod-0, D1):
--   ISReloadWeaponAction.canShoot -> our gate (fire mode + jam + magazine + energy)
--   Events.OnWeaponSwingHitPoint -> our shot execution instead of vanilla onShoot.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelStats"
require "Igstrel/IgstrelImpact"

IgstrelShoot = IgstrelShoot or {}

local function log(message)
    if IgstrelConfig.DEBUG then
        IgstrelConfig.log(message)
    end
end

IgstrelShoot.log = log

-- Full validation with details (server-side path and local check fallback).
function IgstrelShoot.checkCanFire(weapon)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_igstrel"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    if weapon:isJammed() then
        return false, "jammed"
    end
    if state.fireMode == "Safe" or not IgstrelStats.isFireModeSupported(state, state.fireMode) then
        return false, "fire_mode_not_supported"
    end
    local magOk, slotType, mag, magData, magReason = IgstrelMagazines.getActive(weapon, state)
    if not magOk then
        return false, magReason or "no_magazine"
    end
    local plan = IgstrelEnergy.planShot(weapon)
    if not plan.ok then
        return false, plan.reason or "not_enough_energy"
    end
    return true, "ok", {
        state = state,
        slotType = slotType,
        mag = mag,
        magData = magData,
        plan = plan,
    }
end

local function snapshotCanFire(weapon)
    if not isClient() then
        return nil
    end
    if IgstrelClient == nil or type(IgstrelClient) ~= "table" then
        return nil
    end
    if type(IgstrelClient.getSnapshot) ~= "function" then
        return nil
    end
    return IgstrelClient.getSnapshot(weapon)
end

-- Boolean gate used by ISReloadWeaponAction.canShoot (client and server).
function IgstrelShoot.canFire(weapon)
    local snapshot = snapshotCanFire(weapon)
    if snapshot then
        if snapshot.canFire then
            return true, "ok"
        end
        return false, snapshot.reason or "blocked"
    end
    local ok, reason = IgstrelShoot.checkCanFire(weapon)
    return ok, reason
end

-- Chance to jam depends on the weapon only (vanilla JamGunChance, percent).
function IgstrelShoot.rollJam(weapon)
    if not weapon or type(weapon.getJamGunChance) ~= "function" then
        return false
    end
    local ok, chance = pcall(function()
        return weapon:getJamGunChance()
    end)
    if not ok or type(chance) ~= "number" or chance <= 0 then
        return false
    end
    -- PZ Lua has no math.random; use the engine RNG (ZombRandFloat(0..100) or ZombRand(100)).
    local roll = nil
    if type(ZombRandFloat) == "function" then
        roll = ZombRandFloat(0.0, 100.0)
    elseif type(ZombRand) == "function" then
        roll = ZombRand(100)
    else
        return false
    end
    return roll < chance
end

local function returnRoundToPlayer(player, state, ammoType)
    if not player or not state or not ammoType then
        return false
    end
    local itemType = IgstrelAmmo.getItemType(state.caliberId, ammoType)
    if not itemType then
        return false
    end
    local inventory = player:getInventory()
    if inventory then
        local ok, item = pcall(function()
            return inventory:AddItem(itemType)
        end)
        if ok and item then
            return true
        end
    end
    local square = nil
    if type(player.getCurrentSquare) == "function" then
        local ok, value = pcall(function()
            return player:getCurrentSquare()
        end)
        if ok then
            square = value
        end
    end
    if square and type(square.AddWorldInventoryItem) == "function" then
        local ok = pcall(function()
            square:AddWorldInventoryItem(itemType, 0.5, 0.5, 0)
        end)
        return ok
    end
    return false
end

-- Server-side shot execution: consume one round and energy once.
function IgstrelShoot.performShot(player, weapon)
    local ok, reason, detail = IgstrelShoot.checkCanFire(weapon)
    if not ok then
        return { ok = false, reason = reason }
    end

    local state = detail.state
    local plan = detail.plan
    local slotType = detail.slotType

    -- Feeding jam: round is spent without a shot and returned to the player
    -- (inventory, or the ground when the inventory is full). No energy cost.
    if IgstrelShoot.rollJam(weapon) then
        local ammoType, magData, consumeError = IgstrelMagazines.consumeRound(weapon, slotType)
        if consumeError then
            return { ok = false, reason = consumeError }
        end
        weapon:setJammed(true)
        local returned = returnRoundToPlayer(player, state, ammoType)
        log("shot jammed weapon=" .. tostring(weapon:getFullType())
            .. " slot=" .. tostring(slotType)
            .. " ammoType=" .. tostring(ammoType)
            .. " returned=" .. tostring(returned)
            .. " ammoLeft=" .. tostring(magData and magData.ammo or 0))
        return {
            ok = false,
            reason = "jammed",
            jamOccurred = true,
            slotType = slotType,
            ammoType = ammoType,
            ammoLeft = magData and magData.ammo or 0,
        }
    end

    if not IgstrelEnergy.applyShot(weapon, plan) then
        return { ok = false, reason = "energy_apply_failed" }
    end

    local ammoType, magData, consumeError = IgstrelMagazines.consumeRound(weapon, slotType)
    if consumeError then
        return { ok = false, reason = consumeError }
    end

    IgstrelMagazines.advanceCycle(weapon, state, slotType)

    -- Per-shot ammo effect context (temporary weapon modifiers + hit effects).
    if IgstrelImpact ~= nil and type(IgstrelImpact.beginShot) == "function" then
        IgstrelImpact.beginShot(player, weapon, ammoType, state)
    end

    local builtin = state.builtInBattery
    local allocationText = {}
    for _, allocation in ipairs(plan.allocations) do
        table.insert(allocationText, tostring(allocation.id) .. ":" .. tostring(allocation.amount))
    end

    log("shot weapon=" .. tostring(weapon:getFullType())
        .. " slot=" .. tostring(slotType)
        .. " ammoType=" .. tostring(ammoType)
        .. " ammoLeft=" .. tostring(magData.ammo) .. "/" .. tostring(magData.capacity)
        .. " cost=" .. tostring(plan.cost)
        .. " alloc={" .. table.concat(allocationText, ",") .. "}"
        .. " builtin=" .. tostring(builtin.charge) .. "/" .. tostring(builtin.capacity)
        .. " fireMode=" .. tostring(state.fireMode)
        .. " magSelection=" .. tostring(state.magazineSelection)
        .. " activeMagSlot=" .. tostring(state.activeMagSlot)
        .. " cycleNextSlot=" .. tostring(state.cycleNextSlot))

    return {
        ok = true,
        slotType = slotType,
        ammoType = ammoType,
        cost = plan.cost,
        allocations = plan.allocations,
        ammoLeft = magData.ammo,
        magCapacity = magData.capacity,
        activeMagSlot = state.activeMagSlot,
        cycleNextSlot = state.cycleNextSlot,
    }
end

-- Dispatcher target for Events.OnWeaponSwingHitPoint for Igstrel weapons.
function IgstrelShoot.onWeaponSwingHitPoint(player, weapon)
    if not IgstrelState.isWeapon(weapon) then
        return nil
    end
    if isClient() then
        -- Multiplayer client: state changes only on the server (D3).
        return nil
    end
    local result = IgstrelShoot.performShot(player, weapon)
    if not result.ok then
        log("shot blocked weapon=" .. tostring(weapon:getFullType())
            .. " reason=" .. tostring(result.reason))
    end
    if IgstrelServer ~= nil and type(IgstrelServer) == "table"
        and type(IgstrelServer.onShotApplied) == "function" then
        IgstrelServer.onShotApplied(player, weapon, result)
    end
    return result
end

return IgstrelShoot
