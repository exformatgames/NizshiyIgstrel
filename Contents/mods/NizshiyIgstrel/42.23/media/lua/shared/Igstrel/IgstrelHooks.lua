-- Nizshiy: Igstrel - shared event hooks (Mod-1).
-- Wraps ISReloadWeaponAction.canShoot for Igstrel weapons and replaces the
-- vanilla onShoot listener on Events.OnWeaponSwingHitPoint with a dispatcher.
-- Idempotent: safe to call from both client and server entry points.

require "Igstrel/IgstrelConfig"
require "Igstrel/IgstrelState"
require "Igstrel/IgstrelShoot"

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

    if Events and Events.OnWeaponHitCharacter and Events.OnWeaponHitCharacter.Add then
        Events.OnWeaponHitCharacter.Add(function(attacker, target, weapon, damage)
            if IgstrelState.isWeapon(weapon) then
                IgstrelShoot.log("hit attacker=" .. tostring(attacker)
                    .. " target=" .. tostring(target)
                    .. " damage=" .. tostring(damage)
                    .. " weapon=" .. tostring(weapon:getFullType()))
            end
        end)
    end

    IgstrelConfig.log("hooks installed isClient=" .. tostring(isClient())
        .. " isServer=" .. tostring(isServer()))
end

return IgstrelHooks
