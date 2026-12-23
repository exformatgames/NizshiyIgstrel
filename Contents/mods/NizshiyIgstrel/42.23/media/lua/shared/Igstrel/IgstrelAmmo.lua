-- Nizshiy: Igstrel - ammo types (M1 data skeleton).

IgstrelAmmo = IgstrelAmmo or {}

IgstrelAmmo.TYPES = {
    Simple = { id = "Simple", nameKey = "IGUI_Igstrel_Ammo_Simple" },
    Explosive = { id = "Explosive", nameKey = "IGUI_Igstrel_Ammo_Explosive" },
    Incendiary = { id = "Incendiary", nameKey = "IGUI_Igstrel_Ammo_Incendiary" },
    ArmorPiercing = { id = "ArmorPiercing", nameKey = "IGUI_Igstrel_Ammo_ArmorPiercing" },
}

IgstrelAmmo.ORDER = { "Simple", "Explosive", "Incendiary", "ArmorPiercing" }

function IgstrelAmmo.get(typeId)
    return IgstrelAmmo.TYPES[typeId]
end

return IgstrelAmmo
