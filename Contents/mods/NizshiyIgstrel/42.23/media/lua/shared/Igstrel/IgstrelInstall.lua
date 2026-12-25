-- Nizshiy: Igstrel - install/remove/swap validation and execution (schema v2).
-- Mods and attachments are physical items: installing removes the matching item
-- from the inventory; removing/body swap returns an item to the inventory.
-- No migration of old state; all state changes are server-side.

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

local function toInt(value, default)
    local n = tonumber(value)
    if n == nil then
        return default or 0
    end
    return math.floor(n)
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

local function setPartType(item, partType)
    if item and type(item.setPartType) == "function" then
        pcall(function()
            item:setPartType(partType)
        end)
    end
end

local function reapplyStats(weapon, state, player)
    if IgstrelStats == nil then
        local ok, module = pcall(require, "Igstrel/IgstrelStats")
        if ok then
            IgstrelStats = module
        end
    end
    if IgstrelStats and type(IgstrelStats.apply) == "function" then
        IgstrelStats.apply(weapon, state, nil, player)
    end
end

local function scanInventory(container, itemType, depth)
    if not container or depth > 4 then
        return nil, nil
    end
    local okItems, items = pcall(function()
        return container:getItems()
    end)
    if not okItems or not items then
        return nil, nil
    end
    local size = items:size()
    for i = 0, size - 1 do
        local item = items:get(i)
        if item then
            if itemFullType(item) == itemType then
                return item, container
            end
            if type(item.getItemContainer) == "function" then
                local okContainer, subContainer = pcall(function()
                    return item:getItemContainer()
                end)
                if okContainer and subContainer ~= nil then
                    local found, foundContainer = scanInventory(subContainer, itemType, depth + 1)
                    if found then
                        return found, foundContainer
                    end
                end
            end
        end
    end
    return nil, nil
end

function IgstrelInstall.findInventoryItemByType(player, itemType)
    if not player or not itemType then
        return nil, nil
    end
    local inventory = player:getInventory()
    if not inventory then
        return nil, nil
    end
    return scanInventory(inventory, itemType, 0)
end

local function removeFromContainer(container, item)
    if not container or not item then
        return false
    end
    container:Remove(item)
    if type(sendRemoveItemFromContainer) == "function" then
        pcall(function()
            sendRemoveItemFromContainer(container, item)
        end)
    end
    return true
end

local function addItemToInventory(player, itemType)
    if not player or not itemType then
        return nil
    end
    return player:getInventory():AddItem(itemType)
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

function IgstrelInstall.isStationModeAvailable(player)
    return IgstrelConfig.DEBUG and IgstrelConfig.STATION_ACCESS_DEBUG
end

-- Combat heuristic: attacking / starting an attack / aiming counts as in combat.
function IgstrelInstall.isInCombat(player)
    if not player then
        return false
    end
    for _, method in ipairs({ "isAttacking", "isAttackStarted", "isAiming" }) do
        if type(player[method]) == "function" then
            local ok, value = pcall(function()
                return player[method](player)
            end)
            if ok and value then
                return true
            end
        end
    end
    return false
end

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

local function countInstalledBySlotType(state, slotType, excludeModId)
    local count = 0
    if type(state.mods) ~= "table" then
        return 0
    end
    for modId, installed in pairs(state.mods) do
        if installed and modId ~= excludeModId then
            local mod = IgstrelMods.LIST[modId]
            if mod and IgstrelMods.getSlotType(mod) == slotType then
                count = count + 1
            end
        end
    end
    return count
end

function IgstrelInstall.getSlotLimit(state, slotType)
    local body = state and IgstrelBodies.get(state.bodyId) or nil
    if not body then
        return 0
    end
    local slots = IgstrelBodies.getSlots(body)
    return toInt(slots[slotType], 0)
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

    local slotType = IgstrelMods.getSlotType(mod)
    local limit = IgstrelInstall.getSlotLimit(state, slotType)
    if limit <= 0 or countInstalledBySlotType(state, slotType, modId) >= limit then
        return false, "slot_full", slotType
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

    local modItem = IgstrelInstall.findInventoryItemByType(player, mod.itemType)
    if not modItem then
        return false, "missing_item", mod.itemType
    end

    return true, "ok"
