import * as THREE from "/vendor/three.module.js";
import { OrbitController } from "./orbit.js";

const elements = {
    gameStatus: document.getElementById("gameStatus"),
    modelSelect: document.getElementById("modelSelect"),
    scaleInput: document.getElementById("scaleInput"),
    pzAxesInput: document.getElementById("pzAxesInput"),
    modeSelect: document.getElementById("modeSelect"),
    wireframeInput: document.getElementById("wireframeInput"),
    doubleSideInput: document.getElementById("doubleSideInput"),
    flipYInput: document.getElementById("flipYInput"),
    gridInput: document.getElementById("gridInput"),
    resetViewBtn: document.getElementById("resetViewBtn"),
    canvas: document.getElementById("canvas"),
    overlayStatus: document.getElementById("overlayStatus"),
    infoTitle: document.getElementById("infoTitle"),
    infoNote: document.getElementById("infoNote"),
    infoStats: document.getElementById("infoStats"),
    infoWarnings: document.getElementById("infoWarnings"),
};

const state = {
    models: [],
    data: null,
    scale: 1,
    meshes: [],
    materials: [],
    texture: null,
    textureWarning: null,
    helperRoot: null,
    loadingToken: 0,
};

const canvas = elements.canvas;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x10141b);

const camera = new THREE.PerspectiveCamera(45, 1, 0.001, 100000);
const controls = new OrbitController(camera, canvas);

const modelRoot = new THREE.Group();
scene.add(modelRoot);

scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
keyLight.position.set(3, 5, 4);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x88aaff, 1.0);
fillLight.position.set(-4, 1, -3);
scene.add(fillLight);

function resize() {
    const parent = canvas.parentElement;
    const width = Math.max(1, parent.clientWidth);
    const height = Math.max(1, parent.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
}

if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(resize).observe(canvas.parentElement);
}
window.addEventListener("resize", resize);
resize();

function setStatus(text, isError = false) {
    if (!text) {
        elements.overlayStatus.classList.add("hidden");
        return;
    }
    elements.overlayStatus.textContent = text;
    elements.overlayStatus.classList.remove("hidden");
    elements.overlayStatus.classList.toggle("error", isError);
}

function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
}

function formatNumber(value) {
    if (!Number.isFinite(value)) return "—";
    return Number(value.toFixed(4)).toString();
}

function formatVec(vector) {
    return vector.map(formatNumber).join(", ");
}

function renderWarnings(warnings) {
    const box = elements.infoWarnings;
    clearNode(box);
    if (!warnings.length) {
        box.classList.add("hidden");
        return;
    }
    const heading = document.createElement("strong");
    heading.textContent = "Предупреждения";
    const list = document.createElement("ul");
    for (const warning of warnings) {
        const item = document.createElement("li");
        item.textContent = warning;
        list.append(item);
    }
    box.append(heading, list);
    box.classList.remove("hidden");
}

function addStat(name, value) {
    const dt = document.createElement("dt");
    dt.textContent = name;
    const dd = document.createElement("dd");
    dd.textContent = value;
    elements.infoStats.append(dt, dd);
}

function renderInfo() {
    const data = state.data;
    if (!data) return;
    elements.infoTitle.textContent = data.label;
    elements.infoNote.textContent = data.note ?? "";
    clearNode(elements.infoStats);
    addStat("Формат", data.format === "x" ? ".x (DirectX)" : ".fbx (binary)");
    addStat("Файл", data.file);
    addStat("Меши", data.meshes.map((mesh) => mesh.name).join(", "));
    addStat("Вершины", String(data.vertexCount));
    addStat("Треугольники", String(data.triangleCount));
    addStat("BBox min", formatVec(data.bounds.min));
    addStat("BBox max", formatVec(data.bounds.max));
    addStat("Масштаб", String(state.scale));
    if (data.format === "fbx") addStat("pzAxes", data.pzAxes ? "да (Z→−Z, как в PZ)" : "нет");
    addStat(
        "Текстура",
        state.texture
            ? `${data.texture.name} (загружена)`
            : data.texture
                ? `${data.texture.name}…`
                : "нет",
    );
    renderWarnings([...(data.warnings ?? []), ...(state.textureWarning ? [state.textureWarning] : [])]);
}

function buildMaterial(meshData) {
    const mode = elements.modeSelect.value;
    const side = elements.doubleSideInput.checked ? THREE.DoubleSide : THREE.FrontSide;
    const wireframe = elements.wireframeInput.checked;
    const hasMap = Boolean(meshData.uvs?.length && state.texture);
    if (mode === "normal") {
        return new THREE.MeshNormalMaterial({ side, wireframe });
    }
    if (mode === "basic") {
        return new THREE.MeshBasicMaterial({
            map: hasMap ? state.texture : null,
            color: hasMap ? 0xffffff : 0x9aa4b2,
            side,
            wireframe,
        });
    }
    return new THREE.MeshStandardMaterial({
        map: hasMap ? state.texture : null,
        color: hasMap ? 0xffffff : 0x9aa4b2,
        roughness: 0.65,
        metalness: 0.05,
        side,
        wireframe,
    });
}

