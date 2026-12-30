/**
 * Pure ViewModel for a RU/EN translation pair with auto-translate suggestions
 * (Step 3.1). Zero DOM dependencies.
 *
 * Guarantees:
 * - late async responses (stale `seq`) are ignored;
 * - manual edits to the target language while a request is in flight prevent
 *   auto-applying or showing a stale suggestion.
 */

const LANGUAGES = ["ru", "en"];
const otherOf = (lang) => (lang === "ru" ? "en" : "ru");

export function createTranslationsVM(initialValues = {}, { translateFn } = {}) {
    const values = {
        ru: String(initialValues?.ru ?? ""),
        en: String(initialValues?.en ?? ""),
    };
    const manualRevision = { ru: 0, en: 0 };
    const seq = { ru: 0, en: 0 };
    const suggestions = { ru: null, en: null };
    const errors = { ru: null, en: null };
    const loading = { ru: false, en: false };
    const dismissedFor = { ru: null, en: null };

    function getState() {
        return {
            values: { ...values },
            suggestions: { ...suggestions },
            errors: { ...errors },
            loading: { ...loading },
            canTranslate: {
                ru: values.en.trim() !== "",
                en: values.ru.trim() !== "",
            },
        };
    }

    function cancel(lang) {
        if (!LANGUAGES.includes(lang)) return;
        seq[lang] += 1;
        loading[lang] = false;
    }

    function dismiss(lang) {
        if (!LANGUAGES.includes(lang)) return getState();
        const sourceLang = otherOf(lang);
        dismissedFor[lang] = values[sourceLang].trim();
        suggestions[lang] = null;
        errors[lang] = null;
        return getState();
    }

    function setValue(lang, nextValue, { manual = true } = {}) {
        if (!LANGUAGES.includes(lang)) return getState();
        const text = String(nextValue ?? "");
        values[lang] = text;
        if (manual) {
            manualRevision[lang] += 1;
            // Invalidate any pending suggestion aimed at this field.
            cancel(lang);
            suggestions[lang] = null;
            errors[lang] = null;
        }
        // Source changed -> allow fresh suggestions for the other language.
        const target = otherOf(lang);
        if (dismissedFor[target] !== text.trim()) {
            dismissedFor[target] = null;
        }
        return getState();
    }

    async function requestTranslation(targetLang, { force = false } = {}) {
        if (!LANGUAGES.includes(targetLang)) return { ok: false, ignored: true, state: getState() };
        if (typeof translateFn !== "function") return { ok: false, ignored: true, state: getState() };

        const sourceLang = otherOf(targetLang);
        const sourceText = values[sourceLang].trim();
        if (!sourceText) {
            suggestions[targetLang] = null;
            errors[targetLang] = null;
            return { ok: false, ignored: true, state: getState() };
        }
        if (!force && values[targetLang].trim() !== "") {
            return { ok: false, ignored: true, state: getState() };
        }
        if (!force && dismissedFor[targetLang] === sourceText) {
            return { ok: false, ignored: true, state: getState() };
        }

        const mySeq = ++seq[targetLang];
        const targetRevAtStart = manualRevision[targetLang];
        loading[targetLang] = true;
        errors[targetLang] = null;

        let result;
        try {
            result = await translateFn({ from: sourceLang, to: targetLang, text: sourceText });
        } catch (cause) {
            if (seq[targetLang] !== mySeq) {
                return { ok: false, stale: true, state: getState() };
            }
            loading[targetLang] = false;
            errors[targetLang] = force ? (cause?.message ?? "Ошибка перевода.") : null;
            return { ok: false, error: errors[targetLang], state: getState() };
        }

        // Ignore stale responses or responses that raced with a manual edit.
        if (seq[targetLang] !== mySeq || (!force && manualRevision[targetLang] !== targetRevAtStart)) {
            return { ok: false, stale: true, state: getState() };
        }
        if (force && manualRevision[targetLang] !== targetRevAtStart) {
            return { ok: false, stale: true, state: getState() };
        }

        loading[targetLang] = false;
        const translated = typeof result === "string" ? result : (result?.text ?? "");
        if (!translated) {
            suggestions[targetLang] = null;
            errors[targetLang] = force ? "Пустой ответ переводчика." : null;
            return { ok: false, error: errors[targetLang], state: getState() };
        }
        suggestions[targetLang] = {
            text: translated,
            mode: values[targetLang].trim() === "" ? "insert" : "replace",
            from: sourceLang,
            sourceText,
        };
        return { ok: true, suggestion: suggestions[targetLang], state: getState() };
    }

    function applySuggestion(targetLang) {
        if (!LANGUAGES.includes(targetLang)) return { ok: false, state: getState() };
        const suggestion = suggestions[targetLang];
        if (!suggestion) return { ok: false, state: getState() };
        values[targetLang] = suggestion.text;
        suggestions[targetLang] = null;
        errors[targetLang] = null;
        return { ok: true, value: suggestion.text, state: getState() };
    }

    function validate() {
        const list = [];
        if (errors.ru) list.push({ path: "ru", message: errors.ru });
        if (errors.en) list.push({ path: "en", message: errors.en });
        return { valid: list.length === 0, errors: list };
    }

    return {
        getState,
        setValue,
        requestTranslation,
        applySuggestion,
        dismiss,
        cancel,
        validate,
    };
}
