-- Nizshiy: Igstrel - station object, charging and trade services (Mod-4).
-- Station is a separate object based on the vanilla vending machine model
-- (Java tile objects cannot be subclassed from Lua, so the station reuses the
-- vending machine sprite and is marked via IsoObject modData).
-- All credit/state changes are server-side.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelInstall"
require "Igstrel/IgstrelEconomy"

IgstrelStation = IgstrelStation or {}

local MARKER_KEY = "IgstrelStation"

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

function IgstrelStation.isStationObject(obj)
    if not obj or type(obj.getModData) ~= "function" then
        return false
    end
    local ok, modData = pcall(function()
        return obj:getModData()
    end)
    if not ok or modData == nil then
        return false
    end
    local marker = modData[MARKER_KEY]
    return marker ~= nil and marker ~= false
end

function IgstrelStation.findStationObjectAt(x, y, z)
    if x == nil or y == nil or z == nil then
        return nil
    end
    local ix = math.floor(tonumber(x) or 0)
    local iy = math.floor(tonumber(y) or 0)
    local iz = math.floor(tonumber(z) or 0)
    local cell = nil
    if getCell ~= nil then
        local ok, value = pcall(function()
            return getCell()
        end)
        if ok then
            cell = value
        end
    end
    if not cell then
        return nil
    end
    local ok2, square = pcall(function()
        return cell:getGridSquare(ix, iy, iz)
    end)
    if not ok2 or not square then
        return nil
    end
    local okObjects, objects = pcall(function()
        return square:getObjects()
    end)
    if not okObjects or not objects then
        return nil
    end
    local size = objects:size()
    for i = 0, size - 1 do
        local obj = objects:get(i)
        if IgstrelStation.isStationObject(obj) then
            return obj
        end
    end
    return nil
end

function IgstrelStation.isNearbyStation(player, x, y, z)
    if not player then
        return false
    end
    if not IgstrelStation.findStationObjectAt(x, y, z) then
        return false
    end
    local px = tonumber(player:getX()) or 0
    local py = tonumber(player:getY()) or 0
    local pz = tonumber(player:getZ()) or 0
    local maxDistance = IgstrelConfig.STATION_MAX_DISTANCE or 3
    if math.abs(pz - math.floor(tonumber(z) or 0)) > 1 then
        return false
    end
    if math.abs(px - (tonumber(x) or 0)) > maxDistance then
        return false
    end
    if math.abs(py - (tonumber(y) or 0)) > maxDistance then
        return false
    end
    return true
end

-- Place a station object on the player's current square and consume the item.
function IgstrelStation.placeStation(player, item)
    if not player or not item then
        return false, "bad_args"
    end
    if itemFullType(item) ~= IgstrelConfig.STATION_ITEM_TYPE then
        return false, "not_station_item"
    end
    local square = player:getCurrentSquare()
    if not square then
        return false, "no_square"
    end
    local obj = nil
    local ok, value = pcall(function()
        return IsoObject.new(square, IgstrelConfig.STATION_SPRITE)
    end)
    if not ok or value == nil then
        return false, "create_failed"
    end
    obj = value
    local modData = obj:getModData()
    modData[MARKER_KEY] = { version = 1 }
    if type(obj.transmitModData) == "function" then
        pcall(function()
            obj:transmitModData()
        end)
    end
    local okAdd, addResult = pcall(function()
        return square:AddTileObject(obj)
    end)
    if not okAdd then
        return false, "add_failed"
    end
    local container = nil
    if type(item.getContainer) == "function" then
        local okContainer, c = pcall(function()
            return item:getContainer()
        end)
        if okContainer then
            container = c
        end
    end
    if container == nil then
        container = player:getInventory()
    end
    container:Remove(item)
    return true, "ok", obj
end

-- ============================ Charging ============================

