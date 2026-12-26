-- Nizshiy: Igstrel - shot cost C and energy distribution (Mod-1).
-- Contract and algorithm: MODIFICATIONS 5.
-- All values are integer hundredths of a unit (1 unit = 100).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelState"

IgstrelEnergy = IgstrelEnergy or {}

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

function IgstrelEnergy.getAttachedPart(weapon, partType)
    if not weapon or type(weapon.getWeaponPart) ~= "function" or not partType then
        return nil
    end
    local ok, part = pcall(function()
        return weapon:getWeaponPart(partType)
    end)
    if ok then
        return part
    end
    return nil
end

-- Read charge/capacity from a battery item's modData (truth lives on the item).
function IgstrelEnergy.readBattery(item)
    if not item or type(item.getModData) ~= "function" then
        return nil
    end
    local data = item:getModData()
    local info = data and data.Igstrel
    local fullType = nil
    if type(item.getFullType) == "function" then
        local ok, value = pcall(function()
            return item:getFullType()
        end)
        if ok then
            fullType = value
        end
    end
    local defaultCapacity = (fullType and IgstrelConfig.BATTERY_CAPACITIES[fullType]) or 0
    local capacity = defaultCapacity
    local charge = defaultCapacity
    if type(info) == "table" then
        capacity = toInt(info.capacity, defaultCapacity)
        if capacity <= 0 then
            capacity = defaultCapacity
        end
        if info.charge ~= nil then
            charge = toInt(info.charge, capacity)
        end
    end
    if capacity < 0 then
        capacity = 0
    end
    charge = clampInt(charge, 0, capacity)
    return { capacity = capacity, charge = charge }
end

-- Cost modifiers for a mods table: additive percents and flat centi shifts.
-- Energy modifiers live in mod.modifiers.energyPercent / energyFlat.
function IgstrelEnergy.getCostModifiersFromMods(mods)
    local percent = 0
    local flat = 0
    if type(mods) == "table" then
        for modId, installed in pairs(mods) do
            if installed then
                local mod = IgstrelMods.LIST[modId]
                if mod and type(mod.modifiers) == "table" then
                    percent = percent + (tonumber(mod.modifiers.energyPercent) or 0)
                    flat = flat + (tonumber(mod.modifiers.energyFlat) or 0)
                end
            end
        end
    end
    return percent, flat
end

-- Cost modifiers from the body and installed mods on the weapon state.
function IgstrelEnergy.getCostModifiers(state, modsOverride)
    if not state then
        return 0, 0
    end
    local mods = modsOverride
    if mods == nil then
        mods = state.mods
    end
    local percent, flat = IgstrelEnergy.getCostModifiersFromMods(mods)
    local body = IgstrelBodies.get(state.bodyId)
    if body and type(body.modifiers) == "table" then
        percent = percent + (tonumber(body.modifiers.energyPercent) or 0)
        flat = flat + (tonumber(body.modifiers.energyFlat) or 0)
    end
    return percent, flat
end

-- Shot cost based on state with an optional mods override (for UI preview).
function IgstrelEnergy.getShotCostWithMods(state, modsOverride)
    if not state then
        return IgstrelConfig.BASE_SHOT_COST
    end
    local percent, flat = IgstrelEnergy.getCostModifiers(state, modsOverride)
    local cost = IgstrelConfig.BASE_SHOT_COST * (100 + percent) / 100 + flat
    cost = math.floor(cost + 0.5)
    if cost < IgstrelConfig.MIN_SHOT_COST then
        cost = IgstrelConfig.MIN_SHOT_COST
    end
    return cost
end

function IgstrelEnergy.getShotCost(weapon)
    local state = IgstrelState.normalize(weapon)
    if not state then
        return IgstrelConfig.BASE_SHOT_COST
    end
    return IgstrelEnergy.getShotCostWithMods(state, state.mods)
end

