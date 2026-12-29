-- Nizshiy: Igstrel - client-side entry point (schema v2).
-- Tooltips (charge, C, fire mode, weight, magazine and battery slots),
-- context menus (magazine slots 1..N, selection mode, active slot, fire mode,
-- body swap, battery slots 1..M, mods window) and snapshot re-application.
-- All state changes go through server commands (direct call in SP,
-- sendClientCommand in MP).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelMagazineTypes"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelEconomy"
require "Igstrel/IgstrelInstall"
require "Igstrel/IgstrelStats"
require "Igstrel/IgstrelStation"
require "Igstrel/IgstrelShoot"
require "Igstrel/IgstrelHooks"
require "Igstrel/IgstrelPacks"

require "ISUI/ISToolTipInv"
require "ISUI/ISInventoryPane"
require "ISUI/ISInventoryPaneContextMenu"
require "ISUI/ISFirearmRadialMenu"

IgstrelClient = IgstrelClient or {}

if IgstrelClient.booted then
    return IgstrelClient
end
IgstrelClient.booted = true

-- Generated content packs register their tables in shared Lua. Merge them
-- before any base data is used by the client UI.
IgstrelPacks.apply()

local MOD_ID = IgstrelConfig.MOD_ID

local function log(message)
    IgstrelConfig.log(message)
end

IgstrelClient.log = log
IgstrelClient.snapshots = IgstrelClient.snapshots or {}

local function T(key)
    if not key then
        return ""
    end
    local text = getText(key)
    if text == nil or text == "" then
        return key
    end
    return text
end

local function copyValue(value)
    if type(value) ~= "table" then
        return value
    end
    local copy = {}
    for key, nested in pairs(value) do
        copy[key] = copyValue(nested)
    end
    return copy
end

local function formatEnergy(charge, capacity)
    return IgstrelConfig.formatUnits(charge) .. " / " .. IgstrelConfig.formatUnits(capacity)
        .. " " .. T("IGUI_Igstrel_Unit")
end

local function formatCost(centi)
    return IgstrelConfig.formatUnits(centi) .. " " .. T("IGUI_Igstrel_Unit")
end

local function formatWeight(value)
    return string.format("%.2f", tonumber(value) or 0) .. " " .. T("IGUI_Igstrel_UnitKg")
end

local function formatSignedNumber(value, suffix)
    local n = tonumber(value) or 0
    local sign = "+"
    if n < 0 then
        sign = "-"
        n = -n
    end
    local text
    if n == math.floor(n) then
        text = string.format("%.0f", n)
    else
        text = string.format("%.2f", n)
    end
    return sign .. text .. (suffix or "")
end

local function effectValueText(entry)
    local value = entry.value
    if entry.kind == "signedPercent" then
        return formatSignedNumber(value, "%")
    elseif entry.kind == "percent" then
        return tostring(math.floor((tonumber(value) or 0) + 0.5)) .. "%"
    elseif entry.kind == "mult" then
        return string.format("x%.2f", tonumber(value) or 1):gsub("0+$", ""):gsub("%.$", "")
    elseif entry.kind == "bool" then
        return nil
    elseif entry.kind == "caliber" then
        return T("IGUI_Igstrel_Effect_PierceByCaliber")
    end
    return tostring(value)
end

function IgstrelClient.formatEffects(ammoType)
    local parts = {}
    for _, entry in ipairs(IgstrelAmmo.describeEffects(ammoType)) do
        local label = T(entry.labelKey)
        local valueText = effectValueText(entry)
        if valueText and valueText ~= "" then
            table.insert(parts, label .. " " .. valueText)
        else
            table.insert(parts, label)
        end
    end
    if #parts == 0 then
        return nil
    end
    return table.concat(parts, "; ")
end

local function reasonText(reason)
    local key = "IGUI_Igstrel_Reason_" .. tostring(reason or "unknown")
    local text = getText(key)
    if text == key then
        return T("IGUI_Igstrel_Reason_unknown")
    end
    return text
end

local function fullTypeOf(item)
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

-- Snapshot cache (server -> client "state" payload, also used directly in SP).
function IgstrelClient.getSnapshot(weapon)
    if not IgstrelClient.snapshots or not weapon or type(weapon.getID) ~= "function" then
        return nil
    end
    local ok, weaponId = pcall(function()
        return weapon:getID()
    end)
    if not ok or weaponId == nil then
        return nil
    end
    return IgstrelClient.snapshots[weaponId]
end

local function findInventoryItem(player, itemId)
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
    return item
end

IgstrelClient.findInventoryItem = findInventoryItem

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

IgstrelClient.forEachInventoryItem = forEachInventoryItem

local function reapplyInventoryWeights(player)
    if not player then
        return
    end
    forEachInventoryItem(player:getInventory(), function(item)
        if IgstrelMagazines.isMagazine(item) then
            IgstrelMagazines.normalize(item)
        elseif IgstrelInstall.isBatteryItem(item) then
            IgstrelInstall.normalizeBattery(item)
        end
    end)
end

IgstrelClient.credits = nil

function IgstrelClient.onStationState(payload)
    if type(payload) ~= "table" then
        return
    end
    if payload.credits ~= nil then
        IgstrelClient.credits = tonumber(payload.credits) or 0
    end
    if IgstrelStationUI ~= nil and type(IgstrelStationUI.onStateUpdated) == "function" then
        IgstrelStationUI.onStateUpdated()
    end
end

