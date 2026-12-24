-- Nizshiy: Igstrel - mods window (Mod-2).
-- ISCollapsableWindow + ISScrollingListBox + ISButton (patterns verified in Mod-0).
-- Shows the mod tree, availability/reasons for the selected mode, preview of
-- C change and battery effects, and install/remove buttons.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelInstall"
require "Igstrel/IgstrelActions"

require "ISUI/ISCollapsableWindow"
require "ISUI/ISScrollingListBox"
require "ISUI/ISButton"

IgstrelModsUI = IgstrelModsUI or {}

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

local function reasonText(reason)
    local key = "IGUI_Igstrel_Reason_" .. tostring(reason or "unknown")
    local text = getText(key)
    if text == key then
        return T("IGUI_Igstrel_Reason_unknown")
    end
    return text
end

local IgstrelModsWindow = ISCollapsableWindow:derive("IgstrelModsWindow")
IgstrelModsUI.Window = IgstrelModsWindow
IgstrelModsUI.activeWindow = nil

local MODE_LABEL_KEYS = {
    field = "IGUI_Igstrel_UI_Mode_field",
    station = "IGUI_Igstrel_UI_Mode_station",
    electrical = "IGUI_Igstrel_UI_Mode_electrical",
}

function IgstrelModsWindow:createChildren()
    ISCollapsableWindow.createChildren(self)

    local top = 32
    local margin = 10
    local innerWidth = self.width - margin * 2

    self.fieldBtn = ISButton:new(margin, top, 150, 24, T(MODE_LABEL_KEYS.field), self, IgstrelModsWindow.onModeField)
    self.fieldBtn:initialise()
    self.fieldBtn:instantiate()
    self:addChild(self.fieldBtn)

    self.stationBtn = ISButton:new(margin + 158, top, 170, 24, T(MODE_LABEL_KEYS.station), self, IgstrelModsWindow.onModeStation)
    self.stationBtn:initialise()
    self.stationBtn:instantiate()
    self:addChild(self.stationBtn)

    self.elecBtn = ISButton:new(margin + 336, top, 170, 24, T(MODE_LABEL_KEYS.electrical), self, IgstrelModsWindow.onModeElectrical)
    self.elecBtn:initialise()
    self.elecBtn:instantiate()
    self:addChild(self.elecBtn)

    local modsHeight = 230
    self.modsList = ISScrollingListBox:new(margin, top + 32, innerWidth, modsHeight)
    self.modsList:initialise()
    self.modsList:instantiate()
    self.modsList:setFont(UIFont.Small, 2)
    self.modsList.drawBorder = true
    self.modsList:setOnMouseDownFunction(self, IgstrelModsWindow.onSelectMod)
    self:addChild(self.modsList)

    local previewY = top + 32 + modsHeight + 8
    local buttonsHeight = 34
    local previewHeight = math.max(80, self.height - previewY - buttonsHeight - 6)
    self.previewList = ISScrollingListBox:new(margin, previewY, innerWidth, previewHeight)
    self.previewList:initialise()
    self.previewList:instantiate()
    self.previewList:setFont(UIFont.Small, 2)
    self.previewList.drawBorder = true
    self.previewList.selectionColor = { r = 0, g = 0, b = 0, a = 0 }
    self:addChild(self.previewList)

    local buttonY = self.height - buttonsHeight + 4
    self.installBtn = ISButton:new(margin, buttonY, 140, 24, T("IGUI_Igstrel_UI_Install"), self, IgstrelModsWindow.onInstall)
    self.installBtn:initialise()
    self.installBtn:instantiate()
    self:addChild(self.installBtn)

    self.removeBtn = ISButton:new(margin + 148, buttonY, 120, 24, T("IGUI_Igstrel_UI_Remove"), self, IgstrelModsWindow.onRemove)
    self.removeBtn:initialise()
    self.removeBtn:instantiate()
    self:addChild(self.removeBtn)

    self.refreshBtn = ISButton:new(margin + 276, buttonY, 110, 24, T("IGUI_Igstrel_UI_Refresh"), self, IgstrelModsWindow.onRefresh)
    self.refreshBtn:initialise()
    self.refreshBtn:instantiate()
    self:addChild(self.refreshBtn)

    self.closeBtn = ISButton:new(self.width - margin - 100, buttonY, 100, 24, T("IGUI_Igstrel_UI_Close"), self, IgstrelModsWindow.onCloseButton)
    self.closeBtn:initialise()
    self.closeBtn:instantiate()
    self:addChild(self.closeBtn)
