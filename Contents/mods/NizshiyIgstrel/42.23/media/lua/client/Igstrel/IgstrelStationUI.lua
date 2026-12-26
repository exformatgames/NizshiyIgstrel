-- Nizshiy: Igstrel - station window (Mod-4).
-- ISCollapsableWindow + ISScrollingListBox + ISButton (same patterns as IgstrelModsUI).
-- Tabs: Charging (built-in batteries and physical batteries), Magazines
-- (station loading with station-created rounds), Repair (condition repair for
-- System credits), Modifications (mods/body swap), Trade (buy/sell for internal
-- System credits).

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelMagazines"
require "Igstrel/IgstrelAmmo"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelInstall"
require "Igstrel/IgstrelEconomy"
require "Igstrel/IgstrelStation"

require "ISUI/ISCollapsableWindow"
require "ISUI/ISScrollingListBox"
require "ISUI/ISButton"

IgstrelStationUI = IgstrelStationUI or {}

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

local function formatCredits(value)
    return tostring(math.floor(tonumber(value) or 0))
end

local function formatEnergy(charge, capacity)
    return IgstrelConfig.formatUnits(charge) .. " / " .. IgstrelConfig.formatUnits(capacity)
        .. " " .. T("IGUI_Igstrel_Unit")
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

local function itemDisplayName(itemType)
    local name = nil
    if instanceItem ~= nil then
        local ok, item = pcall(function()
            return instanceItem(itemType)
        end)
        if ok and item then
            local okName, value = pcall(function()
                return item:getName()
            end)
            if okName and value then
                name = value
            end
        end
    end
    if name and name ~= "" then
        return name
    end
    return T(itemType)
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

local TAB_KEYS = {
    charge = "IGUI_Igstrel_Station_Tab_Charge",
    mags = "IGUI_Igstrel_Station_Tab_Mags",
    repair = "IGUI_Igstrel_Station_Tab_Repair",
    mods = "IGUI_Igstrel_Station_Tab_Mods",
    trade = "IGUI_Igstrel_Station_Tab_Trade",
}

local IgstrelStationWindow = ISCollapsableWindow:derive("IgstrelStationWindow")
IgstrelStationUI.Window = IgstrelStationWindow
IgstrelStationUI.activeWindow = nil

function IgstrelStationWindow:createChildren()
    ISCollapsableWindow.createChildren(self)

    local top = 32
    local margin = 10
    local innerWidth = self.width - margin * 2

    self.tabButtons = {}
    local tabs = { "charge", "mags", "repair", "mods", "trade" }
    local tabWidth = 112
    for index, tab in ipairs(tabs) do
        local x = margin + (index - 1) * (tabWidth + 6)
        local button = ISButton:new(x, top, tabWidth, 24, T(TAB_KEYS[tab]), self, IgstrelStationWindow.onTab)
        button:initialise()
        button:instantiate()
        button.tabName = tab
        self:addChild(button)
        self.tabButtons[tab] = button
    end

    local listHeight = 250
    self.actionList = ISScrollingListBox:new(margin, top + 32, innerWidth, listHeight)
    self.actionList:initialise()
    self.actionList:instantiate()
    self.actionList:setFont(UIFont.Small, 2)
    self.actionList.drawBorder = true
    self.actionList:setOnMouseDownFunction(self, IgstrelStationWindow.onSelectAction)
    self:addChild(self.actionList)

    local previewY = top + 32 + listHeight + 8
    local buttonsHeight = 34
    local previewHeight = math.max(70, self.height - previewY - buttonsHeight - 6)
    self.previewList = ISScrollingListBox:new(margin, previewY, innerWidth, previewHeight)
    self.previewList:initialise()
    self.previewList:instantiate()
    self.previewList:setFont(UIFont.Small, 2)
    self.previewList.drawBorder = true
    self.previewList.selectionColor = { r = 0, g = 0, b = 0, a = 0 }
    self:addChild(self.previewList)

    local buttonY = self.height - buttonsHeight + 4
    self.executeBtn = ISButton:new(margin, buttonY, 160, 24, T("IGUI_Igstrel_Station_Execute"), self, IgstrelStationWindow.onExecute)
    self.executeBtn:initialise()
    self.executeBtn:instantiate()
    self:addChild(self.executeBtn)

    self.refreshBtn = ISButton:new(margin + 168, buttonY, 110, 24, T("IGUI_Igstrel_Station_Refresh"), self, IgstrelStationWindow.onRefresh)
    self.refreshBtn:initialise()
    self.refreshBtn:instantiate()
    self:addChild(self.refreshBtn)

    self.closeBtn = ISButton:new(self.width - margin - 100, buttonY, 100, 24, T("IGUI_Igstrel_Station_Close"), self, IgstrelStationWindow.onCloseButton)
    self.closeBtn:initialise()
    self.closeBtn:instantiate()
    self:addChild(self.closeBtn)
