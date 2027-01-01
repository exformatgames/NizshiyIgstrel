/**
 * View вкладки «Модель»: панель управления, вьюпорт three.js, диагностика и
 * поля живой правки scale / offset / rotate / JSON (через model-preview VM,
 * который внутри использует modules/model-editor/vm.js).
 *
 * Контракт: mountModelPreview(el, vm, { api, onEdited?, onSave? }) -> { render, refresh, destroy }.
 * View не пишет в сессии напрямую: изменения уходят через `vm` → `onModelEdit`
 * (его подключает app.js к packSession/baseSession).
 */

import { createPreviewScene } from "./scene.js";
import { BONE_OPTIONS, MARKER_NAMES, SCENE_MODES, MODEL_SOURCES, V_FLIP_MODES, stepNumberText } from "./vm.js";

const LIVE_INPUT_DEBOUNCE_MS = 320;

/**
 * Живой ввод числа без Enter: `input` с дебаунсом ~320 мс, применение на `blur`/Enter,
 * колесо мыши — ±1 к последней видимой цифре (страница не прокручивается).
 * Ошибки валидации показывает только `commit`, вызванный после дебаунса/blur/колеса.
 */
function attachLiveNumberField(input, { fallbackStep = 1, debounceMs = LIVE_INPUT_DEBOUNCE_MS, commit }) {
    let timer = null;
    let dirty = false;
    const cancel = () => {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    };
    const flush = () => {
        cancel();
        if (!dirty) return;
        dirty = false;
        if (input.isConnected === false) return;
        commit(input.value.trim(), "flush");
    };
    input.addEventListener("input", () => {
        dirty = true;
        cancel();
        timer = setTimeout(() => {
            timer = null;
            if (!dirty) return;
            dirty = false;
            if (input.isConnected === false) return;
            commit(input.value.trim(), "debounce");
        }, debounceMs);
    });
    input.addEventListener("blur", flush);
    input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        flush();
        input.blur();
    });
    input.addEventListener("wheel", (event) => {
        if (event.deltaY === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const direction = event.deltaY < 0 ? 1 : -1;
        const next = stepNumberText(input.value, direction, fallbackStep);
        input.value = next;
        cancel();
        dirty = false;
        commit(next, "wheel");
    }, { passive: false });
    return { cancel };
}

const AXES = ["X", "Y", "Z"];

function el(tag, options = {}) {
    const node = document.createElement(tag);
    if (options.className) node.className = options.className;
    if (options.text != null) node.textContent = String(options.text);
    if (options.title) node.title = options.title;
    if (options.type) node.setAttribute("type", String(options.type));
    if (options.step !== undefined) node.setAttribute("step", String(options.step));
    if (options.min !== undefined) node.setAttribute("min", String(options.min));
    if (options.max !== undefined) node.setAttribute("max", String(options.max));
    if (options.rows !== undefined) node.setAttribute("rows", String(options.rows));
    if (options.placeholder !== undefined) node.setAttribute("placeholder", String(options.placeholder));
    if (options.value !== undefined && options.value !== null) node.value = String(options.value);
    if (options.checked !== undefined) node.checked = Boolean(options.checked);
    if (options.disabled !== undefined) node.disabled = Boolean(options.disabled);
    if (options.attrs) {
        for (const [key, value] of Object.entries(options.attrs)) {
            if (value !== undefined && value !== null) node.setAttribute(key, String(value));
        }
    }
    if (options.children) {
        for (const child of options.children) {
            if (child === null || child === undefined) continue;
            node.append(child);
        }
    }
    return node;
}

function field(labelText, control, hint = null) {
    const label = el("label", { className: "model-preview-field" });
    label.append(el("span", { className: "model-preview-label", text: labelText }), control);
    if (hint) label.append(el("span", { className: "field-hint", text: hint }));
    return label;
}

function option(value, text) {
    const node = document.createElement("option");
    node.value = value;
    node.textContent = text;
    return node;
}

function setSelectOptions(select, entries, selected, emptyText = null) {
    const existing = select.options.length;
    if (emptyText !== null) {
        select.innerHTML = "";
        select.append(option("", emptyText));
    } else {
        select.innerHTML = "";
    }
    void existing;
    for (const entry of entries) {
        select.append(option(entry.id, entry.label));
    }
    if (selected !== null && selected !== undefined) {
        if (![...select.options].some((node) => node.value === selected)) {
            select.append(option(selected, selected));
        }
        select.value = selected;
    } else if (select.options.length > 0) {
        select.selectedIndex = 0;
    }
}

function formatNumber(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "";
    return String(Number(value.toFixed(5)));
}

async function fetchJson(api, url) {
    try {
        return await api("GET", url);
    } catch (error) {
        const cause = error instanceof Error ? error : new Error(String(error));
        cause.code = error?.code ?? null;
        throw cause;
    }
}

