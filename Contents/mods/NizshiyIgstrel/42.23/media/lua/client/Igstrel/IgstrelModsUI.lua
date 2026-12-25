-- Nizshiy: Igstrel - mods/attachments window (schema v2).
-- ISCollapsableWindow + ISScrollingListBox + ISButton (patterns verified in Mod-0).
-- Mods and attachments are grouped by slot type (mod/muzzle/scope/stock) with
-- body slot limits, reasons for the selected mode, a "was -> will be" preview of
-- stats/weight/cost, and install/remove buttons. Installing requires the
-- physical mod item in the inventory; removing returns the item.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelEnergy"
require "Igstrel/IgstrelBodies"
require "Igstrel/IgstrelCalibers"
require "Igstrel/IgstrelMods"
require "Igstrel/IgstrelInstall"
require "Igstrel/IgstrelStats"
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

local function slotTypeLabel(slotType)
    local key = "IGUI_Igstrel_Slot_" .. tostring(slotType or "mod")
    local text = getText(key)
    if text == key then
        return tostring(slotType or "mod")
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

local SLOT_TYPE_ORDER = { "mod", "muzzle", "scope", "stock" }

local MODIFIER_LABELS = {
    damagePercent = { key = "IGUI_Igstrel_Stat_Damage", kind = "percent" },
    recoilDelayPercent = { key = "IGUI_Igstrel_Stat_RecoilDelay", kind = "percent" },
    aimingTimePercent = { key = "IGUI_Igstrel_Stat_AimingTime", kind = "percent" },
    magSwapSpeedPercent = { key = "IGUI_Igstrel_Stat_MagSwapSpeed", kind = "percent" },
    energyPercent = { key = "IGUI_Igstrel_Stat_ShotCost", kind = "percent" },
    energyFlat = { key = "IGUI_Igstrel_Stat_ShotCost", kind = "flatCenti" },
    durabilityPercent = { key = "IGUI_Igstrel_Stat_ConditionMax", kind = "percent" },
    wearPercent = { key = "IGUI_Igstrel_Stat_Wear", kind = "percent" },
    weightPercent = { key = "IGUI_Igstrel_Stat_Weight", kind = "percent" },
    weightFlat = { key = "IGUI_Igstrel_Stat_Weight", kind = "kg" },
    noisePercent = { key = "IGUI_Igstrel_Stat_Noise", kind = "percent" },
    rangePercent = { key = "IGUI_Igstrel_Stat_Range", kind = "percent" },
    hitChancePercent = { key = "IGUI_Igstrel_Stat_HitChance", kind = "percent" },
    spreadPercent = { key = "IGUI_Igstrel_Stat_Spread", kind = "percent" },
    critChancePercent = { key = "IGUI_Igstrel_Stat_CritChance", kind = "percent" },
    critDamagePercent = { key = "IGUI_Igstrel_Stat_CritDamage", kind = "percent" },
    knockdownPercent = { key = "IGUI_Igstrel_Stat_Knockdown", kind = "percent" },
}

local MODIFIER_ORDER = {
    "damagePercent", "recoilDelayPercent", "aimingTimePercent", "magSwapSpeedPercent",
    "energyPercent", "energyFlat", "durabilityPercent", "wearPercent",
    "weightPercent", "weightFlat", "noisePercent", "rangePercent",
    "hitChancePercent", "spreadPercent", "critChancePercent", "critDamagePercent",
    "knockdownPercent",
}