end

function IgstrelStationWindow:updateTabs()
    for tab, button in pairs(self.tabButtons) do
        local label = T(TAB_KEYS[tab])
        if self.tab == tab then
            label = "> " .. label
        end
        button:setTitle(label)
    end
end

local function makeActionRow(label, action, previewLines, enabled)
    return {
        label = label,
        action = action,
        preview = previewLines,
        enabled = enabled ~= false,
    }
end

function IgstrelStationWindow:buildChargeRows(player)
    local rows = {}
    forEachInventoryItem(player:getInventory(), function(item)
        if IgstrelState.isWeapon(item) then
            local state = IgstrelState.normalize(item)
            local battery = state and state.builtInBattery or nil
            if battery then
                local charge = tonumber(battery.charge) or 0
                local capacity = tonumber(battery.capacity) or 0
                local missing = math.max(0, capacity - charge)
                local cost = IgstrelEconomy.getEnergyChargeCost(missing)
                local name = item:getName()
                if missing <= 0 then
                    table.insert(rows, makeActionRow(
                        T("IGUI_Igstrel_Station_ChargeWeapon") .. ": " .. tostring(name)
                            .. " (" .. formatEnergy(charge, capacity) .. ") — " .. T("IGUI_Igstrel_Reason_already_full"),
                        nil, { T("IGUI_Igstrel_Reason_already_full") }, false))
                else
                    table.insert(rows, makeActionRow(
                        T("IGUI_Igstrel_Station_ChargeWeapon") .. ": " .. tostring(name)
                            .. " (" .. formatEnergy(charge, capacity) .. ") — " .. formatCredits(cost) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                        { type = "stationChargeBuiltin", weaponId = item:getID(), price = cost },
                        {
                            T("IGUI_Igstrel_Station_ChargeWeapon") .. ": " .. tostring(name),
                            T("IGUI_Igstrel_Tip_BuiltinBattery") .. ": " .. formatEnergy(charge, capacity),
                            T("IGUI_Igstrel_Station_Price") .. ": " .. formatCredits(cost) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                            T("IGUI_Igstrel_Tip_Charge") .. ": " .. IgstrelConfig.formatUnits(missing) .. " " .. T("IGUI_Igstrel_Unit"),
                        }))
                end
            end
        elseif IgstrelInstall.isBatteryItem(item) then
            local data = IgstrelInstall.normalizeBattery(item)
            if data then
                local charge = tonumber(data.charge) or 0
                local capacity = tonumber(data.capacity) or 0
                local missing = math.max(0, capacity - charge)
                local cost = IgstrelEconomy.getEnergyChargeCost(missing)
                local name = item:getName()
                if missing <= 0 then
                    table.insert(rows, makeActionRow(
                        T("IGUI_Igstrel_Station_ChargeBattery") .. ": " .. tostring(name)
                            .. " (" .. formatEnergy(charge, capacity) .. ") — " .. T("IGUI_Igstrel_Reason_already_full"),
                        nil, { T("IGUI_Igstrel_Reason_already_full") }, false))
                else
                    table.insert(rows, makeActionRow(
                        T("IGUI_Igstrel_Station_ChargeBattery") .. ": " .. tostring(name)
                            .. " (" .. formatEnergy(charge, capacity) .. ") — " .. formatCredits(cost) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                        { type = "stationChargeBattery", batteryId = item:getID(), price = cost },
                        {
                            T("IGUI_Igstrel_Station_ChargeBattery") .. ": " .. tostring(name),
                            T("IGUI_Igstrel_Tip_Charge") .. ": " .. formatEnergy(charge, capacity),
                            T("IGUI_Igstrel_Station_Price") .. ": " .. formatCredits(cost) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                        }))
                end
            end
        end
    end)
    return rows
