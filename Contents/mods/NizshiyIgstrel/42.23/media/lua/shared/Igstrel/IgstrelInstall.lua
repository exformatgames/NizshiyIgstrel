-- Nizshiy: Igstrel - install/remove validation for station/field/electrical modes (Mod-2).
-- Contract (MODIFICATIONS 3 and 5):
--   IgstrelInstall.canInstall(weapon, modId, mode, player) -> ok, reason, detail
--   IgstrelInstall.install(weapon, modId, mode, player)
--   IgstrelInstall.canRemove(weapon, modId, mode, player) -> ok, reason, detail
--   IgstrelInstall.remove(weapon, modId, mode, player)
--   IgstrelInstall.canSwapBody(weapon, newBodyId, mode, player) -> ok, reason, detail
--   IgstrelInstall.canSwapBattery(weapon, holderId, inCombat, player) -> ok, reason
--   IgstrelInstall.attachBattery(player, weapon, slot, batteryItem, inCombat)
--   IgstrelInstall.detachBattery(player, weapon, slot, inCombat)
-- The same functions are also aliased on IgstrelMods / IgstrelEnergy.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"

IgstrelInstall = IgstrelInstall or {}

local function listContains(list, value)
    if type(list) ~= "table" then
        return false
    end
    for _, item in ipairs(list) do
        if item == value then
            return true
        end
    end
    return false
end

local function itemFullType(item)
    if not item or type(item.getFullType) ~= "function" then
        return nil
    end
    local ok, fullType = pcall(function()
        return item:getFullType()
    end)
    if ok then
        return fullType
    end
    return nil
end

function IgstrelInstall.getElectricityLevel(player)
    if not player or type(player.getPerkLevel) ~= "function" then
        return 0
    end
    local ok, level = pcall(function()
        return player:getPerkLevel(Perks.Electricity)
    end)
    if ok and level then
        return tonumber(level) or 0
    end
    return 0
end

function IgstrelInstall.hasScrewdriver(player)
    if not player then
        return false
    end
    local inventory = player:getInventory()
    if not inventory or type(inventory.getFirstTagEvalRecurse) ~= "function" then
        return false
    end
    local function predicateNotBroken(item)
        if not item then
            return false
        end
        return not item:isBroken()
    end
    local ok, found = pcall(function()
        return inventory:getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)
    end)
    return ok and found ~= nil
end

function IgstrelInstall.isElectricalAvailable(player)
    if not IgstrelConfig.ELECTRICAL_MODE_ENABLED then
        return false
    end
    return IgstrelInstall.getElectricityLevel(player) >= IgstrelConfig.ELECTRICAL_LEVEL_THRESHOLD
end

-- Temporary debug/station stand-in until Mod-4 adds physical station objects.
function IgstrelInstall.isStationModeAvailable(player)
    return IgstrelConfig.DEBUG and IgstrelConfig.STATION_ACCESS_DEBUG
end

-- Combat heuristic (open question MODIFICATIONS 11.5): attacking / starting an
-- attack / aiming counts as "in combat".
function IgstrelInstall.isInCombat(player)
    if not player then
        return false
    end
    if type(player.isAttacking) == "function" then
        local ok, value = pcall(function()
            return player:isAttacking()
        end)
        if ok and value then
            return true
        end
    end
    if type(player.isAttackStarted) == "function" then
        local ok, value = pcall(function()
            return player:isAttackStarted()
        end)
        if ok and value then
            return true
        end
    end
    if type(player.isAiming) == "function" then
        local ok, value = pcall(function()
            return player:isAiming()
        end)
        if ok and value then
            return true
        end
    end
    return false
end

-- Mode rules shared by install and remove.
function IgstrelInstall.canUseMode(mod, mode, player, allowStation)
    if mode == "station" then
        if not allowStation and not IgstrelInstall.isStationModeAvailable(player) then
            return false, "station_required"
        end
        return true, "ok"
    end
    if mode == "electrical" then
        if not IgstrelConfig.ELECTRICAL_MODE_ENABLED then
            return false, "electrical_disabled"
        end
        if not player or IgstrelInstall.getElectricityLevel(player) < IgstrelConfig.ELECTRICAL_LEVEL_THRESHOLD then
            return false, "need_electrical_skill"
        end
        return true, "ok"
    end
    if mode == "field" then
        if not mod.hotSwap then
            return false, "not_hotswap"
        end
        if mod.fieldTool == "screwdriver" and not IgstrelInstall.hasScrewdriver(player) then
            return false, "need_screwdriver"
        end
        return true, "ok"
    end
    return false, "bad_mode"
