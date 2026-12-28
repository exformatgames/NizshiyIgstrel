/**
 * Parser/editor for PZ item scripts (`42.23/media/scripts/*.txt`), focused on
 * the base mod's `igstrel_items.txt` (flat `Key = Value,` entries inside
 * `item Name { ... }`) and model scripts (`model Name { ... }` with nested
 * `attachment` blocks).
 *
 * Positions are absolute offsets in the source string, so edits can be applied
 * as precise text replacements instead of regenerating the whole file.
 */

export class ScriptParseError extends Error {
    constructor(message, line) {
        super(line ? `${message} (строка ${line})` : message);
        this.line = line;
    }
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Finds the block body between `{` after `headerStart` and its matching `}`. */
function findBlockBody(source, headerStart) {
    const open = source.indexOf("{", headerStart);
    if (open < 0) {
        return null;
    }
    let depth = 0;
    for (let index = open; index < source.length; index += 1) {
        const ch = source[index];
        if (ch === "{") {
            depth += 1;
        } else if (ch === "}") {
            depth -= 1;
            if (depth === 0) {
                return { open, close: index };
            }
        }
    }
    return null;
}

function lineNumberAt(source, index) {
    let line = 1;
    for (let i = 0; i < index && i < source.length; i += 1) {
        if (source[i] === "\n") {
            line += 1;
        }
    }
    return line;
}

/**
 * Parses `item Name { ... }` blocks of a PZ item script.
 * Returns `{ module, items: Map<name, item> }` where item = {
 *   name, headerStart, open, close, valueStart, valueEnd,
 *   entries: Map<key, { key, value, valueType, rawValue, lineStart, lineEnd, entryStart, comma }>
 * }.
 */
export function parseItemScript(source) {
    const moduleMatch = /^\s*module\s+([A-Za-z_][A-Za-z0-9_]*)/m.exec(source);
    if (!moduleMatch) {
        throw new ScriptParseError("Не найдено объявление module в скрипте предметов");
    }
    const moduleName = moduleMatch[1];
    const items = new Map();
    const itemPattern = /^([ \t]*)item[ \t]+([A-Za-z_][A-Za-z0-9_]*)[ \t]*\r?\n/gm;
    let match;
    while ((match = itemPattern.exec(source)) !== null) {
        const name = match[2];
        const headerStart = match.index;
        const block = findBlockBody(source, match.index + match[0].length);
        if (!block) {
            throw new ScriptParseError(`Не закрыт блок item ${name}`, lineNumberAt(source, headerStart));
        }
        const item = parseItemBody(source, name, match[1], headerStart, block.open, block.close);
        items.set(name, item);
        itemPattern.lastIndex = block.close + 1;
    }
    return { moduleName, items };
}

function parseItemBody(source, name, indent, headerStart, open, close) {
    const entries = new Map();
    const body = source.slice(open + 1, close);
    const bodyOffset = open + 1;
    const linePattern = /^([ \t]*)([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*([^\r\n]*?)(,?)[ \t]*$/gm;
    let match;
    while ((match = linePattern.exec(body)) !== null) {
        const key = match[2];
        const rawValue = match[3].trim();
        const value = parseScriptValue(rawValue);
        const lineStart = match.index;
        const lineEnd = match.index + match[0].length;
        entries.set(key, {
            key,
            value,
            rawValue,
            entryStart: bodyOffset + lineStart,
            entryEnd: bodyOffset + lineEnd,
            comma: match[4] === ",",
            indent: match[1],
            line: lineNumberAt(source, bodyOffset + lineStart),
        });
    }
    return {
        name,
        indent,
        headerStart,
        open,
        close,
        valueStart: open + 1,
        valueEnd: close,
        entries,
    };
}

/** Converts a script scalar text to a typed JS value. */
export function parseScriptValue(rawValue) {
    const text = rawValue;
    if (text === "true") {
        return { value: true, type: "boolean" };
    }
    if (text === "false") {
        return { value: false, type: "boolean" };
    }
    if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) {
        return { value: Number(text), type: "number" };
    }
    if (/^-?\d+\.\d+$/.test(text) || /^-?\d+$/.test(text)) {
        return { value: Number(text), type: "number" };
    }
    // Quoted strings are unquoted on read; written back quoted if needed.
    if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
        return { value: text.slice(1, -1).replaceAll('\\"', '"'), type: "string" };
    }
    return { value: text, type: "identifier" };
}

/** Serializes a typed value to PZ script syntax. */
export function formatScriptValue(value) {
    if (typeof value === "boolean") {
        return value ? "true" : "false";
    }
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new Error("Некорректное число в скрипте");
        }
        if (Number.isInteger(value)) {
            // Keep the trailing .0 when the original numbers were floats?
            // Plain integers are valid for PZ floats.
            return String(value);
        }
        return Number(value.toPrecision(12)).toString();
    }
    if (value === null || value === undefined) {
        return "null";
    }
    const text = String(value);
    if (text === "") {
        return '""';
    }
    return text;
}

