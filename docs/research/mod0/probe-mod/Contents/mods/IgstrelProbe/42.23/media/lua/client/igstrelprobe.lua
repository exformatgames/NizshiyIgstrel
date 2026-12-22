-- Mod-0 probe stand for Nizshiy: Igstrel. Temporary diagnostic code; not product code.
-- Stage 1: stand smoke test. Stage 2: firing hooks/block/custom shot/reload menus. Stage 3: modData, parts, IDs.

local PREFIX = "IGSTREL_PROBE "
local PROBE_GUN = "IgstrelProbe.ProbeGun"
local PROBE_ITEM = "IgstrelProbe.ProbeItem"
local PROBE_PART = "IgstrelProbe.ProbePart"
local PART_TYPE = "IgstrelPart"

local probeBlockShot = false
local probeCustomShot = false
local probeCustomAmmo = 0
local probeHideReload = false
local probeMenuWrappersInstalled = false

local function probeLog(message)
    print(PREFIX .. tostring(message))
end

probeLog("lua-load ok")

require "TimedActions/ISReloadWeaponAction"
require "TimedActions/ISEquipWeaponAction"
require "ISUI/ISInventoryPane"

local function isProbeGun(weapon)
    if not weapon then
        return false
    end
    local ok, fullType = pcall(function()
        return weapon:getFullType()
    end)
    if ok and fullType ~= nil then
        return fullType == PROBE_GUN
    end
    local okType, weaponType = pcall(function()
        return weapon:getType()
    end)
    return okType and weaponType == "ProbeGun"
end

local function weaponTypeLabel(item)
    if not item then
        return "nil"
    end
    local ok, fullType = pcall(function()
        return item:getFullType()
    end)
    if ok and fullType ~= nil then
        return tostring(fullType)
    end
    local okType, itemType = pcall(function()
        return item:getType()
    end)
    if okType then
        return tostring(itemType)
    end
    return "unknown"
end

local function characterLabel(character)
    if not character then
        return "nil"
    end
    return tostring(character)
end

local function weaponState(weapon)
    if not weapon then
        return "weapon=nil"
    end
    local ok, text = pcall(function()
        return "type=" .. tostring(weapon:getType())
            .. " ranged=" .. tostring(weapon:isRanged())
            .. " ammo=" .. tostring(weapon:getCurrentAmmoCount())
            .. " chambered=" .. tostring(weapon:isRoundChambered())
            .. " jammed=" .. tostring(weapon:isJammed())
            .. " fireMode=" .. tostring(weapon:getFireMode())
            .. " maxAmmo=" .. tostring(weapon:getMaxAmmo())
            .. " clip=" .. tostring(weapon:isContainsClip())
    end)
    if ok then
        return text
    end
    return "type=" .. weaponTypeLabel(weapon) .. " stateError=" .. tostring(text)
end

-- Stage 2: record Hook.Attack calls (all weapons; probe gun state in detail).
local function probeAttackHook(character, chargeDelta, weapon)
    local ok, text = pcall(function()
        local detail = ""
        if isProbeGun(weapon) then
            detail = " " .. weaponState(weapon)
        end
        return "Hook.Attack " .. characterLabel(character)
            .. " weapon=" .. weaponTypeLabel(weapon)
            .. " isProbeGun=" .. tostring(isProbeGun(weapon))
            .. " chargeDelta=" .. tostring(chargeDelta)
            .. " attackStarted=" .. tostring(character:isAttackStarted()) .. detail
    end)
    probeLog(ok and text or ("Hook.Attack error=" .. tostring(text)))
end

Hook.Attack.Add(probeAttackHook)

-- Stage 2: wrap vanilla canShoot for the probe gun: block toggle or custom ammo gate.
local vanillaCanShoot = ISReloadWeaponAction.canShoot

ISReloadWeaponAction.canShoot = function(player, weapon)
    local vanillaResult = vanillaCanShoot(player, weapon)
    local result = vanillaResult
    local probeGun = isProbeGun(weapon)
    local reason = "vanilla"
    if probeGun and probeBlockShot then
        result = false
        reason = "blockShot"
    elseif probeGun and probeCustomShot then
        result = probeCustomAmmo > 0
        reason = "customAmmo"
    end
    local detail = ""
    if probeGun then
        detail = " " .. weaponState(weapon)
    end
    probeLog("canShoot weapon=" .. weaponTypeLabel(weapon)
        .. " isProbeGun=" .. tostring(probeGun)
        .. " vanilla=" .. tostring(vanillaResult)
        .. " blockShot=" .. tostring(probeBlockShot)
        .. " customShot=" .. tostring(probeCustomShot)
        .. " customAmmo=" .. tostring(probeCustomAmmo)
        .. " reason=" .. reason
        .. " result=" .. tostring(result) .. detail)
    return result
