/**
 * Isolated session store for the "База" tab (Step 5).
 * Replaces `base*` fields previously scattered inside the shared `state`.
 */

export function createBaseSession({ initialData = null, loadFn, saveFn } = {}) {
    let data = initialData;
    let dirty = false;
    let loaded = initialData !== null;
    let loading = false;
    let saving = false;
    let error = null;
    let search = "";
    let selected = null;
    let groupFilter = "weapons";
    let previewPath = null;
    let openSections = {};
    const listeners = new Set();

    function getState() {
        return {
            data,
            dirty,
            loaded,
            loading,
            saving,
            error,
            search,
            selected,
            groupFilter,
            previewPath,
            openSections: { ...openSections },
        };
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
        loaded = nextData !== null && nextData !== undefined;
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

    function setUiState(patch = {}) {
        if ("search" in patch) search = String(patch.search ?? "");
        if ("selected" in patch) selected = patch.selected ?? null;
        if ("groupFilter" in patch) groupFilter = patch.groupFilter ?? "weapons";
        if ("previewPath" in patch) previewPath = patch.previewPath ?? null;
        if ("openSections" in patch && patch.openSections && typeof patch.openSections === "object") {
            openSections = { ...patch.openSections };
        }
        emit();
        return getState();
    }

    function setOpenSection(key, open) {
        if (!key) return getState();
        openSections = { ...openSections, [key]: Boolean(open) };
        emit();
        return getState();
    }

    async function load(...args) {
        if (typeof loadFn !== "function") {
            throw new Error("loadFn не передан в createBaseSession.");
        }
        loading = true;
        error = null;
        emit();
        try {
            const loadedData = await loadFn(...args);
            data = loadedData;
            loaded = true;
            dirty = false;
            loading = false;
            emit();
            return loadedData;
        } catch (cause) {
            loading = false;
            error = cause?.message ?? String(cause);
            emit();
            throw cause;
        }
    }

    async function save(...args) {
        if (typeof saveFn !== "function") {
            throw new Error("saveFn не передан в createBaseSession.");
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
        setUiState,
        setOpenSection,
        load,
        save,
        subscribe,
    };
}