/** Whether a script value needs to be treated as text (quoted or identifier). */
export function isTextScriptValue(value) {
    return typeof value === "string";
}

function lineBreakOf(source) {
    return source.includes("\r\n") ? "\r\n" : "\n";
}

function lineSpanAt(source, index) {
    const lineStart = source.lastIndexOf("\n", index - 1) + 1;
    let lineEnd = source.indexOf("\n", index);
    if (lineEnd < 0) {
        lineEnd = source.length;
    }
    return { lineStart, lineEnd };
}

/**
 * Sets/removes a key in an item block, preserving the existing line when the key
 * is already present. Returns the full updated source.
 */
export function setItemScriptKey(source, itemName, key, rawValue) {
    const parsed = parseItemScript(source);
    const item = parsed.items.get(itemName);
    if (!item) {
        throw new Error(`Предмет ${itemName} не найден в скрипте`);
    }
    const existing = item.entries.get(key);
    const entryText = `${key} = ${rawValue},`;
    if (existing) {
        const start = existing.entryStart;
        const end = existing.entryEnd;
        return source.slice(0, start) + existing.indent + entryText + source.slice(end);
    }
    // Insert after the last entry line inside the block.
    const br = lineBreakOf(source);
    const indent = item.indent + "    ";
    const entries = [...item.entries.values()].sort((a, b) => b.entryEnd - a.entryEnd);
    const lastEntry = entries[0];
    if (lastEntry) {
        const { lineEnd } = lineSpanAt(source, lastEntry.entryEnd);
        return `${source.slice(0, lineEnd)}${br}${indent}${entryText}${source.slice(lineEnd)}`;
    }
    // No entries yet: place the line right after the opening brace.
    return `${source.slice(0, item.valueStart)}${br}${indent}${entryText}${source.slice(item.valueStart)}`;
}

/** Removes a key line from an item block (used to switch a key off completely). */
export function removeItemScriptKey(source, itemName, key) {
    const parsed = parseItemScript(source);
    const item = parsed.items.get(itemName);
    if (!item) {
        throw new Error(`Предмет ${itemName} не найден в скрипте`);
    }
    const existing = item.entries.get(key);
    if (!existing) {
        return source;
    }
    const br = lineBreakOf(source);
    const lineStart = existing.entryStart;
    let lineEnd = existing.entryEnd;
    if (source.startsWith(br, lineEnd)) {
        lineEnd += br.length;
    } else if (source[lineEnd] === "\n" || source[lineEnd] === "\r") {
        lineEnd += 1;
    }
    return source.slice(0, lineStart) + source.slice(lineEnd);
}

/**
 * Applies many edits ({ item, key, rawValue } — rawValue null removes) with a
 * single parse: existing lines are replaced/removed in place, new keys are
 * inserted after the last entry of the item block. Later edits for the same
 * item+key override earlier ones.
 */
