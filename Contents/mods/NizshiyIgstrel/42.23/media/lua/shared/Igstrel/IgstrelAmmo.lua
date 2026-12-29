-- Nizshiy: Igstrel - ammo types, ammo effect parameters and ammo item mapping.
-- Every ammo type has the full set of effect parameters (EFFECT_DEFAULTS);
-- effects are disabled/neutral by default (0 / false / armorDamageScale = 1).
-- A type enables/overrides only the fields it needs in TYPES[typeId].effects,
-- or extends another type (extends = "Incendiary") and scales its values.
-- How to add a new ammo type / ammo items: docs/CONTENT_GUIDE.md §2.2,
-- docs/templates/ammo_entry.lua, docs/AMMO_EFFECTS_PLAN.md.

require "Igstrel/IgstrelCalibers"

IgstrelAmmo = IgstrelAmmo or {}

-- Full effect parameter set. All fields are optional per type.
IgstrelAmmo.EFFECT_DEFAULTS = {
    -- shot modifiers (applied temporarily to the weapon for one shot)
    damagePercent = 0,            -- % to MinDamage/MaxDamage on this shot
    pierceTargets = 0,            -- 0 = normal (1 target); >0 = pierce up to N targets
    pierceFromCaliber = false,    -- use IgstrelCalibers.LIST[caliber].piercingN when pierceTargets = 0
    knockdownPercent = 0,         -- % to KnockdownMod for this shot
    pushBackPercent = 0,          -- % to PushBackMod for this shot
    alwaysKnockdown = false,      -- force knockdown on hit for this shot

    -- armor
    armorIgnorePercent = 0,       -- 0..100, ignore this share of target armor
    armorDamageScale = 1,         -- damage multiplier at 0 armor (1 = off),
                                  -- linearly falls to 1.0 at 100% armor effective value
                                  -- (expansive bullets: > 1)

    -- sticking in the target
    stickChance = 0,              -- % chance to stick in a hit target
    stickSurviveChance = 0,       -- % chance that a stuck round survives in corpse loot

    -- ignition
    igniteChance = 0,             -- % chance to set the hit target on fire
    ignitePartBurn = false,       -- also burn the hit body part (setBurned)
    groundFireChance = 0,         -- % chance to start fire on the target's square

    -- explosion (0 radius = disabled)
    explosionRadius = 0,          -- cells (0..15)
    explosionDamagePercent = 0,   -- % of weapon damage to each target in radius
    explosionFalloff = true,      -- damage falls off from center to edge
    explosionKnockdownPercent = 0, -- % chance to knock down each target in radius
    explosionFireChance = 0,      -- % chance to ignite each target in radius
    explosionSound = "",          -- PZ sound name; empty = "explode"
}

-- Validation ranges for numeric parameters (IgstrelContent uses these).
IgstrelAmmo.EFFECT_RANGES = {
    damagePercent = { min = -90, max = 500 },
    pierceTargets = { min = 0, max = 10, integer = true },
    knockdownPercent = { min = -90, max = 500 },
    pushBackPercent = { min = -90, max = 500 },
    armorIgnorePercent = { min = 0, max = 100 },
    armorDamageScale = { min = 0, max = 5 },
    stickChance = { min = 0, max = 100 },
    stickSurviveChance = { min = 0, max = 100 },
    igniteChance = { min = 0, max = 100 },
    groundFireChance = { min = 0, max = 100 },
    explosionRadius = { min = 0, max = 15, integer = true },
    explosionDamagePercent = { min = 0, max = 500 },
    explosionKnockdownPercent = { min = 0, max = 100 },
    explosionFireChance = { min = 0, max = 100 },
}

IgstrelAmmo.EFFECT_BOOL_KEYS = {
    pierceFromCaliber = true,
    alwaysKnockdown = true,
    ignitePartBurn = true,
    explosionFalloff = true,
}

IgstrelAmmo.EFFECT_STRING_KEYS = {
    explosionSound = true,
}

IgstrelAmmo.TYPES = {
    Simple = {
        id = "Simple",
        nameKey = "IGUI_Igstrel_Ammo_Simple",
        effects = {
            stickChance = 60,
            stickSurviveChance = 35,
        },
    },
    Explosive = {
        id = "Explosive",
        nameKey = "IGUI_Igstrel_Ammo_Explosive",
        effects = {
            damagePercent = 10,
            stickChance = 100,
            stickSurviveChance = 50,
            explosionRadius = 2,
            explosionDamagePercent = 45,
            explosionKnockdownPercent = 80,
            explosionFireChance = 25,
        },
    },
    Incendiary = {
        id = "Incendiary",
        nameKey = "IGUI_Igstrel_Ammo_Incendiary",
        effects = {
            damagePercent = 10,
            igniteChance = 50,
        },
    },
    ArmorPiercing = {
        id = "ArmorPiercing",
        nameKey = "IGUI_Igstrel_Ammo_ArmorPiercing",
        effects = {
            damagePercent = -20,
            armorIgnorePercent = 100,
            pierceFromCaliber = true,
        },
    },
}

IgstrelAmmo.ORDER = { "Simple", "Explosive", "Incendiary", "ArmorPiercing" }

function IgstrelAmmo.get(typeId)
    if not typeId then
        return nil
    end
    return IgstrelAmmo.TYPES[typeId]
end

function IgstrelAmmo.isValid(typeId)
    return typeId ~= nil and IgstrelAmmo.TYPES[typeId] ~= nil
end

function IgstrelAmmo.getNameKey(typeId)
    local ammo = IgstrelAmmo.TYPES[typeId]
    return ammo and ammo.nameKey or nil
