/**
 * Form descriptors for editable base-mod fields. Each entry describes how a
 * field is rendered in the base editor (kind, section, limits, hint). Shared by
 * the UI (via GET /api/base) and by validation/import helpers.
 */

import { AMMO_EFFECT_GROUPS, MODIFIER_INFO } from "../core/schema.js";

/** Sections for item script fields: main stats, media, everything else. */
export const SCRIPT_SECTIONS = Object.freeze({
    main: "Основное",
    media: "Медиа",
    other: "Прочее",
});

function numberField(label, options = {}) {
    return { kind: "number", label, section: "main", ...options };
}
function intField(label, options = {}) {
    return { kind: "integer", label, section: "main", ...options };
}
function boolField(label, options = {}) {
    return { kind: "boolean", label, section: "main", ...options };
}
function textField(label, options = {}) {
    return { kind: "string", label, section: "main", ...options };
}
function selectField(label, options, config = {}) {
    return { kind: "select", label, section: "main", options, ...config };
}
function mediaField(label, options = {}) {
    return { kind: "string", label, section: "media", ...options };
}

/**
 * Known fields of weapon scripts (Igstrel / IgstrelMk2). Unknown keys found in
 * the script remain editable through the generic "other script fields" list.
 */
export const WEAPON_SCRIPT_FIELDS = Object.freeze({
    // --- Основное: боевые характеристики ---
    Weight: numberField("Вес, кг", { min: 0.01, max: 50, step: 0.01 }),
    MaxDamage: numberField("Макс. урон", { min: 0.01, max: 20, step: 0.01 }),
    MinDamage: numberField("Мин. урон", { min: 0.01, max: 20, step: 0.01 }),
    MaxRange: numberField("Макс. дальность", { min: 0.1, max: 100, step: 0.1 }),
    MinRange: numberField("Мин. дальность", { min: 0, max: 10, step: 0.01 }),
    MinAngle: numberField("Мин. угол (разброс)", { min: 0, max: 2, step: 0.001 }),
    HitChance: intField("Шанс попадания", { min: 0, max: 100 }),
    CriticalChance: numberField("Шанс крита, %", { min: 0, max: 100, step: 0.1 }),
    CritDmgMultiplier: numberField("Множитель крит. урона", { min: 0, max: 20, step: 0.1 }),
    Aimingtime: intField("Время прицеливания", { min: 0, max: 300 }),
    RecoilDelay: intField("Задержка отдачи", { min: 0, max: 200 }),
    Reloadtime: intField("Время перезарядки", { min: 0, max: 400 }),
    MaxAmmo: intField("Макс. патронов в магазине", { min: 0, max: 100 }),
    KnockdownMod: numberField("Нокдаун", { min: 0, max: 20, step: 0.1 }),
    PushBackMod: numberField("Отбрасывание", { min: 0, max: 5, step: 0.1 }),
    StopPower: numberField("Стоп-сила", { min: 0, max: 50, step: 0.1 }),
    DoorDamage: intField("Урон дверям", { min: 0, max: 100 }),
    MaxHitcount: intField("Макс. целей", { min: 0, max: 20 }),
    Projectilecount: intField("Снарядов за выстрел", { min: 1, max: 50 }),
    JamGunChance: numberField("Шанс клина", { min: 0, max: 100, step: 0.1 }),
    ConditionMax: intField("Макс. прочность", { min: 1, max: 500 }),
    ConditionLowerChanceOneIn: intField("Износ (1 к N)", { min: 1, max: 10000 }),
    MetalValue: numberField("Ценность металла", { min: 0, max: 1000, step: 0.1 }),
    UseEndurance: boolField("Тратит выносливость"),
    Ranged: boolField("Дальнобойное"),
    IsAimedFirearm: boolField("Прицельное оружие"),
    KnockBackOnNoDeath: boolField("Отбрасывает без убийства"),
    SplatBloodOnNoDeath: boolField("Кровь без убийства"),
    SplatNumber: intField("Количество брызг", { min: 0, max: 20 }),
    SplatSize: numberField("Размер брызг", { min: 0, max: 10, step: 0.1 }),
    TwoHandWeapon: boolField("Двуручное"),
    RequiresEquippedBothHands: boolField("Нужны обе руки"),
    TreeDamage: intField("Урон деревьям", { min: 0, max: 100 }),
    FireMode: selectField("Режим огня", ["Single", "Auto"]),
    FireModePossibilities: textField("Доступные режимы (через ;)"),
    AmmoType: textField("Тип боеприпасов PZ", { hint: "Например, base:bullets_9mm" }),
    AttachmentType: selectField("Тип крепления", ["Holster", "Rifle", "BigWeapon", "Back"]),
    chamberRoundType: selectField("Тип досылания", ["LoadChamberHandgun", "LoadChamberRifle"]),
    WeaponReloadType: selectField("Тип перезарядки", ["handgun", "boltaction", "rifle", "shotgun"]),
    SubCategory: textField("Подкатегория"),
    MinimumSwingtime: numberField("Мин. время взмаха", { min: 0, max: 10, step: 0.01 }),
    Swingtime: numberField("Время взмаха", { min: 0, max: 12, step: 0.01 }),
    SwingAmountBeforeImpact: numberField("Взмах до удара", { min: 0, max: 1, step: 0.01 }),
    ToHitModifier: numberField("Модификатор попадания", { min: -10, max: 10, step: 0.1 }),
    NPCSoundBoost: numberField("Усиление звука NPC", { min: 0, max: 10, step: 0.1 }),
    SoundRadius: intField("Радиус звука", { min: 0, max: 500 }),
    SoundVolume: intField("Громкость звука", { min: 0, max: 500 }),
    SoundGain: numberField("Усиление звука", { min: 0, max: 10, step: 0.1 }),
    MinSightRange: numberField("Мин. дальность прицела", { min: 0, max: 100, step: 0.1 }),
    MaxSightRange: numberField("Макс. дальность прицела", { min: 0, max: 100, step: 0.1 }),
    AimingPerkCritModifier: intField("Прицел: модификатор крита", { min: 0, max: 50 }),
    AimingPerkHitChanceModifier: numberField("Прицел: модификатор попадания", { min: 0, max: 50, step: 0.1 }),
    AimingPerkMinAngleModifier: numberField("Прицел: модификатор разброса", { min: 0, max: 1, step: 0.01 }),
    AimingPerkRangeModifier: numberField("Прицел: модификатор дальности", { min: 0, max: 10, step: 0.01 }),
    // --- Медиа ---
    Icon: mediaField("Иконка (имя Item_<Icon>.png)"),
    WeaponSprite: mediaField("Спрайт в руках (WeaponSprite)"),
    DisplayCategory: mediaField("DisplayCategory"),
    Tags: mediaField("Tags (через ;)", { hint: "Например, base:hasmetal;base:firearm" }),
    MuzzleFlashModelKey: mediaField("Ключ вспышки выстрела"),
    HitSound: mediaField("Звук попадания"),
    ImpactSound: mediaField("Звук удара"),
    SwingSound: mediaField("Звук выстрела"),
    RackSound: mediaField("Звук передёргивания"),
    ClickSound: mediaField("Звук осечки"),
    InsertAmmoSound: mediaField("Звук вставки патрона"),
    InsertAmmoStartSound: mediaField("Звук начала вставки"),
    InsertAmmoStopSound: mediaField("Звук конца вставки"),
    EjectAmmoSound: mediaField("Звук извлечения патрона"),
    EjectAmmoStartSound: mediaField("Звук начала извлечения"),
    EjectAmmoStopSound: mediaField("Звук конца извлечения"),
    BringToBearSound: mediaField("Звук прицеливания"),
    AimReleaseSound: mediaField("Звук снятия с прицела"),
    EquipSound: mediaField("Звук экипировки"),
    UnequipSound: mediaField("Звук снятия"),
    BreakSound: mediaField("Звук поломки"),
    DropSound: mediaField("Звук выпадения"),
    ShellFallSound: mediaField("Звук падения гильзы"),
    AttachSound: mediaField("Звук установки"),
    DetachSound: mediaField("Звук снятия"),
    // --- Прочее ---
    ItemType: { kind: "string", label: "ItemType", section: "other" },
    RunAnim: { kind: "string", label: "Анимация бега (RunAnim)", section: "other" },
    SwingAnim: { kind: "string", label: "Анимация взмаха (SwingAnim)", section: "other" },
    IdleAnim: { kind: "string", label: "Анимация покоя (IdleAnim)", section: "other" },
    DisplayName: { kind: "string", label: "DisplayName", section: "other" },
    StaticModel: { kind: "string", label: "StaticModel", section: "other", hidden: true },
    WorldStaticModel: { kind: "string", label: "WorldStaticModel", section: "other", hidden: true },
});

