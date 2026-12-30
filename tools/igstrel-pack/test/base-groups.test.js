import assert from "node:assert/strict";
import { test } from "node:test";
import { BASE_GROUPS, findGroupById, findGroupByKind } from "../src/ui/public/base/groups/index.js";
import { filterTranslationRows } from "../src/ui/public/base/groups/translations.js";

test("BASE_GROUPS registry has unique ids, non-empty kinds and maps every kind cleanly", () => {
    const ids = new Set();
    const kinds = new Set();
    assert.equal(BASE_GROUPS.length, 12);

    for (const group of BASE_GROUPS) {
        assert.equal(typeof group.id, "string");
        assert.equal(typeof group.title, "string");
        assert.ok(Array.isArray(group.kinds) && group.kinds.length > 0);
        assert.equal(ids.has(group.id), false, `duplicate group id: ${group.id}`);
        ids.add(group.id);

        for (const kind of group.kinds) {
            assert.equal(kinds.has(kind), false, `duplicate kind: ${kind}`);
            kinds.add(kind);
            assert.equal(findGroupByKind(kind)?.id, group.id);
        }
        assert.equal(findGroupById(group.id), group);
        assert.equal(typeof group.render, "function", `group missing render(): ${group.id}`);
    }

    assert.equal(findGroupByKind("unknown"), null);
});

test("filterTranslationRows matches by key/RU/EN and picks the right translation table", () => {
    const translations = {
        igUi: {
            ru: { UI_Foo: "Альфа", UI_Bar: "Бета" },
            en: { UI_Foo: "Alpha", UI_Bar: "Beta" },
        },
        itemName: {
            ru: { Item_Rifle: "Винтовка", UI_Foo: "Дубль" },
            en: { Item_Rifle: "Rifle", UI_Foo: "Dup" },
        },
    };

    const all = filterTranslationRows(translations, "");
    assert.deepEqual(all.map((r) => [r.key, r.table]), [
        ["UI_Foo", "igUi"],
        ["UI_Bar", "igUi"],
        ["Item_Rifle", "itemName"],
    ]);

    assert.deepEqual(filterTranslationRows(translations, "винтов").map((r) => r.key), ["Item_Rifle"]);
    assert.deepEqual(filterTranslationRows(translations, "beta").map((r) => r.key), ["UI_Bar"]);
    assert.deepEqual(filterTranslationRows(translations, "ui_foo").map((r) => r.ru), ["Альфа"]);
});
