-- Mod-0 probe stand for Nizshiy: Igstrel. Temporary diagnostic code; not product code.
-- Stage 1: stand smoke test. Stage 2: firing hooks/block/custom shot/reload menus. Stage 3: modData, parts, IDs.

local PREFIX = "IGSTREL_PROBE "
local PROBE_GUN = "IgstrelProbe.ProbeGun"
local PROBE_ITEM = "IgstrelProbe.ProbeItem"
local PROBE_PART = "IgstrelProbe.ProbePart"
local PART_TYPE = "IgstrelPart"
local PROBE_PART_B = "IgstrelProbe.ProbePartB"
local PART_TYPE_B = "IgstrelPartB"
local NET_MODULE = "IgstrelProbeNet"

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
require "ISUI/ISCollapsableWindow"
require "ISUI/ISScrollingListBox"
require "ISUI/ISButton"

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
    return ok and (fullType == PROBE_PART or fullType == PROBE_PART_B)
end

local function isProbeItemContainer(item)
    if not item then
        return false
    end
    -- Not every item has getItemContainer(); in Kahlua calling a missing
    -- Java-backed method logs "Lua fail" even inside pcall, so guard first.
    if type(item.getItemContainer) ~= "function" then
        return false
    end
    local ok, container = pcall(function()
        return item:getItemContainer()
    end)
    return ok and container ~= nil
end

local function probeInventoryIdLookup(playerObj, item)
    local id = item:getID()
    local inventory = playerObj:getInventory()
    local byLong = inventory:getItemById(id)
    local byInt = inventory:getItemWithID(id)
    local byRecursive = inventory:getItemWithIDRecursiv(id)
    return "id=" .. tostring(id)
        .. " getItemById=" .. tostring(byLong ~= nil)
        .. " getItemWithID=" .. tostring(byInt ~= nil)
        .. " getItemWithIDRecursiv=" .. tostring(byRecursive ~= nil)
end

local function modDataState(item)
    if not item then
        return "item=nil"
    end
    local ok, text = pcall(function()
        local hasModData = item:hasModData()
        local data = item:getModData()
        local isEmpty = "nil"
        if data then
            -- KahluaTableImpl exposes isEmpty(), but on some item types the method
            -- is missing; guard against "Object tried to call nil" in pcall.
            local okEmpty, res = pcall(function()
                return data.isEmpty and tostring(data:isEmpty()) or "noMethod"
            end)
            isEmpty = okEmpty and res or "isEmptyErr"
        end
        local ig = data and data.Igstrel
        if type(ig) ~= "table" then
            return "hasModData=" .. tostring(hasModData)
                .. " modDataEmpty=" .. isEmpty
                .. " modData.Igstrel=nil"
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
        return "hasModData=" .. tostring(hasModData)
            .. " modDataEmpty=" .. isEmpty
            .. " modData.Igstrel version=" .. tostring(ig.version)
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

local function probePartSlotSummary(weapon)
    local allParts = weapon:getAllWeaponParts()
    local names = {}
    if allParts then
        for i = 0, allParts:size() - 1 do
            local part = allParts:get(i)
            table.insert(names, tostring(part and part:getPartType()))
        end
    end
    local partA = weapon:getWeaponPart(PART_TYPE)
    local partB = weapon:getWeaponPart(PART_TYPE_B)
    return "parts=" .. tostring(allParts and allParts:size() or 0)
        .. " [" .. table.concat(names, ",") .. "]"
        .. " A=" .. tostring(partA and partA:getID())
        .. " B=" .. tostring(partB and partB:getID())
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
            local addedBack = playerObj:getInventory():AddItem(part) ~= nil
            local after = weapon:getWeaponPart(PART_TYPE)
            probeLog("part detach part=" .. tostring(partType)
                .. " id=" .. tostring(partId)
                .. " " .. probePartSlotSummary(weapon)
                .. " getWeaponPart=" .. weaponTypeLabel(after)
                .. " addedBack=" .. tostring(addedBack)
                .. " inInventory=" .. tostring(playerObj:getInventory():contains(part)))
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
        local inInventoryBefore = playerObj:getInventory():contains(existingPart)
        weapon:attachWeaponPart(playerObj, existingPart)
        local attached = weapon:getWeaponPart(PART_TYPE)
        local inInventoryAfterAttach = playerObj:getInventory():contains(existingPart)
        local removed = playerObj:getInventory():Remove(existingPart)
        local inInventoryAfterRemove = playerObj:getInventory():contains(existingPart)
        probeLog("part attach canAttach=" .. tostring(canAttach)
            .. " attached=" .. tostring(attached ~= nil)
            .. " part=" .. tostring(attached and attached:getFullType())
            .. " id=" .. tostring(partId)
            .. " getWeaponPart=" .. weaponTypeLabel(attached)
            .. " " .. probePartSlotSummary(weapon)
            .. " inInventoryBefore=" .. tostring(inInventoryBefore)
            .. " inInventoryAfterAttach=" .. tostring(inInventoryAfterAttach)
            .. " removedFromInventory=" .. tostring(removed)
            .. " inInventoryAfterRemove=" .. tostring(inInventoryAfterRemove)
            .. " clip=" .. tostring(weapon:isContainsClip()))
    end)
    if not ok then
        probeLog("part error=" .. tostring(err))
    end
