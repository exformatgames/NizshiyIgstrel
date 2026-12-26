-- Nizshiy: Igstrel - magazines as physical items (schema v2: N body slots).
-- Magazine definitions (caliber compatibility, capacity, base weight) live in
-- IgstrelMagazineTypes.lua; a caliber may have several magazines.
-- Magazine item state lives in item:getModData().Igstrel:
--   { version = 1, caliberId, ammoType, ammo, capacity, baseWeight }
-- Dynamic PartType slots on the weapon: "IgstrelMag1" .. "IgstrelMagN"
-- (N = body.slots.magazine). Inventory items use PartType "IgstrelMag".
-- Magazine weight in the inventory is baseWeight + ammo * caliber.weightPerRound
-- (setWeight + setActualWeight, re-applied on every normalize/load).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelMagazineTypes"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelBodies"

IgstrelMagazines = IgstrelMagazines or {}

IgstrelMagazines.VERSION = 1

local function toInt(value, default)
    local n = tonumber(value)
    if n == nil then
        return default or 0
    end
    return math.floor(n)
end

local function clampInt(value, minValue, maxValue)
    local n = toInt(value, minValue)
    if n < minValue then
        n = minValue
    end
    if n > maxValue then
        n = maxValue
    end
    return n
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

local function roundWeight(value)
    return math.floor((tonumber(value) or 0) * 1000 + 0.5) / 1000
end

function IgstrelMagazines.isMagazine(item)
    local fullType = itemFullType(item)
    if not fullType then
        return false
    end
    return IgstrelMagazineTypes.getByItemType(fullType) ~= nil
end

-- Magazine definition from IgstrelMagazineTypes for an inventory item.
function IgstrelMagazines.getDefinition(item)
    local fullType = itemFullType(item)
    if not fullType then
        return nil
    end
    return IgstrelMagazineTypes.getByItemType(fullType)
end

function IgstrelMagazines.getCaliber(item)
    local def = IgstrelMagazines.getDefinition(item)
    return def and def.caliberId or nil
end

local function defaultData(item)
    local def = IgstrelMagazines.getDefinition(item)
    local caliberId = def and def.caliberId or nil
    local capacity = def and def.capacity or 0
    local baseWeight = def and def.baseWeight or nil
    if baseWeight == nil then
        local ok, value = pcall(function()
            return item:getWeight()
        end)
        if ok and type(value) == "number" then
            baseWeight = value
        end
    end
    return {
        version = IgstrelMagazines.VERSION,
        caliberId = caliberId,
        ammoType = nil,
        ammo = 0,
        capacity = capacity or 0,
        baseWeight = tonumber(baseWeight) or 0,
    }
end

local function sanitize(data, item)
    local defaults = defaultData(item)
    local changed = false
    if type(data) ~= "table" then
        return defaults, true
    end
    if data.version ~= IgstrelMagazines.VERSION then
        data.version = IgstrelMagazines.VERSION
        changed = true
    end
    if data.caliberId ~= defaults.caliberId then
        data.caliberId = defaults.caliberId
        changed = true
    end
    if tonumber(data.capacity) ~= defaults.capacity then
        data.capacity = defaults.capacity
        changed = true
    else
        data.capacity = defaults.capacity
    end
    if type(data.baseWeight) ~= "number" or data.baseWeight <= 0 then
        data.baseWeight = defaults.baseWeight
        changed = true
    end
    local ammo = toInt(data.ammo, 0)
    if ammo < 0 then
        ammo = 0
    end
    if ammo > data.capacity then
        ammo = data.capacity
    end
    if data.ammo ~= ammo then
        data.ammo = ammo
        changed = true
    end
    if ammo <= 0 then
        if data.ammoType ~= nil then
            data.ammoType = nil
            changed = true
        end
    elseif not IgstrelAmmo.TYPES[data.ammoType] then
        -- Unknown ammo type while rounds are present: treat as empty.
        data.ammo = 0
        data.ammoType = nil
        changed = true
    end
    return data, changed
end