function rebuildMaterials() {
    for (const material of state.materials) material.dispose();
    state.materials = [];
    for (const mesh of state.meshes) {
        const material = buildMaterial(mesh.data);
        mesh.object.material = material;
        state.materials.push(material);
    }
}

function disposeObject(root) {
    root.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) {
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            for (const material of materials) material.dispose();
        }
    });
}

function disposeModel() {
    disposeObject(modelRoot);
    modelRoot.clear();
    state.meshes = [];
    state.materials = [];
    if (state.texture) {
        state.texture.dispose();
        state.texture = null;
    }
    state.data = null;
    state.textureWarning = null;
}

function disposeHelper() {
    if (!state.helperRoot) return;
    disposeObject(state.helperRoot);
    scene.remove(state.helperRoot);
    state.helperRoot = null;
}

function buildModelGeometry() {
    const data = state.data;
    modelRoot.clear();
    state.meshes = [];
    state.materials = [];
    for (const meshData of data.meshes) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(meshData.positions, 3));
        if (meshData.normals?.length) {
            geometry.setAttribute("normal", new THREE.Float32BufferAttribute(meshData.normals, 3));
        }
        if (meshData.uvs?.length) {
            geometry.setAttribute("uv", new THREE.Float32BufferAttribute(meshData.uvs, 2));
        }
        geometry.setIndex(meshData.indices);
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        const material = buildMaterial(meshData);
        const object = new THREE.Mesh(geometry, material);
        object.name = meshData.name;
        modelRoot.add(object);
        state.materials.push(material);
        state.meshes.push({ object, geometry, data: meshData });
    }
    modelRoot.scale.setScalar(state.scale);
}

function loadTexture(data, token) {
    if (!data.texture?.url) return;
    const loader = new THREE.TextureLoader();
    loader.load(
        data.texture.url,
        (texture) => {
            if (token !== state.loadingToken) {
                texture.dispose();
                return;
            }
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.flipY = elements.flipYInput.checked;
            texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            texture.needsUpdate = true;
            state.texture = texture;
            state.textureWarning = null;
            rebuildMaterials();
            renderInfo();
        },
        undefined,
        () => {
            if (token !== state.loadingToken) return;
            state.textureWarning = `Не удалось загрузить текстуру «${data.texture.name}».`;
            renderInfo();
        },
    );
}

function scaledBounds() {
    const bounds = state.data.bounds;
    return {
        min: bounds.min.map((value) => value * state.scale),
        max: bounds.max.map((value) => value * state.scale),
    };
}

function modelCenterRadius() {
    const bounds = scaledBounds();
    const center = new THREE.Vector3(
        (bounds.min[0] + bounds.max[0]) / 2,
        (bounds.min[1] + bounds.max[1]) / 2,
        (bounds.min[2] + bounds.max[2]) / 2,
    );
    const radius = Math.max(
        1e-6,
        0.5 * Math.hypot(
            bounds.max[0] - bounds.min[0],
            bounds.max[1] - bounds.min[1],
            bounds.max[2] - bounds.min[2],
        ),
    );
    return { center, radius, bounds };
}

function niceSize(value) {
    if (!Number.isFinite(value) || value <= 0) return 1;
    const exponent = Math.floor(Math.log10(value));
    const base = value / 10 ** exponent;
    const nice = base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10;
    return nice * 10 ** exponent;
}

function updateHelper() {
    disposeHelper();
    if (!elements.gridInput.checked || !state.data) return;
    const { bounds, radius } = modelCenterRadius();
    const size = niceSize(radius * 2.4);
    const grid = new THREE.GridHelper(size, 20, 0x50617a, 0x2b3546);
    grid.material.transparent = true;
    grid.material.opacity = 0.8;
    grid.position.set(
        (bounds.min[0] + bounds.max[0]) / 2,
        bounds.min[1],
        (bounds.min[2] + bounds.max[2]) / 2,
    );
    const axes = new THREE.AxesHelper(size * 0.35);
    axes.position.copy(grid.position);
    const group = new THREE.Group();
    group.add(grid, axes);
    scene.add(group);
    state.helperRoot = group;
}