-- Apply a server snapshot: weapon state, attached magazines/batteries, stats,
-- fire mode, carrier weight and inventory magazine weights.
function IgstrelClient.onServerState(snapshot)
    if type(snapshot) ~= "table" then
        return
    end
    IgstrelClient.snapshots = IgstrelClient.snapshots or {}
    local stored = copyValue(snapshot)
    if stored.weaponId ~= nil then
        IgstrelClient.snapshots[stored.weaponId] = stored
    end

    local player = getPlayer()
    if not player or stored.weaponId == nil then
        return
    end
    local weapon = findInventoryItem(player, stored.weaponId)
    if not weapon or not IgstrelState.isWeapon(weapon) then
        return
    end
    if type(stored.state) == "table" then
        weapon:getModData().Igstrel = copyValue(stored.state)
    end
    if type(stored.mags) == "table" then
        for slotType, data in pairs(stored.mags) do
            local mag = IgstrelMagazines.getSlot(weapon, slotType)
            if mag and type(data) == "table" then
                mag:getModData().Igstrel = copyValue(data)
                IgstrelMagazines.normalize(mag)
            end
        end
    end
    if type(stored.batteries) == "table" then
        for slotType, info in pairs(stored.batteries) do
            local part = IgstrelInstall.getBatteryPart(weapon, slotType)
            if part and type(info) == "table" then
                part:getModData().Igstrel = {
                    version = 1,
                    capacity = info.capacity,
                    charge = info.charge,
                }
            end
        end
    end

    local state = IgstrelState.get(weapon)
    if state then
        -- Re-apply effective stats, fire mode and carrier weight.
        IgstrelStats.apply(weapon, state, nil, player)
    end
    reapplyInventoryWeights(player)

    if IgstrelModsUI ~= nil and type(IgstrelModsUI.onStateUpdated) == "function" then
        IgstrelModsUI.onStateUpdated()
    end
    if IgstrelStationUI ~= nil and type(IgstrelStationUI.onStateUpdated) == "function" then
        IgstrelStationUI.onStateUpdated()
    end
end

-- Server command channel.
function IgstrelClient.sendCommand(playerObj, command, args)
    if not playerObj then
        return
    end
    if isClient() then
        sendClientCommand(playerObj, MOD_ID, command, args)
    elseif IgstrelServer ~= nil and type(IgstrelServer) == "table"
        and type(IgstrelServer.handleClientCommand) == "function" then
        IgstrelServer.handleClientCommand(playerObj, command, args)
    end
end

-- Server -> client network command (MP). In SP onServerState is called directly.
if Events and Events.OnServerCommand then
    Events.OnServerCommand.Add(function(module, command, args)
        if module ~= MOD_ID then
            return
        end
        if command == "state" then
            IgstrelClient.onServerState(args)
        elseif command == "stationState" then
            IgstrelClient.onStationState(args)
        end
    end)
end

-- ============================ Tooltips ============================

local function addLayoutLine(layout, label, value, r, g, b, a, vr, vg, vb)
    local item = layout:addItem()
    r = r or 1
    g = g or 1
    b = b or 1
    a = a or 1
    if value ~= nil then
        item:setLabel(tostring(label), r, g, b, a)
        item:setValue(tostring(value), vr or r, vg or g, vb or b, a)
    else
        item:setLabel(tostring(label), r, g, b, a)
    end
end

local function appendTooltipLayout(tooltip, lines)
    if type(lines) ~= "table" or #lines == 0 then
        return
    end
    local padLeft = 5
    local y0 = math.floor(tonumber(tooltip:getHeight()) or 0)
    if y0 < 0 then
        y0 = 0
    end

    local layout = tooltip:beginLayout()
    for _, line in ipairs(lines) do
        addLayoutLine(layout, line.label, line.value, line.r, line.g, line.b, line.a,
            line.vr, line.vg, line.vb)
    end
    local y = layout:render(padLeft, y0, tooltip)
    tooltip:setHeight(y)
    tooltip:endLayout(layout)
end

