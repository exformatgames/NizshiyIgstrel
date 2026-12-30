/**
 * Thin View for the shared icon picker (Step 3.2).
 * Shared contract:
 *   mountIconPicker(el, vm, { onChange, onUpload }) -> { render(), destroy() }
 */

import { createEl, createSelectField, createTextField, preserveUiState, setFieldKey } from "../../ui/ui-kit.js";

const MODE_OPTIONS = [
    { value: "placeholder", label: "Заглушка (авто)" },
    { value: "reuse", label: "Reuse: иконка базы / пака" },
    { value: "library", label: "Библиотека assets/icons/" },
    { value: "file", label: "Файл PNG в проекте" },
    { value: "path", label: "Свой путь" },
];

export function mountIconPicker(el, vm, {
    onChange,
    onUpload,
    keyPrefix = "icon",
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
            const wrap = createEl("div", { className: "icon-picker-view" });
            setFieldKey(wrap, keyPrefix);

            const modeSelect = createSelectField({
                key: `${keyPrefix}.mode`,
                label: "Источник иконки",
                value: state.mode,
                options: MODE_OPTIONS,
                onChange: (nextMode) => {
                    vm.setMode(nextMode);
                    notify();
                    render();
                },
            });
            wrap.append(modeSelect);

            if (state.mode === "reuse" || state.mode === "library" || state.mode === "file") {
                const opts = state.options[state.mode] ?? [];
                const picker = createSelectField({
                    key: `${keyPrefix}.value`,
                    label: "Иконка",
                    value: state.value,
                    options: opts.length > 0 ? opts : [{ value: "", label: "— нет вариантов —", disabled: true }],
                    onChange: (nextValue) => {
                        vm.setValue(nextValue);
                        notify();
                        render();
                    },
                });
                wrap.append(picker);
            } else if (state.mode === "path") {
                wrap.append(createTextField({
                    key: `${keyPrefix}.path`,
                    label: "Путь к PNG",
                    value: state.value,
                    placeholder: "icons/my_item.png",
                    onInput: (nextValue) => {
                        vm.setValue(nextValue);
                        notify();
                    },
                }));
            }

            if (typeof onUpload === "function" && state.mode === "file") {
                const fileInput = createEl("input", {
                    type: "file",
                    accept: "image/png",
                    hidden: true,
                    onChange: async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                            const uploaded = await onUpload(file);
                            if (uploaded) {
                                vm.setMode("file", uploaded);
                                notify();
                            }
                        } catch (cause) {
                            vm.setError(cause?.message ?? "Ошибка загрузки PNG.");
                        }
                        if (mounted) render();
                    },
                });
                const uploadBtn = createEl("button", {
                    type: "button",
                    text: "Загрузить PNG…",
                    onClick: () => {
                        fileInput.value = "";
                        fileInput.click();
                    },
                });
                wrap.append(fileInput, uploadBtn);
            }

            if (state.previewUrl) {
                wrap.append(createEl("img", {
                    className: "icon-preview",
                    src: state.previewUrl,
                    width: 48,
                    height: 48,
                    alt: "Превью иконки",
                }));
            }

            if (state.sharedUsers.length > 0) {
                wrap.append(createEl("div", {
                    className: "field-hint",
                    text: `Общая иконка — также используется в: ${state.sharedUsers.join(", ")}`,
                }));
            }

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