end

function IgstrelInstall.compatibleWithConfig(mod, platformId, bodyId, caliberId)
    if mod.platforms and not listContains(mod.platforms, platformId) then
        return false, "incompatible_platform"
    end
    if mod.compatibleBodies and not listContains(mod.compatibleBodies, bodyId) then
        return false, "incompatible_body"
    end
    if mod.compatibleCalibers and not listContains(mod.compatibleCalibers, caliberId) then
        return false, "incompatible_caliber"
    end
    return true, "ok"
end

function IgstrelInstall.isModCompatible(weapon, mod)
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    return IgstrelInstall.compatibleWithConfig(mod, state.platform, state.bodyId, state.caliberId)
end

local function findMissingRequirement(mod, mods)
    if type(mod.requiresAll) == "table" then
        for _, reqId in ipairs(mod.requiresAll) do
            if not mods[reqId] then
                return reqId
            end
        end
    end
    if type(mod.requiresAny) == "table" and #mod.requiresAny > 0 then
        local satisfied = false
        for _, reqId in ipairs(mod.requiresAny) do
            if mods[reqId] then
                satisfied = true
                break
            end
        end
        if not satisfied then
            return mod.requiresAny[1]
        end
    end
    return nil
end

local function findConflict(mod, mods)
    if type(mod.conflicts) == "table" then
        for _, conflictId in ipairs(mod.conflicts) do
            if mods[conflictId] then
                return conflictId
            end
        end
    end
    if mod.exclusiveGroup then
        for otherId, installed in pairs(mods) do
            if installed and otherId ~= mod.id then
                local other = IgstrelMods.LIST[otherId]
                if other and other.exclusiveGroup == mod.exclusiveGroup then
                    return otherId
                end
            end
        end
    end
    return nil
end

function IgstrelInstall.canInstall(weapon, modId, mode, player, allowStation)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local mod = IgstrelMods.LIST[modId]
    if not mod then
        return false, "unknown_mod"
    end
    if type(state.mods) ~= "table" then
        state.mods = {}
    end
    if state.mods[modId] then
        return false, "already_installed"
    end

    local compatible, compatReason = IgstrelInstall.isModCompatible(weapon, mod)
    if not compatible then
        return false, compatReason, modId
    end

    local modeOk, modeReason = IgstrelInstall.canUseMode(mod, mode, player, allowStation)
    if not modeOk then
        return false, modeReason, modId
    end

    local missing = findMissingRequirement(mod, state.mods)
    if missing then
        return false, "missing_requirement", missing
    end

    local conflict = findConflict(mod, state.mods)
    if conflict then
        return false, "conflict", conflict
    end

    return true, "ok"
end

-- Change the weapon caliber and return magazines of other calibers to the inventory
-- (RULES 3: old-caliber magazines stay in the inventory but no longer fit).
function IgstrelInstall.applyCaliber(weapon, state, newCaliberId, player)
    state.caliberId = newCaliberId
    weapon:getModData().Igstrel = state
    if player and IgstrelMagazines and IgstrelMagazines.detachToInventory then
        for _, slotType in ipairs({ IgstrelMagazines.SLOT_PRIMARY, IgstrelMagazines.SLOT_SECONDARY }) do
            local mag = IgstrelMagazines.getSlot(weapon, slotType)
            if mag then
                local data = IgstrelMagazines.peek(mag)
                if data and data.caliberId ~= newCaliberId then
                    IgstrelMagazines.detachToInventory(player, weapon, slotType)
                end
            end
        end
    end
    weapon:getModData().Igstrel = state
end

function IgstrelInstall.install(weapon, modId, mode, player, allowStation)
    local ok, reason, detail = IgstrelInstall.canInstall(weapon, modId, mode, player, allowStation)
    if not ok then
        return false, reason, detail
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    if type(state.mods) ~= "table" then
        state.mods = {}
    end
    state.mods[modId] = true
    weapon:getModData().Igstrel = state
    local mod = IgstrelMods.LIST[modId]
    if mod and mod.caliberId then
        IgstrelInstall.applyCaliber(weapon, state, mod.caliberId, player)
    end
    return true, "ok"
end

