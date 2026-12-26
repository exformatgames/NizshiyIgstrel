-- Nizshiy: Igstrel - shared event hooks (Mod-1).
-- Wraps ISReloadWeaponAction.canShoot for Igstrel weapons and replaces the
-- vanilla onShoot listener on Events.OnWeaponSwingHitPoint with a dispatcher.
-- Idempotent: safe to call from both client and server entry points.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelShoot"
require "Igstrel/IgstrelImpact"

IgstrelHooks = IgstrelHooks or {}

function IgstrelHooks.install()
    if IgstrelHooks.installed then
        return
    end
    IgstrelHooks.installed = true

    require "TimedActions/ISReloadWeaponAction"

    local vanillaCanShoot = ISReloadWeaponAction.canShoot
    ISReloadWeaponAction.canShoot = function(player, weapon)
        if IgstrelState.isWeapon(weapon) then
            local ok, reason = IgstrelShoot.canFire(weapon)
            if IgstrelConfig.DEBUG and not ok then
                IgstrelConfig.log("canShoot=false weapon=" .. tostring(weapon:getFullType())
                    .. " reason=" .. tostring(reason))
            end
            return ok
        end
        return vanillaCanShoot(player, weapon)
    end

    local vanillaOnShoot = ISReloadWeaponAction.onShoot
    if Events and Events.OnWeaponSwingHitPoint and Events.OnWeaponSwingHitPoint.Remove then
        Events.OnWeaponSwingHitPoint.Remove(vanillaOnShoot)
    end
    Events.OnWeaponSwingHitPoint.Add(function(player, weapon)
        if IgstrelState.isWeapon(weapon) then
            IgstrelShoot.onWeaponSwingHitPoint(player, weapon)
        else
            vanillaOnShoot(player, weapon)
        end
    end)

    if Events and Events.OnHitZombie and Events.OnHitZombie.Add then
        Events.OnHitZombie.Add(function(zombie, wielder, bodyPart, weapon)
            if IgstrelState.isWeapon(weapon) and IgstrelImpact ~= nil
                and type(IgstrelImpact.onHitZombie) == "function" then
                IgstrelImpact.onHitZombie(zombie, wielder, bodyPart, weapon)
            end
        end)
    end

    if Events and Events.OnWeaponHitCharacter and Events.OnWeaponHitCharacter.Add then
        Events.OnWeaponHitCharacter.Add(function(attacker, target, weapon, damage)
            if IgstrelState.isWeapon(weapon) then
                IgstrelShoot.log("hit attacker=" .. tostring(attacker)
                    .. " target=" .. tostring(target)
                    .. " damage=" .. tostring(damage)
                    .. " weapon=" .. tostring(weapon:getFullType()))
                if IgstrelImpact ~= nil and type(IgstrelImpact.onHit) == "function" then
                    IgstrelImpact.onHit(attacker, target, weapon, damage)
                end
            end
        end)
    end

    if Events and Events.OnPlayerAttackFinished and Events.OnPlayerAttackFinished.Add then
        Events.OnPlayerAttackFinished.Add(function(player, weapon)
            if IgstrelState.isWeapon(weapon) and IgstrelImpact ~= nil
                and type(IgstrelImpact.onAttackFinished) == "function" then
                IgstrelImpact.onAttackFinished(player, weapon)
            end
        end)
    end

    if Events and Events.OnTick and Events.OnTick.Add then
        Events.OnTick.Add(function()
            if IgstrelImpact ~= nil and type(IgstrelImpact.onTick) == "function" then
                IgstrelImpact.onTick()
            end
        end)
    end

    -- X (rack key): for our weapons only unjam a jammed weapon (vanilla behaviour);
    -- fire-mode cycling on Shift+X comes with the fireModes feature.
    if Events and Events.OnPressRackButton and Events.OnPressRackButton.Add then
        local vanillaRack = ISReloadWeaponAction.OnPressRackButton
        if Events.OnPressRackButton.Remove then
            Events.OnPressRackButton.Remove(vanillaRack)
        end
        Events.OnPressRackButton.Add(function(player, gun, shift)
            if not IgstrelState.isWeapon(gun) then
                vanillaRack(player, gun, shift)
                return
            end
            local jammed = gun:isJammed() and true or false
            IgstrelShoot.log("rackKey weapon=" .. tostring(gun:getFullType())
                .. " jammed=" .. tostring(jammed)
                .. " shift=" .. tostring(shift))
            if jammed then
                vanillaRack(player, gun, shift)
            elseif shift and gun:isSelectFire() then
                vanillaRack(player, gun, shift)
                local newMode = nil
                if type(gun.getFireMode) == "function" then
                    local okMode, value = pcall(function()
                        return gun:getFireMode()
                    end)
                    if okMode then
                        newMode = value
                    end
                end
                if (newMode == "Single" or newMode == "Auto")
                    and IgstrelClient ~= nil and type(IgstrelClient.sendCommand) == "function" then
                    IgstrelClient.sendCommand(player, "setFireMode", {
                        weaponId = gun:getID(),
                        mode = newMode,
                    })
                end
            end
        end)
    end

    -- R (reload key): for our weapons start the timed magazine swap action.
    -- Vanilla reload is disabled for our weapons elsewhere; other weapons are
    -- handled by the vanilla listener.
    if Events and Events.OnPressReloadButton and Events.OnPressReloadButton.Add then
        Events.OnPressReloadButton.Add(function(player, gun)
            if not IgstrelState.isWeapon(gun) then
                return
            end
            local okRequire = pcall(require, "Igstrel/IgstrelActions")
            if not okRequire or ISIgstrelReloadAction == nil or ISTimedActionQueue == nil then
                IgstrelShoot.log("reloadKey error: timed action unavailable")
                return
            end
            ISTimedActionQueue.add(ISIgstrelReloadAction:new(player, gun))
        end)
    end

    IgstrelConfig.log("hooks installed isClient=" .. tostring(isClient())
        .. " isServer=" .. tostring(isServer()))
end

return IgstrelHooks