/** Fields of non-weapon item scripts (parts, ammo, station, carrier). */
export const PART_SCRIPT_FIELDS = Object.freeze({
    DisplayName: mediaField("DisplayName"),
    DisplayCategory: mediaField("DisplayCategory"),
    Icon: mediaField("Иконка (имя Item_<Icon>.png)"),
    Weight: numberField("Вес, кг", { min: 0.0001, step: 0.01 }),
    WeightModifier: numberField("Модификатор веса", { min: 0, step: 0.01 }),
    MetalValue: numberField("Ценность металла", { min: 0, max: 1000, step: 0.1 }),
    ItemType: { kind: "string", label: "ItemType", section: "other" },
    PartType: { kind: "string", label: "PartType", section: "other" },
    MountOn: { kind: "string", label: "MountOn (платформы через ;)", section: "other" },
    Tags: mediaField("Tags (через ;)", { hint: "Например, base:hasmetal;base:pistolmagazine" }),
    CanAttach: { kind: "string", label: "CanAttach", section: "other" },
    CanDetach: { kind: "string", label: "CanDetach", section: "other" },
    StaticModel: { kind: "string", label: "StaticModel", section: "other", hidden: true },
    WorldStaticModel: { kind: "string", label: "WorldStaticModel", section: "other", hidden: true },
});