end

-- Stage 2: replace vanilla onShoot for the probe gun only; other weapons delegate.
local vanillaOnShoot = ISReloadWeaponAction.onShoot
Events.OnWeaponSwingHitPoint.Remove(vanillaOnShoot)

local function probeOnWeaponSwingHitPoint(player, weapon)
    if not isProbeGun(weapon) then
        vanillaOnShoot(player, weapon)
        return
    end
    if probeCustomShot then
        probeCustomAmmo = probeCustomAmmo - 1
        probeLog("OnWeaponSwingHitPoint custom onShoot player=" .. tostring(player)
            .. " customAmmo=" .. tostring(probeCustomAmmo)
            .. " vanillaUnchanged{" .. weaponState(weapon) .. "}")
    else
        local before = weaponState(weapon)
        vanillaOnShoot(player, weapon)
        probeLog("OnWeaponSwingHitPoint vanilla onShoot player=" .. tostring(player)
            .. " before{" .. before .. "} after{" .. weaponState(weapon) .. "}")
    end
end

Events.OnWeaponSwingHitPoint.Add(probeOnWeaponSwingHitPoint)

-- Stage 2: observe hit events.
Events.OnWeaponHitCharacter.Add(function(attacker, target, weapon, damage)
    if not isProbeGun(weapon) then
        return
    end
    probeLog("OnWeaponHitCharacter attacker=" .. tostring(attacker)
        .. " target=" .. tostring(target)
        .. " damage=" .. tostring(damage)
        .. " " .. weaponState(weapon))
end)

Events.OnWeaponHitXp.Add(function(owner, weapon, hitObject, damage, hitCount)
    if not isProbeGun(weapon) then
        return
    end
    probeLog("OnWeaponHitXp owner=" .. tostring(owner)
        .. " hitObject=" .. tostring(hitObject)
        .. " damage=" .. tostring(damage)
        .. " hitCount=" .. tostring(hitCount))
end)

Events.OnPlayerGetDamage.Add(function(character, damageType, damage)
    if character ~= getPlayer() then
        return
    end
    probeLog("OnPlayerGetDamage type=" .. tostring(damageType) .. " damage=" .. tostring(damage))
end)

Events.OnPlayerAttackFinished.Add(function(playerObj, weapon)
    probeLog("OnPlayerAttackFinished player=" .. tostring(playerObj)
        .. " weapon=" .. weaponTypeLabel(weapon)
        .. " isProbeGun=" .. tostring(isProbeGun(weapon)))
end)

