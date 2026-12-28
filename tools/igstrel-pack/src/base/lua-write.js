/**
 * Renders plain JS values back into a parsed Lua source, replacing only the
 * changed parts so untouched formatting, comments and expressions survive.
 */

import {
    formatLuaNumber,
    formatLuaScalar,
    formatLuaString,
    renderLuaValue,
    toPlain,
} from "./lua-data.js";

export function valuesEqual(a, b) {
    if (a === b) {
        return true;
    }
    if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
        return false;
    }
    if (Array.isArray(a) !== Array.isArray(b)) {
        return false;
    }
    if (Array.isArray(a)) {
        if (a.length !== b.length) {
            return false;
        }
        return a.every((item, index) => valuesEqual(item, b[index]));
    }
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) {
        return false;
    }
    return aKeys.every((key) => Object.hasOwn(b, key) && valuesEqual(a[key], b[key]));
}

function indentAt(source, index) {
    const lineStart = source.lastIndexOf("\n", index - 1) + 1;
    const prefix = source.slice(lineStart, index);
    const match = /^[ \t]*/.exec(prefix);
    return match ? match[0] : "";
}

function lineBreakOf(source) {
    return source.includes("\r\n") ? "\r\n" : "\n";
}

function detectStep(source, node, baseIndent) {
    if (node.type !== "table" || node.entries.length === 0) {
        return "    ";
    }
    const inner = indentAt(source, node.entries[0].entryStart);
    if (inner.length > baseIndent.length && inner.startsWith(baseIndent)) {
        return inner.slice(baseIndent.length);
    }
    return "    ";
}

function isScalar(value) {
    return value === null || value === undefined || typeof value !== "object"
        || typeof value.__raw === "string";
}

function isInlineArray(value) {
    return Array.isArray(value) && value.every(isScalar);
}

function formatInlineArray(value) {
    if (value.length === 0) {
        return "{}";
    }
    return `{ ${value.map((item) => formatLuaScalar(item)).join(", ")} }`;
}

function isKeyIdentifier(key) {
    return typeof key === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key);
}

function formatEntryKey(key, arrayItem) {
    if (arrayItem) {
        return "";
    }
    if (isKeyIdentifier(key)) {
        return `${key} = `;
    }
    const numeric = typeof key === "number" || /^-?\d+$/.test(String(key));
    if (numeric) {
        return `[${formatLuaNumber(Number(key))}] = `;
    }
    return `[${formatLuaString(String(key))}] = `;
}

function renderInlineTable(value, arrayItemSource) {
    if (Array.isArray(value)) {
        return formatInlineArray(value);
    }
    const keys = Object.keys(value);
    if (keys.length === 0) {
        return "{}";
    }
    if (keys.every((key) => isScalar(value[key]))) {
        return `{ ${keys.map((key) => `${formatEntryKey(key, false)}${formatLuaScalar(value[key])}`).join(", ")} }`;
    }
    return null;
}

function renderArrayLike(source, node, value) {
    const baseIndent = indentAt(source, node.start);
    const step = detectStep(source, node, baseIndent);
    const innerIndent = baseIndent + step;
    const br = lineBreakOf(source);
    const raw = source.slice(node.start, node.end);
    if (!raw.includes("\n")) {
        const inline = formatInlineArray(value);
        if (raw.length <= 70 || inline.length <= 70) {
            return inline;
        }
    }
    const entries = node.entries;
    const parts = [];
    for (let index = 0; index < value.length; index += 1) {
        const original = entries[index] ?? null;
        const item = value[index];
        const rendered = original
            ? renderValueLike(source, original.value, item, innerIndent)
            : renderLuaValue(item, { indent: innerIndent, step, breakChar: br });
        let leading;
        if (index === 0) {
            leading = entries.length > 0 ? source.slice(node.start + 1, entries[0].entryStart) : `${br}${innerIndent}`;
        } else if (original && entries[index - 1]) {
            const prev = entries[index - 1];
            leading = source.slice(prev.comma !== null ? prev.comma + 1 : prev.value.end, original.entryStart);
        } else if (original && entries.length > 0) {
            leading = `${br}${innerIndent}`;
        } else {
            leading = `${br}${innerIndent}`;
        }
        parts.push(`${leading}${rendered},`);
    }
    if (value.length === 0) {
        return source.slice(node.start, node.end).includes("\n") ? `{\n${baseIndent}}` : "{}";
    }
    const lastOriginal = entries[entries.length - 1];
    const trailing = lastOriginal
        ? source.slice(lastOriginal.comma !== null ? lastOriginal.comma + 1 : lastOriginal.value.end, node.closeIndex)
        : `${br}${baseIndent}`;
    const closeTrivia = trailing.trim() === "" ? `${br}${baseIndent}` : trailing;
    return `{${parts.join("")}${closeTrivia}}`;
}

