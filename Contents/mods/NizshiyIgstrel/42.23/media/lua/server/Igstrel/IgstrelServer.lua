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
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"
require "Igstrel/IgstrelAmmo"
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
    local mag = IgstrelMagazines.getAttached(weapon)
    local magData = mag and IgstrelMagazines.peek(mag) or nil
    local cost = IgstrelEnergy.getShotCost(weapon)
    local plan = IgstrelEnergy.planShot(weapon)

    local canFire = true
    local reason = nil
    if not mag then
        canFire = false
        reason = "no_magazine"
    elseif not magData or magData.ammo <= 0 then
        canFire = false
        reason = "empty_magazine"
    elseif not state or magData.caliberId ~= state.caliberId then
        canFire = false
        reason = "wrong_caliber"
    elseif not plan.ok then
        canFire = false
        reason = plan.reason or "not_enough_energy"
    end

    local snapshot = {
        weaponId = weapon:getID(),
        state = IgstrelServer.copyValue(state),
        mag = magData and IgstrelServer.copyValue(magData) or nil,
        hasMagazine = mag ~= nil,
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
        local current = IgstrelMagazines.getAttached(weapon)
        if current then
            local currentData = IgstrelMagazines.peek(current)
            if currentData and currentData.ammo > 0 then
                log("swapMag rejected: current magazine is not empty ammo=" .. tostring(currentData.ammo))
                return false, "magazine_not_empty"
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
            local detached, detachError = IgstrelMagazines.detachToInventory(player, weapon)
            if not detached then
                log("swapMag rejected: detach failed reason=" .. tostring(detachError))
                return false, detachError or "detach_failed"
            end
        end
        local attached, attachError = IgstrelMagazines.attachFromInventory(player, weapon, mag)
        if not attached then
            log("swapMag rejected: attach failed reason=" .. tostring(attachError))
            -- Try to restore the previous (empty) magazine so the slot is not left empty.
            if current then
                IgstrelMagazines.attachFromInventory(player, weapon, current)
            end
            IgstrelServer.pushState(player, weapon)
            return false, attachError or "attach_failed"
        end
        local newData = IgstrelMagazines.peek(mag)
        log("swapMag weapon=" .. tostring(weapon:getFullType())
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
        local current = IgstrelMagazines.getAttached(weapon)
        if not current then
            return false, "no_magazine"
        end
        local currentData = IgstrelMagazines.peek(current)
        if currentData and currentData.ammo > 0 then
            log("removeMag rejected: magazine is not empty ammo=" .. tostring(currentData.ammo))
            return false, "magazine_not_empty"
        end
        local detached, detachError = IgstrelMagazines.detachToInventory(player, weapon)
        if not detached then
            log("removeMag rejected: detach failed reason=" .. tostring(detachError))
            return false, detachError or "detach_failed"
        end
        log("removeMag weapon=" .. tostring(weapon:getFullType())
            .. " mag=" .. tostring(detached:getFullType()))
        IgstrelServer.pushState(player, weapon)
        return true, "ok"
    elseif command == "loadMag" then
        local mag = IgstrelServer.findInventoryItem(player, args.magId)
        if not IgstrelMagazines.isMagazine(mag) then
            log("loadMag rejected: magazine not found id=" .. tostring(args.magId))
            return false, "magazine_not_found"
        end
        local count = tonumber(args.count)
        local loaded, loadError = IgstrelMagazines.loadFromInventory(player, mag, args.ammoType, count)
        if loaded <= 0 then
            log("loadMag rejected: mag=" .. tostring(mag:getFullType())
                .. " type=" .. tostring(args.ammoType)
                .. " reason=" .. tostring(loadError))
            return false, loadError or "not_loaded"
        end
        local data = IgstrelMagazines.peek(mag)
        log("loadMag mag=" .. tostring(mag:getFullType())
            .. " loaded=" .. tostring(loaded)
            .. " ammo=" .. tostring(data and data.ammo or 0) .. "/" .. tostring(data and data.capacity or 0)
            .. " ammoType=" .. tostring(data and data.ammoType))
        return true, "ok"
    elseif command == "sync" then
        local weapon = IgstrelServer.findInventoryItem(player, args.weaponId)
        if IgstrelState.isWeapon(weapon) then
            IgstrelServer.pushState(player, weapon)
            return true, "ok"
        end
        return false, "weapon_not_found"
    elseif command == "selfTest" then
        local ok, passed, total, message = IgstrelEnergy.selfTest()
        log("selfTest " .. tostring(message))
        return ok, message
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
