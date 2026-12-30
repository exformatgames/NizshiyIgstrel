/**
 * Thin View for searchable reference pickers (Step 3.3).
 * Shared contract:
 *   mountRefPicker(el, vm, { onChange }) -> { render(), destroy() }
 */

import { createEl, preserveUiState, setFieldKey } from "../../ui/ui-kit.js";

export function mountRefPicker(el, vm, {
    onChange,
    keyPrefix = "ref",
    searchPlaceholder = "Поиск…",
} = {}) {
    let mounted = true;

    function notify() {
        if (typeof onChange === "function") onChange(vm.getState());
    }

    function render() {
        if (!mounted || !el) return;
        preserveUiState(el, () => {
            el.innerHTML = "";
            const state = vm.getState();
            const wrap = createEl("div", { className: "ref-picker-view" });
            setFieldKey(wrap, keyPrefix);

            const searchInput = createEl("input", {
                type: "search",
                value: state.query,
                placeholder: searchPlaceholder,
                onInput: (e) => {
                    vm.setQuery(e.target.value);
                    render();
                },
            });
            setFieldKey(searchInput, `${keyPrefix}.search`);

            const select = createEl("select");
            setFieldKey(select, `${keyPrefix}.select`);
            if (state.available.length === 0) {
                select.append(createEl("option", { value: "", text: "— нет доступных —", disabled: true }));
            } else {
                for (const opt of state.available) {
                    select.append(createEl("option", { value: opt.value, text: opt.label }));
                }
            }

            const addBtn = createEl("button", {
                type: "button",
                text: "+",
                disabled: state.available.length === 0,
                onClick: () => {
                    const res = vm.add(select.value);
                    if (res.ok) notify();
                    render();
                },
            });

            const addRow = createEl("div", { className: "ref-picker-add" }, searchInput, select, addBtn);
            wrap.append(addRow);

            const list = createEl("div", { className: "ref-picker-selected" });
            for (let i = 0; i < state.selectedItems.length; i += 1) {
                const entry = state.selectedItems[i];
                const chip = createEl("span", { className: "ref-chip" },
                    createEl("span", { text: entry.label }),
                    createEl("button", {
                        type: "button",
                        text: "×",
                        attrs: { "aria-label": `Удалить ${entry.label}` },
                        onClick: () => {
                            const res = vm.removeAt(i);
                            if (res.ok) notify();
                            render();
                        },
                    }),
                );
                list.append(chip);
            }
            wrap.append(list);

            if (state.error) {
                wrap.append(createEl("div", { className: "field-error", text: state.error }));
            }

            el.append(wrap);
        });
    }

    function destroy() {
        mounted = false;
        if (el) el.innerHTML = "";
    }

    render();
    return { render, destroy };
}
