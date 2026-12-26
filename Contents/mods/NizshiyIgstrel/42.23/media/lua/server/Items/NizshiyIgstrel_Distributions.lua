-- Nizshiy: Igstrel - loot distribution (Mod-4, variant A).
-- Adds weapons, magazines, ammo (all calibers/types), batteries, bodies, mods and
-- the station item to targeted vanilla containers. Weights are draft balance data.

require "Items/ProceduralDistributions"

local function addItem(containerName, itemType, weight)
    if not ProceduralDistributions or not ProceduralDistributions.list then
        return
    end
    local container = ProceduralDistributions.list[containerName]
    if not container or not container.items then
        return
    end
    table.insert(container.items, itemType)
    table.insert(container.items, weight)
end

local function addEntries(containerName, entries)
    for _, entry in ipairs(entries) do
        addItem(containerName, entry[1], entry[2])
    end
end

local PISTOL_AMMO = {
    "NizshiyIgstrel.IgstrelAmmoPistolSimple",
    "NizshiyIgstrel.IgstrelAmmoPistolExplosive",
    "NizshiyIgstrel.IgstrelAmmoPistolIncendiary",
    "NizshiyIgstrel.IgstrelAmmoPistolArmorPiercing",
}
local RIFLE_A_AMMO = {
    "NizshiyIgstrel.IgstrelAmmoRifleASimple",
    "NizshiyIgstrel.IgstrelAmmoRifleAExplosive",
    "NizshiyIgstrel.IgstrelAmmoRifleAIncendiary",
    "NizshiyIgstrel.IgstrelAmmoRifleAArmorPiercing",
}
local RIFLE_B_AMMO = {
    "NizshiyIgstrel.IgstrelAmmoRifleBSimple",
    "NizshiyIgstrel.IgstrelAmmoRifleBExplosive",
    "NizshiyIgstrel.IgstrelAmmoRifleBIncendiary",
    "NizshiyIgstrel.IgstrelAmmoRifleBArmorPiercing",
}
local RIFLE_C_AMMO = {
    "NizshiyIgstrel.IgstrelAmmoRifleCSimple",
    "NizshiyIgstrel.IgstrelAmmoRifleCExplosive",
    "NizshiyIgstrel.IgstrelAmmoRifleCIncendiary",
    "NizshiyIgstrel.IgstrelAmmoRifleCArmorPiercing",
}

local function addAmmo(containerName, ammoList, weight)
    for _, itemType in ipairs(ammoList) do
        addItem(containerName, itemType, weight)
    end
end

-- Gun store: pistols
addEntries("GunStorePistols", {
    { "NizshiyIgstrel.Igstrel", 6 },
    { "NizshiyIgstrel.IgstrelMagPistol", 10 },
    { "NizshiyIgstrel.IgstrelMagPistolExt", 3 },
    { "NizshiyIgstrel.IgstrelBodyPistolStd", 6 },
    { "NizshiyIgstrel.IgstrelBodyPistolDual", 3 },
    { "NizshiyIgstrel.IgstrelBattery15", 4 },
    { "NizshiyIgstrel.IgstrelBattery30", 3 },
    { "NizshiyIgstrel.IgstrelModEmitterTuned", 2 },
    { "NizshiyIgstrel.IgstrelModEmitterEco", 2 },
    { "NizshiyIgstrel.IgstrelModCoilEfficient", 2 },
    { "NizshiyIgstrel.IgstrelModStabilizer", 2 },
    { "NizshiyIgstrel.IgstrelModMuzzle", 2 },
    { "NizshiyIgstrel.IgstrelModScope", 2 },
})
addAmmo("GunStorePistols", PISTOL_AMMO, 8)

-- Gun store: rifles
addEntries("GunStoreRifles", {
    { "NizshiyIgstrel.IgstrelMk2", 4 },
    { "NizshiyIgstrel.IgstrelMagRifleA", 8 },
    { "NizshiyIgstrel.IgstrelMagRifleAExt", 3 },
    { "NizshiyIgstrel.IgstrelMagRifleB", 4 },
    { "NizshiyIgstrel.IgstrelMagRifleC", 2 },
    { "NizshiyIgstrel.IgstrelBodyRifleStd", 5 },
    { "NizshiyIgstrel.IgstrelBodyRifleDual", 2 },
    { "NizshiyIgstrel.IgstrelModEmitterTuned", 2 },
    { "NizshiyIgstrel.IgstrelModCoilOverdrive", 1 },
    { "NizshiyIgstrel.IgstrelModCaliberRifleB", 2 },
    { "NizshiyIgstrel.IgstrelModCaliberRifleC", 1 },
    { "NizshiyIgstrel.IgstrelModStabilizer", 2 },
    { "NizshiyIgstrel.IgstrelModMuzzle", 2 },
    { "NizshiyIgstrel.IgstrelModScope", 2 },
    { "NizshiyIgstrel.IgstrelModStock", 2 },
})
addAmmo("GunStoreRifles", RIFLE_A_AMMO, 6)
addAmmo("GunStoreRifles", RIFLE_B_AMMO, 4)
addAmmo("GunStoreRifles", RIFLE_C_AMMO, 2)