end

function IgstrelStationWindow:buildMagRows(player)
    local rows = {}
    forEachInventoryItem(player:getInventory(), function(item)
        if IgstrelMagazines.isMagazine(item) then
            local data = IgstrelMagazines.peek(item)
            if data then
                local types = {}
                if data.ammo > 0 and data.ammoType then
                    types = { data.ammoType }
                else
                    types = IgstrelAmmo.ORDER
                end
                local name = item:getName()
                for _, ammoType in ipairs(types) do
                    local plan = IgstrelStation.planMagazineLoad(player, item, ammoType)
                    if plan then
                        local typeName = T(IgstrelAmmo.getNameKey(ammoType))
                        local label = T("IGUI_Igstrel_Station_MagLoad") .. ": " .. tostring(name)
                            .. " [" .. typeName .. "] — "
                            .. T("IGUI_Igstrel_Station_FromInventory") .. ": " .. tostring(plan.fromInventory)
                            .. ", " .. T("IGUI_Igstrel_Station_Created") .. ": " .. tostring(plan.created)
                            .. " — " .. formatCredits(plan.cost) .. " " .. T("IGUI_Igstrel_Station_CreditsShort")
                        table.insert(rows, makeActionRow(label,
                            { type = "stationLoadMag", magId = item:getID(), ammoType = ammoType, price = plan.cost },
                            {
                                T("IGUI_Igstrel_Station_MagLoad") .. ": " .. tostring(name) .. " (" .. tostring(data.ammo) .. "/" .. tostring(data.capacity) .. ")",
                                T("IGUI_Igstrel_Tip_AmmoType") .. ": " .. typeName,
                                T("IGUI_Igstrel_Station_FromInventory") .. ": " .. tostring(plan.fromInventory)
                                    .. " × " .. formatCredits(IgstrelEconomy.PRICE_PER_ROUND_INVENTORY) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                                T("IGUI_Igstrel_Station_Created") .. ": " .. tostring(plan.created)
                                    .. " × " .. formatCredits(IgstrelEconomy.PRICE_PER_ROUND_STATION) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                                T("IGUI_Igstrel_Station_Price") .. ": " .. formatCredits(plan.cost) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                            }))
                    end
                end
            end
        end
    end)
    return rows
end

local function weaponConditionText(item)
    local current, maximum = 0, 0
    if type(item.getCondition) == "function" then
        local ok, value = pcall(function()
            return item:getCondition()
        end)
        if ok then
            current = math.floor(tonumber(value) or 0)
        end
    end
    if type(item.getConditionMax) == "function" then
        local ok, value = pcall(function()
            return item:getConditionMax()
        end)
        if ok then
            maximum = math.floor(tonumber(value) or 0)
        end
    end
    return current, maximum
end