export function applyItemScriptEdits(source, edits) {
    if (!edits || edits.length === 0) {
        return source;
    }
    const parsed = parseItemScript(source);
    const byItem = new Map();
    for (const edit of edits) {
        if (!byItem.has(edit.item)) byItem.set(edit.item, new Map());
        byItem.get(edit.item).set(edit.key, edit.rawValue);
    }
    const replacements = [];
    const insertions = [];
    for (const [itemName, changes] of byItem) {
        const item = parsed.items.get(itemName);
        if (!item) continue;
        const newEntries = [];
        for (const [key, rawValue] of changes) {
            const existing = item.entries.get(key);
            if (existing) {
                if (rawValue === null || rawValue === undefined) {
                    let lineEnd = existing.entryEnd;
                    if (source.startsWith("\r\n", lineEnd)) lineEnd += 2;
                    else if (source[lineEnd] === "\n" || source[lineEnd] === "\r") lineEnd += 1;
                    replacements.push({ start: existing.entryStart, end: lineEnd, text: "" });
                } else {
                    replacements.push({
                        start: existing.entryStart,
                        end: existing.entryEnd,
                        text: `${existing.indent}${key} = ${rawValue},`,
                    });
                }
            } else if (rawValue !== null && rawValue !== undefined) {
                newEntries.push({ key, rawValue });
            }
        }
        if (newEntries.length > 0) {
            const br = lineBreakOf(source);
            const indent = `${item.indent}    `;
            const entries = [...item.entries.values()].sort((a, b) => b.entryEnd - a.entryEnd);
            const lines = newEntries.map(({ key, rawValue }) => `${indent}${key} = ${rawValue},`).join(br);
            if (entries.length > 0) {
                const { lineEnd } = lineSpanAt(source, entries[0].entryEnd);
                insertions.push({ at: lineEnd, text: `${br}${lines}` });
            } else {
                insertions.push({ at: item.valueStart, text: `${br}${lines}` });
            }
        }
    }
    const ops = [...replacements.map((op) => ({ ...op, order: 0 })), ...insertions.map((op) => ({ start: op.at, end: op.at, text: op.text, order: 1 }))];
    ops.sort((a, b) => (b.start - a.start) || (b.end - a.end) || (b.order - a.order));
    let next = source;
    for (const op of ops) {
        next = next.slice(0, op.start) + op.text + next.slice(op.end);
    }
    return next;
}

/** Applies a map of key -> rawValue (null/undefined removes the key) to an item. */
export function updateItemScript(source, itemName, changes) {
    let next = source;
    for (const [key, rawValue] of Object.entries(changes)) {
        if (rawValue === null || rawValue === undefined) {
            next = removeItemScriptKey(next, itemName, key);
        } else {
            next = setItemScriptKey(next, itemName, key, rawValue);
        }
    }
    return next;
}

/* ------------------------------ model scripts ------------------------------ */

/**
 * Parses `model Name { mesh = ..., texture = ..., scale = ...,
 * attachment AttName { offset = x y z, rotate = ..., scale = ..., bone = ... } }`.
 */
