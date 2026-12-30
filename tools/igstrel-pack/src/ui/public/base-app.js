/**
 * "База" tab: editor for the base mod (Contents/mods/NizshiyIgstrel).
 * Receives the shared app context (state, $, api, translation pairs, fatal
 * banner) from app.js so both tabs reuse the same topbar and helpers.
 */

import {
    normalizeAttachmentMap,
    normalizeAttachmentSpec,
    readWorldAttachment,
    updateWorldAttachment,
} from "./attachment-utils.js";

export function createBaseTab({ state, $, api, attachTranslationPair, setFatal }) {
    const BASE_GROUPS = [
        { id: "weapons", title: "Оружие", kinds: ["weapon"] },
        { id: "bodies", title: "Корпуса", kinds: ["body"] },
        { id: "mods", title: "Моды и навесное", kinds: ["mod"] },
        { id: "calibers", title: "Калибры", kinds: ["caliber"] },
        { id: "magazines", title: "Магазины", kinds: ["magazine"] },
        { id: "ammo", title: "Патроны", kinds: ["ammo"] },
        { id: "batteries", title: "АКБ", kinds: ["battery"] },
        { id: "extra", title: "Прочее", kinds: ["station", "carrier", "extra"] },
        { id: "ammoTypes", title: "Типы патронов", kinds: ["ammoType"] },
        { id: "economy", title: "Экономика", kinds: ["economy"] },
        { id: "config", title: "Константы", kinds: ["config"] },
        { id: "translations", title: "Переводы", kinds: ["translations"] },
    ];
    const KIND_TITLES = {
        weapon: "Оружие", body: "Корпус", mod: "Мод / навесное", magazine: "Магазин", battery: "АКБ",
        ammo: "Патрон", caliber: "Калибр", ammoType: "Тип патронов", station: "Станция", carrier: "Служебный предмет",
        extra: "Предмет", economy: "Экономика", config: "Константы", translations: "Переводы",
    };

    let translationPairs = [];
    let renderSeq = 0;
    let validateTimer = null;
    let validationSeq = 0;
    let listCache = null;
    const openHelpPopovers = new Set();
    let helpOutsideClickBound = false;
    // Tracks auto-synced WeaponSprite values per item key (current model signature -> sprite).
    const weaponSpriteSync = new Map();

    function closeAllHelpPopovers(except = null) {
        for (const closeFn of [...openHelpPopovers]) {
            if (closeFn === except) continue;
            closeFn();
        }
    }

    function bindHelpOutsideClick() {
        if (helpOutsideClickBound) return;
        document.addEventListener("click", (event) => {
            closeAllHelpPopovers();
        });
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") closeAllHelpPopovers();
        });
    }

    const bstate = () => state.baseState;
    const meta = () => bstate()?.meta ?? { options: {}, meta: {}, pendingMeta: {} };

    function setStatus(text, kind = "") {
        const node = $("baseStatus");
        if (!node) return;
        node.textContent = text;
        node.style.color = kind === "error" ? "#b91c1c" : kind === "ok" ? "#15803d" : "";
    }

    function baseListEntries() {
        const base = bstate()?.base;
        if (!base) return [];
        const entries = [];
        for (const platform of Object.values(base.data.platforms ?? {})) {
            const item = base.physicalItems?.[String(platform.itemType ?? "").split(".").pop()];
            if (item) entries.push(item);
        }
        for (const item of Object.values(base.physicalItems ?? {})) {
            if (item.kind === "weapon") continue;
            entries.push(item);
        }
        for (const [id, caliber] of Object.entries(base.data.calibers ?? {})) {
            entries.push({
                key: `caliber:${id}`, kind: "caliber", id,
                title: base.data.translations?.igUi?.ru?.[caliber.nameKey] ?? id,
            });
        }
        for (const [id, ammoType] of Object.entries(base.data.ammoTypes ?? {})) {
            entries.push({
                key: `ammoType:${id}`, kind: "ammoType", id,
                title: base.data.translations?.igUi?.ru?.[ammoType.nameKey] ?? id,
            });
        }
        entries.push({ key: "__economy__", kind: "economy", id: "__economy__", title: "Экономика и каталог" });
        entries.push({ key: "__config__", kind: "config", id: "__config__", title: "Константы (IgstrelConfig)" });
        entries.push({ key: "__translations__", kind: "translations", id: "__translations__", title: "Переводы (IG_UI / ItemName)" });
        return entries;
    }

    function allEntries() {
        const base = bstate()?.base;
        if (!listCache || listCache.base !== base) {
            listCache = { base, entries: baseListEntries() };
        }
        return listCache.entries;
    }

    const entryKey = (entry) => entry.key ?? entry.id;
    const itemPath = (entry) => `items.${entry.key}`;

    function entryTitle(entry) {
        if (entry.title !== undefined) return entry.title;
        if (entry.kind === "ammo") {
            const base = bstate().base;
            const typeLabel = base.data.translations.igUi.ru[`IGUI_Igstrel_Ammo_${entry.ammoTypeId}`] ?? entry.ammoTypeId;
            const caliberLabel = base.data.translations.igUi.ru[`IGUI_Igstrel_Caliber_${entry.caliberId}`] ?? entry.caliberId;
            return `${entry.name?.ru || entry.name?.en || entry.scriptName} (${caliberLabel} · ${typeLabel})`;
        }
        if (entry.kind === "weapon") {
            return `${entry.name?.ru || entry.scriptName} (${entry.platformId})`;
        }
        return entry.name?.ru || entry.name?.en || entry.scriptName || entry.id;
    }

    function entryPathLabel(entry) {
        if (entry.kind === "weapon") return `platforms.${entry.platformId} · ${entry.scriptName}`;
        if (entry.kind === "mod" || entry.kind === "body" || entry.kind === "magazine") return `${entry.luaKind}.${entry.luaKey}`;
        if (entry.kind === "caliber") return `calibers.${entry.id}`;
        if (entry.kind === "ammoType") return `ammoTypes.${entry.id}`;
        if (entry.kind === "ammo") return `${entry.caliberId} × ${entry.ammoTypeId}`;
        return entry.scriptName ?? entry.id ?? entry.key;
    }

    function groupIdForKind(kind) {
        return BASE_GROUPS.find((group) => group.kinds.includes(kind))?.id ?? null;
    }

    function markDirty(render = false) {
        state.baseDirty = true;
        $("dirtyMark").classList.toggle("hidden", false);
        if (render) renderEditor();
        scheduleValidation();
    }

    function currentEntry() {
        const key = state.baseSelected;
        if (!key) return null;
        return allEntries().find((entry) => entryKey(entry) === key) ?? null;
    }

    /* ------------------------------ generic fields ------------------------------ */

    function formatTooltipNumber(value) {
        if (typeof value !== "number" || !Number.isFinite(value)) return "";
        if (Number.isInteger(value)) return String(value);
        return String(Number(value.toFixed(4)));
    }

    function describeTooltipLimits(min, max) {
        const hasMin = typeof min === "number" && Number.isFinite(min);
        const hasMax = typeof max === "number" && Number.isFinite(max);
        if (hasMin && hasMax) return `${formatTooltipNumber(min)}…${formatTooltipNumber(max)}`;
        if (hasMin) return `≥ ${formatTooltipNumber(min)}`;
        if (hasMax) return `≤ ${formatTooltipNumber(max)}`;
        return "без ограничения";
    }

    /** Builds the "?" popover button with the field range/reference tooltip. */
    function createFieldHelp(tooltip, currentValue = undefined) {
        if (!tooltip) return null;
        const wrap = document.createElement("span");
        wrap.className = "field-help";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "field-help-btn";
        button.textContent = "?";
        button.setAttribute("aria-label", "Подсказка по диапазону");
        const popover = document.createElement("div");
        popover.className = "field-help-popover hidden";
        popover.setAttribute("role", "tooltip");
        const info = tooltip.info ?? {};
        const hardLabel = tooltip.rangeTitle ?? (info.integer ? "Допустимо (целое)" : "Допустимо");
        const range = tooltip.range ?? {};
        if (range.hard) {
            const row = document.createElement("div");
            row.className = "field-help-range";
            const strong = document.createElement("strong");
            strong.textContent = `${hardLabel}: `;
            row.append(strong, document.createTextNode(range.hard));
            popover.append(row);
        }
        const hasScale = range.softMin !== undefined || range.softMax !== undefined;
        if (range.soft && !hasScale) {
            const row = document.createElement("div");
            row.className = "field-help-soft";
            row.textContent = `Обычно в PZ: ${range.soft}`;
            popover.append(row);
        }
        for (const line of tooltip.lines ?? []) {
            const paragraph = document.createElement("div");
            paragraph.className = "field-help-line";
            paragraph.textContent = line;
            popover.append(paragraph);
        }
        if (hasScale) {
            const scaleMin = typeof range.softMin === "number" ? range.softMin : range.min;
            const scaleMax = typeof range.softMax === "number" ? range.softMax : range.max;
            const hasCurrent = typeof currentValue === "number" && Number.isFinite(currentValue);
            let percent = 50;
            if (hasCurrent && typeof scaleMin === "number" && typeof scaleMax === "number" && scaleMax > scaleMin) {
                percent = Math.max(0, Math.min(100, ((currentValue - scaleMin) / (scaleMax - scaleMin)) * 100));
            }
            if (hasCurrent) {
                const nowRow = document.createElement("div");
                nowRow.className = "field-help-current";
                nowRow.textContent = `Сейчас: ${formatTooltipNumber(currentValue)}`;
                popover.append(nowRow);
            }
            const scale = document.createElement("div");
            scale.className = "field-help-scale";
            const minLabel = document.createElement("span");
            minLabel.textContent = `обычно от ${formatTooltipNumber(scaleMin)}`;
            const bar = document.createElement("span");
            bar.className = "field-help-bar";
            const marker = document.createElement("span");
            marker.className = "field-help-marker";
            marker.style.left = `${percent}%`;
            marker.title = hasCurrent ? `сейчас ${formatTooltipNumber(currentValue)}` : "";
            bar.append(marker);
            const maxLabel = document.createElement("span");
            maxLabel.textContent = `до ${formatTooltipNumber(scaleMax)}`;
            scale.append(minLabel, bar, maxLabel);
            popover.append(scale);
        }
        let pinned = false;
        const place = () => {
            closeAllHelpPopovers(close);
            popover.classList.remove("hidden");
            openHelpPopovers.add(close);
            const buttonRect = button.getBoundingClientRect();
            const popRect = popover.getBoundingClientRect();
            const margin = 8;
            let left = buttonRect.left;
            if (left + popRect.width > window.innerWidth - margin) {
                left = window.innerWidth - margin - popRect.width;
            }
            if (left < margin) left = margin;
            let top = buttonRect.bottom + 6;
            if (top + popRect.height > window.innerHeight - margin) {
                top = buttonRect.top - popRect.height - 6;
                if (top < margin) top = margin;
            }
            popover.style.left = `${Math.max(margin, left)}px`;
            popover.style.top = `${Math.max(margin, top)}px`;
        };
        const show = () => {
            place();
        };
        const hide = () => {
            if (pinned) return;
            popover.classList.add("hidden");
        };
        const close = () => {
            pinned = false;
            popover.classList.add("hidden");
            openHelpPopovers.delete(close);
        };
        wrap.addEventListener("mouseenter", show);
        wrap.addEventListener("mouseleave", hide);
        button.addEventListener("focus", show);
        button.addEventListener("blur", () => {
            if (!pinned) popover.classList.add("hidden");
        });
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (pinned) {
                close();
            } else {
                pinned = true;
                show();
            }
        });
        wrap.append(button, popover);
        return wrap;
    }

    function fieldShell(container, fieldPath, label, hint, tooltip = null, currentValue = undefined) {
        const group = document.createElement("div");
        group.className = "span2 localized-group";
        group.dataset.fieldKey = fieldPath;
        const caption = document.createElement("span");
        caption.className = "group-caption";
        caption.textContent = label;
        const help = createFieldHelp(tooltip, currentValue);
        if (help) caption.append(" ", help);
        if (hint) {
            const hintNode = document.createElement("span");
            hintNode.className = "field-hint";
            hintNode.textContent = ` ${hint}`;
            caption.append(hintNode);
        }
        group.append(caption);
        const body = document.createElement("div");
        body.className = "base-field-body";
        group.append(body);
        container.append(group);
        return body;
    }

    function numberInput(value, { min, max, step, integer = false } = {}) {
        const input = document.createElement("input");
        input.type = "number";
        input.step = integer ? "1" : (step !== undefined ? String(step) : "any");
        if (min !== undefined) input.min = String(min);
        if (max !== undefined) input.max = String(max);
        input.value = value === undefined || value === null ? "" : String(value);
        return input;
    }

    function readNumber(input) {
        const raw = input.value.trim();
        if (raw === "") return null;
        const value = Number(raw);
        return Number.isFinite(value) ? value : NaN;
    }

    function renderNumber(container, { label, value, path, descriptor = {}, hint, onChange }) {
        const body = fieldShell(container, path, label, hint ?? descriptor.hint, descriptor.tooltip ?? null, value);
        const input = numberInput(value, descriptor);
        body.append(input);
        input.addEventListener("input", () => {
            const value = readNumber(input);
            if (value === null) {
                input.classList.add("invalid");
                return;
            }
            if (Number.isNaN(value)) {
                input.classList.add("invalid");
                return;
            }
            if (descriptor.integer === true && !Number.isInteger(value)) {
                input.classList.add("invalid");
                return;
            }
            if ((typeof descriptor.min === "number" && value < descriptor.min)
                || (typeof descriptor.max === "number" && value > descriptor.max)) {
                input.classList.add("invalid");
                return;
            }
            input.classList.remove("invalid");
            onChange(value);
        });
    }

    function renderBool(container, { label, value, path, hint, onChange, tooltip = null }) {
        const body = fieldShell(container, path, label, hint, tooltip);
        const wrap = document.createElement("label");
        wrap.className = "checkbox";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = value === true;
        wrap.append(input, document.createTextNode(" включено"));
        body.append(wrap);
        input.addEventListener("change", () => onChange(input.checked));
    }

    function renderText(container, { label, value, path, hint, mono = false, onChange, tooltip = null }) {
        const body = fieldShell(container, path, label, hint, tooltip);
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        if (mono) input.className = "mono";
        input.value = value === undefined || value === null ? "" : String(value);
        body.append(input);
        input.addEventListener("input", () => onChange(input.value));
    }

    function renderSelect(container, { label, value, path, options, allowEmpty = false, emptyLabel = "— не выбрано —", hint, onChange, tooltip = null }) {
        const body = fieldShell(container, path, label, hint, tooltip);
        const select = document.createElement("select");
        if (allowEmpty) {
            const empty = document.createElement("option");
            empty.value = "";
            empty.textContent = emptyLabel;
            select.append(empty);
        }
        for (const option of options) {
            const node = document.createElement("option");
            node.value = option;
            node.textContent = option;
            select.append(node);
        }
        if (value !== undefined && value !== null && value !== "" && !options.includes(value)) {
            const custom = document.createElement("option");
            custom.value = String(value);
            custom.textContent = `(нет в списке) ${value}`;
            select.append(custom);
        }
        select.value = value === undefined || value === null ? "" : String(value);
        body.append(select);
        select.addEventListener("change", () => onChange(select.value === "" ? undefined : select.value));
    }

    function renderStringList(container, { label, value, path, suggestions = [], onChange }) {
        const body = fieldShell(container, path, label);
        const wrap = document.createElement("div");
        wrap.className = "ref-picker";
        const addArea = document.createElement("div");
        addArea.className = "ref-add";
        const select = document.createElement("select");
        const input = document.createElement("input");
        input.type = "text";
        input.spellcheck = false;
        input.placeholder = "своё значение";
        const addButton = document.createElement("button");
        addButton.type = "button";
        addButton.className = "primary";
        addButton.textContent = "+";
        addArea.append(select, input, addButton);
        wrap.append(addArea);
        const listBox = document.createElement("ul");
        listBox.className = "ref-list";
        wrap.append(listBox);
        body.append(wrap);
        let list = Array.isArray(value) ? value.slice() : [];
        const refresh = () => {
            select.innerHTML = "";
            const available = suggestions.filter((entry) => !list.includes(entry));
            if (available.length === 0) {
                const empty = document.createElement("option");
                empty.value = "";
                empty.textContent = "— нет доступных —";
                select.append(empty);
            } else {
                for (const entry of available) {
                    const node = document.createElement("option");
                    node.value = entry;
                    node.textContent = entry;
                    select.append(node);
                }
            }
            listBox.innerHTML = "";
            if (list.length === 0) {
                const empty = document.createElement("li");
                empty.className = "muted small";
                empty.textContent = "Пусто";
                listBox.append(empty);
            }
            for (const item of list) {
                const li = document.createElement("li");
                const text = document.createElement("span");
                text.textContent = item;
                const remove = document.createElement("button");
                remove.type = "button";
                remove.textContent = "Удалить";
                remove.addEventListener("click", () => {
                    list = list.filter((entry) => entry !== item);
                    refresh();
                    onChange(list.slice());
                });
                li.append(text, remove);
                listBox.append(li);
            }
        };
        const addValue = (raw) => {
            const entry = String(raw ?? "").trim();
            if (entry === "" || list.includes(entry)) return;
            list = [...list, entry];
            refresh();
            onChange(list.slice());
        };
        addButton.addEventListener("click", () => {
            addValue(input.value !== "" ? input.value : select.value);
            input.value = "";
        });
        refresh();
    }

    function renderSlotCounts(container, { label, value, path, onChange }) {
        const knownSlots = meta().options?.slotTypes ?? ["mod", "magazine", "battery", "muzzle", "scope", "stock"];
        const body = fieldShell(container, path, label);
        const wrap = document.createElement("div");
        wrap.className = "slot-editor";
        body.append(wrap);
        const summary = document.createElement("span");
        summary.className = "field-hint";
        body.append(summary);
        let current = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
        const allSlots = [...new Set([...knownSlots, ...Object.keys(current)])];
        const rowNodes = new Map();
        for (const slotKey of allSlots) {
            const line = document.createElement("div");
            line.className = "slot-row";
            const name = document.createElement("span");
            name.className = "slot-label";
            name.textContent = slotKey;
            const minus = document.createElement("button");
            minus.type = "button";
            minus.className = "step-btn";
            minus.textContent = "−";
            const count = document.createElement("span");
            count.className = "slot-count";
            const plus = document.createElement("button");
            plus.type = "button";
            plus.className = "step-btn";
            plus.textContent = "+";
            const apply = (delta) => {
                const next = Math.max(0, (Number(current[slotKey]) || 0) + delta);
                current = { ...current, [slotKey]: next };
                sync();
                onChange({ ...current });
            };
            minus.addEventListener("click", () => apply(-1));
            plus.addEventListener("click", () => apply(1));
            line.append(name, minus, count, plus);
            wrap.append(line);
            rowNodes.set(slotKey, { minus, count });
        }
        const sync = () => {
            for (const [slotKey, node] of rowNodes) {
                const n = Number(current[slotKey]) || 0;
                node.count.textContent = String(n);
                node.minus.disabled = n <= 0;
            }
            summary.textContent = allSlots.filter((key) => (Number(current[key]) || 0) > 0)
                .map((key) => `${key} ${Number(current[key])}`).join(" · ") || "все слоты 0";
        };
        sync();
    }

    function renderCheckList(container, { label, value, path, options, onChange }) {
        const body = fieldShell(container, path, label);
        const box = document.createElement("div");
        box.className = "checkbox-list checkbox-list-wrap";
        body.append(box);
        const all = options ?? [];
        let current = Array.isArray(value) ? value.slice() : null;
        const render = () => {
            box.innerHTML = "";
            for (const option of all) {
                const labelEl = document.createElement("label");
                labelEl.className = "checkbox";
                const input = document.createElement("input");
                input.type = "checkbox";
                input.checked = current === null ? true : current.includes(option);
                input.addEventListener("change", () => {
                    const baseSet = current === null ? all.slice() : current.slice();
                    const set = new Set(baseSet);
                    if (input.checked) set.add(option);
                    else set.delete(option);
                    current = all.filter((entry) => set.has(entry));
                    render();
                    onChange(current.slice());
                });
                labelEl.append(input, document.createTextNode(" " + option));
                box.append(labelEl);
            }
        };
        render();
    }

    function renderModifiers(container, { label, value, path, onChange }) {
        const options = meta().options ?? {};
        const modifierKeys = options.modifierKeys ?? [];
        const infoMap = meta().meta?.modifierInfo ?? {};
        const body = fieldShell(container, path, label);
        const listBox = document.createElement("div");
        listBox.className = "modifier-list";
        body.append(listBox);
        const summary = document.createElement("span");
        summary.className = "field-hint";
        body.append(summary);
        let current = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
        const extraKeys = Object.keys(current).filter((key) => !modifierKeys.includes(key));
        const render = () => {
            listBox.innerHTML = "";
            for (const modifierKey of [...modifierKeys, ...extraKeys]) {
                const info = infoMap[modifierKey] ?? { label: modifierKey, unit: "" };
                const enabled = Object.hasOwn(current, modifierKey);
                const row = document.createElement("div");
                row.className = "modifier-row";
                const checkLabel = document.createElement("label");
                checkLabel.className = "checkbox modifier-check";
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.checked = enabled;
                checkbox.addEventListener("change", () => {
                    if (checkbox.checked) current = { ...current, [modifierKey]: 0 };
                    else {
                        const next = { ...current };
                        delete next[modifierKey];
                        current = next;
                    }
                    render();
                    onChange({ ...current });
                });
                const text = document.createElement("span");
                text.textContent = info.label;
                text.title = modifierKey;
                checkLabel.append(checkbox, text);
                const input = document.createElement("input");
                input.type = "number";
                input.step = "any";
                input.className = "modifier-value";
                input.disabled = !enabled;
                input.value = enabled ? String(current[modifierKey] ?? 0) : "0";
                input.title = modifierKey;
                input.addEventListener("input", () => {
                    const parsed = readNumber(input);
                    if (parsed === null || Number.isNaN(parsed)) {
                        input.classList.add("invalid");
                        return;
                    }
                    input.classList.remove("invalid");
                    current = { ...current, [modifierKey]: parsed };
                    onChange({ ...current });
                });
                const unit = document.createElement("span");
                unit.className = "modifier-unit muted small";
                unit.textContent = info.unit ?? "";
                const keyName = document.createElement("code");
                keyName.className = "modifier-key muted";
                keyName.textContent = modifierKey;
                row.append(checkLabel, input, unit, keyName);
                listBox.append(row);
            }
            const count = Object.keys(current).length;
            summary.textContent = count > 0 ? `включено: ${count}` : "ничего не включено";
        };
        render();
    }

    function renderGrants(container, { label, value, path, onChange }) {
        const grants = meta().options?.grants ?? ["batteryHotSwap"];
        const body = fieldShell(container, path, label);
        const box = document.createElement("div");
        box.className = "checkbox-list";
        body.append(box);
        let current = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
        const labels = { batteryHotSwap: "Разрешает замену АКБ в бою (batteryHotSwap)" };
        const render = () => {
            box.innerHTML = "";
            for (const option of grants) {
                const labelEl = document.createElement("label");
                labelEl.className = "checkbox";
                const input = document.createElement("input");
                input.type = "checkbox";
                input.checked = current[option] === true;
                input.addEventListener("change", () => {
                    if (input.checked) current = { ...current, [option]: true };
                    else {
                        const next = { ...current };
                        delete next[option];
                        current = next;
                    }
                    render();
                    onChange({ ...current });
                });
                labelEl.append(input, document.createTextNode(" " + (labels[option] ?? option)));
                box.append(labelEl);
            }
        };
        render();
    }

    function renderAmmoEffects(container, { label, value, path, onChange }) {
        const metaInfo = meta().meta ?? {};
        const groups = metaInfo.ammoEffectGroups ?? [];
        const defaults = metaInfo.defaultAmmoEffects ?? {};
        const body = fieldShell(container, path, label);
        const wrap = document.createElement("div");
        wrap.className = "ammo-effects-groups";
        body.append(wrap);
        let current = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
        for (const groupMeta of groups) {
            const groupBox = document.createElement("div");
            groupBox.className = "ammo-effect-group";
            const title = document.createElement("div");
            title.className = "ammo-effect-group-title";
            title.textContent = groupMeta.title;
            groupBox.append(title);
            for (const item of groupMeta.items ?? []) {
                const row = document.createElement("div");
                row.className = "ammo-effect-row";
                const labelEl = document.createElement("div");
                labelEl.className = "ammo-effect-label";
                const text = document.createElement("span");
                text.textContent = item.label;
                const code = document.createElement("code");
                code.className = "ammo-effect-key muted";
                code.textContent = item.key;
                labelEl.append(text, code);
                row.append(labelEl);
                const control = document.createElement("div");
                control.className = "field-control ammo-effect-control";
                control.dataset.fieldKey = `${path}.${item.key}`;
                if (item.kind === "boolean") {
                    const checkbox = document.createElement("input");
                    checkbox.type = "checkbox";
                    checkbox.checked = current[item.key] === true;
                    checkbox.addEventListener("change", () => {
                        if (checkbox.checked) current = { ...current, [item.key]: true };
                        else {
                            const next = { ...current };
                            delete next[item.key];
                            current = next;
                        }
                        onChange({ ...current });
                    });
                    control.append(checkbox);
                } else {
                    const input = document.createElement("input");
                    input.type = item.kind === "number" ? "number" : "text";
                    if (item.kind === "number") {
                        input.step = item.integer ? "1" : (item.step === undefined || item.step === "any" ? "any" : String(item.step));
                        if (Number.isFinite(item.min)) input.min = String(item.min);
                        if (Number.isFinite(item.max)) input.max = String(item.max);
                    }
                    input.value = Object.hasOwn(current, item.key) ? String(current[item.key]) : "";
                    input.placeholder = item.kind === "number"
                        ? String(defaults[item.key] ?? 0)
                        : (item.placeholder ?? String(defaults[item.key] ?? ""));
                    input.addEventListener("input", () => {
                        const raw = input.value.trim();
                        if (raw === "") {
                            if (Object.hasOwn(current, item.key)) {
                                const next = { ...current };
                                delete next[item.key];
                                current = next;
                                onChange({ ...current });
                            }
                            return;
                        }
                        if (item.kind === "number") {
                            const parsed = Number(raw);
                            if (!Number.isFinite(parsed)) {
                                input.classList.add("invalid");
                                return;
                            }
                            input.classList.remove("invalid");
                            current = { ...current, [item.key]: parsed };
                        } else {
                            current = { ...current, [item.key]: raw };
                        }
                        onChange({ ...current });
                    });
                    control.append(input);
                }
                row.append(control);
                groupBox.append(row);
            }
            wrap.append(groupBox);
        }
    }

    function renderLocalizedPair(container, { label, value, path, multiline = false, onChange }) {
        const group = document.createElement("div");
        group.className = "span2 localized-group";
        group.dataset.fieldKey = path;
        const caption = document.createElement("span");
        caption.className = "group-caption";
        caption.textContent = label;
        group.append(caption);
        const seq = renderSeq;
        const row = document.createElement("div");
        row.className = "row";
        const controls = {};
        const hosts = {};
        const buttons = {};
        let current = { ru: value?.ru ?? "", en: value?.en ?? "" };
        for (const language of ["ru", "en"]) {
            const cell = document.createElement("div");
            cell.className = "field-control";
            cell.dataset.fieldKey = `${path}.${language}`;
            const labelRow = document.createElement("div");
            labelRow.className = "translate-label-row";
            const small = document.createElement("span");
            small.className = "field-hint";
            small.textContent = language.toUpperCase();
            const button = document.createElement("button");
            button.type = "button";
            button.className = "translate-btn";
            const sourceLabel = language === "ru" ? "EN" : "RU";
            button.textContent = `${sourceLabel}→${language.toUpperCase()}`;
            labelRow.append(small, button);
            const input = multiline ? document.createElement("textarea") : document.createElement("input");
            if (multiline) input.rows = 3;
            else input.type = "text";
            input.spellcheck = false;
            input.value = current[language] ?? "";
            const host = document.createElement("div");
            host.className = "translate-suggestion hidden";
            cell.append(labelRow, input, host);
            input.addEventListener("input", () => {
                current = { ...current, [language]: input.value };
                onChange({ ...current });
            });
            controls[language] = input;
            hosts[language] = host;
            buttons[language] = button;
            row.append(cell);
        }
        translationPairs.push(attachTranslationPair({
            controls, hosts, buttons,
            onApplied: (language, text) => {
                current = { ...current, [language]: text };
                onChange({ ...current });
            },
            isActive: () => seq === renderSeq,
        }));
        group.append(row);
        container.append(group);
    }

    /* ------------------------------ entity descriptors ------------------------------ */

    function renderDescriptor(container, { entity, key, descriptor, path, onChange }) {
        const value = entity?.[key];
        const setValue = (next) => {
            if (next === undefined) delete entity[key];
            else entity[key] = next;
            onChange?.();
        };
        switch (descriptor.kind) {
            case "number":
            case "integer":
                renderNumber(container, {
                    label: descriptor.label, value, path,
                    descriptor: { ...descriptor, integer: descriptor.kind === "integer" || descriptor.integer === true },
                    onChange: setValue,
                });
                break;
            case "boolean":
                renderBool(container, { label: descriptor.label, value, path, onChange: setValue, tooltip: descriptor.tooltip ?? null });
                break;
            case "string":
                renderText(container, { label: descriptor.label, value, path, onChange: setValue, tooltip: descriptor.tooltip ?? null });
                break;
            case "select": {
                let options = descriptor.options ?? [];
                const dynamic = descriptor.dynamic;
                if (dynamic) {
                    const optionsMap = meta().options ?? {};
                    if (dynamic === "branches") options = optionsMap.branches ?? [];
                    else if (dynamic === "slotTypes") options = optionsMap.slotTypes ?? [];
                    else if (dynamic === "calibers") options = optionsMap.calibers ?? [];
                    else if (dynamic === "bodies") options = optionsMap.bodies ?? [];
                    else if (dynamic === "mods") options = optionsMap.mods ?? [];
                    else if (dynamic === "ammoTypes") options = optionsMap.ammoTypes ?? [];
                    else if (dynamic === "platforms") options = optionsMap.platforms ?? [];
                }
                renderSelect(container, {
                    label: descriptor.label, value, path, options,
                    allowEmpty: descriptor.clearable === true,
                    tooltip: descriptor.tooltip ?? null,
                    onChange: (next) => {
                        if (next === undefined) delete entity[key];
                        else entity[key] = next;
                        onChange?.();
                    },
                });
                break;
            }
            case "stringList": {
                const suggestionsMap = meta().options ?? {};
                let suggestions = descriptor.suggestions;
                if (suggestions === "calibers") suggestions = suggestionsMap.calibers ?? [];
                else if (suggestions === "bodies") suggestions = suggestionsMap.bodies ?? [];
                else if (suggestions === "mods") suggestions = suggestionsMap.mods ?? [];
                else if (!Array.isArray(suggestions)) suggestions = [];
                renderStringList(container, { label: descriptor.label, value, path, suggestions, onChange: setValue });
                break;
            }
            case "slotCounts":
                renderSlotCounts(container, { label: descriptor.label, value, path, onChange: setValue });
                break;
            case "checkList":
                renderCheckList(container, {
                    label: descriptor.label, value, path,
                    options: meta().options?.branches ?? [], onChange: setValue,
                });
                break;
            case "modifiers":
                renderModifiers(container, { label: descriptor.label, value, path, onChange: setValue });
                break;
            case "grants":
                renderGrants(container, { label: descriptor.label, value, path, onChange: setValue });
                break;
            case "ammoEffects":
                renderAmmoEffects(container, { label: descriptor.label, value, path, onChange: setValue });
                break;
            default:
                break;
        }
    }

    /* ------------------------------ icon / model / translations ------------------------------ */

    function entriesUsingIcon(iconName, exceptKey) {
        return allEntries()
            .filter((entry) => entry.key !== exceptKey && entry.kind !== "ammo" && entry.iconName === iconName)
            .map((entry) => entry.scriptName || entry.key);
    }

    function renderIconBlock(container, entry) {
        const path = `${itemPath(entry)}.icon`;
        const group = document.createElement("div");
        group.className = "span2 localized-group";
        group.dataset.fieldKey = path;
        const caption = document.createElement("span");
        caption.className = "group-caption";
        caption.textContent = "Иконка";
        group.append(caption);
        const row = document.createElement("div");
        row.className = "icon-row";
        const img = document.createElement("img");
        img.className = "icon-preview";
        img.alt = "";
        const controls = document.createElement("div");
        controls.className = "icon-controls";
        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.spellcheck = false;
        nameInput.placeholder = "имя файла Item_<имя>.png";
        nameInput.value = entry.iconName ?? "";
        const uploadRow = document.createElement("div");
        uploadRow.className = "row";
        const uploadButton = document.createElement("button");
        uploadButton.type = "button";
        uploadButton.textContent = "Загрузить новый PNG для предмета…";
        uploadButton.title = "Файл сохранится под новым уникальным именем Item_<ScriptName>.png";
        const uploadInput = document.createElement("input");
        uploadInput.type = "file";
        uploadInput.accept = ".png,image/png";
        uploadInput.className = "hidden";
        uploadRow.append(uploadButton, uploadInput);
        const hint = document.createElement("span");
        hint.className = "field-hint";
        controls.append(nameInput, uploadRow, hint);
        row.append(img, controls);
        group.append(row);
        container.append(group);
        const uniqueName = entry.scriptName || entry.itemId || "Icon";
        const refreshIcon = (overrideHint = null) => {
            const name = entry.iconName ?? "";
            if (name) {
                img.onerror = () => { img.src = `/api/placeholder?type=mod&id=${encodeURIComponent(uniqueName)}`; };
                img.src = `/api/base/icon?name=${encodeURIComponent(name)}&t=${Date.now()}`;
            } else {
                img.removeAttribute("src");
            }
            if (overrideHint) {
                hint.textContent = overrideHint;
                return;
            }
            const shared = name ? entriesUsingIcon(name, entry.key) : [];
            const pendingIcons = meta().pendingMeta?.icons ?? [];
            const isPending = pendingIcons.some((icon) => icon.token === name);
            if (shared.length > 0) {
                hint.textContent = `ВНИМАНИЕ: иконка ${name} общая — её также используют: ${shared.join(", ")}. `
                    + `Для отдельной иконки загрузите PNG (будет создан Item_${uniqueName}.png) или укажите уникальное имя.`;
            } else {
                hint.textContent = isPending
                    ? `Новый файл Item_${name}.png будет записан при сохранении.`
                    : "Иконка используется только этим предметом.";
            }
        };
        refreshIcon();
        nameInput.addEventListener("input", () => {
            entry.iconName = nameInput.value.trim();
            markDirty();
            refreshIcon();
        });
        uploadButton.addEventListener("click", () => {
            uploadInput.value = "";
            uploadInput.click();
        });
        uploadInput.addEventListener("change", async () => {
            const file = uploadInput.files?.[0];
            if (!file) return;
            uploadButton.disabled = true;
            uploadButton.textContent = "Загрузка…";
            try {
                // Unique icon name for this item: the uploaded PNG is stored by the
                // server under Item_<fresh>.png on save, never overwriting a shared icon.
                const fresh = await uniqueIconName(uniqueName);
                const result = await importIcon(file, `Item_${fresh}.png`);
                updatePendingMeta(result.pending);
                syncPendingIcons(result.pending);
                entry.iconName = result.iconName;
                nameInput.value = result.iconName;
                markDirty();
                refreshIcon(result.warning
                    ? `Файл загружен (${result.warning}); будет сохранён как Item_${result.iconName}.png.`
                    : `Файл загружен; будет сохранён как Item_${result.iconName}.png (уникально для предмета).`);
            } catch (error) {
                refreshIcon(`Не удалось загрузить иконку: ${error.message}`);
            } finally {
                uploadButton.disabled = false;
                uploadButton.textContent = "Загрузить новый PNG для предмета…";
            }
        });
    }

    async function uniqueIconName(baseName) {
        const base = bstate().base;
        const taken = new Set([
            ...(base.data.icons ?? []).map((file) => file.replace(/^Item_/, "").replace(/\.png$/i, "")),
            ...(base.data.translations?.itemName ? [] : []),
            ...(meta().pendingMeta?.icons ?? []).map((icon) => icon.token),
        ]);
        if (!taken.has(baseName)) return baseName;
        let counter = 2;
        while (taken.has(`${baseName}${counter}`)) counter += 1;
        return `${baseName}${counter}`;
    }

    function renderModelBlock(container, entry) {
        if (!["weapon", "mod", "body", "magazine", "battery", "ammo", "station", "carrier"].includes(entry.kind)) return;
        const base = bstate().base;
        const options = meta().options ?? {};
        const path = `${itemPath(entry)}.model`;
        const resolved = base.modelInfo?.[entry.key] ?? null;
        const group = document.createElement("div");
        group.className = "span2 localized-group model-editor";
        group.dataset.fieldKey = path;
        const caption = document.createElement("span");
        caption.className = "group-caption";
        caption.textContent = "3D-модель";
        const hint = document.createElement("span");
        hint.className = "field-hint";
        hint.textContent = " Необязательно. reuse — модель base game или базы; «Другая текстура / scale / attachment» создаёт модель IgstrelBase_<ScriptName> на том же mesh; FBX сохраняется в common/media/models_X/NizshiyIgstrel/. Для FBX и своей модели доступны выбор PNG-текстуры, scale и attachment world (offset/rotate). Для оружия WeaponSprite синхронизируется с моделью автоматически.";
        caption.append(hint);
        group.append(caption);

        const enableLabel = document.createElement("label");
        enableLabel.className = "checkbox";
        const enableInput = document.createElement("input");
        enableInput.type = "checkbox";
        enableInput.checked = entry.model !== null && entry.model !== undefined;
        enableLabel.append(enableInput, document.createTextNode(" Добавить 3D-модель"));
        group.append(enableLabel);

        const body = document.createElement("div");
        body.className = "model-body";
        group.append(body);
        const errorBox = document.createElement("div");
        errorBox.className = "model-error hidden";
        group.append(errorBox);
        const resolvedInfo = document.createElement("span");
        resolvedInfo.className = "field-hint model-resolved";
        group.append(resolvedInfo);

        const showError = (message) => {
            errorBox.textContent = message ?? "";
            errorBox.classList.toggle("hidden", !message);
        };
        const currentModel = () => (entry.model && typeof entry.model === "object" ? entry.model : null);

        // --- source mode ---
        const modeRow = document.createElement("div");
        modeRow.className = "model-row";
        const modeLabel = document.createElement("span");
        modeLabel.className = "model-label";
        modeLabel.textContent = "Источник модели";
        const modeSelect = document.createElement("select");
        for (const [value, text] of [["reuse", "Reuse: существующая модель base game или базы"], ["file", "Новый FBX (models_X/NizshiyIgstrel)"]]) {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = text;
            modeSelect.append(option);
        }
        modeRow.append(modeLabel, modeSelect);
        body.append(modeRow);

        // --- reuse ---
        const reuseControls = document.createElement("div");
        reuseControls.className = "model-row";
        const reuseLabel = document.createElement("span");
        reuseLabel.className = "model-label";
        reuseLabel.textContent = "Модель (reuse) — base game или база";
        const reuseRow = document.createElement("div");
        reuseRow.className = "row model-file-row";
        const reuseSelect = document.createElement("select");
        const reuseSearch = document.createElement("input");
        reuseSearch.type = "search";
        reuseSearch.placeholder = "поиск модели…";
        reuseRow.append(reuseSelect, reuseSearch);
        const reuseHint = document.createElement("span");
        reuseHint.className = "field-hint";
        reuseControls.append(reuseLabel, reuseRow, reuseHint);
        body.append(reuseControls);

        // --- texture / scale / attachment (also available for a new FBX) ---
        const overrideBox = document.createElement("div");
        overrideBox.className = "model-row model-overrides";
        const overrideLabel = document.createElement("label");
        overrideLabel.className = "checkbox";
        const overrideToggle = document.createElement("input");
        overrideToggle.type = "checkbox";
        overrideLabel.append(overrideToggle, document.createTextNode(" Другая текстура / scale / attachment (новая модель на основе mesh этой)"));
        const overrideHint = document.createElement("span");
        overrideHint.className = "field-hint";

        // Texture chooser (visible for file models and enabled overrides).
        const textureGroup = document.createElement("div");
        textureGroup.className = "model-sub";
        const textureLabel = document.createElement("span");
        textureLabel.className = "model-label";
        textureLabel.textContent = "Текстура (PNG)";
        const textureRow = document.createElement("div");
        textureRow.className = "row model-texture-row";
        const textureSelect = document.createElement("select");
        const uploadTextureButton = document.createElement("button");
        uploadTextureButton.type = "button";
        uploadTextureButton.textContent = "Загрузить PNG…";
        const uploadTextureInput = document.createElement("input");
        uploadTextureInput.type = "file";
        uploadTextureInput.accept = ".png,image/png";
        uploadTextureInput.className = "hidden";
        textureRow.append(textureSelect, uploadTextureButton, uploadTextureInput);
        const texturePreview = document.createElement("img");
        texturePreview.className = "texture-preview hidden";
        texturePreview.alt = "";
        const textureHint = document.createElement("span");
        textureHint.className = "field-hint";
        textureHint.textContent = "Пусто — текстура из FBX/исходной модели (если доступна) или материалы FBX; выбранный PNG сохраняется в common/media/textures/NizshiyIgstrel/.";
        textureGroup.append(textureLabel, textureRow, texturePreview, textureHint);

        // Scale.
        const scaleGroup = document.createElement("div");
        scaleGroup.className = "model-sub";
        const scaleLabel = document.createElement("span");
        scaleLabel.className = "model-label";
        scaleLabel.textContent = "Масштаб (scale)";
        const scaleInput = numberInput(undefined, { min: 0.0001, step: 0.01 });
        scaleInput.placeholder = "например 0.4 (пусто — как в исходной модели)";
        scaleGroup.append(scaleLabel, scaleInput);

        // Structured attachment world (offset/rotate) + raw JSON for the rest.
        const attachmentGroup = document.createElement("div");
        attachmentGroup.className = "model-sub";
        const attachmentLabel = document.createElement("span");
        attachmentLabel.className = "model-label";
        attachmentLabel.textContent = "attachment world (положение модели в мире)";
        const makeAxisRow = (captionText, inputs) => {
            const wrap = document.createElement("div");
            wrap.className = "model-vec";
            const caption = document.createElement("span");
            caption.className = "field-hint";
            caption.textContent = captionText;
            const row = document.createElement("div");
            row.className = "row model-vec-row";
            inputs.forEach((input, index) => {
                const label = document.createElement("label");
                label.className = "model-axis";
                const axis = document.createElement("span");
                axis.textContent = ["X", "Y", "Z"][index];
                label.append(axis, input);
                row.append(label);
            });
            wrap.append(caption, row);
            return wrap;
        };
        const worldOffsetInputs = [0, 1, 2].map(() => numberInput(undefined, { step: 0.01 }));
        const worldRotateInputs = [0, 1, 2].map(() => numberInput(undefined, { step: 0.01 }));
        const worldOffsetRow = makeAxisRow("offset (offset = X Y Z)", worldOffsetInputs);
        const worldRotateRow = makeAxisRow("rotate (rotate = X Y Z)", worldRotateInputs);
        const attWorldHint = document.createElement("span");
        attWorldHint.className = "field-hint";
        attWorldHint.textContent = "Заполните все три координаты для offset/rotate; пустые поля не пишутся. Для M16/другого оружия на земле часто нужен rotate 180 0 180.";
        const attInput = document.createElement("textarea");
        attInput.rows = 2;
        attInput.spellcheck = false;
        attInput.placeholder = 'Дополнительно: attachment JSON, например {"world":{"offset":[0,0.1,0],"rotate":[180,0,180]}}';
        const attJsonLabel = document.createElement("span");
        attJsonLabel.className = "field-hint";
        attJsonLabel.textContent = "attachment JSON (все крепления; синхронизируется с полями world)";
        attachmentGroup.append(
            attachmentLabel,
            worldOffsetRow,
            worldRotateRow,
            attWorldHint,
            attJsonLabel,
            attInput,
        );

        overrideBox.append(overrideLabel, overrideHint, textureGroup, scaleGroup, attachmentGroup);
        body.append(overrideBox);

        // --- file (new FBX) ---
        const fileControls = document.createElement("div");
        fileControls.className = "model-row";
        const fileLabel = document.createElement("span");
        fileLabel.className = "model-label";
        fileLabel.textContent = "FBX-файл";
        const fileRow = document.createElement("div");
        fileRow.className = "row model-file-row";
        const fileSelect = document.createElement("select");
        const uploadModelButton = document.createElement("button");
        uploadModelButton.type = "button";
        uploadModelButton.textContent = "Загрузить FBX…";
        const uploadModelInput = document.createElement("input");
        uploadModelInput.type = "file";
        uploadModelInput.accept = ".fbx";
        uploadModelInput.className = "hidden";
        fileRow.append(fileSelect, uploadModelButton, uploadModelInput);
        const fileHint = document.createElement("span");
        fileHint.className = "field-hint model-file-hint";
        fileControls.append(fileLabel, fileRow, fileHint);
        body.append(fileControls);

        // --- target ---
        const targetRow = document.createElement("div");
        targetRow.className = "model-row";
        const targetLabel = document.createElement("span");
        targetLabel.className = "model-label";
        targetLabel.textContent = "Привязка модели";
        const targetLine = document.createElement("div");
        targetLine.className = "row";
        const targetSelect = document.createElement("select");
        for (const [value, text] of [["static", "StaticModel"], ["world", "WorldStaticModel"]]) {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = text;
            targetSelect.append(option);
        }
        const bothLabel = document.createElement("label");
        bothLabel.className = "checkbox";
        const bothInput = document.createElement("input");
        bothInput.type = "checkbox";
        bothLabel.append(bothInput, document.createTextNode(" использовать для обоих (StaticModel + WorldStaticModel)"));
        targetLine.append(targetSelect, bothLabel);
        targetRow.append(targetLabel, targetLine);
        body.append(targetRow);

        const optionsWithPending = () => {
            const pendingMeta = meta().pendingMeta ?? { models: [], textures: [], icons: [] };
            const modelNames = [...(options.baseModels ?? []), ...(base.data.modelScript ?? []).map((m) => m.name)];
            const pendingModels = (pendingMeta.models ?? []).map((m) => m.token);
            const textureFiles = [...new Set([
                ...(options.textureFiles ?? []).map((f) => f.file),
                ...(pendingMeta.textures ?? []).map((t) => t.token),
            ])];
            const pendingTextureTokens = new Set((pendingMeta.textures ?? []).map((t) => t.token));
            const modelTextureHints = {};
            for (const file of options.modelFiles ?? []) modelTextureHints[file.file] = file.textureNames ?? [];
            for (const model of pendingMeta.models ?? []) modelTextureHints[model.token] = model.textureNames ?? [];
            return { modelNames, pendingModels, textureFiles, pendingTextureTokens, modelTextureHints };
        };

        let sourceDef = null;
        let overrideEditing = null;

        const resolveSourceDef = (m) => {
            if (!m || typeof m.file === "string") return null;
            const baseGameDefs = meta().meta?.baseModelDefs ?? {};
            const baseScriptDefs = meta().meta?.baseScriptModelDefs ?? {};
            // Prefer the block parsed from the current base state: meta snapshots
            // can lag behind a save until the page is reloaded.
            const findScriptDef = (name) => {
                const fresh = (base.data.modelScript ?? []).find((block) => block.name === name);
                if (fresh) return fresh;
                return Object.hasOwn(baseScriptDefs, name) ? baseScriptDefs[name] : null;
            };
            if (Object.hasOwn(baseGameDefs, m.reuse ?? "")) {
                const [, texture, scale, attachments] = baseGameDefs[m.reuse];
                return {
                    texture: texture || null,
                    scale: scale || null,
                    attachments: normalizeAttachmentMap(attachments),
                };
            }
            const ownBlockName = `IgstrelBase_${entry.scriptName ?? entry.key}`;
            if (m.reuse === ownBlockName) {
                const ownDef = findScriptDef(ownBlockName);
                if (ownDef) {
                    return {
                        texture: ownDef.texture ?? null,
                        scale: ownDef.scale ?? null,
                        attachments: normalizeAttachmentMap(ownDef.attachments),
                    };
                }
            }
            return null;
        };

        const effectiveAttachments = () => {
            const m = currentModel();
            const merged = { ...(sourceDef?.attachments ?? {}) };
            if (m?.attachment && typeof m.attachment === "object" && !Array.isArray(m.attachment)) {
                Object.assign(merged, normalizeAttachmentMap(m.attachment));
            }
            return merged;
        };

        const setWorldInputs = (attachment) => {
            const values = readWorldAttachment(attachment);
            for (let i = 0; i < 3; i += 1) {
                worldOffsetInputs[i].value = values.offset[i] === null ? "" : String(values.offset[i]);
                worldRotateInputs[i].value = values.rotate[i] === null ? "" : String(values.rotate[i]);
            }
            for (const input of [...worldOffsetInputs, ...worldRotateInputs]) input.classList.remove("invalid");
        };

        const syncAttachmentTextarea = () => {
            const merged = effectiveAttachments();
            attInput.value = Object.keys(merged).length > 0 ? JSON.stringify(merged) : "";
            attInput.classList.remove("invalid");
        };

        const refresh = () => {
            const m = currentModel();
            body.classList.toggle("hidden", m === null);
            enableInput.checked = m !== null;
            if (m === null) {
                sourceDef = null;
                resolvedInfo.textContent = "";
                return;
            }
            const { modelNames, pendingModels, textureFiles, pendingTextureTokens, modelTextureHints } = optionsWithPending();
            const isFile = typeof m.file === "string";
            modeSelect.value = isFile ? "file" : "reuse";
            fileControls.classList.toggle("hidden", !isFile);
            reuseControls.classList.toggle("hidden", isFile);
            const baseGameDefs = meta().meta?.baseModelDefs ?? {};
            const isBaseGame = !isFile && Object.hasOwn(baseGameDefs, m.reuse ?? "");
            const ownBlockName = `IgstrelBase_${entry.scriptName ?? entry.key}`;
            const isOwnBlock = !isFile && m.reuse === ownBlockName;
            sourceDef = resolveSourceDef(m);
            overrideBox.classList.toggle("hidden", !isFile && !m.reuse);
            overrideLabel.classList.toggle("hidden", isFile);
            overrideToggle.disabled = !isFile && !isBaseGame && !isOwnBlock;
            const fill = (select, values, selected, emptyText) => {
                select.innerHTML = "";
                const empty = document.createElement("option");
                empty.value = "";
                empty.textContent = emptyText;
                select.append(empty);
                for (const value of values) {
                    const node = document.createElement("option");
                    node.value = value;
                    node.textContent = value;
                    select.append(node);
                }
                if (selected && !values.includes(selected)) {
                    const custom = document.createElement("option");
                    custom.value = selected;
                    custom.textContent = `(нет в списке) ${selected}`;
                    select.append(custom);
                }
                select.value = selected ?? "";
            };
            // Reuse search filtering
            const query = reuseSearch.value.trim().toLowerCase();
            const shownModels = query === "" ? modelNames : modelNames.filter((name) => name.toLowerCase().includes(query));
            fill(reuseSelect, shownModels, m.reuse ?? "", "— выберите модель —");
            fill(fileSelect, pendingModels, isFile ? m.file : "", "— загрузите или выберите FBX —");

            const hasOverrides = m.texture !== undefined || m.scale !== undefined || m.attachment !== undefined;
            const editingOverride = isFile
                ? true
                : (overrideEditing === null ? (hasOverrides || isOwnBlock) : overrideEditing);
            overrideToggle.checked = editingOverride;
            overrideHint.textContent = isFile
                ? "Новый FBX: имя модели IgstrelBase_<ScriptName>, mesh NizshiyIgstrel/<имя файла>. Текстура, scale и attachment world задаются ниже."
                : isBaseGame
                    ? "Модель base game. Без переопределений используется как есть; с переопределениями создаётся IgstrelBase_<ScriptName> с тем же mesh."
                    : isOwnBlock
                        ? "Собственная модель предмета IgstrelBase_<ScriptName>: переопределения меняют её блок в igstrel_models.txt."
                        : "Модель базы или чужая модель: используется как есть; переопределения доступны только для моделей base game и собственной модели предмета.";
            const showOverrideInputs = isFile || editingOverride;
            const overridesEnabled = showOverrideInputs;
            textureGroup.classList.toggle("hidden", !showOverrideInputs);
            scaleGroup.classList.toggle("hidden", !showOverrideInputs);
            attachmentGroup.classList.toggle("hidden", !showOverrideInputs);
            fill(textureSelect, textureFiles, m.texture ?? "", isFile
                ? "— автоматически (PNG из FBX или материалы FBX) —"
                : "— без переопределения (как в исходной модели) —");
            textureSelect.disabled = !overridesEnabled;
            scaleInput.disabled = !overridesEnabled;
            attInput.disabled = !overridesEnabled;
            for (const input of [...worldOffsetInputs, ...worldRotateInputs]) input.disabled = !overridesEnabled;
            scaleInput.value = m.scale !== undefined ? String(m.scale)
                : (sourceDef?.scale ? String(sourceDef.scale) : "");
            const mergedAttachments = effectiveAttachments();
            attInput.value = Object.keys(mergedAttachments).length > 0 ? JSON.stringify(mergedAttachments) : "";
            attInput.classList.remove("invalid");
            setWorldInputs(mergedAttachments);
            if (!isFile && isOwnBlock && m.texture === undefined && sourceDef?.texture) {
                const base = String(sourceDef.texture).split("/").pop();
                const matched = textureFiles.find((file) => file.split("/").pop().replace(/\.png$/i, "") === base.replace(/\.png$/i, ""));
                textureSelect.value = matched ?? "";
            }
            const shownTexture = textureSelect.value;
            const showPreview = showOverrideInputs && Boolean(shownTexture);
            texturePreview.classList.toggle("hidden", !showPreview);
            if (showPreview) {
                const previewFile = pendingTextureTokens.has(shownTexture) ? `pending:${shownTexture}` : shownTexture;
                texturePreview.onerror = () => { texturePreview.classList.add("hidden"); };
                texturePreview.src = `/api/base/texture?file=${encodeURIComponent(previewFile)}&t=${Date.now()}`;
            } else {
                texturePreview.removeAttribute("src");
            }
            const targets = m.target ?? "both";
            bothInput.checked = targets === "both";
            targetSelect.value = targets === "world" ? "world" : "static";
            targetSelect.disabled = bothInput.checked;
            if (isFile) {
                const names = modelTextureHints[m.file] ?? [];
                fileHint.textContent = names.length > 0
                    ? `FBX ссылается на текстуру: ${names.join(", ")}. Выберите/загрузите PNG в «Текстура (PNG)» или оставьте пусто — подходящий загруженный PNG подключится автоматически.`
                    : "FBX не содержит ссылки на PNG: можно оставить текстуру пустой (материалы FBX) или выбрать/загрузить PNG в «Текстура (PNG)».";
            } else {
                fileHint.textContent = "";
            }
            if (resolved) {
                const parts = [];
                if (resolved.createBlock) parts.push(`новая модель ${resolved.blockName}`);
                if (resolved.staticModel) parts.push(`StaticModel = ${resolved.staticModel}`);
                if (resolved.worldStaticModel) parts.push(`WorldStaticModel = ${resolved.worldStaticModel}`);
                if (resolved.weaponSprite) parts.push(`WeaponSprite = ${resolved.weaponSprite}`);
                resolvedInfo.textContent = parts.length > 0 ? `Итог: ${parts.join(" · ")}` : "";
            } else {
                resolvedInfo.textContent = "";
            }
            if (resolved?.createBlock) {
                const block = (base.modelPlans?.blocks ?? []).find((b) => b.name === resolved.blockName);
                if (block) {
                    resolvedInfo.textContent += ` (mesh ${block.mesh}${block.texture ? `, texture ${block.texture}` : ""})`;
                }
            }
        };

        enableInput.addEventListener("change", () => {
            showError(null);
            if (enableInput.checked) {
                entry.model = { target: "both", reuse: "" };
                overrideEditing = null;
                markDirty();
                refresh();
            } else {
                entry.model = null;
                markDirty();
                refresh();
            }
        });
        modeSelect.addEventListener("change", () => {
            const m = currentModel();
            if (!m) return;
            showError(null);
            overrideEditing = null;
            if (modeSelect.value === "file") {
                delete m.reuse; delete m.texture; delete m.scale; delete m.attachment;
                m.file = "";
            } else {
                delete m.file; delete m.texture; delete m.scale; delete m.attachment;
                m.reuse = "";
            }
            markDirty();
            refresh();
        });
        reuseSearch.addEventListener("input", refresh);
        reuseSelect.addEventListener("change", () => {
            const m = currentModel();
            if (!m) return;
            if (reuseSelect.value === "" && m.reuse) return;
            m.reuse = reuseSelect.value;
            overrideEditing = null;
            delete m.texture; delete m.scale; delete m.attachment;
            markDirty();
            refresh();
        });
        overrideToggle.addEventListener("change", () => {
            const m = currentModel();
            if (!m) return;
            overrideEditing = overrideToggle.checked;
            if (!overrideToggle.checked) {
                delete m.texture; delete m.scale; delete m.attachment;
                showError(null);
                attInput.classList.remove("invalid");
            }
            markDirty();
            refresh();
        });
        textureSelect.addEventListener("change", () => {
            const m = currentModel();
            if (!m) return;
            if (textureSelect.value === "") delete m.texture;
            else m.texture = textureSelect.value;
            markDirty();
            refresh();
        });
        scaleInput.addEventListener("input", () => {
            const m = currentModel();
            if (!m) return;
            const value = readNumber(scaleInput);
            if (value === null) {
                delete m.scale;
                markDirty();
            } else if (value > 0) {
                m.scale = value;
                markDirty();
            }
        });
        attInput.addEventListener("input", () => {
            const m = currentModel();
            if (!m) return;
            const raw = attInput.value.trim();
            if (raw === "") {
                delete m.attachment;
                attInput.classList.remove("invalid");
                showError(null);
                setWorldInputs(effectiveAttachments());
                markDirty();
                return;
            }
            try {
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("нужен объект { имя: { ... } }");
                m.attachment = parsed;
                attInput.classList.remove("invalid");
                showError(null);
                setWorldInputs(effectiveAttachments());
                markDirty();
            } catch (error) {
                attInput.classList.add("invalid");
                showError(`attachment: некорректный JSON (${error.message})`);
            }
        });
        const onWorldInput = () => {
            const m = currentModel();
            if (!m) return;
            const offset = worldOffsetInputs.map(readNumber);
            const rotate = worldRotateInputs.map(readNumber);
            const base = normalizeAttachmentMap(m.attachment ?? {});
            if (!base.world && sourceDef?.attachments?.world) {
                base.world = normalizeAttachmentSpec(sourceDef.attachments.world);
            }
            const result = updateWorldAttachment(base, { offset, rotate });
            if (!result.ok) {
                const markPartial = (inputs) => {
                    const nums = inputs.map(readNumber);
                    const any = nums.some((value) => value !== null);
                    const allNumbers = nums.every((value) => value !== null && !Number.isNaN(value));
                    for (const input of inputs) input.classList.toggle("invalid", any && !allNumbers);
                };
                markPartial(worldOffsetInputs);
                markPartial(worldRotateInputs);
                showError(result.error);
                return;
            }
            for (const input of [...worldOffsetInputs, ...worldRotateInputs]) input.classList.remove("invalid");
            showError(null);
            if (result.attachment === undefined) delete m.attachment;
            else m.attachment = result.attachment;
            syncAttachmentTextarea();
            markDirty();
        };
        for (const input of [...worldOffsetInputs, ...worldRotateInputs]) {
            input.addEventListener("input", onWorldInput);
        }
        fileSelect.addEventListener("change", () => {
            const m = currentModel();
            if (!m) return;
            m.file = fileSelect.value;
            markDirty();
            refresh();
        });
        uploadModelButton.addEventListener("click", () => { uploadModelInput.value = ""; uploadModelInput.click(); });
        uploadModelInput.addEventListener("change", async () => {
            const file = uploadModelInput.files?.[0];
            if (!file) return;
            showError(null);
            uploadModelButton.disabled = true;
            uploadModelButton.textContent = "Загрузка…";
            try {
                const result = await importAsset("model", file);
                updatePendingMeta(result.pending);
                const m = currentModel();
                if (m) m.file = result.token;
                else entry.model = { target: "both", file: result.token };
                markDirty();
                refresh();
            } catch (error) {
                showError(`Не удалось загрузить FBX: ${error.message}`);
            } finally {
                uploadModelButton.disabled = false;
                uploadModelButton.textContent = "Загрузить FBX…";
            }
        });
        uploadTextureButton.addEventListener("click", () => { uploadTextureInput.value = ""; uploadTextureInput.click(); });
        uploadTextureInput.addEventListener("change", async () => {
            const file = uploadTextureInput.files?.[0];
            if (!file) return;
            showError(null);
            uploadTextureButton.disabled = true;
            uploadTextureButton.textContent = "Загрузка…";
            try {
                const result = await importAsset("texture", file);
                updatePendingMeta(result.pending);
                const m = currentModel();
                if (m) {
                    if (!m.file && !m.reuse) m.reuse = "";
                    overrideEditing = true;
                    m.texture = result.token;
                }
                markDirty();
                refresh();
            } catch (error) {
                showError(`Не удалось загрузить PNG: ${error.message}`);
            } finally {
                uploadTextureButton.disabled = false;
                uploadTextureButton.textContent = "Загрузить PNG…";
            }
        });
        targetSelect.addEventListener("change", () => {
            const m = currentModel();
            if (!m || bothInput.checked) return;
            m.target = targetSelect.value;
            markDirty();
        });
        bothInput.addEventListener("change", () => {
            const m = currentModel();
            if (!m) return;
            m.target = bothInput.checked ? "both" : targetSelect.value;
            targetSelect.disabled = bothInput.checked;
            markDirty();
        });

        refresh();
        container.append(group);
    }

    function renderTranslationsBlock(container, entry) {
        if (entry.nameKey) {
            renderLocalizedPair(container, {
                label: "Название предмета (ItemName)",
                value: {
                    ru: bstate().base.data.translations.itemName.ru[entry.nameKey] ?? "",
                    en: bstate().base.data.translations.itemName.en[entry.nameKey] ?? "",
                },
                path: `${itemPath(entry)}.name`,
                onChange: (next) => {
                    bstate().base.data.translations.itemName.ru[entry.nameKey] = next.ru;
                    bstate().base.data.translations.itemName.en[entry.nameKey] = next.en;
                    entry.name = { ru: next.ru, en: next.en };
                    markDirty();
                },
            });
        }
        const igUiPairs = entry.kind === "mod"
            ? [["name", entry.nameKeyIgUi, "Название мода (IG_UI)", false], ["desc", entry.descKeyIgUi, "Описание мода (IG_UI)", true]]
            : entry.kind === "body"
                ? [["name", entry.nameKeyIgUi, "Название корпуса (IG_UI)", false]]
                : [];
        for (const [role, key, label, multiline] of igUiPairs) {
            if (!key) continue;
            for (const lang of ["ru", "en"]) {
                if (bstate().base.data.translations.igUi[lang][key] === undefined) bstate().base.data.translations.igUi[lang][key] = "";
            }
            renderLocalizedPair(container, {
                label: `${label} · ${key}`,
                value: {
                    ru: bstate().base.data.translations.igUi.ru[key] ?? "",
                    en: bstate().base.data.translations.igUi.en[key] ?? "",
                },
                path: `${itemPath(entry)}.igUi.${role}`,
                multiline,
                onChange: (next) => {
                    bstate().base.data.translations.igUi.ru[key] = next.ru;
                    bstate().base.data.translations.igUi.en[key] = next.en;
                    markDirty();
                },
            });
        }
    }

    function renderIgUiPair(container, key, label, path) {
        if (!key) return;
        for (const lang of ["ru", "en"]) {
            if (bstate().base.data.translations.igUi[lang][key] === undefined) bstate().base.data.translations.igUi[lang][key] = "";
        }
        renderLocalizedPair(container, {
            label: `${label} · ${key}`,
            value: {
                ru: bstate().base.data.translations.igUi.ru[key] ?? "",
                en: bstate().base.data.translations.igUi.en[key] ?? "",
            },
            path,
            onChange: (next) => {
                bstate().base.data.translations.igUi.ru[key] = next.ru;
                bstate().base.data.translations.igUi.en[key] = next.en;
                markDirty();
            },
        });
    }

    /* ------------------------------ script sections ------------------------------ */

    function renderScriptSections(container, entry) {
        const metaInfo = meta().meta ?? {};
        const isWeapon = entry.kind === "weapon";
        const registry = isWeapon ? (metaInfo.weaponScriptFields ?? {}) : (metaInfo.partScriptFields ?? {});
        const sections = [
            { id: "main", title: "Основное" },
            { id: "media", title: "Медиа" },
            { id: "other", title: "Прочее" },
        ];
        const defaultOpen = { main: true, media: false, other: false };
        for (const section of sections) {
            const details = document.createElement("details");
            details.className = "form-section";
            details.dataset.section = `script-${section.id}`;
            const saved = state.baseOpenSections?.[`${entry.key}:${section.id}`];
            details.open = saved !== undefined ? saved : defaultOpen[section.id];
            const summary = document.createElement("summary");
            const name = document.createElement("span");
            name.className = "section-name";
            name.textContent = `Скрипт: ${section.title}`;
            summary.append(name);
            details.append(summary);
            details.addEventListener("toggle", () => {
                state.baseOpenSections = state.baseOpenSections ?? {};
                state.baseOpenSections[`${entry.key}:${section.id}`] = details.open;
            });
            const body = document.createElement("div");
            body.className = "form form-grid section-body";
            details.append(body);
            const keys = entry.scriptOrder.filter((key) => {
                if (key === "Icon") return false;
                const descriptor = registry[key];
                if (descriptor) return (descriptor.section ?? "main") === section.id;
                return section.id === "other";
            });
            if (keys.length === 0) {
                const empty = document.createElement("div");
                empty.className = "field-hint span2";
                empty.textContent = "Нет полей в этом разделе.";
                body.append(empty);
            }
            for (const key of keys) {
                const descriptor = registry[key];
                const type = entry.scriptTypes?.[key] ?? typeof entry.script?.[key];
                const fieldPath = `${itemPath(entry)}.script.${key}`;
                if (!descriptor) {
                    // Unknown script key: ordinary input matching its runtime type.
                    const kind = type === "boolean" ? "boolean" : type === "number" ? "number" : "string";
                    renderScriptField(body, entry, key, { kind, label: key, section: "other" }, fieldPath);
                } else {
                    renderScriptField(body, entry, key, descriptor, fieldPath);
                }
            }
            container.append(details);
        }
    }

    function renderScriptField(container, entry, key, descriptor, path) {
        const value = entry.script?.[key];
        const type = entry.scriptTypes?.[key] ?? typeof value;
        if (descriptor.kind === "boolean" || type === "boolean") {
            renderBool(container, {
                label: descriptor.label, value, path, hint: descriptor.hint, tooltip: descriptor.tooltip ?? null,
                onChange: (next) => {
                    entry.script[key] = next;
                    entry.scriptTypes[key] = "boolean";
                    markDirty();
                },
            });
            return;
        }
        if (descriptor.kind === "integer" || descriptor.kind === "number") {
            renderNumber(container, {
                label: descriptor.label, value, path,
                descriptor: { ...descriptor, integer: descriptor.kind === "integer" || descriptor.integer === true },
                onChange: (next) => {
                    entry.script[key] = Number.isInteger(next) && descriptor.kind !== "number" ? next : next;
                    entry.scriptTypes[key] = "number";
                    markDirty();
                },
            });
            return;
        }
        if (descriptor.kind === "select" && Array.isArray(descriptor.options)) {
            renderSelect(container, {
                label: descriptor.label, value, path, options: descriptor.options, allowEmpty: true,
                hint: descriptor.hint, tooltip: descriptor.tooltip ?? null,
                onChange: (next) => {
                    if (next === undefined) delete entry.script[key];
                    else entry.script[key] = next;
                    markDirty();
                },
            });
            return;
        }
        renderText(container, {
            label: descriptor.label, value, path, hint: descriptor.hint, tooltip: descriptor.tooltip ?? null,
            onChange: (next) => {
                entry.script[key] = next;
                entry.scriptTypes[key] = "identifier";
                markDirty();
            },
        });
    }

    /* ------------------------------ special entities ------------------------------ */

    function renderCaliberForm(container, entry) {
        const base = bstate().base;
        const entity = base.data.calibers[entry.id];
        const descriptors = meta().meta?.entityFields?.caliber ?? {};
        for (const [key, descriptor] of Object.entries(descriptors)) {
            renderDescriptor(container, {
                entity, key, descriptor, path: `calibers.${entry.id}.${key}`,
                onChange: () => markDirty(),
            });
        }
        renderIgUiPair(container, entity.nameKey, "Название калибра (IG_UI)", `calibers.${entry.id}.nameKey`);
    }

    function renderAmmoTypeForm(container, entry) {
        const base = bstate().base;
        const entity = base.data.ammoTypes[entry.id];
        const descriptors = meta().meta?.entityFields?.ammoType ?? {};
        for (const [key, descriptor] of Object.entries(descriptors)) {
            if (key === "extends") {
                renderSelect(container, {
                    label: descriptor.label, value: entity.extends,
                    path: `ammoTypes.${entry.id}.extends`,
                    options: (meta().options?.ammoTypes ?? []).filter((id) => id !== entry.id),
                    allowEmpty: true, emptyLabel: "— не наследовать (базовые значения) —",
                    onChange: (next) => {
                        if (next === undefined) delete entity.extends;
                        else entity.extends = next;
                        markDirty();
                    },
                });
            } else {
                renderDescriptor(container, {
                    entity, key, descriptor, path: `ammoTypes.${entry.id}.${key}`,
                    onChange: () => markDirty(),
                });
            }
        }
        renderIgUiPair(container, entity.nameKey, "Название типа патронов (IG_UI)", `ammoTypes.${entry.id}.nameKey`);
    }

    function renderEconomyForm(container) {
        const base = bstate().base;
        const data = base.data;
        const descriptors = meta().meta?.entityFields?.economy ?? {};
        for (const [key, descriptor] of Object.entries(descriptors)) {
            renderNumber(container, {
                label: descriptor.label, value: data.economyScalars?.[key], path: `economy.${key}`,
                descriptor, onChange: (next) => {
                    data.economyScalars[key] = next;
                    markDirty();
                },
            });
        }
        const title = document.createElement("div");
        title.className = "section-title span2";
        title.textContent = "Каталог станции (покупка)";
        container.append(title);
        (data.catalog ?? []).forEach((item, index) => {
            const row = document.createElement("div");
            row.className = "span2 base-catalog-row";
            row.dataset.fieldKey = `catalog.${index}`;
            const code = document.createElement("code");
            code.className = "base-catalog-item";
            code.textContent = item.itemType;
            code.title = item.itemType;
            const category = document.createElement("input");
            category.type = "text";
            category.value = item.category ?? "";
            category.placeholder = "категория";
            category.title = "Категория: weapon, mod, body, magazine, ammo, battery, attachment, station";
            category.addEventListener("input", () => {
                item.category = category.value.trim();
                markDirty();
            });
            const price = numberInput(item.price, { min: 1, step: 1, integer: true });
            price.title = "Цена покупки, кр.";
            price.addEventListener("input", () => {
                const value = readNumber(price);
                if (value === null || Number.isNaN(value)) {
                    price.classList.add("invalid");
                    return;
                }
                price.classList.remove("invalid");
                item.price = value;
                markDirty();
            });
            row.append(code, category, price);
            container.append(row);
        });
    }

    function renderConfigForm(container) {
        const data = bstate().base.data;
        const descriptors = meta().meta?.entityFields?.config ?? {};
        const known = new Set(Object.keys(descriptors));
        for (const [key, descriptor] of Object.entries(descriptors)) {
            if (data.configScalars?.[key] === undefined) continue;
            const path = `config.${key}`;
            if (descriptor.kind === "boolean") {
                renderBool(container, {
                    label: descriptor.label, value: data.configScalars[key], path,
                    onChange: (next) => { data.configScalars[key] = next; markDirty(); },
                });
            } else if (descriptor.kind === "number" || descriptor.kind === "integer") {
                renderNumber(container, {
                    label: descriptor.label, value: data.configScalars[key], path,
                    descriptor: { ...descriptor, integer: descriptor.kind === "integer" },
                    onChange: (next) => { data.configScalars[key] = next; markDirty(); },
                });
            } else {
                renderText(container, {
                    label: descriptor.label, value: data.configScalars[key], path,
                    onChange: (next) => { data.configScalars[key] = next; markDirty(); },
                });
            }
        }
        const rest = Object.entries(data.configScalars ?? {}).filter(([key, value]) => !known.has(key) && typeof value === "string");
        if (rest.length > 0) {
            const title = document.createElement("div");
            title.className = "section-title span2";
            title.textContent = "Служебные строки";
            container.append(title);
            for (const [key] of rest) {
                renderText(container, {
                    label: key, value: data.configScalars[key], path: `config.${key}`, mono: true,
                    onChange: (next) => { data.configScalars[key] = next; markDirty(); },
                });
            }
        }
    }

    function renderTranslationsForm(container) {
        const tr = bstate().base.data.translations;
        const search = document.createElement("input");
        search.type = "search";
        search.placeholder = "Поиск по ключу или тексту (RU/EN)";
        search.style.gridColumn = "1 / -1";
        container.append(search);
        const box = document.createElement("div");
        box.className = "span2 base-translations-list";
        container.append(box);
        const renderList = () => {
            const query = search.value.trim().toLowerCase();
            box.innerHTML = "";
            const keys = [...new Set([...Object.keys(tr.igUi.ru), ...Object.keys(tr.itemName.ru)])];
            let shown = 0;
            for (const key of keys) {
                const inUi = Object.hasOwn(tr.igUi.ru, key);
                const inItem = Object.hasOwn(tr.itemName.ru, key);
                const ru = (inUi ? tr.igUi.ru[key] : tr.itemName.ru[key]) ?? "";
                const en = (inUi ? tr.igUi.en[key] : tr.itemName.en[key]) ?? "";
                if (query !== "" && !key.toLowerCase().includes(query) && !String(ru).toLowerCase().includes(query) && !String(en).toLowerCase().includes(query)) continue;
                shown += 1;
                if (shown > 400) continue;
                const row = document.createElement("div");
                row.className = "base-translation-row";
                row.dataset.fieldKey = `translations.${key}`;
                const code = document.createElement("code");
                code.textContent = key;
                const ruInput = document.createElement("input");
                ruInput.type = "text";
                ruInput.value = ru;
                ruInput.title = "RU";
                const enInput = document.createElement("input");
                enInput.type = "text";
                enInput.value = en;
                enInput.title = "EN";
                const commit = () => {
                    const group = inUi || Object.hasOwn(tr.igUi.en, key) ? tr.igUi : tr.itemName;
                    group.ru[key] = ruInput.value;
                    group.en[key] = enInput.value;
                    markDirty();
                };
                ruInput.addEventListener("input", commit);
                enInput.addEventListener("input", commit);
                row.append(code, ruInput, enInput);
                box.append(row);
            }
            if (shown > 400) {
                const note = document.createElement("div");
                note.className = "field-hint";
                note.textContent = `Показаны первые 400 из ${shown} совпадений — уточните поиск.`;
                box.append(note);
            }
        };
        search.addEventListener("input", renderList);
        renderList();
    }

    /* ------------------------------ editor render ------------------------------ */

    function renderEditor() {
        renderSeq += 1;
        closeAllHelpPopovers();
        for (const pair of translationPairs) pair.dispose();
        translationPairs = [];
        const entry = currentEntry();
        $("baseNoSelection").classList.toggle("hidden", entry !== null);
        $("baseEditor").classList.toggle("hidden", entry === null);
        if (!entry) return;
        $("baseEditorTitle").textContent = `${KIND_TITLES[entry.kind] ?? entry.kind} · ${entryTitle(entry)}`;
        $("baseEditorPath").textContent = entryPathLabel(entry);
        const form = $("baseForm");
        form.innerHTML = "";
        form.className = "form-sections";
        const basic = document.createElement("details");
        basic.className = "form-section";
        basic.dataset.section = "basic";
        basic.open = true;
        const summary = document.createElement("summary");
        const name = document.createElement("span");
        name.className = "section-name";
        name.textContent = KIND_TITLES[entry.kind] ?? entry.kind;
        summary.append(name);
        basic.append(summary);
        const body = document.createElement("div");
        body.className = "form form-grid section-body";
        basic.append(body);
        form.append(basic);

        if (entry.kind === "caliber") { renderCaliberForm(body, entry); return; }
        if (entry.kind === "ammoType") { renderAmmoTypeForm(body, entry); return; }
        if (entry.kind === "economy") { renderEconomyForm(body); return; }
        if (entry.kind === "config") { renderConfigForm(body); return; }
        if (entry.kind === "translations") { renderTranslationsForm(body); return; }

        // Physical items: translations
        renderTranslationsBlock(body, entry);

        // Entity fields (Lua tables / script)
        const base = bstate().base;
        if (entry.kind === "weapon") {
            const platform = base.data.platforms[entry.platformId];
            const descriptors = meta().meta?.entityFields?.weapon ?? {};
            for (const [key, descriptor] of Object.entries(descriptors)) {
                if (key === "itemType") continue;
                renderDescriptor(body, {
                    entity: platform, key, descriptor,
                    path: `${itemPath(entry)}.platform.${key}`,
                    onChange: () => markDirty(),
                });
            }
        } else if (entry.kind === "mod" || entry.kind === "body" || entry.kind === "magazine") {
            const entity = base.data[entry.luaKind]?.[entry.luaKey];
            const descriptors = meta().meta?.entityFields?.[entry.kind] ?? {};
            for (const [key, descriptor] of Object.entries(descriptors)) {
                if (entry.kind === "magazine" && key === "itemType") continue;
                renderDescriptor(body, {
                    entity, key, descriptor,
                    path: `${entry.luaKind}.${entry.luaKey}.params.${key}`.replace(".params.capacity", ".capacity").replace(".params.baseWeight", ".baseWeight"),
                    onChange: () => markDirty(),
                });
            }
        } else if (entry.kind === "battery") {
            const capacity = base.data.batteryCapacities?.[entry.itemType] ?? 0;
            renderNumber(body, {
                label: "Ёмкость, единиц (capacityUnits)", value: capacity / 100,
                path: `${itemPath(entry)}.battery.capacityUnits`, descriptor: { min: 1, step: 1, integer: true },
                onChange: (next) => {
                    const centi = Math.round(next * 100);
                    base.data.batteryCapacities[entry.itemType] = centi;
                    const map = base.data.batteryByCapacity;
                    for (const [cap, itemType] of Object.entries(map)) {
                        if (itemType === entry.itemType) delete map[cap];
                    }
                    map[centi] = entry.itemType;
                    markDirty();
                },
            });
        }

        // Icon + model
        if (entry.kind !== "ammo") renderIconBlock(body, entry);
        renderModelBlock(body, entry);

        // Script fields
        renderScriptSections(body, entry);

        const raw = document.createElement("details");
        raw.className = "extra";
        raw.style.gridColumn = "1 / -1";
        const rawSummary = document.createElement("summary");
        rawSummary.textContent = "Текущие поля скрипта (только чтение)";
        const pre = document.createElement("pre");
        pre.textContent = Object.entries(entry.script ?? {}).map(([k, v]) => `${k} = ${v}`).join("\n");
        raw.append(rawSummary, pre);
        body.append(raw);
    }

    /* ------------------------------ list / issues / files ------------------------------ */

    function renderGroups() {
        const box = $("baseGroups");
        box.innerHTML = "";
        if (!bstate()?.base) return;
        const entries = allEntries();
        for (const group of BASE_GROUPS) {
            const count = entries.filter((entry) => group.kinds.includes(entry.kind)).length;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "base-group-btn";
            button.dataset.baseGroup = group.id;
            button.classList.toggle("active", state.baseGroupFilter === group.id);
            button.classList.toggle("disabled", count === 0);
            const title = document.createElement("span");
            title.textContent = group.title;
            const badge = document.createElement("span");
            badge.className = "base-group-count";
            badge.textContent = String(count);
            button.append(title, badge);
            button.addEventListener("click", () => {
                if (count === 0) return;
                state.baseGroupFilter = group.id;
                const first = entries.find((entry) => group.kinds.includes(entry.kind));
                state.baseSelected = first ? entryKey(first) : null;
                state.basePreviewPath = null;
                $("baseFilePreview").classList.add("hidden");
                renderGroups();
                renderList();
                renderEditor();
            });
            box.append(button);
        }
    }

    function renderList() {
        const list = $("baseList");
        list.innerHTML = "";
        if (!bstate()?.base) return;
        const entries = allEntries();
        const query = $("baseSearch").value.trim().toLowerCase();
        const group = BASE_GROUPS.find((entry) => entry.id === state.baseGroupFilter) ?? BASE_GROUPS[0];
        const filtered = entries.filter((entry) => group.kinds.includes(entry.kind)
            && (query === "" || `${entryKey(entry)} ${entry.id ?? ""} ${entry.scriptName ?? ""} ${entryTitle(entry)} ${entry.itemId ?? ""}`.toLowerCase().includes(query)));
        const byKind = new Map();
        for (const entry of filtered) {
            if (!byKind.has(entry.kind)) byKind.set(entry.kind, []);
            byKind.get(entry.kind).push(entry);
        }
        for (const [kind, kindEntries] of byKind) {
            if (byKind.size > 1) {
                const header = document.createElement("li");
                header.className = "base-list-header";
                header.textContent = `${KIND_TITLES[kind] ?? kind} (${kindEntries.length})`;
                list.append(header);
            }
            for (const entry of kindEntries) {
                const key = entryKey(entry);
                const li = document.createElement("li");
                li.dataset.baseKey = key;
                li.classList.toggle("selected", key === state.baseSelected);
                const idLine = document.createElement("div");
                idLine.className = "item-id";
                idLine.textContent = entry.scriptName ?? entry.id ?? key;
                const nameLine = document.createElement("div");
                nameLine.className = "item-sub";
                nameLine.textContent = entryTitle(entry);
                li.append(idLine, nameLine);
                li.addEventListener("click", () => {
                    state.baseSelected = key;
                    state.basePreviewPath = null;
                    $("baseFilePreview").classList.add("hidden");
                    renderList();
                    renderEditor();
                });
                list.append(li);
            }
        }
        if (filtered.length === 0) {
            const empty = document.createElement("li");
            empty.className = "muted small";
            empty.textContent = "Ничего не найдено.";
            list.append(empty);
        }
        $("baseGroupCount").textContent = `(${entries.length})`;
    }

    function renderIssues(issues) {
        const list = $("baseIssues");
        list.innerHTML = "";
        const counts = { errors: 0, warnings: 0 };
        for (const issue of issues ?? []) {
            if (issue.severity === "error") counts.errors += 1;
            else counts.warnings += 1;
        }
        $("baseIssueCounts").textContent = `(${counts.errors} / ${counts.warnings})`;
        const badge = $("statusBadge");
        badge.className = `badge ${counts.errors > 0 ? "error" : counts.warnings > 0 ? "warn" : "ok"}`;
        badge.textContent = counts.errors > 0 ? `ошибок: ${counts.errors}` : counts.warnings > 0 ? `предупр.: ${counts.warnings}` : "ок";
        if ((issues ?? []).length === 0) {
            const li = document.createElement("li");
            li.className = "ok";
            li.textContent = "Ошибок и предупреждений нет.";
            list.append(li);
            return;
        }
        for (const issue of issues) {
            const li = document.createElement("li");
            li.className = issue.severity === "error" ? "error" : "warning";
            li.dataset.issuePath = issue.path ?? "";
            const code = document.createElement("div");
            code.className = "issue-code";
            code.textContent = issue.path ? `[${issue.code}] ${issue.path}` : `[${issue.code}]`;
            const text = document.createElement("div");
            text.textContent = issue.text ?? issue.message ?? "";
            li.append(code, text);
            li.addEventListener("click", () => focusIssue(issue));
            list.append(li);
        }
    }

    function focusIssue(issue) {
        const issuePath = issue.path ?? "";
        const firstPart = issuePath.split(".")[0];
        let targetKey = null;
        if (["items", "mods", "bodies", "magazines"].includes(firstPart)) targetKey = issuePath.split(".")[1] ?? null;
        else if (firstPart === "calibers") targetKey = `caliber:${issuePath.split(".")[1] ?? ""}`;
        else if (firstPart === "ammoTypes") targetKey = `ammoType:${issuePath.split(".")[1] ?? ""}`;
        else if (firstPart === "economy" || firstPart === "catalog") targetKey = "__economy__";
        else if (firstPart === "config") targetKey = "__config__";
        else if (firstPart === "translations") targetKey = "__translations__";
        const entry = targetKey ? allEntries().find((item) => entryKey(item) === targetKey) : null;
        if (entry) {
            const groupId = groupIdForKind(entry.kind);
            state.baseGroupFilter = groupId;
            state.baseSelected = targetKey;
            renderGroups();
            renderList();
            renderEditor();
        }
        // Reveal the target field (exact path, then prefix, then element with data-field-key inside sections)
        const segments = issuePath.split(".");
        const candidates = [issuePath];
        for (let count = segments.length - 1; count >= 1; count -= 1) {
            candidates.push(segments.slice(0, count).join("."));
        }
        let node = null;
        for (const candidate of candidates) {
            const found = document.querySelector(`#baseForm [data-field-key="${candidate}"]`);
            if (found) { node = found; break; }
        }
        if (!node) {
            // Section keys: items.<key>.script -> [data-section^="script-"]
            if (issuePath.startsWith("items.")) {
                const details = document.querySelector(`#baseForm details[data-section^="${issuePath.includes(".script.") ? "script-" : "basic"}"]`);
                if (details) {
                    details.open = true;
                    details.scrollIntoView({ block: "nearest" });
                    details.querySelector("summary")?.classList.add("has-error");
                }
            }
            return;
        }
        const details = node.closest("details");
        if (details) details.open = true;
        node.classList.add("has-error");
        node.scrollIntoView({ block: "nearest", behavior: "smooth" });
        node.querySelectorAll("input, select, textarea").forEach((input) => {
            input.classList.add("invalid");
            input.title = issue.text ?? issue.message ?? "";
        });
    }

    function simpleLineDiff(before, after) {
        const a = String(before).replace(/\r\n/g, "\n").split("\n");
        const b = String(after).replace(/\r\n/g, "\n").split("\n");
        const n = a.length;
        const m = b.length;
        if (n * m > 4_000_000) return "(файл слишком большой для построчного diff)";
        const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
        for (let i = n - 1; i >= 0; i -= 1) {
            for (let j = m - 1; j >= 0; j -= 1) {
                dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
            }
        }
        const out = [];
        const equalBuffer = [];
        const flushEqual = () => {
            if (equalBuffer.length === 0) return;
            if (equalBuffer.length <= 4) {
                for (const line of equalBuffer) out.push(`  ${line}`);
            } else {
                out.push(`  ${equalBuffer[0]}`);
                out.push(`  ... (${equalBuffer.length - 2} строк без изменений)`);
                out.push(`  ${equalBuffer[equalBuffer.length - 1]}`);
            }
            equalBuffer.length = 0;
        };
        let i = 0;
        let j = 0;
        while (i < n || j < m) {
            if (i < n && j < m && a[i] === b[j]) {
                equalBuffer.push(a[i]);
                i += 1;
                j += 1;
            } else {
                flushEqual();
                if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
                    out.push(`+ ${b[j]}`);
                    j += 1;
                } else {
                    out.push(`- ${a[i]}`);
                    i += 1;
                }
            }
        }
        flushEqual();
        return out.length > 0 ? out.join("\n") : "(файлы идентичны)";
    }

    function renderFiles(result) {
        const list = $("baseFileList");
        list.innerHTML = "";
        const changed = result?.changed ?? [];
        $("baseFileCount").textContent = `(${changed.length})`;
        if (changed.length === 0) {
            const li = document.createElement("li");
            li.className = "muted";
            li.textContent = "Изменений нет.";
            list.append(li);
            return;
        }
        const sizes = new Map((result.files ?? []).map((file) => [file.path, file]));
        for (const rel of changed) {
            const li = document.createElement("li");
            li.classList.toggle("selected", rel === state.basePreviewPath);
            const pathSpan = document.createElement("span");
            pathSpan.textContent = rel;
            const size = document.createElement("span");
            size.className = "file-size";
            const info = sizes.get(rel);
            size.textContent = info && info.size ? `${info.size} Б` : "";
            li.append(pathSpan, size);
            li.addEventListener("click", () => {
                state.basePreviewPath = rel;
                renderPreview(rel, result);
                renderFiles(result);
            });
            list.append(li);
        }
    }

    function renderPreview(rel, result) {
        $("baseFilePreviewPath").textContent = rel;
        const pre = $("baseFileDiff");
        const next = result?.previews?.[rel];
        if (next === undefined) {
            pre.textContent = "(двоичный файл или предпросмотр недоступен)";
        } else {
            pre.textContent = simpleLineDiff(result?.originals?.[rel] ?? "", next);
        }
        $("baseFilePreview").classList.remove("hidden");
    }

    /* ------------------------------ sync / validate / save ------------------------------ */

    function updatePendingMeta(pendingMeta) {
        if (!pendingMeta) return;
        state.baseState.meta = state.baseState.meta ?? { options: {}, meta: {}, pendingMeta: { models: [], textures: [], icons: [] } };
        state.baseState.meta.pendingMeta = pendingMeta;
    }

    async function importAsset(kind, file) {
        const endpoint = kind === "model" ? "/api/base/model-import" : "/api/base/texture-import";
        const response = await fetch(`${endpoint}?name=${encodeURIComponent(file.name)}`, {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: await file.arrayBuffer(),
        });
        let payload;
        try {
            payload = await response.json();
        } catch {
            throw new Error(`Сервер вернул не JSON (${response.status}).`);
        }
        if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
        return payload;
    }

    async function importIcon(file, targetName = null) {
        const name = targetName ?? file.name;
        const response = await fetch(`/api/base/icon-import?name=${encodeURIComponent(name)}`, {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: await file.arrayBuffer(),
        });
        let payload;
        try {
            payload = await response.json();
        } catch {
            throw new Error(`Сервер вернул не JSON (${response.status}).`);
        }
        if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
        return payload;
    }

    async function validateBase(showStatus = false) {
        if (!bstate()?.base) return null;
        const seq = ++validationSeq;
        let payload;
        try {
            payload = await api("POST", "/api/base/validate", { base: bstate().base });
        } catch (error) {
            if (seq !== validationSeq) return null;
            if (showStatus) setStatus(`Ошибка проверки: ${error.message}`, "error");
            return null;
        }
        if (seq !== validationSeq) return null;
        state.baseState.issues = payload.issues ?? [];
        if (payload.modelInfo) bstate().base.modelInfo = payload.modelInfo;
        const syncedWeaponSprites = syncWeaponSpritesFromModelInfo();
        if (payload.modelFiles) meta().options.modelFiles = payload.modelFiles;
        if (payload.textureFiles) meta().options.textureFiles = payload.textureFiles;
        if (payload.modelPlans) bstate().base.modelPlans = payload.modelPlans;
        renderIssues(state.baseState.issues);
        renderFiles(payload);
        // Refresh resolved model names in the editor without rebuilding focused inputs.
        refreshResolvedModelInfo();
        refreshWeaponSpriteInputs(syncedWeaponSprites);
        if (showStatus) {
            setStatus(payload.errors
                ? `Ошибок: ${payload.summary?.errors ?? 0} — сохранение недоступно до исправления.`
                : `Проверено: файлов к записи ${payload.files?.length ?? 0}${payload.summary?.warnings ? `, предупреждений ${payload.summary.warnings}` : ""}.`,
            payload.errors ? "error" : "ok");
        }
        return payload;
    }

    function refreshResolvedModelInfo() {
        const entry = currentEntry();
        if (!entry) return;
        const resolved = bstate().base.modelInfo?.[entry.key] ?? null;
        const block = document.querySelector("#baseForm .model-editor .model-resolved");
        if (!block) return;
        if (!resolved) {
            block.textContent = "";
            return;
        }
        const parts = [];
        if (resolved.createBlock) parts.push(`новая модель ${resolved.blockName}`);
        if (resolved.staticModel) parts.push(`StaticModel = ${resolved.staticModel}`);
        if (resolved.worldStaticModel) parts.push(`WorldStaticModel = ${resolved.worldStaticModel}`);
        if (resolved.weaponSprite) parts.push(`WeaponSprite = ${resolved.weaponSprite}`);
        block.textContent = parts.length > 0 ? `Итог: ${parts.join(" · ")}` : "";
    }

    function modelSignature(model) {
        return JSON.stringify(model ?? null);
    }

    /**
     * Keeps WeaponSprite of weapon items in sync with their 3D model after
     * validation: updates the field when the model is added/renamed (and
     * restores it when the model is reverted), never overriding manual edits.
     */
    function syncWeaponSpritesFromModelInfo() {
        const base = bstate()?.base;
        if (!base) return [];
        const changed = [];
        for (const [key, item] of Object.entries(base.physicalItems ?? {})) {
            if (item?.kind !== "weapon") continue;
            const pristineItem = base.pristine?.items?.[key];
            const currentSig = modelSignature(item.model);
            const pristineSig = modelSignature(pristineItem?.model ?? null);
            const tracked = weaponSpriteSync.get(key);
            const scriptValue = item.script?.WeaponSprite;
            const pristineSprite = pristineItem?.script?.WeaponSprite;
            const autoValue = tracked?.value
                ?? (typeof item._weaponSpriteAutoValue === "string" ? item._weaponSpriteAutoValue : undefined);
            const isUntouched = scriptValue === pristineSprite;
            const isAuto = autoValue !== undefined && scriptValue === autoValue;
            if (currentSig === pristineSig) {
                if (scriptValue !== pristineSprite && ((tracked && scriptValue === tracked.value) || isAuto)) {
                    if (pristineSprite === undefined) {
                        if (item.script) delete item.script.WeaponSprite;
                    } else {
                        setWeaponSprite(item, pristineSprite);
                    }
                    changed.push(key);
                }
                if (item._weaponSpriteAutoValue !== undefined) delete item._weaponSpriteAutoValue;
                weaponSpriteSync.delete(key);
                continue;
            }
            if (tracked && tracked.modelSig === currentSig) continue;
            const resolved = base.modelInfo?.[key]?.weaponSprite;
            const desired = typeof resolved === "string" && resolved !== "" ? resolved : undefined;
            const target = desired ?? pristineSprite;
            const isTarget = scriptValue === target;
            if (!isUntouched && !isAuto && !isTarget) continue;
            if (scriptValue !== target) {
                if (target === undefined) {
                    if (item.script) delete item.script.WeaponSprite;
                } else {
                    setWeaponSprite(item, target);
                }
                changed.push(key);
            }
            if (target === undefined || target === pristineSprite) {
                if (item._weaponSpriteAutoValue !== undefined) delete item._weaponSpriteAutoValue;
                weaponSpriteSync.delete(key);
            } else {
                item._weaponSpriteAutoValue = target;
                weaponSpriteSync.set(key, { modelSig: currentSig, value: target });
            }
        }
        return changed;
    }

    function setWeaponSprite(item, value) {
        item.script = item.script ?? {};
        item.script.WeaponSprite = value;
        item.scriptTypes = item.scriptTypes ?? {};
        item.scriptTypes.WeaponSprite = "identifier";
        if (!item.scriptOrder?.includes("WeaponSprite")) {
            item.scriptOrder = [...(item.scriptOrder ?? []), "WeaponSprite"];
        }
    }

    function refreshWeaponSpriteInputs(keys) {
        const entry = currentEntry();
        if (!entry || entry.kind !== "weapon" || !keys.includes(entry.key)) return;
        const fieldPath = `${itemPath(entry)}.script.WeaponSprite`;
        const group = [...document.querySelectorAll("#baseForm [data-field-key]")]
            .find((node) => node.dataset.fieldKey === fieldPath);
        const input = group?.querySelector("input, textarea, select");
        if (!input) return;
        const value = entry.script?.WeaponSprite;
        input.value = value === undefined || value === null ? "" : String(value);
    }

    function scheduleValidation() {
        clearTimeout(validateTimer);
        validateTimer = setTimeout(() => {
            validateBase().catch(() => {});
        }, 450);
    }

    async function saveBase() {
        if (!bstate()?.base) return;
        setFatal(null);
        $("btnBaseSave").disabled = true;
        setStatus("Проверка и сохранение…");
        try {
            const validation = await validateBase();
            if (validation?.errors) {
                setStatus("Есть ошибки валидации — сохранение отменено.", "error");
                return;
            }
            const payload = await api("POST", "/api/base/save", { base: bstate().base });
            if (!payload.ok) {
                state.baseState.issues = payload.issues ?? state.baseState.issues;
                renderIssues(state.baseState.issues);
                setStatus(payload.error || "Не удалось сохранить базу.", "error");
                return;
            }
            state.baseState.base = payload.base;
            if (payload.meta) Object.assign(meta().meta, payload.meta);
            state.baseState.issues = payload.issues ?? [];
            weaponSpriteSync.clear();
            updatePendingMeta(payload.pendingMeta);
            if (payload.modelFiles) meta().options.modelFiles = payload.modelFiles;
            if (payload.textureFiles) meta().options.textureFiles = payload.textureFiles;
            state.baseDirty = false;
            $("dirtyMark").classList.toggle("hidden", true);
            listCache = null;
            const entries = allEntries();
            if (!state.baseSelected || !entries.some((entry) => entryKey(entry) === state.baseSelected)) {
                const group = BASE_GROUPS.find((item) => item.id === state.baseGroupFilter) ?? BASE_GROUPS[0];
                const first = entries.find((entry) => group.kinds.includes(entry.kind));
                state.baseSelected = first ? entryKey(first) : null;
            }
            renderGroups();
            renderList();
            renderEditor();
            // Show written files as the change list.
            renderFiles({
                changed: payload.written ?? [],
                files: (payload.written ?? []).map((rel) => ({ path: rel, size: 0 })),
                previews: {},
                originals: {},
            });
            setStatus(`Сохранено файлов: ${payload.written?.length ?? 0}${payload.removed?.length ? `, удалено: ${payload.removed.length}` : ""}.`, "ok");
            await validateBase();
        } catch (error) {
            setFatal(`Не удалось сохранить базу: ${error.message}`);
            setStatus(`Ошибка сохранения: ${error.message}`, "error");
        } finally {
            $("btnBaseSave").disabled = false;
        }
    }

    async function loadBase(force = false) {
        if (bstate()?.base && !force) return;
        setStatus("Загрузка базы…");
        try {
            const payload = await api("GET", "/api/base");
            if (!payload.ok) {
                setStatus(payload.error || "Не удалось загрузить базу.", "error");
                return;
            }
            state.baseState = {
                base: payload.base,
                meta: {
                    options: payload.options ?? {},
                    meta: payload.meta ?? {},
                    pendingMeta: payload.pendingMeta ?? { models: [], textures: [], icons: [] },
                },
                issues: payload.issues ?? [],
            };
            weaponSpriteSync.clear();
            // Keep pending icons referenced by item icon names in sync.
            syncPendingIcons(payload.pendingMeta);
            state.baseDirty = false;
            listCache = null;
            state.baseGroupFilter = state.baseGroupFilter ?? "weapons";
            const entries = allEntries();
            if (!state.baseSelected || !entries.some((entry) => entryKey(entry) === state.baseSelected)) {
                const group = BASE_GROUPS.find((item) => item.id === state.baseGroupFilter) ?? BASE_GROUPS[0];
                const first = entries.find((entry) => group.kinds.includes(entry.kind));
                state.baseSelected = first ? entryKey(first) : null;
            }
            $("baseRoot").textContent = payload.base.root ?? "";
            $("basePathLabel").textContent = payload.base.root ?? "";
            setStatus(`${entries.length} сущностей · моделей base game: ${(payload.options?.baseModels ?? []).length}`);
            $("dirtyMark").classList.toggle("hidden", !state.baseDirty);
            renderGroups();
            renderList();
            renderEditor();
            renderIssues(state.baseState.issues);
            renderFiles(null);
            await validateBase(true);
        } catch (error) {
            setStatus(`Ошибка загрузки базы: ${error.message}`, "error");
        }
    }

    function syncPendingIcons(pendingMeta) {
        // Track pending uploaded icons (token = icon name) so validation/preview know them.
        const base = bstate()?.base;
        if (!base) return;
        base.pending = base.pending ?? { icons: {} };
        const icons = {};
        for (const icon of pendingMeta?.icons ?? []) {
            icons[icon.token] = { name: icon.name, size: icon.size };
        }
        base.pending.icons = icons;
    }

    function setActiveTab(tab) {
        state.activeTab = tab;
        const isBase = tab === "base";
        $("packsView").classList.toggle("hidden", isBase);
        $("baseView").classList.toggle("hidden", !isBase);
        $("tabPacks").classList.toggle("active", !isBase);
        $("tabBase").classList.toggle("active", isBase);
        $("tabPacks").setAttribute("aria-selected", String(!isBase));
        $("tabBase").setAttribute("aria-selected", String(isBase));
        for (const id of ["projectSelect", "btnNewProject", "packFile", "btnSave", "btnPreview", "btnBuild"]) {
            $(id).classList.toggle("hidden", isBase);
        }
        for (const id of ["btnBaseSave", "btnBaseValidate"]) {
            $(id).classList.toggle("hidden", !isBase);
        }
        if (isBase) {
            $("dirtyMark").classList.toggle("hidden", !state.baseDirty);
            $("basePathLabel").classList.toggle("hidden", false);
            loadBase();
        } else {
            $("dirtyMark").classList.toggle("hidden", !state.dirty);
            $("basePathLabel").classList.toggle("hidden", true);
            if (typeof onShowPacks === "function") onShowPacks();
        }
    }

    let onShowPacks = null;

    function bind({ onPackTab } = {}) {
        onShowPacks = onPackTab ?? null;
        bindHelpOutsideClick();
        $("tabPacks").addEventListener("click", () => setActiveTab("packs"));
        $("tabBase").addEventListener("click", () => setActiveTab("base"));
        $("btnBaseSave").addEventListener("click", saveBase);
        $("btnBaseValidate").addEventListener("click", () => {
            validateBase(true).catch((error) => setStatus(`Ошибка проверки: ${error.message}`, "error"));
        });
        $("baseSearch").addEventListener("input", renderList);
        $("btnBaseClosePreview").addEventListener("click", () => {
            state.basePreviewPath = null;
            $("baseFilePreview").classList.add("hidden");
        });
        $("statusBadge").addEventListener("click", () => {});
    }

    return {
        bind,
        setActiveTab,
        loadBase,
        saveBase,
        validateBase,
        isDirty: () => state.baseDirty === true,
        hasState: () => Boolean(bstate()?.base),
        groups: BASE_GROUPS,
    };
}
