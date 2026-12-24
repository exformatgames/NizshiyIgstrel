-- Nizshiy: Igstrel - bodies (M1 data skeleton; draft catalog from MODIFICATIONS 4.1).
-- How to add a new body (entry, script, icon, translations, catalog/loot): docs/CONTENT_GUIDE.md.

IgstrelBodies = IgstrelBodies or {}

IgstrelBodies.LIST = {
    IgstrelBodyPistolStd = {
        id = "IgstrelBodyPistolStd",
        nameKey = "IGUI_Igstrel_Body_PistolStd",
        itemType = "NizshiyIgstrel.IgstrelBodyPistolStd",
        platform = "pistol",
        calibers = { "Pistol" },
        dualMagazine = false,
        allowRemoveLoadedMag = false,
        branches = { "emitter", "coil", "power", "stabilizer" },
    },
    IgstrelBodyPistolDual = {
        id = "IgstrelBodyPistolDual",
        nameKey = "IGUI_Igstrel_Body_PistolDual",
        itemType = "NizshiyIgstrel.IgstrelBodyPistolDual",
        platform = "pistol",
        calibers = { "Pistol" },
        dualMagazine = true,
        allowRemoveLoadedMag = true,
        branches = { "emitter", "coil", "power", "stabilizer", "dual" },
    },
    IgstrelBodyRifleStd = {
        id = "IgstrelBodyRifleStd",
        nameKey = "IGUI_Igstrel_Body_RifleStd",
        itemType = "NizshiyIgstrel.IgstrelBodyRifleStd",
        platform = "rifle",
        calibers = { "RifleA", "RifleB" },
        dualMagazine = false,
        allowRemoveLoadedMag = false,
        branches = { "emitter", "coil", "power", "stabilizer", "caliber" },
    },
    IgstrelBodyRifleDual = {
        id = "IgstrelBodyRifleDual",
        nameKey = "IGUI_Igstrel_Body_RifleDual",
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