function IgstrelStationWindow:buildRepairRows(player)
    local rows = {}
    local conditions = IgstrelStation.getRepairConditions(player)
    local conditionParts = {}
    for _, condition in ipairs(conditions) do
        table.insert(conditionParts,
            T(condition.nameKey) .. (condition.present and " [+]" or " [-]"))
    end
    local conditionsText = table.concat(conditionParts, ", ")
    forEachInventoryItem(player:getInventory(), function(item)
        if IgstrelState.isWeapon(item) then
            local current, maximum = weaponConditionText(item)
            local ok, reason, cost, missing = IgstrelStation.canRepair(item, player)
            local name = item:getName()
            if ok then
                table.insert(rows, makeActionRow(
                    T("IGUI_Igstrel_Station_Repair") .. ": " .. tostring(name)
                        .. " (" .. tostring(current) .. "/" .. tostring(maximum) .. ") — "
                        .. formatCredits(cost) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                    { type = "stationRepair", weaponId = item:getID(), price = cost },
                    {
                        T("IGUI_Igstrel_Station_Repair") .. ": " .. tostring(name),
                        T("IGUI_Igstrel_Repair_Condition") .. ": " .. tostring(current) .. "/" .. tostring(maximum)
                            .. " -> " .. tostring(maximum) .. "/" .. tostring(maximum)
                            .. " (+" .. tostring(missing) .. ")",
                        T("IGUI_Igstrel_Station_Price") .. ": " .. formatCredits(cost) .. " "
                            .. T("IGUI_Igstrel_Station_CreditsShort")
                            .. " (" .. tostring(missing) .. " x "
                            .. formatCredits(IgstrelEconomy.PRICE_PER_CONDITION) .. " x "
                            .. tostring(IgstrelEconomy.getTrust(player)) .. ")",
                        T("IGUI_Igstrel_Repair_Alternatives") .. ": " .. conditionsText,
                    }))
            elseif reason == "already_full" then
                table.insert(rows, makeActionRow(
                    T("IGUI_Igstrel_Station_Repair") .. ": " .. tostring(name)
                        .. " (" .. tostring(current) .. "/" .. tostring(maximum) .. ") — "
                        .. T("IGUI_Igstrel_Reason_already_full"),
                    nil, { T("IGUI_Igstrel_Reason_already_full") }, false))
            end
        end
    end)
    return rows
end

function IgstrelStationWindow:buildModRows(player)
    local rows = {}
    local bodyItems = {}
    forEachInventoryItem(player:getInventory(), function(item)
        if IgstrelInstall.getBodyIdFromItem(item) then
            table.insert(bodyItems, item)
        end
    end)
    forEachInventoryItem(player:getInventory(), function(item)
        if IgstrelState.isWeapon(item) then
            local state = IgstrelState.normalize(item)
            local name = item:getName()
            table.insert(rows, makeActionRow(
                T("IGUI_Igstrel_Station_ModsOpen") .. ": " .. tostring(name),
                { type = "openMods", weaponId = item:getID(), price = 0 },
                {
                    T("IGUI_Igstrel_Station_ModsOpen") .. ": " .. tostring(name),
                    T("IGUI_Igstrel_UI_Mode") .. ": " .. T("IGUI_Igstrel_UI_Mode_station"),
                    T("IGUI_Igstrel_Station_Price") .. ": " .. T("IGUI_Igstrel_Station_Free"),
                }))
            for _, bodyItem in ipairs(bodyItems) do
                local bodyId = IgstrelInstall.getBodyIdFromItem(bodyItem)
                local ok, reason = IgstrelInstall.canSwapBody(item, bodyId, "station", player, true)
                local price = IgstrelEconomy.BODY_SWAP_PRICE
                if ok then
                    table.insert(rows, makeActionRow(
                        T("IGUI_Igstrel_Context_SwapBody") .. ": " .. tostring(name) .. " -> " .. tostring(bodyItem:getName())
                            .. " — " .. formatCredits(price) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                        { type = "stationSwapBody", weaponId = item:getID(), bodyItemId = bodyItem:getID(), price = price },
                        {
                            T("IGUI_Igstrel_Context_SwapBody") .. ": " .. tostring(name) .. " -> " .. tostring(bodyItem:getName()),
                            T("IGUI_Igstrel_UI_Mode") .. ": " .. T("IGUI_Igstrel_UI_Mode_station"),
                            T("IGUI_Igstrel_Station_Price") .. ": " .. formatCredits(price) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                        }))
                end
            end
        end
    end)
    return rows
end

