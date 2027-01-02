import assert from "node:assert/strict";
import { test } from "node:test";
import {
    formatAmmoEffect,
    formatDelta,
    formatMultiplier,
    formatNumber,
    formatPercent,
    formatPrice,
    formatSigned,
    formatSummary,
    groupModsBySlot,
    mountWeaponBuilder,
    SLOT_LABELS,
} from "../src/ui/public/modules/weapon-builder/view.js";
import { createWeaponBuilderVM } from "../src/ui/public/modules/weapon-builder/vm.js";
import { loadBaseState } from "../src/base/state.js";
import { readRifleKitFixture, repoRoot } from "./helpers.js";

let cachedBase = null;
function baseState() {
    if (!cachedBase) cachedBase = loadBaseState(repoRoot);
    return cachedBase;
}

function createMockStorage() {
    const map = new Map();
    return {
        map,
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
        removeItem(key) {
            map.delete(key);
        },
    };
}

/* ------------------------------ tiny fake DOM ------------------------------ */

class FakeClassList {
    constructor() {
        this.set = new Set();
    }
    add(...names) {
        for (const name of names) if (name) this.set.add(name);
    }
    remove(...names) {
        for (const name of names) this.set.delete(name);
    }
    toggle(name, force) {
        const next = force === undefined ? !this.set.has(name) : Boolean(force);
        if (next) this.set.add(name);
        else this.set.delete(name);
        return next;
    }
    contains(name) {
        return this.set.has(name);
    }
    toString() {
        return [...this.set].join(" ");
    }
}

class FakeElement {
    constructor(tagName, ownerDocument) {
        this.tagName = String(tagName).toUpperCase();
        this.ownerDocument = ownerDocument;
        this.children = [];
        this.parent = null;
        this.attributes = new Map();
        this.dataset = {};
        this.classList = new FakeClassList();
        this.listeners = new Map();
        this._text = "";
        this.value = "";
        this.checked = false;
        this.disabled = false;
        this.open = false;
        this.hidden = false;
        this.scrollTop = 0;
        this.scrollLeft = 0;
        this.selectionStart = 0;
        this.selectionEnd = 0;
    }

    get className() {
        return this.classList.toString();
    }
    set className(value) {
        this.classList = new FakeClassList();
        for (const part of String(value).split(/\s+/)) if (part) this.classList.add(part);
    }

    get textContent() {
        if (this.children.length === 0) return this._text;
        return this.children.map((child) => child.textContent ?? "").join("");
    }
    set textContent(value) {
        this.children = [];
        this._text = String(value ?? "");
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
        if (name === "open") this.open = true;
        if (name === "class") this.className = value;
    }
    getAttribute(name) {
        return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    removeAttribute(name) {
        this.attributes.delete(name);
    }

    append(...nodes) {
        for (const node of nodes) {
            if (node === null || node === undefined) continue;
            if (typeof node === "string") {
                this.children.push({ textContent: node });
            } else {
                node.parent = this;
                this.children.push(node);
            }
        }
    }
    replaceChildren(...nodes) {
        this.children = [];
        this._text = "";
        this.append(...nodes);
    }

    addEventListener(type, listener) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(listener);
    }
    dispatch(type, extra = {}) {
        const event = { type, target: this, preventDefault() {}, ...extra };
        for (const listener of this.listeners.get(type) ?? []) listener(event);
    }
    click() {
        this.dispatch("click");
    }

    contains(node) {
        if (node === this) return true;
        return this.children.some((child) => typeof child.contains === "function" && child.contains(node));
    }

    walk(visit) {
        for (const child of this.children) {
            if (!child.tagName) continue;
            visit(child);
            child.walk(visit);
        }
    }

    querySelectorAll(selector) {
        const matches = [];
        this.walk((el) => {
            if (selector === "details" && el.tagName === "DETAILS") matches.push(el);
        });
        return matches;
    }

