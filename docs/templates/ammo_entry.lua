-- ШАБЛОН: новый тип патронов (эффекты — универсальные параметры, все необязательны).
-- У любого типа есть полный набор полей effects (см. IgstrelAmmo.EFFECT_DEFAULTS и
-- docs/AMMO_EFFECTS_PLAN.md); по умолчанию они выключены/нейтральны:
--   damagePercent = 0, pierceTargets = 0, pierceFromCaliber = false,
--   knockdownPercent = 0, pushBackPercent = 0, alwaysKnockdown = false,
--   armorIgnorePercent = 0, armorDamageScale = 1,
--   stickChance = 0, stickSurviveChance = 0,
--   igniteChance = 0, ignitePartBurn = false, groundFireChance = 0,
--   explosionRadius = 0, explosionDamagePercent = 0, explosionFalloff = true,
--   explosionKnockdownPercent = 0, explosionFireChance = 0, explosionSound = "".
-- Шаги:
-- 1) IgstrelAmmo.lua: добавьте тип в IgstrelAmmo.ORDER и запись в TYPES (или вызовите
--    IgstrelAmmo.defineType("Name", { nameKey = ..., extends = "Incendiary", effects = {...} })).
-- 2) IG_UI.json (RU/EN): IGUI_Igstrel_Ammo_<Name>.
-- 3) igstrel_items.txt: предметы IgstrelAmmo<Prefix><Name> для каждого калибра
--    (см. docs/templates/item_scripts.txt), иконка Item_IgstrelAmmo<Name>.png (можно
--    переиспользовать общую: Icon = IgstrelAmmoSimple/Explosive/...).
-- 4) ItemName.json (RU/EN): NizshiyIgstrel.IgstrelAmmo<Prefix><Name>.
-- 5) По желанию: IgstrelEconomy.CATALOG (цена), NizshiyIgstrel_Distributions.lua (лут).
-- Эффекты подключаются автоматически (IgstrelImpact) по полям effects.

-- Пример: новый тип, наследующий «Зажигательный» и меняющий только урон и шанс поджога.
IgstrelAmmoEntry = {
    id = "IncendiaryHeavy",
    nameKey = "IGUI_Igstrel_Ammo_IncendiaryHeavy",
    extends = "Incendiary",
    effects = {
        damagePercent = 15,   -- сильнее базового Incendiary (+10)
        igniteChance = 65,    -- выше шанс поджога (было 50)
        groundFireChance = 10,
    },
}

-- Пример: экспансивные пули — высокий урон по целям без брони, обычный по броне.
-- armorDamageScale = множитель урона при нулевой броне (1 = выключено);
-- линейно падает к 1 при 100% брони. armorIgnorePercent снижает учитываемую броню.
IgstrelAmmoExpansive = {
    id = "Expansive",
    nameKey = "IGUI_Igstrel_Ammo_Expansive",
    effects = {
        damagePercent = -10,
        armorDamageScale = 2.0,     -- x2 по голой цели, x1 по полной броне
    },
}

-- Пример: полный набор с взрывом и поджогом (все поля опциональны).
IgstrelAmmoFull = {
    id = "Thermite",
    nameKey = "IGUI_Igstrel_Ammo_Thermite",
    effects = {
        damagePercent = 5,
        pierceTargets = 2,
        armorIgnorePercent = 25,
        armorDamageScale = 1.2,
        knockdownPercent = 10,
        pushBackPercent = 10,
        alwaysKnockdown = false,
        stickChance = 30,
        stickSurviveChance = 50,
        igniteChance = 100,
        ignitePartBurn = true,
        groundFireChance = 40,
        explosionRadius = 1,
        explosionDamagePercent = 20,
        explosionFalloff = true,
        explosionKnockdownPercent = 50,
        explosionFireChance = 50,
        explosionSound = "explode",
    },
}

-- Программное добавление типа (альтернатива ручной записи в ORDER/TYPES):
-- IgstrelAmmo.defineType("IncendiaryHeavy", {
--     nameKey = "IGUI_Igstrel_Ammo_IncendiaryHeavy",
--     extends = "Incendiary",
--     effects = { damagePercent = 15, igniteChance = 65 },
-- })
