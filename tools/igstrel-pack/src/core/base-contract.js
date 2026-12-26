/**
 * Snapshot of the base mod's v2 data contract used for offline validation.
 *
 * Keep in sync with:
 *   Contents/mods/NizshiyIgstrel/42.23/media/lua/shared/Igstrel/
 *   Contents/mods/NizshiyIgstrel/42.23/media/scripts/igstrel_items.txt
 *   Contents/mods/NizshiyIgstrel/common/media/textures/
 *
 * The snapshot lets the compiler validate references without the game or a
 * base mod checkout. In-game validation and the optional --base check remain
 * the final authority.
 */

const BASE_MOD_ID = "NizshiyIgstrel";

const MOD_IDS = [
    "IgstrelModEmitterTuned",
    "IgstrelModEmitterEco",
    "IgstrelModEmitterAP",
    "IgstrelModCoilEfficient",
    "IgstrelModCoilOverdrive",
    "IgstrelModBatteryHotSwap",
    "IgstrelModCaliberRifleB",
    "IgstrelModCaliberRifleC",
    "IgstrelModStabilizer",
    "IgstrelModMuzzle",
    "IgstrelModScope",
    "IgstrelModStock",
];

const BODY_IDS = [
    "IgstrelBodyPistolStd",
    "IgstrelBodyPistolDual",
    "IgstrelBodyRifleStd",
    "IgstrelBodyRifleDual",
];

const CALIBER_IDS = ["Pistol", "RifleA", "RifleB", "RifleC"];
const AMMO_TYPE_IDS = ["Simple", "Explosive", "Incendiary", "ArmorPiercing"];
const PLATFORM_IDS = ["pistol", "rifle"];

// Magazines are separate entities since the magazine/caliber split
// (IgstrelMagazineTypes.lua): a caliber may have several magazines.
const MAGAZINE_IDS = [
    "IgstrelMagPistol",
    "IgstrelMagPistolExt",
    "IgstrelMagRifleA",
    "IgstrelMagRifleAExt",
    "IgstrelMagRifleB",
    "IgstrelMagRifleC",
];

const MAGAZINE_INFO = {
    IgstrelMagPistol: {
        name: { ru: "Магазин игстрела (пистолет, 5)", en: "Igstrel Magazine (Pistol, 5)" },
        caliberId: "Pistol",
        capacity: 5,
        baseWeight: 0.3,
    },
    IgstrelMagPistolExt: {
        name: { ru: "Магазин игстрела (пистолет, 8)", en: "Igstrel Magazine (Pistol, 8)" },
        caliberId: "Pistol",
        capacity: 8,
        baseWeight: 0.45,
    },
    IgstrelMagRifleA: {
        name: { ru: "Магазин игстрела (винтовка A, 3)", en: "Igstrel Magazine (Rifle A, 3)" },
        caliberId: "RifleA",
        capacity: 3,
        baseWeight: 0.4,
    },
    IgstrelMagRifleAExt: {
        name: { ru: "Магазин игстрела (винтовка A, 5)", en: "Igstrel Magazine (Rifle A, 5)" },
        caliberId: "RifleA",
        capacity: 5,
        baseWeight: 0.5,
    },
    IgstrelMagRifleB: {
        name: { ru: "Магазин игстрела (винтовка B, 3)", en: "Igstrel Magazine (Rifle B, 3)" },
        caliberId: "RifleB",
        capacity: 3,
        baseWeight: 0.4,
    },
    IgstrelMagRifleC: {
        name: { ru: "Магазин игстрела (винтовка C, 3)", en: "Igstrel Magazine (Rifle C, 3)" },
        caliberId: "RifleC",
        capacity: 3,
        baseWeight: 0.4,
    },
};

const BRANCH_KEYS = {
    emitter: "IGUI_Igstrel_Branch_Emitter",
    coil: "IGUI_Igstrel_Branch_Coil",
    power: "IGUI_Igstrel_Branch_Power",
    stabilizer: "IGUI_Igstrel_Branch_Stabilizer",
    caliber: "IGUI_Igstrel_Branch_Caliber",
    muzzle: "IGUI_Igstrel_Branch_Muzzle",
    scope: "IGUI_Igstrel_Branch_Scope",
    stock: "IGUI_Igstrel_Branch_Stock",
};

const SLOT_TYPES = ["magazine", "battery", "mod", "muzzle", "scope", "stock"];

const MODIFIER_KEYS = [
    "damagePercent",
    "recoilDelayPercent",
    "aimingTimePercent",
    "magSwapSpeedPercent",
    "energyPercent",
    "energyFlat",
    "durabilityPercent",
    "wearPercent",
    "weightPercent",
    "weightFlat",
    "noisePercent",
    "rangePercent",
    "hitChancePercent",
    "spreadPercent",
    "critChancePercent",
    "critDamagePercent",
    "knockdownPercent",
];

const GRANT_KEYS = ["batteryHotSwap"];