end

local function probeTogglePartB(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    if not isProbeGun(weapon) then
        probeLog("partB skipped: primary is not ProbeGun")
        return
    end
    local ok, err = pcall(function()
        local part = weapon:getWeaponPart(PART_TYPE_B)
        if part then
            local partId = part:getID()
            weapon:detachWeaponPart(playerObj, part)
            local addedBack = playerObj:getInventory():AddItem(part) ~= nil
            local after = weapon:getWeaponPart(PART_TYPE_B)
            probeLog("partB detach id=" .. tostring(partId)
                .. " " .. probePartSlotSummary(weapon)
                .. " getWeaponPartB=" .. weaponTypeLabel(after)
                .. " addedBack=" .. tostring(addedBack)
                .. " inInventory=" .. tostring(playerObj:getInventory():contains(part)))
            return
        end
        local existingPart = playerObj:getInventory():getFirstTypeRecurse(PROBE_PART_B)
        if not existingPart then
            existingPart = playerObj:getInventory():AddItem(PROBE_PART_B)
            probeLog("partB spawn " .. tostring(existingPart and existingPart:getFullType())
                .. " id=" .. tostring(existingPart and existingPart:getID()))
        end
        if not existingPart then
            probeLog("partB spawn failed")
            return
        end
        local canAttach = existingPart:canAttach(playerObj, weapon)
        local partId = existingPart:getID()
        weapon:attachWeaponPart(playerObj, existingPart)
        local attached = weapon:getWeaponPart(PART_TYPE_B)
        local inInventoryAfterAttach = playerObj:getInventory():contains(existingPart)
        local removed = playerObj:getInventory():Remove(existingPart)
        probeLog("partB attach canAttach=" .. tostring(canAttach)
            .. " attached=" .. tostring(attached ~= nil)
            .. " part=" .. tostring(attached and attached:getFullType())
            .. " id=" .. tostring(partId)
            .. " " .. probePartSlotSummary(weapon)
            .. " inInventoryAfterAttach=" .. tostring(inInventoryAfterAttach)
            .. " removedFromInventory=" .. tostring(removed)
            .. " inInventoryAfterRemove=" .. tostring(playerObj:getInventory():contains(existingPart))
            .. " clip=" .. tostring(weapon:isContainsClip()))
    end)
    if not ok then
        probeLog("partB error=" .. tostring(err))
    end
end

local function probeBagStorage(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    if not isProbeGun(weapon) then
        weapon = playerObj:getInventory():getFirstTypeRecurse(PROBE_GUN)
    end
    if not isProbeGun(weapon) then
        probeLog("bag skipped: no ProbeGun in inventory")
        return
    end
    local ok, err = pcall(function()
        local bag = playerObj:getInventory():getFirstTypeRecurse("Base.Bag_Schoolbag")
        if not bag then
            bag = playerObj:getInventory():AddItem("Base.Bag_Schoolbag")
            probeLog("bag spawn " .. tostring(bag and bag:getFullType())
                .. " id=" .. tostring(bag and bag:getID()))
        end
        if not bag then
            probeLog("bag spawn failed")
            return
        end
        local bagContainer = bag:getItemContainer()
        if not bagContainer then
            probeLog("bag skipped: no item container")
            return
        end
        local inventory = playerObj:getInventory()
        local weaponId = weapon:getID()
        probeLog("bag move to bag before id=" .. tostring(weaponId)
            .. " " .. probeItemState(weapon)
            .. " " .. modDataState(weapon))
        inventory:Remove(weapon)
        local added = bagContainer:AddItem(weapon) ~= nil
        local inBag = bagContainer:getItemWithIDRecursiv(weaponId) ~= nil
        local inInventoryRecursive = inventory:getItemWithIDRecursiv(weaponId) ~= nil
        local found = inBag and bagContainer:getItemWithIDRecursiv(weaponId) or nil
        probeLog("bag move to bag added=" .. tostring(added)
            .. " id=" .. tostring(weaponId)
            .. " inBag=" .. tostring(inBag)
            .. " inInventoryRecursive=" .. tostring(inInventoryRecursive)
            .. " " .. (found and probeItemState(found) or "found=nil")
            .. " " .. (found and modDataState(found) or ""))
    end)
    if not ok then
        probeLog("bag move to bag error=" .. tostring(err))
    end
end

local function probeBagReturn(playerObj)
    local bag = playerObj:getInventory():getFirstTypeRecurse("Base.Bag_Schoolbag")
    if not bag then
        probeLog("bag return skipped: no bag")
        return
    end
    local ok, err = pcall(function()
        local bagContainer = bag:getItemContainer()
        if not bagContainer then
            probeLog("bag return skipped: no container")
            return
        end
        local weapon = bagContainer:getFirstTypeRecurse(PROBE_GUN)
        if not weapon then
            probeLog("bag return skipped: no ProbeGun in bag")
            return
        end
        local weaponId = weapon:getID()
        bagContainer:Remove(weapon)
        local added = playerObj:getInventory():AddItem(weapon) ~= nil
        local found = playerObj:getInventory():getItemById(weaponId)
        probeLog("bag return added=" .. tostring(added)
            .. " id=" .. tostring(weaponId)
            .. " getId=" .. tostring(found ~= nil)
            .. " inBag=" .. tostring(bagContainer:getItemWithIDRecursiv(weaponId) ~= nil)
            .. " " .. (found and probeItemState(found) or "found=nil")
            .. " " .. (found and modDataState(found) or ""))
    end)
    if not ok then
        probeLog("bag return error=" .. tostring(err))
    end
end

local function probeDropWeapon(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    if not isProbeGun(weapon) then
        weapon = playerObj:getInventory():getFirstTypeRecurse(PROBE_GUN)
    end
    if not isProbeGun(weapon) then
        probeLog("drop skipped: no ProbeGun")
        return
    end
    local ok, err = pcall(function()
        local weaponId = weapon:getID()
        local container = weapon:getContainer()
        local typeName = container and container:getType() or "nil"
        local square = playerObj:getCurrentSquare()
        probeLog("drop before id=" .. tostring(weaponId)
            .. " container=" .. tostring(typeName)
            .. " square=" .. tostring(square ~= nil)
            .. " " .. modDataState(weapon))
        if square then
            local removed = playerObj:getInventory():Remove(weapon)
            local worldItem = square:AddWorldInventoryItem(weapon, 0, 0, 0)
            local floorWorldItem = weapon:getWorldItem()
            probeLog("drop result removed=" .. tostring(removed)
                .. " worldItem=" .. tostring(worldItem ~= nil)
                .. " itemWorldItem=" .. tostring(floorWorldItem ~= nil)
                .. " containerType=" .. tostring(weapon:getContainer() and weapon:getContainer():getType() or "nil")
                .. " inInventory=" .. tostring(playerObj:getInventory():getItemById(weaponId) ~= nil)
                .. " id=" .. tostring(weaponId))
        end
    end)
    if not ok then
        probeLog("drop error=" .. tostring(err))
    end
end

local function probePickupWeapon(playerObj)
    local ok, err = pcall(function()
        local square = playerObj:getCurrentSquare()
        if not square then
            probeLog("pickup skipped: no square")
            return
        end
        local worldObjects = square:getWorldObjects()
        local foundWorld = nil
        for i = 0, worldObjects:size() - 1 do
            local worldObj = worldObjects:get(i)
            local item = worldObj and worldObj.getItem and worldObj:getItem() or nil
            if isProbeGun(item) then
                foundWorld = worldObj
                break
            end
        end
        if not foundWorld then
            probeLog("pickup skipped: no ProbeGun on floor square")
            return
        end
        local item = foundWorld:getItem()
        local itemId = item:getID()
        probeLog("pickup before id=" .. tostring(itemId)
            .. " " .. probeItemState(item)
            .. " " .. modDataState(item))
        square:transmitRemoveItemFromSquare(foundWorld)
        foundWorld:removeFromWorld()
        foundWorld:removeFromSquare()
        foundWorld:setSquare(nil)
        item:setWorldItem(nil)
        local added = playerObj:getInventory():AddItem(item)
        local found = playerObj:getInventory():getItemById(itemId)
        probeLog("pickup after added=" .. tostring(added ~= nil)
            .. " id=" .. tostring(itemId)
            .. " found=" .. tostring(found ~= nil)
            .. " " .. (found and probeItemState(found) or "found=nil")
            .. " " .. (found and modDataState(found) or ""))
    end)
    if not ok then
        probeLog("pickup error=" .. tostring(err))
    end
end

local function probeAttachedShell(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    if not isProbeGun(weapon) then
        probeLog("shell skipped: primary is not ProbeGun")
        return
    end
    local ok, err = pcall(function()
        local shell = weapon:getWeaponPart(PART_TYPE)
        if not shell then
            probeLog("shell skipped: no attached part")
            return
        end
        local shellId = shell:getID()
        probeLog("shell state fullType=" .. tostring(shell:getFullType())
            .. " id=" .. tostring(shellId)
            .. " container=" .. tostring(shell:getContainer() and shell:getContainer():getType() or "nil")
            .. " inInventory=" .. tostring(playerObj:getInventory():contains(shell))
            .. " idLookup=" .. probeInventoryIdLookup(playerObj, shell)
            .. " modData=" .. modDataState(shell))
    end)
    if not ok then
        probeLog("shell error=" .. tostring(err))
    end
end

local function probeClearParts(playerObj)
    local weapon = playerObj:getPrimaryHandItem()
    if not isProbeGun(weapon) then
        probeLog("parts clear skipped: primary is not ProbeGun")
        return
    end
    local ok, err = pcall(function()
        local parts = weapon:getAllWeaponParts()
        local snapshot = {}
        if parts then
            for i = 0, parts:size() - 1 do
                table.insert(snapshot, parts:get(i))
            end
        end
        local addedCount = 0
        for _, part in ipairs(snapshot) do
            weapon:detachWeaponPart(playerObj, part)
            if playerObj:getInventory():AddItem(part) ~= nil then
                addedCount = addedCount + 1
            end
        end
        probeLog("parts clear count=" .. tostring(#snapshot)
            .. " addedBack=" .. tostring(addedCount)
            .. " " .. probePartSlotSummary(weapon))
    end)
    if not ok then
        probeLog("parts clear error=" .. tostring(err))
    end
end

local function probeToolAndElectric(playerObj)
    local ok, err = pcall(function()
        local level = playerObj:getPerkLevel(Perks.Electricity)
        local sandboxValue = "nil"
        local okSandbox, sandboxResult = pcall(function()
            local option = getSandboxOptions():getOptionByName("IgstrelElectricityThreshold")
            if option then
                return tostring(option:getValue())
            end
            return "noOption"
        end)
        sandboxValue = okSandbox and sandboxResult or ("err:" .. tostring(sandboxResult))
        local existingOption = "nil"
        local okExisting, existingResult = pcall(function()
            local option = getSandboxOptions():getOptionByName("Zombies")
            return option and tostring(option:getValue()) or "noOption"
        end)
        existingOption = okExisting and existingResult or ("err:" .. tostring(existingResult))
        probeLog("tool electricity perkLevel=" .. tostring(level)
            .. " sandboxOption=" .. sandboxValue
            .. " sandboxExistingOption=" .. existingOption)

        local function predicateNotBroken(item)
            return not item:isBroken()
        end

        local inv = playerObj:getInventory()
        local normal = inv:getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)
        probeLog("tool screwdriver normal=" .. tostring(normal ~= nil)
            .. " type=" .. tostring(normal and normal:getFullType())
            .. " id=" .. tostring(normal and normal:getID()))

        local broken = inv:AddItem("Base.Screwdriver")
        if broken then
            broken:setCondition(0)
            local brokenId = broken:getID()
            local foundBroken = inv:getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)
            probeLog("tool screwdriver brokenSpawn id=" .. tostring(brokenId)
                .. " isBroken=" .. tostring(broken:isBroken())
                .. " foundByTagNotBroken=" .. tostring(foundBroken ~= nil)
                .. " foundId=" .. tostring(foundBroken and foundBroken:getID())
                .. " containsTagEvalRecurse=" .. tostring(inv:containsTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)))
            inv:Remove(broken)
        end

        if not normal then
            local plain = inv:AddItem("Base.Screwdriver")
            if plain then
                local foundPlain = inv:getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)
                probeLog("tool screwdriver plainSpawn id=" .. tostring(plain:getID())
                    .. " tag=" .. tostring(plain:hasTag(ItemTag.SCREWDRIVER))
                    .. " found=" .. tostring(foundPlain ~= nil)
                    .. " foundId=" .. tostring(foundPlain and foundPlain:getID()))
            else
                probeLog("tool screwdriver plainSpawn=false")
            end
        end

        local bag = inv:getFirstTypeRecurse("Base.Bag_Schoolbag")
        if bag then
            local bagContainer = bag:getItemContainer()
            local bagScrewdriver = bagContainer and bagContainer:getFirstTypeRecurse("Base.Screwdriver") or nil
            probeLog("tool bag screwdriver inBag=" .. tostring(bagScrewdriver ~= nil)
                .. " bagId=" .. tostring(bag:getID()))
            if not bagScrewdriver and bagContainer then
                local added = bagContainer:AddItem("Base.Screwdriver")
                probeLog("tool bag screwdriver spawned=" .. tostring(added ~= nil))
            end
            local inBagFound = inv:getFirstTagEvalRecurse(ItemTag.SCREWDRIVER, predicateNotBroken)
            probeLog("tool screwdriver recursiveFound=" .. tostring(inBagFound ~= nil)
                .. " foundId=" .. tostring(inBagFound and inBagFound:getID())
                .. " bagScrewdriverId=" .. tostring(bagScrewdriver and bagScrewdriver:getID()))
        else
            probeLog("tool bag absent")
        end
    end)
    if not ok then
        probeLog("tool error=" .. tostring(err))
    end
end

local probeStationUI = nil

local function probeStationWindowClass()
    if probeStationUI then
        return probeStationUI
    end
    probeStationUI = ISCollapsableWindow:derive("IgstrelProbeStationWindow")
    function probeStationUI:createChildren()
        ISCollapsableWindow.createChildren(self)
        self.list = ISScrollingListBox:new(10, self:titleBarHeight() + 8, self.width - 20, self.height - self:titleBarHeight() - 50)
        self.list:initialise()
        self.list:instantiate()
        self.list:setFont(UIFont.Small, 2)
        self.list.drawBorder = true
        self.list:addItem("row1: ProbeGun")
        self.list:addItem("row2: ProbePart")
        self.list:addItem("row3: ProbePartB")
        self:addChild(self.list)

        self.button = ISButton:new(10, self.height - 28, 100, 22, "PROBE OK", self, probeStationUI.onProbeOk)
        self.button:initialise()
        self.button:instantiate()
        self:addChild(self.button)
    end
    function probeStationUI:onProbeOk()
        probeLog("station ui button click listCount=" .. tostring(self.list.count)
            .. " selected=" .. tostring(self.list.selected))
    end
    function probeStationUI:close()
        probeLog("station ui close")
        self:removeFromUIManager()
    end
    function probeStationUI:new(x, y, width, height)
        local o = ISCollapsableWindow:new(x, y, width, height)
        setmetatable(o, self)
        self.__index = self
        o.title = "IGSTREL_PROBE station stub"
        o.resizable = false
        o.backgroundColor = {r=0.0, g=0.0, b=0.0, a=0.85}
        return o
    end
    return probeStationUI
end

local function probeOpenStationUI(playerObj)
    local ok, err = pcall(function()
        local cls = probeStationWindowClass()
        if not cls then
            probeLog("station ui error: class not created")
            return
        end
        local screenW = getCore():getScreenWidth()
        local screenH = getCore():getScreenHeight()
        local win = cls:new(math.max(0, (screenW - 360) / 2), math.max(0, (screenH - 300) / 2), 360, 300)
        win:initialise()
        win:addToUIManager()
        probeLog("station ui open=" .. tostring(win:getIsVisible())
            .. " x=" .. tostring(win.x) .. " y=" .. tostring(win.y)
            .. " listCount=" .. tostring(win.list and win.list.count)
            .. " button=" .. tostring(win.button ~= nil))
    end)
    if not ok then
        probeLog("station ui error=" .. tostring(err))
    end
end

local function probeWorldMenu(player, context, worldobjects, test)
    if test then
        return
    end
    local playerObj = getSpecificPlayer(player)
    if not playerObj then
        return
    end
    local worldCount = 0
    if worldobjects then
        worldCount = #worldobjects
    end
    local itemCount = 0
    local seen = {}
    for _, obj in ipairs(worldobjects or {}) do
        if instanceof(obj, "IsoWorldInventoryObject") and not seen[obj] then
            seen[obj] = true
            itemCount = itemCount + 1
        end
    end
    probeLog("world menu playerNum=" .. tostring(player)
        .. " worldObjects=" .. tostring(worldCount)
        .. " floorItems=" .. tostring(itemCount))
    context:addOption("IGSTREL_PROBE: open station stub", playerObj, probeOpenStationUI)
end

Events.OnFillWorldObjectContextMenu.Add(probeWorldMenu)

local function probeNetSelfTest(playerObj)
    local ok, err = pcall(function()
        local hasSendClient = type(sendClientCommand) == "function"
        local hasSendServer = type(sendServerCommand) == "function"
        probeLog("net self isClient=" .. tostring(isClient())
            .. " isServer=" .. tostring(isServer())
            .. " sendClientCommand=" .. tostring(hasSendClient)
            .. " sendServerCommand=" .. tostring(hasSendServer))
        if isClient() then
            sendClientCommand(playerObj, "IgstrelProbe", "probe", { text = "hello-from-client", value = 7 })
            probeLog("net self sent client command module=IgstrelProbe command=probe")
        else
            probeLog("net self skipped: not client (SP)")
        end
    end)
    if not ok then
        probeLog("net self error=" .. tostring(err))
    end
end

-- Server side of the roundtrip lives in media/lua/server/igstrelprobeserver.lua
-- (dedicated server does not load client/ files).
if isClient() then
    Events.OnServerCommand.Add(function(module, command, args)
        if module ~= "IgstrelProbe" then
            return
        end
        probeLog("net client got server command=" .. tostring(command)
            .. " text=" .. tostring(args and args.text)
            .. " value=" .. tostring(args and args.value))
    end)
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
            probeLog("inventory ProbeGun " .. probeItemState(item)
                .. " " .. modDataState(item)
                .. " container=" .. tostring(item:getContainer() and item:getContainer():getType() or "nil"))
        elseif isProbePart(item) then
            parts = parts + 1
            probeLog("inventory ProbePart " .. probeItemState(item)
                .. " " .. modDataState(item)
                .. " container=" .. tostring(item:getContainer() and item:getContainer():getType() or "nil"))
        elseif isProbeItemContainer(item) then
            probeLog("inventory container " .. tostring(item:getFullType())
                .. " id=" .. tostring(item:getID()))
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

        local okRec, recursiveGun = pcall(function()
            return player:getInventory():getFirstTypeRecurse(PROBE_GUN)
        end)
        if okRec and recursiveGun then
            probeLog("OnGameStart probe recursive gun " .. probeItemState(recursiveGun)
                .. " " .. modDataState(recursiveGun)
                .. " container=" .. tostring(recursiveGun:getContainer() and recursiveGun:getContainer():getType() or "nil"))
        else
            probeLog("OnGameStart probe recursive gun=nil")
        end

        local square = player:getCurrentSquare()
        if square then
            local worldObjects = square:getWorldObjects()
            local floorGuns = 0
            for i = 0, worldObjects:size() - 1 do
                local worldObj = worldObjects:get(i)
                local floorItem = worldObj and worldObj.getItem and worldObj:getItem() or nil
                if isProbeGun(floorItem) then
                    floorGuns = floorGuns + 1
                    probeLog("OnGameStart floor ProbeGun " .. probeItemState(floorItem)
                        .. " " .. modDataState(floorItem))
                end
            end
            probeLog("OnGameStart floor probe guns=" .. tostring(floorGuns))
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
    local menuHasProbeBag = false
    for _, item in ipairs(actualItems) do
        if item and item:getFullType() == "Base.Bag_Schoolbag" then
            menuHasProbeBag = true
            break
        end
    end
    if isProbeGun(primary) or menuHasProbeGun or menuHasProbeBag then
        context:addOption("IGSTREL_PROBE: write Igstrel state", playerObj, probeWriteState)
        context:addOption("IGSTREL_PROBE: print Igstrel state", playerObj, probePrintState)
        context:addOption("IGSTREL_PROBE: attach/detach part", playerObj, probeTogglePart)
        context:addOption("IGSTREL_PROBE: attach/detach partB", playerObj, probeTogglePartB)
        context:addOption("IGSTREL_PROBE: attached part state", playerObj, probeAttachedShell)
        context:addOption("IGSTREL_PROBE: clear parts", playerObj, probeClearParts)
    end
    if primary ~= nil or menuHasProbeBag then
        context:addOption("IGSTREL_PROBE: print inventory probe items", playerObj, probePrintInventory)
    end
    if menuHasProbeGun or menuHasProbeBag then
        context:addOption("IGSTREL_PROBE: move ProbeGun to bag", playerObj, probeBagStorage)
        context:addOption("IGSTREL_PROBE: return ProbeGun from bag", playerObj, probeBagReturn)
        context:addOption("IGSTREL_PROBE: drop ProbeGun", playerObj, probeDropWeapon)
        context:addOption("IGSTREL_PROBE: pickup ProbeGun", playerObj, probePickupWeapon)
    end
    context:addOption("IGSTREL_PROBE: add+equip ProbeGun", playerObj, probeSpawnAndEquipGun)
    context:addOption("IGSTREL_PROBE: add ProbeGun", playerObj, probeSpawnGun)
    context:addOption("IGSTREL_PROBE: add ProbeItem", playerObj, probeSpawnItem, PROBE_ITEM)
    context:addOption("IGSTREL_PROBE: block shot = " .. tostring(probeBlockShot), playerObj, probeToggleBlock)
    context:addOption("IGSTREL_PROBE: custom shot = " .. tostring(probeCustomShot), playerObj, probeToggleCustomShot)
    context:addOption("IGSTREL_PROBE: hide reload = " .. tostring(probeHideReload), playerObj, probeToggleHideReload)
    context:addOption("IGSTREL_PROBE: tool + electricity test", playerObj, probeToolAndElectric)
    context:addOption("IGSTREL_PROBE: open station stub UI", playerObj, probeOpenStationUI)
    context:addOption("IGSTREL_PROBE: net self test", playerObj, probeNetSelfTest)
end

Events.OnFillInventoryObjectContextMenu.Add(probeInventoryMenu)
