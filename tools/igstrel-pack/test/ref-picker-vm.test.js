import assert from "node:assert/strict";
import { test } from "node:test";
import { createRefPickerVM } from "../src/ui/public/modules/ref-picker/vm.js";

test("ref picker VM filters choices by value/label and excludes selected items", () => {
    const vm = createRefPickerVM({
        selected: ["RifleA"],
        choices: [
            { value: "RifleA", label: "Винтовка А" },
            { value: "RifleB", label: "Винтовка Б" },
            { value: "Pistol9", label: "Пистолет 9мм" },
        ],
    });

    assert.deepEqual(vm.getState().available.map((c) => c.value), ["RifleB", "Pistol9"]);

    vm.setQuery("пист");
    assert.deepEqual(vm.getState().available.map((c) => c.value), ["Pistol9"]);

    vm.setQuery("");
    assert.equal(vm.add("RifleB").ok, true);
    assert.deepEqual(vm.getState().selected, ["RifleA", "RifleB"]);
    assert.deepEqual(vm.getState().available.map((c) => c.value), ["Pistol9"]);

    // Duplicate rejected.
    assert.equal(vm.add("RifleA").ok, false);

    // Removing returns the choice back to available list.
    assert.equal(vm.remove("RifleA").ok, true);
    assert.deepEqual(vm.getState().available.map((c) => c.value), ["RifleA", "Pistol9"]);
});

test("ref picker VM validates required and unknown references", () => {
    const vm = createRefPickerVM(
        { selected: ["Unknown"], choices: [{ value: "RifleA", label: "Rifle A" }] },
        { required: true },
    );
    assert.equal(vm.validate().valid, false);
    assert.equal(vm.removeAt(0).ok, true);
    assert.equal(vm.validate().valid, false);
    assert.equal(vm.add("RifleA").ok, true);
    assert.equal(vm.validate().valid, true);
});