end

function IgstrelModsWindow:updateModeButtons()
    local buttons = {
        { mode = "field", btn = self.fieldBtn },
        { mode = "station", btn = self.stationBtn },
        { mode = "electrical", btn = self.elecBtn },
    }
    if self.stationBtn then
        self.stationBtn.enable = self.station ~= nil or IgstrelInstall.isStationModeAvailable(self.player)
    end
    if self.elecBtn then
        self.elecBtn.enable = IgstrelInstall.isElectricalAvailable(self.player)
    end
    if self.mode == "station" and self.stationBtn and not self.stationBtn.enable then
        self.mode = "field"
    end
    if self.mode == "electrical" and self.elecBtn and not self.elecBtn.enable then
        self.mode = "field"
    end
    for _, entry in ipairs(buttons) do
        if entry.btn then
            local label = T(MODE_LABEL_KEYS[entry.mode])
            if self.mode == entry.mode then
                label = "> " .. label
            end
            entry.btn:setTitle(label)
        end
    end
end

function IgstrelModsWindow:refresh()
    local player = self.player
    local weapon = IgstrelClient and type(IgstrelClient.findInventoryItem) == "function"
        and IgstrelClient.findInventoryItem(player, self.weaponId) or nil
    self.weapon = weapon

    if self.modsList then
        self.modsList:clear()
        self.modsList:setScrollHeight(0)
    end
    if not weapon or not IgstrelState.isWeapon(weapon) then
        self.selectedModId = nil
        self:updateModeButtons()
        self:refreshPreview()
        return
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        self.selectedModId = nil
        self:updateModeButtons()
        self:refreshPreview()
        return
    end

    local selectedId = self.selectedModId
    local selectedIndex = 0

    for _, mod in ipairs(IgstrelMods.list()) do
        local installed = type(state.mods) == "table" and state.mods[mod.id] == true
        local statusText = nil
        local r, g, b = 1, 1, 1
        if installed then
            statusText = T("IGUI_Igstrel_UI_StatusInstalled")
            r, g, b = 0.55, 1.0, 0.55
        else
            local ok, reason = IgstrelInstall.canInstall(weapon, mod.id, self.mode, player, self.station ~= nil)
            if ok then
                statusText = T("IGUI_Igstrel_UI_StatusAvailable")
            else
                statusText = T("IGUI_Igstrel_UI_StatusBlocked") .. ": " .. reasonText(reason)
                r, g, b = 0.85, 0.62, 0.5
            end
        end
        local text = tostring(T(mod.nameKey)) .. " — " .. tostring(T(mod.branchKey)) .. " — " .. statusText
        local index = self.modsList.count + 1
        self.modsList:addItem(text, mod.id)
        self.modsList:setItemTextColorRGBA(index, r, g, b, 1)
        if mod.id == selectedId then
            selectedIndex = index
        end
    end

    if selectedIndex == 0 and self.modsList.count > 0 then
        selectedIndex = 1
    end
    if selectedIndex > 0 then
        self.modsList.selected = selectedIndex
        local item = self.modsList.items[selectedIndex]
        self.selectedModId = item and item.item or nil
    else
        self.selectedModId = nil
    end

    self:updateModeButtons()
    self:refreshPreview()
end

