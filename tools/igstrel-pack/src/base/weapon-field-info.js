/**
 * Range/limits reference for base-editor weapon script fields. Used to render
 * the "?" tooltip next to each field (section База → Оружие) and by validation
 * for the same limits. Soft limits follow vanilla PZ item scripts (median/p90
 * across media/scripts/generated/items), hard limits are the editor's
 * validation bounds (same as descriptor.min/max where set).
 */

const NUM = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * Format a numeric bound for display: integers without decimals, fractional
 * with the given decimals count and trailing zeros trimmed.
 */
export function formatBoundNumber(value, decimals = 4) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        return "";
    }
    if (Number.isInteger(value)) {
        return String(value);
    }
    const rounded = Number(value.toFixed(decimals));
    return String(rounded);
}

export function describeLimits(min, max) {
    const hasMin = typeof min === "number" && Number.isFinite(min);
    const hasMax = typeof max === "number" && Number.isFinite(max);
    if (hasMin && hasMax) {
        return `${formatBoundNumber(min)}…${formatBoundNumber(max)}`;
    }
    if (hasMin) {
        return `≥ ${formatBoundNumber(min)}`;
    }
    if (hasMax) {
        return `≤ ${formatBoundNumber(max)}`;
    }
    return "без ограничения";
}

function numericInfo({
    what, min, max, softMin, softMax, integer = false, typical, note,
}) {
    return { kind: "number", integer, min, max, softMin, softMax, what, typical, note };
}

function textInfo({ what, examples, note }) {
    return { kind: "string", what, examples, note };
}

function boolInfo({ what, note }) {
    return { kind: "boolean", what, note };
}

function selectInfo({ what, options, note }) {
    return { kind: "select", what, options, note };
}

/**
 * Per-field reference for `WEAPON_SCRIPT_FIELDS` (Igstrel / IgstrelMk2).
 * `min`/`max` are hard validation limits (where the editor enforces them);
 * `softMin`/`softMax` are the usual vanilla PZ range for orientation.
 */