function IgstrelStation.chargeBuiltin(player, weapon)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon", 0, 0
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false, "no_state", 0, 0
    end
    local battery = state.builtInBattery
    local missing = math.max(0, (tonumber(battery.capacity) or 0) - (tonumber(battery.charge) or 0))
    if missing <= 0 then
        return false, "already_full", 0, 0
    end
    local cost = IgstrelEconomy.getEnergyChargeCost(missing)
    if not IgstrelEconomy.spendCredits(player, cost) then
        return false, "not_enough_credits", cost, missing
    end
    battery.charge = battery.capacity
    weapon:getModData().Igstrel = state
    return true, "ok", cost, missing
end

function IgstrelStation.chargeBattery(player, batteryItem)
    if not IgstrelInstall.isBatteryItem(batteryItem) then
        return false, "not_battery", 0, 0
    end
    local data = IgstrelInstall.normalizeBattery(batteryItem)
    if not data then
        return false, "no_battery_data", 0, 0
    end
    local missing = math.max(0, (tonumber(data.capacity) or 0) - (tonumber(data.charge) or 0))
    if missing <= 0 then
        return false, "already_full", 0, 0
    end
    local cost = IgstrelEconomy.getEnergyChargeCost(missing)
    if not IgstrelEconomy.spendCredits(player, cost) then
        return false, "not_enough_credits", cost, missing
    end
    data.charge = data.capacity
    batteryItem:getModData().Igstrel = data
    return true, "ok", cost, missing
end

-- ============================ Magazines ============================

function IgstrelStation.planMagazineLoad(player, mag, ammoType)
    if not IgstrelMagazines.isMagazine(mag) then
        return nil, "not_a_magazine"
    end
    if not IgstrelAmmo.TYPES[ammoType] then
        return nil, "bad_type"
    end
    local data = IgstrelMagazines.peek(mag)
    if not data then
        return nil, "no_data"
    end
    if data.ammo >= data.capacity then
        return nil, "full"
    end
    if data.ammo > 0 and data.ammoType ~= ammoType then
        return nil, "wrong_type"
    end
    if not IgstrelAmmo.getItemType(data.caliberId, ammoType) then
        return nil, "no_ammo_item"
    end
    local need = data.capacity - data.ammo
    local available = IgstrelMagazines.countAmmoInInventory(player, data.caliberId, ammoType)
    local fromInventory = math.min(need, available)
    local created = need - fromInventory
    -- Using the player's own ammo stock is cheaper than station-created rounds.
    local cost = fromInventory * IgstrelEconomy.PRICE_PER_ROUND_INVENTORY
        + created * IgstrelEconomy.PRICE_PER_ROUND_STATION
    return {
        need = need,
        fromInventory = fromInventory,
        created = created,
        cost = cost,
        ammoType = ammoType,
        caliberId = data.caliberId,
    }
end

-- Station magazine loading (RULES 3): empty mag - any type; partially filled -
-- only the current type; only at a station. The player's own ammo stock is
-- consumed first (cheaper per round), the station creates the missing rounds
-- for a higher per-round price.
function IgstrelStation.loadMagazine(player, mag, ammoType)
    local plan, planReason = IgstrelStation.planMagazineLoad(player, mag, ammoType)
    if not plan then
        return 0, planReason or "cannot_load", 0, 0
    end
    if not IgstrelEconomy.canAfford(player, plan.cost) then
        return 0, "not_enough_credits", plan.cost, 0
    end
    local loadedFromInventory = 0
    if plan.fromInventory > 0 then
        local loaded = IgstrelMagazines.loadFromInventory(player, mag, ammoType, plan.fromInventory)
        loadedFromInventory = tonumber(loaded) or 0
    end
    local data = IgstrelMagazines.normalize(mag)
    if not data then
        return 0, "no_data", 0, 0
    end
    local created = math.max(0, data.capacity - data.ammo)
    local totalCost = loadedFromInventory * IgstrelEconomy.PRICE_PER_ROUND_INVENTORY
        + created * IgstrelEconomy.PRICE_PER_ROUND_STATION
    if totalCost > 0 and not IgstrelEconomy.spendCredits(player, totalCost) then
        return loadedFromInventory, "not_enough_credits", totalCost, 0
    end
    if created > 0 then
        data.ammo = data.ammo + created
        data.ammoType = ammoType
        mag:getModData().Igstrel = data
    elseif loadedFromInventory > 0 then
        data.ammoType = ammoType
        mag:getModData().Igstrel = data
    end
    return loadedFromInventory + created, "ok", totalCost, created