local STAT_DIFFS = {
    { key = "IGUI_Igstrel_Stat_Damage", fields = { "minDamage", "maxDamage" }, kind = "range" },
    { key = "IGUI_Igstrel_Stat_RecoilDelay", fields = { "recoilDelay" }, kind = "int" },
    { key = "IGUI_Igstrel_Stat_AimingTime", fields = { "aimingTime" }, kind = "int" },
    { key = "IGUI_Igstrel_Stat_ConditionMax", fields = { "conditionMax" }, kind = "int" },
    { key = "IGUI_Igstrel_Stat_Wear", fields = { "conditionLowerChance" }, kind = "int" },
    { key = "IGUI_Igstrel_Stat_Noise", fields = { "soundRadius", "soundVolume", "soundGain" }, kind = "noise" },
    { key = "IGUI_Igstrel_Stat_Range", fields = { "maxRange" }, kind = "float1" },
    { key = "IGUI_Igstrel_Stat_HitChance", fields = { "hitChance" }, kind = "float1" },
    { key = "IGUI_Igstrel_Stat_Spread", fields = { "minAngle" }, kind = "float3" },
    { key = "IGUI_Igstrel_Stat_CritChance", fields = { "criticalChance" }, kind = "float1" },
    { key = "IGUI_Igstrel_Stat_CritDamage", fields = { "critDmgMultiplier" }, kind = "float2" },
    { key = "IGUI_Igstrel_Stat_Knockdown", fields = { "knockdownMod" }, kind = "float2" },
}

local function formatSigned(value, suffix)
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

local function formatModifierSummary(mod)
    local parts = {}
    local modifiers = mod and type(mod.modifiers) == "table" and mod.modifiers or nil
    if not modifiers then
        return ""
    end
    for _, key in ipairs(MODIFIER_ORDER) do
        local value = tonumber(modifiers[key])
        if value ~= nil and value ~= 0 then
            local spec = MODIFIER_LABELS[key]
            local label = spec and T(spec.key) or key
            local text
            if key == "weightFlat" then
                text = formatSigned(value, " " .. T("IGUI_Igstrel_UnitKg"))
            elseif key == "energyFlat" then
                text = formatSigned((value or 0) / 100, " " .. T("IGUI_Igstrel_Unit"))
            else
                text = formatSigned(value, "%")
            end
            table.insert(parts, label .. " " .. text)
        end
    end
    return table.concat(parts, ", ")
end

local function formatStatValue(effective, diff)
    if not effective then
        return "?"
    end
    local fields = diff.fields
    if diff.kind == "range" then
        local a = effective[fields[1]]
        local b = effective[fields[2]]
        if a == nil or b == nil then
            return nil
        end
        return string.format("%.2f-%.2f", a, b)
    end
    local value = effective[fields[1]]
    if value == nil then
        return nil
    end
    if diff.kind == "int" then
        return tostring(math.floor(value + 0.5))
    elseif diff.kind == "noise" then
        local volume = effective[fields[2]]
        local radius = math.floor(value + 0.5)
        if volume ~= nil then
            return tostring(radius) .. "/" .. tostring(math.floor(volume + 0.5))
        end
        return tostring(radius)
    elseif diff.kind == "float1" then
        return string.format("%.1f", value)
    elseif diff.kind == "float2" then
        return string.format("%.2f", value)
    elseif diff.kind == "float3" then
        return string.format("%.3f", value)
    end
    return tostring(value)
end

local function formatWeightLine(weightInfo)
    if type(weightInfo) ~= "table" then
        return "?"
    end
    return string.format("%.2f", tonumber(weightInfo.final) or tonumber(weightInfo[1]) or 0)
        .. " " .. T("IGUI_Igstrel_UnitKg")
end

local function weightPreviewTuple(weapon, state, modsOverride)
    local final, subtotal, percent, flat = IgstrelStats.previewWeight(weapon, state, modsOverride)
    return {
        final = final,
        subtotal = subtotal,
        percent = percent,
        flat = flat,
    }
end

local function slotUsageText(weapon, state, modsTable)
    local body = IgstrelBodies.get(state.bodyId)
    local slots = IgstrelBodies.getSlots(body)
    local counts = {}
    if type(modsTable) == "table" then
        for modId, installed in pairs(modsTable) do
            if installed then
                local mod = IgstrelMods.LIST[modId]
                if mod then
                    local slotType = IgstrelMods.getSlotType(mod)
                    counts[slotType] = (counts[slotType] or 0) + 1
                end
            end
        end
    end
    local parts = {}
    for _, slotType in ipairs(SLOT_TYPE_ORDER) do
        local limit = tonumber(slots[slotType]) or 0
        local used = counts[slotType] or 0
        if limit > 0 or used > 0 then
            table.insert(parts, slotTypeLabel(slotType) .. " " .. tostring(used) .. "/" .. tostring(limit))
        end
    end
    return table.concat(parts, ", ")
