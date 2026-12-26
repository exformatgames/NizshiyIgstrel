/**
 * Deterministic Lua 5.1 table literal serializer (data only, no functions).
 */

const LUA_KEYWORDS = new Set([
    "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
    "goto", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then",
    "true", "until", "while",
]);

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function luaKey(key) {
    if (IDENTIFIER.test(key) && !LUA_KEYWORDS.has(key)) {
        return key;
    }
    return `[${luaString(key)}]`;
}

export function luaString(value) {
    let result = "\"";
    for (let index = 0; index < value.length; index += 1) {
        const char = value[index];
        const code = value.charCodeAt(index);
        if (char === "\\") {
            result += "\\\\";
        } else if (char === "\"") {
            result += "\\\"";
        } else if (char === "\n") {
            result += "\\n";
        } else if (char === "\r") {
            result += "\\r";
        } else if (char === "\t") {
            result += "\\t";
        } else if (code < 0x20 || code === 0x7f) {
            result += `\\${String(code).padStart(3, "0")}`;
        } else {
            result += char;
        }
    }
    return `${result}"`;
}

export function luaNumber(value) {
    if (!Number.isFinite(value)) {
        throw new Error("Lua numbers must be finite");
    }
    if (Object.is(value, -0)) {
        return "0";
    }
    return String(value);
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function luaTableKey(key) {
    if (typeof key === "number") {
        return `[${luaNumber(key)}]`;
    }
    if (typeof key === "string") {
        return luaKey(key);
    }
    throw new TypeError(`Unsupported Lua table key: ${typeof key}`);
}

/**
 * @param {unknown} value string | number | boolean | null | Array | plain object
 * @param {number} [level]
 * @returns {string}
 */
export function toLua(value, level = 0) {
    const pad = "    ".repeat(level);
    if (value === null || value === undefined) {
        return "nil";
    }
    if (typeof value === "string") {
        return luaString(value);
    }
    if (typeof value === "number") {
        return luaNumber(value);
    }
    if (typeof value === "boolean") {
        return value ? "true" : "false";
    }
    if (Array.isArray(value)) {
        if (value.length === 0) {
            return "{}";
        }
        const nextPad = "    ".repeat(level + 1);
        const body = value.map((entry) => `${nextPad}${toLua(entry, level + 1)},`).join("\n");
        return `{\n${body}\n${pad}}`;
    }
    if (value instanceof Map) {
        const entries = [...value.entries()];
        if (entries.length === 0) {
            return "{}";
        }
        const nextPad = "    ".repeat(level + 1);
        const body = entries
            .map(([key, entry]) => `${nextPad}${luaTableKey(key)} = ${toLua(entry, level + 1)},`)
            .join("\n");
        return `{\n${body}\n${pad}}`;
    }
    if (isPlainObject(value)) {
        const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
        if (entries.length === 0) {
            return "{}";
        }
        const nextPad = "    ".repeat(level + 1);
        const body = entries
            .map(([key, entry]) => `${nextPad}${luaTableKey(key)} = ${toLua(entry, level + 1)},`)
            .join("\n");
        return `{\n${body}\n${pad}}`;
    }
    throw new TypeError(`Unsupported Lua literal value: ${typeof value}`);
}