function IgstrelMagazines.getWeightForData(data)
    if type(data) ~= "table" then
        return 0
    end
    local baseWeight = tonumber(data.baseWeight) or 0
    local perRound = IgstrelCalibers.getWeightPerRound(data.caliberId)
    return roundWeight(baseWeight + (tonumber(data.ammo) or 0) * perRound)
end

-- Apply dynamic weight to the physical magazine item (inventory and attached).
function IgstrelMagazines.applyWeight(item, data)
    if not item then
        return 0
    end
    data = data or IgstrelMagazines.peek(item)
    if not data then
        return 0
    end
    local weight = IgstrelMagazines.getWeightForData(data)
    pcall(function()
        item:setWeight(weight)
    end)
    if type(item.setActualWeight) == "function" then
        pcall(function()
            item:setActualWeight(weight)
        end)
    end
    return weight
end

-- Read magazine state without modifying the item (for tooltips/UI).
function IgstrelMagazines.peek(item)
    if not IgstrelMagazines.isMagazine(item) then
        return nil
    end
    local modData = nil
    if type(item.getModData) == "function" then
        local ok, value = pcall(function()
            return item:getModData()
        end)
        if ok then
            modData = value
        end
    end
    local source = modData and modData.Igstrel
    local copy = nil
    if type(source) == "table" then
        copy = {
            version = source.version,
            caliberId = source.caliberId,
            ammoType = source.ammoType,
            ammo = source.ammo,
            capacity = source.capacity,
            baseWeight = source.baseWeight,
        }
    end
    local data = sanitize(copy, item)
    return data
end

-- Read and persist normalized magazine state; also refresh dynamic weight.
function IgstrelMagazines.normalize(item)
    if not IgstrelMagazines.isMagazine(item) then
        return nil
    end
    local modData = item:getModData()
    if not modData then
        return nil
    end
    local data, changed = sanitize(modData.Igstrel, item)
    if changed then
        modData.Igstrel = data
    end
    IgstrelMagazines.applyWeight(item, data)
    return data
end

function IgstrelMagazines.getSlotCount(state)
    return IgstrelState.getMagSlotCount(state)
end

function IgstrelMagazines.slotType(slot)
    local index = IgstrelConfig.magSlotIndex(slot)
    if not index or index < 1 then
        return nil
    end
    return IgstrelConfig.magSlotType(index)
end

function IgstrelMagazines.slotFromName(slotName)
    return IgstrelMagazines.slotType(slotName)
end

function IgstrelMagazines.slotIndex(slot)
    local index = IgstrelConfig.magSlotIndex(slot)
    if type(index) ~= "number" or index < 1 then
        return nil
    end
    return math.floor(index)
end

function IgstrelMagazines.getSlot(weapon, slot)
    if not weapon or type(weapon.getWeaponPart) ~= "function" then
        return nil
    end
    local slotType = IgstrelMagazines.slotType(slot)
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

function IgstrelMagazines.getAttached(weapon)
    return IgstrelMagazines.getSlot(weapon, 1)
end

function IgstrelMagazines.isDualBody(state)
    return IgstrelMagazines.getSlotCount(state) >= 2
end

function IgstrelMagazines.isCompatibleWithWeapon(weapon, item)
    local caliberId = IgstrelMagazines.getCaliber(item)
    if not caliberId then
        return false
    end
    local state = (IgstrelState and IgstrelState.normalize and IgstrelState.normalize(weapon)) or nil
    if not state then
        return false
    end
    return state.caliberId == caliberId
end

-- Slot order for the next shot: selected slot first, then all other slots as
-- fallback; in "alternate" mode start at cycleNextSlot and wrap around.
local function slotOrder(state)
    local count = IgstrelMagazines.getSlotCount(state)
    if count <= 0 then
        return {}
    end
    local order = {}
    if state.magazineSelection == "alternate" then
        local start = clampInt(state.cycleNextSlot, 1, count)
        for offset = 0, count - 1 do
            table.insert(order, ((start - 1 + offset) % count) + 1)
        end
    else
        local selected = clampInt(state.activeMagSlot, 1, count)
        table.insert(order, selected)
        for index = 1, count do
            if index ~= selected then
                table.insert(order, index)
            end
        end
    end
    return order
