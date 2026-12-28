/**
 * Lua table reader/writer with source-position tracking for base-mod data files.
 * Parses the subset of Lua used by the base mod data tables (nested tables,
 * arrays, strings, numbers, booleans, nil, identifiers/functions as leaf text,
 * line and long comments) and writes back only the nodes whose values changed,
 * leaving untouched text, comments and formatting byte-for-byte intact.
 */

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;

export class LuaParseError extends Error {
    constructor(message, index, source) {
        const position = lineCol(source, index);
        super(`${message} (строка ${position.line}, столбец ${position.column})`);
        this.index = index;
        this.line = position.line;
        this.column = position.column;
    }
}

function lineCol(source, index) {
    let line = 1;
    let lineStart = 0;
    for (let i = 0; i < index && i < source.length; i += 1) {
        if (source[i] === "\n") {
            line += 1;
            lineStart = i + 1;
        }
    }
    return { line, column: index - lineStart + 1 };
}

/** Skips whitespace and comments; returns the next significant index. */
function skipTrivia(source, index) {
    let i = index;
    while (i < source.length) {
        const ch = source[i];
        if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
            i += 1;
            continue;
        }
        if (ch === "-" && source[i + 1] === "-") {
            if (source[i + 2] === "[" && source[i + 3] === "[") {
                const close = source.indexOf("]]", i + 4);
                if (close < 0) {
                    throw new LuaParseError("Незакрытый длинный комментарий", i, source);
                }
                i = close + 2;
                continue;
            }
            const newline = source.indexOf("\n", i);
            if (newline < 0) {
                return source.length;
            }
            i = newline + 1;
            continue;
        }
        break;
    }
    return i;
}

function parseQuotedString(source, index) {
    const quote = source[index];
    let i = index + 1;
    let value = "";
    while (i < source.length) {
        const ch = source[i];
        if (ch === quote) {
            return { value, end: i + 1 };
        }
        if (ch === "\n") {
            throw new LuaParseError("Незакрытая строка", index, source);
        }
        if (ch === "\\") {
            const next = source[i + 1];
            const simple = { n: "\n", r: "\r", t: "\t", "\\": "\\", '"': '"', "'": "'" };
            if (Object.hasOwn(simple, next)) {
                value += simple[next];
                i += 2;
                continue;
            }
            if (next === "x" && /^[0-9a-fA-F]{2}$/.test(source.slice(i + 2, i + 4))) {
                value += String.fromCharCode(parseInt(source.slice(i + 2, i + 4), 16));
                i += 4;
                continue;
            }
            if (/[0-9]/.test(next ?? "")) {
                const match = /^\d{1,3}/.exec(source.slice(i + 1));
                value += String.fromCharCode(Number(match[0]));
                i += 1 + match[0].length;
                continue;
            }
            value += next ?? "";
            i += 2;
            continue;
        }
        value += ch;
        i += 1;
    }
    throw new LuaParseError("Незакрытая строка", index, source);
}

function parseNumber(source, index) {
    const rest = source.slice(index);
    const match = /^(0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
    if (!match) {
        throw new LuaParseError("Некорректное число", index, source);
    }
    const text = match[0];
    const value = /^0[xX]/.test(text) ? parseInt(text, 16) : Number(text);
    if (!Number.isFinite(value)) {
        throw new LuaParseError("Некорректное число", index, source);
    }
    return { value, end: index + text.length };
}

function parseValue(source, rawIndex, context) {
    const index = skipTrivia(source, rawIndex);
    const ch = source[index];
    if (ch === undefined) {
        throw new LuaParseError("Неожиданный конец файла", index, source);
    }
    const start = index;
    if (ch === "{") {
        return parseTable(source, index, context);
    }
    if (ch === '"' || ch === "'") {
        const parsed = parseQuotedString(source, index);
        return {
            type: "scalar",
            kind: "string",
            value: parsed.value,
            raw: source.slice(start, parsed.end),
            start,
            end: parsed.end,
            luaType: "string",
        };
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(source[index + 1] ?? ""))) {
        const parsed = parseNumber(source, index);
        if (context === "key") {
            return {
                type: "scalar",
                kind: "key",
                value: parsed.value,
                raw: source.slice(start, parsed.end),
                start,
                end: parsed.end,
                luaType: "number",
            };
        }
        return {
            type: "scalar",
            kind: "number",
            value: parsed.value,
            raw: source.slice(start, parsed.end),
            start,
            end: parsed.end,
            luaType: "number",
        };
    }
    if (ch === "-" || ch === "+") {
        const inner = parseNumber(source, skipTrivia(source, index + 1));
        const value = ch === "-" ? -inner.value : inner.value;
        return {
            type: "scalar",
            kind: "number",
            value,
            raw: source.slice(start, inner.end),
            start,
            end: inner.end,
            luaType: "number",
        };
    }
    if (IDENT_START.test(ch)) {
        let end = index + 1;
        while (end < source.length && IDENT_PART.test(source[end])) {
            end += 1;
        }
        const word = source.slice(start, end);
        if (word === "true" || word === "false") {
            return {
                type: "scalar",
                kind: "boolean",
                value: word === "true",
                raw: word,
                start,
                end,
                luaType: "boolean",
            };
        }
        if (word === "nil") {
            return { type: "scalar", kind: "nil", value: null, raw: word, start, end, luaType: "nil" };
        }
        if (context === "key") {
            return { type: "scalar", kind: "key", value: word, raw: word, start, end, luaType: "key" };
        }
        // Lua expression (function reference, global, etc.): keep raw text.
        return {
            type: "scalar",
            kind: "raw",
            value: word,
            raw: word,
            start,
            end,
            luaType: "raw",
        };
    }
    throw new LuaParseError(`Неожиданный символ "${ch}"`, index, source);
}

