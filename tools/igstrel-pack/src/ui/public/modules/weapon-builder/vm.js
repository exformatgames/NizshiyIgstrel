/**
 * Weapon builder: view-model (WB-3). Zero DOM dependencies.
 *
 * Owns the editable build (platform/body/caliber/mods/magazines/batteries/
 * fire mode/preview ammo + selected extra packs), the catalog built from
 * base + active pack + selected extra packs, auto-sanitization, evaluation
 * (calc.js), previous-snapshot deltas, the currently edited entity highlight
 * and localStorage autosave (persist.js).
 *
 * Public API:
 *   createWeaponBuilderVM({ storage?, onUpdate? })
 *   getState(), subscribe(fn), setCatalog(base, pack), refresh(),
 *   setAvailablePacks(packs), setExtraPackData(idOrEntries, data?),
 *   applyPacksCatalog(payload), setExtraPacks(ids),
 *   setPlatform, setBody, setCaliber, toggleMod, setMagazine, setAmmo,
 *   setAmmoType, setBattery, setBatteryCharge, setFireMode, setPreviewAmmo,
 *   reset, setEditingEntity
 *
 * `getState()` -> { build, catalogOptions, stats, breakdown, deltas, editing,
 *   warnings, dirty, ... } plus the flattened evaluation (shot, ammo, weight,
 *   energy, swap, rules, price, derived, modifiers, baseStats, effective).
 *
 * Operation results are `{ ok: true, ... }` or `{ ok: false, reason, detail? }`
 * (rejected operations do not change the build and do not notify listeners).
 */

import { BASE_MOD_ID, buildCatalog, catalogDisplayName } from "./data.js";
import {
    evaluateBuild,
    getBodyRules,
    getBodySlots,
    isFireModeSupported,
    modAvailability,
    sanitizeBuild,
} from "./calc.js";
import { createWeaponBuilderStorage } from "./persist.js";

const REASON_LABELS = Object.freeze({
    ok: "",
    unknown_mod: "мод не найден",
    already_installed: "уже установлен",
    incompatible_platform: "несовместим с платформой",
    incompatible_body: "несовместим с корпусом",
    incompatible_caliber: "несовместим с калибром",
    slot_full: "слот занят",
    missing_requirement: "нужен другой мод",
    conflict: "конфликт с другим модом",
});

const SNAPSHOT_GROUPS = Object.freeze([
    "stats", "shot", "weight", "energy", "swap", "price", "derived",
]);

/* ------------------------------ small helpers ------------------------------ */

function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value) {
    return typeof value === "string" && value.trim() !== "" ? value : null;
}

