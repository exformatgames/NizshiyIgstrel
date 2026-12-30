import assert from "node:assert/strict";
import { test } from "node:test";
import {
    createIconPickerVM,
    detectIconMode,
    findSharedIconUsers,
    suggestUniqueIconName,
} from "../src/ui/public/modules/icon-picker/vm.js";

test("detectIconMode recognizes placeholder, reuse, library, file and path", () => {
    assert.equal(detectIconMode(undefined), "placeholder");
    assert.equal(detectIconMode(null), "placeholder");
    assert.equal(detectIconMode({ reuse: "IgstrelMod" }), "reuse");
    assert.equal(detectIconMode({ library: "coil.png" }), "library");
    assert.equal(detectIconMode({ file: "icons/a.png" }), "file");
    assert.equal(detectIconMode({ path: "custom/a.png" }), "path");
    assert.equal(detectIconMode("LegacyIcon"), "reuse");
});

test("findSharedIconUsers ignores current item and reports other consumers", () => {
    const items = [
        { key: "A", label: "Мод А", iconName: "Shared" },
        { key: "B", label: "Мод Б", iconName: "Shared" },
        { key: "C", label: "Мод В", iconName: "Unique" },
    ];
    assert.deepEqual(findSharedIconUsers(items, "Shared", "A"), ["Мод Б"]);
    assert.deepEqual(findSharedIconUsers(items, "Unique", "C"), []);
});

test("suggestUniqueIconName appends incrementing suffixes when name is taken", () => {
    assert.equal(suggestUniqueIconName("IgstrelMod", ["Other"]), "IgstrelMod");
    assert.equal(suggestUniqueIconName("IgstrelMod", ["IgstrelMod", "IgstrelMod_2"]), "IgstrelMod_3");
});

test("icon picker VM switches modes, computes preview URL and validates empty value", () => {
    const vm = createIconPickerVM({ reuse: "Shared" }, {
        currentKey: "A",
        items: [
            { key: "A", label: "Мод А", iconName: "Shared" },
            { key: "B", label: "Мод Б", iconName: "Shared" },
        ],
        libraryOptions: ["lib_1.png"],
        fileOptions: ["icons/a.png"],
        previewUrlFor: (icon) => (icon?.reuse ? `/api/base-icon/${icon.reuse}` : null),
    });

    const initial = vm.getState();
    assert.equal(initial.mode, "reuse");
    assert.equal(initial.previewUrl, "/api/base-icon/Shared");
    assert.deepEqual(initial.sharedUsers, ["Мод Б"]);

    vm.setMode("library");
    assert.deepEqual(vm.getState().icon, { library: "lib_1.png" });
    assert.deepEqual(vm.getState().sharedUsers, []);

    vm.setValue("");
    assert.equal(vm.validate().valid, false);

    vm.setMode("placeholder");
    assert.equal(vm.getState().icon, undefined);
    assert.equal(vm.validate().valid, true);
});