export const WEAPON_FIELD_INFO = Object.freeze({
    Weight: numericInfo({
        what: "Вес оружия в инвентаре, кг. В игре к нему добавляются вес корпуса, установленных модов, магазинов с патронами и АКБ.",
        min: 0.01, max: 50, softMin: 0.1, softMax: 8, note: "Обычно 1–5 кг для пистолетов и 2.5–5 кг для винтовок.",
    }),
    MaxDamage: numericInfo({
        what: "Максимальный урон одного выстрела/удара до применения модификаторов и эффектов патронов.",
        min: 0.01, max: 20, softMin: 0.7, softMax: 3, note: "Урон считается случайно между MinDamage и MaxDamage.",
    }),
    MinDamage: numericInfo({
        what: "Минимальный урон одного выстрела/удара.",
        min: 0.01, max: 20, softMin: 0.3, softMax: 2, note: "Должен быть не больше MaxDamage.",
    }),
    MaxRange: numericInfo({
        what: "Максимальная дальность поражения цели, тайлы.",
        min: 0.1, max: 100, softMin: 5, softMax: 40, note: "Винтовка 28, пистолет 16.",
    }),
    MinRange: numericInfo({
        what: "Минимальная дальность: ближе неё попасть нельзя, тайлы.",
        min: 0, max: 10, softMin: 0.4, softMax: 1,
    }),
    MinAngle: numericInfo({
        what: "Разброс: минимальный угол конуса разлёта, радианы (меньше — кучнее).",
        min: 0, max: 2, softMin: 0.5, softMax: 1, note: "Ванилла: пистолеты 0.95, винтовки ~0.965; ближе к 0 — точнее.",
    }),
    HitChance: numericInfo({
        what: "Базовый шанс попадания, %. Зависит также от навыка и дальности.",
        min: 0, max: 100, softMin: 20, softMax: 80, integer: true,
    }),
    CriticalChance: numericInfo({
        what: "Шанс критического удара, %.",
        min: 0, max: 100, softMin: 5, softMax: 50, note: "Обычно 20–30.",
    }),
    CritDmgMultiplier: numericInfo({
        what: "Множитель урона при критическом ударе (×).",
        min: 0, max: 20, softMin: 1, softMax: 5, note: "1 — без бонуса, 4 — ванильное оружие.",
    }),
    Aimingtime: numericInfo({
        what: "Время прицеливания, тики (25 тиков ≈ 1 сек).",
        min: 0, max: 300, softMin: 15, softMax: 60, integer: true, note: "Меньше — быстрее прицел.",
    }),
    RecoilDelay: numericInfo({
        what: "Задержка между выстрелами (отдача), тики.",
        min: 0, max: 200, softMin: 8, softMax: 35, integer: true, note: "Меньше — выше темп.",
    }),
    Reloadtime: numericInfo({
        what: "Время перезарядки, тики.",
        min: 0, max: 400, softMin: 20, softMax: 50, integer: true,
    }),
    MaxAmmo: numericInfo({
        what: "Ёмкость магазина по умолчанию. В моде синхронизировано с platform.magazineSize.",
        min: 0, max: 100, softMin: 2, softMax: 30, integer: true,
    }),
    KnockdownMod: numericInfo({
        what: "Сила нокдауна (шанс/сила сбить цель с ног).",
        min: 0, max: 20, softMin: 0, softMax: 5,
    }),
    PushBackMod: numericInfo({
        what: "Сила отбрасывания цели.",
        min: 0, max: 5, softMin: 0, softMax: 1,
    }),
    StopPower: numericInfo({
        what: "Стоп-сила: насколько выстрел останавливает цель.",
        min: 0, max: 50, softMin: 1, softMax: 10,
    }),
    DoorDamage: numericInfo({
        what: "Урон дверям и баррикадам за один удар.",
        min: 0, max: 100, softMin: 1, softMax: 20, integer: true,
    }),
    MaxHitcount: numericInfo({
        what: "Максимум целей, которых оружие может задеть за один взмах/выстрел.",
        min: 0, max: 20, softMin: 1, softMax: 3, integer: true,
    }),
    Projectilecount: numericInfo({
        what: "Количество снарядов за один выстрел (дробь).",
        min: 1, max: 50, softMin: 1, softMax: 9, integer: true,
    }),
    JamGunChance: numericInfo({
        what: "Шанс клина оружия, %.",
        min: 0, max: 100, softMin: 0, softMax: 2, note: "0 — не клинит.",
    }),
    ConditionMax: numericInfo({
        what: "Максимальная прочность предмета.",
        min: 1, max: 500, softMin: 5, softMax: 20, integer: true, note: "Больше — дольше живёт до поломки.",
    }),
    ConditionLowerChanceOneIn: numericInfo({
        what: "Износ: шанс потерять 1 прочность равен 1 к N за использование.",
        min: 1, max: 10000, softMin: 50, softMax: 250, integer: true, note: "Больше N — медленнее изнашивается.",
    }),
    MetalValue: numericInfo({
        what: "Ценность металла при разборке/утилизации.",
        min: 0, max: 1000, softMin: 1, softMax: 100,
    }),
    UseEndurance: boolInfo({ what: "Тратит ли удары выносливость игрока." }),
    Ranged: boolInfo({ what: "Оружие дальнего боя (использует патроны и прицеливание)." }),
    IsAimedFirearm: boolInfo({ what: "Огнестрельное оружие с прицеливанием (Aiming)." }),
    KnockBackOnNoDeath: boolInfo({ what: "Отбрасывает цель, даже если удар не смертельный." }),
    SplatBloodOnNoDeath: boolInfo({ what: "Оставляет брызги крови, даже если удар не смертельный." }),
    SplatNumber: numericInfo({
        what: "Количество брызг крови за удар.",
        min: 0, max: 20, softMin: 1, softMax: 5, integer: true,
    }),
    SplatSize: numericInfo({
        what: "Размер брызг крови.",
        min: 0, max: 10, softMin: 1, softMax: 5,
    }),
    TwoHandWeapon: boolInfo({ what: "Оружие двуручное." }),
    RequiresEquippedBothHands: boolInfo({ what: "Для использования нужны обе руки." }),
    TreeDamage: numericInfo({
        what: "Урон деревьям за удар.",
        min: 0, max: 100, softMin: 0, softMax: 10, integer: true,
    }),
    FireMode: selectInfo({
        what: "Режим огня по умолчанию (в игре также зависит от правил корпуса).",
        options: ["Single", "Auto"],
    }),
    FireModePossibilities: textInfo({
        what: "Доступные режимы огня через «;».",
        examples: "Single;Auto",
    }),
    AmmoType: textInfo({
        what: "Тип патронов PZ, который использует оружие (для ванильных механик).",
        examples: "base:bullets_9mm, base:bullets_556",
    }),
    AttachmentType: selectInfo({
        what: "Тип крепления оружия в инвентаре (Holster, Rifle, BigWeapon, Back).",
        options: ["Holster", "Rifle", "BigWeapon", "Back"],
    }),
    chamberRoundType: selectInfo({
        what: "Тип досылания патрона в патронник.",
        options: ["LoadChamberHandgun", "LoadChamberRifle"],
    }),
    WeaponReloadType: selectInfo({
        what: "Тип перезарядки в ванильной механике.",
        options: ["handgun", "boltaction", "rifle", "shotgun"],
    }),
    SubCategory: textInfo({ what: "Подкатегория оружия (Firearm и т.п.).", examples: "Firearm" }),
    MinimumSwingtime: numericInfo({
        what: "Минимальное время взмаха/выстрела, сек.",
        min: 0, max: 10, softMin: 0.2, softMax: 2,
    }),
    Swingtime: numericInfo({
        what: "Базовое время взмаха, сек.",
        min: 0, max: 12, softMin: 0.3, softMax: 3,
    }),
    SwingAmountBeforeImpact: numericInfo({
        what: "Доля взмаха до момента попадания, 0..1.",
        min: 0, max: 1, softMin: 0, softMax: 0.5,
    }),
    ToHitModifier: numericInfo({
        what: "Модификатор шанса попадания для оружия.",
        min: -10, max: 10, softMin: 1, softMax: 2.5,
    }),
    NPCSoundBoost: numericInfo({
        what: "Множитель громкости выстрела для NPC (привлечение внимания).",
        min: 0, max: 10, softMin: 1, softMax: 2,
    }),
    SoundRadius: numericInfo({
        what: "Радиус распространения звука выстрела, тайлы.",
        min: 0, max: 500, softMin: 20, softMax: 200, integer: true,
    }),
    SoundVolume: numericInfo({
        what: "Громкость звука выстрела.",
        min: 0, max: 500, softMin: 5, softMax: 100, integer: true,
    }),
    SoundGain: numericInfo({
        what: "Усиление звука выстрела.",
        min: 0, max: 10, softMin: 1, softMax: 2,
    }),
    MinSightRange: numericInfo({
        what: "Минимальная дальность прицела/обзора, тайлы.",
        min: 0, max: 100, softMin: 1, softMax: 4,
    }),
    MaxSightRange: numericInfo({
        what: "Максимальная дальность прицела/обзора, тайлы.",
        min: 0, max: 100, softMin: 4, softMax: 20,
    }),
    AimingPerkCritModifier: numericInfo({
        what: "Бонус к криту от уровня навыка Aiming (целое число).",
        min: 0, max: 50, softMin: 0, softMax: 10, integer: true,
        note: "PZ парсит это поле как целое: дробное значение ломает загрузку скриптов.",
    }),
    AimingPerkHitChanceModifier: numericInfo({
        what: "Бонус к шансу попадания от уровня навыка Aiming.",
        min: 0, max: 50, softMin: 0, softMax: 10,
    }),
    AimingPerkMinAngleModifier: numericInfo({
        what: "Бонус к разбросу от уровня навыка Aiming.",
        min: 0, max: 1, softMin: 0, softMax: 0.1,
    }),
    AimingPerkRangeModifier: numericInfo({
        what: "Бонус к дальности от уровня навыка Aiming.",
        min: 0, max: 10, softMin: 0, softMax: 2,
    }),
    Icon: textInfo({
        what: "Имя иконки: файл common/media/textures/Item_<Icon>.png. Меняется в блоке «Иконка» формы.",
        examples: "Igstrel, IgstrelMk2",
    }),
    WeaponSprite: textInfo({
        what: "Спрайт/анимация оружия в руках. При добавлении или смене 3D-модели оружия обновляется автоматически: модель базы — NizshiyIgstrel.<ModelName>, модель base game — её имя.",
        examples: "Handgun03, NizshiyIgstrel.IgstrelBase_IgstrelMk2",
    }),
    DisplayCategory: textInfo({
        what: "Категория в инвентаре/луте.",
        examples: "Weapon",
    }),
    Tags: textInfo({
        what: "Теги предмета через «;» (начинаются с base:).",
        examples: "base:hasmetal;base:firearm",
    }),
    MuzzleFlashModelKey: textInfo({
        what: "Ключ модели вспышки выстрела.",
        examples: "muzzle_flash_handgun, muzzle_flash_assault_rifle",
    }),
    HitSound: textInfo({ what: "Имя звука попадания.", examples: "BulletImpact" }),
    ImpactSound: textInfo({ what: "Имя звука удара (null — без звука).", examples: "null" }),
    SwingSound: textInfo({ what: "Имя звука выстрела/взмаха.", examples: "M9Shoot, M16Shoot" }),
    RackSound: textInfo({ what: "Имя звука передёргивания затвора.", examples: "M9Rack, M16Rack" }),
    ClickSound: textInfo({ what: "Имя звука осечки.", examples: "M9Jam, M16Jam" }),
    InsertAmmoSound: textInfo({ what: "Имя звука установки патрона/магазина." }),
    InsertAmmoStartSound: textInfo({ what: "Имя звука начала установки." }),
    InsertAmmoStopSound: textInfo({ what: "Имя звука окончания установки." }),
    EjectAmmoSound: textInfo({ what: "Имя звука извлечения патрона." }),
    EjectAmmoStartSound: textInfo({ what: "Имя звука начала извлечения." }),
    EjectAmmoStopSound: textInfo({ what: "Имя звука окончания извлечения." }),
    BringToBearSound: textInfo({ what: "Имя звука прицеливания." }),
    AimReleaseSound: textInfo({ what: "Имя звука снятия с прицела." }),
    EquipSound: textInfo({ what: "Имя звука экипировки." }),
    UnequipSound: textInfo({ what: "Имя звука снятия." }),
    BreakSound: textInfo({ what: "Имя звука поломки." }),
    DropSound: textInfo({ what: "Имя звука выпадения." }),
    ShellFallSound: textInfo({ what: "Имя звука падения гильзы." }),
    AttachSound: textInfo({ what: "Имя звука установки обвеса." }),
    DetachSound: textInfo({ what: "Имя звука снятия обвеса." }),
    ItemType: textInfo({
        what: "Тип предмета PZ (для оружия обычно base:weapon).",
        examples: "base:weapon",
    }),
    RunAnim: textInfo({ what: "Анимация бега с оружием.", examples: "Run_Weapon2" }),
    SwingAnim: textInfo({ what: "Анимация взмаха/стрельбы.", examples: "Handgun, Rifle" }),
    IdleAnim: textInfo({ what: "Анимация покоя с оружием.", examples: "Idle_Weapon2" }),
    DisplayName: textInfo({ what: "Отображаемое имя в скрипте (обычно пусто — имя берётся из переводов)." }),
});

