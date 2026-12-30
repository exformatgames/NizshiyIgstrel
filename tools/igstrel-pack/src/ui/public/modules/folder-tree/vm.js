/**
 * Pure ViewModel for virtual folder tree, drag-and-drop state and folder dialog
 * state (Step 4). Zero DOM dependencies.
 */

export function folderParentOf(folderPath) {
    const clean = String(folderPath ?? "");
    const idx = clean.lastIndexOf("/");
    return idx === -1 ? "" : clean.slice(0, idx);
}

export function folderNameOf(folderPath) {
    const clean = String(folderPath ?? "");
    const idx = clean.lastIndexOf("/");
    return idx === -1 ? clean : clean.slice(idx + 1);
}

/**
 * Returns true when `path` is equal to `ancestor` or nested inside it.
 */
export function isFolderSameOrInside(path, ancestor) {
    const p = String(path ?? "");
    const a = String(ancestor ?? "");
    if (!a) return true;
    return p === a || p.startsWith(`${a}/`);
}

/**
 * Checks whether moving `fromPath` under `targetParent` is allowed.
 * Forbids moving a folder into itself or any of its descendants.
 */
export function canMoveFolder(fromPath, targetParent) {
    const from = String(fromPath ?? "").trim();
    const to = String(targetParent ?? "").trim();
    if (!from) return { ok: false, error: "Не указана перемещаемая папка." };
    if (isFolderSameOrInside(to, from)) {
        return { ok: false, error: "Нельзя переместить папку в себя или в своего потомка." };
    }
    if (folderParentOf(from) === to) {
        return { ok: false, error: "Папка уже находится в этом каталоге." };
    }
    return { ok: true, error: null };
}

/**
 * Moves `fromPath` (with all descendants) under `targetParent` and remaps
 * matching `item.folder` values without mutating inputs.
 */
export function moveFolderInTree(folders, items, fromPath, targetParent) {
    const check = canMoveFolder(fromPath, targetParent);
    if (!check.ok) return { ok: false, error: check.error, folders, items };

    const from = String(fromPath).trim();
    const to = String(targetParent ?? "").trim();
    const name = folderNameOf(from);
    const nextRoot = to ? `${to}/${name}` : name;

    if (folders.includes(nextRoot)) {
        return { ok: false, error: `Папка «${nextRoot}» уже существует.`, folders, items };
    }

    const remap = (path) => {
        if (path === from) return nextRoot;
        if (path.startsWith(`${from}/`)) return `${nextRoot}${path.slice(from.length)}`;
        return path;
    };

    return {
        ok: true,
        error: null,
        newPath: nextRoot,
        folders: folders.map(remap),
        items: items.map((item) => (
            typeof item?.folder === "string" && isFolderSameOrInside(item.folder, from)
                ? { ...item, folder: remap(item.folder) }
                : item
        )),
    };
}

/**
 * Renames `oldPath` (and descendants) and remaps `item.folder` without mutating inputs.
 */
export function renameFolderInTree(folders, items, oldPath, newName) {
    const trimmed = String(newName ?? "").trim();
    if (!trimmed || trimmed.includes("/") || trimmed.includes("\\")) {
        return { ok: false, error: "Недопустимое имя папки.", folders, items };
    }
    const parent = folderParentOf(oldPath);
    const nextRoot = parent ? `${parent}/${trimmed}` : trimmed;
    if (nextRoot === oldPath) {
        return { ok: true, error: null, newPath: oldPath, folders: folders.slice(), items: items.slice() };
    }
    if (folders.includes(nextRoot)) {
        return { ok: false, error: `Папка «${nextRoot}» уже существует.`, folders, items };
    }
    const remap = (path) => {
        if (path === oldPath) return nextRoot;
        if (path.startsWith(`${oldPath}/`)) return `${nextRoot}${path.slice(oldPath.length)}`;
        return path;
    };
    return {
        ok: true,
        error: null,
        newPath: nextRoot,
        folders: folders.map(remap),
        items: items.map((item) => (
            typeof item?.folder === "string" && isFolderSameOrInside(item.folder, oldPath)
                ? { ...item, folder: remap(item.folder) }
                : item
        )),
    };
}

/**
 * Creates a VM owning virtual-folder drag state and dialog state.
 */
export function createFolderTreeVM(initial = {}) {
    let draggedItemIndex = -1;
    let dialogState = null;
    const collapsed = new Set(Array.isArray(initial.collapsed) ? initial.collapsed : []);

    function startDrag(index) {
        draggedItemIndex = Number.isInteger(index) && index >= 0 ? index : -1;
        return draggedItemIndex;
    }

    function endDrag() {
        const previous = draggedItemIndex;
        draggedItemIndex = -1;
        return previous;
    }

    function openDialog(options) {
        dialogState = options ? { ...options } : null;
        return dialogState;
    }

    function closeDialog() {
        dialogState = null;
        return null;
    }

    function validate() {
        return { valid: true, errors: [] };
    }

    function getState() {
        return {
            draggedItemIndex,
            dialogState: dialogState ? { ...dialogState } : null,
            collapsed: [...collapsed],
        };
    }

    return {
        getState,
        getDraggedItemIndex: () => draggedItemIndex,
        startDrag,
        endDrag,
        getDialogState: () => dialogState,
        openDialog,
        closeDialog,
        isCollapsed: (path) => collapsed.has(path),
        setCollapsed: (path, flag) => {
            if (flag) collapsed.add(path);
            else collapsed.delete(path);
        },
        canMoveFolder,
        validate,
    };
}