    querySelector(selector) {
        const keyMatch = /^\[data-(key|field-key)="(.+)"\]$/.exec(selector);
        if (keyMatch) {
            const attr = keyMatch[1] === "key" ? "key" : "fieldKey";
            const controls = [];
            let first = null;
            this.walk((el) => {
                if (el.dataset?.[attr] !== keyMatch[2]) return;
                if (!first) first = el;
                if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(el.tagName)) controls.push(el);
            });
            // Prefer the native control over its `createField` label wrapper.
            return controls[0] ?? first;
        }
        if (selector === "summary") {
            let found = null;
            this.walk((el) => {
                if (!found && el.tagName === "SUMMARY") found = el;
            });
            return found;
        }
        if (selector.startsWith(".")) {
            const className = selector.slice(1);
            let found = null;
            this.walk((el) => {
                if (!found && el.classList?.contains(className)) found = el;
            });
            return found;
        }
        return null;
    }

    focus() {
        if (this.ownerDocument) this.ownerDocument.activeElement = this;
    }
    setSelectionRange(start, end) {
        this.selectionStart = start;
        this.selectionEnd = end;
    }
}

function createFakeDocument() {
    const doc = {
        activeElement: null,
        createElement(tag) {
            return new FakeElement(tag, doc);
        },
        createTextNode(text) {
            return { textContent: String(text) };
        },
    };
    return doc;
}

function withFakeDocument(t, fn) {
    const previous = globalThis.document;
    const doc = createFakeDocument();
    globalThis.document = doc;
    try {
        return fn(doc);
    } finally {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    }
}

function findKey(host, key) {
    return host.querySelector(`[data-key="${key}"]`);
}

function findModRow(host, modId) {
    let found = null;
    host.walk((el) => {
        if (!found && el.tagName === "LABEL" && el.dataset?.modId === modId) found = el;
    });
    return found;
}

function setValue(el, value) {
    el.value = String(value);
    el.dispatch("change");
}

function findAll(host, predicate) {
    const matches = [];
    host.walk((el) => {
        if (predicate(el)) matches.push(el);
    });
    return matches;
}

function findSection(host, sectionKey) {
    return findAll(host, (el) => el.tagName === "DETAILS" && el.dataset?.section === sectionKey)[0] ?? null;
}

function findRowsByClass(host, className) {
    return findAll(host, (el) => el.classList?.contains(className) && el.classList?.contains("wb-row"));
}

function findRow(host, label, textPattern = null) {
    return findAll(host, (el) => el.classList?.contains("wb-row")
        && el.children[0]?.textContent === label
        && (!textPattern || textPattern.test(el.textContent)))[0] ?? null;
}

/* ------------------------------ formatting helpers ------------------------------ */

test("formatNumber / formatPrice / formatSigned / formatDelta format compactly", () => {
    assert.equal(formatNumber(0.7), "0.7");
    assert.equal(formatNumber(1.2300000001), "1.23");
    assert.equal(formatNumber(2.3), "2.3");
    assert.equal(formatNumber(33.0000001, 0), "33");
    assert.equal(formatNumber(1 / 3), "0.333");
    assert.equal(formatNumber(NaN), "—");
    assert.equal(formatNumber(undefined), "—");
    assert.equal(formatPrice(420), "420 ₽");
    assert.equal(formatPrice(419.999), "420 ₽");
    assert.equal(formatPrice(null), "—");
    assert.equal(formatSigned(5), "+5");
    assert.equal(formatSigned(-1.5), "-1.5");
    assert.equal(formatSigned(0), "0");
    assert.equal(formatDelta({ from: 0.7, to: 0.84, delta: 0.14 }), "0.7 → 0.84 (+0.14)");
    assert.equal(formatDelta({ from: 90, to: 110, delta: 20 }), "90 → 110 (+20)");
    assert.equal(formatDelta(null), "");
    assert.equal(formatPercent(25), "25%");
    assert.equal(formatPercent(4.5), "4.5%");
    assert.equal(formatPercent(null), "—");
    assert.equal(formatMultiplier(4), "×4");
    assert.equal(formatAmmoEffect("damagePercent", 10), "10%");
    assert.equal(formatAmmoEffect("armorDamageScale", 0.75), "×0.75");
    assert.equal(formatAmmoEffect("alwaysKnockdown", true), "да");
    assert.equal(formatAmmoEffect("explosionSound", ""), "—");
    assert.equal(formatAmmoEffect("explosionSound", "boom"), "boom");
    assert.equal(formatAmmoEffect("pierceTargets", 2), "2");
});

