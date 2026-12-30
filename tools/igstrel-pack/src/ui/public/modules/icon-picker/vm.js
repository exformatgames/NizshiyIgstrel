/**
 * Pure ViewModel for the shared icon picker (Step 3.2).
 * Zero DOM dependencies.
 *
 * Supports modes: "placeholder", "reuse", "library", "file", "path".
 */

const VALID_MODES = ["placeholder", "reuse", "library", "file", "path"];

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Returns keys/labels of other items sharing the same icon name.
 */
export function findSharedIconUsers(items, iconName, exceptKey = null) {
    if (!iconName || !Array.isArray(items)) return [];
    const target = String(iconName);
    return items
        .filter((entry) => entry && entry.key !== exceptKey && entry.iconName === target)
        .map((entry) => entry.label ?? entry.key);
}

/**
 * Generates a unique icon name based on `baseName` avoiding `existingNames`.
 */
export function suggestUniqueIconName(baseName, existingNames = [], { separator = "_" } = {}) {
    const clean = String(baseName ?? "").trim() || "Icon";
    const taken = new Set(existingNames);
    if (!taken.has(clean)) return clean;
    let suffix = 2;
    while (taken.has(`${clean}${separator}${suffix}`)) {
        suffix += 1;
    }
    return `${clean}${separator}${suffix}`;
}

export function detectIconMode(icon) {
    if (icon === null || icon === undefined) return "placeholder";
    if (typeof icon === "string") return icon.trim() === "" ? "placeholder" : "reuse";
    if (!isPlainObject(icon)) return "placeholder";
    if (typeof icon.reuse === "string") return "reuse";
    if (typeof icon.library === "string") return "library";
    if (typeof icon.file === "string") return "file";
    if (typeof icon.path === "string") return "path";
    return "placeholder";
}

export function getIconValue(icon) {
    if (typeof icon === "string") return icon;
    if (!isPlainObject(icon)) return "";
    const mode = detectIconMode(icon);
    return mode === "placeholder" ? "" : String(icon[mode] ?? "");
}

export function createIconPickerVM(initialIcon = null, deps = {}) {
    let mode = detectIconMode(initialIcon);
    let value = getIconValue(initialIcon);
    let error = null;

    const getOptions = () => ({
        reuse: Array.isArray(deps.reuseOptions) ? deps.reuseOptions : [],
        library: Array.isArray(deps.libraryOptions) ? deps.libraryOptions : [],
        file: Array.isArray(deps.fileOptions) ? deps.fileOptions : [],
    });

    function toIconObject() {
        if (mode === "placeholder") return undefined;
        const trimmed = String(value ?? "").trim();
        if (trimmed === "") return undefined;
        if (mode === "reuse") return { reuse: trimmed };
        if (mode === "library") return { library: trimmed };
        if (mode === "file") return { file: trimmed };
        return { path: trimmed };
    }

    function getSharedUsers() {
        if (mode !== "reuse") return [];
        const name = String(value ?? "").trim();
        if (!name) return [];
        return findSharedIconUsers(deps.items ?? [], name, deps.currentKey ?? null);
    }

    function getPreviewUrl() {
        const icon = toIconObject();
        if (typeof deps.previewUrlFor === "function") {
            return deps.previewUrlFor(icon, { mode, value });
        }
        return null;
    }

    function validate() {
        const errors = [];
        if (error) errors.push({ path: "icon", message: error });
        if (mode !== "placeholder" && String(value ?? "").trim() === "") {
            errors.push({ path: "icon", message: "Укажите имя или файл иконки." });
        }
        return { valid: errors.length === 0, errors };
    }

    function getState() {
        const validation = validate();
        return {
            mode,
            value,
            icon: toIconObject(),
            options: getOptions(),
            previewUrl: getPreviewUrl(),
            sharedUsers: getSharedUsers(),
            error,
            valid: validation.valid,
            errors: validation.errors,
        };
    }

    function setMode(nextMode, nextValue = undefined) {
        if (!VALID_MODES.includes(nextMode)) return getState();
        mode = nextMode;
        error = null;
        if (nextMode === "placeholder") {
            value = "";
        } else if (nextValue !== undefined) {
            value = String(nextValue ?? "");
        } else {
            const opts = getOptions()[nextMode] ?? [];
            value = opts[0] ?? "";
        }
        return getState();
    }

    function setValue(nextValue) {
        value = String(nextValue ?? "");
        error = null;
        return getState();
    }

    function setError(message) {
        error = message ? String(message) : null;
        return getState();
    }

    return {
        getState,
        setMode,
        setValue,
        setError,
        getSharedUsers,
        getPreviewUrl,
        validate,
    };
}
