-- Nizshiy: Igstrel - loader for generated content packs (protocol version 2).
-- Pack files put their data into the global IgstrelPacks registry:
--   IgstrelPacks["<PackId>"] = { protocolVersion = 2, mods = {...}, ... }
-- IgstrelPacks.apply() merges accepted packs into the base data tables and is
-- idempotent. Both client and server call it after all shared Lua has run and
-- before the base data is first used (client) or validated (server).
-- A pack with an ID collision is skipped as a whole. Packs are applied in
-- sorted packId order, so the result does not depend on file load order.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelMagazineTypes"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelEconomy"

IgstrelPacks = IgstrelPacks or {}
IgstrelPacks.PROTOCOL_VERSION = 2

local APPLIED = false
local LAST_REPORT = nil

local function log(message)
    IgstrelConfig.log("packs " .. tostring(message))
end

local function makeIssue(severity, code, packId, message)
    return {
        severity = severity,
        code = code,
        packId = packId,
        message = message,
    }
end

-- Sorted keys make diagnostics and merge order deterministic even when the
-- source table was built with pairs().
local function sortedKeys(value)
    local keys = {}
    for key in pairs(value) do
        keys[#keys + 1] = key
    end
    table.sort(keys, function(a, b)
        return tostring(a) < tostring(b)
    end)
    return keys
end

local function addSet(set, value)
    if type(value) == "string" and value ~= "" then
        set[value] = true
    end
end

local function addItemType(set, value)
    if type(value) == "string" and value ~= "" then
        set[value] = true
    end
end

-- A snapshot of the IDs and map keys already owned by the base or by packs
-- accepted earlier in this apply() run.
local function collectState()
    local state = {
        entityIds = {},
        itemTypes = {},
        capacities = {},
        catalog = {},
        ammoTypeIds = {},
        calibers = {},
    }

    local function addAmmoItems(caliber, ammoTypeId)
        if type(caliber) == "table" and type(caliber.ammoPrefix) == "string"
            and type(ammoTypeId) == "string" then
            addItemType(state.itemTypes, "NizshiyIgstrel.IgstrelAmmo" .. caliber.ammoPrefix .. ammoTypeId)
        end
    end

    for id, mod in pairs(IgstrelMods.LIST or {}) do
        addSet(state.entityIds, id)
        if type(mod) == "table" then
            addItemType(state.itemTypes, mod.itemType)
        end
    end
    for _, id in ipairs(IgstrelMods.ORDER or {}) do
        addSet(state.entityIds, id)
    end

    for id, body in pairs(IgstrelBodies.LIST or {}) do
        addSet(state.entityIds, id)
        if type(body) == "table" then
            addItemType(state.itemTypes, body.itemType)
        end
    end

    local ammoIdsToCollect = {}
    local function rememberAmmoId(id)
        if type(id) == "string" and id ~= "" and not ammoIdsToCollect[id] then
            ammoIdsToCollect[id] = true
            state.ammoTypeIds[id] = true
        end
    end
    for id in pairs(IgstrelAmmo.TYPES or {}) do
        if type(id) == "string" then
            addSet(state.entityIds, id)
            rememberAmmoId(id)
        end
    end
    for _, id in ipairs(IgstrelAmmo.ORDER or {}) do
        addSet(state.entityIds, id)
        rememberAmmoId(id)
    end

    for id, caliber in pairs(IgstrelCalibers.LIST or {}) do
        addSet(state.entityIds, id)
        if type(caliber) == "table" and type(caliber.ammoPrefix) == "string" then
            state.calibers[#state.calibers + 1] = caliber
        end
    end
    for id, def in pairs(IgstrelMagazineTypes.LIST or {}) do
        addSet(state.entityIds, id)
        if type(def) == "table" then
            addItemType(state.itemTypes, def.itemType)
        end
    end

    if type(IgstrelConfig.BATTERY_CAPACITIES) == "table" then
        for itemType, capacity in pairs(IgstrelConfig.BATTERY_CAPACITIES) do
            addItemType(state.itemTypes, itemType)
            if type(capacity) == "number" then
                state.capacities[capacity] = true
            end
        end
    end
    if type(IgstrelConfig.BATTERY_ITEM_BY_CAPACITY) == "table" then
        for capacity, itemType in pairs(IgstrelConfig.BATTERY_ITEM_BY_CAPACITY) do
            addItemType(state.itemTypes, itemType)
            if type(capacity) == "number" then
                state.capacities[capacity] = true
            end
        end
    end

    for _, entry in ipairs(IgstrelEconomy.CATALOG or {}) do
        if type(entry) == "table" then
            addItemType(state.itemTypes, entry.itemType)
            if type(entry.itemType) == "string" then
                state.catalog[entry.itemType] = true
            end
        end
    end

    if type(IgstrelConfig.PLATFORMS) == "table" then
        for _, platform in pairs(IgstrelConfig.PLATFORMS) do
            if type(platform) == "table" then
                addItemType(state.itemTypes, platform.itemType)
            end
        end
    end
    addItemType(state.itemTypes, IgstrelConfig.STATION_ITEM_TYPE)

    for _, entry in ipairs(state.calibers) do
        for ammoTypeId in pairs(ammoIdsToCollect) do
            addAmmoItems(entry, ammoTypeId)
        end
    end

    return state
end

-- Reads and structurally checks one pack without touching base tables.
-- Returns claims (what the pack wants to add) and a list of issues.
local function inspectPack(packId, pack)
    local issues = {}
    local claims = {
        entityIds = {},
        itemTypes = {},
        capacities = {},
        catalog = {},
        refs = {},
        newCalibers = {},
        newMagazines = {},
        newAmmoTypes = {},
    }

    local function malformed(where, message)
        issues[#issues + 1] = makeIssue("error", "malformed_pack", packId, where .. ": " .. message)
    end

    local function claimEntity(id, owner, where)
        if type(id) ~= "string" or id == "" then
            malformed(where, "entity id must be a non-empty string")
            return
        end
        local existing = claims.entityIds[id]
        if existing ~= nil and existing ~= owner then
            issues[#issues + 1] = makeIssue("error", "duplicate_entity_id", packId,
                where .. ": entity id " .. id .. " is already used by " .. tostring(existing))
            return
        end
        claims.entityIds[id] = owner
    end

    local function claimItemType(itemType, owner, where)
        if type(itemType) ~= "string" or itemType == "" then
            malformed(where, "item type must be a non-empty string")
            return
        end
        local existing = claims.itemTypes[itemType]
        if existing ~= nil and existing ~= owner then
            issues[#issues + 1] = makeIssue("error", "duplicate_item_type", packId,
                where .. ": item type " .. itemType .. " is already used by " .. tostring(existing))
            return
        end
        claims.itemTypes[itemType] = owner
    end

    local function claimCapacity(capacity, owner, where)
        if type(capacity) ~= "number" then
            malformed(where, "capacity must be a number")
            return
        end
        local existing = claims.capacities[capacity]
        if existing ~= nil and existing ~= owner then
            issues[#issues + 1] = makeIssue("error", "duplicate_battery_capacity", packId,
                where .. ": capacity " .. tostring(capacity) .. " is already used by " .. tostring(existing))
            return
        end
        claims.capacities[capacity] = owner
    end

    local function readArray(value, where)
        local count = 0
        local maxIndex = 0
        for key in pairs(value) do
            if type(key) ~= "number" or key < 1 or key ~= math.floor(key) then
                malformed(where, "must be an array")
                return nil
            end
            if key > maxIndex then
                maxIndex = key
            end
            count = count + 1
        end
        if maxIndex ~= count then
            malformed(where, "array has holes")
            return nil
        end
        return count
    end

    local function readArrayOfStrings(value, where)
        local count = readArray(value, where)
        if count == nil then
            return nil
        end
        for i = 1, count do
            if type(value[i]) ~= "string" or value[i] == "" then
                malformed(where .. "[" .. tostring(i) .. "]", "must be a non-empty string")
                return nil
            end
        end
        return value
    end

    -- ===================== mods =====================
    local mods = pack.mods
    if mods ~= nil then
        if type(mods) ~= "table" then
            malformed("mods", "must be a table")
        else
            local list = mods.LIST
            local order = mods.ORDER
            if list ~= nil and type(list) ~= "table" then
                malformed("mods.LIST", "must be a table")
                list = nil
            end
            if order ~= nil and type(order) ~= "table" then
                malformed("mods.ORDER", "must be a table")
                order = nil
            end
            claims.refs.modsList = list
            claims.refs.modsOrder = order

            local ids = {}
            if list ~= nil then
                for _, id in ipairs(sortedKeys(list)) do
                    local entry = list[id]
                    if type(id) ~= "string" or id == "" then
                        malformed("mods.LIST", "key must be a non-empty string")
                    elseif type(entry) ~= "table" then
                        malformed("mods.LIST[" .. id .. "]", "must be a table")
                    else
                        ids[id] = true
                        if entry.itemType ~= nil then
                            claimItemType(entry.itemType, "mod:" .. id, "mods.LIST[" .. id .. "].itemType")
                        end
                    end
                end
            end
            if order ~= nil then
                local values = readArrayOfStrings(order, "mods.ORDER")
                if values ~= nil then
                    local seen = {}
                    for i = 1, #values do
                        local id = values[i]
                        if seen[id] then
                            issues[#issues + 1] = makeIssue("error", "duplicate_order_entry", packId,
                                "mods.ORDER[" .. tostring(i) .. "]: duplicate id " .. id)
                        else
                            seen[id] = true
                            ids[id] = true
                        end
                    end
                end
            end
            for _, id in ipairs(sortedKeys(ids)) do
                claimEntity(id, "mod:" .. id, "mods")
            end
        end
    end

    -- ===================== bodies =====================
    local bodies = pack.bodies
    if bodies ~= nil then
        if type(bodies) ~= "table" then
            malformed("bodies", "must be a table")
        else
            local list = bodies.LIST
            if list ~= nil and type(list) ~= "table" then
                malformed("bodies.LIST", "must be a table")
                list = nil
            end
            claims.refs.bodiesList = list
            if list ~= nil then
                for _, id in ipairs(sortedKeys(list)) do
                    local entry = list[id]
                    if type(id) ~= "string" or id == "" then
                        malformed("bodies.LIST", "key must be a non-empty string")
                    elseif type(entry) ~= "table" then
                        malformed("bodies.LIST[" .. id .. "]", "must be a table")
                    else
                        claimEntity(id, "body:" .. id, "bodies.LIST")
                        if entry.itemType ~= nil then
                            claimItemType(entry.itemType, "body:" .. id, "bodies.LIST[" .. id .. "].itemType")
                        end
                    end
                end
            end
        end
    end

    -- ===================== calibers + magazines =====================
    local calibers = pack.calibers
    if calibers ~= nil then
        if type(calibers) ~= "table" then
            malformed("calibers", "must be a table")
        else
            local list = calibers.LIST
            if list ~= nil and type(list) ~= "table" then
                malformed("calibers.LIST", "must be a table")
                list = nil
            end
            claims.refs.calibersList = list

            if list ~= nil then
                for _, id in ipairs(sortedKeys(list)) do
                    local entry = list[id]
                    if type(id) ~= "string" or id == "" then
                        malformed("calibers.LIST", "key must be a non-empty string")
                    elseif type(entry) ~= "table" then
                        malformed("calibers.LIST[" .. id .. "]", "must be a table")
                    else
                        claimEntity(id, "caliber:" .. id, "calibers.LIST")
                        claims.newCalibers[id] = entry
                    end
                end
            end
        end
    end

    -- ===================== magazines =====================
    -- Magazines are separate entities (IgstrelMagazineTypes): each one has an
    -- id, an itemType, a caliberId, a capacity and a baseWeight.
    local magazines = pack.magazines
    if magazines ~= nil then
        if type(magazines) ~= "table" then
            malformed("magazines", "must be a table")
        else
            local list = magazines.LIST
            local order = magazines.ORDER
            if list ~= nil and type(list) ~= "table" then
                malformed("magazines.LIST", "must be a table")
                list = nil
            end
            if order ~= nil and type(order) ~= "table" then
                malformed("magazines.ORDER", "must be a table")
                order = nil
            end
            claims.refs.magazinesList = list
            claims.refs.magazinesOrder = order

            local ids = {}
            if list ~= nil then
                for _, id in ipairs(sortedKeys(list)) do
                    local entry = list[id]
                    if type(id) ~= "string" or id == "" then
                        malformed("magazines.LIST", "key must be a non-empty string")
                    elseif type(entry) ~= "table" then
                        malformed("magazines.LIST[" .. id .. "]", "must be a table")
                    else
                        ids[id] = true
                        claims.newMagazines[id] = entry
                        if entry.itemType ~= nil then
                            claimItemType(entry.itemType, "magazine:" .. id, "magazines.LIST[" .. id .. "].itemType")
                        end
                    end
                end
            end
            if order ~= nil then
                local values = readArrayOfStrings(order, "magazines.ORDER")
                if values ~= nil then
                    local seen = {}
                    for i = 1, #values do
                        local id = values[i]
                        if seen[id] then
                            issues[#issues + 1] = makeIssue("error", "duplicate_order_entry", packId,
                                "magazines.ORDER[" .. tostring(i) .. "]: duplicate id " .. id)
                        else
                            seen[id] = true
                            ids[id] = true
                        end
                    end
                end
            end
            for _, id in ipairs(sortedKeys(ids)) do
                claimEntity(id, "magazine:" .. id, "magazines")
            end
        end
    end

    -- ===================== ammo types =====================
    local ammo = pack.ammo
    if ammo ~= nil then
        if type(ammo) ~= "table" then
            malformed("ammo", "must be a table")
        else
            local types = ammo.TYPES
            local order = ammo.ORDER
            if types ~= nil and type(types) ~= "table" then
                malformed("ammo.TYPES", "must be a table")
                types = nil
            end
            if order ~= nil and type(order) ~= "table" then
                malformed("ammo.ORDER", "must be a table")
                order = nil
            end
            claims.refs.ammoTypes = types
            claims.refs.ammoOrder = order

            local ids = {}
            if types ~= nil then
                for _, id in ipairs(sortedKeys(types)) do
                    local entry = types[id]
                    if type(id) ~= "string" or id == "" then
                        malformed("ammo.TYPES", "key must be a non-empty string")
                    elseif type(entry) ~= "table" then
                        malformed("ammo.TYPES[" .. id .. "]", "must be a table")
                    else
                        ids[id] = true
                    end
                end
            end
            if order ~= nil then
                local values = readArrayOfStrings(order, "ammo.ORDER")
                if values ~= nil then
                    local seen = {}
                    for i = 1, #values do
                        local id = values[i]
                        if seen[id] then
                            issues[#issues + 1] = makeIssue("error", "duplicate_order_entry", packId,
                                "ammo.ORDER[" .. tostring(i) .. "]: duplicate id " .. id)
                        else
                            seen[id] = true
                            ids[id] = true
                        end
                    end
                end
            end
            for _, id in ipairs(sortedKeys(ids)) do
                claimEntity(id, "ammo:" .. id, "ammo")
                claims.newAmmoTypes[id] = true
            end
        end
    end

    -- ===================== batteries =====================
    local batteries = pack.batteries
    if batteries ~= nil then
        if type(batteries) ~= "table" then
            malformed("batteries", "must be a table")
        else
            local capacities = batteries.CAPACITIES
            local byCapacity = batteries.ITEM_BY_CAPACITY
            if capacities ~= nil and type(capacities) ~= "table" then
                malformed("batteries.CAPACITIES", "must be a table")
                capacities = nil
            end
            if byCapacity ~= nil and type(byCapacity) ~= "table" then
                malformed("batteries.ITEM_BY_CAPACITY", "must be a table")
                byCapacity = nil
            end
            claims.refs.batteryCapacities = capacities
            claims.refs.batteryByCapacity = byCapacity

            if capacities ~= nil then
                for _, itemType in ipairs(sortedKeys(capacities)) do
                    local owner = "battery:" .. tostring(itemType)
                    local capacity = capacities[itemType]
                    claimItemType(itemType, owner, "batteries.CAPACITIES")
                    claimCapacity(capacity, owner, "batteries.CAPACITIES[" .. tostring(itemType) .. "]")
                end
            end
            if byCapacity ~= nil then
                for _, capacity in ipairs(sortedKeys(byCapacity)) do
                    local itemType = byCapacity[capacity]
                    if type(itemType) ~= "string" or itemType == "" then
                        malformed("batteries.ITEM_BY_CAPACITY[" .. tostring(capacity) .. "]", "must be a non-empty item type")
                    else
                        local owner = "battery:" .. itemType
                        claimCapacity(capacity, owner, "batteries.ITEM_BY_CAPACITY")
                        claimItemType(itemType, owner, "batteries.ITEM_BY_CAPACITY")
                    end
                end
            end
        end
    end

    -- ===================== economy catalog =====================
    local economy = pack.economy
    if economy ~= nil then
        if type(economy) ~= "table" then
            malformed("economy", "must be a table")
        else
            local catalog = economy.CATALOG
            if catalog ~= nil and type(catalog) ~= "table" then
                malformed("economy.CATALOG", "must be an array")
                catalog = nil
            end
            claims.refs.catalog = catalog
            if catalog ~= nil then
                local count = readArray(catalog, "economy.CATALOG")
                if count ~= nil then
                    for i = 1, count do
                        local entry = catalog[i]
                        if type(entry) ~= "table" then
                            malformed("economy.CATALOG[" .. tostring(i) .. "]", "must be a table")
                        elseif type(entry.itemType) ~= "string" or entry.itemType == "" then
                            malformed("economy.CATALOG[" .. tostring(i) .. "].itemType", "must be a non-empty string")
                        else
                            local owner = "catalog:" .. entry.itemType
                            local existing = claims.catalog[entry.itemType]
                            if existing ~= nil then
                                issues[#issues + 1] = makeIssue("error", "duplicate_catalog_item", packId,
                                    "economy.CATALOG[" .. tostring(i) .. "]: duplicate item " .. entry.itemType)
                            else
                                claims.catalog[entry.itemType] = owner
                            end
                        end
                    end
                end
            end
        end
    end

    -- A new caliber must have items for every ammo type, and a new ammo type
    -- must have items for every caliber, including the base ones.
    local function claimDerivedAmmo(caliberId, caliber, ammoTypeId)
        if type(caliber.ammoPrefix) ~= "string" or caliber.ammoPrefix == "" then
            malformed("calibers.LIST[" .. tostring(caliberId) .. "].ammoPrefix",
                "must be a non-empty string for ammo item generation")
            return
        end
        local itemType = "NizshiyIgstrel.IgstrelAmmo" .. caliber.ammoPrefix .. ammoTypeId
        claimItemType(itemType, "ammo:" .. tostring(caliberId) .. "/" .. ammoTypeId,
            "calibers.LIST[" .. tostring(caliberId) .. "] ammo " .. ammoTypeId)
    end

    for _, caliberId in ipairs(sortedKeys(claims.newCalibers)) do
        local caliber = claims.newCalibers[caliberId]
        for _, ammoTypeId in ipairs(sortedKeys(IgstrelAmmo.TYPES or {})) do
            claimDerivedAmmo(caliberId, caliber, ammoTypeId)
        end
        for _, ammoTypeId in ipairs(sortedKeys(claims.newAmmoTypes)) do
            claimDerivedAmmo(caliberId, caliber, ammoTypeId)
        end
    end
    for _, caliberId in ipairs(sortedKeys(IgstrelCalibers.LIST or {})) do
        local caliber = IgstrelCalibers.LIST[caliberId]
        if type(caliber) == "table" then
            for _, ammoTypeId in ipairs(sortedKeys(claims.newAmmoTypes)) do
                claimDerivedAmmo(caliberId, caliber, ammoTypeId)
            end
        end
    end

    return claims, issues
end

local function checkCollisions(packId, claims, state)
    local issues = {}
    local function collide(code, where, value)
        issues[#issues + 1] = makeIssue("error", code, packId,
            where .. ": " .. value .. " already exists in the base or an earlier pack")
    end

    for _, id in ipairs(sortedKeys(claims.entityIds)) do
        if state.entityIds[id] then
            collide("entity_id_collision", claims.entityIds[id], "entity id " .. tostring(id))
        end
    end
    for _, itemType in ipairs(sortedKeys(claims.itemTypes)) do
        if state.itemTypes[itemType] then
            collide("item_type_collision", claims.itemTypes[itemType], "item type " .. tostring(itemType))
        end
    end
    for _, capacity in ipairs(sortedKeys(claims.capacities)) do
        if state.capacities[capacity] then
            collide("battery_capacity_collision", claims.capacities[capacity],
                "battery capacity " .. tostring(capacity))
        end
    end
    for _, itemType in ipairs(sortedKeys(claims.catalog)) do
        if state.catalog[itemType] then
            collide("catalog_item_collision", claims.catalog[itemType],
                "catalog item " .. tostring(itemType))
        end
    end
    return issues
end

local function addClaimedToState(claims, state)
    for id in pairs(claims.entityIds) do
        state.entityIds[id] = true
    end
    for itemType in pairs(claims.itemTypes) do
        state.itemTypes[itemType] = true
    end
    for capacity in pairs(claims.capacities) do
        state.capacities[capacity] = true
    end
    for itemType in pairs(claims.catalog) do
        state.catalog[itemType] = true
    end
    for id in pairs(claims.newAmmoTypes) do
        state.ammoTypeIds[id] = true
    end
    for id, caliber in pairs(claims.newCalibers) do
        state.calibers[#state.calibers + 1] = caliber
    end
end

local function mergePack(claims)
    local refs = claims.refs

    if refs.modsList ~= nil then
        for id, entry in pairs(refs.modsList) do
            IgstrelMods.LIST[id] = entry
        end
    end
    if refs.modsOrder ~= nil then
        for _, id in ipairs(refs.modsOrder) do
            IgstrelMods.ORDER[#IgstrelMods.ORDER + 1] = id
        end
    end

    if refs.bodiesList ~= nil then
        for id, entry in pairs(refs.bodiesList) do
            IgstrelBodies.LIST[id] = entry
        end
    end

    if refs.calibersList ~= nil then
        for id, entry in pairs(refs.calibersList) do
            IgstrelCalibers.LIST[id] = entry
        end
    end

    if refs.magazinesList ~= nil then
        for id, entry in pairs(refs.magazinesList) do
            IgstrelMagazineTypes.LIST[id] = entry
        end
    end
    if refs.magazinesOrder ~= nil then
        for _, id in ipairs(refs.magazinesOrder) do
            IgstrelMagazineTypes.ORDER[#IgstrelMagazineTypes.ORDER + 1] = id
        end
    end

    if refs.ammoTypes ~= nil then
        for id, entry in pairs(refs.ammoTypes) do
            IgstrelAmmo.TYPES[id] = entry
        end
    end
    if refs.ammoOrder ~= nil then
        for _, id in ipairs(refs.ammoOrder) do
            IgstrelAmmo.ORDER[#IgstrelAmmo.ORDER + 1] = id
        end
    end

    if refs.batteryCapacities ~= nil then
        for itemType, capacity in pairs(refs.batteryCapacities) do
            IgstrelConfig.BATTERY_CAPACITIES[itemType] = capacity
        end
    end
    if refs.batteryByCapacity ~= nil then
        for capacity, itemType in pairs(refs.batteryByCapacity) do
            IgstrelConfig.BATTERY_ITEM_BY_CAPACITY[capacity] = itemType
        end
    end

    if refs.catalog ~= nil then
        for _, entry in ipairs(refs.catalog) do
            IgstrelEconomy.CATALOG[#IgstrelEconomy.CATALOG + 1] = entry
        end
    end
end

local function collectPackIds()
    local ids = {}
    for packId, value in pairs(IgstrelPacks) do
        if type(packId) == "string" and string.sub(packId, 1, 1) ~= "_"
            and type(value) == "table" then
            ids[#ids + 1] = packId
        end
    end
    table.sort(ids)
    return ids
end

local function runApply(report)
    local state = collectState()
    local packIds = collectPackIds()

    for _, packId in ipairs(packIds) do
        local pack = IgstrelPacks[packId]
        local protocol = type(pack) == "table" and pack.protocolVersion or nil

        if protocol ~= IgstrelPacks.PROTOCOL_VERSION then
            report.skipped[#report.skipped + 1] = packId
            report.issues[#report.issues + 1] = makeIssue("warning", "unsupported_protocol", packId,
                "protocolVersion=" .. tostring(protocol) .. " (expected "
                    .. tostring(IgstrelPacks.PROTOCOL_VERSION) .. "); pack skipped")
        else
            local claims, issues = inspectPack(packId, pack)
            local collisionIssues = checkCollisions(packId, claims, state)
            for _, issue in ipairs(collisionIssues) do
                issues[#issues + 1] = issue
            end

            if #issues > 0 then
                report.skipped[#report.skipped + 1] = packId
                for _, issue in ipairs(issues) do
                    report.issues[#report.issues + 1] = issue
                end
            else
                mergePack(claims)
                addClaimedToState(claims, state)
                report.applied[#report.applied + 1] = packId
            end
        end
    end

    if #packIds > 0 then
        for _, issue in ipairs(report.issues) do
            log(issue.severity .. " [" .. tostring(issue.packId) .. "] " .. issue.code .. ": " .. issue.message)
        end
        log("applied=" .. tostring(#report.applied) .. " skipped=" .. tostring(#report.skipped))
    end
end

-- Applies all registered packs once. Returns ok (no errors), report.
-- report = { applied = {packId...}, skipped = {packId...}, issues = {issue...} }
function IgstrelPacks.apply()
    if APPLIED then
        return LAST_REPORT.ok, LAST_REPORT
    end

    local report = {
        ok = true,
        applied = {},
        skipped = {},
        issues = {},
    }

    local ok, err = pcall(runApply, report)
    if not ok then
        report.issues[#report.issues + 1] = makeIssue("error", "loader_error", nil,
            "unexpected loader error: " .. tostring(err))
        log("error [loader] loader_error: " .. tostring(err))
    end

    for _, issue in ipairs(report.issues) do
        if issue.severity == "error" then
            report.ok = false
            break
        end
    end

    APPLIED = true
    LAST_REPORT = report
    return report.ok, report
end

function IgstrelPacks.getReport()
    return LAST_REPORT
end

return IgstrelPacks
