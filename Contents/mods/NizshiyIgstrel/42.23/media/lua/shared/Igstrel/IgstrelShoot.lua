-- Nizshiy: Igstrel - shot gate and server-side shot execution (Mod-1).
-- Uses vanilla ranged attack as transport (Mod-0, D1):
--   ISReloadWeaponAction.canShoot -> our gate (magazine + energy)
--   Events.OnWeaponSwingHitPoint -> our shot execution instead of vanilla onShoot.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"
require "Igstrel/IgstrelAmmo"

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
    if weapon:isJammed() then
        return false, "jammed"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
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

-- Server-side shot execution: consume one round and energy once.
function IgstrelShoot.performShot(player, weapon)
    local ok, reason, detail = IgstrelShoot.checkCanFire(weapon)
    if not ok then
        return { ok = false, reason = reason }
    end

    local state = detail.state
    local plan = detail.plan
    local slotType = detail.slotType

    if not IgstrelEnergy.applyShot(weapon, plan) then
        return { ok = false, reason = "energy_apply_failed" }
    end

    local ammoType, magData, consumeError = IgstrelMagazines.consumeRound(weapon, slotType)
    if consumeError then
        return { ok = false, reason = consumeError }
    end

    if state.dualMode == "alternate" then
        if slotType == IgstrelMagazines.SLOT_PRIMARY then
            state.dualNext = "secondary"
        else
            state.dualNext = "primary"
        end
        weapon:getModData().Igstrel = state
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
        .. " dualMode=" .. tostring(state.dualMode)
        .. " dualNext=" .. tostring(state.dualNext))

    return {
        ok = true,
        slotType = slotType,
        ammoType = ammoType,
        cost = plan.cost,
        allocations = plan.allocations,
        ammoLeft = magData.ammo,
        magCapacity = magData.capacity,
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
