-- Nizshiy: Igstrel - timed actions for field operations (Mod-2).
-- A short timed action (FIELD_ACTION_TICKS) that re-validates the field rules
-- (hot-swap, screwdriver, dependencies) while it runs and sends the server
-- command on completion.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelInstall"
require "TimedActions/ISBaseTimedAction"

ISIgstrelModAction = ISBaseTimedAction:derive("ISIgstrelModAction")

local function findWeapon(character, weaponId)
    if IgstrelClient and type(IgstrelClient.findInventoryItem) == "function" then
        return IgstrelClient.findInventoryItem(character, weaponId)
    end
    return nil
end

function ISIgstrelModAction:isValid()
    if not self.character or self.character:isDead() then
        return false
    end
    local weapon = findWeapon(self.character, self.weaponId)
    if not weapon or not IgstrelState.isWeapon(weapon) then
        return false
    end
    if self.command == "installMod" then
        return IgstrelInstall.canInstall(weapon, self.modId, self.mode, self.character)
    elseif self.command == "removeMod" then
        return IgstrelInstall.canRemove(weapon, self.modId, self.mode, self.character)
    end
    return false
end

function ISIgstrelModAction:start()
end

function ISIgstrelModAction:update()
    if not self:isValid() then
        self:stop()
    end
end

function ISIgstrelModAction:stop()
    ISBaseTimedAction.stop(self)
end

function ISIgstrelModAction:perform()
    if IgstrelClient and type(IgstrelClient.sendCommand) == "function" then
        IgstrelClient.sendCommand(self.character, self.command, {
            weaponId = self.weaponId,
            modId = self.modId,
            mode = self.mode,
        })
    end
    ISBaseTimedAction.perform(self)
end

function ISIgstrelModAction:new(character, weapon, command, modId, mode)
    local o = ISBaseTimedAction.new(self, character)
    o.weaponId = weapon:getID()
    o.command = command
    o.modId = modId
    o.mode = mode
    o.stopOnWalk = true
    o.stopOnRun = true
    o.maxTime = IgstrelConfig.FIELD_ACTION_TICKS or 25
    o.useProgressBar = true
    return o
end

-- ============================ R magazine swap ============================

require "Igstrel/IgstrelMagazines"

local function isWeaponEquipped(character, weapon)
    if not character or not weapon then
        return false
    end
    local checked = false
    for _, method in ipairs({ "getPrimaryHandItem", "getSecondaryHandItem" }) do
        if type(character[method]) == "function" then
            checked = true
            local ok, item = pcall(function()
                return character[method](character)
            end)
            if ok and item == weapon then
                return true
            end
        end
    end
    -- If hand getters are unavailable, do not block the action.
    return not checked
end

ISIgstrelReloadAction = ISBaseTimedAction:derive("ISIgstrelReloadAction")

function ISIgstrelReloadAction:isValid()
    if not self.character or self.character:isDead() then
        return false
    end
    if IgstrelInstall.isInCombat(self.character) then
        return false
    end
    local weapon = findWeapon(self.character, self.weaponId)
    if not weapon or not IgstrelState.isWeapon(weapon) then
        return false
    end
    if not isWeaponEquipped(self.character, weapon) then
        return false
    end
    local ok = IgstrelMagazines.canSwapByR(self.character, weapon)
    return ok == true
end

function ISIgstrelReloadAction:start()
end

function ISIgstrelReloadAction:update()
    if not self:isValid() then
        self:stop()
    end
end

function ISIgstrelReloadAction:stop()
    ISBaseTimedAction.stop(self)
end

function ISIgstrelReloadAction:perform()
    if IgstrelClient and type(IgstrelClient.sendCommand) == "function" then
        IgstrelClient.sendCommand(self.character, "swapMagByR", {
            weaponId = self.weaponId,
        })
    end
    ISBaseTimedAction.perform(self)
end

function ISIgstrelReloadAction:new(character, weapon)
    local o = ISBaseTimedAction.new(self, character)
    o.weaponId = weapon:getID()
    local ticks = 25
    local ok, duration = pcall(function()
        return IgstrelMagazines.getSwapDuration(weapon)
    end)
    if ok and type(duration) == "number" then
        ticks = duration
    end
    o.maxTime = math.max(1, math.floor(ticks))
    o.stopOnWalk = true
    o.stopOnRun = true
    o.stopOnAim = true
    o.useProgressBar = true
    return o
end

return ISIgstrelReloadAction