end

-- ============================ Repair ============================

-- Alternative (non-credit) repair conditions, SLOT_SYSTEM_PLAN §12.6 / §16.2.
-- First version is a stub / extension point: the list is reported in the UI and
-- checked by getRepairConditions, but only the credits path is implemented.
IgstrelStation.REPAIR_ALTERNATIVES = {
    { id = "electronics", kind = "item", itemType = "Base.ElectronicsScrap", count = 1, nameKey = "IGUI_Igstrel_Repair_Electronics" },
    { id = "duct_tape", kind = "item", itemType = "Base.DuctTape", count = 1, nameKey = "IGUI_Igstrel_Repair_DuctTape" },
    { id = "screws", kind = "item", itemType = "Base.Screws", count = 4, nameKey = "IGUI_Igstrel_Repair_Screws" },
    { id = "screwdriver", kind = "item", itemType = "Base.Screwdriver", count = 1, nameKey = "IGUI_Igstrel_Repair_Screwdriver" },
    { id = "electricity", kind = "skill", skill = "Electricity", level = 5, nameKey = "IGUI_Igstrel_Repair_Electricity" },
    { id = "aiming", kind = "skill", skill = "Aiming", level = 5, nameKey = "IGUI_Igstrel_Repair_Aiming" },
}

local function countInventoryType(player, itemType)
    local count = 0
    if not player or not itemType then
        return 0
    end
    local inventory = player:getInventory()
    if not inventory or type(inventory.getItems) ~= "function" then
        return 0
    end
    local ok, items = pcall(function()
        return inventory:getItems()
    end)
    if not ok or not items then
        return 0
    end
    for i = 0, items:size() - 1 do
        local item = items:get(i)
        if item and itemFullType(item) == itemType then
            count = count + 1
        end
    end
    return count
end

local function getSkillLevel(player, skillName)
    if not player or type(player.getPerkLevel) ~= "function" or Perks == nil then
        return 0
    end
    local perk = Perks[skillName]
    if perk == nil then
        return 0
    end
    local ok, level = pcall(function()
        return player:getPerkLevel(perk)
    end)
    if ok then
        return tonumber(level) or 0
    end
    return 0
end

-- Reports which alternative repair conditions the player currently meets (stub).
function IgstrelStation.getRepairConditions(player)
    local result = {}
    for _, entry in ipairs(IgstrelStation.REPAIR_ALTERNATIVES) do
        local present = false
        local have = 0
        if entry.kind == "item" then
            have = countInventoryType(player, entry.itemType)
            present = have >= (entry.count or 1)
        elseif entry.kind == "skill" then
            have = getSkillLevel(player, entry.skill)
            present = have >= (entry.level or 1)
        end
        table.insert(result, {
            id = entry.id,
            kind = entry.kind,
            nameKey = entry.nameKey,
            present = present,
            have = have,
            need = entry.count or entry.level or 1,
        })
    end
    return result
end

-- Extension point for the future "repair by conditions" path (stub).
function IgstrelStation.canRepairByConditions(weapon, player)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon"
    end
    local conditions = IgstrelStation.getRepairConditions(player)
    local allPresent = true
    for _, condition in ipairs(conditions) do
        if not condition.present then
            allPresent = false
            break
        end
    end
    if not allPresent then
        return false, "missing_requirement", conditions
    end
    return false, "not_implemented", conditions
end