-- Ordered list of energy sources: built-in battery first, then battery holders.
function IgstrelEnergy.getSources(weapon)
    local state = IgstrelState.normalize(weapon)
    local sources = {}
    if not state then
        return sources
    end

    local builtin = state.builtInBattery
    local capacity = IgstrelConfig.BUILTIN_BATTERY_CAPACITY
    local charge = capacity
    if type(builtin) == "table" then
        capacity = toInt(builtin.capacity, capacity)
        charge = clampInt(builtin.charge, 0, capacity)
    end
    table.insert(sources, {
        id = "builtin",
        kind = "builtin",
        capacity = capacity,
        charge = charge,
    })

    local batterySlots = IgstrelState.getBatterySlotCount(state)
    for index = 1, batterySlots do
        local slotType = IgstrelConfig.batterySlotType(index)
        local part = IgstrelEnergy.getAttachedPart(weapon, slotType)
        if part then
            local info = IgstrelEnergy.readBattery(part)
            if info then
                table.insert(sources, {
                    id = slotType,
                    kind = "battery",
                    slot = slotType,
                    capacity = info.capacity,
                    charge = info.charge,
                })
            end
        end
    end

    return sources
end

-- Deterministic equal-share allocation in integer centi-units.
-- charges: array of non-negative integers, order matters.
-- cost: non-negative integer.
-- Returns array of allocations (same length as charges) or nil when the total
-- charge is less than cost (or input is invalid).
-- Rule: split remaining cost equally among non-empty sources; a source that
-- cannot pay its share gives what it has and drops out; the rest is
-- redistributed among the remaining sources. Rounding cents go to the first
-- sources in order.
function IgstrelEnergy.allocate(charges, cost)
    if type(charges) ~= "table" or #charges == 0 then
        return nil
    end
    local costInt = tonumber(cost)
    if costInt == nil or costInt < 0 then
        return nil
    end
    costInt = math.floor(costInt)

    local n = #charges
    local remainingCharge = {}
    local alloc = {}
    local total = 0
    for i = 1, n do
        local c = toInt(charges[i], 0)
        if c < 0 then
            c = 0
        end
        remainingCharge[i] = c
        alloc[i] = 0
        total = total + c
    end
    if total < costInt then
        return nil
    end

    local remainingCost = costInt
    local active = {}
    for i = 1, n do
        if remainingCharge[i] > 0 then
            table.insert(active, i)
        end
    end

    while remainingCost > 0 do
        local count = #active
        if count == 0 then
            return nil
        end
        local base = math.floor(remainingCost / count)
        local extra = remainingCost - base * count
        local givenThisRound = 0
        local nextActive = {}

        for idx, i in ipairs(active) do
            local want = base
            if idx <= extra then
                want = want + 1
            end
            local give = want
            if give > remainingCharge[i] then
                give = remainingCharge[i]
            end
            if give > 0 then
                alloc[i] = alloc[i] + give
                remainingCharge[i] = remainingCharge[i] - give
                givenThisRound = givenThisRound + give
            end
            if remainingCharge[i] > 0 then
                table.insert(nextActive, i)
            end
        end

        if givenThisRound <= 0 then
            return nil
        end
        remainingCost = remainingCost - givenThisRound
        active = nextActive
    end

    return alloc
end

function IgstrelEnergy.planShot(weapon)
    local state = IgstrelState.normalize(weapon)
    if not state then
        return { ok = false, reason = "no_state" }
    end
    local cost = IgstrelEnergy.getShotCost(weapon)
    local sources = IgstrelEnergy.getSources(weapon)
    local charges = {}
    local total = 0
    for i, source in ipairs(sources) do
        charges[i] = source.charge
        total = total + source.charge
    end
    local alloc = IgstrelEnergy.allocate(charges, cost)
    if not alloc then
        return {
            ok = false,
            reason = "not_enough_energy",
            cost = cost,
            total = total,
        }
    end
    local allocations = {}
    for i, source in ipairs(sources) do
        table.insert(allocations, {
            id = source.id,
            kind = source.kind,
            slot = source.slot,
            amount = alloc[i],
        })
    end
    return {
        ok = true,
        cost = cost,
        total = total,
        allocations = allocations,
        sources = sources,
    }