function IgstrelModsWindow:refreshPreview()
    local list = self.previewList
    if not list then
        return
    end
    list:clear()
    list:setScrollHeight(0)
    list.selected = -1

    local function addLine(text, r, g, b)
        local index = list.count + 1
        list:addItem(tostring(text))
        if r then
            list:setItemTextColorRGBA(index, r, g, b, 1)
        end
    end

    local weapon = self.weapon
    local player = self.player
    if not weapon or not IgstrelState.isWeapon(weapon) then
        addLine(T("IGUI_Igstrel_UI_NoWeapon"), 1, 0.6, 0.6)
        if self.installBtn then self.installBtn.enable = false end
        if self.removeBtn then self.removeBtn.enable = false end
        return
    end
    local state = IgstrelState.normalize(weapon)
    if not state then
        addLine(T("IGUI_Igstrel_Reason_no_state"), 1, 0.6, 0.6)
        if self.installBtn then self.installBtn.enable = false end
        if self.removeBtn then self.removeBtn.enable = false end
        return
    end

    addLine(T("IGUI_Igstrel_UI_Mode") .. ": " .. T(MODE_LABEL_KEYS[self.mode] or MODE_LABEL_KEYS.field), 0.9, 0.9, 0.7)

    local cost = IgstrelEnergy.getShotCost(weapon)
    addLine(T("IGUI_Igstrel_Tip_ShotCost") .. ": " .. IgstrelConfig.formatUnits(cost) .. " " .. T("IGUI_Igstrel_Unit"))

    local sources = IgstrelEnergy.getSources(weapon)
    local totalCharge, totalCapacity = 0, 0
    for _, source in ipairs(sources) do
        totalCharge = totalCharge + source.charge
        totalCapacity = totalCapacity + source.capacity
    end
    addLine(T("IGUI_Igstrel_Tip_TotalEnergy") .. ": "
        .. IgstrelConfig.formatUnits(totalCharge) .. " / " .. IgstrelConfig.formatUnits(totalCapacity)
        .. " " .. T("IGUI_Igstrel_Unit") .. " (" .. tostring(#sources) .. ")")

    local modId = self.selectedModId
    local mod = modId and IgstrelMods.LIST[modId] or nil
    if not mod then
        addLine(T("IGUI_Igstrel_UI_SelectMod"), 0.8, 0.8, 0.8)
        if self.installBtn then self.installBtn.enable = false end
        if self.removeBtn then self.removeBtn.enable = false end
        return
    end
    local installed = type(state.mods) == "table" and state.mods[modId] == true

    addLine("")
    addLine(T(mod.nameKey) .. " (" .. T(mod.branchKey) .. ")", 1, 0.9, 0.6)
    addLine(T(mod.descriptionKey or mod.nameKey), 0.85, 0.85, 0.85)

    local requirementParts = {}
    for _, reqId in ipairs(mod.requiresAll or {}) do
        local req = IgstrelMods.LIST[reqId]
        local name = req and T(req.nameKey) or tostring(reqId)
        local has = type(state.mods) == "table" and state.mods[reqId] == true
        table.insert(requirementParts, name .. (has and " [+]" or " [-]"))
    end
    if type(mod.requiresAny) == "table" and #mod.requiresAny > 0 then
        local anyParts = {}
        for _, reqId in ipairs(mod.requiresAny) do
            local req = IgstrelMods.LIST[reqId]
            local name = req and T(req.nameKey) or tostring(reqId)
            local has = type(state.mods) == "table" and state.mods[reqId] == true
            table.insert(anyParts, name .. (has and " [+]" or " [-]"))
        end
        table.insert(requirementParts, table.concat(anyParts, " | "))
    end
    if #requirementParts > 0 then
        addLine(T("IGUI_Igstrel_UI_Requires") .. ": " .. table.concat(requirementParts, "; "))
    else
        addLine(T("IGUI_Igstrel_UI_Requires") .. ": " .. T("IGUI_Igstrel_UI_None"), 0.7, 0.7, 0.7)
    end

    local conflictParts = {}
    for _, conflictId in ipairs(mod.conflicts or {}) do
        local conflict = IgstrelMods.LIST[conflictId]
        table.insert(conflictParts, conflict and T(conflict.nameKey) or tostring(conflictId))
    end
    if mod.exclusiveGroup then
        table.insert(conflictParts, T("IGUI_Igstrel_UI_ExclusiveGroup") .. ": " .. tostring(mod.exclusiveGroup))
    end
    if #conflictParts > 0 then
        addLine(T("IGUI_Igstrel_UI_Conflicts") .. ": " .. table.concat(conflictParts, "; "), 0.85, 0.75, 0.65)
    end

    local modsPreview = {}
    for installedId, flag in pairs(state.mods or {}) do
        modsPreview[installedId] = flag
    end
    if installed then
        modsPreview[modId] = nil
    else
        modsPreview[modId] = true
    end
    local newCost = IgstrelEnergy.getShotCostWithMods(state, modsPreview)
    local effectParts = {}
    if newCost ~= cost then
        effectParts = {
            T("IGUI_Igstrel_Tip_ShotCost") .. ": "
                .. IgstrelConfig.formatUnits(cost) .. " -> " .. IgstrelConfig.formatUnits(newCost)
        }
    end
    if mod.caliberId then
        local oldCaliber = IgstrelCalibers.get(state.caliberId)
        local newCaliberId = mod.caliberId
        if installed then
            local body = IgstrelBodies.get(state.bodyId)
            newCaliberId = (body and body.calibers and body.calibers[1]) or "RifleA"
        end
        local newCaliber = IgstrelCalibers.get(newCaliberId)
        table.insert(effectParts, T("IGUI_Igstrel_Tip_Caliber") .. ": "
            .. T(oldCaliber and oldCaliber.nameKey or tostring(state.caliberId))
            .. " -> "
            .. T(newCaliber and newCaliber.nameKey or tostring(newCaliberId)))
    end
    if mod.batterySlot then
        table.insert(effectParts, T("IGUI_Igstrel_UI_EffectBatterySlot"))
    end
    if mod.allowBatterySwapInCombat then
        table.insert(effectParts, T("IGUI_Igstrel_UI_EffectCombatSwap"))
    end
    if mod.hotSwap then
        table.insert(effectParts, T("IGUI_Igstrel_UI_EffectHotSwap"))
    else
        table.insert(effectParts, T("IGUI_Igstrel_UI_EffectStationOnly"))
    end
    if mod.fieldTool == "screwdriver" then
        table.insert(effectParts, T("IGUI_Igstrel_UI_EffectScrewdriver"))
    end
    if #effectParts > 0 then
        addLine(T("IGUI_Igstrel_UI_Effect") .. ": " .. table.concat(effectParts, "; "), 0.8, 0.9, 1)
    end

    local compatible, compatReason = IgstrelInstall.isModCompatible(weapon, mod)
    if not compatible then
        addLine(reasonText(compatReason), 1, 0.55, 0.55)
    end

    local allowStation = self.station ~= nil
    local canInstallOk, installReason = IgstrelInstall.canInstall(weapon, modId, self.mode, player, allowStation)
    local canRemoveOk, removeReason = IgstrelInstall.canRemove(weapon, modId, self.mode, player, allowStation)
    if installed then
        if canRemoveOk then
            addLine(T("IGUI_Igstrel_UI_StatusInstalled"), 0.55, 1, 0.55)
        else
            addLine(T("IGUI_Igstrel_UI_StatusInstalled") .. ": " .. reasonText(removeReason), 0.85, 0.65, 0.5)
        end
    else
        if canInstallOk then
            addLine(T("IGUI_Igstrel_UI_StatusAvailable"), 0.55, 1, 0.55)
        else
            addLine(reasonText(installReason), 1, 0.6, 0.5)
        end
    end

    if self.installBtn then
        self.installBtn.enable = (not installed) and canInstallOk == true
    end
    if self.removeBtn then
        self.removeBtn.enable = installed and canRemoveOk == true
    end
end

function IgstrelModsWindow:setMode(mode)
    self.mode = mode
    self:refresh()
end

function IgstrelModsWindow:onModeField()
    self:setMode("field")
end

function IgstrelModsWindow:onModeStation()
    self:setMode("station")
end

function IgstrelModsWindow:onModeElectrical()
    self:setMode("electrical")
end

function IgstrelModsWindow:onSelectMod(modId)
    self.selectedModId = modId
    self:refreshPreview()
end

function IgstrelModsWindow:doAction(command)
    local weapon = self.weapon
    local modId = self.selectedModId
    if not weapon or not modId then
        return
    end
    local player = self.player
    if self.mode == "field" then
        ISTimedActionQueue.add(ISIgstrelModAction:new(player, weapon, command, modId, self.mode))
    elseif self.station ~= nil and self.mode == "station" then
        IgstrelClient.sendCommand(player, "stationModAction", {
            weaponId = self.weaponId,
            modId = modId,
            action = (command == "installMod") and "install" or "remove",
            x = self.station.x,
            y = self.station.y,
            z = self.station.z,
        })
        self:refresh()
    else
        IgstrelClient.sendCommand(player, command, {
            weaponId = self.weaponId,
            modId = modId,
            mode = self.mode,
        })
        self:refresh()
    end
end

function IgstrelModsWindow:onInstall()
    self:doAction("installMod")
end

function IgstrelModsWindow:onRemove()
    self:doAction("removeMod")
end

function IgstrelModsWindow:onRefresh()
    self:refresh()
end

function IgstrelModsWindow:onCloseButton()
    self:close()
end

function IgstrelModsWindow:close()
    if IgstrelModsUI.activeWindow == self then
        IgstrelModsUI.activeWindow = nil
    end
    self:setVisible(false)
    self:removeFromUIManager()
end

function IgstrelModsWindow:new(x, y, width, height, player, weapon, station)
    local o = ISCollapsableWindow:new(x, y, width, height)
    setmetatable(o, self)
    self.__index = self
    o.title = T("IGUI_Igstrel_UI_Title")
    o.resizable = false
    o.player = player
    o.weaponId = weapon:getID()
    o.weapon = weapon
    o.station = station
    o.backgroundColor = { r = 0.0, g = 0.0, b = 0.0, a = 0.88 }
    o.selectedModId = IgstrelMods.ORDER[1]
    if station ~= nil or IgstrelInstall.isStationModeAvailable(player) then
        o.mode = "station"
    elseif IgstrelInstall.isElectricalAvailable(player) then
        o.mode = "electrical"
    else
        o.mode = "field"
    end
    return o
end

function IgstrelModsUI.open(playerObj, weapon, station)
    if not playerObj or not weapon or not IgstrelState.isWeapon(weapon) then
        return nil
    end
    if IgstrelModsUI.activeWindow then
        IgstrelModsUI.activeWindow:close()
        IgstrelModsUI.activeWindow = nil
    end

    local screenWidth = getCore():getScreenWidth()
    local screenHeight = getCore():getScreenHeight()
    local width = 680
    local height = 560
    if screenWidth < width + 20 then
        width = math.max(420, screenWidth - 20)
    end
    if screenHeight < height + 20 then
        height = math.max(380, screenHeight - 20)
    end
    local x = math.max(0, (screenWidth - width) / 2)
    local y = math.max(0, (screenHeight - height) / 2)

    local window = IgstrelModsWindow:new(x, y, width, height, playerObj, weapon, station)
    window:initialise()
    window:addToUIManager()
    window:refresh()
    IgstrelModsUI.activeWindow = window
    if IgstrelConfig.DEBUG then
        IgstrelConfig.log("mods window open weapon=" .. tostring(weapon:getFullType())
            .. " mode=" .. tostring(window.mode) .. " width=" .. tostring(width) .. " height=" .. tostring(height))
    end
    return window
end

function IgstrelModsUI.onStateUpdated()
    local window = IgstrelModsUI.activeWindow
    if window and type(window.refresh) == "function" then
        window:refresh()
    end
end

return IgstrelModsUI
