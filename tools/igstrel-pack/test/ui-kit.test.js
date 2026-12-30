import assert from "node:assert/strict";
import { test } from "node:test";
import {
    captureUiState,
    clampSelection,
    createDialogController,
    createSection,
    getUiKey,
    preserveUiState,
    restoreUiState,
    setFieldError,
    setFieldKey,
    setSectionErrorCount,
    setSectionSummary,
    updateFieldValue,
} from "../src/ui/public/ui/ui-kit.js";

function makeFakeRoot({ scrollTop = 0, scrollLeft = 0, details = [], elements = [] } = {}) {
    return {
        scrollTop,
        scrollLeft,
        contains(target) {
            return elements.includes(target) || details.includes(target);
        },
        querySelectorAll(selector) {
            if (selector === "details") return details;
            return [];
        },
        querySelector(selector) {
            const match = /^\[data-(key|field-key)="(.+)"\]$/.exec(selector);
            if (!match) return null;
            const attr = match[1] === "key" ? "key" : "fieldKey";
            const expected = match[2].replace(/\\(["\\])/g, "$1");
            return elements.find((el) => el.dataset?.[attr] === expected) ?? null;
        },
    };
}

test("getUiKey prefers data-key and falls back to data-field-key", () => {
    assert.equal(getUiKey({ dataset: { key: "k1", fieldKey: "f1" } }), "k1");
    assert.equal(getUiKey({ dataset: { fieldKey: "f1" } }), "f1");
    assert.equal(getUiKey({ dataset: {} }), null);
    assert.equal(getUiKey(null), null);
});

test("clampSelection clamps bounds safely and swaps inverted ranges", () => {
    assert.deepEqual(clampSelection(2, 5, 10), { start: 2, end: 5 });
    assert.deepEqual(clampSelection(7, 3, 10), { start: 3, end: 7 });
    assert.deepEqual(clampSelection(-4, 99, 6), { start: 0, end: 6 });
    assert.equal(clampSelection(undefined, 3, 6), null);
});

test("preserveUiState restores focus, caret, open sections and scroll across rerender", () => {
    const oldInput = {
        dataset: { fieldKey: "params.name" },
        value: "hello world",
        selectionStart: 5,
        selectionEnd: 5,
        selectionDirection: "forward",
    };
    const oldSection = { dataset: { section: "general" }, open: true };
    const oldRoot = makeFakeRoot({ scrollTop: 120, scrollLeft: 10, details: [oldSection], elements: [oldInput] });

    let focusedOptions = null;
    let appliedSelection = null;
    const newInput = {
        dataset: { fieldKey: "params.name" },
        value: "hi",
        focus(options) { focusedOptions = options; },
        setSelectionRange(start, end, direction) { appliedSelection = { start, end, direction }; },
    };
    const newSection = { dataset: { section: "general" }, open: false };

    const result = preserveUiState(oldRoot, () => {
        oldRoot.scrollTop = 0;
        oldRoot.scrollLeft = 0;
        oldRoot.querySelectorAll = (selector) => (selector === "details" ? [newSection] : []);
        oldRoot.querySelector = makeFakeRoot({ elements: [newInput] }).querySelector;
        return "rendered";
    }, { activeElement: oldInput });

    assert.equal(result, "rendered");
    assert.equal(newSection.open, true);
    assert.deepEqual(focusedOptions, { preventScroll: true });
    assert.deepEqual(appliedSelection, { start: 2, end: 2, direction: "forward" });
    assert.equal(oldRoot.scrollTop, 120);
    assert.equal(oldRoot.scrollLeft, 10);
});

test("captureUiState ignores focus outside root and non-text selection errors", () => {
    const checkbox = {
        dataset: { key: "flag.enabled" },
        value: "on",
        get selectionStart() { throw new Error("not supported"); },
    };
    const outside = { dataset: { key: "other" } };
    const root = makeFakeRoot({ scrollTop: 40, elements: [checkbox] });

    const snapOutside = captureUiState(root, { activeElement: outside });
    assert.equal(snapOutside.focus, null);
    assert.equal(snapOutside.scrollTop, 40);

    const snapCheckbox = captureUiState(root, { activeElement: checkbox });
    assert.deepEqual(snapCheckbox.focus, { key: "flag.enabled", selection: null });

    // Restoring when the target element disappears should be a no-op without throwing.
    restoreUiState(makeFakeRoot(), snapCheckbox);
});

test("setFieldKey writes both data-key and data-field-key", () => {
    const el = { dataset: {} };
    setFieldKey(el, "params.weight");
    assert.equal(el.dataset.key, "params.weight");
    assert.equal(el.dataset.fieldKey, "params.weight");
});

test("setFieldError toggles invalid class, aria-invalid and error text", () => {
    const classes = new Set();
    const attrs = new Map();
    const control = {
        classList: {
            toggle(name, force) {
                if (force) classes.add(name);
                else classes.delete(name);
            },
        },
        setAttribute(k, v) { attrs.set(k, v); },
        removeAttribute(k) { attrs.delete(k); },
    };
    const errorEl = { textContent: "", hidden: true };
    const fieldEl = {
        querySelector(sel) {
            if (sel === "input, textarea, select") return control;
            if (sel === ".field-error") return errorEl;
            return null;
        },
    };

    setFieldError(fieldEl, "Неверное значение");
    assert.equal(classes.has("invalid"), true);
    assert.equal(attrs.get("aria-invalid"), "true");
    assert.equal(errorEl.textContent, "Неверное значение");
    assert.equal(errorEl.hidden, false);

    setFieldError(fieldEl, "");
    assert.equal(classes.has("invalid"), false);
    assert.equal(attrs.has("aria-invalid"), false);
    assert.equal(errorEl.textContent, "");
    assert.equal(errorEl.hidden, true);
});

test("updateFieldValue updates text and checkbox in place and keeps caret clamped", () => {
    let appliedSelection = null;
    const textInput = {
        type: "text",
        dataset: { key: "params.title" },
        value: "abcdef",
        selectionStart: 5,
        selectionEnd: 5,
        selectionDirection: "none",
        setSelectionRange(start, end, direction) { appliedSelection = { start, end, direction }; },
    };
    const checkInput = {
        type: "checkbox",
        dataset: { key: "params.enabled" },
        checked: false,
    };
    const root = makeFakeRoot({ elements: [textInput, checkInput] });

    assert.equal(updateFieldValue(root, "params.title", "abcdef", { doc: { activeElement: textInput } }), false);
    assert.equal(updateFieldValue(root, "params.title", "xyz", { doc: { activeElement: textInput } }), true);
    assert.equal(textInput.value, "xyz");
    assert.deepEqual(appliedSelection, { start: 3, end: 3, direction: "none" });

    assert.equal(updateFieldValue(root, "params.enabled", true), true);
    assert.equal(checkInput.checked, true);
    assert.equal(updateFieldValue(root, "params.enabled", true), false);
    assert.equal(updateFieldValue(root, "params.missing", "1"), false);
});

function makeMiniDom() {
    class MiniEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.className = "";
            this.dataset = {};
            this.children = [];
            this.listeners = new Map();
            this.open = false;
            this.textContent = "";
            this.classList = {
                _set: new Set(),
                toggle: (name, force) => {
                    const add = force === undefined ? !this.classList._set.has(name) : Boolean(force);
                    if (add) this.classList._set.add(name);
                    else this.classList._set.delete(name);
                    this.className = [...this.classList._set].join(" ");
                },
                contains: (name) => this.classList._set.has(name),
            };
        }
        append(...nodes) {
            for (const node of nodes) {
                if (typeof node === "object" && node) {
                    node.parent = this;
                    this.children.push(node);
                }
            }
        }
        insertBefore(node, before) {
            const idx = this.children.indexOf(before);
            node.parent = this;
            if (idx === -1) this.children.push(node);
            else this.children.splice(idx, 0, node);
        }
        remove() {
            if (!this.parent) return;
            this.parent.children = this.parent.children.filter((c) => c !== this);
        }
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        dispatch(type) {
            for (const fn of this.listeners.get(type) ?? []) fn({ target: this });
        }
        querySelector(sel) {
            if (sel === ":scope > summary" || sel === "summary") {
                return this.children.find((c) => c.tagName === "SUMMARY") ?? null;
            }
            if (sel.startsWith(".")) {
                const cls = sel.slice(1);
                return this.children.find((c) => c.className.split(/\s+/).includes(cls)) ?? null;
            }
            return null;
        }
    }
    return {
        createElement: (tag) => new MiniEl(tag),
        createTextNode: (text) => ({ textContent: String(text) }),
    };
}

test("createSection builds details structure, fires onToggle and updates badges in place", () => {
    const prevDoc = globalThis.document;
    globalThis.document = makeMiniDom();
    try {
        const toggles = [];
        const { details, summary, body } = createSection({
            sectionKey: "model",
            title: "3D-модель",
            open: true,
            summaryText: "base",
            errorCount: 2,
            onToggle: (open) => toggles.push(open),
        });

        assert.equal(details.dataset.section, "model");
        assert.equal(details.open, true);
        assert.equal(body.className, "form form-grid section-body");
        assert.equal(summary.querySelector(".section-name").textContent, "3D-модель");
        assert.equal(summary.querySelector(".section-summary").textContent, "base");
        assert.equal(summary.querySelector(".section-error").textContent, "ошибок: 2");
        assert.equal(summary.classList.contains("has-error"), true);

        details.open = false;
        details.dispatch("toggle");
        assert.deepEqual(toggles, [false]);

        setSectionSummary(details, "custom");
        assert.equal(summary.querySelector(".section-summary").textContent, "custom");
        setSectionErrorCount(details, 0);
        assert.equal(summary.querySelector(".section-error"), null);
        assert.equal(summary.classList.contains("has-error"), false);
        setSectionSummary(details, "");
        assert.equal(summary.querySelector(".section-summary"), null);
    } finally {
        globalThis.document = prevDoc;
    }
});

test("createDialogController manages open/close, Escape, backdrop and focus return", () => {
    const listeners = new Map();
    let returnedFocus = 0;
    let inputFocused = 0;
    let closeCalls = 0;
    const triggerBtn = { focus() { returnedFocus += 1; } };
    const focusInput = { focus() { inputFocused += 1; } };
    const dialog = {
        open: false,
        showModal() { this.open = true; },
        close() {
            this.open = false;
            for (const fn of listeners.get("close") ?? []) fn({ target: this });
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
            listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn));
        },
    };
    const emit = (type, event) => {
        for (const fn of listeners.get(type) ?? []) fn(event);
    };

    const ctrl = createDialogController(dialog, {
        doc: { activeElement: triggerBtn },
        onClose: () => { closeCalls += 1; },
    });

    ctrl.open({ focusEl: focusInput });
    assert.equal(ctrl.isOpen(), true);
    assert.equal(inputFocused, 1);

    // Backdrop click closes dialog and restores focus.
    emit("click", { target: dialog });
    assert.equal(ctrl.isOpen(), false);
    assert.equal(returnedFocus, 1);
    assert.equal(closeCalls, 1);

    // Cancel (Escape) closes cleanly and invokes onClose once.
    ctrl.open();
    let prevented = false;
    emit("cancel", { preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(ctrl.isOpen(), false);
    assert.equal(returnedFocus, 2);
    assert.equal(closeCalls, 2);

    ctrl.destroy();
    assert.equal((listeners.get("close") ?? []).length, 0);
});