function parseTable(source, openIndex, context) {
    let i = openIndex + 1;
    const entries = [];
    let arrayIndex = 0;
    while (true) {
        i = skipTrivia(source, i);
        if (source[i] === "}") {
            return {
                type: "table",
                entries,
                start: openIndex,
                end: i + 1,
                closeIndex: i,
                source,
                path: context.path,
                options: context.options,
            };
        }
        if (i >= source.length) {
            throw new LuaParseError("Незакрытая таблица", openIndex, source);
        }
        const entryStart = i;
        let key = null;
        let keyKind = null;
        let valueStart = i;
        if (source[i] === "[") {
            const keyValue = parseValue(source, i + 1, { path: context.path, options: context.options });
            const afterKey = skipTrivia(source, keyValue.end);
            if (source[afterKey] !== "]") {
                throw new LuaParseError("Ожидается ] после ключа", afterKey, source);
            }
            const eq = skipTrivia(source, afterKey + 1);
            if (source[eq] !== "=") {
                throw new LuaParseError("Ожидается = после ключа", eq, source);
            }
            key = keyValue.value;
            keyKind = keyValue.luaType;
            valueStart = eq + 1;
            i = valueStart;
        } else {
            // Try `Name = value` or `Name = { ... }`.
            let probeEnd = i;
            if (IDENT_START.test(source[i])) {
                probeEnd = i + 1;
                while (probeEnd < source.length && IDENT_PART.test(source[probeEnd])) {
                    probeEnd += 1;
                }
                const after = skipTrivia(source, probeEnd);
                if (source[after] === "=" && source[after + 1] !== "=") {
                    key = source.slice(i, probeEnd);
                    keyKind = "key";
                    valueStart = after + 1;
                    i = valueStart;
                }
            }
        }
        if (key === null) {
            arrayIndex += 1;
            key = arrayIndex;
            keyKind = "number";
        }
        const entryPath = Array.isArray(context.path) || typeof context.path === "string"
            ? `${context.path}[${JSON.stringify(key)}]`
            : `[${JSON.stringify(key)}]`;
        const value = parseValue(source, i, { path: entryPath, options: context.options });
        if (source[skipTrivia(source, value.end)] === "," || source[skipTrivia(source, value.end)] === ";") {
            // Separator consumed by caller loop.
        }
        const node = {
            key,
            keyKind,
            entryStart,
            keyEnd: value.start,
            value,
            comma: null,
        };
        entries.push(node);
        i = value.end;
        const afterValue = skipTrivia(source, i);
        if (source[afterValue] === "," || source[afterValue] === ";") {
            node.comma = afterValue;
            node.commaChar = source[afterValue];
            i = afterValue + 1;
            continue;
        }
        i = afterValue;
    }
}

/**
 * Parses `source` and returns `{ table, end }` where `table` is the root table
 * node found at `startIndex` (after skipping trivia).
 */
export function parseLuaValue(source, startIndex = 0, options = {}) {
    const index = skipTrivia(source, startIndex);
    const value = parseValue(source, index, { path: options.path ?? "$", options });
    return { node: value, end: value.end, start: value.start };
}

/** Parses the value assigned to `name = ...` (e.g. "IgstrelMods.LIST ="). */
export function parseLuaAssignment(source, name, options = {}) {
    const pattern = new RegExp(`(^|[^A-Za-z0-9_.])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=(?!=)`, "m");
    const match = pattern.exec(source);
    if (!match) {
        throw new LuaParseError(`Не найдено присваивание ${name}`, 0, source);
    }
    const assignIndex = match.index + match[1].length;
    const eqIndex = source.indexOf("=", assignIndex + name.length - 1);
    const value = parseValue(source, eqIndex + 1, { path: name, options });
    return { node: value, start: value.start, end: value.end, assignIndex, nameStart: assignIndex };
}

/* ------------------------------ conversion ------------------------------ */