/** Human-readable labels for weapon script keys not in a form (generic list). */
const WEAPON_FIELD_GROUP = Object.freeze({
    Weight: "stats", MaxDamage: "stats", MinDamage: "stats", MaxRange: "stats", MinRange: "stats",
    MinAngle: "stats", HitChance: "stats", CriticalChance: "stats", CritDmgMultiplier: "stats",
    Aimingtime: "stats", RecoilDelay: "stats", Reloadtime: "stats", MaxAmmo: "stats",
    KnockdownMod: "stats", PushBackMod: "stats", StopPower: "stats", DoorDamage: "stats",
    MaxHitcount: "stats", Projectilecount: "stats", JamGunChance: "stats", ConditionMax: "stats",
    ConditionLowerChanceOneIn: "stats", MetalValue: "stats", UseEndurance: "stats", Ranged: "stats",
    IsAimedFirearm: "stats", KnockBackOnNoDeath: "stats", SplatBloodOnNoDeath: "stats",
    SplatNumber: "stats", SplatSize: "stats", TwoHandWeapon: "stats", RequiresEquippedBothHands: "stats",
    TreeDamage: "stats", FireMode: "stats", FireModePossibilities: "stats", AmmoType: "stats",
    AttachmentType: "stats", chamberRoundType: "stats", WeaponReloadType: "stats",
    SubCategory: "stats", MinimumSwingtime: "stats", Swingtime: "stats",
    SwingAmountBeforeImpact: "stats", ToHitModifier: "stats", NPCSoundBoost: "stats",
    SoundRadius: "stats", SoundVolume: "stats", SoundGain: "stats",
    MinSightRange: "stats", MaxSightRange: "stats", AimingPerkCritModifier: "stats",
    AimingPerkHitChanceModifier: "stats", AimingPerkMinAngleModifier: "stats",
    AimingPerkRangeModifier: "stats",
    Icon: "media", WeaponSprite: "media", DisplayCategory: "media", Tags: "media",
    MuzzleFlashModelKey: "media", HitSound: "media", ImpactSound: "media", SwingSound: "media",
    RackSound: "media", ClickSound: "media", InsertAmmoSound: "media", InsertAmmoStartSound: "media",
    InsertAmmoStopSound: "media", EjectAmmoSound: "media", EjectAmmoStartSound: "media",
    EjectAmmoStopSound: "media", BringToBearSound: "media", AimReleaseSound: "media",
    EquipSound: "media", UnequipSound: "media", BreakSound: "media", DropSound: "media",
    ShellFallSound: "media", AttachSound: "media", DetachSound: "media",
});