/**
 * Builds tooltip data for a field: { title, lines: [text...], range, what,
 * limits, example, note }. Works for script descriptors using WEAPON_FIELD_INFO
 * and for descriptor min/max limits. Returns null when there is nothing to show.
 */
export function fieldTooltipInfo(key, descriptor = null) {
    const info = WEAPON_FIELD_INFO[key] ?? null;
    if (!info) {
        return null;
    }
    const result = buildInfo(key, descriptor, info);
    if (info.kind === "number" && (info.softMin !== undefined || info.softMax !== undefined)) {
        result.range.softMin = info.softMin;
        result.range.softMax = info.softMax;
    }
    return result;
}

/** Tooltip reference for Lua-table platform fields of a weapon (section Оружие → fields above script). */
export const WEAPON_PLATFORM_INFO = Object.freeze({
    magazineSize: numericInfo({
        what: "Ёмкость магазина по умолчанию (platform.magazineSize). При сохранении синхронизируется с MaxAmmo в скрипте оружия.",
        min: 0, max: 100, softMin: 2, softMax: 30, integer: true,
    }),
    twoHanded: boolInfo({
        what: "Двуручная платформа (для оружия обычно совпадает с TwoHandWeapon/RequiresEquippedBothHands в скрипте).",
    }),
    fixedCaliber: selectInfo({
        what: "Жёстко закреплённый калибр платформы: если задан, оружие всегда использует его (для пистолета — Pistol; пусто — калибр задаёт корпус).",
    }),
    defaultBody: selectInfo({
        what: "Корпус по умолчанию для нового оружия этой платформы (должен существовать в IgstrelBodies.LIST и относиться к этой платформе).",
    }),
    defaultCaliber: selectInfo({
        what: "Калибр по умолчанию для нового оружия этой платформы (должен поддерживаться defaultBody).",
    }),
});