local function findDependent(modId, mods)
    for otherId, installed in pairs(mods) do
        if installed and otherId ~= modId then
            local other = IgstrelMods.LIST[otherId]
            if other then
                if type(other.requiresAll) == "table" and listContains(other.requiresAll, modId) then
                    return otherId
                end
                if type(other.requiresAny) == "table" and listContains(other.requiresAny, modId) then
                    local stillSatisfied = false
                    for _, reqId in ipairs(other.requiresAny) do
                        if reqId ~= modId and mods[reqId] then
                            stillSatisfied = true
                            break
                        end
                    end
                    if not stillSatisfied then
                        return otherId
                    end
                end
            end
        end
    end
    return nil
end

function IgstrelInstall.canRemove(weapon, modId, mode, player, allowStation)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local mod = IgstrelMods.LIST[modId]
    if not mod then
        return false, "unknown_mod"
    end
    if type(state.mods) ~= "table" or not state.mods[modId] then
        return false, "not_installed"
    end

    local modeOk, modeReason = IgstrelInstall.canUseMode(mod, mode, player, allowStation)
    if not modeOk then
        return false, modeReason, modId
    end

    local dependent = findDependent(modId, state.mods)
    if dependent then
        return false, "dependency", dependent
    end

    return true, "ok"
end

function IgstrelInstall.getBatteryPart(weapon, slot)
    if not weapon or type(weapon.getWeaponPart) ~= "function" or not slot then
        return nil
    end
    local ok, part = pcall(function()
        return weapon:getWeaponPart(slot)
    end)
    if ok then
        return part
    end
    return nil
end

local function setPartType(item, partType)
    if item and type(item.setPartType) == "function" then
        pcall(function()
            item:setPartType(partType)
        end)
    end
end

function IgstrelInstall.isBatteryItem(item)
    local fullType = itemFullType(item)
    if not fullType then
        return false
    end
    return IgstrelConfig.BATTERY_CAPACITIES[fullType] ~= nil
end

-- Battery state v1 in item:getModData().Igstrel: { version = 1, capacity, charge } (centi-units).
function IgstrelInstall.normalizeBattery(item)
    if not IgstrelInstall.isBatteryItem(item) then
        return nil
    end
    local fullType = itemFullType(item)
    local defaultCapacity = IgstrelConfig.BATTERY_CAPACITIES[fullType] or 0
    local modData = item:getModData()
    if not modData then
        return nil
    end
    local data = modData.Igstrel
    local changed = false
    if type(data) ~= "table" then
        data = { version = 1, capacity = defaultCapacity, charge = defaultCapacity }
        changed = true
    else
        if data.version ~= 1 then
            data.version = 1
            changed = true
        end
        if tonumber(data.capacity) ~= defaultCapacity then
            data.capacity = defaultCapacity
            changed = true
        end
        local charge = math.floor(tonumber(data.charge) or defaultCapacity)
        if charge < 0 then
            charge = 0
        end
        if charge > defaultCapacity then
            charge = defaultCapacity
        end
        if data.charge ~= charge then
            data.charge = charge
            changed = true
        end
    end
    if changed then
        modData.Igstrel = data
    end
    return data
end

local function resolveBatterySlot(holderId)
    if not holderId then
        return nil
    end
    for _, slotDef in ipairs(IgstrelConfig.BATTERY_SLOTS) do
        if slotDef.slot == holderId or slotDef.modId == holderId then
            return slotDef
        end
    end
    return nil
end

function IgstrelInstall.canSwapBattery(weapon, holderId, inCombat, player)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local slotDef = resolveBatterySlot(holderId)
    if not slotDef then
        return false, "unknown_holder"
    end
    if type(state.mods) ~= "table" or not state.mods[slotDef.modId] then
        return false, "holder_not_installed"
    end
    if inCombat and not state.mods[IgstrelConfig.IN_COMBAT_MOD_ID] then
        return false, "battery_in_combat"
    end
    return true, "ok"
end

function IgstrelInstall.attachBattery(player, weapon, slot, batteryItem, inCombat)
    if not player or not weapon or not batteryItem then
        return false, "bad_args"
    end
    local ok, reason = IgstrelInstall.canSwapBattery(weapon, slot, inCombat, player)
    if not ok then
        return false, reason
    end
    local slotDef = resolveBatterySlot(slot)
    local targetSlot = slotDef.slot
    if not IgstrelInstall.isBatteryItem(batteryItem) then
        return false, "not_battery"
    end
    if IgstrelInstall.getBatteryPart(weapon, targetSlot) ~= nil then
        return false, "slot_occupied"
    end
    local container = nil
    if type(batteryItem.getContainer) == "function" then
        local okContainer, value = pcall(function()
            return batteryItem:getContainer()
        end)
        if okContainer then
            container = value
        end
    end
    if container == nil then
        return false, "battery_not_in_inventory"
    end
    IgstrelInstall.normalizeBattery(batteryItem)
    setPartType(batteryItem, targetSlot)
    weapon:attachWeaponPart(player, batteryItem)
    local attached = IgstrelInstall.getBatteryPart(weapon, targetSlot)
    if attached ~= batteryItem then
        setPartType(batteryItem, IgstrelConfig.DEFAULT_BATTERY_PART_TYPE)
        return false, "attach_failed"
    end
    container:Remove(batteryItem)
    return true, "ok"
