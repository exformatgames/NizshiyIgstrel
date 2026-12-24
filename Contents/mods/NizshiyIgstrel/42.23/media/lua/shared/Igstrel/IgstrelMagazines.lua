-- Nizshiy: Igstrel - magazines as physical items (Mod-1 + Mod-3 dual magazine).
-- Magazine state lives in item:getModData().Igstrel:
--   { version = 1, caliberId = "Pistol", ammoType = "Simple", ammo = 5, capacity = 5 }
-- Slots: "IgstrelMag" (primary) and "IgstrelMag2" (secondary, dual bodies only).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelBodies"

IgstrelMagazines = IgstrelMagazines or {}

IgstrelMagazines.DUAL_MODES = { "first", "second", "alternate" }
IgstrelMagazines.VERSION = 1
IgstrelMagazines.SLOT_PRIMARY = "IgstrelMag"
IgstrelMagazines.SLOT_SECONDARY = "IgstrelMag2"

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

function IgstrelMagazines.isMagazine(item)
    local fullType = itemFullType(item)
    if not fullType then
        return false
    end
    return IgstrelCalibers.MAG_TO_CALIBER[fullType] ~= nil
end

function IgstrelMagazines.getCaliber(item)
    local fullType = itemFullType(item)
    if not fullType then
        return nil
    end
    return IgstrelCalibers.MAG_TO_CALIBER[fullType]
end

local function defaultData(item)
    local fullType = itemFullType(item)
    local caliberId = fullType and IgstrelCalibers.MAG_TO_CALIBER[fullType] or nil
    local caliber = caliberId and IgstrelCalibers.LIST[caliberId] or nil
    return {
        version = IgstrelMagazines.VERSION,
        caliberId = caliberId,
        ammoType = nil,
        ammo = 0,
        capacity = caliber and caliber.capacity or 0,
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
    if data.capacity ~= defaults.capacity then
        data.capacity = defaults.capacity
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
        }
    end
    local data = sanitize(copy, item)
    return data
end

-- Read and persist normalized magazine state.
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
    return data
end

local function setPartType(item, partType)
    if item and type(item.setPartType) == "function" then
        pcall(function()
            item:setPartType(partType)
        end)
    end
end

function IgstrelMagazines.slotFromName(slotName)
    if slotName == IgstrelMagazines.SLOT_SECONDARY or slotName == "secondary" then
        return IgstrelMagazines.SLOT_SECONDARY
    end
    return IgstrelMagazines.SLOT_PRIMARY
end

function IgstrelMagazines.isSecondarySlot(slotType)
    return slotType == IgstrelMagazines.SLOT_SECONDARY
end

function IgstrelMagazines.getSlot(weapon, slotType)
    if not weapon or type(weapon.getWeaponPart) ~= "function" then
        return nil
    end
    slotType = IgstrelMagazines.slotFromName(slotType)
    local ok, part = pcall(function()
        return weapon:getWeaponPart(slotType)
    end)
    if ok then
        return part
    end
    return nil
end

function IgstrelMagazines.getAttached(weapon)
    return IgstrelMagazines.getSlot(weapon, IgstrelMagazines.SLOT_PRIMARY)
end

function IgstrelMagazines.getAttachedSecondary(weapon)
    return IgstrelMagazines.getSlot(weapon, IgstrelMagazines.SLOT_SECONDARY)
end

function IgstrelMagazines.isDualBody(state)
    if not state then
        return false
    end
    local body = IgstrelBodies.get(state.bodyId)
    return body ~= nil and body.dualMagazine == true
end

function IgstrelMagazines.isCompatibleWithWeapon(weapon, item)
    local caliberId = IgstrelMagazines.getCaliber(item)
    if not caliberId then
        return false
    end
    local state = IgstrelState and IgstrelState.normalize and IgstrelState.normalize(weapon) or nil
    if not state then
        return false
    end
    return state.caliberId == caliberId
end

-- Choose the magazine for the next shot according to dualMode.
-- Returns ok, slotType, mag, data, reason.
-- "first" -> primary only; "second" -> secondary only; "alternate" -> current
-- dualNext mag, falling back to the other one if the first is empty/missing.
function IgstrelMagazines.getActive(weapon, state)
    state = state or (IgstrelState and IgstrelState.normalize and IgstrelState.normalize(weapon))
    if not state then
        return false, nil, nil, nil, "no_state"
    end
    local dual = IgstrelMagazines.isDualBody(state)
    local slots = nil
    if dual and state.dualMode == "second" then
        slots = { IgstrelMagazines.SLOT_SECONDARY }
    elseif dual and state.dualMode == "alternate" then
        if state.dualNext == "secondary" then
            slots = { IgstrelMagazines.SLOT_SECONDARY, IgstrelMagazines.SLOT_PRIMARY }
        else
            slots = { IgstrelMagazines.SLOT_PRIMARY, IgstrelMagazines.SLOT_SECONDARY }
        end
    else
        slots = { IgstrelMagazines.SLOT_PRIMARY }
    end

    local reason = "no_magazine"
    for _, slotType in ipairs(slots) do
        local mag = IgstrelMagazines.getSlot(weapon, slotType)
        if mag then
            local data = IgstrelMagazines.peek(mag)
            if data and data.ammo > 0 then
                if data.caliberId == state.caliberId then
                    return true, slotType, mag, data, "ok"
                end
                reason = "wrong_caliber"
            else
                reason = "empty_magazine"
            end
        end
    end
    return false, nil, nil, nil, reason