const BASE_ICONS = [
    "Igstrel",
    "IgstrelMk2",
    "IgstrelMag",
    "IgstrelMagPistol",
    "IgstrelMagPistolExt",
    "IgstrelMagRifleA",
    "IgstrelMagRifleAExt",
    "IgstrelMagRifleB",
    "IgstrelMagRifleC",
    "IgstrelAmmoSimple",
    "IgstrelAmmoExplosive",
    "IgstrelAmmoIncendiary",
    "IgstrelAmmoArmorPiercing",
    "IgstrelBattery",
    "IgstrelBody",
    "IgstrelMod",
    "IgstrelModBatteryHotSwap",
    "IgstrelModCaliberRifleB",
    "IgstrelModCaliberRifleC",
    "IgstrelModCoilEfficient",
    "IgstrelModCoilOverdrive",
    "IgstrelModEmitterAP",
    "IgstrelModEmitterEco",
    "IgstrelModEmitterTuned",
    "IgstrelModMuzzle",
    "IgstrelModScope",
    "IgstrelModStabilizer",
    "IgstrelModStock",
    "IgstrelStation",
];

const CALIBER_INFO = {
    Pistol: {
        name: { ru: "Пистолетный", en: "Pistol" },
        ammoPrefix: "Pistol",
        weightPerRound: 0.02,
    },
    RifleA: {
        name: { ru: "Винтовочный A", en: "Rifle A" },
        ammoPrefix: "RifleA",
        weightPerRound: 0.03,
    },
    RifleB: {
        name: { ru: "Винтовочный B", en: "Rifle B" },
        ammoPrefix: "RifleB",
        weightPerRound: 0.03,
    },
    RifleC: {
        name: { ru: "Винтовочный C", en: "Rifle C" },
        ammoPrefix: "RifleC",
        weightPerRound: 0.03,
    },
};

const AMMO_TYPE_INFO = {
    Simple: { label: { ru: "Простой", en: "Simple" }, icon: "IgstrelAmmoSimple" },
    Explosive: { label: { ru: "Разрывной", en: "Explosive" }, icon: "IgstrelAmmoExplosive" },
    Incendiary: { label: { ru: "Зажигательный", en: "Incendiary" }, icon: "IgstrelAmmoIncendiary" },
    ArmorPiercing: { label: { ru: "Бронебойный", en: "Armor-Piercing" }, icon: "IgstrelAmmoArmorPiercing" },
};

// Snapshot of IgstrelAmmo.EFFECT_DEFAULTS / EFFECT_RANGES / EFFECT_BOOL_KEYS /
// EFFECT_STRING_KEYS and the base ammo types' own effects. Keep in sync with
// Contents/mods/NizshiyIgstrel/42.23/media/lua/shared/Igstrel/IgstrelAmmo.lua.
const AMMO_EFFECT_DEFAULTS = {
    damagePercent: 0,
    pierceTargets: 0,
    pierceFromCaliber: false,
    knockdownPercent: 0,
    pushBackPercent: 0,
    alwaysKnockdown: false,
    armorIgnorePercent: 0,
    armorDamageScale: 1,
    stickChance: 0,
    stickSurviveChance: 0,
    igniteChance: 0,
    ignitePartBurn: false,
    groundFireChance: 0,
    explosionRadius: 0,
    explosionDamagePercent: 0,
    explosionFalloff: true,
    explosionKnockdownPercent: 0,
    explosionFireChance: 0,
    explosionSound: "",
};

const AMMO_EFFECT_RANGES = {
    damagePercent: { min: -90, max: 500 },
    pierceTargets: { min: 0, max: 10, integer: true },
    knockdownPercent: { min: -90, max: 500 },
    pushBackPercent: { min: -90, max: 500 },
    armorIgnorePercent: { min: 0, max: 100 },
    armorDamageScale: { min: 0, max: 5 },
    stickChance: { min: 0, max: 100 },
    stickSurviveChance: { min: 0, max: 100 },
    igniteChance: { min: 0, max: 100 },
    groundFireChance: { min: 0, max: 100 },
    explosionRadius: { min: 0, max: 15, integer: true },
    explosionDamagePercent: { min: 0, max: 500 },
    explosionKnockdownPercent: { min: 0, max: 100 },
    explosionFireChance: { min: 0, max: 100 },
};

const AMMO_EFFECT_BOOL_KEYS = [
    "pierceFromCaliber",
    "alwaysKnockdown",
    "ignitePartBurn",
    "explosionFalloff",
];

const AMMO_EFFECT_STRING_KEYS = ["explosionSound"];

const AMMO_TYPE_EFFECTS = {
    Simple: {
        stickChance: 60,
        stickSurviveChance: 35,
    },
    Explosive: {
        damagePercent: 10,
        stickChance: 100,
        stickSurviveChance: 50,
        explosionRadius: 2,
        explosionDamagePercent: 45,
        explosionKnockdownPercent: 80,
        explosionFireChance: 25,
    },
    Incendiary: {
        damagePercent: 10,
        igniteChance: 50,
    },
    ArmorPiercing: {
        damagePercent: -20,
        armorIgnorePercent: 100,
        pierceFromCaliber: true,
    },
};

