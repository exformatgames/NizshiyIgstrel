/**
 * Thin View for the 3D model & attachment editor (Step 2.3).
 * Shared contract:
 *   mountModelEditor(el, vm, { onChange }) -> { render(), destroy() }
 *
 * Calls VM operations and reports changes through `onChange`. Never touches
 * sessions or global app state.
 */

import {
    createEl,
    createField,
    createSection,
    createSelectField,
    preserveUiState,
    setFieldError,
    setFieldKey,
} from "../../ui/ui-kit.js";

const AXES = ["X", "Y", "Z"];
const HELD_BONES = ["Bip01_Prop1", "Bip01_Prop2"];

function parseVectorInput(inputs) {
    const raw = inputs.map((input) => input.value.trim());
    if (raw.every((s) => s === "")) return null;
    return raw.map((s) => (s === "" ? null : Number(s)));
}

function createVectorRow({
    keyPrefix,
    label,
    values,
    onCommit,
}) {
    const row = createEl("div", { className: "model-vector-row" });
    setFieldKey(row, keyPrefix);
    row.append(createEl("span", { className: "model-vector-label", text: label }));

    const inputs = [];
    const inputsWrap = createEl("div", { className: "model-vector-inputs" });
    for (let i = 0; i < 3; i += 1) {
        const input = createEl("input", {
            type: "number",
            step: "any",
            placeholder: AXES[i],
            value: values?.[i] ?? "",
            attrs: { "aria-label": `${label} ${AXES[i]}` },
        });
        setFieldKey(input, `${keyPrefix}.${AXES[i].toLowerCase()}`);
        inputs.push(input);
        inputsWrap.append(input);
    }

    const errorEl = createEl("span", { className: "field-error", hidden: true });
    const handleChange = () => {
        const vector = parseVectorInput(inputs);
        const result = onCommit(vector);
        if (result && result.ok === false) {
            errorEl.textContent = result.error ?? "Некорректный вектор.";
            errorEl.hidden = false;
        } else {
            errorEl.textContent = "";
            errorEl.hidden = true;
        }
    };
    for (const input of inputs) {
        input.addEventListener("change", handleChange);
    }

    row.append(inputsWrap, errorEl);
    return row;
}

/**
 * Mounts the structured model attachment editor inside `el`.
 */
export function mountModelEditor(el, vm, {
    onChange,
    keyPrefix = "model",
    showRawJson = true,
    showHeldSection = true,
    showWorldSection = true,
    heldBone = HELD_BONES[0],
} = {}) {
    let activeBone = heldBone;
    let mounted = true;
    const listeners = [];

    function notify() {
        if (typeof onChange === "function") onChange(vm.getState());
    }

    function buildAttachmentSection({ sectionKey, title, attachmentName, openByDefault = true }) {
        const vectors = vm.getAttachmentVectors(attachmentName);
        const { details, body } = createSection({
            sectionKey,
            title,
            open: openByDefault,
            bodyClassName: "model-slot-body",
        });

        if (sectionKey === `${keyPrefix}.held`) {
            const boneField = createSelectField({
                key: `${keyPrefix}.held.bone`,
                label: "Кость крепления",
                value: activeBone,
                options: HELD_BONES,
                onChange: (nextBone) => {
                    activeBone = nextBone;
                    render();
                },
            });
            body.append(boneField);
        }

        body.append(
            createVectorRow({
                keyPrefix: `${keyPrefix}.${attachmentName}.offset`,
                label: "Offset",
                values: vectors.offset,
                onCommit: (nextOffset) => {
                    const result = vm.setAttachmentVectors(attachmentName, { offset: nextOffset });
                    if (result.ok) {
                        syncRawJsonArea();
                        notify();
                    }
                    return result;
                },
            }),
            createVectorRow({
                keyPrefix: `${keyPrefix}.${attachmentName}.rotate`,
                label: "Rotate",
                values: vectors.rotate,
                onCommit: (nextRotate) => {
                    const result = vm.setAttachmentVectors(attachmentName, { rotate: nextRotate });
                    if (result.ok) {
                        syncRawJsonArea();
                        notify();
                    }
                    return result;
                },
            }),
        );

        return details;
    }

    let rawJsonTextarea = null;
    let rawJsonField = null;

    function syncRawJsonArea() {
        if (!rawJsonTextarea) return;
        const state = vm.getState();
        if (rawJsonTextarea.value !== state.rawJson) {
            rawJsonTextarea.value = state.rawJson;
        }
        setFieldError(rawJsonField, state.rawJsonError ?? "");
    }

    function render() {
        if (!mounted || !el) return;
        preserveUiState(el, () => {
            el.innerHTML = "";
            rawJsonTextarea = null;
            rawJsonField = null;

            const state = vm.getState();
            const wrap = createEl("div", { className: "model-editor-view" });
            setFieldKey(wrap, keyPrefix);

            if (showHeldSection) {
                wrap.append(buildAttachmentSection({
                    sectionKey: `${keyPrefix}.held`,
                    title: "В руках — StaticModel",
                    attachmentName: activeBone,
                    openByDefault: true,
                }));
            }

            if (showWorldSection) {
                wrap.append(buildAttachmentSection({
                    sectionKey: `${keyPrefix}.world`,
                    title: "На поверхности — WorldStaticModel",
                    attachmentName: "world",
                    openByDefault: true,
                }));
            }

            if (showRawJson) {
                rawJsonTextarea = createEl("textarea", {
                    rows: 6,
                    className: "mono",
                    value: state.rawJson,
                    placeholder: '{\n  "world": { "offset": [0, 0, 0], "rotate": [0, 0, 0] }\n}',
                    onInput: (e) => {
                        const result = vm.setRawJson(e.target.value);
                        setFieldError(rawJsonField, result.ok ? "" : (result.error ?? "Некорректный JSON."));
                        if (result.ok) notify();
                    },
                });
                setFieldKey(rawJsonTextarea, `${keyPrefix}.attachment`);
                rawJsonField = createField({
                    key: `${keyPrefix}.attachment`,
                    label: "attachment (JSON)",
                    control: rawJsonTextarea,
                    error: state.rawJsonError ?? "",
                    className: "span2 model-raw-json",
                });
                wrap.append(rawJsonField);
            }

            el.append(wrap);
        });
    }

    function destroy() {
        mounted = false;
        for (const off of listeners) off();
        listeners.length = 0;
        rawJsonTextarea = null;
        rawJsonField = null;
        if (el) el.innerHTML = "";
    }

    render();
    return { render, destroy };
}