local function weaponTooltipLines(weapon)
    local lines = {}
    local state = IgstrelState.normalize(weapon)
    if not state then
        return lines
    end

    local builtin = state.builtInBattery or {}
    table.insert(lines, {
        label = T("IGUI_Igstrel_Tip_BuiltinBattery"),
        value = formatEnergy(builtin.charge or 0, builtin.capacity or 0),
    })

    local sources = IgstrelEnergy.getSources(weapon)
    local totalCharge = 0
    local totalCapacity = 0
    local extraCount = 0
    for _, source in ipairs(sources) do
        totalCharge = totalCharge + source.charge
        totalCapacity = totalCapacity + source.capacity
        if source.kind ~= "builtin" then
            extraCount = extraCount + 1
            local slotIndex = IgstrelConfig.batterySlotIndex(source.slot) or extraCount
            table.insert(lines, {
                label = T("IGUI_Igstrel_Tip_ModBattery") .. " " .. tostring(slotIndex),
                value = formatEnergy(source.charge, source.capacity),
            })
        end
    end
    if extraCount > 0 then
        table.insert(lines, {
            label = T("IGUI_Igstrel_Tip_TotalEnergy"),
            value = formatEnergy(totalCharge, totalCapacity),
        })
    end

    local cost = IgstrelEnergy.getShotCost(weapon)
    table.insert(lines, {
        label = T("IGUI_Igstrel_Tip_ShotCost"),
        value = formatCost(cost),
    })

    table.insert(lines, {
        label = T("IGUI_Igstrel_Tip_FireMode"),
        value = T("IGUI_Igstrel_FireMode_" .. tostring(state.fireMode)),
    })

    local weight = 0
    if type(weapon.getWeight) == "function" then
        local ok, value = pcall(function()
            return weapon:getWeight()
        end)
        if ok and type(value) == "number" then
            weight = value
        end
    end
    table.insert(lines, {
        label = T("IGUI_Igstrel_Tip_Weight"),
        value = formatWeight(weight),
    })

    local installedNames = {}
    if type(state.mods) == "table" then
        for _, mod in ipairs(IgstrelMods.list()) do
            if state.mods[mod.id] then
                table.insert(installedNames, T(mod.nameKey))
            end
        end
    end
    if #installedNames > 0 then
        table.insert(lines, {
            label = T("IGUI_Igstrel_Tip_Mods"),
            value = table.concat(installedNames, ", "),
        })
    end

    local function magAmmoText(data)
        if not data then
            return T("IGUI_Igstrel_Tip_NoMagazine")
        end
        local text = tostring(data.ammo) .. "/" .. tostring(data.capacity)
        if data.ammo <= 0 then
            text = text .. " (" .. T("IGUI_Igstrel_Tip_Empty") .. ")"
        else
            text = text .. " " .. T(IgstrelAmmo.getNameKey(data.ammoType))
        end
        return text
    end

    local snapshot = IgstrelClient.getSnapshot(weapon)
    local snapMags = snapshot and type(snapshot.mags) == "table" and snapshot.mags or {}
    local magCount = IgstrelState.getMagSlotCount(state)
    table.insert(lines, {
        label = T("IGUI_Igstrel_Tip_MagSelection"),
        value = T("IGUI_Igstrel_MagSelection_" .. tostring(state.magazineSelection)),
    })
    for index = 1, magCount do
        local slotType = IgstrelConfig.magSlotType(index)
        local mag = IgstrelMagazines.getSlot(weapon, slotType)
        local data = mag and IgstrelMagazines.peek(mag) or nil
        if not data and type(snapMags[slotType]) == "table" then
            data = snapMags[slotType]
        end
        local label = T("IGUI_Igstrel_Tip_MagSlot") .. " " .. tostring(index)
        if state.magazineSelection == "slot" and state.activeMagSlot == index then
            label = label .. " (*)"
        end
        table.insert(lines, {
            label = label,
            value = magAmmoText(data),
        })
    end

    local snapshotReady = snapshot and snapshot.canFire == true or false
    local snapshotReason = snapshot and snapshot.reason or nil
    local plan = IgstrelEnergy.planShot(weapon)
    local magOk, _, _, _, activeReason = IgstrelMagazines.getActive(weapon, state)
    local jammed = weapon:isJammed() and true or false
    local fireModeOk = state.fireMode ~= "Safe" and IgstrelStats.isFireModeSupported(state, state.fireMode)
    local canFire = plan.ok and magOk and fireModeOk and not jammed
    if snapshotReady and canFire then
        table.insert(lines, {
            label = T("IGUI_Igstrel_Tip_Ready"),
            r = 0.55,
            g = 1.0,
            b = 0.55,
        })
    else
        local reason = nil
        if jammed then
            reason = "jammed"
        elseif not fireModeOk then
            reason = "fire_mode_not_supported"
        elseif not magOk then
            reason = activeReason or "no_magazine"
        elseif not plan.ok then
            reason = plan.reason
        elseif snapshotReason then
            reason = snapshotReason
        else
            reason = "unknown"
        end
        table.insert(lines, {
            label = T("IGUI_Igstrel_Tip_NotReady") .. ": " .. reasonText(reason),
            r = 1.0,
            g = 0.5,
            b = 0.5,
        })
    end

    return lines
end

local function magazineTooltipLines(mag)
    local lines = {}
    local data = IgstrelMagazines.peek(mag)
    if not data then
        return lines
    end
    local caliber = IgstrelCalibers.get(data.caliberId)
    if caliber then
        table.insert(lines, {
            label = T("IGUI_Igstrel_Tip_Caliber"),
            value = T(caliber.nameKey),
        })
    end
    local ammoText = tostring(data.ammo) .. "/" .. tostring(data.capacity)
    if data.ammo <= 0 then
        ammoText = ammoText .. " (" .. T("IGUI_Igstrel_Tip_Empty") .. ")"
    else
        ammoText = ammoText .. " " .. T(IgstrelAmmo.getNameKey(data.ammoType))
    end
    table.insert(lines, {
        label = T("IGUI_Igstrel_Tip_Ammo"),
        value = ammoText,
    })
    table.insert(lines, {
        label = T("IGUI_Igstrel_Tip_Weight"),
        value = formatWeight(IgstrelMagazines.getWeightForData(data)),
    })
    if data.ammo > 0 and data.ammoType then
        local effectsText = IgstrelClient.formatEffects(data.ammoType)
        if effectsText then
            table.insert(lines, {
                label = T("IGUI_Igstrel_Tip_Effects"),
                value = effectsText,
            })
        end
    end
    return lines
end

local function ammoTooltipLines(item)
    local lines = {}
    local fullType = fullTypeOf(item)
    if not fullType then
        return lines
    end
    for _, caliber in pairs(IgstrelCalibers.LIST) do
        for _, ammoType in ipairs(IgstrelAmmo.ORDER) do
            if IgstrelAmmo.getItemType(caliber.id, ammoType) == fullType then
                table.insert(lines, {
                    label = T("IGUI_Igstrel_Tip_Caliber"),
                    value = T(caliber.nameKey),
                })
                table.insert(lines, {
                    label = T("IGUI_Igstrel_Tip_AmmoType"),
                    value = T(IgstrelAmmo.getNameKey(ammoType)),
                })
                local effectsText = IgstrelClient.formatEffects(ammoType)
                if effectsText then
                    table.insert(lines, {
                        label = T("IGUI_Igstrel_Tip_Effects"),
                        value = effectsText,
                    })
                end
                return lines
            end
        end
    end
    return lines
end

local function batteryTooltipLines(item)
    local lines = {}
    local fullType = fullTypeOf(item)
    if not fullType or not IgstrelConfig.BATTERY_CAPACITIES[fullType] then
        return lines
    end
    local info = IgstrelEnergy.readBattery(item)
    if info then
        table.insert(lines, {
            label = T("IGUI_Igstrel_Tip_Charge"),
            value = formatEnergy(info.charge, info.capacity),
        })
    end
    return lines
end

