/**
 * Weapon builder: DOM panel view (WB-4).
 *
 * mountWeaponBuilder(host, vm, { onChange }) -> { render, refresh, destroy }
 *
 * Renders the collapsible "Конструктор" panel inside a host element in the
 * right column (WB-4a: header/summary, extra pack checkboxes and the "Сборка"
 * section). All build state lives in the VM; the view only calls VM operations
 * and persists panel UI state (open/collapsed, expanded sections) through the
 * VM's storage wrapper.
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

const DEFAULT_SECTION_OPEN = Object.freeze({
    build: true,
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
        const { details, body, summary } = createSection({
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
        setSectionSummary(summary, state.dirty ? "изменено" : "");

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
                }
                root.append(content);
            }
            host.append(root);
        });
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
    return { render, destroy };
}