end

-- Can the magazine in this slot be removed?
-- Empty magazine: always. Non-empty: only on a dual body that allows removing
-- a loaded magazine when two magazines are installed (RULES 3).
function IgstrelMagazines.canDetachFromSlot(weapon, state, slotType)
    slotType = IgstrelMagazines.slotFromName(slotType)
    state = state or (IgstrelState and IgstrelState.normalize and IgstrelState.normalize(weapon))
    local mag = IgstrelMagazines.getSlot(weapon, slotType)
    if not mag then
        return false, "no_magazine"
    end
    local data = IgstrelMagazines.peek(mag)
    if data and data.ammo > 0 then
        local body = state and IgstrelBodies.get(state.bodyId) or nil
        if not (body and body.dualMagazine and body.allowRemoveLoadedMag) then
            return false, "magazine_not_empty"
        end
        local primary = IgstrelMagazines.getSlot(weapon, IgstrelMagazines.SLOT_PRIMARY)
        local secondary = IgstrelMagazines.getSlot(weapon, IgstrelMagazines.SLOT_SECONDARY)
        if not (primary and secondary) then
            return false, "magazine_not_empty"
        end
    end
    return true, "ok"
end

-- Server-side primitive: attach a magazine item (already in inventory) to a slot.
-- The item is removed from the inventory after a successful attach (Mod-0, D2).
function IgstrelMagazines.attachFromInventory(player, weapon, mag, slotType)
    if not player or not weapon or not mag then
        return false, "bad_args"
    end
    if not IgstrelMagazines.isMagazine(mag) then
        return false, "not_a_magazine"
    end
    slotType = IgstrelMagazines.slotFromName(slotType)
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state"
    end
    if IgstrelMagazines.isSecondarySlot(slotType) and not IgstrelMagazines.isDualBody(state) then
        return false, "dual_not_supported"
    end
    if IgstrelMagazines.getSlot(weapon, slotType) ~= nil then
        return false, "slot_occupied"
    end
    if not IgstrelMagazines.isCompatibleWithWeapon(weapon, mag) then
        return false, "wrong_caliber"
    end
    IgstrelMagazines.normalize(mag)
    setPartType(mag, slotType)
    local inventory = player:getInventory()
    weapon:attachWeaponPart(player, mag)
    local attached = IgstrelMagazines.getSlot(weapon, slotType)
    if attached ~= mag then
        setPartType(mag, IgstrelMagazines.SLOT_PRIMARY)
        return false, "attach_failed"
    end
    inventory:Remove(mag)
    return true
end

-- Server-side primitive: detach a magazine slot and return the item to the inventory.
function IgstrelMagazines.detachToInventory(player, weapon, slotType)
    slotType = IgstrelMagazines.slotFromName(slotType)
    local mag = IgstrelMagazines.getSlot(weapon, slotType)
    if not mag then
        return nil, "no_magazine"
    end
    weapon:detachWeaponPart(player, mag)
    setPartType(mag, IgstrelMagazines.SLOT_PRIMARY)
    local inventory = player:getInventory()
    local added = inventory:AddItem(mag)
    return mag, nil, added ~= nil
end

-- Consume one round from the specified magazine slot (primary by default).
-- Returns ammoType (captured before decrement), data, error.
function IgstrelMagazines.consumeRound(weapon, slotType)
    slotType = IgstrelMagazines.slotFromName(slotType)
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
-- Each ammo item counts as one round. Partially filled magazines accept only
-- their current ammo type (RULES 3).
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
    local inventory = player:getInventory()
    forEachInventoryItem(inventory, function(item)
        if #toRemove < need and itemFullType(item) == itemType then
            table.insert(toRemove, item)
        end
    end)

    local loaded = 0
    for _, item in ipairs(toRemove) do
        -- ItemContainer:Remove returns void, so do not rely on its return value.
        local container = inventory
        if type(item.getContainer) == "function" then
            local ok, value = pcall(function()
                return item:getContainer()
            end)
            if ok and value ~= nil then
                container = value
            end
        end
        container:Remove(item)
        loaded = loaded + 1
        if sendRemoveItemFromContainer ~= nil then
            pcall(function()
                sendRemoveItemFromContainer(container, item)
            end)
        end
    end

    if loaded > 0 then
        data.ammo = data.ammo + loaded
        data.ammoType = ammoType
        mag:getModData().Igstrel = data
    end
    return loaded, nil
end

return IgstrelMagazines