const PLATFORM_WEAPONS = {
    pistol: "NizshiyIgstrel.Igstrel",
    rifle: "NizshiyIgstrel.IgstrelMk2",
};

const BODIES = [
    { id: "IgstrelBodyPistolStd", platform: "pistol", calibers: ["Pistol"] },
    { id: "IgstrelBodyPistolDual", platform: "pistol", calibers: ["Pistol"] },
    { id: "IgstrelBodyRifleStd", platform: "rifle", calibers: ["RifleA", "RifleB"] },
    { id: "IgstrelBodyRifleDual", platform: "rifle", calibers: ["RifleA", "RifleB", "RifleC"] },
];

const BASE_BATTERY_CAPACITIES = {
    "NizshiyIgstrel.IgstrelBattery15": 1500,
    "NizshiyIgstrel.IgstrelBattery30": 3000,
    "NizshiyIgstrel.IgstrelBattery45": 4500,
};

const BASE_LOOT_CONTAINERS = [
    "GunStorePistols",
    "GunStoreRifles",
    "GunStoreMagsAmmo",
    "PoliceStorageGuns",
    "ArmyStorageGuns",
    "ArmyStorageAmmunition",
];

const BASE_ITEM_IDS = [
    "Igstrel",
    "IgstrelMk2",
    ...MAGAZINE_IDS,
    ...CALIBER_IDS.flatMap((caliber) =>
        AMMO_TYPE_IDS.map((ammoType) => `IgstrelAmmo${caliber}${ammoType}`)),
    "IgstrelBattery15",
    "IgstrelBattery30",
    "IgstrelBattery45",
    "IgstrelBodyPistolStd",
    "IgstrelBodyPistolDual",
    "IgstrelBodyRifleStd",
    "IgstrelBodyRifleDual",
    ...MOD_IDS,
    "IgstrelStation",
    "IgstrelWeightCarrier",
];

const BASE_CATALOG_ITEM_IDS = [
    "Igstrel",
    "IgstrelMk2",
    ...MAGAZINE_IDS,
    ...CALIBER_IDS.flatMap((caliber) =>
        AMMO_TYPE_IDS.map((ammoType) => `IgstrelAmmo${caliber}${ammoType}`)),
    "IgstrelBattery15",
    "IgstrelBattery30",
    "IgstrelBattery45",
    ...BODY_IDS,
    ...MOD_IDS,
    "IgstrelStation",
];

export const BASE_CONTRACT = Object.freeze({
    baseModId: BASE_MOD_ID,
    targetVersionMin: "42.23.0",
    protocolVersion: 2,
    mods: Object.freeze(MOD_IDS),
    bodies: Object.freeze(BODIES.map((body) => Object.freeze({
        id: body.id,
        platform: body.platform,
        calibers: Object.freeze(body.calibers.slice()),
    }))),
    calibers: Object.freeze(CALIBER_IDS),
    caliberInfo: Object.freeze(CALIBER_INFO),
    magazines: Object.freeze(MAGAZINE_IDS),
    magazineInfo: Object.freeze(MAGAZINE_INFO),
    ammoTypes: Object.freeze(AMMO_TYPE_IDS),
    ammoTypeInfo: Object.freeze(AMMO_TYPE_INFO),
    ammoTypeEffects: Object.freeze(AMMO_TYPE_EFFECTS),
    ammoEffectDefaults: Object.freeze(AMMO_EFFECT_DEFAULTS),
    ammoEffectRanges: Object.freeze(AMMO_EFFECT_RANGES),
    ammoEffectBoolKeys: Object.freeze(AMMO_EFFECT_BOOL_KEYS),
    ammoEffectStringKeys: Object.freeze(AMMO_EFFECT_STRING_KEYS),
    platforms: Object.freeze(PLATFORM_IDS),
    platformWeapons: Object.freeze(PLATFORM_WEAPONS),
    branches: Object.freeze(BRANCH_KEYS),
    slotTypes: Object.freeze(SLOT_TYPES),
    modifiers: Object.freeze(MODIFIER_KEYS),
    grants: Object.freeze(GRANT_KEYS),
    icons: Object.freeze(BASE_ICONS),
    itemTypes: Object.freeze(BASE_ITEM_IDS.map((id) => `${BASE_MOD_ID}.${id}`)),
    catalogItemTypes: Object.freeze(BASE_CATALOG_ITEM_IDS.map((id) => `${BASE_MOD_ID}.${id}`)),
    batteryCapacities: Object.freeze(BASE_BATTERY_CAPACITIES),
    lootContainers: Object.freeze(BASE_LOOT_CONTAINERS),
    magazineItemTypes: Object.freeze(MAGAZINE_IDS.map((id) => `${BASE_MOD_ID}.${id}`)),
    entityIds: Object.freeze([
        ...MOD_IDS,
        ...BODY_IDS,
        ...CALIBER_IDS,
        ...AMMO_TYPE_IDS,
        ...MAGAZINE_IDS,
    ]),
});