end

-- Change the weapon caliber and return magazines of other calibers to the inventory.
function IgstrelInstall.applyCaliber(weapon, state, newCaliberId, player)
    state.caliberId = newCaliberId
    weapon:getModData().Igstrel = state
    if player and IgstrelMagazines and IgstrelMagazines.detachToInventory then
        local count = IgstrelMagazines.getSlotCount(state)
        for index = 1, count do
            local slotType = IgstrelConfig.magSlotType(index)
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
    reapplyStats(weapon, state, player)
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
    local mod = IgstrelMods.LIST[modId]
    if not mod then
        return false, "unknown_mod"
    end
    local modItem, container = IgstrelInstall.findInventoryItemByType(player, mod.itemType)
    if not modItem then
        return false, "missing_item", mod.itemType
    end
    if type(state.mods) ~= "table" then
        state.mods = {}
    end
    state.mods[modId] = true
    removeFromContainer(container, modItem)
    weapon:getModData().Igstrel = state
    if mod.caliberId then
        IgstrelInstall.applyCaliber(weapon, state, mod.caliberId, player)
    end
    reapplyStats(weapon, state, player)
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
    if not mod then
        return false, "unknown_mod"
    end
    local returned = addItemToInventory(player, mod.itemType)
    if not returned then
        return false, "add_failed", mod.itemType
    end
    state.mods[modId] = nil
    weapon:getModData().Igstrel = state
    if mod.caliberId and state.caliberId == mod.caliberId then
        local body = IgstrelBodies.get(state.bodyId)
        local platform = IgstrelConfig.PLATFORMS[state.platform]
        local baseCaliber = (body and body.calibers and body.calibers[1])
            or (platform and platform.defaultCaliber)
            or IgstrelCalibers.DEFAULT_RIFLE
        IgstrelInstall.applyCaliber(weapon, state, baseCaliber, player)
    end
    reapplyStats(weapon, state, player)
    return true, "ok"
end

-- Return all installed mods/attachments as physical items and clear state.mods.
function IgstrelInstall.removeAllMods(player, weapon, state)
    if not state then
        return 0
    end
    if type(state.mods) ~= "table" then
        state.mods = {}
        return 0
    end
    local count = 0
    for _, mod in ipairs(IgstrelMods.list()) do
        if state.mods[mod.id] then
            state.mods[mod.id] = nil
            if player then
                addItemToInventory(player, mod.itemType)
            end
            count = count + 1
        end
    end
    state.mods = {}
    if weapon then
        weapon:getModData().Igstrel = state
    end
    return count
end

-- ============================ Batteries ============================

function IgstrelInstall.getBatteryPart(weapon, slot)
    if not weapon or type(weapon.getWeaponPart) ~= "function" or not slot then
        return nil
    end
    local slotType = IgstrelConfig.batterySlotType(IgstrelConfig.batterySlotIndex(slot) or 0)
    if not slotType then
        return nil
    end
    local ok, part = pcall(function()
        return weapon:getWeaponPart(slotType)
    end)
    if ok then
        return part
    end
    return nil
end

function IgstrelInstall.isBatteryItem(item)
    local fullType = itemFullType(item)
    if not fullType then
        return false
    end
    return IgstrelConfig.BATTERY_CAPACITIES[fullType] ~= nil
end

-- Battery state in item:getModData().Igstrel: { version = 1, capacity, charge } (centi-units).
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

function IgstrelInstall.resolveBatterySlot(state, slot)
    if not state then
        return nil, nil
    end
    local index = IgstrelConfig.batterySlotIndex(slot)
    if not index then
        return nil, nil
    end
    local count = IgstrelState.getBatterySlotCount(state)
    if index < 1 or index > count then
        return nil, nil
    end
    return IgstrelConfig.batterySlotType(index), index
end