local function weaponConditionInfo(weapon)
    local current = 0
    local maximum = 0
    if type(weapon.getCondition) == "function" then
        local ok, value = pcall(function()
            return weapon:getCondition()
        end)
        if ok then
            current = math.floor(tonumber(value) or 0)
        end
    end
    if type(weapon.getConditionMax) == "function" then
        local ok, value = pcall(function()
            return weapon:getConditionMax()
        end)
        if ok then
            maximum = math.floor(tonumber(value) or 0)
        end
    end
    if current < 0 then
        current = 0
    end
    if maximum < 0 then
        maximum = 0
    end
    if current > maximum then
        current = maximum
    end
    return current, maximum, math.max(0, maximum - current)
end

-- Checks whether the weapon can be repaired at the station with credits.
-- context may be the player or a table { player = player }.
function IgstrelStation.canRepair(weapon, context)
    if not IgstrelState.isWeapon(weapon) then
        return false, "not_weapon", 0, 0
    end
    local player = context
    if type(context) == "table" and context.player ~= nil then
        player = context.player
    end
    local _, _, missing = weaponConditionInfo(weapon)
    if missing <= 0 then
        return false, "already_full", 0, 0
    end
    local cost = IgstrelEconomy.getRepairCost(player, missing)
    return true, "ok", cost, missing
end

-- Station repair: pay credits (2 x missing condition x IgstrelTrust) and restore
-- Condition to ConditionMax (SLOT_SYSTEM_PLAN §16.2).
-- payment = "credits" (default) or "conditions" (stub, see canRepairByConditions).
function IgstrelStation.repair(player, weapon, payment)
    if not player or not weapon then
        return false, "bad_args", 0, 0
    end
    if payment == "conditions" then
        local ok, reason = IgstrelStation.canRepairByConditions(weapon, player)
        return ok, reason, 0, 0
    end
    local ok, reason, cost, missing = IgstrelStation.canRepair(weapon, player)
    if not ok then
        return false, reason, cost or 0, 0
    end
    if not IgstrelEconomy.spendCredits(player, cost) then
        return false, "not_enough_credits", cost, 0
    end
    if type(weapon.setCondition) == "function" then
        local _, maximum = weaponConditionInfo(weapon)
        pcall(function()
            weapon:setCondition(maximum)
        end)
    end
    return true, "ok", cost, missing
end

-- ============================ Trade ============================

function IgstrelStation.buyItem(player, itemType)
    local entry = IgstrelEconomy.getCatalogEntry(itemType)
    if not entry then
        return false, "unknown_item", 0
    end
    if not IgstrelEconomy.canAfford(player, entry.price) then
        return false, "not_enough_credits", entry.price
    end
    local item = player:getInventory():AddItem(itemType)
    if not item then
        return false, "add_failed", entry.price
    end
    if IgstrelInstall.isBatteryItem(item) then
        IgstrelInstall.normalizeBattery(item)
    elseif IgstrelMagazines.isMagazine(item) then
        IgstrelMagazines.normalize(item)
    elseif IgstrelInstall.getBodyIdFromItem(item) then
        IgstrelInstall.normalizeBodyItem(item, IgstrelInstall.getBodyIdFromItem(item))
    elseif IgstrelState.isWeapon(item) then
        IgstrelState.normalize(item)
    end
    IgstrelEconomy.spendCredits(player, entry.price)
    return true, "ok", entry.price
end

function IgstrelStation.sellItem(player, item)
    if not player or not item then
        return false, "bad_args", 0
    end
    local fullType = itemFullType(item)
    if not fullType then
        return false, "bad_item", 0
    end
    local price = IgstrelEconomy.getSellPrice(fullType)
    if not price or price <= 0 then
        return false, "not_sellable", 0
    end
    local container = nil
    if type(item.getContainer) == "function" then
        local ok, value = pcall(function()
            return item:getContainer()
        end)
        if ok then
            container = value
        end
    end
    if container == nil then
        return false, "item_not_in_inventory", 0
    end
    container:Remove(item)
    IgstrelEconomy.addCredits(player, price)
    return true, "ok", price
end

return IgstrelStation
