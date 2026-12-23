-- Nizshiy: Igstrel - bodies (M1 data skeleton; draft catalog from MODIFICATIONS 4.1).

IgstrelBodies = IgstrelBodies or {}

IgstrelBodies.LIST = {
    IgstrelBodyPistolStd = {
        id = "IgstrelBodyPistolStd",
        itemType = "NizshiyIgstrel.IgstrelBodyPistolStd",
        platform = "pistol",
        calibers = { "Pistol" },
        dualMagazine = false,
        allowRemoveLoadedMag = false,
        branches = { "emitter", "coil", "power", "stabilizer" },
    },
    IgstrelBodyPistolDual = {
        id = "IgstrelBodyPistolDual",
        itemType = "NizshiyIgstrel.IgstrelBodyPistolDual",
        platform = "pistol",
        calibers = { "Pistol" },
        dualMagazine = true,
        allowRemoveLoadedMag = true,
        branches = { "emitter", "coil", "power", "stabilizer", "dual" },
    },
    IgstrelBodyRifleStd = {
        id = "IgstrelBodyRifleStd",
        itemType = "NizshiyIgstrel.IgstrelBodyRifleStd",
        platform = "rifle",
        calibers = { "RifleA", "RifleB" },
        dualMagazine = false,
        allowRemoveLoadedMag = false,
        branches = { "emitter", "coil", "power", "stabilizer", "caliber" },
    },
    IgstrelBodyRifleDual = {
        id = "IgstrelBodyRifleDual",
        itemType = "NizshiyIgstrel.IgstrelBodyRifleDual",
        platform = "rifle",
        calibers = { "RifleA", "RifleB", "RifleC" },
        dualMagazine = true,
        allowRemoveLoadedMag = true,
        branches = { "emitter", "coil", "power", "stabilizer", "caliber", "dual" },
    },
}

function IgstrelBodies.get(bodyId)
    return IgstrelBodies.LIST[bodyId]
end

return IgstrelBodies