end

function IgstrelInstall.detachBattery(player, weapon, slot, inCombat)
    if not player or not weapon then
        return nil, "bad_args"
    end
    local ok, reason = IgstrelInstall.canSwapBattery(weapon, slot, inCombat, player)
    if not ok then
        return nil, reason
    end
    local slotDef = resolveBatterySlot(slot)
    local targetSlot = slotDef.slot
    local part = IgstrelInstall.getBatteryPart(weapon, targetSlot)
    if not part then
        return nil, "slot_empty"
    end
    weapon:detachWeaponPart(player, part)
    setPartType(part, IgstrelConfig.DEFAULT_BATTERY_PART_TYPE)
    local added = player:getInventory():AddItem(part)
    return part, nil, added ~= nil
end

-- Detach a battery during holder mod removal (no combat/tool checks).
local function detachBatteryForHolderRemoval(player, weapon, slot)
    local part = IgstrelInstall.getBatteryPart(weapon, slot)
    if not part then
        return nil
    end
    weapon:detachWeaponPart(player, part)
    setPartType(part, IgstrelConfig.DEFAULT_BATTERY_PART_TYPE)
    player:getInventory():AddItem(part)
    return part
end

function IgstrelInstall.remove(weapon, modId, mode, player, allowStation)
    local ok, reason, detail = IgstrelInstall.canRemove(weapon, modId, mode, player, allowStation)
    if not ok then
        return false, reason, detail
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local mod = IgstrelMods.LIST[modId]
    if mod and mod.batterySlot and player then
        detachBatteryForHolderRemoval(player, weapon, mod.batterySlot)
    end
    state.mods[modId] = nil
    weapon:getModData().Igstrel = state
    if mod and mod.caliberId and state.caliberId == mod.caliberId then
        local body = IgstrelBodies.get(state.bodyId)
        local platform = IgstrelConfig.PLATFORMS[state.platform]
        local baseCaliber = (body and body.calibers and body.calibers[1])
            or (platform and platform.defaultCaliber)
            or IgstrelCalibers.DEFAULT_RIFLE
        IgstrelInstall.applyCaliber(weapon, state, baseCaliber, player)
    end
    return true, "ok"
end

-- Body swap validation (execution and the physical body item are Mod-3).
function IgstrelInstall.canSwapBody(weapon, newBodyId, mode, player, allowStation)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local body = IgstrelBodies.get(newBodyId)
    if not body then
        return false, "unknown_body"
    end
    if body.platform ~= state.platform then
        return false, "wrong_platform"
    end
    if newBodyId == state.bodyId then
        return false, "already_installed"
    end
    if mode ~= "station" and mode ~= "electrical" then
        return false, "not_station"
    end
    if mode == "station" and not allowStation and not IgstrelInstall.isStationModeAvailable(player) then
        return false, "station_required"
    end
    if mode == "electrical" and not IgstrelInstall.isElectricalAvailable(player) then
        if not IgstrelConfig.ELECTRICAL_MODE_ENABLED then
            return false, "electrical_disabled"
        end
        return false, "need_electrical_skill"
    end
    if not body.dualMagazine then
        local secondary = IgstrelMagazines.getSlot(weapon, IgstrelMagazines.SLOT_SECONDARY)
        if secondary ~= nil then
            return false, "secondary_magazine_installed", "IgstrelMag2"
        end
    end
    local caliberId = state.caliberId
    if body.calibers and not listContains(body.calibers, caliberId) then
        return false, "incompatible_caliber"
    end
    if type(state.mods) == "table" then
        for modId, installed in pairs(state.mods) do
            if installed then
                local mod = IgstrelMods.LIST[modId]
                if mod then
                    local ok, reason = IgstrelInstall.compatibleWithConfig(mod, state.platform, newBodyId, caliberId)
                    if not ok then
                        return false, "mods_incompatible", modId
                    end
                end
            end
        end
    end
    return true, "ok"
end