test("formatSummary covers ready, dirty, warnings and empty states", () => {
    assert.equal(formatSummary(null), "нет данных");
    assert.equal(formatSummary({ ready: false, stats: null }), "нет данных");

    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());
    const summary = formatSummary(vm.getState());
    assert.match(summary, /^0\.7–1\.1 · C 90 · 33 выстр\. · 2\.3 кг · \d+ ₽$/);

    vm.toggleMod("IgstrelModMuzzle");
    const dirtySummary = formatSummary(vm.getState());
    assert.match(dirtySummary, /● изменено$/);

    const withWarning = formatSummary({
        ...vm.getState(),
        warnings: [{ code: "mod_removed" }],
    });
    assert.match(withWarning, /⚠ 1 · ● изменено$/);
});

test("groupModsBySlot groups mods by slot with limits and editing flags", () => {
    const vm = createWeaponBuilderVM({ storage: createMockStorage() });
    vm.setCatalog(baseState());
    vm.setPlatform("rifle");
    vm.setBody("IgstrelBodyRifleDual");
    vm.toggleMod("IgstrelModMuzzle");
    vm.setEditingEntity({ kind: "mod", id: "IgstrelModMuzzle" });
    const state = vm.getState();
    const groups = groupModsBySlot(state.catalogOptions, state.editing);

    assert.deepEqual(groups.map((group) => group.slotType), ["mod", "muzzle", "scope", "stock"]);
    assert.equal(groups[0].label, SLOT_LABELS.mod);
    assert.equal(groups[0].limit, 4);
    assert.equal(groups[0].used, 0);
    const muzzle = groups.find((group) => group.slotType === "muzzle");
    assert.equal(muzzle.used, 1);
    assert.equal(muzzle.limit, 1);
    const muzzleMod = muzzle.mods.find((mod) => mod.id === "IgstrelModMuzzle");
    assert.equal(muzzleMod.installed, true);
    assert.equal(muzzleMod.editing, true);
    const otherMod = groups[0].mods.find((mod) => mod.id === "IgstrelModEmitterAP");
    assert.equal(otherMod.editing, false);

    // Editing a mod that is not installed is not highlighted.
    vm.toggleMod("IgstrelModMuzzle");
    const notInstalled = groupModsBySlot(vm.getState().catalogOptions, vm.getState().editing);
    assert.equal(notInstalled.find((group) => group.slotType === "muzzle").mods[0].editing, false);
});

/* ------------------------------ mounted panel ------------------------------ */

test("mountWeaponBuilder renders header summary, build controls and toggles collapse with persistence", (t) => {
    withFakeDocument(t, (doc) => {
        const storage = createMockStorage();
        const vm = createWeaponBuilderVM({ storage });
        vm.setCatalog(baseState());
        const host = doc.createElement("div");
        const changes = [];
        const view = mountWeaponBuilder(host, vm, { onChange: (state, result) => changes.push({ state, result }) });

        // Empty catalog message.
        const emptyHost = doc.createElement("div");
        const emptyVm = createWeaponBuilderVM({ storage: createMockStorage() });
        const emptyView = mountWeaponBuilder(emptyHost, emptyVm);
        assert.match(emptyHost.textContent, /ждёт данные базы и пака/);
        assert.match(emptyHost.textContent, /Конструктор/);
        emptyView.destroy();
        assert.equal(emptyHost.textContent, "");

        // Ready panel header + build controls.
        assert.match(host.textContent, /Конструктор/);
        assert.match(host.textContent, /0\.7–1\.1 · C 90 · 33 выстр\. · 2\.3 кг/);
        assert.ok(findKey(host, "wb.toggle"));
        assert.ok(findKey(host, "wb.platform"));
        assert.ok(findKey(host, "wb.body"));
        assert.ok(findKey(host, "wb.caliber"));
        assert.ok(findKey(host, "wb.fireMode"));
        assert.ok(findKey(host, "wb.previewAmmo"));
        assert.ok(findKey(host, "wb.mod.IgstrelModEmitterTuned"));
        assert.ok(findKey(host, "wb.mag.1"));
        assert.ok(findKey(host, "wb.reset"));
        assert.match(host.textContent, /Сборка/);
        assert.match(host.textContent, /Моды/);
        assert.match(host.textContent, /Магазины/);

        // Mod without a valid body is disabled and shows the reason text.
        const apCheckbox = findKey(host, "wb.mod.IgstrelModEmitterAP");
        assert.equal(apCheckbox.disabled, true);
        const apRow = findModRow(host, "IgstrelModEmitterAP");
        assert.match(apRow.textContent, /несовместим с корпусом/);

        // Collapse: body disappears, summary remains, state is persisted.
        findKey(host, "wb.toggle").click();
        assert.match(host.textContent, /Конструктор/);
        assert.match(host.textContent, /0\.7–1\.1/);
        assert.doesNotMatch(host.textContent, /Магазины/);
        const savedPanel = JSON.parse(storage.getItem(vm.storage.keys.panel));
        assert.equal(savedPanel.panel.open, false);
        assert.equal(savedPanel.panel.collapsed, true);

        // A new view with the same storage starts collapsed.
        const host2 = doc.createElement("div");
        const view2 = mountWeaponBuilder(host2, vm);
        assert.doesNotMatch(host2.textContent, /Моды/);
        findKey(host2, "wb.toggle").click();
        assert.match(host2.textContent, /Моды/);
        view2.destroy();
        view.destroy();
        assert.equal(host.textContent, "");
        assert.equal(changes.length, 0);
    });
});

