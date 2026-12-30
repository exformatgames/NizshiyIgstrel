/**
 * Thin View for a RU/EN translation pair (Step 3.1).
 * Shared contract:
 *   mountTranslations(el, vm, { onChange }) -> { render(), destroy() }
 */

import { createEl, preserveUiState, setFieldKey } from "../../ui/ui-kit.js";

const LANG_META = [
    { lang: "ru", label: "RU", buttonText: "EN→RU", otherLabel: "EN" },
    { lang: "en", label: "EN", buttonText: "RU→EN", otherLabel: "RU" },
];

export function mountTranslations(el, vm, {
    onChange,
    keyPrefix = "text",
    multiline = false,
    rows = 2,
    debounceMs = 650,
} = {}) {
    let mounted = true;
    const timers = { ru: null, en: null };

    function clearTimer(lang) {
        if (timers[lang] !== null) {
            clearTimeout(timers[lang]);
            timers[lang] = null;
        }
    }

    function scheduleAuto(targetLang) {
        clearTimer(targetLang);
        timers[targetLang] = setTimeout(async () => {
            timers[targetLang] = null;
            if (!mounted) return;
            const res = await vm.requestTranslation(targetLang, { force: false });
            if (mounted && !res.stale && !res.ignored) render();
        }, debounceMs);
    }

    function notify() {
        if (typeof onChange === "function") onChange(vm.getState());
    }

    function render() {
        if (!mounted || !el) return;
        preserveUiState(el, () => {
            el.innerHTML = "";
            const state = vm.getState();
            const wrap = createEl("div", { className: "translations-pair" });
            setFieldKey(wrap, keyPrefix);

            for (const meta of LANG_META) {
                const { lang, label, buttonText } = meta;
                const otherLang = lang === "ru" ? "en" : "ru";
                const row = createEl("div", { className: "translation-cell" });
                const input = multiline
                    ? createEl("textarea", {
                        rows,
                        value: state.values[lang],
                        onInput: (e) => {
                            vm.setValue(lang, e.target.value, { manual: true });
                            notify();
                            scheduleAuto(otherLang);
                        },
                    })
                    : createEl("input", {
                        type: "text",
                        value: state.values[lang],
                        onInput: (e) => {
                            vm.setValue(lang, e.target.value, { manual: true });
                            notify();
                            scheduleAuto(otherLang);
                        },
                    });
                setFieldKey(input, `${keyPrefix}.${lang}`);

                const translateBtn = createEl("button", {
                    type: "button",
                    className: "translate-btn",
                    text: buttonText,
                    disabled: !state.canTranslate[lang] || state.loading[lang],
                    onClick: async () => {
                        clearTimer(lang);
                        await vm.requestTranslation(lang, { force: true });
                        if (mounted) render();
                    },
                });

                const header = createEl("div", { className: "translation-head" },
                    createEl("span", { className: "field-label", text: label }),
                    translateBtn,
                );
                row.append(header, input);

                const suggestion = state.suggestions[lang];
                if (suggestion) {
                    const bar = createEl("div", { className: "translate-suggestion" },
                        createEl("span", { text: suggestion.text }),
                        createEl("button", {
                            type: "button",
                            text: suggestion.mode === "replace" ? "Заменить" : "Вставить",
                            onClick: () => {
                                const res = vm.applySuggestion(lang);
                                if (res.ok) {
                                    notify();
                                    render();
                                }
                            },
                        }),
                        createEl("button", {
                            type: "button",
                            text: "×",
                            onClick: () => {
                                vm.dismiss(lang);
                                render();
                            },
                        }),
                    );
                    row.append(bar);
                } else if (state.errors[lang]) {
                    row.append(createEl("div", { className: "field-error", text: state.errors[lang] }));
                }

                wrap.append(row);
            }

            el.append(wrap);
        });
    }

    function destroy() {
        mounted = false;
        clearTimer("ru");
        clearTimer("en");
        vm.cancel("ru");
        vm.cancel("en");
        if (el) el.innerHTML = "";
    }

    render();
    return { render, destroy };
}
