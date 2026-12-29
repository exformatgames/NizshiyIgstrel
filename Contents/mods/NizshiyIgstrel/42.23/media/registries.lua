-- Nizshiy: Igstrel - custom PZ AmmoType per caliber (executed before scripts load).
-- One registered AmmoType represents the caliber as a whole; concrete round
-- types (Simple/Explosive/Incendiary/ArmorPiercing) are tracked by IgstrelAmmo.
-- The item key is the base "Simple" ammo item, so vanilla tooltips/CreateItem
-- resolve to a real item. Pack calibers register their own AmmoType in the
-- pack's media/registries.lua using the same id convention:
--   nizshiyigstrel:bullets_<ammoPrefix in snake_case>
if AmmoType ~= nil and type(AmmoType.register) == "function" then
    AmmoType.register("nizshiyigstrel:bullets_pistol", "NizshiyIgstrel.IgstrelAmmoPistolSimple")
    AmmoType.register("nizshiyigstrel:bullets_rifle_a", "NizshiyIgstrel.IgstrelAmmoRifleASimple")
    AmmoType.register("nizshiyigstrel:bullets_rifle_b", "NizshiyIgstrel.IgstrelAmmoRifleBSimple")
    AmmoType.register("nizshiyigstrel:bullets_rifle_c", "NizshiyIgstrel.IgstrelAmmoRifleCSimple")
end