export { WEAPON_FIELD_GROUP };

/** Sections of non-script entity fields. */
export const ENTITY_SECTIONS = Object.freeze({
    main: "Основное",
    media: "Медиа",
    other: "Прочее",
});

/** Field descriptors for Lua-table entity types (base editor forms). */
export const ENTITY_FIELDS = Object.freeze({
    weaponPlatform: Object.freeze({
        magazineSize: intField("Размер магазина по умолчанию", { min: 0 }),
        twoHanded: boolField("Двуручное"),
        fixedCaliber: selectField("Фиксированный калибр", [], { dynamic: "calibers", clearable: true }),
        defaultBody: selectField("Корпус по умолчанию", [], { dynamic: "bodies" }),
        defaultCaliber: selectField("Калибр по умолчанию", [], { dynamic: "calibers" }),
    }),
    body: Object.freeze({
        platform: selectField("Платформа", ["pistol", "rifle"]),
        weight: numberField("Вес, кг", { min: 0.001, step: 0.01 }),
        calibers: { kind: "stringList", label: "Поддерживаемые калибры", section: "main", suggestions: "calibers" },
        branches: { kind: "checkList", label: "Ветки", section: "main", optionsKey: "branches" },
        slots: { kind: "slotCounts", label: "Слоты", section: "main", optionsKey: "slotTypes" },
        rules: {
            kind: "object",
            label: "Правила",
            section: "main",
            fields: {
                allowLoadedMagSwap: boolField("Разрешить смену снаряжённого магазина"),
                batteryHotSwap: boolField("Горячая замена АКБ"),
                fireModes: { kind: "stringList", label: "Режимы огня", section: "main", suggestions: ["Single", "Auto"] },
            },
        },
        modifiers: { kind: "modifiers", label: "Модификаторы", section: "main", info: MODIFIER_INFO },
    }),
    mod: Object.freeze({
        weight: numberField("Вес, кг", { min: 0.001, step: 0.01 }),
        branch: selectField("Ветка", [], { dynamic: "branches" }),
        slotType: selectField("Тип слота", [], { dynamic: "slotTypes" }),
        hotSwap: boolField("Установка/снятие в поле"),
        fieldTool: selectField("Инструмент в поле", ["none", "screwdriver"]),
        stationPrice: numberField("Цена установки на станции", { min: 0, step: 1 }),
        caliberId: selectField("Калибр (для мода-калибра)", [], { dynamic: "calibers", clearable: true }),
        exclusiveGroup: textField("Группа взаимоисключения"),
        platforms: { kind: "stringList", label: "Платформы", section: "main", suggestions: ["pistol", "rifle"] },
        compatibleBodies: { kind: "stringList", label: "Совместимые корпуса", section: "main", suggestions: "bodies" },
        compatibleCalibers: { kind: "stringList", label: "Совместимые калибры", section: "main", suggestions: "calibers" },
        requiresAll: { kind: "stringList", label: "Требует все (моды)", section: "main", suggestions: "mods" },
        requiresAny: { kind: "stringList", label: "Требует любой (моды)", section: "main", suggestions: "mods" },
        conflicts: { kind: "stringList", label: "Конфликты (моды)", section: "main", suggestions: "mods" },
        modifiers: { kind: "modifiers", label: "Модификаторы", section: "main", info: MODIFIER_INFO },
        grants: { kind: "grants", label: "Разрешения", section: "main" },
    }),
    caliber: Object.freeze({
        piercingN: intField("Пробитие (piercingN)", { min: 1 }),
        weightPerRound: numberField("Вес патрона, кг", { min: 0.0001, step: 0.001 }),
        ammoPrefix: textField("Префикс ID патронов"),
    }),
    magazine: Object.freeze({
        caliberId: selectField("Калибр", [], { dynamic: "calibers" }),
        capacity: intField("Ёмкость, патронов", { min: 1 }),
        baseWeight: numberField("Вес без патронов, кг", { min: 0.001, step: 0.01 }),
        itemType: { kind: "string", label: "itemType", section: "other" },
    }),
    ammoType: Object.freeze({
        extends: selectField("Наследует эффекты (extends)", [], { dynamic: "ammoTypes", clearable: true }),
        effects: { kind: "ammoEffects", label: "Эффекты", section: "main", groups: AMMO_EFFECT_GROUPS },
    }),
    battery: Object.freeze({
        capacityUnits: numberField("Ёмкость, единиц", { min: 1, step: 1, integer: true }),
        weight: numberField("Вес, кг", { min: 0.0001, step: 0.01 }),
        itemType: { kind: "string", label: "itemType", section: "other" },
    }),
    weapon: Object.freeze({
        magazineSize: intField("Размер магазина по умолчанию", { min: 0, max: 100 }),
        twoHanded: boolField("Двуручное"),
        fixedCaliber: selectField("Фиксированный калибр", [], { dynamic: "calibers", clearable: true }),
        defaultBody: selectField("Корпус по умолчанию", [], { dynamic: "bodies" }),
        defaultCaliber: selectField("Калибр по умолчанию", [], { dynamic: "calibers" }),
    }),
    economy: Object.freeze({
        STARTING_CREDITS: numberField("Стартовые кредиты", { min: 0, step: 1, integer: true }),
        PRICE_PER_ENERGY_UNIT: numberField("Цена за 1 ед. энергии", { min: 0, step: 1 }),
        PRICE_PER_ROUND_INVENTORY: numberField("Цена патрона из запаса", { min: 0, step: 1 }),
        PRICE_PER_ROUND_STATION: numberField("Цена патрона со станции", { min: 0, step: 1 }),
        MOD_INSTALL_PRICE: numberField("Цена установки мода", { min: 0, step: 1 }),
        MOD_REMOVE_PRICE: numberField("Цена снятия мода", { min: 0, step: 1 }),
        BODY_SWAP_PRICE: numberField("Цена смены корпуса", { min: 0, step: 1 }),
        PRICE_PER_CONDITION: numberField("Цена 1 ед. починки", { min: 0, step: 1 }),
        SELL_PRICE_PERCENT: numberField("Процент продажи, %", { min: 0, max: 100, step: 1 }),
    }),
    config: Object.freeze({
        DEBUG: boolField("DEBUG (отладочные логи и меню)"),
        VERSION: intField("Версия схемы состояния", { min: 1 }),
        CENTI: intField("CENTI (единиц в 1 ед. энергии)", { min: 1 }),
        BASE_SHOT_COST: intField("Стоимость выстрела (сотих)", { min: 0 }),
        BUILTIN_BATTERY_CAPACITY: intField("Встроенная АКБ (сотих)", { min: 0 }),
        MIN_SHOT_COST: intField("Мин. стоимость выстрела (сотих)", { min: 0 }),
        FIELD_ACTION_TICKS: intField("Длительность действия в поле (тики)", { min: 0 }),
        ELECTRICAL_MODE_ENABLED: boolField("Режим электрика включён"),
        ELECTRICAL_LEVEL_THRESHOLD: intField("Порог навыка электрика", { min: 0, max: 10 }),
        STATION_ACCESS_DEBUG: boolField("Доступ к станции в debug-режиме"),
        MAG_SWAP_BASE_TICKS: intField("Смена магазина: база (тики)", { min: 0 }),
        MAG_SWAP_MIN_TICKS: intField("Смена магазина: минимум (тики)", { min: 0 }),
        STATION_SPRITE: textField("Спрайт станции"),
        STATION_MAX_DISTANCE: intField("Дистанция до станции", { min: 0 }),
    }),
});

/**
 * Descriptor for an unknown item script key: type inferred from the current
 * value so the UI renders a matching input instead of raw JSON.
 */
export function inferScriptField(key, type) {
    const label = key;
    if (type === "boolean") {
        return { kind: "boolean", label, section: "other" };
    }
    if (type === "number") {
        return { kind: "number", label, section: "other" };
    }
    return { kind: "string", label, section: "other" };
}
