import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslationsVM } from "../src/ui/public/modules/translations/vm.js";

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

test("late auto-translate response never overwrites or suggests over manual input", async () => {
    const req = deferred();
    const vm = createTranslationsVM({ ru: "Винтовка", en: "" }, {
        translateFn: () => req.promise,
    });

    const pending = vm.requestTranslation("en", { force: false });
    // User types manually into EN while the request is still in flight.
    vm.setValue("en", "My Custom Rifle", { manual: true });

    req.resolve("Auto Rifle");
    const result = await pending;

    assert.equal(result.ok, false);
    assert.equal(result.stale, true);
    assert.equal(vm.getState().values.en, "My Custom Rifle");
    assert.equal(vm.getState().suggestions.en, null);
});

test("newer translation request wins over older slower response", async () => {
    const first = deferred();
    const second = deferred();
    let call = 0;
    const vm = createTranslationsVM({ ru: "Первая", en: "" }, {
        translateFn: () => (++call === 1 ? first.promise : second.promise),
    });

    const p1 = vm.requestTranslation("en", { force: false });
    vm.setValue("ru", "Вторая", { manual: true });
    const p2 = vm.requestTranslation("en", { force: false });

    second.resolve("Second");
    first.resolve("First");

    const r2 = await p2;
    const r1 = await p1;

    assert.equal(r2.ok, true);
    assert.equal(r1.stale, true);
    assert.equal(vm.getState().suggestions.en.text, "Second");
});

test("applySuggestion fills target and dismiss suppresses repeated auto requests for same source", async () => {
    let calls = 0;
    const vm = createTranslationsVM({ ru: "Магазин", en: "" }, {
        translateFn: async () => {
            calls += 1;
            return "Magazine";
        },
    });

    const r1 = await vm.requestTranslation("en", { force: false });
    assert.equal(r1.ok, true);
    assert.equal(r1.suggestion.mode, "insert");

    vm.dismiss("en");
    const suppressed = await vm.requestTranslation("en", { force: false });
    assert.equal(suppressed.ignored, true);
    assert.equal(calls, 1);

    // Explicit force request still works and offers apply.
    const forced = await vm.requestTranslation("en", { force: true });
    assert.equal(forced.ok, true);
    assert.equal(calls, 2);

    const applied = vm.applySuggestion("en");
    assert.equal(applied.ok, true);
    assert.equal(vm.getState().values.en, "Magazine");
    assert.equal(vm.getState().suggestions.en, null);
});

test("auto-translate swallows provider errors silently while force surfaces them", async () => {
    const vm = createTranslationsVM({ ru: "Калибр", en: "" }, {
        translateFn: async () => { throw new Error("rate limit"); },
    });

    const autoRes = await vm.requestTranslation("en", { force: false });
    assert.equal(autoRes.ok, false);
    assert.equal(vm.getState().errors.en, null);

    const forceRes = await vm.requestTranslation("en", { force: true });
    assert.equal(forceRes.ok, false);
    assert.equal(vm.getState().errors.en, "rate limit");
});