end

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

local function collectModGroups(mods, state)
    local body = state and IgstrelBodies.get(state.bodyId) or nil
    local slots = IgstrelBodies.getSlots(body)
    local bySlot = {}
    local extraOrder = {}
    local seenSlot = {}
    for _, slotType in ipairs(SLOT_TYPE_ORDER) do
        seenSlot[slotType] = true
    end
    for _, mod in ipairs(mods) do
        local slotType = IgstrelMods.getSlotType(mod)
        if not bySlot[slotType] then
            bySlot[slotType] = {}
            if not seenSlot[slotType] then
                table.insert(extraOrder, slotType)
            end
        end
        table.insert(bySlot[slotType], mod)
    end
    local order = {}
    for _, slotType in ipairs(SLOT_TYPE_ORDER) do
        table.insert(order, slotType)
    end
    for _, slotType in ipairs(extraOrder) do
        table.insert(order, slotType)
    end
    local groups = {}
    local counts = {}
    if state and type(state.mods) == "table" then
        for modId, installed in pairs(state.mods) do
            if installed then
                local mod = IgstrelMods.LIST[modId]
                if mod then
                    local slotType = IgstrelMods.getSlotType(mod)
                    counts[slotType] = (counts[slotType] or 0) + 1
                end
            end
        end
    end
    for _, slotType in ipairs(order) do
        local list = bySlot[slotType]
        if list and #list > 0 then
            table.insert(groups, {
                slotType = slotType,
                limit = tonumber(slots[slotType]) or 0,
                used = counts[slotType] or 0,
                mods = list,
            })
        end
    end
    return groups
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
    local firstModIndex = 0

    local groups = collectModGroups(IgstrelMods.list(), state)
    for _, group in ipairs(groups) do
        local headerIndex = self.modsList.count + 1
        local headerText = "== " .. slotTypeLabel(group.slotType) .. " ("
            .. tostring(group.used) .. "/" .. tostring(group.limit) .. ") =="
        self.modsList:addItem(headerText, { header = true })
        self.modsList:setItemTextColorRGBA(headerIndex, 0.95, 0.85, 0.55, 1)

        for _, mod in ipairs(group.mods) do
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
            local text = "  " .. tostring(T(mod.nameKey)) .. " — " .. tostring(T(mod.branchKey))
                .. " — " .. statusText
            local index = self.modsList.count + 1
            self.modsList:addItem(text, mod.id)
            self.modsList:setItemTextColorRGBA(index, r, g, b, 1)
            if firstModIndex == 0 then
                firstModIndex = index
            end
            if mod.id == selectedId then
                selectedIndex = index
            end
        end
    end

    if selectedIndex == 0 then
        selectedIndex = firstModIndex
    end
    if selectedIndex > 0 then
        self.modsList.selected = selectedIndex
        local item = self.modsList.items[selectedIndex]
        self.selectedModId = item and type(item.item) == "string" and item.item or nil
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

    local body = IgstrelBodies.get(state.bodyId)
    addLine(T("IGUI_Igstrel_UI_Body") .. ": " .. T(body and body.nameKey or tostring(state.bodyId)), 0.85, 0.9, 1)
    addLine(T("IGUI_Igstrel_UI_Slots") .. ": " .. slotUsageText(weapon, state, state.mods), 0.85, 0.9, 1)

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

    local currentWeight = weightPreviewTuple(weapon, state, state.mods)
    addLine(T("IGUI_Igstrel_Tip_Weight") .. ": " .. formatWeightLine(currentWeight))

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
    addLine(T(mod.nameKey) .. " [" .. slotTypeLabel(IgstrelMods.getSlotType(mod)) .. "] — "
        .. T(mod.branchKey), 1, 0.9, 0.6)
    addLine(T(mod.descriptionKey or mod.nameKey), 0.85, 0.85, 0.85)

    local modifierSummary = formatModifierSummary(mod)
    if modifierSummary ~= "" then
        addLine(T("IGUI_Igstrel_UI_Modifiers") .. ": " .. modifierSummary, 0.75, 0.9, 1)
    end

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

    -- "was -> will be" preview: toggle the selected mod in a copy of state.mods.
    local modsPreview = {}
    for installedId, flag in pairs(state.mods or {}) do
        modsPreview[installedId] = flag
    end
    if installed then
        modsPreview[modId] = nil
    else
        modsPreview[modId] = true
    end

    local currentEffective = IgstrelStats.previewEffective(weapon, state, state.mods)
    local newEffective = IgstrelStats.previewEffective(weapon, state, modsPreview)
    local changes = {}

    local newCost = IgstrelEnergy.getShotCostWithMods(state, modsPreview)
    if newCost ~= cost then
        table.insert(changes, T("IGUI_Igstrel_Tip_ShotCost") .. ": "
            .. IgstrelConfig.formatUnits(cost) .. " -> " .. IgstrelConfig.formatUnits(newCost)
            .. " " .. T("IGUI_Igstrel_Unit"))
    end

    local newWeight = weightPreviewTuple(weapon, state, modsPreview)
    if math.abs((tonumber(newWeight.final) or 0) - (tonumber(currentWeight.final) or 0)) >= 0.005 then
        table.insert(changes, T("IGUI_Igstrel_Tip_Weight") .. ": "
            .. formatWeightLine(currentWeight) .. " -> " .. formatWeightLine(newWeight))
    end

    for _, diff in ipairs(STAT_DIFFS) do
        local oldText = formatStatValue(currentEffective, diff)
        local newText = formatStatValue(newEffective, diff)
        if oldText ~= nil and newText ~= nil and oldText ~= newText then
            table.insert(changes, T(diff.key) .. ": " .. oldText .. " -> " .. newText)
        end
    end

    if mod.caliberId then
        local oldCaliber = IgstrelCalibers.get(state.caliberId)
        local newCaliberId = mod.caliberId
        if installed then
            local curBody = IgstrelBodies.get(state.bodyId)
            newCaliberId = (curBody and curBody.calibers and curBody.calibers[1]) or "RifleA"
        end
        local newCaliber = IgstrelCalibers.get(newCaliberId)
        table.insert(changes, T("IGUI_Igstrel_Tip_Caliber") .. ": "
            .. T(oldCaliber and oldCaliber.nameKey or tostring(state.caliberId))
            .. " -> "
            .. T(newCaliber and newCaliber.nameKey or tostring(newCaliberId)))
    end

    if IgstrelMods.grantsBatteryHotSwap(mod) then
        table.insert(changes, T("IGUI_Igstrel_Stat_BatteryHotSwap") .. ": "
            .. T("IGUI_Igstrel_UI_EffectCombatSwap"))
    end

    if #changes > 0 then
        addLine(T("IGUI_Igstrel_UI_Effect") .. ":", 0.8, 0.9, 1)
        for _, line in ipairs(changes) do
            addLine("  " .. line, 0.8, 0.9, 1)
        end
    else
        addLine(T("IGUI_Igstrel_UI_Effect") .. ": " .. T("IGUI_Igstrel_UI_NoChanges"), 0.7, 0.7, 0.7)
    end

    local newUsage = slotUsageText(weapon, state, modsPreview)
    addLine(T("IGUI_Igstrel_UI_SlotsAfter") .. ": " .. newUsage, 0.75, 0.85, 0.9)

    local modeParts = {}
    if mod.hotSwap then
        table.insert(modeParts, T("IGUI_Igstrel_UI_EffectHotSwap"))
    else
        table.insert(modeParts, T("IGUI_Igstrel_UI_EffectStationOnly"))
    end
    if mod.fieldTool == "screwdriver" then
        table.insert(modeParts, T("IGUI_Igstrel_UI_EffectScrewdriver"))
    end
    if #modeParts > 0 then
        addLine(T("IGUI_Igstrel_UI_InstallMode") .. ": " .. table.concat(modeParts, "; "), 0.8, 0.8, 0.8)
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
    if type(modId) ~= "string" then
        return
    end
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