end

-- Add a new ammo type programmatically:
--   IgstrelAmmo.defineType("IncendiaryHeavy", {
--       nameKey = "IGUI_Igstrel_Ammo_IncendiaryHeavy",
--       extends = "Incendiary",
--       effects = { damagePercent = 15, igniteChance = 65 },
--       order = true,   -- append to ORDER (default true)
--   })
function IgstrelAmmo.defineType(typeId, def)
    if type(typeId) ~= "string" or typeId == "" or type(def) ~= "table" then
        return nil
    end
    local entry = {
        id = typeId,
        nameKey = def.nameKey,
        extends = def.extends,
        effects = def.effects,
    }
    IgstrelAmmo.TYPES[typeId] = entry
    if def.order ~= false then
        local exists = false
        for _, id in ipairs(IgstrelAmmo.ORDER) do
            if id == typeId then
                exists = true
                break
            end
        end
        if not exists then
            table.insert(IgstrelAmmo.ORDER, typeId)
        end
    end
    return entry
end

-- Resolve the effect chain (oldest ancestor first) and return the merged
-- effect table: defaults -> ancestors -> own effects.
function IgstrelAmmo.getEffects(typeId)
    local result = {}
    for key, value in pairs(IgstrelAmmo.EFFECT_DEFAULTS) do
        result[key] = value
    end
    if not typeId or not IgstrelAmmo.TYPES[typeId] then
        return result
    end
    local chain = {}
    local seen = {}
    local currentId = typeId
    while currentId do
        if seen[currentId] or not IgstrelAmmo.TYPES[currentId] then
            break
        end
        seen[currentId] = true
        table.insert(chain, 1, currentId)
        currentId = IgstrelAmmo.TYPES[currentId].extends
    end
    for _, id in ipairs(chain) do
        local entry = IgstrelAmmo.TYPES[id]
        if entry and type(entry.effects) == "table" then
            for key, value in pairs(entry.effects) do
                if IgstrelAmmo.EFFECT_DEFAULTS[key] ~= nil then
                    local default = IgstrelAmmo.EFFECT_DEFAULTS[key]
                    if type(default) == "number" and type(value) == "number" then
                        result[key] = value
                    elseif type(default) == "string" and type(value) == "string" then
                        result[key] = value
                    elseif type(default) == "boolean" and type(value) == "boolean" then
                        result[key] = value
                    end
                end
            end
        end
    end
    return result
end

-- Human-readable list of enabled effects for UI/logs.
-- Labels are translation keys passed to getText by the caller.
function IgstrelAmmo.describeEffects(typeId)
    local effects = IgstrelAmmo.getEffects(typeId)
    local parts = {}
    local function add(labelKey, value, kind)
        table.insert(parts, { labelKey = labelKey, value = value, kind = kind or "count" })
    end
    if effects.damagePercent ~= 0 then
        add("IGUI_Igstrel_Effect_Damage", effects.damagePercent, "signedPercent")
    end
    if effects.pierceTargets > 0 then
        add("IGUI_Igstrel_Effect_Pierce", effects.pierceTargets, "count")
    elseif effects.pierceFromCaliber then
        add("IGUI_Igstrel_Effect_Pierce", "caliber", "caliber")
    end
    if effects.armorIgnorePercent ~= 0 then
        add("IGUI_Igstrel_Effect_ArmorIgnore", effects.armorIgnorePercent, "percent")
    end
    if effects.armorDamageScale ~= 1 then
        add("IGUI_Igstrel_Effect_ArmorDamageScale", effects.armorDamageScale, "mult")
    end
    if effects.knockdownPercent ~= 0 then
        add("IGUI_Igstrel_Effect_Knockdown", effects.knockdownPercent, "signedPercent")
    end
    if effects.pushBackPercent ~= 0 then
        add("IGUI_Igstrel_Effect_PushBack", effects.pushBackPercent, "signedPercent")
    end
    if effects.alwaysKnockdown then
        add("IGUI_Igstrel_Effect_AlwaysKnockdown", true, "bool")
    end
    if effects.stickChance > 0 then
        add("IGUI_Igstrel_Effect_Stick", effects.stickChance, "percent")
    end
    if effects.igniteChance > 0 then
        add("IGUI_Igstrel_Effect_Ignite", effects.igniteChance, "percent")
    end
    if effects.groundFireChance > 0 then
        add("IGUI_Igstrel_Effect_GroundFire", effects.groundFireChance, "percent")
    end
    if effects.explosionRadius > 0 then
        add("IGUI_Igstrel_Effect_Explosion", effects.explosionRadius, "count")
    end
    return parts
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

-- Custom PZ AmmoType registered for a caliber in media/registries.lua, e.g.
-- "nizshiyigstrel:bullets_pistol". Every round type of that caliber shares it.
function IgstrelAmmo.getCaliberAmmoType(caliberId)
    if IgstrelCalibers ~= nil and IgstrelCalibers.getAmmoTypeId ~= nil then
        return IgstrelCalibers.getAmmoTypeId(caliberId)
    end
    return nil
end

-- True for any of our ammo items ("NizshiyIgstrel.IgstrelAmmo<Prefix><Type>").
function IgstrelAmmo.isAmmoItem(fullType)
    if type(fullType) ~= "string" or fullType == "" then
        return false
    end
    for caliberId, _ in pairs(IgstrelCalibers.LIST) do
        for _, typeId in ipairs(IgstrelAmmo.ORDER) do
            if IgstrelAmmo.getItemType(caliberId, typeId) == fullType then
                return true
            end
        end
    end
    return false
end

return IgstrelAmmo
