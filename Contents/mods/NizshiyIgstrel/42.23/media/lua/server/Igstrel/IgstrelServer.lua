-- Nizshiy: Igstrel - server-side entry point and authoritative state changes (Mod-1).
-- Loaded on dedicated server and in singleplayer (server Lua context).
-- Client -> server commands (D3):
--   sendClientCommand(player, "Igstrel", command, args)
--   -> Events.OnClientCommand -> IgstrelServer.handleClientCommand(player, command, args)
--   -> server applies/validates -> snapshot back to client (OnServerCommand "state" in MP,
--      direct IgstrelClient.onServerState in singleplayer).
-- In singleplayer the client Lua calls handleClientCommand directly (same Lua state).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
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
require "Igstrel/IgstrelStats"
require "Igstrel/IgstrelShoot"
require "Igstrel/IgstrelHooks"

IgstrelServer = IgstrelServer or {}

if IgstrelServer.booted then
    return IgstrelServer
end
IgstrelServer.booted = true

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

function IgstrelServer.buildSnapshot(weapon)
    local state = IgstrelState.normalize(weapon)
    local primaryMag = IgstrelMagazines.getSlot(weapon, IgstrelMagazines.SLOT_PRIMARY)
    local secondaryMag = IgstrelMagazines.getSlot(weapon, IgstrelMagazines.SLOT_SECONDARY)
    local magData = primaryMag and IgstrelMagazines.peek(primaryMag) or nil
    local mag2Data = secondaryMag and IgstrelMagazines.peek(secondaryMag) or nil
    local cost = IgstrelEnergy.getShotCost(weapon)
    local plan = IgstrelEnergy.planShot(weapon)
    local magOk, activeSlot, activeMag, activeData, magReason = IgstrelMagazines.getActive(weapon, state)

    local canFire = true
    local reason = nil
    if weapon:isJammed() then
        canFire = false
        reason = "jammed"
    elseif not state then
        canFire = false
        reason = "no_state"
    elseif not magOk then
        canFire = false
        reason = magReason or "no_magazine"
    elseif not plan.ok then
        canFire = false
        reason = plan.reason or "not_enough_energy"
    end

    local batteries = {}
    for _, slotDef in ipairs(IgstrelConfig.BATTERY_SLOTS) do
        local part = IgstrelInstall.getBatteryPart(weapon, slotDef.slot)
        if part then
            local info = IgstrelEnergy.readBattery(part)
            if info then
                batteries[slotDef.slot] = {
                    capacity = info.capacity,
                    charge = info.charge,
                }
            end
        end
    end

    local snapshot = {
        weaponId = weapon:getID(),
        state = IgstrelServer.copyValue(state),
        mag = magData and IgstrelServer.copyValue(magData) or nil,
        mag2 = mag2Data and IgstrelServer.copyValue(mag2Data) or nil,
        activeSlot = activeSlot,
        batteries = batteries,
        hasMagazine = primaryMag ~= nil,
        cost = cost,
        canFire = canFire,
        reason = reason,
    }
    return snapshot
end

-- Send current weapon snapshot to the client (direct call in SP, network in MP).
function IgstrelServer.pushState(player, weapon)
    if not player or not weapon or not IgstrelState.isWeapon(weapon) then
        return
    end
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
    local ok, result = pcall(function()
        return IgstrelServer.dispatchCommand(player, command, args)
    end)
    if not ok then
        log("command error command=" .. tostring(command) .. " error=" .. tostring(result))
        return false, "error"
    end
    return result
end

function IgstrelServer.dispatchCommand(player, command, args)
    if command == "swapMag" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("swapMag rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local state = IgstrelState.normalize(weapon)
        local slotType = IgstrelMagazines.slotFromName(args.slot)
        if IgstrelMagazines.isSecondarySlot(slotType) and not IgstrelMagazines.isDualBody(state) then
            log("swapMag rejected: body does not support dual magazine")
            return false, "dual_not_supported"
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
            -- Try to restore the previous magazine so the slot is not left empty.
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
    elseif command == "setDualMode" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if not IgstrelState.isWeapon(weapon) then
            log("setDualMode rejected: weapon not found id=" .. tostring(args.weaponId))
            return false, "weapon_not_found"
        end
        local ok, reason = IgstrelInstall.setDualMode(weapon, args.mode)
        if not ok then
            log("setDualMode rejected weapon=" .. tostring(weapon:getFullType())
                .. " mode=" .. tostring(args.mode) .. " reason=" .. tostring(reason))
            return false, reason
        end
        log("setDualMode weapon=" .. tostring(weapon:getFullType()) .. " mode=" .. tostring(args.mode))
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
    elseif command == "sync" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if IgstrelState.isWeapon(weapon) then
            IgstrelServer.pushState(player, weapon)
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
        local base = IgstrelStats.readBase(weapon)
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
        -- FireMode probe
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
        log("weightTest weapon (+1.0 via carrier) type=" .. tostring(weapon:getFullType())
            .. " weight=" .. tostring(wBefore) .. "->" .. tostring(weapon:getWeight())
            .. " actual=" .. tostring(weapon:getActualWeight())
            .. " carrierExtra=" .. tostring(curExtra) .. "->" .. tostring(newExtra))
        local items = player:getInventory():getItems()
        local tested = 0
        for i = 0, items:size() - 1 do
            local item = items:get(i)
            if item and IgstrelMagazines.isMagazine(item) then
                local mBefore = item:getWeight()
                local mActualBefore = item:getActualWeight()
                local mNew = (mActualBefore > 0 and mActualBefore or mBefore) + 0.15
                item:setWeight(mNew)
                item:setActualWeight(mNew)
                log("weightTest magazine (+0.15 via setActualWeight) id=" .. tostring(item:getID())
                    .. " weight=" .. tostring(mBefore) .. "->" .. tostring(item:getWeight())
                    .. " actual=" .. tostring(mActualBefore) .. "->" .. tostring(item:getActualWeight()))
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
        local caliber = IgstrelCalibers.get(state and state.caliberId)
        if not caliber or not caliber.magazineType then
            return false, "no_magazine_type"
        end
        local item = player:getInventory():AddItem(caliber.magazineType)
        if not item then
            return false, "add_failed"
        end
        IgstrelMagazines.normalize(item)
        log("debugGiveMag type=" .. tostring(caliber.magazineType)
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
        log("debugFillMag mag=" .. tostring(mag:getFullType())
            .. " type=" .. tostring(args.ammoType)
            .. " ammo=" .. tostring(data.ammo) .. "/" .. tostring(data.capacity))
        return true, "ok"
    end
    return false, "unknown_command"
end

-- Called from IgstrelShoot after a shot has been applied on the server.
function IgstrelServer.onShotApplied(player, weapon, result)
    if result and result.ok then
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