function IgstrelStationWindow:buildTradeRows(player)
    local rows = {}
    for _, entry in ipairs(IgstrelEconomy.CATALOG) do
        local name = itemDisplayName(entry.itemType)
        table.insert(rows, makeActionRow(
            T("IGUI_Igstrel_Station_Buy") .. ": " .. tostring(name) .. " — " .. formatCredits(entry.price) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
            { type = "stationBuy", itemType = entry.itemType, price = entry.price },
            {
                T("IGUI_Igstrel_Station_Buy") .. ": " .. tostring(name),
                T("IGUI_Igstrel_Station_Price") .. ": " .. formatCredits(entry.price) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
            }))
    end
    local seen = {}
    forEachInventoryItem(player:getInventory(), function(item)
        local fullType = itemFullType(item)
        if fullType and not seen[fullType] then
            local sellPrice = IgstrelEconomy.getSellPrice(fullType)
            if sellPrice and sellPrice > 0 then
                seen[fullType] = true
                local name = item:getName()
                table.insert(rows, makeActionRow(
                    T("IGUI_Igstrel_Station_Sell") .. ": " .. tostring(name) .. " — " .. formatCredits(sellPrice) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                    { type = "stationSell", itemId = item:getID(), price = 0, sellPrice = sellPrice },
                    {
                        T("IGUI_Igstrel_Station_Sell") .. ": " .. tostring(name),
                        T("IGUI_Igstrel_Station_Price") .. ": +" .. formatCredits(sellPrice) .. " " .. T("IGUI_Igstrel_Station_CreditsShort"),
                    }))
            end
        end
    end)
    return rows
end

function IgstrelStationWindow:refresh()
    local player = self.player
    local credits = tonumber(IgstrelClient and IgstrelClient.credits) or 0
    if self.actionList then
        self.actionList:clear()
        self.actionList:setScrollHeight(0)
    end
    self.rows = {}
    if not player then
        self:updateTabs()
        self:refreshPreview()
        return
    end
    local rows = nil
    if self.tab == "charge" then
        rows = self:buildChargeRows(player)
    elseif self.tab == "mags" then
        rows = self:buildMagRows(player)
    elseif self.tab == "repair" then
        rows = self:buildRepairRows(player)
    elseif self.tab == "mods" then
        rows = self:buildModRows(player)
    else
        rows = self:buildTradeRows(player)
    end
    if #rows == 0 then
        rows = { makeActionRow(T("IGUI_Igstrel_Station_Empty"), nil, { T("IGUI_Igstrel_Station_Empty") }, false) }
    end
    self.rows = rows
    local selected = self.selectedRow or 1
    for index, row in ipairs(rows) do
        local color = { 1, 1, 1 }
        if not row.enabled or (row.action and row.action.price and row.action.price > credits) then
            color = { 0.8, 0.6, 0.5 }
        end
        local itemIndex = self.actionList.count + 1
        self.actionList:addItem(row.label, row)
        self.actionList:setItemTextColorRGBA(itemIndex, color[1], color[2], color[3], 1)
    end
    if selected < 1 or selected > #rows then
        selected = 1
    end
    self.selectedRow = selected
    self.actionList.selected = selected
    self:updateTabs()
    self:refreshPreview()
end

function IgstrelStationWindow:refreshPreview()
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
    local credits = tonumber(IgstrelClient and IgstrelClient.credits) or 0
    addLine(T("IGUI_Igstrel_Station_Title"), 0.9, 0.9, 0.7)
    addLine(T("IGUI_Igstrel_Station_Credits") .. ": " .. formatCredits(credits), 1, 0.9, 0.6)
    local row = self.rows and self.selectedRow and self.rows[self.selectedRow] or nil
    if not row then
        addLine(T("IGUI_Igstrel_Station_Selected"), 0.8, 0.8, 0.8)
        self.executeBtn.enable = false
        return
    end
    addLine("")
    addLine(row.label, 1, 1, 1)
    if row.preview then
        for _, line in ipairs(row.preview) do
            addLine(line, 0.85, 0.85, 0.85)
        end
    end
    local enabled = row.enabled ~= false and row.action ~= nil
    local price = row.action and tonumber(row.action.price) or 0
    if enabled and price > credits then
        enabled = false
        addLine(T("IGUI_Igstrel_Reason_not_enough_credits"), 1, 0.6, 0.5)
    end
    self.executeBtn.enable = enabled
end

function IgstrelStationWindow:onTab(button)
    local tab = button and button.tabName or nil
    if tab and TAB_KEYS[tab] then
        self.tab = tab
        self.selectedRow = 1
        self:refresh()
    end