end

-- Choose the magazine for the next shot. Returns ok, slotType, mag, data, reason.
function IgstrelMagazines.getActive(weapon, state)
    state = state or (IgstrelState and IgstrelState.normalize and IgstrelState.normalize(weapon))
    if not state then
        return false, nil, nil, nil, "no_state"
    end
    local order = slotOrder(state)
    if #order == 0 then
        return false, nil, nil, nil, "no_magazine"
    end
    local hasAnyMag = false
    local hasEmpty = false
    local hasWrongCaliber = false
    for _, index in ipairs(order) do
        local slotType = IgstrelConfig.magSlotType(index)
        local mag = IgstrelMagazines.getSlot(weapon, slotType)
        if mag then
            hasAnyMag = true
            local data = IgstrelMagazines.peek(mag)
            if data then
                if data.caliberId ~= state.caliberId then
                    hasWrongCaliber = true
                elseif data.ammo > 0 then
                    return true, slotType, mag, data, "ok"
                else
                    hasEmpty = true
                end
            else
                hasEmpty = true
            end
        end
    end
    if hasEmpty then
        return false, nil, nil, nil, "empty_magazine"
    end
    if hasWrongCaliber then
        return false, nil, nil, nil, "wrong_caliber"
    end
    if hasAnyMag then
        return false, nil, nil, nil, "empty_magazine"
    end
    return false, nil, nil, nil, "no_magazine"
end

-- Preferred slot index when no active magazine exists.
function IgstrelMagazines.getPreferredSlotIndex(state)
    local count = IgstrelMagazines.getSlotCount(state)
    if count <= 0 then
        return nil
    end
    if state.magazineSelection == "alternate" then
        return clampInt(state.cycleNextSlot, 1, count)
    end
    return clampInt(state.activeMagSlot, 1, count)
end

-- After a shot in "alternate" mode advance cycleNextSlot to the next slot.
function IgstrelMagazines.advanceCycle(weapon, state, shotSlotType)
    if not state or state.magazineSelection ~= "alternate" then
        return
    end
    local count = IgstrelMagazines.getSlotCount(state)
    if count <= 0 then
        return
    end
    local index = IgstrelMagazines.slotIndex(shotSlotType) or 1
    local nextIndex = (index % count) + 1
    if state.cycleNextSlot ~= nextIndex then
        state.cycleNextSlot = nextIndex
        if weapon then
            weapon:getModData().Igstrel = state
        end
    end
end

-- Can the magazine in this slot be detached? Empty: yes. Loaded: only when
-- the body allows loaded magazine swaps (body.rules.allowLoadedMagSwap).
function IgstrelMagazines.canDetachFromSlot(weapon, state, slot)
    slot = IgstrelMagazines.slotType(slot)
    state = state or (IgstrelState and IgstrelState.normalize and IgstrelState.normalize(weapon))
    if not state or not slot then
        return false, "no_magazine"
    end
    local index = IgstrelMagazines.slotIndex(slot)
    if not index or index > IgstrelMagazines.getSlotCount(state) then
        return false, "no_magazine"
    end
    local mag = IgstrelMagazines.getSlot(weapon, slot)
    if not mag then
        return false, "no_magazine"
    end
    local data = IgstrelMagazines.peek(mag)
    if data and data.ammo > 0 then
        local body = IgstrelBodies.get(state.bodyId)
        local rules = IgstrelBodies.getRules(body)
        if not rules.allowLoadedMagSwap then
            return false, "magazine_not_empty"
        end
    end
    return true, "ok"
end

local function itemContainer(item)
    if item and type(item.getContainer) == "function" then
        local ok, container = pcall(function()
            return item:getContainer()
        end)
        if ok and container ~= nil then
            return container
        end
    end
    return nil
end

local function removeItemFromInventory(player, item)
    local container = itemContainer(item)
    if not container and player then
        container = player:getInventory()
    end
    if not container then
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