/**
 * @param {HTMLElement} host
 * @param {ReturnType<import("./vm.js").createModelPreviewVM>} vm
 * @param {{api: Function, onEdited?: Function, onSave?: Function}} deps
 */
export function mountModelPreview(host, vm, { api, onEdited = null } = {}) {
    let destroyed = false;
    let renderToken = 0;
    let lastModelKey = null;
    let lastModelData = null;
    let lastModelError = null;
    let lastCharacterKey = null;
    let lastCharacterData = null;
    let lastCharacterError = null;
    let lastEditPanelKey = null;
    let editControls = null;
    let scene = null;
    let scheduleQueued = false;
    let lastRenderKey = null;
    let lastFlagsKey = null;

    // ------------------------------ DOM ------------------------------
    const root = el("div", { className: "model-preview-root" });
    const left = el("aside", { className: "model-preview-side" });
    const center = el("section", { className: "model-preview-viewport-wrap" });
    const right = el("aside", { className: "model-preview-side model-preview-edit" });

    // --- панель выбора ---
    const modeSelect = el("select", { attrs: { "aria-label": "Режим сцены" } });
    for (const entry of SCENE_MODES) modeSelect.append(option(entry.id, entry.label));
    const sourceSelect = el("select", { attrs: { "aria-label": "Источник модели" } });
    for (const entry of MODEL_SOURCES) sourceSelect.append(option(entry.id, entry.label));
    const modelSelect = el("select", { attrs: { "aria-label": "Модель" } });
    const slotSelect = el("select", { attrs: { "aria-label": "Слот" } });
    const boneSelect = el("select", { attrs: { "aria-label": "Кость удержания" } });
    for (const bone of BONE_OPTIONS) boneSelect.append(option(bone, bone));
    const backLocationSelect = el("select", { attrs: { "aria-label": "Локация на спине" } });
    const backWithBagInput = el("input", { type: "checkbox" });
    const backWithBagLabel = el("label", { className: "checkbox model-preview-flag" });
    backWithBagLabel.append(backWithBagInput, document.createTextNode(" С сумкой"));
    const sexSelect = el("select", { attrs: { "aria-label": "Пол персонажа" } });
    sexSelect.append(option("M", "Мужской (MaleBody)"), option("F", "Женский (FemaleBody)"));
    const poseSelect = el("select", { attrs: { "aria-label": "Поза" } });
    const characterScaleInput = el("input", {
        type: "number",
        step: "0.05",
        min: "0.1",
        attrs: { "aria-label": "Масштаб персонажа" },
    });
    characterScaleInput.value = "1.5";

    const flagsBox = el("div", { className: "model-preview-flags" });
    const flagInputs = {};
    for (const [name, label] of [
        ["grid", "Сетка 1×1"],
        ["axes", "Оси"],
        ["bbox", "BBox"],
        ["wireframe", "Каркас"],
        ["markers", "Метки"],
    ]) {
        const input = el("input", { type: "checkbox" });
        input.checked = true;
        flagInputs[name] = input;
        const labelNode = el("label", { className: "checkbox model-preview-flag" });
        labelNode.append(input, document.createTextNode(` ${label}`));
        flagsBox.append(labelNode);
    }

    const vFlipSelect = el("select", { attrs: { "aria-label": "Переворот V текстуры" } });
    const V_FLIP_LABELS = { auto: "авто (FBX — flip)", flip: "flip", normal: "normal" };
    for (const mode of V_FLIP_MODES) vFlipSelect.append(option(mode, V_FLIP_LABELS[mode] ?? mode));
    const vFlipField = field("V текстуры", vFlipSelect);

    const refreshBtn = el("button", { type: "button", text: "Обновить", title: "Перечитать статус игры и модели" });
    const resetCameraBtn = el("button", { type: "button", text: "Сбросить камеру" });

    const sourceBox = el("section", { className: "panel model-preview-panel" });
    const slotField = field("Слот", slotSelect);
    const boneField = field("Кость удержания", boneSelect);
    const backLocationField = field("Локация на спине", backLocationSelect);
    const backBagField = field("Сумка", backWithBagLabel);
    sourceBox.append(
        el("h3", { text: "Источник и модель" }),
        field("Режим", modeSelect),
        field("Источник", sourceSelect),
        field("Модель", modelSelect),
        slotField,
        boneField,
        backLocationField,
        backBagField,
        field("Пол", sexSelect),
        field("Поза", poseSelect),
        field("Масштаб персонажа", characterScaleInput),
    );

    const viewBox = el("section", { className: "panel model-preview-panel" });
    viewBox.append(
        el("h3", { text: "Отображение" }),
        flagsBox,
        vFlipField,
        el("div", {
            className: "model-preview-actions",
            children: [resetCameraBtn, refreshBtn],
        }),
        el("div", {
            className: "model-preview-legend small muted",
            children: [
                el("div", { text: "Оси: X — красный, Y — зелёный, Z — синий." }),
                el("div", { text: "ЛКМ — вращение, ПКМ/Shift+ЛКМ — панорама, колесо — зум." }),
            ],
        }),
    );

    left.append(sourceBox, viewBox);

    // --- вьюпорт ---
    const canvas = el("canvas", { className: "model-preview-canvas" });
    const overlay = el("div", { className: "model-preview-overlay hidden" });
    const hint = el("div", { className: "model-preview-hint", text: "ЛКМ — вращение · ПКМ/Shift+ЛКМ — панорама · колесо — зум" });
    center.append(canvas, overlay, hint);

    // --- панель правок и диагностики ---
    const editHeader = el("div", { className: "model-preview-edit-head" });
    const editHint = el("div", { className: "field-hint model-preview-edit-hint" });
    const editMount = el("div", { className: "model-preview-edit-mount" });
    const editError = el("div", { className: "model-field-error hidden" });
    const diagnosticsBox = el("ul", { className: "model-preview-warnings" });
    const infoBox = el("dl", { className: "model-preview-info" });
    const saveState = el("div", { className: "model-preview-save-state muted small" });

    const editBox = el("section", { className: "panel model-preview-panel" });
    editBox.append(
        el("h3", { text: "Правка модели" }),
        editHeader,
        editHint,
        editMount,
        editError,
    );
    const diagBox = el("section", { className: "panel model-preview-panel" });
    diagBox.append(el("h3", { text: "Диагностика" }), diagnosticsBox);
    const infoPanel = el("section", { className: "panel model-preview-panel" });
    infoPanel.append(el("h3", { text: "Сцена" }), infoBox, saveState);
    right.append(editBox, diagBox, infoPanel);

    root.append(left, center, right);
    host.append(root);

    // ------------------------------ scene ------------------------------
    try {
        scene = createPreviewScene({
            container: center,
            canvas,
            onError: (message) => showOverlay(message, true),
        });
    } catch (error) {
        scene = null;
        showOverlay(`WebGL недоступен: ${error.message}`, true);
    }

    function showOverlay(text, isError = false) {
        if (!text) {
            overlay.classList.add("hidden");
            overlay.textContent = "";
            return;
        }
        overlay.textContent = text;
        overlay.classList.remove("hidden");
        overlay.classList.toggle("error", isError);
    }

    function setEditError(message) {
        editError.textContent = message ?? "";
        editError.classList.toggle("hidden", !message);
    }

    // ------------------------------ events ------------------------------
    function afterUserAction() {
        scheduleRender();
    }
    modeSelect.addEventListener("change", () => {
        vm.setMode(modeSelect.value);
        afterUserAction();
    });
    sourceSelect.addEventListener("change", () => {
        vm.setSource(sourceSelect.value);
        afterUserAction();
    });
    modelSelect.addEventListener("change", () => {
        vm.setSelection(modelSelect.value);
        afterUserAction();
    });
    slotSelect.addEventListener("change", () => {
        vm.setSlot(slotSelect.value);
        afterUserAction();
    });
    boneSelect.addEventListener("change", () => {
        vm.setBone(boneSelect.value);
        afterUserAction();
    });
    backLocationSelect.addEventListener("change", () => {
        vm.setBackLocation(backLocationSelect.value);
        afterUserAction();
    });
    backWithBagInput.addEventListener("change", () => {
        vm.setBackWithBag(backWithBagInput.checked);
        afterUserAction();
    });
    sexSelect.addEventListener("change", () => {
        vm.setSex(sexSelect.value);
        afterUserAction();
    });
    poseSelect.addEventListener("change", () => {
        vm.setPose(poseSelect.value);
        afterUserAction();
    });
    function commitCharacterScale(raw) {
        const value = Number(raw);
        if (raw !== "" && Number.isFinite(value) && value > 0) {
            vm.setCharacterScale(value);
            afterUserAction();
        } else {
            characterScaleInput.value = String(vm.getState().characterScale);
        }
    }
    attachLiveNumberField(characterScaleInput, { fallbackStep: 0.05, commit: commitCharacterScale });
    for (const [name, input] of Object.entries(flagInputs)) {
        input.addEventListener("change", () => {
            vm.setFlag(name, input.checked);
            afterUserAction();
        });
    }
    vFlipSelect.addEventListener("change", () => {
        vm.setFlag("vFlip", vFlipSelect.value);
        afterUserAction();
    });
    resetCameraBtn.addEventListener("click", () => scene?.resetCamera());
    refreshBtn.addEventListener("click", () => {
        invalidate();
        refreshStatus().finally(() => scheduleRender());
    });

    function invalidate() {
        lastModelKey = null;
        lastModelData = null;
        lastModelError = null;
        lastCharacterKey = null;
        lastCharacterData = null;
        lastCharacterError = null;
    }

    async function refreshStatus() {
        try {
            const status = await fetchJson(api, "/api/preview/status");
            vm.setContext({ status });
            return status;
        } catch (error) {
            const status = { game: { found: false, reason: error.message } };
            vm.setContext({ status });
            return status;
        }
    }

    function statusForRequest(request) {
        if (!request) return "";
        if (request.source === "game") return `/api/model3d?source=game&id=${encodeURIComponent(request.id)}`;
        return `/api/model3d?source=${encodeURIComponent(request.source)}&id=${encodeURIComponent(request.id)}`;
    }

    function characterStatusFor(state) {
        const params = new URLSearchParams({
            sex: state.sex,
            pose: state.pose,
            characterScale: String(state.characterScale),
        });
        return `/api/character3d?${params.toString()}`;
    }

    async function loadModelIfNeeded(request) {
        if (!request) {
            lastModelKey = null;
            lastModelData = null;
            lastModelError = null;
            return { data: null, error: null };
        }
        const key = `${request.source}:${request.id}`;
        if (lastModelKey === key) return { data: lastModelData, error: lastModelError };
        const url = statusForRequest(request);
        try {
            const data = await fetchJson(api, url);
            lastModelKey = key;
            lastModelData = data;
            lastModelError = null;
            return { data, error: null };
        } catch (error) {
            lastModelKey = key;
            lastModelData = null;
            lastModelError = error.message;
            return { data: null, error };
        }
    }

    function modeUsesCharacter(mode) {
        return mode === "character" || mode === "both" || mode === "back";
    }

    function modeUsesWeapon(mode) {
        return mode === "weapon" || mode === "both" || mode === "back";
    }

    async function loadCharacterIfNeeded(state) {
        if (!modeUsesCharacter(state.mode)) return { data: null, error: null };
        const key = `${state.sex}:${state.pose}:${state.characterScale}`;
        if (lastCharacterKey === key) return { data: lastCharacterData, error: lastCharacterError };
        const url = characterStatusFor(state);
        try {
            const data = await fetchJson(api, url);
            lastCharacterKey = key;
            lastCharacterData = data;
            lastCharacterError = null;
            return { data, error: null };
        } catch (error) {
            lastCharacterKey = key;
            lastCharacterData = null;
            lastCharacterError = error.message;
            return { data: null, error };
        }
    }

    // ------------------------------ controls rendering ------------------------------
    function syncSelectControls(state, characterData = null) {
        modeSelect.value = state.mode;
        sourceSelect.value = state.source;
        setSelectOptions(modelSelect, state.options, state.selectionId, state.options.length === 0 ? "— нет моделей в источнике —" : null);
        modelSelect.disabled = state.options.length === 0;
        const selectedOption = state.options.find((entry) => entry.id === state.selectionId);
        const slots = selectedOption?.slots ?? [];
        const slotEntries = slots.map((slot) => ({ id: slot, label: slot === "static" ? "static — в руках" : "world — на поверхности" }));
        setSelectOptions(slotSelect, slotEntries, state.slot, slots.length === 0 ? "—" : null);
        slotSelect.disabled = slots.length <= 1;
        slotField.classList.toggle("hidden", state.mode === "character" || state.mode === "back");
        boneSelect.value = state.bone;
        boneSelect.disabled = state.mode !== "both";
        boneField.classList.toggle("hidden", state.mode !== "both");
        const isBackMode = state.mode === "back";
        backLocationField.classList.toggle("hidden", !isBackMode);
        backBagField.classList.toggle("hidden", !isBackMode);
        if (isBackMode) {
            const backSelection = vm.getBackSelection(characterData);
            const backOptions = backSelection.locations;
            setSelectOptions(backLocationSelect, backOptions, backSelection.baseLocation, backOptions.length === 0 ? "—" : null);
            backLocationSelect.disabled = backOptions.length === 0;
            const bagAvailable = backSelection.hasBag;
            backWithBagInput.disabled = !bagAvailable;
            backWithBagInput.checked = bagAvailable && Boolean(backSelection.withBag);
        }
        sexSelect.disabled = state.mode === "weapon";
        poseSelect.disabled = state.mode === "weapon";
        characterScaleInput.disabled = state.mode === "weapon";
        if (document.activeElement !== characterScaleInput) {
            characterScaleInput.value = String(state.characterScale);
        }
        for (const [name, input] of Object.entries(flagInputs)) {
            if (document.activeElement !== input) input.checked = Boolean(state.flags[name]);
        }
        vFlipSelect.value = state.flags.vFlip ?? "auto";
    }

    function syncPoseOptions(state) {
        const status = state.status ?? {};
        const poses = Array.isArray(status.poses)
            ? status.poses.filter((pose) => pose.available).map((pose) => ({ id: pose.id, label: pose.id === state.pose ? pose.id : pose.id }))
            : [];
        const entries = poses.length > 0
            ? poses
            : [
                { id: "Bob_Idle", label: "Bob_Idle" },
                { id: "Bob_IdleAimRifle", label: "Bob_IdleAimRifle" },
                { id: "Bob_IdleAimHandgun", label: "Bob_IdleAimHandgun" },
                { id: "Bob_IdleNoAimRifle", label: "Bob_IdleNoAimRifle" },
                { id: "Bob_Idle2H_Heavy", label: "Bob_Idle2H_Heavy" },
            ];
        if (!entries.some((entry) => entry.id === state.pose)) {
            entries.push({ id: state.pose, label: state.pose });
        }
        setSelectOptions(poseSelect, entries, state.pose);
    }

    function buildNumberSlider({ value, min, max, step, onCommit, onInvalid = null, integer = false }) {
        const row = el("div", { className: "model-preview-slider-row" });
        const number = el("input", {
            type: "number",
            step: "any",
            attrs: { "aria-label": "значение" },
        });
        number.value = formatNumber(value);
        const slider = el("input", {
            type: "range",
            min: String(min),
            max: String(max),
            step: String(step),
            attrs: { "aria-label": "слайдер" },
        });
        slider.value = typeof value === "number" && Number.isFinite(value)
            ? String(Math.min(max, Math.max(min, value)))
            : String(0);
        let lastValue = typeof value === "number" && Number.isFinite(value) ? value : null;
        const commit = (raw, fromSlider) => {
            if (raw === "" || raw === null) {
                lastValue = null;
                if (fromSlider) number.value = "";
                onCommit(null);
                return;
            }
            const num = Number(raw);
            if (!Number.isFinite(num)) {
                if (typeof onInvalid === "function") onInvalid(raw);
                return;
            }
            lastValue = num;
            if (fromSlider) number.value = formatNumber(num);
            else slider.value = String(Math.min(max, Math.max(min, num)));
            onCommit(num);
        };
        slider.addEventListener("input", () => commit(slider.value, true));
        attachLiveNumberField(number, {
            fallbackStep: Number(step) > 0 ? Number(step) : 1,
            commit: (raw) => commit(raw, false),
        });
        row.append(number, slider);
        void integer;
        void lastValue;
        return row;
    }

    function renderEditPanel(state, modelData) {
        const target = state.target;
        const editorState = state.editorState;
        editHeader.textContent = "";
        editHint.textContent = "";
        if (!target) {
            editMount.innerHTML = "";
            editControls = null;
            lastEditPanelKey = null;
            editHeader.textContent = "Модель не выбрана";
            return;
        }
        const sourceLabel = MODEL_SOURCES.find((entry) => entry.id === state.source)?.label ?? state.source;
        editHeader.textContent = `${sourceLabel} · ${target.key}${target.slot ? ` · ${target.slot}` : ""}`;
        if (!target.editable) {
            editMount.innerHTML = "";
            editControls = null;
            lastEditPanelKey = null;
            editHint.textContent = target.editDisabledReason || "Модель доступна только для просмотра.";
            return;
        }
        if (!editorState) {
            editMount.innerHTML = "";
            editControls = null;
            lastEditPanelKey = null;
            editHint.textContent = "Редактор модели не готов.";
            return;
        }
        const effective = vm.getEffectiveModel(modelData);
        const names = vm.getAttachmentNames(modelData);
        const isBackMode = state.mode === "back";
        // В режиме «Оружие на спине» активным может быть attachment локации,
        // которого у модели ещё нет: тогда изменение offset/rotate создаст его.
        const active = state.activeAttachment && (names.includes(state.activeAttachment) || isBackMode)
            ? state.activeAttachment
            : names[0] ?? null;
        const activeMissing = Boolean(active) && !names.includes(active);
        const optionNames = activeMissing ? [...names, active] : names;
        const panelKey = `${target.kind}:${target.key}:${target.slot ?? ""}:${active ?? ""}:${optionNames.join(",")}`;
        const needsRebuild = panelKey !== lastEditPanelKey || !editControls;

        if (needsRebuild) {
            editMount.innerHTML = "";
            editControls = { scaleNumber: null, scaleSlider: null, attachmentSelect: null, vectors: {}, rawTextarea: null, rawError: null };
            const scaleWrap = el("div", { className: "model-preview-edit-group" });
            const scaleNumber = el("input", { type: "number", step: "any", min: "0", attrs: { "aria-label": "scale" } });
            scaleNumber.value = formatNumber(effective.scale);
            const scaleSlider = el("input", {
                type: "range",
                min: "0.0001",
                max: "3",
                step: "0.0001",
                attrs: { "aria-label": "scale слайдер" },
            });
            scaleSlider.value = String(Math.min(3, Math.max(0.0001, effective.scale || 1)));
            const commitScale = (raw, fromSlider) => {
                if (raw === "" || raw === null) {
                    vm.setScale("");
                    onEdited?.();
                    scheduleRender();
                    return;
                }
                const num = Number(raw);
                if (!Number.isFinite(num) || num <= 0) {
                    setEditError("scale должен быть положительным числом.");
                    return;
                }
                const result = vm.setScale(num);
                if (result?.ok === false) setEditError(result.error ?? "Некорректный scale.");
                else {
                    setEditError("");
                    onEdited?.();
                    scheduleRender();
                }
                if (fromSlider) scaleNumber.value = formatNumber(num);
                else scaleSlider.value = String(Math.min(3, Math.max(0.0001, num)));
            };
            scaleSlider.addEventListener("input", () => commitScale(scaleSlider.value, true));
            attachLiveNumberField(scaleNumber, {
                fallbackStep: 0.0001,
                commit: (raw) => commitScale(raw, false),
            });
            const scaleRow = el("div", { className: "model-preview-slider-row" });
            scaleRow.append(scaleNumber, scaleSlider);
            scaleWrap.append(
                el("div", { className: "model-preview-label", text: "scale (масштаб модели)" }),
                scaleRow,
            );
            editControls.scaleNumber = scaleNumber;
            editControls.scaleSlider = scaleSlider;
            editMount.append(scaleWrap);

            const attSelect = el("select", { attrs: { "aria-label": "Attachment" } });
            if (optionNames.length === 0) attSelect.append(option("", "— нет attachment'ов —"));
            for (const name of optionNames) {
                const missing = name === active && activeMissing;
                attSelect.append(option(name, missing ? `${name} (создать)` : name));
            }
            if (active) attSelect.value = active;
            attSelect.disabled = optionNames.length === 0;
            attSelect.addEventListener("change", () => {
                setEditError("");
                vm.setActiveAttachment(attSelect.value);
                scheduleRender();
            });
            editControls.attachmentSelect = attSelect;
            editMount.append(field("Attachment для правки", attSelect));

            if (activeMissing && active) {
                const createWrap = el("div", { className: "model-preview-edit-group" });
                const createBtn = el("button", {
                    type: "button",
                    text: `Создать attachment «${active}»`,
                    title: "Добавить attachment с нулевыми offset/rotate — дальше двигайте ползунками",
                });
                createBtn.addEventListener("click", () => {
                    setEditError("");
                    const result = vm.setAttachmentVectors(active, { offset: [0, 0, 0], rotate: [0, 0, 0] }, null);
                    if (result?.ok === false) setEditError(result.error ?? "Не удалось создать attachment.");
                    else {
                        onEdited?.();
                        scheduleRender();
                    }
                });
                createWrap.append(
                    createBtn,
                    el("div", {
                        className: "field-hint",
                        text: `У модели нет attachment «${active}» — измените offset/rotate ниже или нажмите «Создать», чтобы добавить его.`,
                    }),
                );
                editMount.append(createWrap);
                editControls.createAttachmentButton = createBtn;
            }

            const spec = active && effective.attachments[active] ? effective.attachments[active] : {};
            const seedSpec = active && modelData?.attachments?.[active]
                ? modelData.attachments[active]
                : null;
            if (active) {
                const vecGroup = el("div", { className: "model-preview-vectors" });
                for (const key of ["offset", "rotate"]) {
                    const isRotate = key === "rotate";
                    const values = Array.isArray(spec[key]) ? spec[key] : [null, null, null];
                    const rowsWrap = el("div", { className: "model-preview-vector" });
                    rowsWrap.append(el("div", { className: "model-preview-label", text: isRotate ? "rotate (градусы)" : "offset" }));
                    const axisInputs = {};
                    for (let axis = 0; axis < 3; axis += 1) {
                        const row = el("div", { className: "model-preview-axis-row" });
                        row.append(el("span", { className: "model-preview-axis", text: AXES[axis] }));
                        const control = buildNumberSlider({
                            value: values[axis],
                            min: isRotate ? -180 : -1,
                            max: isRotate ? 180 : 1,
                            step: isRotate ? 0.5 : 0.001,
                            onInvalid: (raw) => setEditError(`${key}: «${raw}» — не число.`),
                            onCommit: (num) => {
                                const valuesNow = AXES.map((_, index) => parseFloatOrNull(axisInputs[index].number.value));
                                if (num === null) {
                                    valuesNow[axis] = null;
                                    if (valuesNow.every((entry) => entry === null)) {
                                        const result = vm.setAttachmentVectors(active, { [key]: null }, seedSpec);
                                        if (result?.ok === false) setEditError(result.error ?? "Некорректное значение.");
                                        else {
                                            setEditError("");
                                            onEdited?.();
                                            scheduleRender();
                                        }
                                    } else {
                                        setEditError(`${key}: заполните все три координаты или очистите все три.`);
                                    }
                                    return;
                                }
                                // При вводе одного числа пустые оси считаем нулями, чтобы
                                // слайдеры работали и для частично заданных векторов.
                                const updated = valuesNow.map((entry) => entry ?? 0);
                                updated[axis] = num;
                                const result = vm.setAttachmentVectors(active, { [key]: updated }, seedSpec);
                                if (result?.ok === false) setEditError(result.error ?? "Некорректное значение.");
                                else {
                                    setEditError("");
                                    onEdited?.();
                                    scheduleRender();
                                }
                            },
                        });
                        const numberInput = control.children[0];
                        const sliderInput = control.children[1];
                        axisInputs[axis] = { number: numberInput, slider: sliderInput };
                        row.append(control);
                        rowsWrap.append(row);
                    }
                    editControls.vectors[key] = axisInputs;
                    vecGroup.append(rowsWrap);
                }
                editMount.append(vecGroup);
            }

            const rawWrap = el("div", { className: "model-preview-raw" });
            const rawTextarea = el("textarea", {
                rows: 6,
                className: "mono",
                attrs: { spellcheck: "false", "aria-label": "attachment JSON" },
            });
            rawTextarea.value = editorState.rawJson ?? "";
            const rawError = el("div", { className: "model-field-error hidden" });
            rawTextarea.addEventListener("input", () => {
                const result = vm.setRawJson(rawTextarea.value);
                if (result?.ok === false) {
                    rawError.textContent = result.error ?? "Некорректный JSON.";
                    rawError.classList.remove("hidden");
                } else {
                    rawError.textContent = "";
                    rawError.classList.add("hidden");
                    setEditError("");
                    onEdited?.();
                    scheduleRender();
                }
            });
            rawWrap.append(
                el("div", { className: "model-preview-label", text: "attachment JSON (переопределения слота)" }),
                rawTextarea,
                rawError,
            );
            editControls.rawTextarea = rawTextarea;
            editControls.rawError = rawError;
            editMount.append(rawWrap);
            lastEditPanelKey = panelKey;
        } else {
            // Не перестраиваем поля, пока пользователь редактирует, но синхронизируем
            // значения, если фокус не внутри панели.
            if (!editMount.contains(document.activeElement)) {
                const effectiveNow = vm.getEffectiveModel(modelData);
                if (editControls.scaleNumber) editControls.scaleNumber.value = formatNumber(effectiveNow.scale);
                if (editControls.scaleSlider) {
                    editControls.scaleSlider.value = String(Math.min(3, Math.max(0.0001, effectiveNow.scale || 1)));
                }
                if (editControls.attachmentSelect) {
                    const syncNames = activeMissing ? [...names, active] : names;
                    editControls.attachmentSelect.innerHTML = "";
                    for (const name of syncNames) {
                        const missing = name === active && activeMissing;
                        editControls.attachmentSelect.append(option(name, missing ? `${name} (создать)` : name));
                    }
                    if (active) editControls.attachmentSelect.value = active;
                    editControls.attachmentSelect.disabled = syncNames.length === 0;
                }
                if (active) {
                    const spec = effectiveNow.attachments[active] ?? {};
                    for (const key of ["offset", "rotate"]) {
                        const inputs = editControls.vectors[key] ?? {};
                        const values = Array.isArray(spec[key]) ? spec[key] : [null, null, null];
                        const min = key === "rotate" ? -180 : -1;
                        const max = key === "rotate" ? 180 : 1;
                        for (let axis = 0; axis < 3; axis += 1) {
                            const control = inputs[axis];
                            if (!control) continue;
                            if (control.number) control.number.value = formatNumber(values[axis]);
                            if (control.slider) {
                                const value = typeof values[axis] === "number" ? values[axis] : 0;
                                control.slider.value = String(Math.min(max, Math.max(min, value)));
                            }
                        }
                    }
                }
                if (editControls.rawTextarea) editControls.rawTextarea.value = editorState.rawJson ?? "";
                if (editControls.rawError) {
                    editControls.rawError.textContent = editorState.rawJsonError ?? "";
                    editControls.rawError.classList.toggle("hidden", !editorState.rawJsonError);
                }
            }
        }
        editHint.textContent = target.kind === "base-slot"
            ? "Правки применяются к слоту base-элемента (override attachment/scale) и сохраняются кнопкой «Сохранить» в шапке."
            : "Правки применяются к in-memory pack.json (модель пака) и сохраняются кнопкой «Сохранить» в шапке.";
    }

    function parseFloatOrNull(text) {
        if (text === null || text === undefined) return null;
        const trimmed = String(text).trim();
        if (trimmed === "") return null;
        const num = Number(trimmed);
        return Number.isFinite(num) ? num : null;
    }

    function renderDiagnostics(warnings, modelData, characterData) {
        diagnosticsBox.innerHTML = "";
        if (warnings.length === 0) {
            const li = el("li", { className: "muted", text: "Предупреждений нет." });
            diagnosticsBox.append(li);
        } else {
            for (const warning of warnings) {
                diagnosticsBox.append(el("li", { text: warning }));
            }
        }
        infoBox.innerHTML = "";
        const add = (name, value) => {
            infoBox.append(el("dt", { text: name }), el("dd", { text: value }));
        };
        const state = vm.getState();
        add("Game media", state.status?.game?.found
            ? `найден (${state.status.game.source})`
            : (state.status?.game?.reason ?? "не найден"));
        if (modelData) {
            add("Модель", `${modelData.name ?? modelData.id} [${modelData.format}]`);
            add("Масштаб", String(vm.getEffectiveModel(modelData).scale));
            add("Треугольники", String(modelData.triangleCount ?? "—"));
            add("Текстура", modelData.texture?.name ?? "нет");
        } else if (lastModelError) {
            add("Модель", `ошибка: ${lastModelError}`);
        }
        if (characterData) {
            add("Персонаж", `${characterData.model} · ${characterData.pose}`);
            add("Треугольники тела", String(characterData.triangleCount ?? "—"));
        } else if (lastCharacterError && (state.mode === "character" || state.mode === "both")) {
            add("Персонаж", `ошибка: ${lastCharacterError}`);
        }
        if (state.mode === "back") {
            const backSelection = vm.getBackSelection(characterData);
            add("На спине", backSelection.attachmentType
                ? `${backSelection.location} (${backSelection.attachmentType})`
                : backSelection.location);
        }
        add("Метки", (MARKER_NAMES).join(", "));
    }

    // ------------------------------ render ------------------------------
    function scheduleRender() {
        if (destroyed || scheduleQueued) return;
        scheduleQueued = true;
        queueMicrotask(() => {
            scheduleQueued = false;
            if (!destroyed) renderNow().catch(() => {});
        });
    }

    async function renderNow() {
        if (destroyed) return;
        const token = ++renderToken;
        const initialState = vm.getState();
        syncPoseOptions(initialState);
        syncSelectControls(initialState);
        const [modelResult, characterResult] = await Promise.all([
            loadModelIfNeeded(initialState.request),
            loadCharacterIfNeeded(initialState),
        ]);
        if (destroyed || token !== renderToken) return;
        const modelData = modelResult.data;
        const characterData = characterResult.data;
        vm.chooseActiveAttachment(modelData, initialState.activeAttachment);
        const state = vm.getState();
        syncSelectControls(state, characterData);
        const transforms = vm.getTransforms({ serverModel: modelData, characterData }).transforms;
        const warnings = vm.getDiagnostics({ serverModel: modelData, characterData });
        if (modelResult.error && modeUsesWeapon(state.mode)) {
            warnings.unshift(`Модель не загружена: ${modelResult.error}`);
        }
        if (characterResult.error && modeUsesCharacter(state.mode)) {
            warnings.unshift(`Персонаж не загружен: ${characterResult.error}`);
        }
        // Сообщение об ошибке модели показываем и в оверлее, чтобы было видно без панели.
        const primaryError = modelResult.error && modeUsesWeapon(state.mode)
            ? modelResult.error
            : characterResult.error && modeUsesCharacter(state.mode)
                ? characterResult.error
                : null;
        showOverlay(primaryError ? `Ошибка: ${primaryError}` : "", Boolean(primaryError));

        if (scene) {
            await scene.setModel(modelData);
            await scene.setCharacter(characterData);
            if (destroyed || token !== renderToken) return;
            const flagsKey = JSON.stringify(state.flags);
            if (flagsKey !== lastFlagsKey) {
                lastFlagsKey = flagsKey;
                scene.setFlags(state.flags);
            }
            const renderKey = [
                state.request?.source ?? "",
                state.request?.id ?? "",
                state.mode,
                state.slot,
                state.bone,
                state.backLocation,
                state.backWithBag,
                state.sex,
                state.pose,
                state.characterScale,
            ].join("|");
            scene.setTransforms(transforms, { fit: renderKey !== lastRenderKey });
            lastRenderKey = renderKey;
        }
        renderEditPanel(state, modelData);
        renderDiagnostics(warnings, modelData, characterData);
        // Индикатор несохранённых правок — общий бейдж в шапке; здесь только подсказка.
        saveState.textContent = state.request?.editable
            ? "Общие кнопки «Сохранить» / «Проверить» в шапке работают с активной сессией (пак или база)."
            : "Выбранная модель доступна только для просмотра.";
    }

    function render() {
        if (destroyed) return;
        renderNow().catch((error) => showOverlay(`Ошибка отрисовки: ${error.message}`, true));
    }

    const initial = vm.getState();
    for (const [name, input] of Object.entries(flagInputs)) input.checked = Boolean(initial.flags[name]);
    vFlipSelect.value = initial.flags.vFlip ?? "auto";
    render();
    refreshStatus().then(() => scheduleRender());

    function destroy() {
        destroyed = true;
        scene?.destroy();
        root.remove();
    }

    return { render, refresh: () => { invalidate(); return refreshStatus().then(() => render()); }, destroy, invalidate };
}