-- Hot-swap is allowed when the body rule says so OR an installed mod grants it.
function IgstrelInstall.canHotSwapBattery(state)
    if not state then
        return false
    end
    local body = IgstrelBodies.get(state.bodyId)
    local rules = IgstrelBodies.getRules(body)
    if rules.batteryHotSwap then
        return true
    end
    if type(state.mods) == "table" then
        for modId, installed in pairs(state.mods) do
            if installed and IgstrelMods.grantsBatteryHotSwap(modId) then
                return true
            end
        end
    end
    return false
end

function IgstrelInstall.canSwapBattery(weapon, slot, inCombat, player)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local slotType = IgstrelInstall.resolveBatterySlot(state, slot)
    if not slotType then
        return false, "no_battery_slot"
    end
    if inCombat and not IgstrelInstall.canHotSwapBattery(state) then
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
    local state = IgstrelState.normalize(weapon)
    local targetSlot = IgstrelInstall.resolveBatterySlot(state, slot)
    if not targetSlot then
        return false, "no_battery_slot"
    end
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
    reapplyStats(weapon, state, player)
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
    local state = IgstrelState.normalize(weapon)
    local targetSlot = IgstrelInstall.resolveBatterySlot(state, slot)
    if not targetSlot then
        return nil, "no_battery_slot"
    end
    local part = IgstrelInstall.getBatteryPart(weapon, targetSlot)
    if not part then
        return nil, "slot_empty"
    end
    weapon:detachWeaponPart(player, part)
    setPartType(part, IgstrelConfig.DEFAULT_BATTERY_PART_TYPE)
    local added = player:getInventory():AddItem(part)
    reapplyStats(weapon, state, player)
    return part, nil, added ~= nil
end

-- Raw battery detach used by body swap (returns the item to inventory).
local function detachBatteryRaw(player, weapon, slotType)
    local part = IgstrelInstall.getBatteryPart(weapon, slotType)
    if not part then
        return nil
    end
    weapon:detachWeaponPart(player, part)
    setPartType(part, IgstrelConfig.DEFAULT_BATTERY_PART_TYPE)
    player:getInventory():AddItem(part)
    return part
end

-- ============================ Bodies ============================

-- Body swap always clears all attachments/modifiers; only platform/mode rules
-- are validated here.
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
    if type(body.calibers) ~= "table" or #body.calibers == 0 then
        return false, "incompatible_caliber"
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

-- Server-side body swap: return all mods/attachments, magazines, batteries and
-- the old body to the inventory; attach the new body item (removed from the
-- inventory); reset selection/fire mode. Nothing is auto-attached to the new body.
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
    -- 1. Return installed mods/attachments.
    IgstrelInstall.removeAllMods(player, weapon, state)

    -- 2. Return all attached magazines.
    local oldMagCount = IgstrelMagazines.getSlotCount(state)
    for index = 1, oldMagCount do
        local slotType = IgstrelConfig.magSlotType(index)
        if IgstrelMagazines.getSlot(weapon, slotType) then
            IgstrelMagazines.detachToInventory(player, weapon, slotType)
        end
    end

    -- 3. Return all attached batteries.
    local oldBatteryCount = IgstrelState.getBatterySlotCount(state)
    for index = 1, oldBatteryCount do
        detachBatteryRaw(player, weapon, IgstrelConfig.batterySlotType(index))
    end

    -- 4. Detach old body (or create a physical item when it was implicit).
    local oldPart = IgstrelInstall.getBodyPart(weapon)
    if oldPart then
        weapon:detachWeaponPart(player, oldPart)
        setPartType(oldPart, IgstrelConfig.PART_TYPE_BODY)
        player:getInventory():AddItem(oldPart)
    else
        local oldBody = IgstrelBodies.get(oldBodyId)
        if oldBody and oldBody.itemType then
            local oldItem = player:getInventory():AddItem(oldBody.itemType)
            if oldItem then
                IgstrelInstall.normalizeBodyItem(oldItem, oldBodyId)
            end
        end
    end

    -- 5. Attach new body item.
    IgstrelInstall.normalizeBodyItem(bodyItem, newBodyId)
    setPartType(bodyItem, IgstrelConfig.PART_TYPE_BODY)
    weapon:attachWeaponPart(player, bodyItem)
    local attached = IgstrelInstall.getBodyPart(weapon)
    if attached ~= bodyItem then
        setPartType(bodyItem, IgstrelConfig.PART_TYPE_BODY)
        return false, "attach_failed"
    end
    removeFromContainer(container, bodyItem)

    -- 6. Reset state for the new body.
    state.bodyId = newBodyId
    state.mods = {}
    state.magazineSelection = "slot"
    state.activeMagSlot = 1
    state.cycleNextSlot = 1
    state.fireMode = "Single"
    local supportsCaliber = IgstrelState.bodySupportsCaliber(newBody, state.caliberId)
    if not supportsCaliber then
        state.caliberId = newBody.calibers[1]
    end
    weapon:getModData().Igstrel = state
    reapplyStats(weapon, state, player)
    return true, "ok"
