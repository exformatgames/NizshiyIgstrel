import assert from "node:assert/strict";
import { test } from "node:test";
import {
    canMoveFolder,
    createFolderTreeVM,
    moveFolderInTree,
    renameFolderInTree,
} from "../src/ui/public/modules/folder-tree/vm.js";

test("canMoveFolder rejects moving a folder into itself or a descendant", () => {
    assert.equal(canMoveFolder("mods", "mods").ok, false);
    assert.equal(canMoveFolder("mods", "mods/bodies").ok, false);
    assert.equal(canMoveFolder("mods/bodies", "mods").ok, false);
    assert.equal(canMoveFolder("mods/bodies", "archive").ok, true);
    assert.equal(canMoveFolder("mods/bodies", "").ok, true);
});

test("moveFolderInTree relocates descendants and remaps item.folder immutably", () => {
    const folders = ["mods", "mods/bodies", "mods/bodies/rifle", "archive"];
    const items = [
        { id: "A", folder: "mods/bodies" },
        { id: "B", folder: "mods/bodies/rifle" },
        { id: "C", folder: "mods" },
    ];

    const moved = moveFolderInTree(folders, items, "mods/bodies", "archive");
    assert.equal(moved.ok, true);
    assert.equal(moved.newPath, "archive/bodies");
    assert.deepEqual(moved.folders, ["mods", "archive/bodies", "archive/bodies/rifle", "archive"]);
    assert.deepEqual(moved.items.map((i) => i.folder), ["archive/bodies", "archive/bodies/rifle", "mods"]);
    // Original arrays stay untouched.
    assert.equal(items[0].folder, "mods/bodies");

    // Moving into descendant is blocked.
    const blocked = moveFolderInTree(folders, items, "mods", "mods/bodies");
    assert.equal(blocked.ok, false);
});

test("renameFolderInTree updates folder, descendants and items", () => {
    const folders = ["mods", "mods/old", "mods/old/sub"];
    const items = [{ id: "A", folder: "mods/old/sub" }];

    const renamed = renameFolderInTree(folders, items, "mods/old", "new");
    assert.equal(renamed.ok, true);
    assert.deepEqual(renamed.folders, ["mods", "mods/new", "mods/new/sub"]);
    assert.equal(renamed.items[0].folder, "mods/new/sub");

    assert.equal(renameFolderInTree(folders, items, "mods/old", "a/b").ok, false);
});

test("folder tree VM tracks drag index and dialog state", () => {
    const vm = createFolderTreeVM();
    assert.equal(vm.getDraggedItemIndex(), -1);
    assert.equal(vm.getDialogState(), null);

    vm.startDrag(3);
    assert.equal(vm.getDraggedItemIndex(), 3);
    vm.endDrag();
    assert.equal(vm.getDraggedItemIndex(), -1);

    vm.openDialog({ mode: "rename", folder: "mods" });
    assert.deepEqual(vm.getDialogState(), { mode: "rename", folder: "mods" });
    vm.closeDialog();
    assert.equal(vm.getDialogState(), null);
});