/** Converts a parsed node into plain JS values (raw expressions -> { __raw }). */
export function toPlain(node) {
    if (node.type === "table") {
        const keys = node.entries.map((entry) => entry.key);
        const allNumeric = keys.length > 0 && keys.every((key, index) => key === index + 1);
        if (allNumeric) {
            return node.entries.map((entry) => toPlain(entry.value));
        }
        const result = {};
        for (const entry of node.entries) {
            result[String(entry.key)] = toPlain(entry.value);
        }
        return result;
    }
    if (node.kind === "raw") {
        return { __raw: node.raw };
    }
    return node.value;
}

/** Finds an entry in a table node by key. */
export function findEntry(tableNode, key) {
    if (!tableNode || tableNode.type !== "table") {
        return null;
    }
    const stringKey = String(key);
    return tableNode.entries.find((entry) => String(entry.key) === stringKey) ?? null;
}

function nodeToPlainValue(node) {
    return toPlain(node);
}

/* ------------------------------ formatting ------------------------------ */

export function formatLuaString(value) {
    const escaped = String(value)
        .replaceAll("\\", "\\\\")
        .replaceAll('"', '\\"')
        .replaceAll("\n", "\\n")
        .replaceAll("\r", "\\r")
        .replaceAll("\t", "\\t");
    return `"${escaped}"`;
}

export function formatLuaNumber(value) {
    if (!Number.isFinite(value)) {
        throw new Error(`Некорректное число: ${value}`);
    }
    if (Number.isInteger(value)) {
        return String(value);
    }
    // Lua 5.1 (Kahlua) prints numbers with enough precision; 15 significant digits
    // round-trip double values and keep typical balance numbers short.
    const text = Number(value.toPrecision(15)).toString();
    return text;
}

export function formatLuaScalar(value) {
    if (value === null || value === undefined) {
        return "nil";
    }
    if (typeof value === "boolean") {
        return value ? "true" : "false";
    }
    if (typeof value === "number") {
        return formatLuaNumber(value);
    }
    if (typeof value === "object" && typeof value.__raw === "string") {
        return value.__raw;
    }
    return formatLuaString(value);
}

function isArrayValue(value) {
    return Array.isArray(value);
}

function formatKey(key, keyKind) {
    if (keyKind === "key" || (typeof key === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key))) {
        return String(key);
    }
    if (typeof key === "number" && keyKind !== "string") {
        return `[${formatLuaNumber(key)}]`;
    }
    return `[${formatLuaString(key)}]`;
}

function indentOf(source, index) {
    const lineStart = source.lastIndexOf("\n", index - 1) + 1;
    const prefix = source.slice(lineStart, index);
    const match = /^[ \t]*/.exec(prefix);
    return match ? match[0] : "";
}

function lineBreakOf(source) {
    return source.includes("\r\n") ? "\r\n" : "\n";
}

/* ------------------------------ rendering ------------------------------ */

/**
 * Renders a plain JS value as Lua literal text with the given base indentation
 * (the indentation of the line where the value starts) and step.
 */
export function renderLuaValue(value, { indent = "", step = 4, keyIndent = null, breakChar = "\n", compact = false } = {}) {
    if (value === null || value === undefined) {
        return "nil";
    }
    if (Array.isArray(value)) {
        if (value.length === 0) {
            return "{}";
        }
        const inner = indent + step;
        const lines = value.map((item) => {
            const rendered = renderLuaValue(item, { indent: inner, step, keyIndent: null, breakChar });
            return `${inner}${rendered},`;
        });
        return `{${breakChar}${lines.join(breakChar)}${breakChar}${indent}}`;
    }
    if (typeof value === "object" && typeof value.__raw !== "string") {
        const keys = Object.keys(value);
        if (keys.length === 0) {
            return "{}";
        }
        const inner = indent + step;
        const lines = [];
        for (const key of keys) {
            const item = value[key];
            const keyText = formatKey(key, /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || !/^\d+$/.test(key) ? "key" : "number");
            if (compact && item !== null && typeof item === "object" && !Array.isArray(item) && typeof item.__raw !== "string") {
                const nestedKeys = Object.keys(item);
                if (nestedKeys.length > 0 && nestedKeys.every((k) => item[k] === null || typeof item[k] !== "object")) {
                    const parts = nestedKeys.map((k) => `${formatKey(k, "key")} = ${formatLuaScalar(item[k])}`);
                    if (`{ ${parts.join(", ")} }`.length <= 60) {
                        lines.push(`${inner}${keyText} = { ${parts.join(", ")} },`);
                        continue;
                    }
                }
            }
            if (Array.isArray(item) && item.length > 0 && item.every((x) => x === null || typeof x !== "object")) {
                const parts = item.map((x) => formatLuaScalar(x));
                if (`{ ${parts.join(", ")} }`.length <= 70) {
                    lines.push(`${inner}${keyText} = { ${parts.join(", ")} },`);
                    continue;
                }
            }
            const rendered = renderLuaValue(item, { indent: inner, step, keyIndent: null, breakChar });
            lines.push(`${inner}${keyText} = ${rendered},`);
        }
        return `{${breakChar}${lines.join(breakChar)}${breakChar}${indent}}`;
    }
    return formatLuaScalar(value);
}