function IgstrelInstall.getBodyPart(weapon)
    if not weapon or type(weapon.getWeaponPart) ~= "function" then
        return nil
    end
    local ok, part = pcall(function()
        return weapon:getWeaponPart(IgstrelConfig.PART_TYPE_BODY)
    end)
    if ok then
        return part
    end
    return nil
end

function IgstrelInstall.normalizeBodyItem(item, bodyId)
    if not item or type(item.getModData) ~= "function" then
        return
    end
    local modData = item:getModData()
    if not modData then
        return
    end
    local data = modData.Igstrel
    if type(data) ~= "table" or data.bodyId ~= bodyId then
        modData.Igstrel = { version = 1, bodyId = bodyId }
    end
end

function IgstrelInstall.getBodyIdFromItem(item)
    local fullType = itemFullType(item)
    if not fullType then
        return nil
    end
    for bodyId, body in pairs(IgstrelBodies.LIST) do
        if body.itemType == fullType then
            return bodyId
        end
    end
    return nil
end

-- Server-side body swap: the old body goes to the inventory (as a physical item),
-- the new body item is attached in the IgstrelBody slot and removed from the inventory.
function IgstrelInstall.swapBody(player, weapon, bodyItem, mode, allowStation)
    if not player or not weapon or not bodyItem then
        return false, "bad_args"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local newBodyId = IgstrelInstall.getBodyIdFromItem(bodyItem)
    if not newBodyId then
        return false, "unknown_body"
    end
    local ok, reason, detail = IgstrelInstall.canSwapBody(weapon, newBodyId, mode, player, allowStation)
    if not ok then
        return false, reason, detail
    end
    local newBody = IgstrelBodies.get(newBodyId)
    if not newBody then
        return false, "unknown_body"
    end
    local container = nil
    if type(bodyItem.getContainer) == "function" then
        local okContainer, value = pcall(function()
            return bodyItem:getContainer()
        end)
        if okContainer then
            container = value
        end
    end
    if container == nil then
        return false, "body_not_in_inventory"
    end

    local oldBodyId = state.bodyId
    local oldPart = IgstrelInstall.getBodyPart(weapon)
    if oldPart then
        weapon:detachWeaponPart(player, oldPart)
        setPartType(oldPart, IgstrelConfig.PART_TYPE_BODY)
        player:getInventory():AddItem(oldPart)
    else
        -- Starting body was implicit: return a physical item for it.
        local oldBody = IgstrelBodies.get(oldBodyId)
        if oldBody and oldBody.itemType then
            local oldItem = player:getInventory():AddItem(oldBody.itemType)
            if oldItem then
                IgstrelInstall.normalizeBodyItem(oldItem, oldBodyId)
            end
        end
    end

    IgstrelInstall.normalizeBodyItem(bodyItem, newBodyId)
    setPartType(bodyItem, IgstrelConfig.PART_TYPE_BODY)
    weapon:attachWeaponPart(player, bodyItem)
    local attached = IgstrelInstall.getBodyPart(weapon)
    if attached ~= bodyItem then
        setPartType(bodyItem, IgstrelConfig.PART_TYPE_BODY)
        return false, "attach_failed"
    end
    container:Remove(bodyItem)

    state.bodyId = newBodyId
    if not newBody.dualMagazine then
        state.dualMode = "first"
        state.dualNext = "primary"
    end
    weapon:getModData().Igstrel = state
    return true, "ok"
end

function IgstrelInstall.canSetDualMode(weapon, mode)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    if not IgstrelMagazines.isDualBody(state) then
        return false, "dual_not_supported"
    end
    if mode ~= "first" and mode ~= "second" and mode ~= "alternate" then
        return false, "bad_mode"
    end
    return true, "ok"
end

function IgstrelInstall.setDualMode(weapon, mode)
    local ok, reason = IgstrelInstall.canSetDualMode(weapon, mode)
    if not ok then
        return false, reason
    end
    local state = IgstrelState.normalize(weapon)
    state.dualMode = mode
    state.dualNext = "primary"
    weapon:getModData().Igstrel = state
    return true, "ok"
end

-- Aliases for the contracts in MODIFICATIONS 3 and 5.
IgstrelMods.canInstall = IgstrelInstall.canInstall
IgstrelMods.install = IgstrelInstall.install
IgstrelMods.canRemove = IgstrelInstall.canRemove
IgstrelMods.remove = IgstrelInstall.remove
IgstrelMods.canSwapBody = IgstrelInstall.canSwapBody
IgstrelEnergy.canSwapBattery = IgstrelInstall.canSwapBattery

return IgstrelInstall
