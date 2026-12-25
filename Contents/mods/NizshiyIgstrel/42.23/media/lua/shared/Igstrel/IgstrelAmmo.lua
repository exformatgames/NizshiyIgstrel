-- Nizshiy: Igstrel - ammo types and ammo item mapping (Mod-1 data skeleton).
-- How to add a new ammo type / ammo items for a caliber: docs/CONTENT_GUIDE.md.

require "Igstrel/IgstrelCalibers"

IgstrelAmmo = IgstrelAmmo or {}

IgstrelAmmo.TYPES = {
    Simple = { id = "Simple", nameKey = "IGUI_Igstrel_Ammo_Simple" },
    Explosive = { id = "Explosive", nameKey = "IGUI_Igstrel_Ammo_Explosive" },
    Incendiary = { id = "Incendiary", nameKey = "IGUI_Igstrel_Ammo_Incendiary" },
    ArmorPiercing = { id = "ArmorPiercing", nameKey = "IGUI_Igstrel_Ammo_ArmorPiercing" },
}

IgstrelAmmo.ORDER = { "Simple", "Explosive", "Incendiary", "ArmorPiercing" }

function IgstrelAmmo.get(typeId)
    if not typeId then
        return nil
    end
    return IgstrelAmmo.TYPES[typeId]
end

function IgstrelAmmo.getNameKey(typeId)
    local ammo = IgstrelAmmo.TYPES[typeId]
    return ammo and ammo.nameKey or nil
end

-- Full item type for a caliber + ammo type pair, e.g.
-- ("Pistol", "Simple") -> "NizshiyIgstrel.IgstrelAmmoPistolSimple".
function IgstrelAmmo.getItemType(caliberId, typeId)
    if not IgstrelAmmo.TYPES[typeId] then
        return nil
    end
    local prefix = nil
    if IgstrelCalibers ~= nil and IgstrelCalibers.ammoPrefix ~= nil then
        prefix = IgstrelCalibers.ammoPrefix(caliberId)
    end
    if not prefix then
        return nil
    end
    return "NizshiyIgstrel.IgstrelAmmo" .. prefix .. typeId
end

return IgstrelAmmo
