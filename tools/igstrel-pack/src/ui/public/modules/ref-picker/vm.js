/**
 * Pure ViewModel for searchable reference pickers (e.g. calibers) (Step 3.3).
 * Zero DOM dependencies.
 */

function normalizeChoice(choice) {
    if (typeof choice === "string") return { value: choice, label: choice };
    if (choice && typeof choice === "object") {
        const value = String(choice.value ?? choice.id ?? "");
        return {
            value,
            label: String(choice.label ?? choice.title ?? value),
            group: choice.group ? String(choice.group) : undefined,
        };
    }
    return null;
}

export function createRefPickerVM(initial = {}, deps = {}) {
    const allowMultiple = deps.allowMultiple !== false;
    const required = Boolean(deps.required);
    const allowUnknown = Boolean(deps.allowUnknown);

    let selected = Array.isArray(initial?.selected)
        ? [...new Set(initial.selected.map((v) => String(v).trim()).filter(Boolean))]
        : [];
    let choices = Array.isArray(initial?.choices)
        ? initial.choices.map(normalizeChoice).filter((c) => c && c.value !== "")
        : [];
    let query = "";
    let error = null;

    const labelFor = (value) => {
        const hit = choices.find((c) => c.value === value);
        return hit ? hit.label : value;
    };

    function getAvailable() {
        const q = query.trim().toLowerCase();
        const taken = allowMultiple ? new Set(selected) : new Set();
        return choices.filter((choice) => {
            if (taken.has(choice.value)) return false;
            if (!q) return true;
            return choice.value.toLowerCase().includes(q)
                || choice.label.toLowerCase().includes(q);
        });
    }

    function validate() {
        const errors = [];
        if (error) errors.push({ path: "ref", message: error });
        if (required && selected.length === 0) {
            errors.push({ path: "ref", message: "Выберите хотя бы одно значение." });
        }
        if (!allowUnknown && choices.length > 0) {
            const known = new Set(choices.map((c) => c.value));
            for (const val of selected) {
                if (!known.has(val)) {
                    errors.push({ path: "ref", message: `Неизвестная ссылка: ${val}` });
                }
            }
        }
        return { valid: errors.length === 0, errors };
    }

    function getState() {
        const validation = validate();
        return {
            selected: selected.slice(),
            selectedItems: selected.map((value) => ({ value, label: labelFor(value) })),
            choices: choices.map((c) => ({ ...c })),
            available: getAvailable(),
            query,
            error,
            valid: validation.valid,
            errors: validation.errors,
        };
    }

    function setQuery(nextQuery) {
        query = String(nextQuery ?? "");
        return getState();
    }

    function setChoices(nextChoices) {
        choices = Array.isArray(nextChoices)
            ? nextChoices.map(normalizeChoice).filter((c) => c && c.value !== "")
            : [];
        return getState();
    }

    function add(value) {
        const clean = String(value ?? "").trim();
        if (!clean) {
            error = "Выберите значение из списка.";
            return { ok: false, error, state: getState() };
        }
        if (allowMultiple && selected.includes(clean)) {
            error = `Значение «${clean}» уже добавлено.`;
            return { ok: false, error, state: getState() };
        }
        error = null;
        selected = allowMultiple ? [...selected, clean] : [clean];
        return { ok: true, state: getState() };
    }

    function remove(value) {
        const clean = String(value ?? "");
        const next = selected.filter((item) => item !== clean);
        if (next.length === selected.length) return { ok: false, state: getState() };
        selected = next;
        error = null;
        return { ok: true, state: getState() };
    }

    function removeAt(index) {
        if (!Number.isInteger(index) || index < 0 || index >= selected.length) {
            return { ok: false, state: getState() };
        }
        selected = selected.filter((_, i) => i !== index);
        error = null;
        return { ok: true, state: getState() };
    }

    return {
        getState,
        setQuery,
        setChoices,
        add,
        remove,
        removeAt,
        validate,
    };
}