local function probeInstallMenuWrappers()
    if probeMenuWrappersInstalled then
        return
    end
    probeMenuWrappersInstalled = true

    if ISInventoryPaneContextMenu and ISInventoryPaneContextMenu.doReloadMenuForWeapon then
        local vanillaReloadMenu = ISInventoryPaneContextMenu.doReloadMenuForWeapon
        ISInventoryPaneContextMenu.doReloadMenuForWeapon = function(playerObj, weapon, context)
            if isProbeGun(weapon) and probeHideReload then
                probeLog("vanilla reload context menu ProbeGun suppressed")
                return
            end
            local before = context.numOptions
            local result = vanillaReloadMenu(playerObj, weapon, context)
            if isProbeGun(weapon) then
                local names = {}
                for i = before, context.numOptions - 1 do
                    local option = context.options[i]
                    if option then
                        table.insert(names, tostring(option.name))
                    end
                end
                probeLog("vanilla reload context menu ProbeGun count=" .. tostring(#names)
                    .. " [" .. table.concat(names, " | ") .. "]")
            end
            return result
        end
    end

    if ISFirearmRadialMenu and ISFirearmRadialMenu.fillMenu then
        local vanillaFillMenu = ISFirearmRadialMenu.fillMenu
        ISFirearmRadialMenu.fillMenu = function(self)
            local weapon = self:getWeapon()
            if isProbeGun(weapon) and probeHideReload then
                local menu = getPlayerRadialMenu(self.playerNum)
                if menu then
                    menu:clear()
                end
                probeLog("vanilla reload radial menu ProbeGun suppressed")
                return
            end
            local result = vanillaFillMenu(self)
            if isProbeGun(weapon) then
                local names = {}
                local ok, slices = pcall(function()
                    local menu = getPlayerRadialMenu(self.playerNum)
                    return menu and menu.slices or nil
                end)
                if ok and slices then
                    for _, slice in ipairs(slices) do
                        table.insert(names, tostring(slice.text or "<empty>"))
                    end
                end
                probeLog("vanilla reload radial menu ProbeGun slices=" .. tostring(#names)
                    .. " [" .. table.concat(names, " ; ") .. "]")
            end
            return result
        end
    end
end

local function isProbePart(item)
    if not item then
        return false
    end
    local ok, fullType = pcall(function()
        return item:getFullType()
    end)
    return ok and fullType == PROBE_PART
end

local function modDataState(item)
    if not item then
        return "item=nil"
    end
    local ok, text = pcall(function()
        local data = item:getModData()
        local ig = data.Igstrel
        if type(ig) ~= "table" then
            return "modData.Igstrel=nil"
        end
        local nested = ig.nested
        local list = nested and nested.list or nil
        local listText = "nil"
        if type(list) == "table" then
            local parts = {}
            for _, value in ipairs(list) do
                table.insert(parts, tostring(value))
            end
            listText = "{" .. table.concat(parts, ",") .. "}"
        end
        return "modData.Igstrel version=" .. tostring(ig.version)
            .. " counter=" .. tostring(ig.counter)
            .. " energy=" .. tostring(ig.energy)
            .. " nested.count=" .. tostring(nested and nested.count)
            .. " nested.flag=" .. tostring(nested and nested.flag)
            .. " nested.text=" .. tostring(nested and nested.text)
            .. " nested.list=" .. listText
    end)
    return ok and text or ("modData error=" .. tostring(text))
end

local function probeItemState(item)
    if not item then
        return "item=nil"
    end
    local ok, text = pcall(function()
        local result = "fullType=" .. tostring(item:getFullType())
            .. " id=" .. tostring(item:getID())
        if isProbeGun(item) then
            local okParts, partsText = pcall(function()
                local parts = item:getAllWeaponParts()
                local partTypes = {}
                if parts then
                    for i = 0, parts:size() - 1 do
                        local part = parts:get(i)
                        table.insert(partTypes, tostring(part and part:getPartType()))
                    end
                end
                return " clip=" .. tostring(item:isContainsClip())
                    .. " ammo=" .. tostring(item:getCurrentAmmoCount())
                    .. " parts=" .. tostring(parts and parts:size() or 0)
                    .. " [" .. table.concat(partTypes, ",") .. "]"
            end)
            result = result .. (okParts and partsText or " partsError=" .. tostring(partsText))
        elseif isProbePart(item) then
            result = result .. " " .. modDataState(item)
        end
        return result
    end)
    return ok and text or ("itemState error=" .. tostring(text))
end

local function probeWriteState(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    if not isProbeGun(weapon) then
        probeLog("write skipped: primary is not ProbeGun")
        return
    end
    local ok, err = pcall(function()
        local data = weapon:getModData()
        local prev = data.Igstrel
        local counter = 1
        if type(prev) == "table" and type(prev.counter) == "number" then
            counter = prev.counter + 1
        end
        data.Igstrel = {
            version = 1,
            counter = counter,
            energy = 42,
            nested = {
                count = 7,
                flag = true,
                text = "abc",
                list = {10, 20, 30},
            },
        }
        weapon:setContainsClip(true)
    end)
    probeLog("write Igstrel state ok=" .. tostring(ok)
        .. (ok and "" or (" err=" .. tostring(err)))
        .. " " .. modDataState(weapon))
    if not ok then
        return
    end
    probeLog("print " .. modDataState(weapon))
end

local function probePrintState(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    probeLog("print primary=" .. weaponTypeLabel(weapon) .. " " .. modDataState(weapon))
end

local function probeTogglePart(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    if not isProbeGun(weapon) then
        probeLog("part skipped: primary is not ProbeGun")
        return
    end
    local ok, err = pcall(function()
        local part = weapon:getWeaponPart(PART_TYPE)
        if part then
            local partId = part:getID()
            local partType = part:getFullType()
            weapon:detachWeaponPart(playerObj, part)
            local after = weapon:getWeaponPart(PART_TYPE)
            local allParts = weapon:getAllWeaponParts()
            probeLog("part detach part=" .. tostring(partType)
                .. " id=" .. tostring(partId)
                .. " parts=" .. tostring(allParts and allParts:size() or 0)
                .. " getWeaponPart=" .. weaponTypeLabel(after))
            return
        end
        local existingPart = playerObj:getInventory():getFirstTypeRecurse(PROBE_PART)
        if not existingPart then
            existingPart = playerObj:getInventory():AddItem(PROBE_PART)
            probeLog("part spawn " .. tostring(existingPart and existingPart:getFullType())
                .. " id=" .. tostring(existingPart and existingPart:getID()))
        end
        if not existingPart then
            probeLog("part spawn failed")
            return
        end
        local canAttach = existingPart:canAttach(playerObj, weapon)
        local partId = existingPart:getID()
        weapon:attachWeaponPart(playerObj, existingPart)
        local attached = weapon:getWeaponPart(PART_TYPE)
        local allParts = weapon:getAllWeaponParts()
        probeLog("part attach canAttach=" .. tostring(canAttach)
            .. " attached=" .. tostring(attached ~= nil)
            .. " part=" .. tostring(attached and attached:getFullType())
            .. " id=" .. tostring(partId)
            .. " getWeaponPart=" .. weaponTypeLabel(attached)
            .. " parts=" .. tostring(allParts and allParts:size() or 0)
            .. " clip=" .. tostring(weapon:isContainsClip()))
    end)
    if not ok then
        probeLog("part error=" .. tostring(err))
    end
end

local function probePrintInventory(playerObj)
    local inventory = playerObj:getInventory()
    local items = inventory:getItems()
    local guns = 0
    local parts = 0
    for i = 0, items:size() - 1 do
        local item = items:get(i)
        if isProbeGun(item) then
            guns = guns + 1
            probeLog("inventory ProbeGun " .. probeItemState(item))
        elseif isProbePart(item) then
            parts = parts + 1
            probeLog("inventory ProbePart " .. probeItemState(item))
        end
    end
    local primary = playerObj:getPrimaryHandItem()
    probeLog("inventory primary=" .. weaponTypeLabel(primary)
        .. " guns=" .. tostring(guns)
        .. " parts=" .. tostring(parts))

    local firstGun = inventory:getFirstTypeRecurse(PROBE_GUN)
    if firstGun then
        local gunId = firstGun:getID()
        local byLong = inventory:getItemById(gunId)
        local byInt = inventory:getItemWithID(gunId)
        local byRecursive = inventory:getItemWithIDRecursiv(gunId)
        probeLog("inventory id lookup id=" .. tostring(gunId)
            .. " getItemById=" .. tostring(byLong ~= nil)
            .. " getItemWithID=" .. tostring(byInt ~= nil)
            .. " getItemWithIDRecursiv=" .. tostring(byRecursive ~= nil))
    else
        probeLog("inventory id lookup: no ProbeGun")
    end
end

local function probeOnGameStart()
    local build = "unknown"
    local ok, value = pcall(function()
        return getCore():getVersion()
    end)
    if ok and value then
        build = tostring(value)
    end

    local player = getPlayer()
    probeLog("OnGameStart build=" .. build .. " player=" .. tostring(player ~= nil))

    local okItem, item = pcall(function()
        return instanceItem(PROBE_GUN)
    end)
    probeLog("instanceItem ProbeGun=" .. tostring(okItem and item ~= nil))
    if okItem and item then
        local okInfo, info = pcall(function()
            return "ranged=" .. tostring(item:isRanged())
                .. " maxAmmo=" .. tostring(item:getMaxAmmo())
                .. " magazineType=" .. tostring(item:getMagazineType() ~= nil)
        end)
        probeLog("ProbeGun " .. (okInfo and info or ("info-error=" .. tostring(info))))
    end

    if player then
        local okList, items = pcall(function()
            return player:getInventory():getItems()
        end)
        if okList and items then
            local guns = 0
            local parts = 0
            for i = 0, items:size() - 1 do
                local listItem = items:get(i)
                if isProbeGun(listItem) then
                    guns = guns + 1
                    probeLog("OnGameStart probe item " .. probeItemState(listItem)
                        .. " " .. modDataState(listItem))
                elseif isProbePart(listItem) then
                    parts = parts + 1
                    probeLog("OnGameStart probe item " .. probeItemState(listItem)
                        .. " " .. modDataState(listItem))
                end
            end
            probeLog("OnGameStart probe inventory guns=" .. tostring(guns)
                .. " parts=" .. tostring(parts))
        end
    end

    probeInstallMenuWrappers()
end

Events.OnGameStart.Add(probeOnGameStart)

local function probeSpawnItem(playerObj, fullType)
    local item = playerObj:getInventory():AddItem(fullType)
    probeLog("spawn " .. fullType .. " ok=" .. tostring(item ~= nil)
        .. " id=" .. tostring(item and item:getID()))
    return item
end

local function probePrepareGun(item)
    local ok, err = pcall(function()
        item:setCurrentAmmoCount(item:getMaxAmmo())
        if item:haveChamber() then
            item:setRoundChambered(true)
        end
    end)
    probeLog("load ProbeGun ok=" .. tostring(ok)
        .. (ok and "" or (" err=" .. tostring(err)))
        .. " " .. weaponState(item))
end

local function probeSpawnGun(playerObj)
    local item = probeSpawnItem(playerObj, PROBE_GUN)
    if not item then
        return
    end
    probePrepareGun(item)
end

local function probeSpawnAndEquipGun(playerObj)
    local item = probeSpawnItem(playerObj, PROBE_GUN)
    if not item then
        return
    end
    probePrepareGun(item)
    local ok, err = pcall(function()
        ISTimedActionQueue.add(ISEquipWeaponAction:new(playerObj, item, 10, true, false))
    end)
    probeLog("equip ProbeGun queued=" .. tostring(ok)
        .. (ok and "" or (" err=" .. tostring(err))))
end

local function probeToggleBlock(playerObj)
    probeBlockShot = not probeBlockShot
    probeLog("blockShot=" .. tostring(probeBlockShot))
end

local function probeToggleCustomShot(playerObj)
    probeCustomShot = not probeCustomShot
    if probeCustomShot then
        probeCustomAmmo = 3
        local weapon = playerObj:getPrimaryHandItem()
        local dryOk, dryErr = false, "notInHands"
        if isProbeGun(weapon) then
            dryOk, dryErr = pcall(function()
                weapon:setCurrentAmmoCount(0)
                if weapon:haveChamber() then
                    weapon:setRoundChambered(false)
                end
            end)
        end
        probeLog("customShot=true customAmmo=" .. tostring(probeCustomAmmo)
            .. " primaryIsProbeGun=" .. tostring(isProbeGun(weapon))
            .. " dryVanilla=" .. tostring(dryOk)
            .. (dryOk and "" or (" dryErr=" .. tostring(dryErr)))
            .. (isProbeGun(weapon) and (" " .. weaponState(weapon)) or ""))
    else
        probeLog("customShot=false customAmmo=" .. tostring(probeCustomAmmo))
    end
end

local function probeToggleHideReload(playerObj)
    probeHideReload = not probeHideReload
    probeLog("hideReload=" .. tostring(probeHideReload))
end

local function probeInventoryMenu(player, context, items)
    local playerObj = getSpecificPlayer(player)
    if not playerObj then
        return
    end
    local primary = playerObj:getPrimaryHandItem()
    probeLog("menu primary=" .. weaponTypeLabel(primary)
        .. " primaryIsProbeGun=" .. tostring(isProbeGun(primary))
        .. " blockShot=" .. tostring(probeBlockShot)
        .. " customShot=" .. tostring(probeCustomShot)
        .. " hideReload=" .. tostring(probeHideReload))
    local actualItems = {}
    if items then
        local okItems, resItems = pcall(function()
            return ISInventoryPane.getActualItems(items)
        end)
        if okItems and resItems then
            actualItems = resItems
        end
    end
    local menuHasProbeGun = false
    for _, item in ipairs(actualItems) do
        if isProbeGun(item) then
            menuHasProbeGun = true
            break
        end
    end
    if isProbeGun(primary) or menuHasProbeGun then
        context:addOption("IGSTREL_PROBE: write Igstrel state", playerObj, probeWriteState)
        context:addOption("IGSTREL_PROBE: print Igstrel state", playerObj, probePrintState)
        context:addOption("IGSTREL_PROBE: attach/detach part", playerObj, probeTogglePart)
    end
    if primary ~= nil then
        context:addOption("IGSTREL_PROBE: print inventory probe items", playerObj, probePrintInventory)
    end
    context:addOption("IGSTREL_PROBE: add+equip ProbeGun", playerObj, probeSpawnAndEquipGun)
    context:addOption("IGSTREL_PROBE: add ProbeGun", playerObj, probeSpawnGun)
    context:addOption("IGSTREL_PROBE: add ProbeItem", playerObj, probeSpawnItem, PROBE_ITEM)
    context:addOption("IGSTREL_PROBE: block shot = " .. tostring(probeBlockShot), playerObj, probeToggleBlock)
    context:addOption("IGSTREL_PROBE: custom shot = " .. tostring(probeCustomShot), playerObj, probeToggleCustomShot)
    context:addOption("IGSTREL_PROBE: hide reload = " .. tostring(probeHideReload), playerObj, probeToggleHideReload)
end

Events.OnFillInventoryObjectContextMenu.Add(probeInventoryMenu)
