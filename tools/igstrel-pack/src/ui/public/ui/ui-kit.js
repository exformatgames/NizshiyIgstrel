/**
 * Shared vanilla DOM helpers and UI state preservation (Step 1.1).
 * No dependencies, no bindings, no observers.
 */

const BOOL_PROPS = new Set(["checked", "disabled", "hidden", "multiple", "open", "readOnly", "required", "selected"]);

function escapeSelectorValue(value) {
    const str = String(value);
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        return CSS.escape(str);
    }
    return str.replace(/["\\]/g, "\\$&");
}

/**
 * Returns the stable UI key of an element (`data-key`, falling back to `data-field-key`).
 */
export function getUiKey(el) {
    const key = el?.dataset?.key;
    if (typeof key === "string" && key.length > 0) return key;
    const fieldKey = el?.dataset?.fieldKey;
    if (typeof fieldKey === "string" && fieldKey.length > 0) return fieldKey;
    return null;
}

/**
 * Clamps text selection bounds into [0, length].
 */
export function clampSelection(start, end, length) {
    const max = Math.max(0, Number.isFinite(length) ? Math.floor(length) : 0);
    const clamp = (value) => {
        if (!Number.isFinite(value)) return null;
        return Math.min(max, Math.max(0, Math.floor(value)));
    };
    const nextStart = clamp(start);
    const nextEnd = clamp(end);
    if (nextStart === null || nextEnd === null) return null;
    return {
        start: Math.min(nextStart, nextEnd),
        end: Math.max(nextStart, nextEnd),
    };
}

/**
 * Minimal DOM element builder.
 */
export function createEl(tag, props = null, ...children) {
    const doc = globalThis.document;
    const el = doc.createElement(tag);
    if (props && typeof props === "object") {
        for (const [key, value] of Object.entries(props)) {
            if (value === undefined || value === null) continue;
            if (key === "className") {
                el.className = value;
            } else if (key === "text") {
                el.textContent = String(value);
            } else if (key === "dataset" && typeof value === "object") {
                for (const [dataKey, dataValue] of Object.entries(value)) {
                    if (dataValue !== undefined && dataValue !== null) {
                        el.dataset[dataKey] = String(dataValue);
                    }
                }
            } else if (key === "attrs" && typeof value === "object") {
                for (const [attrKey, attrValue] of Object.entries(value)) {
                    if (attrValue !== undefined && attrValue !== null) {
                        el.setAttribute(attrKey, String(attrValue));
                    }
                }
            } else if (key.startsWith("on") && typeof value === "function") {
                el.addEventListener(key.slice(2).toLowerCase(), value);
            } else if (BOOL_PROPS.has(key)) {
                el[key] = Boolean(value);
            } else if (key === "value") {
                el.value = String(value);
            } else {
                el.setAttribute(key, String(value));
            }
        }
    }
    const appendChild = (child) => {
        if (child === undefined || child === null || child === false) return;
        if (Array.isArray(child)) {
            for (const nested of child) appendChild(nested);
            return;
        }
        el.append(typeof child === "object" ? child : doc.createTextNode(String(child)));
    };
    for (const child of children) appendChild(child);
    return el;
}

function getSectionKey(detailsEl) {
    const section = detailsEl?.dataset?.section;
    if (typeof section === "string" && section.length > 0) return section;
    return getUiKey(detailsEl);
}

function findFocusableByKey(root, key) {
    const escaped = escapeSelectorValue(key);
    const direct = root.querySelector(`[data-key="${escaped}"]`)
        ?? root.querySelector(`[data-field-key="${escaped}"]`);
    if (!direct) return null;
    return direct;
}

function readSelection(el) {
    if (!el || typeof el.value !== "string") return null;
    try {
        if (typeof el.selectionStart !== "number" || typeof el.selectionEnd !== "number") {
            return null;
        }
        return {
            start: el.selectionStart,
            end: el.selectionEnd,
            direction: typeof el.selectionDirection === "string" ? el.selectionDirection : "none",
        };
    } catch {
        // Non-text inputs (e.g. checkbox, number in some browsers) throw on selectionStart.
        return null;
    }
}

/**
 * Captures scroll position, open `<details>` sections and focused element/caret
 * inside `root`.
 */
export function captureUiState(root, doc = globalThis.document) {
    if (!root) return null;
    const openSections = new Map();
    const detailsList = typeof root.querySelectorAll === "function"
        ? root.querySelectorAll("details")
        : [];
    for (const detailsEl of detailsList) {
        const key = getSectionKey(detailsEl);
        if (key) openSections.set(key, Boolean(detailsEl.open));
    }

    let focus = null;
    const active = doc?.activeElement ?? null;
    if (active && active !== root && (typeof root.contains !== "function" || root.contains(active))) {
        const key = getUiKey(active);
        if (key) {
            focus = {
                key,
                selection: readSelection(active),
            };
        }
    }

    return {
        scrollTop: Number.isFinite(root.scrollTop) ? root.scrollTop : 0,
        scrollLeft: Number.isFinite(root.scrollLeft) ? root.scrollLeft : 0,
        openSections,
        focus,
    };
}

/**
 * Restores a snapshot previously produced by `captureUiState`.
 */
export function restoreUiState(root, snapshot) {
    if (!root || !snapshot) return;

    if (snapshot.openSections && typeof root.querySelectorAll === "function") {
        for (const detailsEl of root.querySelectorAll("details")) {
            const key = getSectionKey(detailsEl);
            if (key && snapshot.openSections.has(key)) {
                detailsEl.open = snapshot.openSections.get(key);
            }
        }
    }

    if (snapshot.focus?.key && typeof root.querySelector === "function") {
        const target = findFocusableByKey(root, snapshot.focus.key);
        if (target && typeof target.focus === "function") {
            target.focus({ preventScroll: true });
            const sel = snapshot.focus.selection;
            if (sel && typeof target.setSelectionRange === "function" && typeof target.value === "string") {
                const clamped = clampSelection(sel.start, sel.end, target.value.length);
                if (clamped) {
                    try {
                        target.setSelectionRange(clamped.start, clamped.end, sel.direction);
                    } catch {
                        // Ignore input types that reject selection ranges.
                    }
                }
            }
        }
    }

    if (Number.isFinite(snapshot.scrollTop)) root.scrollTop = snapshot.scrollTop;
    if (Number.isFinite(snapshot.scrollLeft)) root.scrollLeft = snapshot.scrollLeft;
}

/**
 * Executes `renderFn()` while preserving focus, caret, open sections and scroll.
 */
export function preserveUiState(root, renderFn, doc = globalThis.document) {
    const snapshot = captureUiState(root, doc);
    const result = renderFn();
    restoreUiState(root, snapshot);
    return result;
}

/**
 * Sets both `data-key` and `data-field-key` so new and existing selectors agree.
 */
export function setFieldKey(el, key) {
    if (!el || typeof key !== "string" || key.length === 0) return el;
    el.dataset.key = key;
    el.dataset.fieldKey = key;
    return el;
}

/**
 * Updates validation error text and invalid state on a field wrapper without
 * rebuilding the surrounding form.
 */
export function setFieldError(fieldEl, message = "") {
    if (!fieldEl) return;
    const text = typeof message === "string" ? message.trim() : "";
    const hasError = text.length > 0;
    const control = typeof fieldEl.querySelector === "function"
        ? fieldEl.querySelector("input, textarea, select")
        : null;
    if (control?.classList) {
        control.classList.toggle("invalid", hasError);
        if (typeof control.setAttribute === "function") {
            if (hasError) control.setAttribute("aria-invalid", "true");
            else if (typeof control.removeAttribute === "function") control.removeAttribute("aria-invalid");
        }
    }
    const errorEl = typeof fieldEl.querySelector === "function"
        ? fieldEl.querySelector(".field-error")
        : null;
    if (errorEl) {
        errorEl.textContent = text;
        errorEl.hidden = !hasError;
    }
}

/**
 * Wraps a control in a labeled field container with consistent keys, optional
 * hint and an inline error slot.
 */
export function createField({ key, label, control, hint = "", error = "", className = "" } = {}) {
    const wrap = createEl("label", { className });
    setFieldKey(wrap, key);
    if (label !== undefined && label !== null && label !== "") {
        wrap.append(createEl("span", { className: "field-label", text: label }));
    }
    if (control) {
        if (key && !getUiKey(control)) setFieldKey(control, key);
        wrap.append(control);
    }
    if (hint) {
        wrap.append(createEl("span", { className: "field-hint", text: hint }));
    }
    const errorEl = createEl("span", { className: "field-error", text: error || "", hidden: !error });
    wrap.append(errorEl);
    if (error) setFieldError(wrap, error);
    return wrap;
}

/**
 * Creates a text input or textarea field.
 */
export function createTextField({
    key,
    label,
    value = "",
    placeholder = "",
    multiline = false,
    rows = 2,
    disabled = false,
    hint = "",
    error = "",
    className = "",
    onInput,
    onChange,
} = {}) {
    const control = multiline
        ? createEl("textarea", {
            rows,
            value: value ?? "",
            placeholder: placeholder || undefined,
            disabled,
            onInput: onInput ? (e) => onInput(e.target.value, e) : undefined,
            onChange: onChange ? (e) => onChange(e.target.value, e) : undefined,
        })
        : createEl("input", {
            type: "text",
            value: value ?? "",
            placeholder: placeholder || undefined,
            disabled,
            onInput: onInput ? (e) => onInput(e.target.value, e) : undefined,
            onChange: onChange ? (e) => onChange(e.target.value, e) : undefined,
        });
    return createField({ key, label, control, hint, error, className });
}

/**
 * Creates a numeric input field.
 */
export function createNumberField({
    key,
    label,
    value = "",
    min,
    max,
    step = "any",
    placeholder = "",
    disabled = false,
    hint = "",
    error = "",
    className = "",
    onInput,
    onChange,
} = {}) {
    const control = createEl("input", {
        type: "number",
        value: value ?? "",
        min,
        max,
        step,
        placeholder: placeholder || undefined,
        disabled,
        onInput: onInput ? (e) => onInput(e.target.value, e) : undefined,
        onChange: onChange ? (e) => onChange(e.target.value, e) : undefined,
    });
    return createField({ key, label, control, hint, error, className });
}

/**
 * Creates a checkbox field.
 */
export function createCheckboxField({
    key,
    label,
    checked = false,
    disabled = false,
    hint = "",
    error = "",
    className = "check-row",
    onChange,
} = {}) {
    const control = createEl("input", {
        type: "checkbox",
        checked: Boolean(checked),
        disabled,
        onChange: onChange ? (e) => onChange(Boolean(e.target.checked), e) : undefined,
    });
    const wrap = createEl("label", { className });
    setFieldKey(wrap, key);
    if (key) setFieldKey(control, key);
    wrap.append(control);
    if (label !== undefined && label !== null && label !== "") {
        wrap.append(createEl("span", { text: label }));
    }
    if (hint) {
        wrap.append(createEl("span", { className: "field-hint", text: hint }));
    }
    wrap.append(createEl("span", { className: "field-error", text: error || "", hidden: !error }));
    if (error) setFieldError(wrap, error);
    return wrap;
}

/**
 * Creates a `<select>` field from `{ value, label, disabled? }` options (or plain strings).
 */
export function createSelectField({
    key,
    label,
    value = "",
    options = [],
    disabled = false,
    hint = "",
    error = "",
    className = "",
    onChange,
} = {}) {
    const current = value ?? "";
    const optionEls = options.map((opt) => {
        const entry = typeof opt === "object" && opt !== null
            ? opt
            : { value: opt, label: String(opt) };
        const optValue = String(entry.value ?? "");
        return createEl("option", {
            value: optValue,
            text: entry.label ?? optValue,
            selected: optValue === String(current),
            disabled: Boolean(entry.disabled),
        });
    });
    const control = createEl("select", {
        disabled,
        onChange: onChange ? (e) => onChange(e.target.value, e) : undefined,
    }, optionEls);
    control.value = String(current);
    return createField({ key, label, control, hint, error, className });
}

/**
 * Updates a single field control inside `root` by `data-key`/`data-field-key`
 * without replacing surrounding DOM (`innerHTML = ""`).
 * Returns `true` if a control was updated.
 */
export function updateFieldValue(root, key, value, { doc = globalThis.document } = {}) {
    if (!root || !key || typeof root.querySelector !== "function") return false;
    const escaped = escapeSelectorValue(key);
    const matches = typeof root.querySelectorAll === "function"
        ? [
            ...root.querySelectorAll(`input[data-key="${escaped}"], textarea[data-key="${escaped}"], select[data-key="${escaped}"]`),
            ...root.querySelectorAll(`input[data-field-key="${escaped}"], textarea[data-field-key="${escaped}"], select[data-field-key="${escaped}"]`),
        ]
        : [];
    const control = matches[0] ?? findFocusableByKey(root, key);
    if (!control) return false;

    if (control.type === "checkbox") {
        const nextChecked = Boolean(value);
        if (control.checked === nextChecked) return false;
        control.checked = nextChecked;
        return true;
    }

    const nextValue = value === undefined || value === null ? "" : String(value);
    if (control.value === nextValue) return false;

    const isFocused = doc?.activeElement === control;
    const sel = isFocused ? readSelection(control) : null;
    control.value = nextValue;
    if (sel && typeof control.setSelectionRange === "function") {
        const clamped = clampSelection(sel.start, sel.end, nextValue.length);
        if (clamped) {
            try {
                control.setSelectionRange(clamped.start, clamped.end, sel.direction);
            } catch {
                // Ignore input types that reject selection ranges.
            }
        }
    }
    return true;
}

/**
 * Updates the summary badge text on a `<details class="form-section">` in place.
 */
export function setSectionSummary(detailsEl, summaryText = "") {
    if (!detailsEl || typeof detailsEl.querySelector !== "function") return;
    const summary = detailsEl.querySelector(":scope > summary") ?? detailsEl.querySelector("summary");
    if (!summary) return;
    const text = typeof summaryText === "string" ? summaryText : "";
    let badge = summary.querySelector(".section-summary");
    if (!text) {
        badge?.remove?.();
        return;
    }
    if (!badge) {
        badge = createEl("span", { className: "section-summary muted" });
        const errBadge = summary.querySelector(".section-error");
        if (errBadge && typeof summary.insertBefore === "function") {
            summary.insertBefore(badge, errBadge);
        } else {
            summary.append(badge);
        }
    }
    badge.textContent = text;
}

/**
 * Updates the error count badge and `.has-error` state on a section in place.
 */
export function setSectionErrorCount(detailsEl, count = 0) {
    if (!detailsEl || typeof detailsEl.querySelector !== "function") return;
    const summary = detailsEl.querySelector(":scope > summary") ?? detailsEl.querySelector("summary");
    if (!summary) return;
    const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    summary.classList?.toggle("has-error", n > 0);
    let errBadge = summary.querySelector(".section-error");
    if (n <= 0) {
        errBadge?.remove?.();
        return;
    }
    if (!errBadge) {
        errBadge = createEl("span", { className: "section-error" });
        summary.append(errBadge);
    }
    errBadge.textContent = `ошибок: ${n}`;
}

/**
 * Creates a collapsible `<details class="form-section">` matching `app.js`
 * (`createSectionContainer`) without touching global `state`.
 */
export function createSection({
    sectionKey,
    title = "",
    open = false,
    summaryText = "",
    errorCount = 0,
    className = "form-section",
    bodyClassName = "form form-grid section-body",
    onToggle,
} = {}) {
    const details = createEl("details", {
        className,
        open: Boolean(open),
        dataset: sectionKey ? { section: sectionKey } : undefined,
        onToggle: onToggle ? () => onToggle(Boolean(details.open), details) : undefined,
    });
    const summary = createEl("summary");
    summary.append(createEl("span", { className: "section-name", text: title || sectionKey || "" }));
    if (summaryText !== "") {
        summary.append(createEl("span", { className: "section-summary muted", text: summaryText }));
    }
    if (errorCount > 0) {
        summary.classList?.toggle("has-error", true);
        summary.append(createEl("span", { className: "section-error", text: `ошибок: ${errorCount}` }));
    }
    const body = createEl("div", { className: bodyClassName });
    details.append(summary, body);
    return { details, summary, body };
}

/**
 * Attaches open/close, Escape, backdrop-click and focus-return behavior to a
 * native `<dialog>` element (used for `folderDialog` / `newProjectDialog`).
 */
export function createDialogController(dialogEl, {
    onClose,
    closeOnBackdrop = true,
    doc = globalThis.document,
} = {}) {
    let lastFocused = null;
    let isOpen = Boolean(dialogEl?.open);

    const restoreFocus = () => {
        if (lastFocused && typeof lastFocused.focus === "function") {
            lastFocused.focus({ preventScroll: true });
        }
        lastFocused = null;
    };

    const handleClose = () => {
        const wasOpen = isOpen;
        isOpen = false;
        restoreFocus();
        if (wasOpen && typeof onClose === "function") onClose();
    };

    const handleClick = (event) => {
        if (closeOnBackdrop && event?.target === dialogEl) {
            close();
        }
    };

    const handleCancel = (event) => {
        event?.preventDefault?.();
        close();
    };

    dialogEl?.addEventListener?.("close", handleClose);
    dialogEl?.addEventListener?.("click", handleClick);
    dialogEl?.addEventListener?.("cancel", handleCancel);

    function open({ focusEl = null } = {}) {
        lastFocused = doc?.activeElement ?? null;
        isOpen = true;
        if (typeof dialogEl?.showModal === "function") {
            if (!dialogEl.open) dialogEl.showModal();
        } else if (dialogEl) {
            dialogEl.open = true;
        }
        if (focusEl && typeof focusEl.focus === "function") {
            focusEl.focus();
        }
    }

    function close() {
        if (!dialogEl) return;
        const wasOpen = isOpen || Boolean(dialogEl.open);
        isOpen = false;
        if (typeof dialogEl.close === "function" && dialogEl.open) {
            dialogEl.close();
        } else if (dialogEl.open) {
            dialogEl.open = false;
        }
        restoreFocus();
        if (wasOpen && typeof onClose === "function") onClose();
    }

    function destroy() {
        dialogEl?.removeEventListener?.("close", handleClose);
        dialogEl?.removeEventListener?.("click", handleClick);
        dialogEl?.removeEventListener?.("cancel", handleCancel);
        lastFocused = null;
    }

    return {
        open,
        close,
        destroy,
        isOpen: () => Boolean(dialogEl?.open ?? isOpen),
    };
}

/**
 * Builds a minimal native `<dialog>` shell and binds `createDialogController`.
 */
export function createDialog({
    title = "",
    className = "",
    onClose,
    closeOnBackdrop = true,
} = {}) {
    const dialog = createEl("dialog", { className });
    const header = createEl("div", { className: "dialog-head" });
    const titleEl = createEl("h3", { text: title });
    const body = createEl("div", { className: "dialog-body" });
    header.append(titleEl);
    dialog.append(header, body);
    const controller = createDialogController(dialog, { onClose, closeOnBackdrop });
    return { dialog, titleEl, body, ...controller };
}