-- Server-side primitive: attach a magazine item (already in inventory) to a slot.
function IgstrelMagazines.attachFromInventory(player, weapon, mag, slot)
    if not player or not weapon or not mag then
        return false, "bad_args"
    end
    if not IgstrelMagazines.isMagazine(mag) then
        return false, "not_a_magazine"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local index = IgstrelMagazines.slotIndex(slot)
    if not index or index > IgstrelMagazines.getSlotCount(state) then
        return false, "no_magazine_slot"
    end
    local slotType = IgstrelConfig.magSlotType(index)
    if IgstrelMagazines.getSlot(weapon, slotType) ~= nil then
        return false, "slot_occupied"
    end
    if not IgstrelMagazines.isCompatibleWithWeapon(weapon, mag) then
        return false, "wrong_caliber"
    end
    local data = IgstrelMagazines.normalize(mag)
    if not data then
        return false, "no_data"
    end
    setPartType(mag, slotType)
    weapon:attachWeaponPart(player, mag)
    local attached = IgstrelMagazines.getSlot(weapon, slotType)
    if attached ~= mag then
        setPartType(mag, IgstrelConfig.PART_TYPE_MAG_INVENTORY)
        return false, "attach_failed"
    end
    removeItemFromInventory(player, mag)
    IgstrelMagazines.applyWeight(mag, data)
    return true, "ok"
end

-- Server-side primitive: detach a magazine slot and return the item to inventory.
function IgstrelMagazines.detachToInventory(player, weapon, slot)
    local slotType = IgstrelMagazines.slotType(slot)
    if not slotType then
        return nil, "no_magazine"
    end
    local mag = IgstrelMagazines.getSlot(weapon, slotType)
    if not mag then
        return nil, "no_magazine"
    end
    weapon:detachWeaponPart(player, mag)
    setPartType(mag, IgstrelConfig.PART_TYPE_MAG_INVENTORY)
    local data = IgstrelMagazines.normalize(mag)
    local inventory = player:getInventory()
    local added = inventory:AddItem(mag)
    if data then
        IgstrelMagazines.applyWeight(mag, data)
    end
    return mag, nil, added ~= nil
end

-- Consume one round from the specified magazine slot.
-- Returns ammoType (captured before decrement), data, error.
function IgstrelMagazines.consumeRound(weapon, slot)
    local slotType = IgstrelMagazines.slotType(slot)
    if not slotType then
        return nil, nil, "no_magazine"
    end
    local mag = IgstrelMagazines.getSlot(weapon, slotType)
    if not mag then
        return nil, nil, "no_magazine"
    end
    local data = IgstrelMagazines.normalize(mag)
    if not data or data.ammo <= 0 then
        return nil, nil, "empty_magazine"
    end
    local ammoType = data.ammoType
    data.ammo = data.ammo - 1
    if data.ammo <= 0 then
        data.ammo = 0
        data.ammoType = nil
    end
    mag:getModData().Igstrel = data
    IgstrelMagazines.applyWeight(mag, data)
    return ammoType, data, nil
end

local function forEachInventoryItem(container, callback, depth)
    if not container then
        return
    end
    depth = depth or 0
    if depth > 4 then
        return
    end
    local okItems, items = pcall(function()
        return container:getItems()
    end)
    if not okItems or not items then
        return
    end
    local size = items:size()
    for i = 0, size - 1 do
        local item = items:get(i)
        if item then
            callback(item)
            if type(item.getItemContainer) == "function" then
                local okContainer, subContainer = pcall(function()
                    return item:getItemContainer()
                end)
                if okContainer and subContainer ~= nil then
                    forEachInventoryItem(subContainer, callback, depth + 1)
                end
            end
        end
    end
end

function IgstrelMagazines.forEachInventoryItem(player, callback)
    if player then
        forEachInventoryItem(player:getInventory(), callback)
    end
end

function IgstrelMagazines.countAmmoInInventory(player, caliberId, ammoType)
    local itemType = IgstrelAmmo.getItemType(caliberId, ammoType)
    if not itemType or not player then
        return 0, nil
    end
    local count = 0
    forEachInventoryItem(player:getInventory(), function(item)
        if itemFullType(item) == itemType then
            count = count + 1
        end
    end)
    return count, itemType