function IgstrelClient.buildTooltipLines(item)
    if not item then
        return nil
    end
    if IgstrelState.isWeapon(item) then
        return weaponTooltipLines(item)
    elseif IgstrelMagazines.isMagazine(item) then
        return magazineTooltipLines(item)
    end
    local batteryLines = batteryTooltipLines(item)
    if #batteryLines > 0 then
        return batteryLines
    end
    local ammoLines = ammoTooltipLines(item)
    if #ammoLines > 0 then
        return ammoLines
    end
    return nil
end

-- Vanilla ISToolTipInv:render (42.23) plus our extra layout lines after item:DoTooltip.
local function installTooltipHook()
    if IgstrelClient.tooltipHookInstalled then
        return
    end
    IgstrelClient.tooltipHookInstalled = true

    function ISToolTipInv:render()
        if not ISContextMenu.instance or not ISContextMenu.instance.visibleCheck then
            local mx = getMouseX() + 24
            local my = getMouseY() + 24
            if not self.followMouse then
                mx = self:getX()
                my = self:getY()
                if self.anchorBottomLeft then
                    mx = self.anchorBottomLeft.x
                    my = self.anchorBottomLeft.y
                end
            end

            local PADX = 0
            self.tooltip:setX(mx + PADX)
            self.tooltip:setY(my)

            self.tooltip:setWidth(50)
            self.tooltip:setMeasureOnly(true)
            local extraLines = nil
            if self.item then
                self.item:DoTooltip(self.tooltip)
                extraLines = IgstrelClient.buildTooltipLines(self.item)
                appendTooltipLayout(self.tooltip, extraLines)
            end
            self.tooltip:setMeasureOnly(false)

            local myCore = getCore()
            local maxX = myCore:getScreenWidth()
            local maxY = myCore:getScreenHeight()
            local tw = self.tooltip:getWidth()
            local th = self.tooltip:getHeight()

            self.tooltip:setX(math.max(0, math.min(mx + PADX, maxX - tw - 1)))
            if not self.followMouse and self.anchorBottomLeft then
                self.tooltip:setY(math.max(0, math.min(my - th, maxY - th - 1)))
            else
                self.tooltip:setY(math.max(0, math.min(my, maxY - th - 1)))
            end

            if self.contextMenu and self.contextMenu.joyfocus then
                local playerNum = self.contextMenu.player
                self.tooltip:setX(getPlayerScreenLeft(playerNum) + 60)
                self.tooltip:setY(getPlayerScreenTop(playerNum) + 60)
            elseif self.contextMenu and self.contextMenu.currentOptionRect then
                if self.contextMenu.currentOptionRect.height > 32 then
                    self:setY(my + self.contextMenu.currentOptionRect.height)
                end
                self:adjustPositionToAvoidOverlap(self.contextMenu.currentOptionRect)
            end

            self:setX(self.tooltip:getX() - PADX)
            self:setY(self.tooltip:getY())
            self:setWidth(tw + PADX)
            self:setHeight(th)

            if self.followMouse and (self.contextMenu == nil) then
                self:adjustPositionToAvoidOverlap({ x = mx - 24 * 2, y = my - 24 * 2, width = 24 * 2, height = 24 * 2 })
            end

            self:drawRect(0, 0, self.width, self.height, self.backgroundColor.a, self.backgroundColor.r, self.backgroundColor.g, self.backgroundColor.b)
            self:drawRectBorder(0, 0, self.width, self.height, self.borderColor.a, self.borderColor.r, self.borderColor.g, self.borderColor.b)
            if self.item then
                self.item:DoTooltip(self.tooltip)
                appendTooltipLayout(self.tooltip, extraLines)
            end
        end
    end
end

-- ============================ Context menus ============================

local function collectMagazines(playerObj, caliberId)
    local list = {}
    forEachInventoryItem(playerObj:getInventory(), function(item)
        if IgstrelMagazines.isMagazine(item) and IgstrelMagazines.getCaliber(item) == caliberId then
            table.insert(list, item)
        end
    end)
    return list
end

local function magOptionLabel(mag)
    local name = mag:getName()
    local data = IgstrelMagazines.peek(mag)
    if not data then
        return tostring(name)
    end
    local ammoText = tostring(data.ammo) .. "/" .. tostring(data.capacity)
    if data.ammo <= 0 then
        return tostring(name) .. " (" .. ammoText .. ")"
    end
    return tostring(name) .. " (" .. ammoText .. " " .. T(IgstrelAmmo.getNameKey(data.ammoType)) .. ")"
end

function IgstrelClient.onSwapMag(playerObj, weaponId, magId, slotType)
    IgstrelClient.sendCommand(playerObj, "swapMag", {
        weaponId = weaponId,
        magId = magId,
        slot = slotType,
    })
end

function IgstrelClient.onRemoveMag(playerObj, weaponId, slotType)
    IgstrelClient.sendCommand(playerObj, "removeMag", {
        weaponId = weaponId,
        slot = slotType,
    })
end

function IgstrelClient.onSetMagazineSelection(playerObj, weaponId, mode)
    IgstrelClient.sendCommand(playerObj, "setMagazineSelection", {
        weaponId = weaponId,
        mode = mode,
    })
end

function IgstrelClient.onSetActiveMagSlot(playerObj, weaponId, slotIndex)
    IgstrelClient.sendCommand(playerObj, "setActiveMagSlot", {
        weaponId = weaponId,
        slotIndex = slotIndex,
    })
end

function IgstrelClient.onSetFireMode(playerObj, weaponId, mode)
    IgstrelClient.sendCommand(playerObj, "setFireMode", {
        weaponId = weaponId,
        mode = mode,
    })
end

function IgstrelClient.onToggleFireMode(playerObj, weaponId)
    IgstrelClient.sendCommand(playerObj, "toggleFireMode", { weaponId = weaponId })
end