end

-- ============================ Magazine selection / fire mode ============================

function IgstrelInstall.canSetMagazineSelection(weapon, mode)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    if mode ~= "slot" and mode ~= "alternate" then
        return false, "bad_mode"
    end
    if IgstrelState.getMagSlotCount(state) < 1 then
        return false, "no_magazine_slot"
    end
    return true, "ok"
end

function IgstrelInstall.setMagazineSelection(weapon, mode)
    local ok, reason = IgstrelInstall.canSetMagazineSelection(weapon, mode)
    if not ok then
        return false, reason
    end
    local state = IgstrelState.normalize(weapon)
    state.magazineSelection = mode
    if mode == "alternate" then
        state.cycleNextSlot = 1
    end
    weapon:getModData().Igstrel = state
    return true, "ok"
end

function IgstrelInstall.canSetActiveMagSlot(weapon, slotIndex)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local index = toInt(slotIndex, 0)
    if index < 1 or index > IgstrelState.getMagSlotCount(state) then
        return false, "bad_slot"
    end
    return true, "ok"
end

function IgstrelInstall.setActiveMagSlot(weapon, slotIndex)
    local ok, reason = IgstrelInstall.canSetActiveMagSlot(weapon, slotIndex)
    if not ok then
        return false, reason
    end
    local state = IgstrelState.normalize(weapon)
    state.activeMagSlot = toInt(slotIndex, 1)
    weapon:getModData().Igstrel = state
    return true, "ok"
end

function IgstrelInstall.canSetFireMode(weapon, mode)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    if mode ~= "Single" and mode ~= "Auto" then
        return false, "bad_fire_mode"
    end
    local body = IgstrelBodies.get(state.bodyId)
    local rules = IgstrelBodies.getRules(body)
    if not listContains(rules.fireModes or { "Single" }, mode) then
        return false, "fire_mode_not_supported"
    end
    return true, "ok"
end

function IgstrelInstall.setFireMode(weapon, mode)
    local ok, reason = IgstrelInstall.canSetFireMode(weapon, mode)
    if not ok then
        return false, reason
    end
    local state = IgstrelState.normalize(weapon)
    state.fireMode = mode
    weapon:getModData().Igstrel = state
    reapplyStats(weapon, state, nil)
    return true, "ok"
end

function IgstrelInstall.toggleFireMode(weapon)
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local newMode = nil
    if state.fireMode == "Auto" then
        newMode = "Single"
    else
        newMode = "Auto"
    end
    local ok, reason = IgstrelInstall.setFireMode(weapon, newMode)
    if not ok then
        return false, reason
    end
    return true, "ok", newMode
end

-- Aliases for the legacy contracts in MODIFICATIONS 3/5.
IgstrelMods.canInstall = IgstrelInstall.canInstall
IgstrelMods.install = IgstrelInstall.install
IgstrelMods.canRemove = IgstrelInstall.canRemove
IgstrelMods.remove = IgstrelInstall.remove
IgstrelEnergy.canSwapBattery = IgstrelInstall.canSwapBattery

return IgstrelInstall