end

-- Insert rounds of the chosen type into a magazine from the player's inventory.
function IgstrelMagazines.loadFromInventory(player, mag, ammoType, maxRounds)
    if not player or not mag then
        return 0, "bad_args"
    end
    if not IgstrelMagazines.isMagazine(mag) then
        return 0, "not_a_magazine"
    end
    if not IgstrelAmmo.TYPES[ammoType] then
        return 0, "bad_type"
    end
    local data = IgstrelMagazines.normalize(mag)
    if not data then
        return 0, "no_data"
    end
    if data.ammo >= data.capacity then
        return 0, "full"
    end
    if data.ammo > 0 and data.ammoType ~= ammoType then
        return 0, "wrong_type"
    end
    local itemType = IgstrelAmmo.getItemType(data.caliberId, ammoType)
    if not itemType then
        return 0, "no_ammo_item"
    end

    local need = data.capacity - data.ammo
    if maxRounds and maxRounds > 0 and maxRounds < need then
        need = maxRounds
    end

    local toRemove = {}
    forEachInventoryItem(player:getInventory(), function(item)
        if #toRemove < need and itemFullType(item) == itemType then
            table.insert(toRemove, item)
        end
    end)

    local loaded = 0
    for _, item in ipairs(toRemove) do
        local container = itemContainer(item) or player:getInventory()
        container:Remove(item)
        loaded = loaded + 1
        if type(sendRemoveItemFromContainer) == "function" then
            pcall(function()
                sendRemoveItemFromContainer(container, item)
            end)
        end
    end

    if loaded > 0 then
        data.ammo = data.ammo + loaded
        data.ammoType = ammoType
        mag:getModData().Igstrel = data
        IgstrelMagazines.applyWeight(mag, data)
    end
    return loaded, nil
end

-- Pick a loaded compatible magazine from the inventory for R:
-- same ammo type as the current active magazine first, else any loaded one.
function IgstrelMagazines.findLoadedReplacement(player, caliberId, preferredAmmoType)
    local sameType = nil
    local anyLoaded = nil
    if not player then
        return nil
    end
    forEachInventoryItem(player:getInventory(), function(item)
        if IgstrelMagazines.isMagazine(item) and IgstrelMagazines.getCaliber(item) == caliberId then
            local data = IgstrelMagazines.peek(item)
            if data and data.ammo > 0 then
                if not anyLoaded then
                    anyLoaded = item
                end
                if preferredAmmoType and data.ammoType == preferredAmmoType and not sameType then
                    sameType = item
                end
            end
        end
    end)
    return sameType or anyLoaded
end

-- Non-mutating pre-check for R (used by the timed action validity checks).
function IgstrelMagazines.canSwapByR(player, weapon)
    if not player or not weapon then
        return false, "bad_args"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local count = IgstrelMagazines.getSlotCount(state)
    if count <= 0 then
        return false, "no_magazine"
    end
    local activeOk, activeSlot, activeMag, activeData = IgstrelMagazines.getActive(weapon, state)
    local targetIndex = nil
    if activeOk and activeSlot then
        targetIndex = IgstrelMagazines.slotIndex(activeSlot)
    else
        targetIndex = IgstrelMagazines.getPreferredSlotIndex(state)
    end
    targetIndex = clampInt(targetIndex or 1, 1, count)
    local targetSlot = IgstrelConfig.magSlotType(targetIndex)
    local currentMag = IgstrelMagazines.getSlot(weapon, targetSlot)
    local currentData = currentMag and IgstrelMagazines.peek(currentMag) or nil
    local body = IgstrelBodies.get(state.bodyId)
    local rules = IgstrelBodies.getRules(body)
    if currentData and currentData.ammo > 0 and not rules.allowLoadedMagSwap then
        return false, "magazine_not_empty", targetSlot
    end
    local preferredAmmoType = nil
    if activeOk and activeData and activeData.ammo > 0 then
        preferredAmmoType = activeData.ammoType
    elseif currentData and currentData.ammo > 0 then
        preferredAmmoType = currentData.ammoType
    end
    local replacement = IgstrelMagazines.findLoadedReplacement(player, state.caliberId, preferredAmmoType)
    if replacement then
        return true, "ok", targetSlot
    end
    if not currentMag then
        return false, "no_magazine", targetSlot
    end
    return true, "ok", targetSlot