function IgstrelClient.onSwapBody(playerObj, weaponId, bodyItemId, mode)
    IgstrelClient.sendCommand(playerObj, "swapBody", {
        weaponId = weaponId,
        bodyItemId = bodyItemId,
        mode = mode,
    })
end

function IgstrelClient.onDebugGiveBody(playerObj, bodyId)
    IgstrelClient.sendCommand(playerObj, "debugGiveBody", { bodyId = bodyId })
end

function IgstrelClient.onDebugGiveMod(playerObj, modId)
    IgstrelClient.sendCommand(playerObj, "debugGiveMod", { modId = modId })
end

function IgstrelClient.onPlaceStation(playerObj, itemId)
    IgstrelClient.sendCommand(playerObj, "placeStation", { itemId = itemId })
end

function IgstrelClient.onOpenStation(playerObj, x, y, z)
    if IgstrelStationUI ~= nil and type(IgstrelStationUI.open) == "function" then
        IgstrelStationUI.open(playerObj, x, y, z)
    end
end

function IgstrelClient.onDebugGiveStation(playerObj)
    IgstrelClient.sendCommand(playerObj, "debugGiveStation", {})
end

function IgstrelClient.onDebugGiveCredits(playerObj)
    IgstrelClient.sendCommand(playerObj, "debugGiveCredits", { amount = 1000 })
end

function IgstrelClient.onSync(playerObj, weaponId)
    IgstrelClient.sendCommand(playerObj, "sync", { weaponId = weaponId })
end

function IgstrelClient.onSelfTest(playerObj)
    IgstrelClient.sendCommand(playerObj, "selfTest", {})
end

function IgstrelClient.onValidateContent(playerObj)
    IgstrelClient.sendCommand(playerObj, "validateContent", {})
end

function IgstrelClient.onDebugStatsTest(playerObj, weaponId)
    IgstrelClient.sendCommand(playerObj, "debugStatsTest", { weaponId = weaponId })
end

function IgstrelClient.onDebugWeightTest(playerObj, weaponId)
    IgstrelClient.sendCommand(playerObj, "debugWeightTest", { weaponId = weaponId })
end

function IgstrelClient.onDebugToggleJam(playerObj, weaponId)
    IgstrelClient.sendCommand(playerObj, "debugToggleJam", { weaponId = weaponId })
end

function IgstrelClient.onDebugGiveMag(playerObj, weaponId, magType)
    IgstrelClient.sendCommand(playerObj, "debugGiveMag", {
        weaponId = weaponId,
        magType = magType,
    })
end

function IgstrelClient.onDebugFillMag(playerObj, magId, ammoType)
    IgstrelClient.sendCommand(playerObj, "debugFillMag", { magId = magId, ammoType = ammoType })
end

function IgstrelClient.onOpenModsWindow(playerObj, weaponId)
    local weapon = IgstrelClient.findInventoryItem(playerObj, weaponId)
    if weapon and IgstrelModsUI and type(IgstrelModsUI.open) == "function" then
        IgstrelModsUI.open(playerObj, weapon)
    end
end

function IgstrelClient.onAttachBattery(playerObj, weaponId, slot, batteryId)
    IgstrelClient.sendCommand(playerObj, "attachBattery", {
        weaponId = weaponId,
        slot = slot,
        batteryId = batteryId,
    })
end

function IgstrelClient.onDetachBattery(playerObj, weaponId, slot)
    IgstrelClient.sendCommand(playerObj, "detachBattery", {
        weaponId = weaponId,
        slot = slot,
    })
end

function IgstrelClient.onDebugGiveBattery(playerObj, capacity)
    IgstrelClient.sendCommand(playerObj, "debugGiveBattery", { capacity = capacity })
end

local function addBatteryMenu(playerObj, context, weapon)
    local state = IgstrelState.normalize(weapon)
    if not state then
        return
    end
    local count = IgstrelState.getBatterySlotCount(state)
    if count <= 0 then
        return
    end
    local inCombat = IgstrelInstall.isInCombat(playerObj)
    local weaponId = weapon:getID()
    local option = context:addOption(T("IGUI_Igstrel_Context_Battery"), playerObj, nil)
    local subMenu = ISContextMenu:getNew(context)
    context:addSubMenu(option, subMenu)

    for index = 1, count do
        local slotType = IgstrelConfig.batterySlotType(index)
        local part = IgstrelInstall.getBatteryPart(weapon, slotType)
        local canSwap, swapReason = IgstrelInstall.canSwapBattery(weapon, slotType, inCombat, playerObj)
        if part then
            local info = IgstrelEnergy.readBattery(part)
            local label = T("IGUI_Igstrel_Context_BatteryRemove") .. " " .. tostring(index)
                .. " (" .. formatEnergy(info and info.charge or 0, info and info.capacity or 0) .. ")"
            if not canSwap then
                label = label .. " [" .. reasonText(swapReason) .. "]"
            end
            local removeOption = subMenu:addOption(label, playerObj, IgstrelClient.onDetachBattery,
                weaponId, slotType)
            if not canSwap then
                removeOption.notAvailable = true
            end
        else
            local insertOption = subMenu:addOption(T("IGUI_Igstrel_Context_BatteryInsert") .. " " .. tostring(index),
                playerObj, nil)
            local batteryMenu = ISContextMenu:getNew(subMenu)
            subMenu:addSubMenu(insertOption, batteryMenu)
            local found = 0
            forEachInventoryItem(playerObj:getInventory(), function(item)
                if IgstrelInstall.isBatteryItem(item) then
                    found = found + 1
                    local info = IgstrelEnergy.readBattery(item)
                    local label = tostring(item:getName()) .. " ("
                        .. formatEnergy(info and info.charge or 0, info and info.capacity or 0) .. ")"
                    local batteryOption = batteryMenu:addOption(label, playerObj, IgstrelClient.onAttachBattery,
                        weaponId, slotType, item:getID())
                    if not canSwap then
                        batteryOption.notAvailable = true
                    end
                end
            end)
            if found == 0 then
                local noneOption = batteryMenu:addOption(T("IGUI_Igstrel_Context_NoBatteries"), playerObj, nil)
                noneOption.notAvailable = true
            end
        end
    end