/**
 * Builds tooltip data for weapon platform fields (numericInfo/selectInfo/boolInfo).
 */
export function platformFieldTooltipInfo(key, descriptor = null) {
    const info = WEAPON_PLATFORM_INFO[key];
    if (!info) return null;
    return buildInfo(key, descriptor, info);
}

function buildInfo(key, descriptor, info) {
    const range = {};
    let rangeTitle = "Задаётся в форме";
    if (info.kind === "number") {
        const min = NUM(descriptor?.min) ?? NUM(info.min);
        const max = NUM(descriptor?.max) ?? NUM(info.max);
        rangeTitle = info.integer ? "Целое число" : "Число";
        range.hard = describeLimits(min, max);
        range.min = min;
        range.max = max;
        if (info.softMin !== undefined || info.softMax !== undefined) {
            range.soft = describeLimits(NUM(info.softMin), NUM(info.softMax));
        }
    } else if (info.kind === "boolean") {
        rangeTitle = "Переключатель";
        range.hard = "true / false";
    } else if (info.kind === "select") {
        rangeTitle = "Выбор из списка";
        range.hard = Array.isArray(info.options) && info.options.length > 0
            ? info.options.join(", ")
            : "одно значение из списка (подсказки в поле)";
    } else {
        rangeTitle = "Строка";
        range.hard = "текст";
    }
    const lines = [];
    if (info.what) lines.push(info.what);
    if (info.typical) lines.push(`Обычно: ${info.typical}`);
    if (info.examples) lines.push(`Примеры: ${info.examples}`);
    if (info.note) lines.push(`Примечание: ${info.note}`);
    return {
        key,
        title: descriptor?.label ?? key,
        rangeTitle,
        range,
        what: info.what ?? "",
        lines,
        info,
    };
}