end

-- R key: replace the current active magazine with a loaded compatible one from
-- the inventory; if there is none, detach the current magazine.
-- Returns ok, reason, slotType, newMag.
function IgstrelMagazines.swapByR(player, weapon)
    if not player or not weapon then
        return false, "bad_args"
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    local count = IgstrelMagazines.getSlotCount(state)
    if count <= 0 then
        return false, "no_magazine"
    end
    local activeOk, activeSlot, activeMag, activeData = IgstrelMagazines.getActive(weapon, state)
    local targetIndex = nil
    if activeOk and activeSlot then
        targetIndex = IgstrelMagazines.slotIndex(activeSlot)
    else
        targetIndex = IgstrelMagazines.getPreferredSlotIndex(state)
    end
    targetIndex = clampInt(targetIndex or 1, 1, count)
    local targetSlot = IgstrelConfig.magSlotType(targetIndex)
    local currentMag = IgstrelMagazines.getSlot(weapon, targetSlot)
    local currentData = currentMag and IgstrelMagazines.peek(currentMag) or nil
    local body = IgstrelBodies.get(state.bodyId)
    local rules = IgstrelBodies.getRules(body)
    if currentData and currentData.ammo > 0 and not rules.allowLoadedMagSwap then
        return false, "magazine_not_empty"
    end

    local preferredAmmoType = nil
    if activeOk and activeData and activeData.ammo > 0 then
        preferredAmmoType = activeData.ammoType
    elseif currentData and currentData.ammo > 0 then
        preferredAmmoType = currentData.ammoType
    end

    local replacement = IgstrelMagazines.findLoadedReplacement(player, state.caliberId, preferredAmmoType)
    if not replacement then
        if not currentMag then
            return false, "no_magazine"
        end
        local detached, detachError = IgstrelMagazines.detachToInventory(player, weapon, targetSlot)
        if not detached then
            return false, detachError or "detach_failed"
        end
        return true, "detached", targetSlot, nil
    end

    local detachedMag = nil
    if currentMag then
        local detached, detachError = IgstrelMagazines.detachToInventory(player, weapon, targetSlot)
        if not detached then
            return false, detachError or "detach_failed"
        end
        detachedMag = detached
    end
    local attached, attachError = IgstrelMagazines.attachFromInventory(player, weapon, replacement, targetSlot)
    if not attached then
        if detachedMag then
            IgstrelMagazines.attachFromInventory(player, weapon, detachedMag, targetSlot)
        end
        return false, attachError or "attach_failed"
    end
    return true, "ok", targetSlot, replacement
end

-- Timed R swap duration in ticks: base 25 modified by magSwapSpeedPercent
-- (negative percent = faster), clamped to at least MAG_SWAP_MIN_TICKS.
function IgstrelMagazines.getSwapDuration(weapon, state)
    state = state or (IgstrelState and IgstrelState.normalize and IgstrelState.normalize(weapon))
    if IgstrelStats == nil then
        require "Igstrel/IgstrelStats"
    end
    local percent = 0
    if IgstrelStats and type(IgstrelStats.getMagSwapSpeedPercent) == "function" then
        percent = IgstrelStats.getMagSwapSpeedPercent(state)
    end
    local base = tonumber(IgstrelConfig.MAG_SWAP_BASE_TICKS) or 25
    local minTicks = tonumber(IgstrelConfig.MAG_SWAP_MIN_TICKS) or 5
    local ticks = math.floor(base * (1 + percent / 100) + 0.5)
    if ticks < minTicks then
        ticks = minTicks
    end
    return ticks, percent
end

return IgstrelMagazines