export function parseModelScript(source) {
    const moduleMatch = /^\s*module\s+([A-Za-z_][A-Za-z0-9_]*)/m.exec(source);
    const models = [];
    const pattern = /^[ \t]*model[ \t]+([A-Za-z0-9_]+)[ \t]*\r?\n/gm;
    let match;
    while ((match = pattern.exec(source)) !== null) {
        const block = findBlockBody(source, match.index + match[0].length);
        if (!block) {
            continue;
        }
        const body = source.slice(block.open + 1, block.close);
        const mesh = /^\s*mesh\s*=\s*([^,\r\n]+)/m.exec(body)?.[1]?.trim() ?? null;
        const texture = /^\s*texture\s*=\s*([^,\r\n]+)/m.exec(body)?.[1]?.trim() ?? null;
        const scaleText = /^\s*scale\s*=\s*([^,\r\n]+)/m.exec(body)?.[1]?.trim() ?? null;
        const attachments = {};
        const attPattern = /^[ \t]*attachment[ \t]+([A-Za-z0-9_]+)[ \t]*\r?\n[ \t]*\{([\s\S]*?)^[ \t]*\}/gm;
        let attMatch;
        while ((attMatch = attPattern.exec(body)) !== null) {
            const attBody = attMatch[2];
            const spec = {};
            const vector = (key) => {
                const found = new RegExp(`^\\s*${key}\\s*=\\s*([-0-9.eE]+)\\s+([-0-9.eE]+)\\s+([-0-9.eE]+)`, "m").exec(attBody);
                return found ? [Number(found[1]), Number(found[2]), Number(found[3])] : undefined;
            };
            const offset = vector("offset");
            if (offset) spec.offset = offset;
            const rotate = vector("rotate");
            if (rotate) spec.rotate = rotate;
            const attScale = /^\s*scale\s*=\s*([-0-9.eE]+)/m.exec(attBody);
            if (attScale) spec.scale = Number(attScale[1]);
            const bone = /^\s*bone\s*=\s*([^,\r\n]+)/m.exec(attBody);
            if (bone) spec.bone = bone[1].trim();
            attachments[attMatch[1]] = spec;
        }
        models.push({
            name: match[1],
            start: match.index,
            end: block.close + 1,
            mesh,
            texture,
            scale: scaleText === null ? null : Number(scaleText),
            attachments,
        });
        pattern.lastIndex = block.close + 1;
    }
    return { moduleName: moduleMatch?.[1] ?? null, models };
}

function formatVector(values) {
    return values.map((value) => {
        if (!Number.isFinite(value)) {
            throw new Error("Некорректное число в векторе модели");
        }
        return Number.isInteger(value) ? String(value) : Number(value.toPrecision(12)).toString();
    }).join(" ");
}

/** Renders one PZ model block with the given indentation. */
export function renderModelBlock(name, block, meshRef, textureRef, indent = "    ", br = "\n") {
    const lines = [`${indent}model ${name}`, `${indent}{`, `${indent}    mesh = ${meshRef},`];
    if (textureRef !== null && textureRef !== undefined) {
        lines.push(`${indent}    texture = ${textureRef},`);
    }
    if (block.scale !== null && block.scale !== undefined) {
        lines.push(`${indent}    scale = ${formatVector([block.scale])},`);
    }
    for (const [attName, attachment] of Object.entries(block.attachments ?? {})) {
        lines.push(`${indent}    attachment ${attName}`, `${indent}    {`);
        if (attachment.offset !== undefined) {
            lines.push(`${indent}        offset = ${formatVector(attachment.offset)},`);
        }
        if (attachment.rotate !== undefined) {
            lines.push(`${indent}        rotate = ${formatVector(attachment.rotate)},`);
        }
        if (attachment.scale !== undefined) {
            lines.push(`${indent}        scale = ${formatVector([attachment.scale])},`);
        }
        if (attachment.bone !== undefined) {
            lines.push(`${indent}        bone = ${attachment.bone},`);
        }
        lines.push(`${indent}    }`);
    }
    lines.push(`${indent}}`);
    return lines.join(br);
}

/** Header for the base model script (PZ only strips /* *\/ comments). */
export function renderBaseModelScript(blocks, { moduleName = "NizshiyIgstrel", header = null, br = "\n" } = {}) {
    const lines = [];
    lines.push(header ?? "/* Nizshiy: Igstrel - 3D models for base items. Edited by igstrel-pack base editor. */");
    lines.push(`module ${moduleName}`);
    lines.push("{");
    lines.push("    imports");
    lines.push("    {");
    lines.push("        Base");
    lines.push("    }");
    for (const entry of blocks) {
        lines.push("");
        lines.push(renderModelBlock(entry.name, entry.block, entry.meshRef, entry.textureRef, "    ", br));
    }
    lines.push("}");
    lines.push("");
    return lines.join(br);
}

export { escapeRegExp };