end

function IgstrelEnergy.applyShot(weapon, plan)
    if type(plan) ~= "table" or not plan.ok or type(plan.allocations) ~= "table" then
        return false
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        return false
    end

    for _, allocation in ipairs(plan.allocations) do
        local amount = toInt(allocation.amount, 0)
        if amount > 0 then
            if allocation.kind == "builtin" or allocation.id == "builtin" then
                local battery = state.builtInBattery
                battery.charge = clampInt((tonumber(battery.charge) or 0) - amount, 0, battery.capacity)
            else
                local slot = allocation.slot or allocation.id
                local part = IgstrelEnergy.getAttachedPart(weapon, slot)
                if part and type(part.getModData) == "function" then
                    local modData = part:getModData()
                    local data = modData and modData.Igstrel
                    if type(data) == "table" then
                        local capacity = toInt(data.capacity, 0)
                        local charge = toInt(data.charge, 0) - amount
                        if charge < 0 then
                            charge = 0
                        end
                        if capacity > 0 and charge > capacity then
                            charge = capacity
                        end
                        data.charge = charge
                        modData.Igstrel = data
                    end
                end
            end
        end
    end

    weapon:getModData().Igstrel = state
    return true
end

-- Pure allocation self-test (runs in-game via debug menu). Returns ok, passed, total, message.
function IgstrelEnergy.selfTest()
    local cases = {
        { charges = { 3000 }, cost = 100, expected = { 100 } },
        { charges = { 3000 }, cost = 3000, expected = { 3000 } },
        { charges = { 3000 }, cost = 3001, expected = nil },
        { charges = { 3000, 1000 }, cost = 2500, expected = { 1500, 1000 } },
        { charges = { 3000, 1000 }, cost = 4000, expected = { 3000, 1000 } },
        { charges = { 5, 5 }, cost = 15, expected = nil },
        { charges = { 0, 0 }, cost = 1, expected = nil },
        { charges = { 0, 10 }, cost = 10, expected = { 0, 10 } },
        { charges = { 101, 101 }, cost = 101, expected = { 51, 50 } },
        { charges = { 100, 100, 100 }, cost = 100, expected = { 34, 33, 33 } },
        { charges = { 1, 100 }, cost = 5, expected = { 1, 4 } },
        { charges = { 5, 5, 5 }, cost = 12, expected = { 4, 4, 4 } },
        { charges = { 10, 10, 10 }, cost = 25, expected = { 9, 8, 8 } },
        { charges = { 1, 1, 100 }, cost = 10, expected = { 1, 1, 8 } },
        { charges = { 10, 10, 10 }, cost = 0, expected = { 0, 0, 0 } },
        { charges = { 0 }, cost = 0, expected = { 0 } },
    }
    local passed = 0
    local failures = {}
    for index, testCase in ipairs(cases) do
        local result = IgstrelEnergy.allocate(testCase.charges, testCase.cost)
        local ok = false
        if testCase.expected == nil then
            ok = result == nil
        elseif type(result) == "table" and #result == #testCase.expected then
            ok = true
            for i = 1, #testCase.expected do
                if result[i] ~= testCase.expected[i] then
                    ok = false
                    break
                end
            end
            if ok then
                local sum = 0
                for i = 1, #result do
                    sum = sum + result[i]
                    if result[i] < 0 or result[i] > testCase.charges[i] then
                        ok = false
                    end
                end
                if sum ~= testCase.cost then
                    ok = false
                end
            end
        end
        if ok then
            passed = passed + 1
        else
            table.insert(failures, "case " .. tostring(index))
        end
    end
    local total = #cases
    local message = "passed " .. tostring(passed) .. "/" .. tostring(total)
    if #failures > 0 then
        message = message .. " failed: " .. table.concat(failures, ",")
    end
    return passed == total, passed, total, message
end

return IgstrelEnergy