function fitCamera() {
    if (!state.data) return;
    const { center, radius } = modelCenterRadius();
    const fov = (camera.fov * Math.PI) / 180;
    const distance = (radius / Math.sin(fov / 2)) * 1.35;
    controls.minDistance = Math.max(radius * 0.05, 1e-5);
    controls.maxDistance = Math.max(radius * 50, 10);
    camera.near = Math.max(radius * 0.001, 1e-5);
    camera.far = Math.max(radius * 200, 100);
    camera.updateProjectionMatrix();
    controls.setView({
        target: center,
        distance,
        yaw: Math.PI * 0.22,
        pitch: 0.28,
    });
}

async function loadModel(id, { preserveScale = false } = {}) {
    const token = ++state.loadingToken;
    setStatus("Загрузка модели…");
    try {
        const descriptor = state.models.find((model) => model.id === id);
        const params = new URLSearchParams();
        if (descriptor?.format === "fbx" && !elements.pzAxesInput.checked) params.set("pzAxes", "0");
        const query = params.toString() ? `?${params.toString()}` : "";
        const response = await fetch(`/api/prototype/model/${encodeURIComponent(id)}${query}`);
        const payload = await response.json();
        if (!response.ok || !payload.ok) {
            throw new Error(payload.error || `HTTP ${response.status}`);
        }
        if (token !== state.loadingToken) return;

        disposeModel();
        state.data = payload;
        const isFbx = payload.format === "fbx";
        elements.pzAxesInput.disabled = !isFbx;
        elements.pzAxesInput.checked = isFbx ? payload.pzAxes : false;
        if (!preserveScale) elements.scaleInput.value = String(payload.suggestedScale);
        let scale = Number(elements.scaleInput.value);
        if (!Number.isFinite(scale) || scale <= 0) {
            scale = payload.suggestedScale;
            elements.scaleInput.value = String(scale);
        }
        state.scale = scale;

        buildModelGeometry();
        loadTexture(payload, token);
        updateHelper();
        fitCamera();
        renderInfo();
        setStatus("");
    } catch (error) {
        if (token !== state.loadingToken) return;
        setStatus(`Ошибка: ${error.message}`, true);
    }
}

async function init() {
    try {
        const response = await fetch("/api/prototype/models");
        const payload = await response.json();
        if (!response.ok || !payload.ok) {
            throw new Error(payload.error || `HTTP ${response.status}`);
        }
        state.models = payload.models;
        elements.gameStatus.textContent = payload.gameDir
            ? `PZ media: ${payload.gameDir}`
            : "PZ media не найден";
        elements.gameStatus.title = payload.gameDir ?? "Запустите с --game <ProjectZomboid/media>";
        clearNode(elements.modelSelect);
        for (const model of payload.models) {
            const option = document.createElement("option");
            option.value = model.id;
            option.textContent = `${model.label}${model.available ? "" : " (недоступна)"}`;
            option.disabled = !model.available;
            elements.modelSelect.append(option);
        }
        const firstAvailable = payload.models.find((model) => model.available);
        if (!firstAvailable) {
            setStatus("Нет доступных моделей: проверьте пути к игре и файлам пака.", true);
            return;
        }
        elements.modelSelect.value = firstAvailable.id;
        elements.pzAxesInput.checked = firstAvailable.format === "fbx" ? firstAvailable.pzAxesDefault : false;
        await loadModel(firstAvailable.id, { preserveScale: false });
    } catch (error) {
        setStatus(`Ошибка инициализации: ${error.message}`, true);
    }
}

elements.modelSelect.addEventListener("change", () => {
    const descriptor = state.models.find((model) => model.id === elements.modelSelect.value);
    elements.pzAxesInput.checked = descriptor?.format === "fbx" ? descriptor.pzAxesDefault : false;
    loadModel(elements.modelSelect.value, { preserveScale: false });
});

elements.pzAxesInput.addEventListener("change", () => {
    if (state.data?.format === "fbx") {
        loadModel(state.data.id, { preserveScale: true });
    }
});

elements.scaleInput.addEventListener("change", () => {
    const value = Number(elements.scaleInput.value);
    if (!Number.isFinite(value) || value <= 0) {
        elements.scaleInput.value = String(state.scale || 1);
        return;
    }
    state.scale = value;
    modelRoot.scale.setScalar(value);
    updateHelper();
    fitCamera();
    renderInfo();
});

elements.modeSelect.addEventListener("change", rebuildMaterials);
elements.doubleSideInput.addEventListener("change", rebuildMaterials);
elements.wireframeInput.addEventListener("change", rebuildMaterials);
elements.flipYInput.addEventListener("change", () => {
    if (!state.texture) return;
    state.texture.flipY = elements.flipYInput.checked;
    state.texture.needsUpdate = true;
});
elements.gridInput.addEventListener("change", updateHelper);
elements.resetViewBtn.addEventListener("click", fitCamera);

renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
});

init();