end

local function addSlotMagazineMenu(playerObj, context, weapon, state, index)
    local weaponId = weapon:getID()
    local slotType = IgstrelConfig.magSlotType(index)
    local current = IgstrelMagazines.getSlot(weapon, slotType)
    local currentData = current and IgstrelMagazines.peek(current) or nil
    local canDetach, detachReason = true, "ok"
    if current then
        canDetach, detachReason = IgstrelMagazines.canDetachFromSlot(weapon, state, slotType)
    end

    local labelText = T("IGUI_Igstrel_Context_MagSlot") .. " " .. tostring(index)
    if currentData then
        labelText = labelText .. " (" .. tostring(currentData.ammo) .. "/" .. tostring(currentData.capacity) .. ")"
    else
        labelText = labelText .. " (" .. T("IGUI_Igstrel_Tip_NoMagazine") .. ")"
    end
    if state.magazineSelection == "slot" and state.activeMagSlot == index then
        labelText = labelText .. " *"
    end

    local swapOption = context:addOption(labelText, playerObj, nil)
    local subMenu = ISContextMenu:getNew(context)
    context:addSubMenu(swapOption, subMenu)

    local magazines = collectMagazines(playerObj, state.caliberId)
    if #magazines == 0 then
        local noneOption = subMenu:addOption(T("IGUI_Igstrel_Context_NoMags"), playerObj, nil)
        noneOption.notAvailable = true
    else
        for _, mag in ipairs(magazines) do
            local option = subMenu:addOption(magOptionLabel(mag), playerObj, IgstrelClient.onSwapMag,
                weaponId, mag:getID(), slotType)
            if current and not canDetach then
                option.notAvailable = true
                option.toolTip = ISInventoryPaneContextMenu and nil or nil
            end
        end
    end

    if current then
        local removeText = T("IGUI_Igstrel_Context_RemoveMag")
        if not canDetach then
            removeText = T("IGUI_Igstrel_Context_RemoveMagBlocked") .. " [" .. reasonText(detachReason) .. "]"
        end
        local removeOption = subMenu:addOption(removeText, playerObj, IgstrelClient.onRemoveMag,
            weaponId, slotType)
        if not canDetach then
            removeOption.notAvailable = true
        end
    end
end

local function addMagazineSelectionMenu(playerObj, context, weapon, state)
    local weaponId = weapon:getID()
    local option = context:addOption(T("IGUI_Igstrel_Context_MagSelection"), playerObj, nil)
    local subMenu = ISContextMenu:getNew(context)
    context:addSubMenu(option, subMenu)
    for _, mode in ipairs({ "slot", "alternate" }) do
        local label = T("IGUI_Igstrel_MagSelection_" .. mode)
        if state.magazineSelection == mode then
            label = "> " .. label
        end
        subMenu:addOption(label, playerObj, IgstrelClient.onSetMagazineSelection, weaponId, mode)
    end
end

local function addActiveSlotMenu(playerObj, context, weapon, state)
    local weaponId = weapon:getID()
    local count = IgstrelState.getMagSlotCount(state)
    if count <= 1 then
        return
    end
    local option = context:addOption(T("IGUI_Igstrel_Context_ActiveSlot"), playerObj, nil)
    local subMenu = ISContextMenu:getNew(context)
    context:addSubMenu(option, subMenu)
    for index = 1, count do
        local label = tostring(index)
        if state.activeMagSlot == index then
            label = "> " .. label
        end
        subMenu:addOption(label, playerObj, IgstrelClient.onSetActiveMagSlot, weaponId, index)
    end
end

local function addFireModeMenu(playerObj, context, weapon, state)
    local weaponId = weapon:getID()
    local modes = IgstrelStats.getFireModes(state)
    if type(modes) ~= "table" or #modes <= 1 then
        return
    end
    local option = context:addOption(T("IGUI_Igstrel_Context_FireMode"), playerObj, nil)
    local subMenu = ISContextMenu:getNew(context)
    context:addSubMenu(option, subMenu)
    for _, mode in ipairs(modes) do
        local label = T("IGUI_Igstrel_FireMode_" .. tostring(mode))
        if state.fireMode == mode then
            label = "> " .. label
        end
        local canSet, setReason = IgstrelInstall.canSetFireMode(weapon, mode)
        local modeOption = subMenu:addOption(label, playerObj, IgstrelClient.onSetFireMode, weaponId, mode)
        if not canSet then
            modeOption.notAvailable = true
        end
    end
end

local function addBodyMenu(playerObj, context, weapon, state)
    local weaponId = weapon:getID()
    local option = context:addOption(T("IGUI_Igstrel_Context_SwapBody"), playerObj, nil)
    local subMenu = ISContextMenu:getNew(context)
    context:addSubMenu(option, subMenu)

    local mode = "station"
    if IgstrelInstall.isStationModeAvailable(playerObj) then
        mode = "station"
    elseif IgstrelInstall.isElectricalAvailable(playerObj) then
        mode = "electrical"
    end

    local found = 0
    forEachInventoryItem(playerObj:getInventory(), function(item)
        local bodyId = IgstrelInstall.getBodyIdFromItem(item)
        if bodyId then
            local body = IgstrelBodies.get(bodyId)
            if body and body.platform == state.platform and bodyId ~= state.bodyId then
                found = found + 1
                local canSwap, reason = IgstrelInstall.canSwapBody(weapon, bodyId, mode, playerObj)
                local label = tostring(item:getName())
                if not canSwap then
                    label = label .. " [" .. reasonText(reason) .. "]"
                end
                local bodyOption = subMenu:addOption(label, playerObj, IgstrelClient.onSwapBody,
                    weaponId, item:getID(), mode)
                if not canSwap then
                    bodyOption.notAvailable = true
                end
            end
        end
    end)
    if found == 0 then
        local noneOption = subMenu:addOption(T("IGUI_Igstrel_Context_NoBodies"), playerObj, nil)
        noneOption.notAvailable = true
    end