test("panel controls call the VM: platform/mod/magazine/battery/ammo/reset and editing highlight", (t) => {
    withFakeDocument(t, (doc) => {
        const storage = createMockStorage();
        const vm = createWeaponBuilderVM({ storage });
        vm.setCatalog(baseState());
        const host = doc.createElement("div");
        const seen = [];
        const view = mountWeaponBuilder(host, vm, { onChange: (state, result) => seen.push({ state, result }) });

        // Switch platform to rifle through the select.
        const platformSelect = findKey(host, "wb.platform");
        setValue(platformSelect, "rifle");
        assert.equal(vm.getState().build.platformId, "rifle");
        assert.equal(vm.getState().build.bodyId, "IgstrelBodyRifleStd");
        assert.equal(seen.length, 1);
        assert.match(host.textContent, /1\.2–1\.9/);
        // RifleStd has a battery slot, so battery controls appear.
        assert.ok(findKey(host, "wb.battery.1"));

        // Install a mod via checkbox; editing highlight updates.
        vm.setEditingEntity({ kind: "mod", id: "IgstrelModMuzzle" });
        const muzzleCheckbox = findKey(host, "wb.mod.IgstrelModMuzzle");
        assert.equal(muzzleCheckbox.checked, false);
        muzzleCheckbox.checked = true;
        muzzleCheckbox.dispatch("change");
        assert.equal(vm.getState().build.mods.IgstrelModMuzzle, true);
        assert.match(host.textContent, /редактируется/);
        const muzzleRow = findModRow(host, "IgstrelModMuzzle");
        assert.equal(muzzleRow.classList.contains("wb-editing"), true);

        // Magazine slot: selecting a magazine fills it; ammo type/count can be edited.
        const magSelect = findKey(host, "wb.mag.1");
        setValue(magSelect, "IgstrelMagRifleA");
        assert.deepEqual(vm.getState().build.magazines[1], { magId: "IgstrelMagRifleA", ammoType: "Simple", ammo: 3 });
        const ammoTypeSelect = findKey(host, "wb.mag.1.ammoType");
        assert.equal(ammoTypeSelect.disabled, false);
        setValue(ammoTypeSelect, "ArmorPiercing");
        assert.equal(vm.getState().build.magazines[1].ammoType, "ArmorPiercing");
        const ammoInput = findKey(host, "wb.mag.1.ammo");
        setValue(ammoInput, "1");
        assert.deepEqual(vm.getState().build.magazines[1], { magId: "IgstrelMagRifleA", ammoType: "ArmorPiercing", ammo: 1 });

        // Battery select + charge.
        const batterySelect = findKey(host, "wb.battery.1");
        setValue(batterySelect, "NizshiyIgstrel.IgstrelBattery45");
        assert.equal(vm.getState().build.batteries[1].charge, 4500);
        const chargeInput = findKey(host, "wb.battery.1.charge");
        setValue(chargeInput, "1000");
        assert.equal(vm.getState().build.batteries[1].charge, 1000);

        // Fire mode + preview ammo selects.
        setValue(findKey(host, "wb.fireMode"), "Single");
        setValue(findKey(host, "wb.previewAmmo"), "Explosive");
        assert.equal(vm.getState().build.previewAmmoType, "Explosive");

        // Reset returns to catalog defaults.
        findKey(host, "wb.reset").click();
        assert.equal(vm.getState().build.platformId, "pistol");
        assert.equal(vm.getState().dirty, false);
        view.destroy();
    });
});

