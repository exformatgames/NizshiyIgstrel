-- Nizshiy: Igstrel - server-side entry point and authoritative state changes (v2).
-- Loaded on dedicated server and in singleplayer (server Lua context).
-- Client -> server commands (D3):
--   sendClientCommand(player, "Igstrel", command, args)
--   -> Events.OnClientCommand -> IgstrelServer.handleClientCommand(player, command, args)
--   -> server applies/validates -> snapshot back to client (OnServerCommand "state" in MP,
--      direct IgstrelClient.onServerState in singleplayer).
-- In singleplayer the client Lua calls handleClientCommand directly (same Lua state).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelMagazineTypes"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelEconomy"
require "Igstrel/IgstrelInstall"
require "Igstrel/IgstrelStation"
require "Igstrel/IgstrelContent"
require "Igstrel/IgstrelPacks"
require "Igstrel/IgstrelStats"
require "Igstrel/IgstrelShoot"
require "Igstrel/IgstrelHooks"

IgstrelServer = IgstrelServer or {}

if IgstrelServer.booted then
    return IgstrelServer
end
IgstrelServer.booted = true

-- Generated content packs register their tables in shared Lua. Merge them
-- before any base data is used or validated.
IgstrelPacks.apply()

local MOD_ID = IgstrelConfig.MOD_ID

local function log(message)
    IgstrelConfig.log(message)
end

IgstrelServer.log = log

-- Shallow-only recursive copy of serializable values (numbers, strings, booleans, tables).
function IgstrelServer.copyValue(value)
    if type(value) ~= "table" then
        return value
    end
    local copy = {}
    for key, nested in pairs(value) do
        copy[key] = IgstrelServer.copyValue(nested)
    end
    return copy
end

-- Find an item in the player's inventory (top level or inside bags) by ID.
function IgstrelServer.findInventoryItem(player, itemId)
    if not player or itemId == nil then
        return nil
    end
    local inventory = player:getInventory()
    if not inventory then
        return nil
    end
    local item = nil
    if type(inventory.getItemById) == "function" then
        local ok, value = pcall(function()
            return inventory:getItemById(itemId)
        end)
        if ok then
            item = value
        end
    end
    if not item and type(inventory.getItemWithIDRecursiv) == "function" then
        local ok, value = pcall(function()
            return inventory:getItemWithIDRecursiv(itemId)
        end)
        if ok then
            item = value
        end
    end
    if not item and type(inventory.getItemWithID) == "function" then
        local ok, value = pcall(function()
            return inventory:getItemWithID(itemId)
        end)
        if ok then
            item = value
        end
    end
    return item
end

-- Recompute and apply stats, fire mode, carrier weight and magazine weights.
function IgstrelServer.reapplyWeapon(player, weapon)
    if not weapon or not IgstrelState.isWeapon(weapon) then
        return nil
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return nil
    end
    IgstrelStats.apply(weapon, state, nil, player)
    local count = IgstrelState.getMagSlotCount(state)
    for index = 1, count do
        local slotType = IgstrelConfig.magSlotType(index)
        local mag = IgstrelMagazines.getSlot(weapon, slotType)
        if mag then
            IgstrelMagazines.normalize(mag)
        end
    end
    return state
end