end

local function addMagazineMenu(playerObj, context, weapon)
    local weaponId = weapon:getID()
    local state = IgstrelState.normalize(weapon)
    if not state then
        return
    end
    local weaponName = weapon:getName()
    local count = IgstrelState.getMagSlotCount(state)
    for index = 1, count do
        addSlotMagazineMenu(playerObj, context, weapon, state, index)
    end
    addMagazineSelectionMenu(playerObj, context, weapon, state)
    addActiveSlotMenu(playerObj, context, weapon, state)
    addFireModeMenu(playerObj, context, weapon, state)
    addBodyMenu(playerObj, context, weapon, state)

    context:addOption(T("IGUI_Igstrel_Context_Mods") .. " (" .. tostring(weaponName) .. ")",
        playerObj, IgstrelClient.onOpenModsWindow, weaponId)
    addBatteryMenu(playerObj, context, weapon)

    if IgstrelConfig.DEBUG then
        local magGiveOption = context:addOption(T("IGUI_Igstrel_Debug_GiveMag"), playerObj, nil)
        local magGiveMenu = ISContextMenu:getNew(context)
        context:addSubMenu(magGiveOption, magGiveMenu)
        local caliberMags = IgstrelMagazineTypes.listByCaliber(state.caliberId)
        if #caliberMags == 0 then
            local noneOption = magGiveMenu:addOption(T("IGUI_Igstrel_Context_NoMags"), playerObj, nil)
            noneOption.notAvailable = true
        else
            for _, def in ipairs(caliberMags) do
                local name = T(def.itemType)
                if name == def.itemType then
                    name = def.id
                end
                local label = tostring(name) .. " (" .. tostring(def.capacity) .. ")"
                magGiveMenu:addOption(label, playerObj, IgstrelClient.onDebugGiveMag, weaponId, def.itemType)
            end
        end
        local bodyOption = context:addOption(T("IGUI_Igstrel_Debug_GiveBody"), playerObj, nil)
        local bodyMenu = ISContextMenu:getNew(context)
        context:addSubMenu(bodyOption, bodyMenu)
        for _, body in pairs(IgstrelBodies.LIST) do
            if body.platform == state.platform then
                bodyMenu:addOption(T(body.nameKey), playerObj, IgstrelClient.onDebugGiveBody, body.id)
            end
        end
        local modOption = context:addOption(T("IGUI_Igstrel_Debug_GiveMod"), playerObj, nil)
        local modMenu = ISContextMenu:getNew(context)
        context:addSubMenu(modOption, modMenu)
        for _, mod in ipairs(IgstrelMods.list()) do
            modMenu:addOption(T(mod.nameKey), playerObj, IgstrelClient.onDebugGiveMod, mod.id)
        end
        local batteryOption = context:addOption(T("IGUI_Igstrel_Debug_GiveBattery"), playerObj, nil)
        local batteryMenu = ISContextMenu:getNew(context)
        context:addSubMenu(batteryOption, batteryMenu)
        for _, capacity in ipairs({ 15, 30, 45 }) do
            batteryMenu:addOption(tostring(capacity) .. " " .. T("IGUI_Igstrel_Unit"), playerObj,
                IgstrelClient.onDebugGiveBattery, capacity)
        end
        context:addOption(T("IGUI_Igstrel_Debug_GiveStation"), playerObj, IgstrelClient.onDebugGiveStation)
        context:addOption(T("IGUI_Igstrel_Debug_GiveCredits"), playerObj, IgstrelClient.onDebugGiveCredits)
        context:addOption(T("IGUI_Igstrel_Context_Sync"), playerObj, IgstrelClient.onSync, weaponId)
        context:addOption(T("IGUI_Igstrel_Debug_SelfTest"), playerObj, IgstrelClient.onSelfTest)
        context:addOption(T("IGUI_Igstrel_Debug_ValidateContent"), playerObj, IgstrelClient.onValidateContent)
        context:addOption(T("IGUI_Igstrel_Debug_StatsTest"), playerObj, IgstrelClient.onDebugStatsTest, weaponId)
        context:addOption(T("IGUI_Igstrel_Debug_WeightTest"), playerObj, IgstrelClient.onDebugWeightTest, weaponId)
        context:addOption(T("IGUI_Igstrel_Debug_ToggleJam"), playerObj, IgstrelClient.onDebugToggleJam, weaponId)
    end
end

-- Manual magazine loading from the inventory is disabled (RULES 3): magazines are
-- loaded only at a station. Only the DEBUG test action remains.
local function addMagazineItemMenu(playerObj, context, mag)
    local data = IgstrelMagazines.peek(mag)
    if not data then
        return
    end
    if not IgstrelConfig.DEBUG then
        return
    end
    local magId = mag:getID()
    local fillOption = context:addOption(T("IGUI_Igstrel_Debug_FillMag") .. " (" .. tostring(mag:getName()) .. ")", playerObj, nil)
    local fillMenu = ISContextMenu:getNew(context)
    context:addSubMenu(fillOption, fillMenu)
    for _, ammoType in ipairs(IgstrelAmmo.ORDER) do
        fillMenu:addOption(T(IgstrelAmmo.getNameKey(ammoType)), playerObj, IgstrelClient.onDebugFillMag,
            magId, ammoType)
    end
end