test("extra pack checkboxes and failed operation message", (t) => {
    withFakeDocument(t, (doc) => {
        const storage = createMockStorage();
        const vm = createWeaponBuilderVM({ storage });
        vm.setCatalog(baseState());
        vm.applyPacksCatalog({
            ok: true,
            packs: [{
                id: "IgstrelPackRifleD", name: "Rifle Kit", source: "raw", group: "examples",
                active: false, data: readRifleKitFixture(),
            }],
        });
        const host = doc.createElement("div");
        const view = mountWeaponBuilder(host, vm);
        assert.match(host.textContent, /Другие паки/);
        const packCheckbox = findKey(host, "wb.extraPack.IgstrelPackRifleD");
        assert.ok(packCheckbox);
        assert.equal(packCheckbox.checked, false);
        packCheckbox.checked = true;
        packCheckbox.dispatch("change");
        assert.deepEqual(vm.getSelectedExtraPacks(), ["IgstrelPackRifleD"]);
        assert.ok(vm.getState().catalog.bodies.IgstrelBodyRifleD);
        // The pack body now appears in the body selector of the rifle platform.
        setValue(findKey(host, "wb.platform"), "rifle");
        const bodySelect = findKey(host, "wb.body");
        let hasPackBody = false;
        bodySelect.walk((el) => {
            if (el.tagName === "OPTION" && el.value === "IgstrelBodyRifleD") hasPackBody = true;
        });
        assert.equal(hasPackBody, true);
        setValue(findKey(host, "wb.platform"), "pistol");

        // Unchecking removes the pack again.
        const packCheckbox2 = findKey(host, "wb.extraPack.IgstrelPackRifleD");
        packCheckbox2.checked = false;
        packCheckbox2.dispatch("change");
        assert.deepEqual(vm.getSelectedExtraPacks(), []);

        // A rejected operation is surfaced as an alert message and does not change the build.
        const blocked = findKey(host, "wb.mod.IgstrelModEmitterAP");
        blocked.checked = true;
        blocked.dispatch("change");
        assert.equal(vm.getState().build.mods.IgstrelModEmitterAP, undefined);
        assert.match(host.textContent, /несовместим с корпусом/);
        view.destroy();
    });
});

/* ------------------------------ result sections (WB-4b) ------------------------------ */