function renderObjectLike(source, node, value) {
    const baseIndent = indentAt(source, node.start);
    const step = detectStep(source, node, baseIndent);
    const innerIndent = baseIndent + step;
    const br = lineBreakOf(source);
    const raw = source.slice(node.start, node.end);
    const keys = Object.keys(value);
    if (!raw.includes("\n")) {
        const inline = renderInlineTable(value);
        if (inline !== null && inline.length <= 80) {
            return inline;
        }
    }
    if (keys.length === 0) {
        return raw.includes("\n") ? `{${br}${baseIndent}}` : "{}";
    }
    const entries = node.entries;
    const entryByKey = new Map(entries.map((entry, index) => [String(entry.key), { entry, index }]));
    let output = "{";
    let previousOriginalIndex = -2;
    let hasEmitted = false;
    for (const key of keys) {
        const item = value[key];
        const found = entryByKey.get(String(key));
        if (found) {
            const { entry, index } = found;
            let leading;
            if (!hasEmitted) {
                leading = entries.length > 0 ? source.slice(node.start + 1, entries[0].entryStart) : `${br}${innerIndent}`;
            } else if (index === previousOriginalIndex + 1) {
                const prev = entries[previousOriginalIndex];
                leading = source.slice(prev.comma !== null ? prev.comma + 1 : prev.value.end, entry.entryStart);
            } else {
                leading = `${br}${innerIndent}`;
            }
            const keyPrefix = source.slice(entry.entryStart, entry.value.start);
            const rendered = renderValueLike(source, entry.value, item, innerIndent);
            output += `${leading}${keyPrefix}${rendered},`;
            previousOriginalIndex = index;
        } else {
            const leading = hasEmitted ? `${br}${innerIndent}` : `${br}${innerIndent}`;
            const rendered = renderLuaValue(item, { indent: innerIndent, step, breakChar: br });
            output += `${leading}${formatEntryKey(key, false)}${rendered},`;
        }
        hasEmitted = true;
    }
    const lastOriginal = entries[entries.length - 1];
    const trailing = lastOriginal
        ? source.slice(lastOriginal.comma !== null ? lastOriginal.comma + 1 : lastOriginal.value.end, node.closeIndex)
        : `${br}${baseIndent}`;
    const closeTrivia = trailing.trim() === "" ? `${br}${baseIndent}` : trailing;
    output += `${closeTrivia}}`;
    return output;
}

/** Renders `value` for a parsed node, keeping unchanged source text as-is. */
export function renderValueLike(source, node, value, fallbackIndent = "") {
    if (node === null || node === undefined) {
        return renderLuaValue(value, { indent: fallbackIndent, breakChar: lineBreakOf(source) });
    }
    const originalPlain = toPlain(node);
    if (valuesEqual(originalPlain, value)) {
        return source.slice(node.start, node.end);
    }
    if (node.type !== "table" || value === null || value === undefined
        || typeof value !== "object" || typeof value.__raw === "string") {
        const indent = indentAt(source, node.start);
        return renderLuaValue(value, { indent, breakChar: lineBreakOf(source) });
    }
    if (Array.isArray(value)) {
        return renderArrayLike(source, node, value);
    }
    return renderObjectLike(source, node, value);
}

/** Replaces the value slice of `node` inside `source`. */
export function replaceNode(source, node, value) {
    const rendered = renderValueLike(source, node, value);
    return source.slice(0, node.start) + rendered + source.slice(node.end);
}
