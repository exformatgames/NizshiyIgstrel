/**
 * Weapon builder: DOM panel view (WB-4).
 *
 * mountWeaponBuilder(host, vm, { onChange }) -> { render, refresh, destroy }
 *
 * Renders the collapsible "Конструктор" panel inside a host element in the
 * right column: header/summary, extra pack checkboxes, the "Сборка" editor
 * section and the result sections (stats, energy, magazines/R, weight, ammo,
 * price, derived metrics, warnings) with previous-recalc deltas and editing
 * highlight. All build state lives in the VM; the view only calls VM
 * operations and persists panel UI state (open/collapsed, expanded sections)
 * through the VM's storage wrapper.
 *
 * The view never touches app globals/sessions and re-renders through
 * `preserveUiState` so focus/caret/scroll inside the panel are kept.
 */

import {
    createEl,
    createSection,
    createSelectField,
    preserveUiState,
    setFieldKey,
    setSectionSummary,
} from "../../ui/ui-kit.js";
import { createWeaponBuilderStorage } from "./persist.js";
import { AMMO_EFFECT_DEFAULTS, catalogDisplayName } from "./data.js";

export const SLOT_LABELS = Object.freeze({
    mod: "Моды",
    muzzle: "Дуло",
    scope: "Прицел",
    stock: "Приклад",
    magazine: "Магазины",
    battery: "АКБ",
});

export const FIRE_MODE_LABELS = Object.freeze({
    Single: "Одиночный",
    Auto: "Автоматический",
    Burst: "Очередь",
});

const REASON_FALLBACK = Object.freeze({
    catalog_not_ready: "каталог ещё не загружен",
    unknown_platform: "платформа не найдена",
    unknown_body: "корпус не найден",
    unknown_caliber: "калибр не найден",
    unknown_mod: "мод не найден",
    already_installed: "уже установлен",
    incompatible_platform: "несовместим с платформой",
    incompatible_body: "несовместим с корпусом",
    incompatible_caliber: "несовместим с калибром",
    slot_full: "слот занят",
    slot_unavailable: "слот недоступен",
    missing_requirement: "нужен другой мод",
    conflict: "конфликт с другим модом",
    unknown_magazine: "магазин не найден",
    unknown_battery: "АКБ не найдена",
    unknown_ammo_type: "тип патронов не найден",
    invalid_ammo: "некорректное число патронов",
    invalid_charge: "некорректный заряд",
    no_magazine: "магазин не установлен",
    no_battery: "АКБ не установлена",
    unsupported_fire_mode: "режим огня недоступен",
});

export const AMMO_EFFECT_LABELS = Object.freeze({
    damagePercent: "Бонус урона патрона",
    pierceTargets: "Пробитие (pierceTargets)",
    pierceFromCaliber: "Пробитие по калибру",
    knockdownPercent: "Сбивание (патрон)",
    pushBackPercent: "Отталкивание (патрон)",
    alwaysKnockdown: "Всегда сбивает",
    armorIgnorePercent: "Игнор брони",
    armorDamageScale: "Урон по броне",
    stickChance: "Прилипание",
    stickSurviveChance: "Шанс остаться",
    igniteChance: "Поджог",
    ignitePartBurn: "Поджигает часть",
    groundFireChance: "Огонь на земле",
    explosionRadius: "Радиус взрыва",
    explosionDamagePercent: "Урон взрыва",
    explosionFalloff: "Затухание взрыва",
    explosionKnockdownPercent: "Сбивание взрывом",
    explosionFireChance: "Поджог взрывом",
    explosionSound: "Звук взрыва",
});

export const PRICE_KIND_LABELS = Object.freeze({
    platform: "Оружие",
    body: "Корпус",
    mod: "Мод",
    attachment: "Модуль",
    magazine: "Магазин",
    battery: "АКБ",
});

const DEFAULT_SECTION_OPEN = Object.freeze({
    build: true,
    stats: true,
    warnings: true,
});

/* ------------------------------ formatting helpers ------------------------------ */

