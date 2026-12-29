-- Nizshiy: Igstrel - content self-check (schema v2).
-- Validates data tables (mods/calibers/ammo/bodies/config/economy) against item
-- scripts and translations: slot types, slot limits, rules, modifiers, grants,
-- magazine capacity/weight and the removed battery-holder items.
-- Runs on server load (summary in log) and on demand from the debug context
-- menu ("Igstrel: проверить контент").
-- Content guide: docs/CONTENT_GUIDE.md; templates: docs/templates/.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelMagazineTypes"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelEconomy"
require "Igstrel/IgstrelStats"

IgstrelContent = IgstrelContent or {}

local function addIssue(issues, severity, message)
    table.insert(issues, { severity = severity, message = message })
end

local scriptLookupAvailable = nil

local function scriptLookupWorks()
    if scriptLookupAvailable ~= nil then
        return scriptLookupAvailable
    end
    if getScriptManager == nil then
        scriptLookupAvailable = false
        return false
    end
    local ok, script = pcall(function()
        return getScriptManager():getItem("Base.Screwdriver")
    end)
    scriptLookupAvailable = ok and script ~= nil
    return scriptLookupAvailable
end

local function itemExists(itemType)
    if type(itemType) ~= "string" or itemType == "" then
        return false
    end
    if not scriptLookupWorks() then
        return true
    end
    local ok, script = pcall(function()
        return getScriptManager():getItem(itemType)
    end)
    return ok and script ~= nil
end

local function itemIcon(itemType)
    if not scriptLookupWorks() then
        return "unknown"
    end
    local ok, icon = pcall(function()
        local script = getScriptManager():getItem(itemType)
        return script and script:getIcon() or nil
    end)
    if ok then
        return icon
    end
    return nil
end

local function translationLookupWorks()
    if getText == nil then
        return false
    end
    local ok, text = pcall(function()
        return getText("IGUI_Igstrel_Caliber_Pistol")
    end)
    return ok and text ~= nil and text ~= "" and text ~= "IGUI_Igstrel_Caliber_Pistol"
end

local function itemNameLookupWorks()
    if getText == nil then
        return false
    end
    local ok, text = pcall(function()
        return getText("Base.Screwdriver")
    end)
    return ok and text ~= nil and text ~= "" and text ~= "Base.Screwdriver"
end

local function hasTranslation(key)
    if type(key) ~= "string" or key == "" then
        return false
    end
    if getText == nil then
        return true
    end
    local ok, text = pcall(function()
        return getText(key)
    end)
    return ok and text ~= nil and text ~= "" and text ~= key
end

local function checkItem(issues, itemType, context)
    if type(itemType) ~= "string" or itemType == "" then
        addIssue(issues, "error", context .. ": missing itemType")
        return
    end
    if not itemExists(itemType) then
        addIssue(issues, "error", context .. ": item script not found for " .. itemType)
        return
    end
    local icon = itemIcon(itemType)
    if icon == nil or icon == "" then
        addIssue(issues, "error", context .. ": item " .. itemType .. " has no Icon")
    end
end

local function checkListField(issues, list, valid, context, fieldName)
    if type(list) ~= "table" then
        return
    end
    for _, value in ipairs(list) do
        if type(valid) == "table" then
            if not valid[value] then
                addIssue(issues, "error", context .. ": unknown " .. fieldName .. " reference " .. tostring(value))
            end
        elseif valid == "mods" then
            if not IgstrelMods.LIST[value] then
                addIssue(issues, "error", context .. ": unknown " .. fieldName .. " reference " .. tostring(value))
            end
        end
    end
end