end

function IgstrelStationWindow:onSelectAction(row)
    if type(row) ~= "table" then
        return
    end
    for index, candidate in ipairs(self.rows or {}) do
        if candidate == row then
            self.selectedRow = index
            break
        end
    end
    self:refreshPreview()
end

function IgstrelStationWindow:onExecute()
    local row = self.rows and self.rows[self.selectedRow] or nil
    local action = row and row.action or nil
    if not action or not self.player then
        return
    end
    if action.type == "openMods" then
        local weapon = IgstrelClient.findInventoryItem(self.player, action.weaponId)
        if weapon and IgstrelModsUI and type(IgstrelModsUI.open) == "function" then
            IgstrelModsUI.open(self.player, weapon, {
                x = self.station.x,
                y = self.station.y,
                z = self.station.z,
            })
        end
        return
    end
    local args = {
        x = self.station.x,
        y = self.station.y,
        z = self.station.z,
    }
    if action.type == "stationChargeBuiltin" then
        args.weaponId = action.weaponId
    elseif action.type == "stationChargeBattery" then
        args.batteryId = action.batteryId
    elseif action.type == "stationLoadMag" then
        args.magId = action.magId
        args.ammoType = action.ammoType
    elseif action.type == "stationBuy" then
        args.itemType = action.itemType
    elseif action.type == "stationSell" then
        args.itemId = action.itemId
    elseif action.type == "stationRepair" then
        args.weaponId = action.weaponId
    elseif action.type == "stationSwapBody" then
        args.weaponId = action.weaponId
        args.bodyItemId = action.bodyItemId
    else
        return
    end
    IgstrelClient.sendCommand(self.player, action.type, args)
    self:refresh()
end

function IgstrelStationWindow:onRefresh()
    IgstrelClient.sendCommand(self.player, "stationSync", {})
    self:refresh()
end

function IgstrelStationWindow:onCloseButton()
    self:close()
end

function IgstrelStationWindow:close()
    if IgstrelStationUI.activeWindow == self then
        IgstrelStationUI.activeWindow = nil
    end
    self:setVisible(false)
    self:removeFromUIManager()
end

function IgstrelStationWindow:new(x, y, width, height, player, station)
    local o = ISCollapsableWindow:new(x, y, width, height)
    setmetatable(o, self)
    self.__index = self
    o.title = T("IGUI_Igstrel_Station_Title")
    o.resizable = false
    o.player = player
    o.station = station
    o.tab = "charge"
    o.selectedRow = 1
    o.backgroundColor = { r = 0.0, g = 0.0, b = 0.0, a = 0.88 }
    return o
end

function IgstrelStationUI.open(playerObj, x, y, z)
    if not playerObj then
        return nil
    end
    local station = { x = x, y = y, z = z }
    if IgstrelStationUI.activeWindow then
        IgstrelStationUI.activeWindow:close()
        IgstrelStationUI.activeWindow = nil
    end

    local screenWidth = getCore():getScreenWidth()
    local screenHeight = getCore():getScreenHeight()
    local width = 720
    local height = 580
    if screenWidth < width + 20 then
        width = math.max(440, screenWidth - 20)
    end
    if screenHeight < height + 20 then
        height = math.max(400, screenHeight - 20)
    end
    local px = math.max(0, (screenWidth - width) / 2)
    local py = math.max(0, (screenHeight - height) / 2)

    local window = IgstrelStationWindow:new(px, py, width, height, playerObj, station)
    window:initialise()
    window:addToUIManager()
    IgstrelStationUI.activeWindow = window
    IgstrelClient.sendCommand(playerObj, "stationSync", {})
    window:refresh()
    if IgstrelConfig.DEBUG then
        IgstrelConfig.log("station window open x=" .. tostring(x) .. " y=" .. tostring(y) .. " z=" .. tostring(z))
    end
    return window
end

function IgstrelStationUI.onStateUpdated()
    local window = IgstrelStationUI.activeWindow
    if window and type(window.refresh) == "function" then
        window:refresh()
    end
end

return IgstrelStationUI