test("mounted panel renders all result sections with formatted values and summaries", (t) => {
    withFakeDocument(t, (doc) => {
        const vm = createWeaponBuilderVM({ storage: createMockStorage() });
        vm.setCatalog(baseState());
        const host = doc.createElement("div");
        const view = mountWeaponBuilder(host, vm);

        const keys = ["wb.stats", "wb.energy", "wb.magazines", "wb.weight", "wb.ammo", "wb.price", "wb.derived", "wb.warnings"];
        for (const key of keys) assert.ok(findSection(host, key), `missing section ${key}`);
        assert.equal(findSection(host, "wb.stats").open, true);
        assert.equal(findSection(host, "wb.energy").open, false);
        assert.equal(findSection(host, "wb.warnings").open, true);

        const titles = {
            "wb.stats": "Статы",
            "wb.energy": "Энергия",
            "wb.magazines": "Магазины и R",
            "wb.weight": "Вес",
            "wb.ammo": "Патрон (превью)",
            "wb.price": "Цена",
            "wb.derived": "Оценочные метрики",
            "wb.warnings": "Предупреждения",
        };
        for (const [key, title] of Object.entries(titles)) {
            const summary = findSection(host, key).querySelector("summary");
            assert.match(summary.textContent, new RegExp(title.replace(/[()]/g, "\\$&")));
        }

        const stats = findSection(host, "wb.stats").textContent;
        assert.match(stats, /Урон \(мин\)/);
        assert.match(findRow(host, "Урон (мин)").textContent, /0\.7/);
        assert.match(findRow(host, "Урон (макс)").textContent, /1\.1/);
        assert.match(findRow(host, "Точность \(HitChance\)").textContent, /50%/);
        assert.match(findRow(host, "Множитель крита").textContent, /×4/);
        assert.match(findRow(host, "Прицеливание \(тики\)").textContent, /24/);
        assert.match(findRow(host, "Прочность").textContent, /12/);

        const energySection = findSection(host, "wb.energy");
        assert.match(findRow(host, "Стоимость выстрела C").textContent, /0\.9 ед\. \(90 сотых\)/);
        assert.match(findRow(host, "Выстрелов с заряда").textContent, /33/);
        assert.match(findRow(host, "Встроенная АКБ").textContent, /3000 \/ 3000/);
        assert.match(energySection.querySelector(".section-summary").textContent, /C 0\.9 ед\. · 33 выстр\./);
        assert.match(findSection(host, "wb.stats").querySelector(".section-summary").textContent, /0\.7–1\.1/);
        assert.match(findSection(host, "wb.price").querySelector(".section-summary").textContent, /380 ₽/);

        const magazines = findSection(host, "wb.magazines").textContent;
        assert.match(magazines, /Магазины не установлены/);
        assert.match(findRow(host, "Смена магазина R").textContent, /25 тик\./);

        assert.match(findRow(host, "Итоговый вес").textContent, /2\.3 кг/);
        assert.match(findRow(host, "Корпус").textContent, /0\.5 кг/);
        // Weight part label keeps the catalog name without doubling the "Корпус:" prefix.
        assert.match(findRow(host, "Корпус: пистолет, стандарт", /0\.5 кг/).textContent, /0\.5 кг/);
        assert.equal(findRow(host, "Корпус: Корпус: пистолет, стандарт"), null);

        const ammoSection = findSection(host, "wb.ammo");
        assert.match(findRow(host, "Тип патронов").textContent, /Простой/);
        assert.match(findRow(host, "Пробитие \(итого\)").textContent, /0/);
        assert.match(findRow(host, "Прилипание").textContent, /60%/);
        assert.match(findRow(host, "Бонус урона патрона").textContent, /0%/);
        assert.doesNotMatch(ammoSection.textContent, /Радиус взрыва/);

        assert.match(findRow(host, "Итоговая цена").textContent, /380 ₽/);
        assert.match(findRow(host, "Сумма по каталогу").textContent, /350 ₽/);
        assert.match(findRow(host, "Установка \(итого\)").textContent, /30 ₽/);
        assert.match(findRow(host, "Оружие: Пигги").textContent, /250 ₽/);
        // Price entry keeps the catalog name without doubling the "Корпус:" prefix.
        assert.match(findRow(host, "Корпус: пистолет, стандарт", /100 ₽/).textContent, /100 ₽/);
        assert.equal(findRow(host, "Корпус: Корпус: пистолет, стандарт"), null);

        assert.match(findRow(host, "Средний урон выстрела").textContent, /0\.9/);
        assert.match(findRow(host, "Выстрелов с заряда").textContent, /33/);
        assert.match(findRow(host, "Суммарный урон с заряда").textContent, /29\.7/);
        assert.match(findRow(host, "Урон / вес").textContent, /0\.3913/);
        assert.match(findRow(host, "Урон / цена").textContent, /0\.00237/);
        assert.match(findRow(host, "Энергия / вес").textContent, /1304\.3478/);
        assert.match(findSection(host, "wb.derived").textContent, /Оценочные значения/);

        assert.match(findSection(host, "wb.warnings").textContent, /Предупреждений нет/);
        view.destroy();
    });
});

test("collapsing result sections persists and restores panel state", (t) => {
    withFakeDocument(t, (doc) => {
        const storage = createMockStorage();
        const vm = createWeaponBuilderVM({ storage });
        vm.setCatalog(baseState());
        const host = doc.createElement("div");
        const view = mountWeaponBuilder(host, vm);

        const stats = findSection(host, "wb.stats");
        assert.equal(stats.open, true);
        stats.open = false;
        stats.dispatch("toggle");
        const saved = JSON.parse(storage.getItem(vm.storage.keys.panel));
        assert.equal(saved.panel.sections.stats, false);
        view.destroy();

        const host2 = doc.createElement("div");
        const view2 = mountWeaponBuilder(host2, vm);
        assert.equal(findSection(host2, "wb.stats").open, false);
        const energy = findSection(host2, "wb.energy");
        assert.equal(energy.open, false);
        energy.open = true;
        energy.dispatch("toggle");
        view2.refresh();
        assert.equal(findSection(host2, "wb.energy").open, true);
        view2.destroy();
    });
});