function finiteOrNull(value) {
    if (value === null || value === undefined || value === "") return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

/**
 * Formats a number for the compact panel: integers stay integers, fractional
 * values keep up to `digits` decimals with trailing zeros stripped.
 */
export function formatNumber(value, digits = 3, fallback = "—") {
    const num = finiteOrNull(value);
    if (num === null) return fallback;
    if (Number.isInteger(num)) return String(num);
    const factor = 10 ** digits;
    const rounded = Math.round(num * factor) / factor;
    if (Number.isInteger(rounded)) return String(rounded);
    return rounded.toFixed(digits).replace(/\.?0+$/, "");
}

export function formatPrice(value) {
    const num = finiteOrNull(value);
    if (num === null) return "—";
    return `${Math.round(num * 100) / 100} ₽`;
}

export function formatSigned(value, digits = 3) {
    const num = finiteOrNull(value);
    if (num === null) return "—";
    const text = formatNumber(num, digits);
    return num > 0 ? `+${text}` : text;
}

export function formatPercent(value, digits = 2) {
    const num = finiteOrNull(value);
    if (num === null) return "—";
    return `${formatNumber(num, digits)}%`;
}

export function formatMultiplier(value, digits = 3) {
    const num = finiteOrNull(value);
    if (num === null) return "—";
    return `×${formatNumber(num, digits)}`;
}

/** Formats one ammo effect value from the resolved effects object. */
export function formatAmmoEffect(key, value) {
    if (typeof value === "boolean") return value ? "да" : "нет";
    if (typeof value === "string") return value === "" ? "—" : value;
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    if (key === "armorDamageScale") return formatMultiplier(value);
    if (/Percent$|Chance$/.test(key)) return formatPercent(value);
    return formatNumber(value);
}

/** Human-readable "было → стало (±дельта)" for a delta change entry. */
export function formatDelta(change, digits = 3) {
    if (!change) return "";
    const { from, to, delta } = change;
    return `${formatNumber(from, digits)} → ${formatNumber(to, digits)} (${formatSigned(delta, digits)})`;
}

/**
 * One-line summary shown in the panel header (visible when collapsed).
 */
export function formatSummary(state) {
    if (!state || !state.ready || !state.stats) return "нет данных";
    const stats = state.stats;
    const parts = [
        `${formatNumber(stats.minDamage)}–${formatNumber(stats.maxDamage)}`,
        `C ${formatNumber(state.energy?.cost)}`,
        `${formatNumber(state.energy?.shots, 0)} выстр.`,
        `${formatNumber(state.weight?.final)} кг`,
        formatPrice(state.price?.total),
    ];
    const warnings = Array.isArray(state.warnings) ? state.warnings.length : 0;
    if (warnings > 0) parts.push(`⚠ ${warnings}`);
    if (state.dirty) parts.push("● изменено");
    return parts.join(" · ");
}

/**
 * Groups mod options by slot type, preserving catalog order and slot limits.
 * Adds `editing` flags for the currently edited entity.
 */
export function groupModsBySlot(options, editing = null) {
    const mods = Array.isArray(options?.mods) ? options.mods : [];
    const slots = Array.isArray(options?.modSlots) ? options.modSlots : [];
    const seen = new Set();
    const groups = [];
    const editingId = editing?.kind === "mod" ? editing.id : null;

    for (const slot of slots) {
        const slotType = slot.slotType;
        if (seen.has(slotType)) continue;
        seen.add(slotType);
        const slotMods = mods
            .filter((mod) => mod.slotType === slotType)
            .map((mod) => ({ ...mod, editing: editingId !== null && mod.id === editingId && mod.installed }));
        // Capacity-only slot types (magazine/battery) and slots with no mods in
        // the catalog have nothing to install, so they are not listed as mod groups.
        if (slotMods.length === 0) continue;
        groups.push({
            slotType,
            label: SLOT_LABELS[slotType] ?? slotType,
            limit: slot.limit ?? 0,
            used: slot.used ?? slotMods.filter((mod) => mod.installed).length,
            mods: slotMods,
        });
    }
    for (const mod of mods) {
        if (seen.has(mod.slotType)) continue;
        seen.add(mod.slotType);
        const slotMods = mods
            .filter((entry) => entry.slotType === mod.slotType)
            .map((entry) => ({ ...entry, editing: editingId !== null && entry.id === editingId && entry.installed }));
        groups.push({
            slotType: mod.slotType,
            label: SLOT_LABELS[mod.slotType] ?? mod.slotType,
            limit: slots.find((slot) => slot.slotType === mod.slotType)?.limit ?? 0,
            used: slotMods.filter((entry) => entry.installed).length,
            mods: slotMods,
        });
    }
    return groups;
}

/* ------------------------------ panel state ------------------------------ */

function normalizePanel(panel) {
    const source = panel && typeof panel === "object" ? panel : {};
    return {
        open: typeof source.open === "boolean" ? source.open : true,
        collapsed: typeof source.collapsed === "boolean" ? source.collapsed : false,
        sections: source.sections && typeof source.sections === "object" ? { ...source.sections } : {},
    };
}

/* ------------------------------ mount ------------------------------ */

export function mountWeaponBuilder(host, vm, { onChange } = {}) {
    if (!host) throw new Error("mountWeaponBuilder: host element is required");
    if (!vm || typeof vm.getState !== "function") throw new Error("mountWeaponBuilder: vm is required");

    const storage = vm.storage ?? createWeaponBuilderStorage();
    let panel = normalizePanel(storage.loadPanel());
    let mounted = true;
    let lastError = "";
    let unsubscribe = null;

    function persistPanel() {
        storage.savePanel(panel);
    }

    function sectionOpen(key) {
        if (Object.hasOwn(panel.sections, key)) return Boolean(panel.sections[key]);
        return DEFAULT_SECTION_OPEN[key] === true;
    }

    function setSectionOpen(key, open) {
        panel.sections[key] = Boolean(open);
        persistPanel();
    }

    function togglePanel() {
        panel.open = !panel.open;
        panel.collapsed = !panel.open;
        persistPanel();
        render();
    }

    function reasonText(result) {
        if (!result) return "Операция не выполнена";
        if (typeof result.reasonText === "string" && result.reasonText !== "") return result.reasonText;
        return REASON_FALLBACK[result.reason] ?? result.reason ?? "Операция не выполнена";
    }

    function run(operation) {
        const result = typeof operation === "function" ? operation() : operation;
        if (result && result.ok === false) {
            lastError = reasonText(result);
            render();
            return result;
        }
        lastError = "";
        if (typeof onChange === "function") onChange(vm.getState(), result);
        return result;
    }

    function editingMatches(kind, id) {
        const editing = vm.getState()?.editing;
        return Boolean(editing && editing.inCatalog && editing.kind === kind && editing.id === id);
    }

    function applyEditingClass(el, kind, id) {
        if (el && editingMatches(kind, id)) {
            el.classList.add("wb-editing");
            el.dataset.editing = "true";
        }
        return el;
    }

    /* ---------- header ---------- */

    function buildHeader(state) {
        const caret = createEl("span", {
            className: "panel-caret",
            text: panel.open ? "▾" : "▸",
            attrs: { "aria-hidden": "true" },
        });
        const summary = createEl("span", {
            className: "wb-summary",
            text: formatSummary(state),
        });
        const button = createEl("button", {
            type: "button",
            className: "wb-toggle",
            attrs: {
                "aria-expanded": panel.open ? "true" : "false",
                title: panel.open ? "Свернуть конструктор" : "Развернуть конструктор",
            },
            onClick: () => togglePanel(),
        }, caret, createEl("span", { className: "wb-title", text: "Конструктор" }), summary);
        setFieldKey(button, "wb.toggle");
        return createEl("h2", { className: "wb-panel-head" }, button);
    }

    /* ---------- extra packs ---------- */

    function buildExtraPacks(state, wrap) {
        const packs = state.catalogOptions?.extraPacks ?? [];
        if (packs.length === 0) return;
        const box = createEl("div", { className: "wb-extra-packs" });
        box.append(createEl("div", { className: "wb-subhead", text: "Другие паки" }));
        for (const pack of packs) {
            const checkbox = createEl("input", {
                type: "checkbox",
                checked: pack.selected,
                disabled: !pack.available && !pack.selected,
                onChange: (event) => {
                    const checked = Boolean(event.target.checked);
                    const current = Array.isArray(state.extraPacks) ? state.extraPacks.slice() : [];
                    const next = checked
                        ? [...current.filter((id) => id !== pack.id), pack.id]
                        : current.filter((id) => id !== pack.id);
                    run(() => vm.setExtraPacks(next));
                },
            });
            setFieldKey(checkbox, `wb.extraPack.${pack.id}`);
            const labelChildren = [checkbox, createEl("span", { text: pack.name || pack.id })];
            if (!pack.loaded) {
                labelChildren.push(createEl("span", { className: "wb-hint", text: "данные не загружены" }));
            }
            if (!pack.available) {
                labelChildren.push(createEl("span", { className: "wb-hint wb-warn", text: "пак не найден" }));
            }
            const label = createEl("label", {
                className: "wb-check-row",
                attrs: { title: pack.id },
            }, labelChildren);
            box.append(label);
        }
        wrap.append(box);
    }

    /* ---------- build section ---------- */

    function buildMods(state) {
        const groups = groupModsBySlot(state.catalogOptions, state.editing);
        const wrap = createEl("div", { className: "wb-mods" });
        wrap.append(createEl("div", { className: "wb-subhead", text: "Моды" }));
        if (groups.length === 0) {
            wrap.append(createEl("div", { className: "wb-empty-line", text: "Модов нет." }));
            return wrap;
        }
        for (const group of groups) {
            const groupEl = createEl("div", { className: "wb-mod-group" });
            groupEl.append(createEl("div", { className: "wb-group-head" },
                createEl("span", { className: "wb-group-name", text: group.label }),
                createEl("span", {
                    className: `wb-slot-count${group.limit > 0 && group.used >= group.limit ? " full" : ""}`,
                    text: `${group.used}/${group.limit}`,
                }),
            ));
            if (group.mods.length === 0) {
                groupEl.append(createEl("div", { className: "wb-empty-line", text: "нет доступных модов" }));
                wrap.append(groupEl);
                continue;
            }
            for (const mod of group.mods) {
                const blocked = !mod.installed && !mod.available;
                const checkbox = createEl("input", {
                    type: "checkbox",
                    checked: Boolean(mod.installed),
                    disabled: blocked,
                    onChange: () => {
                        run(() => vm.toggleMod(mod.id));
                    },
                });
                setFieldKey(checkbox, `wb.mod.${mod.id}`);
                const rowChildren = [
                    checkbox,
                    createEl("span", { className: "wb-mod-name", text: mod.name || mod.id }),
                ];
                if (mod.editing) {
                    rowChildren.push(createEl("span", { className: "wb-edit-badge", text: "редактируется" }));
                }
                if (blocked) {
                    rowChildren.push(createEl("span", { className: "wb-mod-reason", text: mod.reasonText || mod.reason }));
                }
                const row = createEl("label", {
                    className: `wb-check-row wb-mod-row${mod.installed ? " installed" : ""}${blocked ? " blocked" : ""}${mod.editing ? " wb-editing" : ""}`,
                    dataset: { modId: mod.id },
                    attrs: { title: mod.id },
                }, rowChildren);
                groupEl.append(row);
            }
            wrap.append(groupEl);
        }
        return wrap;
    }

    function buildMagazines(state) {
        const slots = state.catalogOptions?.magazineSlots ?? [];
        if (slots.length === 0) return null;
        const wrap = createEl("div", { className: "wb-magazines" });
        wrap.append(createEl("div", { className: "wb-subhead", text: "Магазины" }));
        const ammoOptions = [
            { value: "", label: "— тип патронов —" },
            ...(state.catalogOptions?.ammoTypes ?? []).map((ammo) => ({ value: ammo.id, label: ammo.name || ammo.id })),
        ];
        for (const slot of slots) {
            const row = createEl("div", { className: "wb-slot-block" });
            const header = createEl("div", { className: "wb-slot-head" },
                createEl("span", { text: `Магазин ${slot.slotIndex}` }),
            );
            row.append(header);

            const magSelect = createSelectField({
                key: `wb.mag.${slot.slotIndex}`,
                label: "Тип магазина",
                value: slot.current?.magId ?? "",
                options: [
                    { value: "", label: "— нет —" },
                    ...slot.options.map((option) => ({
                        value: option.magId,
                        label: `${option.name || option.magId} (${option.capacity})`,
                    })),
                ],
                onChange: (value) => {
                    run(() => vm.setMagazine(slot.slotIndex, value || null));
                },
            });
            applyEditingClass(magSelect, "magazine", slot.current?.magId);
            row.append(magSelect);

            if (slot.current) {
                const capacity = slot.options.find((option) => option.magId === slot.current.magId)?.capacity ?? 0;
                const current = slot.current;
                const ammoTypeField = createSelectField({
                    key: `wb.mag.${slot.slotIndex}.ammoType`,
                    label: "Тип патронов",
                    value: current.ammoType ?? "",
                    options: ammoOptions,
                    disabled: !(current.ammo > 0),
                    hint: current.ammo > 0 ? "" : "сначала укажите число патронов",
                    onChange: (value) => {
                        run(() => vm.setAmmoType(slot.slotIndex, value || null));
                    },
                });
                applyEditingClass(ammoTypeField, "ammoType", current.ammoType);
                const ammoInput = createEl("input", {
                    type: "number",
                    min: 0,
                    max: capacity,
                    step: 1,
                    value: String(current.ammo ?? 0),
                    onChange: (event) => {
                        run(() => vm.setAmmo(slot.slotIndex, event.target.value));
                    },
                });
                setFieldKey(ammoInput, `wb.mag.${slot.slotIndex}.ammo`);
                const ammoField = createEl("label", { className: "wb-field-inline" },
                    createEl("span", { className: "field-label", text: `Патронов (из ${capacity})` }),
                    ammoInput,
                );
                applyEditingClass(ammoField, "ammoType", current.ammoType);
                row.append(createEl("div", { className: "wb-inline-fields" }, ammoTypeField, ammoField));
            }
            wrap.append(row);
        }
        return wrap;
    }

    function buildBatteries(state) {
        const slots = state.catalogOptions?.batterySlots ?? [];
        if (slots.length === 0) return null;
        const wrap = createEl("div", { className: "wb-batteries" });
        wrap.append(createEl("div", { className: "wb-subhead", text: "АКБ" }));
        const batteryOptions = state.catalogOptions?.batteries ?? [];
        for (const slot of slots) {
            const row = createEl("div", { className: "wb-slot-block" });
            row.append(createEl("div", { className: "wb-slot-head" },
                createEl("span", { text: `АКБ ${slot.slotIndex}` }),
            ));
            const batterySelect = createSelectField({
                key: `wb.battery.${slot.slotIndex}`,
                label: "Тип АКБ",
                value: slot.current?.batteryId ?? "",
                options: [
                    { value: "", label: "— нет —" },
                    ...batteryOptions.map((battery) => ({
                        value: battery.itemType,
                        label: `${battery.name || battery.id} (${battery.capacity})`,
                    })),
                ],
                onChange: (value) => {
                    run(() => vm.setBattery(slot.slotIndex, value || null));
                },
            });
            applyEditingClass(batterySelect, "battery", slot.current?.batteryId);
            row.append(batterySelect);
            if (slot.current) {
                const capacity = batteryOptions.find((battery) => battery.itemType === slot.current.batteryId)?.capacity ?? 0;
                const chargeInput = createEl("input", {
                    type: "number",
                    min: 0,
                    max: capacity,
                    step: 1,
                    value: String(slot.current.charge ?? 0),
                    onChange: (event) => {
                        run(() => vm.setBatteryCharge(slot.slotIndex, event.target.value));
                    },
                });
                setFieldKey(chargeInput, `wb.battery.${slot.slotIndex}.charge`);
                const chargeField = createEl("label", { className: "wb-field-inline" },
                    createEl("span", { className: "field-label", text: `Заряд (из ${capacity})` }),
                    chargeInput,
                );
                applyEditingClass(chargeField, "battery", slot.current.batteryId);
                row.append(chargeField);
            }
            wrap.append(row);
        }
        return wrap;
    }

    function buildBuildSection(state) {
        const options = state.catalogOptions;
        const { details, body } = createSection({
            sectionKey: "wb.build",
            title: "Сборка",
            open: sectionOpen("build"),
            className: "form-section wb-section",
            bodyClassName: "wb-section-body",
            onToggle: (open) => {
                if (!mounted) return;
                setSectionOpen("build", open);
            },
        });
        setSectionSummary(details, state.dirty ? "изменено" : "");

        const selectors = createEl("div", { className: "wb-selectors" });
        const platformField = createSelectField({
            key: "wb.platform",
            label: "Платформа",
            value: state.build.platformId ?? "",
            options: options.platforms.map((platform) => ({
                value: platform.id,
                label: platform.name || platform.id,
            })),
            onChange: (value) => {
                run(() => vm.setPlatform(value));
            },
        });
        applyEditingClass(platformField, "platform", state.build.platformId);
        selectors.append(platformField);

        const bodyField = createSelectField({
            key: "wb.body",
            label: "Корпус",
            value: state.build.bodyId ?? "",
            options: options.bodies.map((entry) => ({
                value: entry.id,
                label: `${entry.name || entry.id} · ${SLOT_LABELS.mod} ${entry.slots?.mod ?? 0}, магазины ${entry.slots?.magazine ?? 0}, АКБ ${entry.slots?.battery ?? 0}`,
            })),
            onChange: (value) => {
                run(() => vm.setBody(value));
            },
        });
        applyEditingClass(bodyField, "body", state.build.bodyId);
        selectors.append(bodyField);

        const caliberField = createSelectField({
            key: "wb.caliber",
            label: "Калибр",
            value: state.build.caliberId ?? "",
            options: options.calibers.map((caliber) => ({
                value: caliber.id,
                label: caliber.name || caliber.id,
            })),
            onChange: (value) => {
                run(() => vm.setCaliber(value));
            },
        });
        applyEditingClass(caliberField, "caliber", state.build.caliberId);
        selectors.append(caliberField);

        const fireModeField = createSelectField({
            key: "wb.fireMode",
            label: "Режим огня",
            value: state.build.fireMode ?? "",
            options: options.fireModes.map((mode) => ({
                value: mode.id,
                label: FIRE_MODE_LABELS[mode.id] ?? mode.id,
            })),
            onChange: (value) => {
                run(() => vm.setFireMode(value));
            },
        });
        selectors.append(fireModeField);

        const previewField = createSelectField({
            key: "wb.previewAmmo",
            label: "Патрон (превью)",
            value: state.build.previewAmmoType ?? "",
            options: options.ammoTypes.map((ammo) => ({
                value: ammo.id,
                label: ammo.name || ammo.id,
            })),
            onChange: (value) => {
                run(() => vm.setPreviewAmmo(value));
            },
        });
        applyEditingClass(previewField, "ammoType", state.build.previewAmmoType);
        selectors.append(previewField);
        body.append(selectors);

        body.append(buildMods(state));

        const magazines = buildMagazines(state);
        if (magazines) body.append(magazines);
        const batteries = buildBatteries(state);
        if (batteries) body.append(batteries);

        const actions = createEl("div", { className: "wb-actions" });
        if (state.dirty) {
            actions.append(createEl("span", { className: "wb-dirty-badge", text: "сборка изменена" }));
        }
        const resetBtn = createEl("button", {
            type: "button",
            title: "Вернуть сборку по умолчанию (платформа/корпус/калибр по умолчанию)",
            onClick: () => {
                run(() => vm.reset());
            },
        }, "Сбросить сборку");
        setFieldKey(resetBtn, "wb.reset");
        actions.append(resetBtn);
        body.append(actions);

        return details;
    }

    /* ---------- result sections (WB-4b) ---------- */

    function deltaFor(state, group, key) {
        const change = state.deltas?.byGroup?.[group]?.[key];
        return change && Number.isFinite(change.delta) && Math.abs(change.delta) >= 1e-9 ? change : null;
    }

    function isEditing(state, kind, id) {
        const editing = state.editing;
        return Boolean(editing?.installed && editing.kind === kind && id !== null && id !== undefined && editing.id === id);
    }

    function subhead(text) {
        return createEl("div", { className: "wb-subhead", text });
    }

    /** Adds a `prefix:` label without repeating it when the catalog name already has one. */
    function prefixedName(prefix, name) {
        return name.toLowerCase().startsWith(prefix.toLowerCase()) ? name : `${prefix}: ${name}`;
    }

    /** Prefixes a slot number without repeating a prefix already present in the name. */
    function withSlot(name, index, prefix) {
        if (index === undefined || index === null) return name;
        if (name.toLowerCase().startsWith(prefix.toLowerCase())) return `${name} · слот ${index}`;
        return `${prefix} ${index}: ${name}`;
    }

    function makeRow({ label, value, delta = null, editing = false, className = "", title = "" }) {
        const classes = ["wb-row"];
        if (className) classes.push(className);
        if (delta) classes.push("wb-changed");
        if (editing) classes.push("wb-editing");
        const children = [
            createEl("span", { className: "wb-row-label", text: label }),
            createEl("span", { className: "wb-row-value", text: value }),
        ];
        if (delta) {
            const direction = delta.delta > 0 ? "up" : delta.delta < 0 ? "down" : "same";
            children.push(createEl("span", {
                className: `wb-delta ${direction}`,
                text: formatDelta(delta),
                attrs: { title: "было → стало (изменение)" },
            }));
        }
        return createEl("div", {
            className: classes.join(" "),
            attrs: title ? { title } : undefined,
        }, children);
    }

    function emptyLine(text) {
        return createEl("div", { className: "wb-empty-line", text });
    }

    function makeSection(key, title, summaryText, builder) {
        const { details, body } = createSection({
            sectionKey: `wb.${key}`,
            title,
            open: sectionOpen(key),
            className: "form-section wb-section",
            bodyClassName: "wb-section-body",
            onToggle: (open) => {
                if (!mounted) return;
                setSectionOpen(key, open);
            },
        });
        setSectionSummary(details, summaryText);
        builder(body);
        return details;
    }

    function ammoName(state, typeId) {
        if (!typeId) return "—";
        const type = state.catalog?.ammoTypes?.[typeId];
        return type ? catalogDisplayName(type, "ru") : typeId;
    }

    function buildEditingBanner(state) {
        const editing = state.editing;
        if (!editing || !editing.installed) return null;
        return createEl("div", { className: "wb-editing-banner" },
            createEl("span", { className: "wb-edit-badge", text: "редактируется" }),
            createEl("span", { text: ` ${editing.name || editing.id} — участвует в текущей сборке` }),
        );
    }

    function buildStatsSection(state) {
        const stats = state.stats ?? {};
        const shot = state.shot ?? {};
        const rows = [];
        const add = (label, value, group, key, extra = {}) => {
            rows.push(makeRow({ label, value, delta: group ? deltaFor(state, group, key) : null, ...extra }));
        };

        rows.push(subhead("Урон"));
        add("Урон (мин)", formatNumber(stats.minDamage), "stats", "minDamage");
        add("Урон (макс)", formatNumber(stats.maxDamage), "stats", "maxDamage");
        add("Урон с патроном (мин)", formatNumber(shot.minDamage), "shot", "minDamage");
        add("Урон с патроном (макс)", formatNumber(shot.maxDamage), "shot", "maxDamage");
        add("Бонус урона патрона", `${formatSigned(shot.damagePercent ?? 0)}%`, "shot", "damagePercent");

        rows.push(subhead("Крит"));
        add("Шанс крита", formatPercent(stats.criticalChance), "stats", "criticalChance");
        add("Множитель крита", formatMultiplier(stats.critDmgMultiplier), "stats", "critDmgMultiplier");

        rows.push(subhead("Точность и дальность"));
        add("Точность (HitChance)", formatPercent(stats.hitChance), "stats", "hitChance");
        add("Разброс (MinAngle)", formatNumber(stats.minAngle), "stats", "minAngle");
        add("Дальность (мин)", formatNumber(stats.minRange), "stats", "minRange");
        add("Дальность (макс)", formatNumber(stats.maxRange), "stats", "maxRange");

        rows.push(subhead("Отдача и прицеливание"));
        add("Отдача (тики)", formatNumber(stats.recoilDelay), "stats", "recoilDelay");
        add("Прицеливание (тики)", formatNumber(stats.aimingTime), "stats", "aimingTime");

        rows.push(subhead("Прочность и износ"));
        add("Прочность", formatNumber(stats.conditionMax), "stats", "conditionMax");
        add("Износ (1 к N)", formatNumber(stats.conditionLowerChance), "stats", "conditionLowerChance");

        rows.push(subhead("Шум"));
        add("Радиус шума", formatNumber(stats.soundRadius), "stats", "soundRadius");
        add("Громкость шума", formatNumber(stats.soundVolume), "stats", "soundVolume");
        add("Усиление шума", formatNumber(stats.soundGain), "stats", "soundGain");

        rows.push(subhead("Сбивание и пробитие"));
        add("Сбивание", formatNumber(shot.knockdownMod ?? stats.knockdownMod), "shot", "knockdownMod");
        add("Отталкивание", formatNumber(shot.pushBackMod ?? stats.pushBackMod), "shot", "pushBackMod");
        add("Пробитие (целей)", formatNumber(shot.pierce ?? 0), "shot", "pierce");
        add("Макс. целей (HitCount)", formatNumber(shot.maxHitCount ?? 1), "shot", "maxHitCount");
        if (shot.alwaysKnockdown) {
            rows.push(makeRow({ label: "Всегда сбивает", value: "да" }));
        }

        const summary = `${formatNumber(shot.minDamage)}–${formatNumber(shot.maxDamage)} · крит ${formatPercent(stats.criticalChance)} × ${formatNumber(stats.critDmgMultiplier)}`;
        return makeSection("stats", "Статы", summary, (body) => body.append(...rows));
    }

    function buildEnergySection(state) {
        const energy = state.energy ?? {};
        const rows = [];
        const d = (key) => deltaFor(state, "energy", key);
        const cost = finiteOrNull(energy.cost) ?? 0;
        rows.push(makeRow({
            label: "Стоимость выстрела C",
            value: `${formatNumber(cost / 100)} ед. (${formatNumber(cost)} сотых)`,
            delta: d("cost"),
        }));
        rows.push(makeRow({
            label: "Суммарный запас",
            value: `${formatNumber(energy.total)} сотых (${formatNumber((energy.total ?? 0) / 100)} ед.)`,
            delta: d("total"),
        }));
        rows.push(makeRow({
            label: "Выстрелов с заряда",
            value: formatNumber(energy.shots, 0),
            delta: d("shots"),
        }));
        rows.push(makeRow({
            label: "Остаток",
            value: `${formatNumber(energy.remainder)} сотых`,
            delta: d("remainder"),
        }));
        rows.push(makeRow({
            label: "Можно стрелять",
            value: energy.canFire ? "да" : "нет",
            className: energy.canFire ? "" : "wb-warn",
        }));

        rows.push(subhead("Источники"));
        const sources = Array.isArray(energy.sources) ? energy.sources : [];
        for (const source of sources) {
            const builtin = source.kind === "builtin";
            const battery = builtin ? null : state.catalog?.batteries?.[source.batteryId];
            const label = builtin
                ? "Встроенная АКБ"
                : withSlot(battery ? catalogDisplayName(battery, "ru") : source.batteryId, source.slotIndex, "АКБ");
            rows.push(makeRow({
                label,
                value: `${formatNumber(source.charge, 0)} / ${formatNumber(source.capacity, 0)}`,
                editing: !builtin && isEditing(state, "battery", source.batteryId),
            }));
        }
        const summary = `C ${formatNumber(cost / 100)} ед. · ${formatNumber(energy.shots, 0)} выстр.`;
        return makeSection("energy", "Энергия", summary, (body) => body.append(...rows));
    }

    function buildMagazineResultsSection(state) {
        const slots = state.catalogOptions?.magazineSlots ?? [];
        const rows = [subhead("Магазины")];
        let installed = 0;
        for (const slot of slots) {
            const current = slot.current;
            if (!current) continue;
            installed += 1;
            const option = slot.options.find((entry) => entry.magId === current.magId);
            const editing = isEditing(state, "magazine", current.magId)
                || (current.ammoType ? isEditing(state, "ammoType", current.ammoType) : false);
            const capacity = option?.capacity ?? 0;
            rows.push(makeRow({
                label: withSlot(option?.name || current.magId, slot.slotIndex, "Магазин"),
                value: `${formatNumber(current.ammo, 0)}/${formatNumber(capacity, 0)} · ${ammoName(state, current.ammoType)}`,
                editing,
            }));
        }
        if (installed === 0) rows.push(emptyLine("Магазины не установлены."));

        rows.push(subhead("Перезарядка"));
        const editingMagazine = Boolean(state.editing?.installed && state.editing?.kind === "magazine");
        rows.push(makeRow({
            label: "Смена магазина R",
            value: `${formatNumber(state.swap?.ticks)} тик.`,
            delta: deltaFor(state, "swap", "ticks"),
            editing: editingMagazine,
        }));
        if (state.swap?.percent) {
            rows.push(makeRow({
                label: "Модификатор скорости смены",
                value: `${formatSigned(state.swap.percent)}%`,
            }));
        }
        rows.push(makeRow({
            label: "Смена заряженного магазина",
            value: state.rules?.allowLoadedMagSwap ? "да" : "нет",
            editing: editingMagazine,
        }));
        rows.push(makeRow({
            label: "Горячая замена АКБ",
            value: state.rules?.batteryHotSwap ? "да" : "нет",
        }));
        const fireModes = Array.isArray(state.rules?.fireModes) ? state.rules.fireModes : [];
        rows.push(makeRow({
            label: "Режимы огня",
            value: fireModes.map((mode) => FIRE_MODE_LABELS[mode] ?? mode).join(", ") || "—",
        }));
        const summary = `R ${formatNumber(state.swap?.ticks)} тик. · магазинов: ${installed}`;
        return makeSection("magazines", "Магазины и R", summary, (body) => body.append(...rows));
    }

    function weightPartLabel(state, part) {
        const display = (entry) => (entry ? catalogDisplayName(entry, "ru") : part.id);
        if (part.kind === "body") {
            return prefixedName("Корпус", display(state.catalog?.bodies?.[part.id]));
        }
        if (part.kind === "mod") {
            return prefixedName("Мод", display(state.catalog?.mods?.[part.id]));
        }
        if (part.kind === "magazine") {
            return withSlot(display(state.catalog?.magazines?.[part.id]), part.slotIndex, "Магазин");
        }
        if (part.kind === "battery") {
            const full = prefixedName("АКБ", display(state.catalog?.batteries?.[part.id]));
            return part.slotIndex === undefined || part.slotIndex === null ? full : `${full} · слот ${part.slotIndex}`;
        }
        return `${part.kind}: ${part.id}`;
    }

    function weightPartEditing(state, part) {
        if (part.kind === "body") return isEditing(state, "body", part.id);
        if (part.kind === "mod") return isEditing(state, "mod", part.id);
        if (part.kind === "magazine") return isEditing(state, "magazine", part.id);
        if (part.kind === "battery") return isEditing(state, "battery", part.id);
        return false;
    }

    function buildWeightSection(state) {
        const weight = state.weight ?? {};
        const breakdown = weight.breakdown ?? {};
        const rows = [];
        rows.push(makeRow({
            label: "Итоговый вес",
            value: `${formatNumber(weight.final)} кг`,
            delta: deltaFor(state, "weight", "final"),
        }));
        rows.push(makeRow({
            label: "Сумма до модификаторов",
            value: `${formatNumber(weight.subtotal)} кг`,
        }));
        if (weight.percent) {
            rows.push(makeRow({ label: "Модификатор веса", value: `${formatSigned(weight.percent)}%` }));
        }
        if (weight.flat) {
            rows.push(makeRow({ label: "Плоская добавка", value: `${formatSigned(weight.flat)} кг` }));
        }

        rows.push(subhead("Разбивка"));
        const editingModInstalled = Boolean(state.editing?.installed && state.editing?.kind === "mod" && state.build.mods?.[state.editing.id]);
        rows.push(makeRow({
            label: "Оружие",
            value: `${formatNumber(breakdown.weapon)} кг`,
            editing: Boolean(state.editing?.installed && state.editing?.kind === "platform"),
        }));
        rows.push(makeRow({
            label: "Корпус",
            value: `${formatNumber(breakdown.body)} кг`,
            editing: isEditing(state, "body", state.build.bodyId),
        }));
        rows.push(makeRow({
            label: "Моды",
            value: `${formatNumber(breakdown.mods)} кг`,
            editing: editingModInstalled,
        }));
        rows.push(makeRow({
            label: "Магазины и патроны",
            value: `${formatNumber(breakdown.magazines)} кг`,
            editing: Boolean(state.editing?.installed && state.editing?.kind === "magazine"),
        }));
        rows.push(makeRow({
            label: "АКБ",
            value: `${formatNumber(breakdown.batteries)} кг`,
            editing: Boolean(state.editing?.installed && state.editing?.kind === "battery"),
        }));

        const parts = Array.isArray(weight.parts) ? weight.parts : [];
        if (parts.length > 0) {
            rows.push(subhead("Состав"));
            for (const part of parts) {
                rows.push(makeRow({
                    label: weightPartLabel(state, part),
                    value: `${formatNumber(part.weight)} кг`,
                    editing: weightPartEditing(state, part),
                }));
            }
        }
        const summary = `${formatNumber(weight.final)} кг`;
        return makeSection("weight", "Вес", summary, (body) => body.append(...rows));
    }

    function priceEditing(state, entry) {
        const editing = state.editing;
        if (!editing?.installed) return false;
        const map = {
            platform: "platform",
            body: "body",
            mod: "mod",
            attachment: "mod",
            magazine: "magazine",
            battery: "battery",
        };
        return map[entry.kind] === editing.kind && entry.id === editing.id;
    }

    function buildAmmoSection(state) {
        const ammo = state.ammo ?? {};
        const effects = ammo.effects ?? {};
        const typeId = ammo.typeId ?? state.build.previewAmmoType ?? null;
        const type = typeId ? state.catalog?.ammoTypes?.[typeId] : null;
        const name = ammoName(state, typeId);
        const editing = isEditing(state, "ammoType", typeId);
        const rows = [];

        rows.push(makeRow({ label: "Тип патронов", value: name, editing }));
        if (type?.extends) {
            rows.push(makeRow({ label: "Наследует", value: ammoName(state, type.extends) }));
        }
        rows.push(subhead("Эффекты"));
        rows.push(makeRow({
            label: "Пробитие (итого)",
            value: formatNumber(state.shot?.pierce ?? 0),
            delta: deltaFor(state, "shot", "pierce"),
            editing,
        }));
        for (const [key, defaultValue] of Object.entries(AMMO_EFFECT_DEFAULTS)) {
            const value = effects[key] ?? defaultValue;
            const alwaysShow = key === "damagePercent";
            if (!alwaysShow && Object.is(value, defaultValue)) continue;
            const delta = key === "damagePercent" ? deltaFor(state, "shot", "damagePercent") : null;
            rows.push(makeRow({
                label: AMMO_EFFECT_LABELS[key] ?? key,
                value: formatAmmoEffect(key, value),
                delta,
                editing,
            }));
        }
        const summary = `${name} · пробитие ${formatNumber(state.shot?.pierce ?? 0)}`;
        return makeSection("ammo", "Патрон (превью)", summary, (body) => body.append(...rows));
    }

    function buildPriceSection(state) {
        const price = state.price ?? {};
        const rows = [subhead("Позиции")];
        const entries = Array.isArray(price.entries) ? price.entries : [];
        if (entries.length === 0) rows.push(emptyLine("Позиций нет."));
        for (const entry of entries) {
            const kindLabel = PRICE_KIND_LABELS[entry.kind] ?? entry.kind;
            rows.push(makeRow({
                label: prefixedName(kindLabel, entry.name || entry.id),
                value: entry.priced ? formatPrice(entry.price) : "нет цены",
                editing: priceEditing(state, entry),
                className: entry.priced ? "" : "wb-warn",
            }));
        }

        rows.push(subhead("Установка"));
        rows.push(makeRow({
            label: "Замена корпуса",
            value: formatPrice(price.install?.bodySwap),
        }));
        for (const item of price.install?.mods ?? []) {
            const mod = state.catalog?.mods?.[item.id];
            const modName = mod ? catalogDisplayName(mod, "ru") : item.id;
            rows.push(makeRow({
                label: `Установка: ${modName}${item.custom ? " (станция)" : ""}`,
                value: formatPrice(item.cost),
            }));
        }
        rows.push(makeRow({
            label: "Установка модов (итого)",
            value: formatPrice(price.install?.modsTotal),
        }));
        rows.push(makeRow({
            label: "Установка (итого)",
            value: formatPrice(price.install?.total),
            delta: deltaFor(state, "price", "installTotal"),
        }));

        rows.push(subhead("Стоимость"));
        rows.push(makeRow({
            label: "Сумма по каталогу",
            value: formatPrice(price.catalogTotal),
            delta: deltaFor(state, "price", "catalogTotal"),
        }));
        rows.push(makeRow({
            label: "Итоговая цена",
            value: formatPrice(price.total),
            delta: deltaFor(state, "price", "total"),
        }));
        if (Array.isArray(price.unpriced) && price.unpriced.length > 0) {
            rows.push(createEl("div", {
                className: "wb-note wb-warn",
                text: `Без цены: ${price.unpriced.join(", ")}`,
            }));
        }
        const summary = formatPrice(price.total);
        return makeSection("price", "Цена", summary, (body) => body.append(...rows));
    }

    function buildDerivedSection(state) {
        const derived = state.derived ?? {};
        const rows = [];
        const add = (key, label, digits) => {
            rows.push(makeRow({
                label,
                value: formatNumber(derived[key], digits),
                delta: deltaFor(state, "derived", key),
            }));
        };
        add("averageDamage", "Средний урон выстрела", 3);
        add("shots", "Выстрелов с заряда", 0);
        add("totalDamage", "Суммарный урон с заряда", 3);
        add("damagePerWeight", "Урон / вес", 4);
        add("damagePerPrice", "Урон / цена", 5);
        add("energyPerWeight", "Энергия / вес", 4);
        rows.push(createEl("div", {
            className: "wb-note",
            text: "Оценочные значения (формулы не используются игрой).",
        }));
        const summary = `≈ ${formatNumber(derived.averageDamage)} урон · ${formatNumber(derived.totalDamage)} с заряда`;
        return makeSection("derived", "Оценочные метрики", summary, (body) => body.append(...rows));
    }

    function buildWarningsSection(state) {
        const warnings = Array.isArray(state.warnings) ? state.warnings : [];
        const rows = [];
        if (warnings.length === 0) {
            rows.push(emptyLine("Предупреждений нет."));
        } else {
            for (const warning of warnings) {
                const message = warning?.message || warning?.text || warning?.code || String(warning);
                const prefix = warning?.packId ? `[${warning.packId}] ` : "";
                rows.push(createEl("div", {
                    className: "wb-warning-item",
                    dataset: warning?.code ? { code: warning.code } : undefined,
                    text: `${prefix}${message}`,
                }));
            }
        }
        const summary = warnings.length > 0 ? `⚠ ${warnings.length}` : "нет";
        return makeSection("warnings", "Предупреждения", summary, (body) => body.append(...rows));
    }

    /* ---------- render ---------- */

    function render() {
        if (!mounted) return;
        preserveUiState(host, () => {
            const state = vm.getState();
            if (typeof host.replaceChildren === "function") host.replaceChildren();
            else host.innerHTML = "";

            const root = createEl("section", {
                className: "panel wb-panel",
                attrs: { "aria-label": "Конструктор оружия" },
            });
            root.append(buildHeader(state));

            if (panel.open) {
                const content = createEl("div", { className: "wb-panel-body" });
                if (lastError) {
                    content.append(createEl("div", { className: "wb-error", attrs: { role: "alert" }, text: lastError }));
                }
                if (!state.ready || !state.stats) {
                    content.append(createEl("div", {
                        className: "wb-empty muted",
                        text: "Конструктор ждёт данные базы и пака.",
                    }));
                    const warnings = Array.isArray(state.warnings) ? state.warnings : [];
                    for (const warning of warnings.slice(0, 5)) {
                        const text = warning?.text || warning?.message || warning?.code || String(warning);
                        content.append(createEl("div", { className: "wb-empty-line wb-warn", text }));
                    }
                } else {
                    buildExtraPacks(state, content);
                    content.append(buildBuildSection(state));
                    const editingBanner = buildEditingBanner(state);
                    if (editingBanner) content.append(editingBanner);
                    content.append(
                        buildStatsSection(state),
                        buildEnergySection(state),
                        buildMagazineResultsSection(state),
                        buildWeightSection(state),
                        buildAmmoSection(state),
                        buildPriceSection(state),
                        buildDerivedSection(state),
                        buildWarningsSection(state),
                    );
                }
                root.append(content);
            }
            host.append(root);
        });
    }

    function refresh() {
        render();
    }

    function destroy() {
        mounted = false;
        if (typeof unsubscribe === "function") unsubscribe();
        unsubscribe = null;
        if (typeof host.replaceChildren === "function") host.replaceChildren();
        else host.innerHTML = "";
    }

    if (typeof vm.subscribe === "function") {
        unsubscribe = vm.subscribe(() => {
            if (mounted) render();
        });
    }

    render();
    return { render, refresh, destroy };
}
