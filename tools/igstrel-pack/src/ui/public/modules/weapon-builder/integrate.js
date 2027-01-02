/**
 * Weapon builder: editor/session integration helpers (WB-5).
 *
 * Pure functions connecting the "Паки" / "База" editors to the weapon builder
 * VM (selection -> setEditingEntity payloads, selected extra packs ->
 * /api/packs-catalog requests). Kept free of DOM/global state so they can be
 * unit tested under Node; app.js/base-app.js only wire the callbacks.
 */

/** Pack id of the active pack (raw pack.json or compiled IgstrelPacks data). */
export function activePackIdOf(pack) {
    if (!pack || typeof pack !== "object") return null;
    const raw = pack?.pack?.id ?? pack?.id ?? null;
    return typeof raw === "string" && raw.trim() !== "" ? raw : null;
}

/** Pack editor item -> setEditingEntity input (`{ kind: item.type, id }`). */
export function packItemToEditing(item) {
    if (!item || typeof item !== "object") return null;
    const kind = typeof item.type === "string" && item.type !== "" ? item.type : null;
    const id = typeof item.id === "string" && item.id !== "" ? item.id : null;
    if (!kind || !id) return null;
    return { kind, id };
}

/**
 * Base editor entry -> setEditingEntity input. Mirrors the physical item
 * shapes produced by the base loader (weapon has platformId/itemType, mods
 * and bodies have luaKey/itemType, ammo items have caliberId/ammoTypeId, etc.).
 * Non-build entities (economy/config/translations/station/carrier) clear the
 * highlight.
 */
export function baseEntryToEditing(entry) {
    if (!entry || typeof entry !== "object") return null;
    switch (entry.kind) {
        case "weapon": {
            const platformId = entry.platformId ?? entry.luaKey ?? null;
            const itemType = entry.itemType ?? null;
            if (!platformId && !itemType) return null;
            return {
                kind: "weapon",
                platformId,
                itemType,
                id: entry.id ?? platformId,
            };
        }
        case "mod":
        case "body":
        case "magazine": {
            const id = entry.luaKey ?? entry.id ?? entry.itemId ?? null;
            const itemType = entry.itemType ?? null;
            if (!id && !itemType) return null;
            return { kind: entry.kind, id, luaKey: entry.luaKey ?? null, itemType };
        }
        case "battery": {
            const itemType = entry.itemType ?? null;
            const id = entry.luaKey ?? entry.id ?? itemType;
            if (!id && !itemType) return null;
            return { kind: "battery", id, itemType, luaKey: entry.luaKey ?? null };
        }
        case "ammo": {
            const ammoTypeId = entry.ammoTypeId ?? null;
            if (!ammoTypeId) return null;
            return {
                kind: "ammoType",
                ammoTypeId,
                caliberId: entry.caliberId ?? null,
                id: ammoTypeId,
            };
        }
        case "caliber":
        case "ammoType": {
            const id = entry.id ?? null;
            if (!id) return null;
            return { kind: entry.kind, id };
        }
        default:
            return null;
    }
}

/** Stable key used to skip redundant setEditingEntity calls. */
export function editingEntityKey(info) {
    if (!info || typeof info !== "object") return "";
    const kind = info.kind ?? info.type ?? "";
    const id = info.platformId ?? info.ammoTypeId ?? info.luaKey ?? info.itemType ?? info.id ?? "";
    return `${kind}:${id}:${info.itemType ?? ""}`;
}

/**
 * Decides which /api/packs-catalog request is needed for the current extra-pack
 * selection. Returns null when nothing has to be fetched (no selected pack is
 * missing its data and the list is not forced).
 *
 * @returns {{ ids: string[], url: string } | null}
 */
export function packsCatalogRequest({ selected = [], options = [], activeId = null, forceList = false } = {}) {
    const optionList = Array.isArray(options) ? options : [];
    const ids = [];
    const seen = new Set();
    for (const raw of Array.isArray(selected) ? selected : []) {
        if (typeof raw !== "string" || raw === "" || raw === activeId || seen.has(raw)) continue;
        seen.add(raw);
        const option = optionList.find((entry) => entry?.id === raw);
        if (option?.loaded === true) continue;
        ids.push(raw);
    }
    if (!forceList && ids.length === 0) return null;
    const params = new URLSearchParams();
    for (const id of ids) params.append("packs", id);
    const query = params.toString();
    return { ids, url: `/api/packs-catalog${query ? `?${query}` : ""}` };
}

/**
 * Normalizes a /api/packs-catalog response into the VM's `applyPacksCatalog`
 * payload. The server lists summaries under `packs` and returns requested pack
 * data under `selected`; the VM expects each pack entry (with optional `data`)
 * in one `packs` list, so selected entries are merged over their summaries.
 */
export function normalizePacksCatalogPayload(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    const merged = new Map();
    for (const entry of Array.isArray(payload.packs) ? payload.packs : []) {
        if (!entry || typeof entry !== "object") continue;
        if (typeof entry.id === "string" && entry.id !== "") merged.set(entry.id, entry);
    }
    for (const entry of Array.isArray(payload.selected) ? payload.selected : []) {
        if (!entry || typeof entry !== "object") continue;
        if (typeof entry.id !== "string" || entry.id === "") continue;
        merged.set(entry.id, { ...(merged.get(entry.id) ?? {}), ...entry });
    }
    const normalized = {
        ok: payload.ok !== false,
        packs: [...merged.values()],
        missing: Array.isArray(payload.missing) ? payload.missing.slice() : [],
    };
    if (Array.isArray(payload.warnings)) normalized.warnings = payload.warnings.slice();
    return normalized;
}

/**
 * Applies a /api/packs-catalog payload to the VM and resolves a restored-build
 * hold (if the server reported a selected pack as missing or the data arrived).
 */
export function applyBuilderPacksPayload(vm, payload) {
    if (!vm || typeof vm.applyPacksCatalog !== "function") {
        return { ok: false, reason: "invalid_payload" };
    }
    const normalized = normalizePacksCatalogPayload(payload);
    if (!normalized) return { ok: false, reason: "invalid_payload" };
    const result = vm.applyPacksCatalog(normalized);
    if (typeof vm.finishRestore === "function") vm.finishRestore();
    return result;
}