function IgstrelContent.validate()
    local issues = {}
    local translationOk = translationLookupWorks()
    local itemNameOk = itemNameLookupWorks()
    local checkedItemNames = {}
    local checkedItemsCount = 0

    local function checkModifiersTable(modifiers, context)
        if type(modifiers) ~= "table" then
            addIssue(issues, "error", context .. ": modifiers must be a table")
            return
        end
        for key, value in pairs(modifiers) do
            if not IgstrelStats.isKnownModifierKey(key) then
                addIssue(issues, "error", context .. ": unknown modifier key " .. tostring(key))
            elseif type(value) ~= "number" then
                addIssue(issues, "error", context .. ": modifier " .. tostring(key) .. " must be a number")
            end
        end
    end

    local function checkTranslation(key, context)
        if not translationOk then
            return
        end
        if not hasTranslation(key) then
            addIssue(issues, "error", context .. ": missing translation key " .. tostring(key))
        end
    end

    local function checkItemName(itemType)
        if type(itemType) ~= "string" or itemType == "" or checkedItemNames[itemType] then
            return
        end
        checkedItemNames[itemType] = true
        checkedItemsCount = checkedItemsCount + 1
        -- On server load translations may not be available yet; the item is
        -- still counted, and the debug command re-checks the names later.
        if itemNameOk and not hasTranslation(itemType) then
            addIssue(issues, "warn", "ItemName: missing translation for " .. tostring(itemType))
        end
    end

    -- ===================== Mods =====================
    local function validateMods()
    local orderSeen = {}
    if type(IgstrelMods.ORDER) ~= "table" or #IgstrelMods.ORDER == 0 then
        addIssue(issues, "error", "IgstrelMods.ORDER is empty")
    else
        for _, modId in ipairs(IgstrelMods.ORDER) do
            if orderSeen[modId] then
                addIssue(issues, "error", "IgstrelMods.ORDER: duplicate entry " .. tostring(modId))
            end
            orderSeen[modId] = true
            if not IgstrelMods.LIST[modId] then
                addIssue(issues, "error", "IgstrelMods.ORDER: " .. tostring(modId) .. " not found in IgstrelMods.LIST")
            end
        end
    end

    for modId, mod in pairs(IgstrelMods.LIST) do
        local context = "mod " .. tostring(modId)
        if not orderSeen[modId] then
            addIssue(issues, "error", context .. ": not listed in IgstrelMods.ORDER (will not appear in the mods window)")
        end
        if mod.id ~= modId then
            addIssue(issues, "error", context .. ": id field mismatch (" .. tostring(mod.id) .. ")")
        end
        if type(mod.nameKey) ~= "string" or mod.nameKey == "" then
            addIssue(issues, "error", context .. ": missing nameKey")
        else
            checkTranslation(mod.nameKey, context)
        end
        if type(mod.descriptionKey) ~= "string" or mod.descriptionKey == "" then
            addIssue(issues, "error", context .. ": missing descriptionKey")
        else
            checkTranslation(mod.descriptionKey, context)
        end
        if type(mod.branchKey) ~= "string" or mod.branchKey == "" then
            addIssue(issues, "error", context .. ": missing branchKey")
        else
            checkTranslation(mod.branchKey, context)
        end
        checkItem(issues, mod.itemType, context)
        checkItemName(mod.itemType)

        if mod.hotSwap == nil then
            addIssue(issues, "error", context .. ": hotSwap is not set")
        end
        if mod.fieldTool ~= nil and mod.fieldTool ~= "none" and mod.fieldTool ~= "screwdriver" then
            addIssue(issues, "error", context .. ": unknown fieldTool " .. tostring(mod.fieldTool))
        end
        if mod.stationPrice ~= nil and (type(mod.stationPrice) ~= "number" or mod.stationPrice < 0) then
            addIssue(issues, "error", context .. ": stationPrice must be a non-negative number")
        end
        if type(mod.weight) ~= "number" or mod.weight <= 0 then
            addIssue(issues, "error", context .. ": weight must be a positive number")
        end

        local slotType = mod.slotType
        if slotType ~= nil and (type(slotType) ~= "string" or slotType == "") then
            addIssue(issues, "error", context .. ": slotType must be a non-empty string")
        elseif slotType ~= nil and slotType ~= "mod" then
            local provided = false
            for _, body in pairs(IgstrelBodies.LIST) do
                local slots = IgstrelBodies.getSlots(body)
                if (tonumber(slots[slotType]) or 0) > 0 then
                    provided = true
                    break
                end
            end
            if not provided then
                addIssue(issues, "error", context .. ": slotType " .. tostring(slotType)
                    .. " is not provided by any body")
            end
        end

        if mod.modifiers ~= nil then
            checkModifiersTable(mod.modifiers, context)
        end
        if mod.grants ~= nil then
            if type(mod.grants) ~= "table" then
                addIssue(issues, "error", context .. ": grants must be a table")
            else
                for grantKey, grantValue in pairs(mod.grants) do
                    if grantKey ~= "batteryHotSwap" then
                        addIssue(issues, "error", context .. ": unknown grant key " .. tostring(grantKey))
                    elseif type(grantValue) ~= "boolean" then
                        addIssue(issues, "error", context .. ": grant " .. tostring(grantKey) .. " must be a boolean")
                    end
                end
            end
        end

        checkListField(issues, mod.requiresAll, "mods", context, "requiresAll")
        checkListField(issues, mod.requiresAny, "mods", context, "requiresAny")
        checkListField(issues, mod.conflicts, "mods", context, "conflicts")
        for _, listName in ipairs({ "requiresAll", "requiresAny", "conflicts" }) do
            if type(mod[listName]) == "table" then
                for _, refId in ipairs(mod[listName]) do
                    if refId == modId then
                        addIssue(issues, "error", context .. ": " .. listName .. " references itself")
                    end
                end
            end
        end

        checkListField(issues, mod.compatibleBodies, IgstrelBodies.LIST, context, "compatibleBodies")
        checkListField(issues, mod.compatibleCalibers, IgstrelCalibers.LIST, context, "compatibleCalibers")
        checkListField(issues, mod.platforms, IgstrelConfig.PLATFORMS, context, "platforms")

        if mod.caliberId ~= nil then
            if not IgstrelCalibers.isValid(mod.caliberId) then
                addIssue(issues, "error", context .. ": unknown caliberId " .. tostring(mod.caliberId))
            else
                local supportedBySomeBody = false
                for _, body in pairs(IgstrelBodies.LIST) do
                    if (not mod.compatibleBodies or IgstrelContent.listContains and IgstrelContent.listContains(mod.compatibleBodies, body.id))
                        and body.calibers then
                        for _, c in ipairs(body.calibers) do
                            if c == mod.caliberId then
                                supportedBySomeBody = true
                                break
                            end
                        end
                    end
                    if supportedBySomeBody then
                        break
                    end
                end
                if not supportedBySomeBody then
                    addIssue(issues, "error", context .. ": caliberId " .. tostring(mod.caliberId)
                        .. " is not supported by any compatible body")
                end
            end
        end

    end

    for _, removedId in ipairs({ "IgstrelModBatteryHolder", "IgstrelModBatteryHolderII" }) do
        if IgstrelMods.LIST[removedId] then
            addIssue(issues, "error", "removed battery-holder mod is still present: " .. removedId)
        end
    end
    end

    -- Custom PZ AmmoType registrations (media/registries.lua) are available
    -- before scripts load, so the registry can be checked when the engine
    -- exposes AmmoType/ResourceLocation (skipped in offline Lua checks).
    local function ammoTypeRegistered(ammoTypeId)
        if AmmoType == nil or type(AmmoType.get) ~= "function"
            or ResourceLocation == nil or type(ResourceLocation.of) ~= "function" then
            return true
        end
        local ok, value = pcall(function()
            return AmmoType.get(ResourceLocation.of(ammoTypeId))
        end)
        return ok and value ~= nil
    end

    -- ===================== Calibers & ammo items =====================
    local function validateCalibers()
    for caliberId, caliber in pairs(IgstrelCalibers.LIST) do
        local context = "caliber " .. tostring(caliberId)
        if caliber.id ~= caliberId then
            addIssue(issues, "error", context .. ": id field mismatch")
        end
        if type(caliber.nameKey) ~= "string" or caliber.nameKey == "" then
            addIssue(issues, "error", context .. ": missing nameKey")
        else
            checkTranslation(caliber.nameKey, context)
        end
        if type(caliber.weightPerRound) ~= "number" or caliber.weightPerRound <= 0 then
            addIssue(issues, "error", context .. ": weightPerRound must be a positive number")
        end
        if type(caliber.ammoPrefix) ~= "string" or caliber.ammoPrefix == "" then
            addIssue(issues, "error", context .. ": missing ammoPrefix")
        end
        local ammoTypeId = IgstrelCalibers.getAmmoTypeId(caliberId)
        if not ammoTypeId then
            addIssue(issues, "error", context .. ": cannot build custom AmmoType id")
        elseif not ammoTypeRegistered(ammoTypeId) then
            addIssue(issues, "error", context .. ": AmmoType " .. tostring(ammoTypeId)
                .. " is not registered (media/registries.lua)")
        end
        for _, ammoTypeId in ipairs(IgstrelAmmo.ORDER) do
            local ammoItem = IgstrelAmmo.getItemType(caliberId, ammoTypeId)
            if not ammoItem then
                addIssue(issues, "error", context .. ": cannot build ammo item type for ammo type " .. tostring(ammoTypeId))
            else
                checkItem(issues, ammoItem, context .. " ammo " .. tostring(ammoTypeId))
                checkItemName(ammoItem)
            end
        end
    end
    end
    -- ===================== Magazines =====================
    local function validateMagazines()
    local magOrderSeen = {}
    if type(IgstrelMagazineTypes.ORDER) ~= "table" or #IgstrelMagazineTypes.ORDER == 0 then
        addIssue(issues, "error", "IgstrelMagazineTypes.ORDER is empty")
    else
        for _, magId in ipairs(IgstrelMagazineTypes.ORDER) do
            if magOrderSeen[magId] then
                addIssue(issues, "error", "IgstrelMagazineTypes.ORDER: duplicate entry " .. tostring(magId))
            end
            magOrderSeen[magId] = true
            if not IgstrelMagazineTypes.LIST[magId] then
                addIssue(issues, "error", "IgstrelMagazineTypes.ORDER: " .. tostring(magId)
                    .. " not found in IgstrelMagazineTypes.LIST")
            end
        end
    end

    local magItemTypes = {}
    for magId, def in pairs(IgstrelMagazineTypes.LIST) do
        local context = "magazine " .. tostring(magId)
        if not magOrderSeen[magId] then
            addIssue(issues, "error", context .. ": not listed in IgstrelMagazineTypes.ORDER")
        end
        if def.id ~= magId then
            addIssue(issues, "error", context .. ": id field mismatch (" .. tostring(def.id) .. ")")
        end
        if type(def.itemType) ~= "string" or def.itemType == "" then
            addIssue(issues, "error", context .. ": missing itemType")
        else
            if magItemTypes[def.itemType] then
                addIssue(issues, "error", context .. ": duplicate itemType " .. tostring(def.itemType)
                    .. " (already used by " .. tostring(magItemTypes[def.itemType]) .. ")")
            end
            magItemTypes[def.itemType] = magId
            checkItem(issues, def.itemType, context)
            checkItemName(def.itemType)
        end
        if not IgstrelCalibers.isValid(def.caliberId) then
            addIssue(issues, "error", context .. ": unknown caliberId " .. tostring(def.caliberId))
        end
        if type(def.capacity) ~= "number" or def.capacity <= 0 or def.capacity ~= math.floor(def.capacity) then
            addIssue(issues, "error", context .. ": capacity must be a positive integer")
        end
        if type(def.baseWeight) ~= "number" or def.baseWeight <= 0 then
            addIssue(issues, "error", context .. ": baseWeight must be a positive number")
        end
    end
    for caliberId in pairs(IgstrelCalibers.LIST) do
        if #IgstrelMagazineTypes.listByCaliber(caliberId) == 0 then
            addIssue(issues, "error", "caliber " .. tostring(caliberId) .. ": no magazines defined")
        end
    end
    -- Old magazine maps must not come back to IgstrelCalibers.
    for _, legacyKey in ipairs({ "MAG_TO_CALIBER", "MAG_CAPACITY", "MAG_BASE_WEIGHT", "forMagazine" }) do
        if IgstrelCalibers[legacyKey] ~= nil then
            addIssue(issues, "error", "IgstrelCalibers." .. legacyKey
                .. " is legacy; magazines live in IgstrelMagazineTypes")
        end
    end
    for caliberId, caliber in pairs(IgstrelCalibers.LIST) do
        if caliber.magazineType ~= nil then
            addIssue(issues, "error", "caliber " .. tostring(caliberId)
                .. ": magazineType is legacy; move magazines to IgstrelMagazineTypes")
        end
    end
    end

    -- ===================== Ammo types =====================
    local function validateAmmoTypes()
    local ammoOrderSeen = {}
    for _, typeId in ipairs(IgstrelAmmo.ORDER) do
        ammoOrderSeen[typeId] = true
        if not IgstrelAmmo.TYPES[typeId] then
            addIssue(issues, "error", "IgstrelAmmo.ORDER: unknown ammo type " .. tostring(typeId))
        end
    end
    for typeId, ammo in pairs(IgstrelAmmo.TYPES) do
        local context = "ammo type " .. tostring(typeId)
        if ammo.id ~= typeId then
            addIssue(issues, "error", context .. ": id field mismatch")
        end
        if not ammoOrderSeen[typeId] then
            addIssue(issues, "error", context .. ": not listed in IgstrelAmmo.ORDER")
        end
        if type(ammo.nameKey) ~= "string" or ammo.nameKey == "" then
            addIssue(issues, "error", context .. ": missing nameKey")
        else
            checkTranslation(ammo.nameKey, context)
        end
        -- Effect parameters: only known keys, valid types/ranges, valid extends chain.
        if ammo.extends ~= nil then
            if type(ammo.extends) ~= "string" or not IgstrelAmmo.TYPES[ammo.extends] then
                addIssue(issues, "error", context .. ": extends references unknown ammo type "
                    .. tostring(ammo.extends))
            elseif ammo.extends == typeId then
                addIssue(issues, "error", context .. ": extends references itself")
            else
                local seen = { [typeId] = true }
                local parent = ammo.extends
                while parent do
                    if seen[parent] then
                        addIssue(issues, "error", context .. ": extends cycle")
                        break
                    end
                    seen[parent] = true
                    local parentDef = IgstrelAmmo.TYPES[parent]
                    parent = parentDef and parentDef.extends or nil
                end
            end
        end
        if ammo.effects ~= nil then
            if type(ammo.effects) ~= "table" then
                addIssue(issues, "error", context .. ": effects must be a table")
            else
                for key, value in pairs(ammo.effects) do
                    local default = IgstrelAmmo.EFFECT_DEFAULTS[key]
                    if default == nil then
                        addIssue(issues, "error", context .. ": unknown effect key " .. tostring(key))
                    elseif type(default) == "number" then
                        if type(value) ~= "number" then
                            addIssue(issues, "error", context .. ": effect " .. tostring(key) .. " must be a number")
                        else
                            local range = IgstrelAmmo.EFFECT_RANGES[key]
                            if range then
                                if value < range.min or value > range.max then
                                    addIssue(issues, "error", context .. ": effect " .. tostring(key) .. "="
                                        .. tostring(value) .. " out of range " .. tostring(range.min)
                                        .. ".." .. tostring(range.max))
                                end
                                if range.integer and value ~= math.floor(value) then
                                    addIssue(issues, "error", context .. ": effect " .. tostring(key)
                                        .. " must be an integer")
                                end
                            end
                        end
                    elseif type(default) == "boolean" then
                        if type(value) ~= "boolean" then
                            addIssue(issues, "error", context .. ": effect " .. tostring(key) .. " must be a boolean")
                        end
                    elseif type(default) == "string" then
                        if type(value) ~= "string" then
                            addIssue(issues, "error", context .. ": effect " .. tostring(key) .. " must be a string")
                        end
                    end
                end
            end
        end
    end
    end

    -- ===================== Bodies =====================
    local function validateBodies()
    for bodyId, body in pairs(IgstrelBodies.LIST) do
        local context = "body " .. tostring(bodyId)
        if body.id ~= bodyId then
            addIssue(issues, "error", context .. ": id field mismatch")
        end
        if type(body.nameKey) ~= "string" or body.nameKey == "" then
            addIssue(issues, "error", context .. ": missing nameKey")
        else
            checkTranslation(body.nameKey, context)
        end
        checkItem(issues, body.itemType, context)
        checkItemName(body.itemType)
        if not IgstrelConfig.PLATFORMS[body.platform] then
            addIssue(issues, "error", context .. ": unknown platform " .. tostring(body.platform))
        end
        if type(body.calibers) ~= "table" or #body.calibers == 0 then
            addIssue(issues, "error", context .. ": calibers list is empty")
        else
            for _, caliberId in ipairs(body.calibers) do
                if not IgstrelCalibers.isValid(caliberId) then
                    addIssue(issues, "error", context .. ": unknown caliber " .. tostring(caliberId))
                end
            end
        end
        if type(body.slots) ~= "table" then
            addIssue(issues, "error", context .. ": slots must be a table")
        else
            for slotType, value in pairs(body.slots) do
                if type(slotType) ~= "string" or slotType == "" then
                    addIssue(issues, "error", context .. ": slot key must be a non-empty string")
                elseif type(value) ~= "number" or value < 0 or value ~= math.floor(value) then
                    addIssue(issues, "error", context .. ": slot " .. tostring(slotType)
                        .. " must be a non-negative integer")
                end
            end
            for _, requiredSlot in ipairs({ "magazine", "battery", "mod" }) do
                if body.slots[requiredSlot] == nil then
                    addIssue(issues, "error", context .. ": slots." .. requiredSlot .. " is not set")
                end
            end
        end
        if type(body.rules) ~= "table" then
            addIssue(issues, "error", context .. ": rules must be a table")
        else
            if type(body.rules.allowLoadedMagSwap) ~= "boolean" then
                addIssue(issues, "error", context .. ": rules.allowLoadedMagSwap must be a boolean")
            end
            if type(body.rules.batteryHotSwap) ~= "boolean" then
                addIssue(issues, "error", context .. ": rules.batteryHotSwap must be a boolean")
            end
            if type(body.rules.fireModes) ~= "table" or #body.rules.fireModes == 0 then
                addIssue(issues, "error", context .. ": rules.fireModes must be a non-empty list")
            else
                for _, mode in ipairs(body.rules.fireModes) do
                    if mode ~= "Single" and mode ~= "Auto" then
                        addIssue(issues, "error", context .. ": unknown fire mode " .. tostring(mode))
                    end
                end
            end
        end
        if body.modifiers ~= nil then
            checkModifiersTable(body.modifiers, context)
        end
        if type(body.weight) ~= "number" or body.weight <= 0 then
            addIssue(issues, "error", context .. ": weight must be a positive number")
        end
    end
    end

    -- ===================== Config: platforms, batteries =====================
    local function validateConfig()
    for platformId, platform in pairs(IgstrelConfig.PLATFORMS) do
        local context = "platform " .. tostring(platformId)
        if platform.id ~= platformId then
            addIssue(issues, "error", context .. ": id field mismatch")
        end
        checkItem(issues, platform.itemType, context)
        checkItemName(platform.itemType)
        if IgstrelConfig.WEAPON_TO_PLATFORM[platform.itemType] ~= platformId then
            addIssue(issues, "error", context .. ": WEAPON_TO_PLATFORM does not map " .. tostring(platform.itemType)
                .. " back to " .. tostring(platformId))
        end
        local defaultBody = IgstrelBodies.get(platform.defaultBody)
        if not defaultBody then
            addIssue(issues, "error", context .. ": defaultBody " .. tostring(platform.defaultBody) .. " not found")
        else
            if defaultBody.platform ~= platformId then
                addIssue(issues, "error", context .. ": defaultBody platform mismatch")
            end
            local caliberOk = false
            for _, c in ipairs(defaultBody.calibers or {}) do
                if c == platform.defaultCaliber then
                    caliberOk = true
                    break
                end
            end
            if not caliberOk then
                addIssue(issues, "error", context .. ": defaultCaliber " .. tostring(platform.defaultCaliber)
                    .. " is not supported by defaultBody")
            end
        end
        if platform.fixedCaliber and not IgstrelCalibers.isValid(platform.fixedCaliber) then
            addIssue(issues, "error", context .. ": unknown fixedCaliber " .. tostring(platform.fixedCaliber))
        end
    end
    for itemType, platformId in pairs(IgstrelConfig.WEAPON_TO_PLATFORM) do
        if not IgstrelConfig.PLATFORMS[platformId] then
            addIssue(issues, "error", "WEAPON_TO_PLATFORM: " .. tostring(itemType) .. " references unknown platform " .. tostring(platformId))
        elseif IgstrelConfig.PLATFORMS[platformId].itemType ~= itemType then
            addIssue(issues, "error", "WEAPON_TO_PLATFORM: " .. tostring(itemType) .. " differs from platform.itemType")
        end
        checkItem(issues, itemType, "weapon " .. tostring(itemType))
        checkItemName(itemType)
    end

    local capacitiesSeen = {}
    for itemType, capacity in pairs(IgstrelConfig.BATTERY_CAPACITIES) do
        local context = "battery " .. tostring(itemType)
        checkItem(issues, itemType, context)
        checkItemName(itemType)
        if type(capacity) ~= "number" or capacity <= 0 then
            addIssue(issues, "error", context .. ": capacity must be a positive number")
        else
            if capacity % 100 ~= 0 then
                addIssue(issues, "warn", context .. ": capacity " .. tostring(capacity) .. " is not a whole number of units (1 unit = 100)")
            end
            capacitiesSeen[capacity] = itemType
            if IgstrelConfig.BATTERY_ITEM_BY_CAPACITY[capacity] ~= itemType then
                addIssue(issues, "error", context .. ": BATTERY_ITEM_BY_CAPACITY[" .. tostring(capacity) .. "] mismatch")
            end
        end
    end
    for capacity, itemType in pairs(IgstrelConfig.BATTERY_ITEM_BY_CAPACITY) do
        if IgstrelConfig.BATTERY_CAPACITIES[itemType] ~= capacity then
            addIssue(issues, "error", "BATTERY_ITEM_BY_CAPACITY[" .. tostring(capacity) .. "] references "
                .. tostring(itemType) .. " with a different/absent capacity")
        end
    end
    end

    -- Every caliber must be supported by at least one body.
    local function validateSupportedCalibers()
    for caliberId in pairs(IgstrelCalibers.LIST) do
        local supported = false
        for _, body in pairs(IgstrelBodies.LIST) do
            if type(body.calibers) == "table" and IgstrelContent.listContains(body.calibers, caliberId) then
                supported = true
                break
            end
        end
        if not supported then
            addIssue(issues, "error", "caliber " .. tostring(caliberId) .. " is not supported by any body")
        end
    end
    end

    -- ===================== Economy catalog =====================
    local function validateEconomy()
    local catalogSeen = {}
    for _, entry in ipairs(IgstrelEconomy.CATALOG or {}) do
        local context = "catalog " .. tostring(entry.itemType)
        if catalogSeen[entry.itemType] then
            addIssue(issues, "error", context .. ": duplicate catalog entry")
        end
        catalogSeen[entry.itemType] = true
        checkItem(issues, entry.itemType, context)
        checkItemName(entry.itemType)
        if type(entry.price) ~= "number" or entry.price <= 0 then
            addIssue(issues, "error", context .. ": price must be a positive number")
        end
    end
    end

    validateMods()
    validateCalibers()
    validateMagazines()
    validateAmmoTypes()
    validateBodies()
    validateConfig()
    validateSupportedCalibers()
    validateEconomy()

    local errors = 0
    local warnings = 0
    for _, issue in ipairs(issues) do
        if issue.severity == "error" then
            errors = errors + 1
        else
            warnings = warnings + 1
        end
    end
    return errors == 0, errors, warnings, issues, checkedItemsCount
end

function IgstrelContent.listContains(list, value)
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

-- Runs validation and prints a report through the provided log function.
function IgstrelContent.report(log)
    local ok, errors, warnings, issues, checkedItems = IgstrelContent.validate()
    if log then
        log("contentCheck " .. (ok and "OK" or "FAILED")
            .. " errors=" .. tostring(errors) .. " warnings=" .. tostring(warnings)
            .. " checkedItems=" .. tostring(checkedItems or #(IgstrelEconomy.CATALOG or {})))
        for _, issue in ipairs(issues) do
            log("contentCheck " .. issue.severity .. ": " .. issue.message)
        end
    end
    return ok, errors, warnings, issues
end

return IgstrelContent