function IgstrelServer.buildSnapshot(weapon)
    local state = IgstrelState.normalize(weapon)
    local mags = {}
    local batteries = {}
    local activeSlot = nil
    local activeData = nil
    local magOk = false
    local magReason = nil
    local cost = IgstrelConfig.BASE_SHOT_COST
    local plan = nil

    if state then
        local magCount = IgstrelState.getMagSlotCount(state)
        for index = 1, magCount do
            local slotType = IgstrelConfig.magSlotType(index)
            local mag = IgstrelMagazines.getSlot(weapon, slotType)
            if mag then
                local data = IgstrelMagazines.peek(mag)
                if data then
                    mags[slotType] = IgstrelServer.copyValue(data)
                end
            end
        end

        local batteryCount = IgstrelState.getBatterySlotCount(state)
        for index = 1, batteryCount do
            local slotType = IgstrelConfig.batterySlotType(index)
            local part = IgstrelInstall.getBatteryPart(weapon, slotType)
            if part then
                local info = IgstrelEnergy.readBattery(part)
                if info then
                    batteries[slotType] = {
                        capacity = info.capacity,
                        charge = info.charge,
                    }
                end
            end
        end

        cost = IgstrelEnergy.getShotCost(weapon)
        plan = IgstrelEnergy.planShot(weapon)
        local slot
        magOk, slot, _, activeData, magReason = IgstrelMagazines.getActive(weapon, state)
        activeSlot = magOk and slot or nil
        if activeData then
            activeData = IgstrelServer.copyValue(activeData)
        end
    end

    local jammed = false
    if type(weapon.isJammed) == "function" then
        local ok, value = pcall(function()
            return weapon:isJammed()
        end)
        jammed = ok and value == true
    end

    local canFire = true
    local reason = nil
    if not state then
        canFire = false
        reason = "no_state"
    elseif jammed then
        canFire = false
        reason = "jammed"
    elseif state.fireMode == "Safe" or not IgstrelStats.isFireModeSupported(state, state.fireMode) then
        canFire = false
        reason = "fire_mode_not_supported"
    elseif not magOk then
        canFire = false
        reason = magReason or "no_magazine"
    elseif not plan or not plan.ok then
        canFire = false
        reason = (plan and plan.reason) or "not_enough_energy"
    end

    local finalWeight = 0
    if type(weapon.getWeight) == "function" then
        local ok, value = pcall(function()
            return weapon:getWeight()
        end)
        if ok and type(value) == "number" then
            finalWeight = value
        end
    end

    return {
        weaponId = weapon:getID(),
        state = state and IgstrelServer.copyValue(state) or nil,
        mags = mags,
        batteries = batteries,
        activeSlot = activeSlot,
        activeData = activeData,
        magOk = magOk,
        cost = cost,
        finalWeight = finalWeight,
        jammed = jammed,
        canFire = canFire,
        reason = reason,
    }
end

-- Send current weapon snapshot to the client (direct call in SP, network in MP).
function IgstrelServer.pushState(player, weapon)
    if not player or not weapon or not IgstrelState.isWeapon(weapon) then
        return
    end
    IgstrelServer.reapplyWeapon(player, weapon)
    local snapshot = IgstrelServer.buildSnapshot(weapon)
    if IgstrelClient ~= nil and type(IgstrelClient) == "table"
        and type(IgstrelClient.onServerState) == "function" then
        IgstrelClient.onServerState(snapshot)
    elseif type(sendServerCommand) == "function" then
        sendServerCommand(player, MOD_ID, "state", snapshot)
    end
end

function IgstrelServer.pushStationState(player)
    if not player then
        return
    end
    local payload = {
        credits = IgstrelEconomy.getCredits(player),
    }
    if IgstrelClient ~= nil and type(IgstrelClient) == "table"
        and type(IgstrelClient.onStationState) == "function" then
        IgstrelClient.onStationState(payload)
    elseif type(sendServerCommand) == "function" then
        sendServerCommand(player, MOD_ID, "stationState", payload)
    end
end

local function checkStationArgs(player, args)
    if not args then
        return false
    end
    return IgstrelStation.isNearbyStation(player, args.x, args.y, args.z)
end

-- Authoritative command handler. Invoked from OnClientCommand in MP and
-- directly from client Lua in singleplayer.
function IgstrelServer.handleClientCommand(player, command, args)
    if not player then
        return false, "bad_args"
    end
    if type(args) ~= "table" then
        args = {}
    end
    local ok, result, detail = pcall(function()
        return IgstrelServer.dispatchCommand(player, command, args)
    end)
    if not ok then
        log("command error command=" .. tostring(command) .. " error=" .. tostring(result))
        return false, "error"
    end
    return result, detail
end