test("editing an installed mod immediately updates numbers, deltas and highlights", (t) => {
    withFakeDocument(t, (doc) => {
        const storage = createMockStorage();
        const vm = createWeaponBuilderVM({ storage });
        vm.setCatalog(baseState());
        const host = doc.createElement("div");
        const view = mountWeaponBuilder(host, vm);

        // Editing a mod that is not installed yet is not highlighted and has no banner.
        vm.setEditingEntity({ kind: "mod", id: "IgstrelModEmitterTuned" });
        assert.equal(findAll(host, (el) => el.classList?.contains("wb-editing-banner")).length, 0);
        assert.equal(findModRow(host, "IgstrelModEmitterTuned").classList.contains("wb-editing"), false);
        assert.equal(findRowsByClass(host, "wb-changed").length, 0);

        // Install it through the checkbox: numbers, deltas and highlight update at once.
        const tuned = findKey(host, "wb.mod.IgstrelModEmitterTuned");
        tuned.checked = true;
        tuned.dispatch("change");

        assert.match(findRow(host, "Стоимость выстрела C").textContent, /1\.1 ед\. \(110 сотых\)/);
        const costRow = findRow(host, "Стоимость выстрела C");
        assert.equal(costRow.classList.contains("wb-changed"), true);
        assert.match(costRow.textContent, /90 → 110 \(\+20\)/);
        assert.ok(costRow.children.some((child) => child.classList?.contains("wb-delta") && child.classList.contains("up")));

        const shotsRow = findRow(host, "Выстрелов с заряда");
        assert.equal(shotsRow.classList.contains("wb-changed"), true);
        assert.match(shotsRow.textContent, /33 → 27 \(-6\)/);
        assert.ok(shotsRow.children.some((child) => child.classList?.contains("down")));

        const weightRow = findRow(host, "Итоговый вес");
        assert.equal(weightRow.classList.contains("wb-changed"), true);
        assert.match(weightRow.textContent, /2\.3 → 2\.4 \(\+0\.1\)/);

        const totalRow = findRow(host, "Итоговая цена");
        assert.match(totalRow.textContent, /380 → 460 \(\+80\)/);
        const catalogRow = findRow(host, "Сумма по каталогу");
        assert.match(catalogRow.textContent, /350 → 410 \(\+60\)/);
        const installRow = findRow(host, "Установка \(итого\)");
        assert.match(installRow.textContent, /30 → 50 \(\+20\)/);
        assert.match(findRow(host, "Суммарный урон с заряда").textContent, /29\.7 → 24\.3 \(-5\.4\)/);
        assert.equal(findRow(host, "Урон (мин)").classList.contains("wb-changed"), false);

        // The installed mod row, editing banner and affected result rows are highlighted.
        assert.equal(findModRow(host, "IgstrelModEmitterTuned").classList.contains("wb-editing"), true);
        assert.match(findModRow(host, "IgstrelModEmitterTuned").textContent, /редактируется/);
        const banner = findAll(host, (el) => el.classList?.contains("wb-editing-banner"))[0];
        assert.ok(banner);
        assert.match(banner.textContent, /Настроенный эмиттер/);
        assert.equal(findRow(host, "Мод: Настроенный эмиттер").classList.contains("wb-editing"), true);
        assert.equal(findRow(host, "Моды").classList.contains("wb-editing"), true);
        const priceModRow = findAll(host, (el) => el.classList?.contains("wb-row")
            && el.textContent.includes("Настроенный эмиттер"))[0];
        assert.ok(priceModRow);
        assert.equal(priceModRow.classList.contains("wb-editing"), true);

        // Next recalc compares against the previous snapshot, not the catalog default.
        setValue(findKey(host, "wb.previewAmmo"), "Explosive");
        const shotRow = findRow(host, "Урон с патроном (мин)");
        assert.match(shotRow.textContent, /0\.7 → 0\.77 \(\+0\.07\)/);
        assert.equal(findRow(host, "Стоимость выстрела C").classList.contains("wb-changed"), false);
        assert.equal(findRow(host, "Итоговая цена").classList.contains("wb-changed"), false);
        assert.match(findSection(host, "wb.ammo").textContent, /Разрывной/);
        assert.match(findRow(host, "Радиус взрыва").textContent, /2/);
        assert.match(findRow(host, "Урон взрыва").textContent, /45%/);
        view.destroy();
    });
});