-- Gun store: magazines and ammo
addEntries("GunStoreMagsAmmo", {
    { "NizshiyIgstrel.IgstrelMagPistol", 10 },
    { "NizshiyIgstrel.IgstrelMagPistolExt", 4 },
    { "NizshiyIgstrel.IgstrelMagRifleA", 10 },
    { "NizshiyIgstrel.IgstrelMagRifleAExt", 4 },
    { "NizshiyIgstrel.IgstrelMagRifleB", 6 },
    { "NizshiyIgstrel.IgstrelMagRifleC", 3 },
    { "NizshiyIgstrel.IgstrelBattery15", 5 },
    { "NizshiyIgstrel.IgstrelBattery30", 4 },
    { "NizshiyIgstrel.IgstrelBattery45", 2 },
    { "NizshiyIgstrel.IgstrelModBatteryHotSwap", 1 },
    { "NizshiyIgstrel.IgstrelModEmitterAP", 1 },
    { "NizshiyIgstrel.IgstrelModMuzzle", 2 },
    { "NizshiyIgstrel.IgstrelModScope", 2 },
    { "NizshiyIgstrel.IgstrelModStock", 2 },
    { "NizshiyIgstrel.IgstrelStation", 2 },
})
addAmmo("GunStoreMagsAmmo", PISTOL_AMMO, 12)
addAmmo("GunStoreMagsAmmo", RIFLE_A_AMMO, 10)
addAmmo("GunStoreMagsAmmo", RIFLE_B_AMMO, 6)
addAmmo("GunStoreMagsAmmo", RIFLE_C_AMMO, 3)

-- Police storage
addEntries("PoliceStorageGuns", {
    { "NizshiyIgstrel.Igstrel", 8 },
    { "NizshiyIgstrel.IgstrelMagPistol", 10 },
    { "NizshiyIgstrel.IgstrelMagPistolExt", 3 },
    { "NizshiyIgstrel.IgstrelBodyPistolStd", 4 },
    { "NizshiyIgstrel.IgstrelBodyPistolDual", 2 },
    { "NizshiyIgstrel.IgstrelStation", 1 },
})
addAmmo("PoliceStorageGuns", PISTOL_AMMO, 8)

-- Army storage: weapons
addEntries("ArmyStorageGuns", {
    { "NizshiyIgstrel.IgstrelMk2", 6 },
    { "NizshiyIgstrel.IgstrelMagRifleA", 8 },
    { "NizshiyIgstrel.IgstrelMagRifleAExt", 3 },
    { "NizshiyIgstrel.IgstrelMagRifleB", 6 },
    { "NizshiyIgstrel.IgstrelMagRifleC", 3 },
    { "NizshiyIgstrel.IgstrelBodyRifleStd", 5 },
    { "NizshiyIgstrel.IgstrelBodyRifleDual", 3 },
    { "NizshiyIgstrel.IgstrelBattery30", 4 },
    { "NizshiyIgstrel.IgstrelBattery45", 3 },
    { "NizshiyIgstrel.IgstrelModEmitterAP", 2 },
    { "NizshiyIgstrel.IgstrelModCaliberRifleB", 2 },
    { "NizshiyIgstrel.IgstrelModCaliberRifleC", 1 },
    { "NizshiyIgstrel.IgstrelModBatteryHotSwap", 2 },
    { "NizshiyIgstrel.IgstrelModMuzzle", 2 },
    { "NizshiyIgstrel.IgstrelModScope", 2 },
    { "NizshiyIgstrel.IgstrelModStock", 2 },
    { "NizshiyIgstrel.IgstrelStation", 1 },
})
addAmmo("ArmyStorageGuns", RIFLE_A_AMMO, 8)
addAmmo("ArmyStorageGuns", RIFLE_B_AMMO, 6)
addAmmo("ArmyStorageGuns", RIFLE_C_AMMO, 3)

-- Army storage: ammunition
addEntries("ArmyStorageAmmunition", {
    { "NizshiyIgstrel.IgstrelMagPistol", 4 },
    { "NizshiyIgstrel.IgstrelMagRifleA", 6 },
    { "NizshiyIgstrel.IgstrelMagRifleB", 4 },
    { "NizshiyIgstrel.IgstrelMagRifleC", 2 },
})
addAmmo("ArmyStorageAmmunition", PISTOL_AMMO, 10)
addAmmo("ArmyStorageAmmunition", RIFLE_A_AMMO, 12)
addAmmo("ArmyStorageAmmunition", RIFLE_B_AMMO, 8)
addAmmo("ArmyStorageAmmunition", RIFLE_C_AMMO, 4)

return {}