function IgstrelServer.dispatchCommand(player, command, args)
    if command == "swapMagByR" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("swapMagByR rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local ok, reason, slotType, newMag = IgstrelMagazines.swapByR(player, weapon)
        if not ok then
            log("swapMagByR rejected weapon=" .. tostring(weapon:getFullType())
                .. " reason=" .. tostring(reason))
            IgstrelServer.pushState(player, weapon)
            return false, reason
        end
        local newData = newMag and IgstrelMagazines.peek(newMag) or nil
        log("swapMagByR weapon=" .. tostring(weapon:getFullType())
            .. " slot=" .. tostring(slotType)
            .. " reason=" .. tostring(reason)
            .. " mag=" .. tostring(newMag and newMag:getFullType() or "none")
            .. " ammo=" .. tostring(newData and newData.ammo or 0))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "swapMag" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("swapMag rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local state = IgstrelState.normalize(weapon)
        local slotType = IgstrelMagazines.slotFromName(args.slot)
        local slotIndex = slotType and IgstrelMagazines.slotIndex(slotType) or nil
        if not slotType or not slotIndex or slotIndex > IgstrelMagazines.getSlotCount(state) then
            return false, "no_magazine_slot"
        end
        local current = IgstrelMagazines.getSlot(weapon, slotType)
        if current then
            local canDetach, detachReason = IgstrelMagazines.canDetachFromSlot(weapon, state, slotType)
            if not canDetach then
                log("swapMag rejected: cannot detach current magazine slot=" .. tostring(slotType)
                    .. " reason=" .. tostring(detachReason))
                return false, detachReason or "magazine_not_empty"
            end
        end
        local mag = IgstrelServer.findInventoryItem(player, args.magId)
        if not IgstrelMagazines.isMagazine(mag) then
            log("swapMag rejected: magazine not found id=" .. tostring(args.magId))
            return false, "magazine_not_found"
        end
        local magCaliber = IgstrelMagazines.getCaliber(mag)
        if magCaliber ~= state.caliberId then
            log("swapMag rejected: caliber mismatch magazine=" .. tostring(magCaliber)
                .. " weapon=" .. tostring(state.caliberId))
            return false, "wrong_caliber"
        end
        if current then
            local detached, detachError = IgstrelMagazines.detachToInventory(player, weapon, slotType)
            if not detached then
                log("swapMag rejected: detach failed reason=" .. tostring(detachError))
                return false, detachError or "detach_failed"
            end
        end
        local attached, attachError = IgstrelMagazines.attachFromInventory(player, weapon, mag, slotType)
        if not attached then
            log("swapMag rejected: attach failed reason=" .. tostring(attachError))
            if current then
                IgstrelMagazines.attachFromInventory(player, weapon, current, slotType)
            end
            IgstrelServer.pushState(player, weapon)
            return false, attachError or "attach_failed"
        end
        local newData = IgstrelMagazines.peek(mag)
        log("swapMag weapon=" .. tostring(weapon:getFullType())
            .. " slot=" .. tostring(slotType)
            .. " mag=" .. tostring(mag:getFullType())
            .. " ammo=" .. tostring(newData and newData.ammo or 0)
            .. "/" .. tostring(newData and newData.capacity or 0)
            .. " ammoType=" .. tostring(newData and newData.ammoType))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "removeMag" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("removeMag rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local state = IgstrelState.normalize(weapon)
        local slotType = IgstrelMagazines.slotFromName(args.slot)
        local slotIndex = slotType and IgstrelMagazines.slotIndex(slotType) or nil
        if not slotType or not slotIndex or slotIndex > IgstrelMagazines.getSlotCount(state) then
            return false, "no_magazine_slot"
        end
        local current = IgstrelMagazines.getSlot(weapon, slotType)
        if not current then
            return false, "no_magazine"
        end
        local canDetach, detachReason = IgstrelMagazines.canDetachFromSlot(weapon, state, slotType)
        if not canDetach then
            log("removeMag rejected: slot=" .. tostring(slotType)
                .. " reason=" .. tostring(detachReason))
            return false, detachReason or "magazine_not_empty"
        end
        local detached, detachError = IgstrelMagazines.detachToInventory(player, weapon, slotType)
        if not detached then
            log("removeMag rejected: detach failed reason=" .. tostring(detachError))
            return false, detachError or "detach_failed"
        end
        log("removeMag weapon=" .. tostring(weapon:getFullType())
            .. " slot=" .. tostring(slotType)
            .. " mag=" .. tostring(detached:getFullType()))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "setMagazineSelection" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local ok, reason = IgstrelInstall.setMagazineSelection(weapon, args.mode)
        if not ok then
            log("setMagazineSelection rejected weapon=" .. tostring(weapon:getFullType())
                .. " mode=" .. tostring(args.mode) .. " reason=" .. tostring(reason))
            return false, reason
        end
        log("setMagazineSelection weapon=" .. tostring(weapon:getFullType())
            .. " mode=" .. tostring(args.mode))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "setActiveMagSlot" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local ok, reason = IgstrelInstall.setActiveMagSlot(weapon, args.slotIndex or args.slot)
        if not ok then
            log("setActiveMagSlot rejected weapon=" .. tostring(weapon:getFullType())
                .. " slot=" .. tostring(args.slotIndex) .. " reason=" .. tostring(reason))
            return false, reason
        end
        log("setActiveMagSlot weapon=" .. tostring(weapon:getFullType())
            .. " slot=" .. tostring(args.slotIndex))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "setFireMode" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local ok, reason = IgstrelInstall.setFireMode(weapon, args.mode)
        if not ok then
            log("setFireMode rejected weapon=" .. tostring(weapon:getFullType())
                .. " mode=" .. tostring(args.mode) .. " reason=" .. tostring(reason))
            IgstrelServer.pushState(player, weapon)
            return false, reason
        end
        log("setFireMode weapon=" .. tostring(weapon:getFullType()) .. " mode=" .. tostring(args.mode))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "toggleFireMode" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local ok, reason, mode = IgstrelInstall.toggleFireMode(weapon)
        if not ok then
            log("toggleFireMode rejected weapon=" .. tostring(weapon:getFullType())
                .. " reason=" .. tostring(reason))
            return false, reason
        end
        log("toggleFireMode weapon=" .. tostring(weapon:getFullType()) .. " mode=" .. tostring(mode))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "swapBody" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("swapBody rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local bodyItem = IgstrelServer.findInventoryItem(player, args.bodyItemId)
        local ok, reason, detail = IgstrelInstall.swapBody(player, weapon, bodyItem, args.mode)
        if not ok then
            log("swapBody rejected weapon=" .. tostring(weapon:getFullType())
                .. " bodyItemId=" .. tostring(args.bodyItemId)
                .. " mode=" .. tostring(args.mode)
                .. " reason=" .. tostring(reason) .. " detail=" .. tostring(detail))
            IgstrelServer.pushState(player, weapon)
            return false, reason
        end
        local state = IgstrelState.normalize(weapon)
        log("swapBody weapon=" .. tostring(weapon:getFullType())
            .. " body=" .. tostring(state and state.bodyId)
            .. " caliber=" .. tostring(state and state.caliberId)
            .. " mode=" .. tostring(args.mode))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "debugGiveBody" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local body = IgstrelBodies.get(args.bodyId)
        if not body then
            return false, "unknown_body"
        end
        local item = player:getInventory():AddItem(body.itemType)
        if not item then
            return false, "add_failed"
        end
        IgstrelInstall.normalizeBodyItem(item, body.id)
        log("debugGiveBody type=" .. tostring(body.itemType) .. " id=" .. tostring(item:getID()))
        return true, "ok"
    elseif command == "debugGiveMod" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local mod = IgstrelMods.get(args.modId)
        if not mod then
            return false, "unknown_mod"
        end
        local item = player:getInventory():AddItem(mod.itemType)
        if not item then
            return false, "add_failed"
        end
        log("debugGiveMod mod=" .. tostring(mod.id) .. " type=" .. tostring(mod.itemType)
            .. " id=" .. tostring(item:getID()))
        return true, "ok"
    elseif command == "sync" then
        -- Refresh magazine/battery weights in the inventory as well.
        IgstrelMagazines.forEachInventoryItem(player, function(item)
            if IgstrelMagazines.isMagazine(item) then
                IgstrelMagazines.normalize(item)
            elseif IgstrelInstall.isBatteryItem(item) then
                IgstrelInstall.normalizeBattery(item)
            end
        end)
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if IgstrelState.isWeapon(weapon) then
            IgstrelServer.pushState(player, weapon)
            return true, "ok"
        end
        if args.weaponId == nil then
            -- Inventory-wide sync (e.g. on game start before any weapon is found).
            return true, "ok"
        end
        return false, "weapon_not_found"
    elseif command == "installMod" or command == "removeMod" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log(tostring(command) .. " rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local mode = args.mode
        local ok, reason, detail
        if command == "installMod" then
            ok, reason, detail = IgstrelInstall.install(weapon, args.modId, mode, player)
        else
            ok, reason, detail = IgstrelInstall.remove(weapon, args.modId, mode, player)
        end
        if not ok then
            log(tostring(command) .. " rejected weapon=" .. tostring(weapon:getFullType())
                .. " mod=" .. tostring(args.modId) .. " mode=" .. tostring(mode)
                .. " reason=" .. tostring(reason) .. " detail=" .. tostring(detail))
            IgstrelServer.pushState(player, weapon)
            return false, reason
        end
        local state = IgstrelState.normalize(weapon)
        log(tostring(command) .. " weapon=" .. tostring(weapon:getFullType())
            .. " mod=" .. tostring(args.modId) .. " mode=" .. tostring(mode)
            .. " cost=" .. tostring(IgstrelEnergy.getShotCost(weapon))
            .. " installed=" .. tostring(state and state.mods and state.mods[args.modId] == true))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "attachBattery" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("attachBattery rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local battery = IgstrelServer.findInventoryItem(player, args.batteryId)
        local inCombat = IgstrelInstall.isInCombat(player)
        local ok, reason = IgstrelInstall.attachBattery(player, weapon, args.slot, battery, inCombat)
        if not ok then
            log("attachBattery rejected weapon=" .. tostring(weapon:getFullType())
                .. " slot=" .. tostring(args.slot)
                .. " reason=" .. tostring(reason)
                .. " inCombat=" .. tostring(inCombat))
            IgstrelServer.pushState(player, weapon)
            return false, reason
        end
        local info = IgstrelEnergy.readBattery(battery)
        log("attachBattery weapon=" .. tostring(weapon:getFullType())
            .. " slot=" .. tostring(args.slot)
            .. " battery=" .. tostring(battery:getFullType())
            .. " charge=" .. tostring(info and info.charge or 0) .. "/" .. tostring(info and info.capacity or 0)
            .. " inCombat=" .. tostring(inCombat))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "detachBattery" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("detachBattery rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local inCombat = IgstrelInstall.isInCombat(player)
        local part, reason = IgstrelInstall.detachBattery(player, weapon, args.slot, inCombat)
        if not part then
            log("detachBattery rejected weapon=" .. tostring(weapon:getFullType())
                .. " slot=" .. tostring(args.slot)
                .. " reason=" .. tostring(reason)
                .. " inCombat=" .. tostring(inCombat))
            IgstrelServer.pushState(player, weapon)
            return false, reason
        end
        log("detachBattery weapon=" .. tostring(weapon:getFullType())
            .. " slot=" .. tostring(args.slot)
            .. " battery=" .. tostring(part:getFullType())
            .. " inCombat=" .. tostring(inCombat))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "placeStation" then
        local item = IgstrelServer.findInventoryItem(player, args.itemId)
        if not item then
            log("placeStation rejected: item not found id=" .. tostring(args.itemId))
            return false, "item_not_found"
        end
        local ok, reason, obj = IgstrelStation.placeStation(player, item)
        if not ok then
            log("placeStation rejected: reason=" .. tostring(reason))
            return false, reason
        end
        local square = obj and obj:getSquare() or nil
        log("placeStation x=" .. tostring(square and square:getX() or "?")
            .. " y=" .. tostring(square and square:getY() or "?")
            .. " z=" .. tostring(square and square:getZ() or "?"))
        return true, "ok"
    elseif command == "stationSync" then
        IgstrelServer.pushStationState(player)
        return true, "ok"
    elseif command == "stationChargeBuiltin" then
        if not checkStationArgs(player, args) then
            log("stationChargeBuiltin rejected: station not found or too far")
            return false, "station_required"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local ok, reason, cost, charged = IgstrelStation.chargeBuiltin(player, weapon)
        log("stationChargeBuiltin weapon=" .. tostring(weapon:getFullType())
            .. " ok=" .. tostring(ok) .. " reason=" .. tostring(reason)
            .. " charged=" .. tostring(charged) .. " cost=" .. tostring(cost)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushState(player, weapon)
        IgstrelServer.pushStationState(player)
        return ok, reason
    elseif command == "stationChargeBattery" then
        if not checkStationArgs(player, args) then
            log("stationChargeBattery rejected: station not found or too far")
            return false, "station_required"
        end
        local battery = IgstrelServer.findInventoryItem(player, args.batteryId)
        local ok, reason, cost, charged = IgstrelStation.chargeBattery(player, battery)
        log("stationChargeBattery ok=" .. tostring(ok) .. " reason=" .. tostring(reason)
            .. " charged=" .. tostring(charged) .. " cost=" .. tostring(cost)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushStationState(player)
        return ok, reason
    elseif command == "stationLoadMag" then
        if not checkStationArgs(player, args) then
            log("stationLoadMag rejected: station not found or too far")
            return false, "station_required"
        end
        local mag = IgstrelServer.findInventoryItem(player, args.magId)
        if not IgstrelMagazines.isMagazine(mag) then
            return false, "magazine_not_found"
        end
        local loaded, reason, cost, created = IgstrelStation.loadMagazine(player, mag, args.ammoType)
        if mag then
            IgstrelMagazines.normalize(mag)
        end
        log("stationLoadMag mag=" .. tostring(mag:getFullType())
            .. " type=" .. tostring(args.ammoType)
            .. " loaded=" .. tostring(loaded) .. " created=" .. tostring(created)
            .. " cost=" .. tostring(cost) .. " reason=" .. tostring(reason)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushStationState(player)
        return (loaded or 0) > 0, reason
    elseif command == "stationBuy" then
        if not checkStationArgs(player, args) then
            log("stationBuy rejected: station not found or too far")
            return false, "station_required"
        end
        local ok, reason, price = IgstrelStation.buyItem(player, args.itemType)
        log("stationBuy item=" .. tostring(args.itemType)
            .. " ok=" .. tostring(ok) .. " reason=" .. tostring(reason)
            .. " price=" .. tostring(price)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushStationState(player)
        return ok, reason
    elseif command == "stationSell" then
        if not checkStationArgs(player, args) then
            log("stationSell rejected: station not found or too far")
            return false, "station_required"
        end
        local item = IgstrelServer.findInventoryItem(player, args.itemId)
        local ok, reason, price = IgstrelStation.sellItem(player, item)
        log("stationSell ok=" .. tostring(ok) .. " reason=" .. tostring(reason)
            .. " price=" .. tostring(price)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushStationState(player)
        return ok, reason
    elseif command == "stationRepair" then
        if not checkStationArgs(player, args) then
            log("stationRepair rejected: station not found or too far")
            return false, "station_required"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local ok, reason, cost, repaired = IgstrelStation.repair(player, weapon)
        log("stationRepair weapon=" .. tostring(weapon:getFullType())
            .. " ok=" .. tostring(ok) .. " reason=" .. tostring(reason)
            .. " repaired=" .. tostring(repaired) .. " cost=" .. tostring(cost)
            .. " condition=" .. tostring(weapon:getCondition()) .. "/" .. tostring(weapon:getConditionMax())
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushState(player, weapon)
        IgstrelServer.pushStationState(player)
        return ok, reason
    elseif command == "stationModAction" then
        if not checkStationArgs(player, args) then
            log("stationModAction rejected: station not found or too far")
            return false, "station_required"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local ok, reason, detail
        local cost = 0
        if args.action == "remove" then
            ok, reason, detail = IgstrelInstall.canRemove(weapon, args.modId, "station", player, true)
            if ok then
                cost = IgstrelEconomy.MOD_REMOVE_PRICE
                if not IgstrelEconomy.canAfford(player, cost) then
                    ok, reason = false, "not_enough_credits"
                else
                    IgstrelEconomy.spendCredits(player, cost)
                    ok, reason, detail = IgstrelInstall.remove(weapon, args.modId, "station", player, true)
                end
            end
        else
            ok, reason, detail = IgstrelInstall.canInstall(weapon, args.modId, "station", player, true)
            if ok then
                local mod = IgstrelMods.LIST[args.modId]
                cost = (mod and tonumber(mod.stationPrice) or 0)
                if cost <= 0 then
                    cost = IgstrelEconomy.MOD_INSTALL_PRICE
                end
                if not IgstrelEconomy.canAfford(player, cost) then
                    ok, reason = false, "not_enough_credits"
                else
                    IgstrelEconomy.spendCredits(player, cost)
                    ok, reason, detail = IgstrelInstall.install(weapon, args.modId, "station", player, true)
                end
            end
        end
        log("stationModAction weapon=" .. tostring(weapon:getFullType())
            .. " mod=" .. tostring(args.modId) .. " action=" .. tostring(args.action)
            .. " ok=" .. tostring(ok) .. " reason=" .. tostring(reason)
            .. " detail=" .. tostring(detail) .. " cost=" .. tostring(cost)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushState(player, weapon)
        IgstrelServer.pushStationState(player)
        return ok, reason
    elseif command == "stationSwapBody" then
        if not checkStationArgs(player, args) then
            log("stationSwapBody rejected: station not found or too far")
            return false, "station_required"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local bodyItem = IgstrelServer.findInventoryItem(player, args.bodyItemId)
        local newBodyId = IgstrelInstall.getBodyIdFromItem(bodyItem)
        local ok, reason, detail = IgstrelInstall.canSwapBody(weapon, newBodyId, "station", player, true)
        local cost = 0
        if ok then
            cost = IgstrelEconomy.BODY_SWAP_PRICE
            if not IgstrelEconomy.canAfford(player, cost) then
                ok, reason = false, "not_enough_credits"
            else
                IgstrelEconomy.spendCredits(player, cost)
                ok, reason, detail = IgstrelInstall.swapBody(player, weapon, bodyItem, "station", true)
            end
        end
        log("stationSwapBody weapon=" .. tostring(weapon:getFullType())
            .. " body=" .. tostring(newBodyId) .. " ok=" .. tostring(ok)
            .. " reason=" .. tostring(reason) .. " detail=" .. tostring(detail)
            .. " cost=" .. tostring(cost)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushState(player, weapon)
        IgstrelServer.pushStationState(player)
        return ok, reason
    elseif command == "debugGiveCredits" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local amount = math.floor(tonumber(args.amount) or 1000)
        IgstrelEconomy.addCredits(player, amount)
        log("debugGiveCredits amount=" .. tostring(amount)
            .. " credits=" .. tostring(IgstrelEconomy.getCredits(player)))
        IgstrelServer.pushStationState(player)
        return true, "ok"
    elseif command == "debugGiveStation" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local item = player:getInventory():AddItem(IgstrelConfig.STATION_ITEM_TYPE)
        if not item then
            return false, "add_failed"
        end
        log("debugGiveStation type=" .. tostring(item:getFullType()) .. " id=" .. tostring(item:getID()))
        return true, "ok"
    elseif command == "debugGiveBattery" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local capacity = tonumber(args.capacity)
        local itemType = capacity and IgstrelConfig.BATTERY_ITEM_BY_CAPACITY[capacity] or nil
        if not itemType then
            return false, "bad_capacity"
        end
        local item = player:getInventory():AddItem(itemType)
        if not item then
            return false, "add_failed"
        end
        local data = IgstrelInstall.normalizeBattery(item)
        log("debugGiveBattery type=" .. tostring(itemType)
            .. " id=" .. tostring(item:getID())
            .. " charge=" .. tostring(data and data.charge or 0) .. "/" .. tostring(data and data.capacity or 0))
        return true, "ok"
    elseif command == "selfTest" then
        local ok, passed, total, message = IgstrelEnergy.selfTest()
        log("selfTest " .. tostring(message))
        return ok, message
    elseif command == "validateContent" then
        local ok, errors, warnings = IgstrelContent.report(log)
        return ok, "errors=" .. tostring(errors) .. " warnings=" .. tostring(warnings)
    elseif command == "debugStatsTest" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local base = IgstrelStats.getStoredBase(weapon) or IgstrelStats.readBase(weapon)
        local testMods = {
            damagePercent = 10,
            recoilDelayPercent = -20,
            aimingTimePercent = -10,
            durabilityPercent = 20,
            wearPercent = 10,
            noisePercent = -10,
            rangePercent = 10,
            hitChancePercent = 5,
            spreadPercent = -10,
            critChancePercent = 10,
            critDamagePercent = 10,
            knockdownPercent = 10,
        }
        local effective = IgstrelStats.computeEffective(base, IgstrelStats.collectModifiers(nil, testMods))
        IgstrelStats.applyEffective(weapon, effective)
        log("statsTest applied"
            .. " recoil=" .. tostring(base.recoilDelay) .. "->" .. tostring(weapon:getRecoilDelay())
            .. " aiming=" .. tostring(base.aimingTime) .. "->" .. tostring(weapon:getAimingTime())
            .. " dmg=" .. tostring(base.minDamage) .. "/" .. tostring(base.maxDamage)
            .. "->" .. tostring(weapon:getMinDamage()) .. "/" .. tostring(weapon:getMaxDamage())
            .. " condMax=" .. tostring(base.conditionMax) .. "->" .. tostring(weapon:getConditionMax())
            .. " cond=" .. tostring(weapon:getCondition())
            .. " radius=" .. tostring(base.soundRadius) .. "->" .. tostring(weapon:getSoundRadius())
            .. " range=" .. tostring(base.maxRange) .. "->" .. tostring(weapon:getMaxRange())
            .. " hit=" .. tostring(base.hitChance) .. "->" .. tostring(weapon:getHitChance()))
        IgstrelStats.applyEffective(weapon, base)
        log("statsTest restored"
            .. " recoil=" .. tostring(weapon:getRecoilDelay())
            .. " aiming=" .. tostring(weapon:getAimingTime())
            .. " dmg=" .. tostring(weapon:getMinDamage()) .. "/" .. tostring(weapon:getMaxDamage())
            .. " condMax=" .. tostring(weapon:getConditionMax())
            .. " cond=" .. tostring(weapon:getCondition())
            .. " radius=" .. tostring(weapon:getSoundRadius())
            .. " range=" .. tostring(weapon:getMaxRange())
            .. " hit=" .. tostring(weapon:getHitChance()))
        local modeState = IgstrelState.normalize(weapon)
        if modeState then
            IgstrelStats.applyFireMode(weapon, modeState)
        end
        local fmBefore = weapon:getFireMode()
        local selectBefore = weapon:isSelectFire()
        local okSet, setErr = pcall(function()
            weapon:setFireMode("Auto")
        end)
        local fmAfter = weapon:getFireMode()
        pcall(function()
            weapon:setFireMode(fmBefore or "Single")
        end)
        log("statsTest fireMode before=" .. tostring(fmBefore)
            .. " selectFire=" .. tostring(selectBefore)
            .. " setAutoOk=" .. tostring(okSet) .. " err=" .. tostring(setErr)
            .. " after=" .. tostring(fmAfter)
            .. " restored=" .. tostring(weapon:getFireMode()))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "debugWeightTest" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local wBefore = weapon:getWeight()
        local carrier = IgstrelStats.getWeightCarrier(weapon)
        local curExtra = carrier and carrier:getWeightModifier() or 0
        local newExtra = curExtra + 1.0
        IgstrelStats.setWeaponExtraWeight(weapon, newExtra, player)
        local expected = IgstrelStats.previewWeight(weapon, IgstrelState.normalize(weapon))
        log("weightTest weapon (+1.0 via carrier) type=" .. tostring(weapon:getFullType())
            .. " weight=" .. tostring(wBefore) .. "->" .. tostring(weapon:getWeight())
            .. " actual=" .. tostring(weapon:getActualWeight())
            .. " carrierExtra=" .. tostring(curExtra) .. "->" .. tostring(newExtra)
            .. " formulaWeight=" .. tostring(expected))
        local items = player:getInventory():getItems()
        local tested = 0
        for i = 0, items:size() - 1 do
            local item = items:get(i)
            if item and IgstrelMagazines.isMagazine(item) then
                local data = IgstrelMagazines.peek(item)
                local mBefore = item:getWeight()
                local mActualBefore = item:getActualWeight()
                local mExpected = data and IgstrelMagazines.getWeightForData(data) or 0
                IgstrelMagazines.applyWeight(item, data)
                log("weightTest magazine id=" .. tostring(item:getID())
                    .. " weight=" .. tostring(mBefore) .. "->" .. tostring(item:getWeight())
                    .. " actual=" .. tostring(mActualBefore) .. "->" .. tostring(item:getActualWeight())
                    .. " expected=" .. tostring(mExpected))
                tested = tested + 1
                if tested >= 1 then
                    break
                end
            end
        end
        if tested == 0 then
            log("weightTest magazine: no magazine in inventory")
        end
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "debugToggleJam" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local newValue = not weapon:isJammed()
        weapon:setJammed(newValue)
        log("toggleJam weapon=" .. tostring(weapon:getFullType()) .. " jammed=" .. tostring(weapon:isJammed()))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "debugGiveMag" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            return false, "weapon_not_found"
        end
        local state = IgstrelState.normalize(weapon)
        local magazineType = args and args.magType
        if magazineType then
            if not IgstrelMagazineTypes.getByItemType(magazineType) then
                log("debugGiveMag rejected: unknown magazine type " .. tostring(magazineType))
                return false, "no_magazine_type"
            end
        elseif state then
            local defs = IgstrelMagazineTypes.listByCaliber(state.caliberId)
            if #defs > 0 then
                magazineType = defs[1].itemType
            end
        end
        if not magazineType then
            return false, "no_magazine_type"
        end
        local item = player:getInventory():AddItem(magazineType)
        if not item then
            return false, "add_failed"
        end
        IgstrelMagazines.normalize(item)
        log("debugGiveMag type=" .. tostring(magazineType)
            .. " id=" .. tostring(item:getID()))
        return true, "ok"
    elseif command == "debugFillMag" then
        if not IgstrelConfig.DEBUG then
            return false, "debug_disabled"
        end
        local mag = IgstrelServer.findInventoryItem(player, args.magId)
        if not IgstrelMagazines.isMagazine(mag) then
            return false, "magazine_not_found"
        end
        if not IgstrelAmmo.TYPES[args.ammoType] then
            return false, "bad_type"
        end
        local data = IgstrelMagazines.normalize(mag)
        data.ammo = data.capacity
        data.ammoType = args.ammoType
        mag:getModData().Igstrel = data
        IgstrelMagazines.applyWeight(mag, data)
        log("debugFillMag mag=" .. tostring(mag:getFullType())
            .. " type=" .. tostring(args.ammoType)
            .. " ammo=" .. tostring(data.ammo) .. "/" .. tostring(data.capacity))
        return true, "ok"
    end
    return false, "unknown_command"
end

-- Called from IgstrelShoot after a shot has been applied on the server.
function IgstrelServer.onShotApplied(player, weapon, result)
    if result and (result.ok or result.jamOccurred) then
        IgstrelServer.pushState(player, weapon)
    end
end

log("server lua-load ok mod=" .. tostring(IgstrelConfig.MOD_ID)
    .. " version=" .. tostring(IgstrelConfig.VERSION)
    .. " isClient=" .. tostring(isClient())
    .. " isServer=" .. tostring(isServer()))

-- Content self-check on load (structural + translations); full report is also
-- available from the debug context menu ("Igstrel: проверить контент").
if IgstrelConfig.DEBUG then
    IgstrelContent.report(log)
end

IgstrelHooks.install()

if Events and Events.OnClientCommand then
    Events.OnClientCommand.Add(function(module, command, player, args)
        if module ~= MOD_ID then
            return
        end
        IgstrelServer.handleClientCommand(player, command, args)
    end)
end

return IgstrelServer