local function onFillInventoryObjectContextMenu(playerNum, context, items)
    local playerObj = getSpecificPlayer(playerNum)
    if not playerObj then
        return
    end
    local actualItems = items
    if ISInventoryPane and type(ISInventoryPane.getActualItems) == "function" then
        local ok, value = pcall(function()
            return ISInventoryPane.getActualItems(items)
        end)
        if ok and value then
            actualItems = value
        end
    end

    local weapon = nil
    local mag = nil
    local stationItem = nil
    for _, item in ipairs(actualItems or {}) do
        if not weapon and IgstrelState.isWeapon(item) then
            weapon = item
        end
        if not mag and IgstrelMagazines.isMagazine(item) then
            mag = item
        end
        if not stationItem and item and type(item.getFullType) == "function" then
            local ok, fullType = pcall(function()
                return item:getFullType()
            end)
            if ok and fullType == IgstrelConfig.STATION_ITEM_TYPE then
                stationItem = item
            end
        end
    end

    if weapon then
        addMagazineMenu(playerObj, context, weapon)
    end
    if mag then
        addMagazineItemMenu(playerObj, context, mag)
    end
    if stationItem then
        context:addOption(T("IGUI_Igstrel_Context_PlaceStation"), playerObj,
            IgstrelClient.onPlaceStation, stationItem:getID())
    end
end

local function onFillWorldObjectContextMenu(playerNum, context, worldobjects, test)
    if test then
        return
    end
    local playerObj = getSpecificPlayer(playerNum)
    if not playerObj then
        return
    end
    local seen = {}
    for _, obj in ipairs(worldobjects or {}) do
        if IgstrelStation.isStationObject(obj) then
            local square = nil
            if type(obj.getSquare) == "function" then
                local ok, value = pcall(function()
                    return obj:getSquare()
                end)
                if ok then
                    square = value
                end
            end
            if square then
                local x = square:getX()
                local y = square:getY()
                local z = square:getZ()
                local key = tostring(x) .. ":" .. tostring(y) .. ":" .. tostring(z)
                if not seen[key] then
                    seen[key] = true
                    context:addOption(T("IGUI_Igstrel_Station_Open"), playerObj,
                        IgstrelClient.onOpenStation, x, y, z)
                end
            end
        end
    end
end

Events.OnFillWorldObjectContextMenu.Add(onFillWorldObjectContextMenu)

local function installMenuWrappers()
    if IgstrelClient.menuWrappersInstalled then
        return
    end
    IgstrelClient.menuWrappersInstalled = true

    if ISInventoryPaneContextMenu and type(ISInventoryPaneContextMenu.doReloadMenuForWeapon) == "function" then
        local vanillaReloadMenu = ISInventoryPaneContextMenu.doReloadMenuForWeapon
        ISInventoryPaneContextMenu.doReloadMenuForWeapon = function(playerObj, weapon, context)
            if IgstrelState.isWeapon(weapon) then
                return
            end
            return vanillaReloadMenu(playerObj, weapon, context)
        end
    end

    -- Our ammo items no longer map to a vanilla AmmoType item key, so vanilla
    -- "insert bullets into firearm" loops would try to match/remove them by a
    -- non-existent item. Reloading is handled by our own menu/actions.
    if ISInventoryPaneContextMenu and type(ISInventoryPaneContextMenu.doReloadMenuForBullets) == "function" then
        local vanillaBulletMenu = ISInventoryPaneContextMenu.doReloadMenuForBullets
        ISInventoryPaneContextMenu.doReloadMenuForBullets = function(playerObj, bullet, context)
            if bullet and type(bullet.getFullType) == "function" then
                local ok, fullType = pcall(function()
                    return bullet:getFullType()
                end)
                if ok and IgstrelAmmo.isAmmoItem(fullType) then
                    return
                end
            end
            return vanillaBulletMenu(playerObj, bullet, context)
        end
    end

    if ISFirearmRadialMenu and type(ISFirearmRadialMenu.fillMenu) == "function" then
        local vanillaFillMenu = ISFirearmRadialMenu.fillMenu
        ISFirearmRadialMenu.fillMenu = function(self)
            local weapon = nil
            if type(self.getWeapon) == "function" then
                local ok, value = pcall(function()
                    return self:getWeapon()
                end)
                if ok then
                    weapon = value
                end
            end
            if IgstrelState.isWeapon(weapon) then
                local menu = getPlayerRadialMenu(self.playerNum)
                if menu then
                    menu:clear()
                end
                return
            end
            return vanillaFillMenu(self)
        end
    end
end

local function requestSyncForInventory(playerObj)
    if not playerObj then
        return
    end
    local weapons = {}
    forEachInventoryItem(playerObj:getInventory(), function(item)
        if IgstrelState.isWeapon(item) then
            table.insert(weapons, item)
        end
    end)
    if #weapons == 0 then
        IgstrelClient.onSync(playerObj, nil)
        return
    end
    for _, weapon in ipairs(weapons) do
        IgstrelClient.onSync(playerObj, weapon:getID())
    end
end

IgstrelClient.requestSyncForInventory = requestSyncForInventory

local function onGameStart()
    installTooltipHook()
    installMenuWrappers()
    local player = getPlayer()
    if player then
        requestSyncForInventory(player)
    end
end

Events.OnFillInventoryObjectContextMenu.Add(onFillInventoryObjectContextMenu)
Events.OnGameStart.Add(onGameStart)

require "Igstrel/IgstrelModsUI"
require "Igstrel/IgstrelStationUI"

-- Install hooks early if the UI modules are already available at load time.
installTooltipHook()
installMenuWrappers()

IgstrelHooks.install()

log("client lua-load ok mod=" .. tostring(IgstrelConfig.MOD_ID)
    .. " version=" .. tostring(IgstrelConfig.VERSION)
    .. " isClient=" .. tostring(isClient())
    .. " isServer=" .. tostring(isServer()))

return IgstrelClient
