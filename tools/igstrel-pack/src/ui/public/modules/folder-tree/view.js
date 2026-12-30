/**
 * Thin View controller for folder-tree drag-and-drop highlighting and dialog
 * state (Step 4). Owns `dropHighlightEl` so `app.js` no longer holds global
 * drag/dialog variables.
 */

import { createFolderTreeVM } from "./vm.js";

export function createFolderTreeView(vm = createFolderTreeVM()) {
    let dropHighlightEl = null;

    function clearDropHighlight() {
        if (dropHighlightEl) {
            dropHighlightEl.classList.remove("drag-over");
        }
        dropHighlightEl = null;
    }

    function setDropHighlight(element) {
        if (dropHighlightEl === element) return;
        clearDropHighlight();
        dropHighlightEl = element;
        dropHighlightEl?.classList.add("drag-over");
    }

    function clearHighlightIf(element) {
        if (dropHighlightEl === element) {
            clearDropHighlight();
        }
    }

    function clearDrag(onDragUiChange) {
        vm.endDrag();
        clearDropHighlight();
        if (typeof onDragUiChange === "function") onDragUiChange(false);
    }

    return {
        vm,
        getDraggedItemIndex: () => vm.getDraggedItemIndex(),
        startDrag: (index) => vm.startDrag(index),
        endDrag: () => vm.endDrag(),
        getDialogState: () => vm.getDialogState(),
        openDialog: (options) => vm.openDialog(options),
        closeDialog: () => vm.closeDialog(),
        clearDropHighlight,
        setDropHighlight,
        clearHighlightIf,
        clearDrag,
        destroy: () => {
            clearDropHighlight();
            vm.endDrag();
            vm.closeDialog();
        },
    };
}
