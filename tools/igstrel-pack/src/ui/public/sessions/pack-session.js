/**
 * Isolated session store for the "Паки" tab (Step 5).
 * Holds pack data, dirty flag, load/save lifecycle and subscription listeners.
 */

export function createPackSession({ initialData = null, loadFn, saveFn } = {}) {
    let data = initialData;
    let dirty = false;
    let loading = false;
    let saving = false;
    let error = null;
    const listeners = new Set();

    function getState() {
        return { data, dirty, loading, saving, error };
    }

    function emit() {
        const snapshot = getState();
        for (const listener of listeners) {
            listener(snapshot);
        }
    }

    function subscribe(listener) {
        if (typeof listener !== "function") return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    function setData(nextData, { dirty: nextDirty = false } = {}) {
        data = nextData;
        dirty = Boolean(nextDirty);
        error = null;
        emit();
        return getState();
    }

    function markDirty(flag = true) {
        const next = Boolean(flag);
        if (dirty === next) return getState();
        dirty = next;
        emit();
        return getState();
    }

    async function load(...args) {
        if (typeof loadFn !== "function") {
            throw new Error("loadFn не передан в createPackSession.");
        }
        loading = true;
        error = null;
        emit();
        try {
            const loaded = await loadFn(...args);
            data = loaded;
            dirty = false;
            loading = false;
            emit();
            return loaded;
        } catch (cause) {
            loading = false;
            error = cause?.message ?? String(cause);
            emit();
            throw cause;
        }
    }

    async function save(...args) {
        if (typeof saveFn !== "function") {
            throw new Error("saveFn не передан в createPackSession.");
        }
        saving = true;
        error = null;
        emit();
        try {
            const saved = await saveFn(data, ...args);
            dirty = false;
            saving = false;
            emit();
            return saved;
        } catch (cause) {
            saving = false;
            error = cause?.message ?? String(cause);
            emit();
            throw cause;
        }
    }

    return {
        getState,
        isDirty: () => dirty,
        setData,
        markDirty,
        load,
        save,
        subscribe,
    };
}

/**
 * Helper for the shared topbar dirty indicator reading multiple sessions.
 */
export function isAnySessionDirty(sessions) {
    if (!Array.isArray(sessions)) return false;
    return sessions.some((session) => Boolean(session?.isDirty?.()));
}

/**
 * Formats label/tooltip text for the shared topbar dirty badge so the user
 * can see which tab(s) have unsaved changes.
 */
export function formatDirtyIndicator(entries) {
    if (!Array.isArray(entries)) {
        return { dirty: false, labels: [], text: "", title: "" };
    }
    const labels = entries
        .filter((entry) => Boolean(entry?.session?.isDirty?.()))
        .map((entry) => String(entry.label ?? "").trim())
        .filter(Boolean);
    if (labels.length === 0) {
        return { dirty: false, labels: [], text: "", title: "" };
    }
    const joined = labels.join(", ");
    return {
        dirty: true,
        labels,
        text: `не сохранено: ${joined}`,
        title: `Несохранённые изменения: ${joined}`,
    };
}