test("rifle magazines, batteries, reset and editing highlight for magazine/battery/ammo", (t) => {
    withFakeDocument(t, (doc) => {
        const vm = createWeaponBuilderVM({ storage: createMockStorage() });
        vm.setCatalog(baseState());
        const host = doc.createElement("div");
        const view = mountWeaponBuilder(host, vm);

        vm.setPlatform("rifle");
        vm.setBody("IgstrelBodyRifleDual");
        vm.setMagazine(1, "IgstrelMagRifleA");
        vm.setMagazine(2, "IgstrelMagRifleA");
        vm.setBattery(1, "NizshiyIgstrel.IgstrelBattery45");
        vm.setBattery(2, "NizshiyIgstrel.IgstrelBattery30");

        assert.match(findRow(host, "Смена магазина R").textContent, /28 тик\./);
        assert.match(findRow(host, "Модификатор скорости смены").textContent, /\+10%/);
        assert.match(findRow(host, "Смена заряженного магазина").textContent, /да/);
        assert.match(findRow(host, "Горячая замена АКБ").textContent, /да/);
        assert.match(findRow(host, "Режимы огня").textContent, /Одиночный, Автоматический/);
        // Executed slots show ammo/capacity and ammo type; names don't repeat the prefix.
        const magRow = findRow(host, "Магазин игстрела (винтовка A, 3) · слот 1");
        assert.ok(magRow);
        assert.match(magRow.textContent, /3\/3 · Простой/);
        assert.ok(findRow(host, "Магазин игстрела (винтовка A, 3) · слот 2"));

        const energyText = findSection(host, "wb.energy").textContent;
        assert.match(energyText, /10500/);
        assert.match(findRow(host, "АКБ игстрела (45 ед.) · слот 1").textContent, /4500 \/ 4500/);
        assert.match(findRow(host, "АКБ игстрела (30 ед.) · слот 2").textContent, /3000 \/ 3000/);

        assert.match(findRow(host, "Итоговый вес").textContent, /5\.75 кг/);
        assert.match(findRow(host, "Магазины и патроны").textContent, /0\.98 кг/);
        assert.match(findRow(host, "АКБ").textContent, /0\.85 кг/);

        assert.match(findRow(host, "Итоговая цена").textContent, /1360 ₽/);
        assert.equal(findRow(host, "Корпус: Корпус: винтовка, сдвоенный магазин"), null);

        // Editing highlight for an installed magazine.
        vm.setEditingEntity({ kind: "magazine", id: "IgstrelMagRifleA" });
        assert.equal(findRow(host, "Магазин игстрела (винтовка A, 3) · слот 1").classList.contains("wb-editing"), true);
        assert.equal(findRow(host, "Смена магазина R").classList.contains("wb-editing"), true);
        assert.equal(findRow(host, "Магазины и патроны").classList.contains("wb-editing"), true);

        // Editing highlight for an installed battery.
        vm.setEditingEntity({ kind: "battery", id: "NizshiyIgstrel.IgstrelBattery45" });
        assert.equal(findRow(host, "АКБ игстрела (45 ед.) · слот 1").classList.contains("wb-editing"), true);
        assert.equal(findRow(host, "АКБ").classList.contains("wb-editing"), true);
        const batteryPriceRow = findAll(host, (el) => el.classList?.contains("wb-row")
            && el.textContent.includes("АКБ игстрела (45 ед.)"))[0];
        assert.ok(batteryPriceRow);
        assert.equal(batteryPriceRow.classList.contains("wb-editing"), true);

        // Editing highlight for the preview ammo type.
        vm.setEditingEntity({ kind: "ammoType", id: "Explosive" });
        vm.setPreviewAmmo("Explosive");
        assert.equal(findRow(host, "Тип патронов").classList.contains("wb-editing"), true);
        assert.equal(findRow(host, "Радиус взрыва").classList.contains("wb-editing"), true);

        // Reset clears the build; delta rows appear from the previous snapshot.
        findKey(host, "wb.reset").click();
        assert.equal(vm.getState().build.platformId, "pistol");
        assert.match(findRow(host, "Итоговая цена").textContent, /1360 → 380 \(-980\)/);
        assert.equal(findRow(host, "Итоговая цена").classList.contains("wb-changed"), true);
        view.destroy();
    });
});
