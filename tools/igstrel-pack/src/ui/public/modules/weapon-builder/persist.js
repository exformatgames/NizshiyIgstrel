/**
 * Weapon builder: localStorage persistence (WB-3).
 *
 * Stores:
 *   - the current build (including selected extra packs) under one versioned
 *     key; an incompatible schema version is ignored (build is reset);
 *   - the panel UI state (open/collapsed + expanded sections) under another
 *     versioned key.
 *
 * The underlying storage is injectable (localStorage in the browser, a mock
 * in tests). Every access is wrapped in try/catch and silently degrades to
 * "nothing stored" when the storage is unavailable, full or broken.
 */

export const STORAGE_KEY_PREFIX = "igstrel.weaponBuilder";
export const BUILD_STORAGE_VERSION = 1;
export const PANEL_STORAGE_VERSION = 1;

export const DEFAULT_PANEL_STATE = Object.freeze({
    open: true,
    collapsed: false,
    sections: Object.freeze({}),
});

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value) {
    return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** Returns a usable Storage-like backend or null. */
function resolveBackend(storage) {
    try {
        if (storage !== undefined && storage !== null) {
            if (typeof storage.getItem === "function" && typeof storage.setItem === "function") return storage;
            return null;
        }
        const globalStorage = globalThis.localStorage;
        if (globalStorage && typeof globalStorage.getItem === "function" && typeof globalStorage.setItem === "function") {
            return globalStorage;
        }
    } catch {
        // Accessing localStorage can throw (privacy mode / sandboxed iframe).
    }
    return null;
}

function safeGet(backend, key) {
    if (!backend) return null;
    try {
        return backend.getItem(key);
    } catch {
        return null;
    }
}

function safeSet(backend, key, value) {
    if (!backend) return false;
    try {
        backend.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

function safeRemove(backend, key) {
    if (!backend) return false;
    try {
        if (typeof backend.removeItem === "function") backend.removeItem(key);
        else if (typeof backend.setItem === "function") backend.setItem(key, "");
        return true;
    } catch {
        return false;
    }
}

function parseJson(text) {
    if (typeof text !== "string" || text.trim() === "") return null;
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function normalizeSections(value) {
    const sections = {};
    if (!isObject(value)) return sections;
    for (const [key, entry] of Object.entries(value)) {
        if (typeof key !== "string" || key === "") continue;
        if (typeof entry === "boolean") sections[key] = entry;
        else if (isObject(entry) && typeof entry.open === "boolean") sections[key] = entry.open;
    }
    return sections;
}

function normalizePanel(raw) {
    const result = {
        open: DEFAULT_PANEL_STATE.open,
        collapsed: DEFAULT_PANEL_STATE.collapsed,
        sections: {},
    };
    if (!isObject(raw)) return result;
    if (typeof raw.open === "boolean") result.open = raw.open;
    if (typeof raw.collapsed === "boolean") result.collapsed = raw.collapsed;
    result.sections = normalizeSections(raw.sections);
    return result;
}

/**
 * @param {Storage|null|undefined} [storage] localStorage-like backend; when
 *   omitted `globalThis.localStorage` is resolved lazily on every access.
 * @param {object} [options]
 * @param {string} [options.prefix]
 */
export function createWeaponBuilderStorage(storage = undefined, { prefix = STORAGE_KEY_PREFIX } = {}) {
    const basePrefix = typeof prefix === "string" && prefix !== "" ? prefix : STORAGE_KEY_PREFIX;
    const buildKey = `${basePrefix}.build`;
    const panelKey = `${basePrefix}.panel`;

    function backend() {
        return resolveBackend(storage);
    }

    function available() {
        return backend() !== null;
    }

    /**
     * Loads the persisted build.
     * @returns {{ build: object, extraPacks: string[] } | null}
     */
    function loadBuild() {
        const payload = parseJson(safeGet(backend(), buildKey));
        if (!isObject(payload)) return null;
        if (payload.version !== BUILD_STORAGE_VERSION) return null;
        if (!isObject(payload.build)) return null;
        const extraPacks = Array.isArray(payload.extraPacks)
            ? [...new Set(payload.extraPacks.map(nonEmptyString).filter(Boolean))]
            : [];
        return { build: payload.build, extraPacks };
    }

    /** Persists the build and selected extra packs. */
    function saveBuild({ build, extraPacks = [] } = {}) {
        if (!isObject(build)) return false;
        const payload = {
            version: BUILD_STORAGE_VERSION,
            savedAt: new Date().toISOString(),
            build,
            extraPacks: Array.isArray(extraPacks)
                ? [...new Set(extraPacks.map(nonEmptyString).filter(Boolean))]
                : [],
        };
        let text;
        try {
            text = JSON.stringify(payload);
        } catch {
            return false;
        }
        return safeSet(backend(), buildKey, text);
    }

    function clearBuild() {
        return safeRemove(backend(), buildKey);
    }

    /** @returns {{ open: boolean, collapsed: boolean, sections: Record<string, boolean> }} */
    function loadPanel() {
        const payload = parseJson(safeGet(backend(), panelKey));
        if (!isObject(payload) || payload.version !== PANEL_STORAGE_VERSION) {
            return normalizePanel(DEFAULT_PANEL_STATE);
        }
        return normalizePanel(payload.panel);
    }

    function savePanel(panel) {
        const normalized = normalizePanel(panel);
        const payload = { version: PANEL_STORAGE_VERSION, panel: normalized };
        let text;
        try {
            text = JSON.stringify(payload);
        } catch {
            return false;
        }
        const ok = safeSet(backend(), panelKey, text);
        return ok;
    }

    function clearPanel() {
        return safeRemove(backend(), panelKey);
    }

    function clearAll() {
        const a = clearBuild();
        const b = clearPanel();
        return a || b;
    }

    return {
        keys: Object.freeze({ build: buildKey, panel: panelKey }),
        available,
        loadBuild,
        saveBuild,
        clearBuild,
        loadPanel,
        savePanel,
        clearPanel,
        clearAll,
    };
}