function cloneDeep(value) {
    if (value === undefined || value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(cloneDeep);
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = cloneDeep(entry);
    return out;
}

/** Deterministic build identity (same shape as calc.js canonicalBuild). */
function canonicalBuild(build) {
    const mods = Object.keys(isObject(build?.mods) ? build.mods : {})
        .filter((key) => build.mods[key])
        .sort();
    const magazinesSource = isObject(build?.magazines) ? build.magazines : {};
    const magazines = Object.keys(magazinesSource)
        .map(Number)
        .filter((slot) => Number.isInteger(slot) && slot >= 1)
        .sort((a, b) => a - b)
        .map((slot) => {
            const entry = magazinesSource[slot] ?? magazinesSource[String(slot)];
            return [slot, entry?.magId ?? null, entry?.ammoType ?? null, entry?.ammo ?? 0];
        });
    const batteriesSource = isObject(build?.batteries) ? build.batteries : {};
    const batteries = Object.keys(batteriesSource)
        .map(Number)
        .filter((slot) => Number.isInteger(slot) && slot >= 1)
        .sort((a, b) => a - b)
        .map((slot) => {
            const entry = batteriesSource[slot] ?? batteriesSource[String(slot)];
            return [slot, entry?.batteryId ?? null, entry?.charge ?? null];
        });
    return JSON.stringify([
        build?.platformId ?? null,
        build?.bodyId ?? null,
        build?.caliberId ?? null,
        mods,
        magazines,
        batteries,
        build?.fireMode ?? null,
        build?.previewAmmoType ?? null,
    ]);
}

function hasPlatforms(catalog) {
    return Boolean(catalog && catalog.ok && isObject(catalog.platforms) && Object.keys(catalog.platforms).length > 0);
}

/** Fingerprint of the calculation-relevant catalog parts (data change detection). */
function fingerprintCatalog(catalog) {
    if (!catalog) return "";
    try {
        return JSON.stringify({
            platforms: catalog.platforms,
            platformOrder: catalog.platformOrder,
            bodies: catalog.bodies,
            bodyOrder: catalog.bodyOrder,
            mods: catalog.mods,
            modOrder: catalog.modOrder,
            calibers: catalog.calibers,
            caliberOrder: catalog.caliberOrder,
            magazines: catalog.magazines,
            magazineOrder: catalog.magazineOrder,
            ammoTypes: catalog.ammoTypes,
            ammoOrder: catalog.ammoOrder,
            ammoDefaults: catalog.ammoDefaults,
            batteries: catalog.batteries,
            batteryList: catalog.batteryList,
            prices: catalog.prices,
            config: catalog.config,
            economy: catalog.economy,
            weaponStats: catalog.weaponStats,
        });
    } catch {
        return "";
    }
}

function activePackIdFrom(pack) {
    if (!isObject(pack)) return null;
    if (isObject(pack.pack)) return nonEmptyString(pack.pack.id);
    return nonEmptyString(pack.id) ?? nonEmptyString(pack.packId);
}

function snapshotOf(evaluation, build, fingerprint) {
    return {
        buildKey: canonicalBuild(build),
        fingerprint,
        values: {
            stats: { ...(evaluation.stats ?? {}) },
            shot: {
                minDamage: evaluation.shot?.minDamage,
                maxDamage: evaluation.shot?.maxDamage,
                knockdownMod: evaluation.shot?.knockdownMod,
                pushBackMod: evaluation.shot?.pushBackMod,
                pierce: evaluation.shot?.pierce,
                maxHitCount: evaluation.shot?.maxHitCount,
                damagePercent: evaluation.shot?.damagePercent,
            },
            weight: { final: evaluation.weight?.final },
            energy: {
                cost: evaluation.energy?.cost,
                total: evaluation.energy?.total,
                shots: evaluation.energy?.shots,
                remainder: evaluation.energy?.remainder,
            },
            swap: { ticks: evaluation.swap?.ticks },
            price: {
                total: evaluation.price?.total,
                catalogTotal: evaluation.price?.catalogTotal,
                installTotal: evaluation.price?.install?.total,
            },
            derived: { ...(evaluation.derived ?? {}) },
        },
    };
}

function emptyDeltas(cause = "initial") {
    return { available: false, cause, changed: false, changes: [], byGroup: {} };
}

function diffSnapshots(previous, current, cause) {
    const changes = [];
    const byGroup = {};
    for (const group of SNAPSHOT_GROUPS) {
        const before = previous.values?.[group] ?? {};
        const after = current.values?.[group] ?? {};
        const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
        for (const key of keys) {
            const from = before[key];
            const to = after[key];
            if (typeof from !== "number" || typeof to !== "number") continue;
            if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
            const cleaned = Number((to - from).toPrecision(12));
            if (!Number.isFinite(cleaned) || Math.abs(cleaned) < 1e-9) continue;
            const change = { from, to, delta: cleaned };
            if (!byGroup[group]) byGroup[group] = {};
            byGroup[group][key] = change;
            changes.push({ group, key, path: `${group}.${key}`, ...change });
        }
    }
    return { available: true, cause, changed: changes.length > 0, changes, byGroup };
}

function normalizePackSummary(entry) {
    if (!isObject(entry)) return null;
    const id = nonEmptyString(entry.id) ?? nonEmptyString(entry.packId);
    if (!id) return null;
    let name = null;
    if (typeof entry.name === "string" && entry.name !== "") name = entry.name;
    else if (isObject(entry.name)) name = catalogDisplayName({ name: entry.name, id }, "ru");
    return {
        id,
        name,
        source: typeof entry.source === "string" ? entry.source : null,
        group: typeof entry.group === "string" ? entry.group : null,
        folder: typeof entry.folder === "string" ? entry.folder : null,
        file: typeof entry.file === "string" ? entry.file : null,
        active: entry.active === true,
    };
}

/* ------------------------------ editing entity ------------------------------ */

function normalizeEditingInput(info) {
    if (!isObject(info)) return null;
    const kindRaw = nonEmptyString(info.kind) ?? nonEmptyString(info.type);
    if (!kindRaw) return null;
    const itemType = nonEmptyString(info.itemType);
    const aliases = {
        weapon: "platform",
        weapons: "platform",
        platform: "platform",
        platforms: "platform",
        mod: "mod",
        mods: "mod",
        body: "body",
        bodies: "body",
        magazine: "magazine",
        magazines: "magazine",
        caliber: "caliber",
        calibers: "caliber",
        ammoType: "ammoType",
        ammoTypes: "ammoType",
        ammo: "ammoType",
        battery: "battery",
        batteries: "battery",
    };
    const kind = aliases[kindRaw] ?? kindRaw;
    let id = null;
    if (kind === "platform") {
        id = nonEmptyString(info.platformId) ?? nonEmptyString(info.luaKey) ?? nonEmptyString(info.id) ?? itemType;
    } else if (kind === "ammoType") {
        id = nonEmptyString(info.ammoTypeId) ?? nonEmptyString(info.id) ?? nonEmptyString(info.luaKey) ?? itemType;
    } else if (kind === "battery") {
        id = itemType ?? nonEmptyString(info.luaKey) ?? nonEmptyString(info.id);
    } else {
        id = nonEmptyString(info.luaKey) ?? nonEmptyString(info.id) ?? itemType;
    }
    if (!id) return null;
    return { kind, id, itemType };
}

function collectionForKind(catalog, kind) {
    const collections = [];
    if (kind === "mod") collections.push(catalog?.mods);
    else if (kind === "body") collections.push(catalog?.bodies);
    else if (kind === "magazine") collections.push(catalog?.magazines);
    else if (kind === "platform") collections.push(catalog?.platforms);
    else if (kind === "ammoType") collections.push(catalog?.ammoTypes);
    else if (kind === "caliber") collections.push(catalog?.calibers);
    else if (kind === "battery") collections.push(catalog?.batteries);
    else collections.push(catalog?.mods, catalog?.bodies, catalog?.magazines, catalog?.platforms, catalog?.ammoTypes, catalog?.calibers, catalog?.batteries);
    return collections.filter(isObject);
}

function findEntity(catalog, kind, id, itemType) {
    if (itemType) {
        for (const collection of collectionForKind(catalog, kind)) {
            for (const [key, entry] of Object.entries(collection)) {
                if (entry?.itemType === itemType) return key;
            }
        }
    }
    for (const collection of collectionForKind(catalog, kind)) {
        if (Object.hasOwn(collection, id)) return id;
    }
    if (kind === "battery") {
        const prefixed = `${BASE_MOD_ID}.${id}`;
        if (isObject(catalog?.batteries) && Object.hasOwn(catalog.batteries, prefixed)) return prefixed;
        for (const [key, entry] of Object.entries(isObject(catalog?.batteries) ? catalog.batteries : {})) {
            if (entry?.id === id) return key;
        }
    }
    return null;
}

function entityEntry(catalog, kind, id) {
    const collection = collectionForKind(catalog, kind)[0];
    return collection && Object.hasOwn(collection, id) ? collection[id] : null;
}

function resolveEditing(input, build, catalog) {
    if (!input) return null;
    const { kind, id, itemType } = input;
    const resolved = findEntity(catalog, kind, id, itemType);
    const canonicalId = resolved ?? id;
    let installed = false;
    if (resolved) {
        if (kind === "platform") installed = build?.platformId === resolved;
        else if (kind === "body") installed = build?.bodyId === resolved;
        else if (kind === "caliber") installed = build?.caliberId === resolved;
        else if (kind === "mod") installed = Boolean(build?.mods?.[resolved]);
        else if (kind === "magazine") {
            installed = Object.values(isObject(build?.magazines) ? build.magazines : {})
                .some((entry) => entry?.magId === resolved);
        } else if (kind === "ammoType") {
            installed = build?.previewAmmoType === resolved
                || Object.values(isObject(build?.magazines) ? build.magazines : {}).some((entry) => entry?.ammoType === resolved);
        } else if (kind === "battery") {
            installed = Object.values(isObject(build?.batteries) ? build.batteries : {})
                .some((entry) => entry?.batteryId === resolved);
        }
    }
    let name = canonicalId;
    if (resolved) {
        const entry = entityEntry(catalog, kind, resolved);
        if (entry) name = catalogDisplayName(entry, "ru");
    }
    return {
        kind,
        id: canonicalId,
        requestedId: id,
        itemType: itemType ?? null,
        name,
        installed,
        affectsBuild: installed,
        inCatalog: resolved !== null,
    };
}

/* ------------------------------ VM factory ------------------------------ */

export function createWeaponBuilderVM({ storage = undefined, onUpdate } = {}) {
    const persistence = createWeaponBuilderStorage(storage);
    const loaded = persistence.loadBuild();

    let sourceBase = null;
    let sourcePack = null;
    let availablePacks = [];
    const extraPackData = new Map();
    let selectedExtraPacks = loaded?.extraPacks ? loaded.extraPacks.slice() : [];

    let catalog = buildCatalog({});
    let catalogFingerprint = fingerprintCatalog(catalog);
    let catalogReady = hasPlatforms(catalog);
    let defaultBuildKey = null;

    let currentInput = loaded?.build ? cloneDeep(loaded.build) : {};
    // A persisted build that references selected extra packs is restored only
    // after their data has been supplied (setExtraPackData/applyPacksCatalog);
    // otherwise the first setCatalog(base) would sanitize the pack entities
    // away and overwrite the saved build.
    let restoring = Boolean(loaded?.build && selectedExtraPacks.length > 0);
    let previousSnapshot = null;
    let deltas = emptyDeltas("initial");
    let editingInput = null;
    let state = null;
    const listeners = new Set();
    if (typeof onUpdate === "function") listeners.add(onUpdate);

    function emit() {
        const snapshot = state;
        for (const listener of [...listeners]) {
            listener(snapshot);
        }
    }

    function getState() {
        return state;
    }

    function subscribe(listener) {
        if (typeof listener !== "function") return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    /* ---------- catalog options ---------- */

    function isKnownAmmoType(typeId) {
        return typeof typeId === "string" && typeId !== "" && isObject(catalog.ammoTypes) && Object.hasOwn(catalog.ammoTypes, typeId);
    }

    function buildCatalogOptions(build) {
        const platformOrder = Array.isArray(catalog.platformOrder) ? catalog.platformOrder : [];
        const platforms = platformOrder
            .filter((id) => isObject(catalog.platforms?.[id]))
            .map((id) => {
                const platform = catalog.platforms[id];
                return {
                    id,
                    name: catalogDisplayName(platform, "ru"),
                    itemType: platform.itemType ?? null,
                    selected: build.platformId === id,
                    defaultBody: platform.defaultBody ?? null,
                    defaultCaliber: platform.defaultCaliber ?? null,
                };
            });

        const bodyOrder = Array.isArray(catalog.bodyOrder) ? catalog.bodyOrder : [];
        const bodies = bodyOrder
            .filter((id) => catalog.bodies?.[id]?.platform === build.platformId)
            .map((id) => {
                const body = catalog.bodies[id];
                return {
                    id,
                    name: catalogDisplayName(body, "ru"),
                    platform: body.platform ?? null,
                    itemType: body.itemType ?? null,
                    selected: build.bodyId === id,
                    calibers: Array.isArray(body.calibers) ? body.calibers.slice() : [],
                    slots: getBodySlots(catalog, id),
                    rules: getBodyRules(catalog, id),
                };
            });

        const body = build.bodyId ? catalog.bodies?.[build.bodyId] : null;
        const bodyCaliberIds = Array.isArray(body?.calibers) ? body.calibers : [];
        const calibers = bodyCaliberIds
            .filter((id) => isObject(catalog.calibers?.[id]))
            .map((id) => {
                const caliber = catalog.calibers[id];
                return {
                    id,
                    name: catalogDisplayName(caliber, "ru"),
                    itemType: caliber.itemType ?? null,
                    piercingN: caliber.piercingN ?? 0,
                    weightPerRound: caliber.weightPerRound ?? 0,
                    selected: build.caliberId === id,
                };
            });

        const rules = getBodyRules(catalog, build.bodyId);
        const fireModes = rules.fireModes.map((id) => ({
            id,
            name: id === "Single" ? "Одиночный" : "Автоматический",
            selected: build.fireMode === id,
        }));

        const modOrder = Array.isArray(catalog.modOrder) ? catalog.modOrder : [];
        const mods = modOrder
            .filter((id) => isObject(catalog.mods?.[id]))
            .map((id) => {
                const mod = catalog.mods[id];
                const availability = modAvailability(catalog, build, id);
                return {
                    id,
                    name: catalogDisplayName(mod, "ru"),
                    itemType: mod.itemType ?? null,
                    slotType: mod.slotType ?? "mod",
                    installed: Boolean(build.mods?.[id]),
                    available: availability.ok,
                    reason: availability.reason,
                    detail: availability.detail ?? null,
                    reasonText: REASON_LABELS[availability.reason] ?? availability.reason,
                    weight: mod.weight ?? 0,
                    stationPrice: mod.stationPrice ?? 0,
                    modifiers: { ...(mod.modifiers ?? {}) },
                    requiresAll: Array.isArray(mod.requiresAll) ? mod.requiresAll.slice() : [],
                    requiresAny: Array.isArray(mod.requiresAny) ? mod.requiresAny.slice() : [],
                    conflicts: Array.isArray(mod.conflicts) ? mod.conflicts.slice() : [],
                    exclusiveGroup: mod.exclusiveGroup ?? null,
                    caliberId: mod.caliberId ?? null,
                    grants: { ...(mod.grants ?? {}) },
                };
            });

        const slots = getBodySlots(catalog, build.bodyId);
        const slotTypes = [];
        for (const [slotType, count] of Object.entries(slots)) {
            if (count > 0) slotTypes.push(slotType);
        }
        for (const mod of mods) {
            if (!slotTypes.includes(mod.slotType)) slotTypes.push(mod.slotType);
        }
        const modSlots = slotTypes.map((slotType) => {
            const limit = slots[slotType] ?? 0;
            const modIds = mods.filter((mod) => mod.slotType === slotType).map((mod) => mod.id);
            const installed = modIds.filter((id) => build.mods?.[id]);
            return { slotType, limit, used: installed.length, installed, modIds };
        });

        const magazineOrder = Array.isArray(catalog.magazineOrder) ? catalog.magazineOrder : [];
        const magazineOptions = magazineOrder
            .filter((id) => isObject(catalog.magazines?.[id]) && catalog.magazines[id].caliberId === build.caliberId)
            .map((id) => {
                const mag = catalog.magazines[id];
                return {
                    magId: id,
                    id,
                    name: catalogDisplayName(mag, "ru"),
                    itemType: mag.itemType ?? null,
                    caliberId: mag.caliberId ?? null,
                    capacity: mag.capacity ?? 0,
                    baseWeight: mag.baseWeight ?? 0,
                };
            });
        const magazines = isObject(build.magazines) ? build.magazines : {};
        const magazineSlots = [];
        for (let index = 1; index <= slots.magazine; index += 1) {
            const entry = magazines[index] ?? null;
            magazineSlots.push({
                slotIndex: index,
                current: entry ? { ...entry } : null,
                options: magazineOptions.map((option) => ({ ...option, selected: entry?.magId === option.magId })),
            });
        }

        const ammoOrder = Array.isArray(catalog.ammoOrder) ? catalog.ammoOrder : [];
        const ammoTypes = ammoOrder
            .filter((id) => isObject(catalog.ammoTypes?.[id]))
            .map((id) => {
                const type = catalog.ammoTypes[id];
                return {
                    id,
                    name: catalogDisplayName(type, "ru"),
                    itemType: type.itemType ?? null,
                    selected: build.previewAmmoType === id,
                    extends: type.extends ?? null,
                    effects: { ...(type.effects ?? {}) },
                };
            });

        const batteryList = Array.isArray(catalog.batteryList) ? catalog.batteryList : [];
        const batteries = batteryList
            .filter((itemType) => isObject(catalog.batteries?.[itemType]))
            .map((itemType) => {
                const battery = catalog.batteries[itemType];
                return {
                    itemType,
                    id: battery.id ?? itemType,
                    name: catalogDisplayName(battery, "ru"),
                    capacity: battery.capacity ?? 0,
                    weight: battery.weight ?? 0,
                };
            });
        const batteryEntries = isObject(build.batteries) ? build.batteries : {};
        const batterySlots = [];
        for (let index = 1; index <= slots.battery; index += 1) {
            const entry = batteryEntries[index] ?? null;
            batterySlots.push({
                slotIndex: index,
                current: entry ? { ...entry } : null,
                options: batteries.map((option) => ({ ...option, selected: entry?.batteryId === option.itemType })),
            });
        }

        const activePackId = activePackIdFrom(sourcePack);
        const extraPacks = [];
        const seenExtra = new Set();
        for (const pack of availablePacks) {
            if (pack.active || (activePackId && pack.id === activePackId)) continue;
            if (seenExtra.has(pack.id)) continue;
            seenExtra.add(pack.id);
            extraPacks.push({
                id: pack.id,
                name: pack.name ?? pack.id,
                source: pack.source ?? null,
                group: pack.group ?? null,
                folder: pack.folder ?? null,
                file: pack.file ?? null,
                active: false,
                selected: selectedExtraPacks.includes(pack.id),
                loaded: extraPackData.has(pack.id),
                available: true,
            });
        }
        for (const id of selectedExtraPacks) {
            if (seenExtra.has(id) || (activePackId && id === activePackId)) continue;
            seenExtra.add(id);
            extraPacks.push({
                id,
                name: id,
                source: null,
                group: null,
                folder: null,
                file: null,
                active: false,
                selected: true,
                loaded: extraPackData.has(id),
                available: false,
            });
        }

        return {
            platforms,
            bodies,
            calibers,
            fireModes,
            mods,
            modSlots,
            magazineOptions,
            magazineSlots,
            ammoTypes,
            batteries,
            batterySlots,
            extraPacks,
            activePack: activePackId ? { id: activePackId } : null,
        };
    }

    /* ---------- state composition ---------- */

    function composeState(evaluation, build, nextDeltas) {
        const editing = resolveEditing(editingInput, build, catalog);
        const dirty = catalogReady && defaultBuildKey !== null && canonicalBuild(build) !== defaultBuildKey;
        const breakdown = {
            weight: evaluation.weight?.breakdown ?? null,
            weightParts: evaluation.weight?.parts ?? [],
            energy: {
                cost: evaluation.energy?.cost ?? 0,
                total: evaluation.energy?.total ?? 0,
                shots: evaluation.energy?.shots ?? 0,
                remainder: evaluation.energy?.remainder ?? 0,
                sources: evaluation.energy?.sources ?? [],
            },
            price: evaluation.price,
            modifiers: evaluation.modifiers,
        };
        return {
            ok: catalog?.ok === true,
            ready: catalogReady,
            build,
            catalogOptions: buildCatalogOptions(build),
            stats: evaluation.stats,
            breakdown,
            deltas: nextDeltas,
            editing,
            warnings: evaluation.warnings,
            dirty,
            changed: evaluation.changed,
            modifiers: evaluation.modifiers,
            baseStats: evaluation.baseStats,
            effective: evaluation.effective,
            shot: evaluation.shot,
            ammo: evaluation.ammo,
            weight: evaluation.weight,
            energy: evaluation.energy,
            swap: evaluation.swap,
            rules: evaluation.rules,
            price: evaluation.price,
            derived: evaluation.derived,
            catalog,
            packs: catalog?.packs ?? [],
            extraPacks: selectedExtraPacks.slice(),
            activePackId: activePackIdFrom(sourcePack),
        };
    }

    /* ---------- evaluation / publishing ---------- */

    function allSelectedExtrasReady() {
        const activeId = activePackIdFrom(sourcePack);
        return selectedExtraPacks.every((id) => extraPackData.has(id) || id === activeId);
    }

    function recompute({ resetDeltas = false, persist = true, notify = true } = {}) {
        const evaluation = evaluateBuild(catalog, currentInput);
        const build = evaluation.build;
        const holdRestore = catalogReady && restoring && selectedExtraPacks.length > 0 && !allSelectedExtrasReady();
        if (catalogReady && !holdRestore) {
            currentInput = build;
            restoring = false;
        }

        const snapshot = snapshotOf(evaluation, build, catalogFingerprint);
        let nextDeltas = deltas;
        if (holdRestore) {
            nextDeltas = emptyDeltas("initial");
            previousSnapshot = null;
            deltas = nextDeltas;
        } else if (resetDeltas || !previousSnapshot) {
            nextDeltas = emptyDeltas("initial");
            previousSnapshot = snapshot;
            deltas = nextDeltas;
        } else {
            const buildChanged = snapshot.buildKey !== previousSnapshot.buildKey;
            const dataChanged = snapshot.fingerprint !== previousSnapshot.fingerprint;
            if (buildChanged || dataChanged) {
                const cause = buildChanged && dataChanged ? "both" : buildChanged ? "build" : "data";
                nextDeltas = diffSnapshots(previousSnapshot, snapshot, cause);
                deltas = nextDeltas;
                previousSnapshot = snapshot;
            }
        }

        state = composeState(evaluation, build, nextDeltas);
        if (persist && catalogReady && !holdRestore) {
            persistence.saveBuild({ build, extraPacks: selectedExtraPacks });
        }
        if (notify) emit();
    }

    function rebuildCatalog() {
        const wasReady = catalogReady;
        const extraInputs = selectedExtraPacks
            .filter((id) => extraPackData.has(id))
            .map((id) => ({ id, data: extraPackData.get(id) }));
        const next = buildCatalog({ base: sourceBase, pack: sourcePack, extraPacks: extraInputs });
        catalog = next;
        catalogFingerprint = fingerprintCatalog(next);
        catalogReady = hasPlatforms(next);
        defaultBuildKey = catalogReady ? canonicalBuild(sanitizeBuild(next, {}).build) : null;
        return { wasReady, nowReady: catalogReady };
    }

    /* ---------- catalog / sources API ---------- */

    function setCatalog(base = null, pack = null) {
        sourceBase = base;
        sourcePack = pack;
        const { wasReady, nowReady } = rebuildCatalog();
        recompute({ resetDeltas: wasReady !== nowReady, persist: true, notify: true });
        return getState();
    }

    function refresh() {
        const { wasReady, nowReady } = rebuildCatalog();
        recompute({ resetDeltas: wasReady !== nowReady, persist: true, notify: true });
        return getState();
    }

    function setAvailablePacks(packs = []) {
        const list = [];
        const seen = new Set();
        for (const entry of Array.isArray(packs) ? packs : []) {
            const summary = normalizePackSummary(entry);
            if (!summary || seen.has(summary.id)) continue;
            seen.add(summary.id);
            list.push(summary);
        }
        availablePacks = list;
        recompute({ persist: false, notify: true });
        return { ok: true, packs: availablePacks.map((pack) => ({ ...pack })) };
    }

    function setExtraPackData(idOrEntries, maybeData) {
        let changed = false;
        const put = (id, data) => {
            const key = nonEmptyString(id);
            if (!key) return;
            if (data === null || data === undefined) {
                if (extraPackData.delete(key)) changed = true;
            } else {
                extraPackData.set(key, data);
                changed = true;
            }
        };
        if (typeof idOrEntries === "string") {
            put(idOrEntries, maybeData);
        } else if (Array.isArray(idOrEntries)) {
            for (const entry of idOrEntries) {
                if (!isObject(entry)) continue;
                const id = nonEmptyString(entry.id) ?? nonEmptyString(entry.packId);
                if (!id) continue;
                put(id, Object.hasOwn(entry, "data") ? entry.data : entry);
            }
        } else if (isObject(idOrEntries)) {
            if (typeof idOrEntries.id === "string" && Object.hasOwn(idOrEntries, "data")) {
                put(idOrEntries.id, idOrEntries.data);
            } else {
                for (const [id, data] of Object.entries(idOrEntries)) put(id, data);
            }
        }
        if (!changed) return { ok: true, changed: false };
        const { wasReady, nowReady } = rebuildCatalog();
        recompute({ resetDeltas: wasReady !== nowReady, persist: true, notify: true });
        return { ok: true, changed: true };
    }

    function applyPacksCatalog(payload) {
        if (!isObject(payload)) return { ok: false, reason: "invalid_payload" };
        const list = Array.isArray(payload.packs) ? payload.packs : [];
        const merged = new Map(availablePacks.map((pack) => [pack.id, pack]));
        let changed = false;
        for (const entry of list) {
            if (!isObject(entry)) continue;
            const summary = normalizePackSummary(entry);
            if (!summary) continue;
            merged.set(summary.id, summary);
            if (Object.hasOwn(entry, "data") && entry.data !== null && entry.data !== undefined) {
                extraPackData.set(summary.id, entry.data);
                changed = true;
            }
        }
        availablePacks = [...merged.values()];
        // Packs reported as missing do not exist anymore: drop them from the
        // selection so the restored build is reconciled against the catalog.
        if (Array.isArray(payload.missing) && payload.missing.length > 0) {
            const missing = new Set(payload.missing.filter((id) => typeof id === "string"));
            selectedExtraPacks = selectedExtraPacks.filter((id) => !missing.has(id));
        }
        const { wasReady, nowReady } = rebuildCatalog();
        recompute({ resetDeltas: wasReady !== nowReady, persist: true, notify: true });
        return { ok: true, changed };
    }

    /**
     * Stops waiting for selected extra pack data and reconciles the restored
     * build against the currently available catalog (e.g. when a selected pack
     * has no loadable data or disappeared from /api/packs-catalog).
     */
    function finishRestore() {
        if (!restoring) return { ok: true, changed: false };
        restoring = false;
        const { wasReady, nowReady } = rebuildCatalog();
        recompute({ resetDeltas: wasReady !== nowReady, persist: true, notify: true });
        return { ok: true, changed: true };
    }

    function setExtraPacks(ids = []) {
        const next = [];
        for (const raw of Array.isArray(ids) ? ids : []) {
            const id = nonEmptyString(raw);
            if (id && !next.includes(id)) next.push(id);
        }
        const selectionChanged = next.length !== selectedExtraPacks.length || next.some((id, index) => id !== selectedExtraPacks[index]);
        selectedExtraPacks = next;
        // An explicit selection change is a user action: stop holding the
        // restored build back while waiting for extra pack data.
        if (selectionChanged) restoring = false;
        const { wasReady, nowReady } = rebuildCatalog();
        recompute({ resetDeltas: wasReady !== nowReady, persist: true, notify: true });
        return { ok: true, extraPacks: selectedExtraPacks.slice() };
    }

    /* ---------- build operations ---------- */

    function mutate(mutator) {
        if (!catalogReady) return { ok: false, reason: "catalog_not_ready" };
        // A user action always resolves the restore hold.
        restoring = false;
        const draft = cloneDeep(state.build);
        const result = mutator(draft);
        if (result && result.ok === false) return result;
        if (result && result.unchanged === true) return result;
        currentInput = draft;
        recompute({ resetDeltas: false, persist: true, notify: true });
        const committed = { ok: true, build: state.build, warnings: state.warnings };
        return result && typeof result === "object" ? { ...result, ...committed } : committed;
    }

    function setPlatform(platformId) {
        return mutate((draft) => {
            if (typeof platformId !== "string" || !isObject(catalog.platforms?.[platformId])) {
                return { ok: false, reason: "unknown_platform", detail: platformId ?? null };
            }
            if (draft.platformId === platformId) return { ok: true, unchanged: true };
            draft.platformId = platformId;
            const platform = catalog.platforms[platformId];
            const currentBody = draft.bodyId ? catalog.bodies?.[draft.bodyId] : null;
            if (!currentBody || currentBody.platform !== platformId) {
                const fallbackBodyId = platform.defaultBody;
                draft.bodyId = fallbackBodyId && isObject(catalog.bodies?.[fallbackBodyId]) ? fallbackBodyId : null;
            }
            return { ok: true };
        });
    }

    function setBody(bodyId) {
        return mutate((draft) => {
            const body = typeof bodyId === "string" ? catalog.bodies?.[bodyId] : null;
            if (!isObject(body)) return { ok: false, reason: "unknown_body", detail: bodyId ?? null };
            if (body.platform !== draft.platformId) {
                return { ok: false, reason: "incompatible_platform", detail: draft.platformId ?? null };
            }
            if (draft.bodyId === bodyId) return { ok: true, unchanged: true };
            draft.bodyId = bodyId;
            return { ok: true };
        });
    }

    function setCaliber(caliberId) {
        return mutate((draft) => {
            const caliber = typeof caliberId === "string" ? catalog.calibers?.[caliberId] : null;
            if (!isObject(caliber)) return { ok: false, reason: "unknown_caliber", detail: caliberId ?? null };
            const body = draft.bodyId ? catalog.bodies?.[draft.bodyId] : null;
            if (!body || !Array.isArray(body.calibers) || !body.calibers.includes(caliberId)) {
                return { ok: false, reason: "incompatible_caliber", detail: draft.bodyId ?? null };
            }
            if (draft.caliberId === caliberId) return { ok: true, unchanged: true };
            draft.mods = isObject(draft.mods) ? draft.mods : {};
            for (const modId of Object.keys(draft.mods)) {
                const mod = catalog.mods?.[modId];
                if (mod?.caliberId && mod.caliberId !== caliberId) delete draft.mods[modId];
            }
            draft.caliberId = caliberId;
            return { ok: true };
        });
    }

    function toggleMod(modId) {
        return mutate((draft) => {
            const modsCatalog = isObject(catalog.mods) ? catalog.mods : {};
            if (typeof modId !== "string" || !Object.hasOwn(modsCatalog, modId)) {
                return { ok: false, reason: "unknown_mod", detail: modId ?? null };
            }
            draft.mods = isObject(draft.mods) ? draft.mods : {};
            if (draft.mods[modId]) {
                delete draft.mods[modId];
                return { ok: true, installed: false };
            }
            const availability = modAvailability(catalog, draft, modId);
            if (!availability.ok) {
                return {
                    ...availability,
                    ok: false,
                    reasonText: REASON_LABELS[availability.reason] ?? availability.reason,
                };
            }
            draft.mods[modId] = true;
            return { ok: true, installed: true };
        });
    }

    function setMagazine(slot, magId) {
        return mutate((draft) => {
            const index = Number(slot);
            const slots = getBodySlots(catalog, draft.bodyId);
            if (!Number.isInteger(index) || index < 1 || index > slots.magazine) {
                return { ok: false, reason: "slot_unavailable", detail: "magazine" };
            }
            draft.magazines = isObject(draft.magazines) ? draft.magazines : {};
            if (magId === null || magId === undefined || magId === "") {
                if (Object.hasOwn(draft.magazines, index)) {
                    delete draft.magazines[index];
                    delete draft.magazines[String(index)];
                    return { ok: true, removed: true };
                }
                return { ok: true, unchanged: true };
            }
            const mag = typeof magId === "string" ? catalog.magazines?.[magId] : null;
            if (!isObject(mag)) return { ok: false, reason: "unknown_magazine", detail: magId ?? null };
            if ((mag.caliberId ?? "") !== (draft.caliberId ?? "")) {
                return { ok: false, reason: "incompatible_caliber", detail: mag.caliberId ?? null };
            }
            const previous = draft.magazines[index] ?? draft.magazines[String(index)] ?? null;
            delete draft.magazines[String(index)];
            const capacity = Math.max(0, Math.floor(Number(mag.capacity) || 0));
            let ammoType = isKnownAmmoType(draft.previewAmmoType) ? draft.previewAmmoType : null;
            let ammo = ammoType ? capacity : 0;
            if (previous) {
                const previousAmmo = Number(previous.ammo);
                ammo = Number.isFinite(previousAmmo) ? Math.min(capacity, Math.max(0, Math.floor(previousAmmo))) : capacity;
                if (isKnownAmmoType(previous.ammoType)) ammoType = previous.ammoType;
                if (!ammoType) ammo = 0;
            }
            if (ammo === 0) ammoType = null;
            draft.magazines[index] = { magId, ammoType, ammo };
            return { ok: true };
        });
    }

    function setAmmo(slot, ammo, ammoType) {
        return mutate((draft) => {
            const index = Number(slot);
            const slots = getBodySlots(catalog, draft.bodyId);
            if (!Number.isInteger(index) || index < 1 || index > slots.magazine) {
                return { ok: false, reason: "slot_unavailable", detail: "magazine" };
            }
            const entry = draft.magazines?.[index] ?? draft.magazines?.[String(index)] ?? null;
            if (!entry) return { ok: false, reason: "no_magazine", detail: index };
            const mag = catalog.magazines?.[entry.magId];
            const capacity = Math.max(0, Math.floor(Number(mag?.capacity) || 0));
            if (ammoType !== undefined) {
                if (ammoType === null || ammoType === "") {
                    entry.ammoType = null;
                    entry.ammo = 0;
                    return { ok: true };
                }
                if (!isKnownAmmoType(ammoType)) return { ok: false, reason: "unknown_ammo_type", detail: ammoType ?? null };
                entry.ammoType = ammoType;
            }
            if (ammo !== undefined && ammo !== null) {
                const rounds = Number(ammo);
                if (!Number.isFinite(rounds)) return { ok: false, reason: "invalid_ammo", detail: ammo ?? null };
                const clamped = Math.min(capacity, Math.max(0, Math.floor(rounds)));
                if (clamped > 0 && !isKnownAmmoType(entry.ammoType)) {
                    if (isKnownAmmoType(draft.previewAmmoType)) entry.ammoType = draft.previewAmmoType;
                    else return { ok: false, reason: "unknown_ammo_type", detail: null };
                }
                entry.ammo = clamped;
            }
            if (!(entry.ammo > 0)) {
                entry.ammo = 0;
                entry.ammoType = null;
            }
            return { ok: true };
        });
    }

    function setAmmoType(slot, ammoType) {
        return setAmmo(slot, undefined, ammoType);
    }

    function setBattery(slot, batteryId, charge) {
        return mutate((draft) => {
            const index = Number(slot);
            const slots = getBodySlots(catalog, draft.bodyId);
            if (!Number.isInteger(index) || index < 1 || index > slots.battery) {
                return { ok: false, reason: "slot_unavailable", detail: "battery" };
            }
            draft.batteries = isObject(draft.batteries) ? draft.batteries : {};
            if (batteryId === null || batteryId === undefined || batteryId === "") {
                if (Object.hasOwn(draft.batteries, index)) {
                    delete draft.batteries[index];
                    delete draft.batteries[String(index)];
                    return { ok: true, removed: true };
                }
                return { ok: true, unchanged: true };
            }
            const battery = typeof batteryId === "string" ? catalog.batteries?.[batteryId] : null;
            if (!isObject(battery)) return { ok: false, reason: "unknown_battery", detail: batteryId ?? null };
            const previous = draft.batteries[index] ?? draft.batteries[String(index)] ?? null;
            delete draft.batteries[String(index)];
            const capacity = Math.max(0, Math.floor(Number(battery.capacity) || 0));
            let nextCharge;
            if (charge !== undefined && charge !== null) {
                const value = Number(charge);
                if (!Number.isFinite(value)) return { ok: false, reason: "invalid_charge", detail: charge ?? null };
                nextCharge = Math.floor(value);
            } else if (previous && previous.batteryId === batteryId && Number.isFinite(Number(previous.charge))) {
                nextCharge = Math.floor(Number(previous.charge));
            } else {
                nextCharge = capacity;
            }
            draft.batteries[index] = { batteryId, charge: nextCharge };
            return { ok: true };
        });
    }

    function setBatteryCharge(slot, charge) {
        return mutate((draft) => {
            const index = Number(slot);
            const entry = draft.batteries?.[index] ?? draft.batteries?.[String(index)] ?? null;
            if (!Number.isInteger(index) || index < 1 || !entry) {
                return { ok: false, reason: "no_battery", detail: Number.isInteger(index) ? index : null };
            }
            const value = Number(charge);
            if (!Number.isFinite(value)) return { ok: false, reason: "invalid_charge", detail: charge ?? null };
            entry.charge = Math.floor(value);
            return { ok: true };
        });
    }

    function setFireMode(mode) {
        return mutate((draft) => {
            if (!isFireModeSupported(catalog, draft.bodyId, mode)) {
                return { ok: false, reason: "unsupported_fire_mode", detail: mode ?? null };
            }
            if (draft.fireMode === mode) return { ok: true, unchanged: true };
            draft.fireMode = mode;
            return { ok: true };
        });
    }

    function setPreviewAmmo(ammoType) {
        return mutate((draft) => {
            if (!isKnownAmmoType(ammoType)) {
                return { ok: false, reason: "unknown_ammo_type", detail: ammoType ?? null };
            }
            if (draft.previewAmmoType === ammoType) return { ok: true, unchanged: true };
            draft.previewAmmoType = ammoType;
            return { ok: true };
        });
    }

    function reset() {
        if (!catalogReady) return { ok: false, reason: "catalog_not_ready" };
        currentInput = {};
        recompute({ resetDeltas: false, persist: true, notify: true });
        return { ok: true, build: state.build, warnings: state.warnings };
    }

    function setEditingEntity(info = null) {
        editingInput = normalizeEditingInput(info);
        recompute({ persist: false, notify: true });
        return getState().editing;
    }

    /* ---------- initial state ---------- */

    recompute({ resetDeltas: true, persist: false, notify: false });

    return {
        getState,
        subscribe,
        setCatalog,
        refresh,
        setAvailablePacks,
        setExtraPackData,
        applyPacksCatalog,
        finishRestore,
        setExtraPacks,
        getSelectedExtraPacks: () => selectedExtraPacks.slice(),
        setPlatform,
        setBody,
        setCaliber,
        toggleMod,
        setMagazine,
        setAmmo,
        setAmmoType,
        setBattery,
        setBatteryCharge,
        setFireMode,
        setPreviewAmmo,
        reset,
        setEditingEntity,
        storage: persistence,
    };
}
