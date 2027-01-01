/**
 * Тонкая обёртка над three.js для вкладки «Модель».
 * Умеет:
 *  - строить меш из JSON `/api/model3d` / `/api/character3d`;
 *  - загружать PNG-текстуру (через TextureLoader);
 *  - держать сетку 1×1, оси, bbox, линейку масштаба, wireframe, маркеры точек;
 *  - применять row-vector матрицы PZ (через `THREE.Matrix4.fromArray`).
 * Домен (VM, HTTP, сессии) сюда не попадает.
 */

import * as THREE from "/vendor/three.module.js";
import { OrbitController } from "./orbit.js";
import { resolveFlipY } from "./vm.js";

/**
 * Сетка с ячейкой 0.1 м и яркими линиями на целых метрах (сетка 1×1 м).
 */
function makeMetreGrid(minX, maxX, minZ, maxZ, y) {
    const spanX = Math.min(Math.max(maxX - minX, 1), 40);
    const spanZ = Math.min(Math.max(maxZ - minZ, 1), 40);
    const x0 = Math.max(-20, Math.min(20, minX));
    const z0 = Math.max(-20, Math.min(20, minZ));
    const positions = [];
    const colors = [];
    const minor = [0x3b / 255, 0x44 / 255, 0x56 / 255];
    const major = [0x7c / 255, 0x8a / 255, 0xa0 / 255];
    const pushLine = (ax, az, bx, bz, isMajor) => {
        positions.push(ax, y, az, bx, y, bz);
        const c = isMajor ? major : minor;
        colors.push(c[0], c[1], c[2], c[0], c[1], c[2]);
    };
    const stepsX = Math.round(spanX * 10);
    const stepsZ = Math.round(spanZ * 10);
    for (let i = 0; i <= stepsX; i += 1) {
        const x = x0 + i / 10;
        pushLine(x, z0, x, z0 + spanZ, i % 10 === 0);
    }
    for (let i = 0; i <= stepsZ; i += 1) {
        const z = z0 + i / 10;
        pushLine(x0, z, x0 + spanX, z, i % 10 === 0);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.6,
    });
    return new THREE.LineSegments(geometry, material);
}

function disposeNode(node) {
    node.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const material of materials) {
                // Текстуры из textureCache принадлежат сцене и переиспользуются между
                // пересборками меша; их освобождает disposeTextureCache().
                if (material.map && !material.map.userData?.sharedTexture) material.map.dispose();
                material.dispose();
            }
        }
    });
}

function buildMeshObject(meshData, materialOptions = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(meshData.positions ?? [], 3));
    if (meshData.normals?.length) {
        geometry.setAttribute("normal", new THREE.Float32BufferAttribute(meshData.normals, 3));
    }
    if (meshData.uvs?.length) {
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(meshData.uvs, 2));
    }
    if (meshData.indices?.length) geometry.setIndex(meshData.indices);
    if (!meshData.normals?.length) geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.65,
        metalness: 0.05,
        side: materialOptions.doubleSide === false ? THREE.FrontSide : THREE.DoubleSide,
        wireframe: Boolean(materialOptions.wireframe),
    });
    const object = new THREE.Mesh(geometry, material);
    object.name = meshData.name ?? "Mesh";
    return object;
}

function makeTextSprite(text, color = "#ffffff") {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const fontSize = 22;
    if (!ctx) return new THREE.Sprite(new THREE.SpriteMaterial({ color }));
    ctx.font = `${fontSize}px system-ui, sans-serif`;
    const width = Math.ceil(ctx.measureText(text).width) + 16;
    const height = fontSize + 14;
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext("2d");
    c.font = `${fontSize}px system-ui, sans-serif`;
    c.fillStyle = "rgba(15, 20, 30, 0.78)";
    c.fillRect(0, 0, width, height);
    c.fillStyle = color;
    c.fillText(text, 8, fontSize + 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 999;
    // Высота спрайта в мировых единицах 1 (масштабируется вызывающим), ширина — по пропорции текста.
    sprite.userData.aspect = width / height;
    return sprite;
}

function setSpriteHeight(sprite, height) {
    sprite.scale.set(height * (sprite.userData.aspect ?? 4), height, 1);
}

function makeBboxHelper(box, color = 0x4f8cff) {
    const helper = new THREE.Box3Helper(box, color);
    helper.material.transparent = true;
    helper.material.opacity = 0.65;
    return helper;
}

function niceSize(value) {
    if (!Number.isFinite(value) || value <= 0) return 1e-3;
    const exponent = Math.floor(Math.log10(value));
    const base = value / 10 ** exponent;
    const nice = base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10;
    return nice * 10 ** exponent;
}

function makeRuler(length, position) {
    const group = new THREE.Group();
    const subdivisions = 10;
    const points = [];
    for (let i = 0; i <= subdivisions; i += 1) {
        points.push(new THREE.Vector3((i / subdivisions) * length, 0, 0));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x9ab0d0 }));
    group.add(line);
    const tickScale = length * 0.35;
    for (let i = 0; i <= subdivisions; i += 1) {
        const x = (i / subdivisions) * length;
        const tickHeight = tickScale * (i % 5 === 0 ? 0.18 : 0.09);
        const tick = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(x, 0, 0),
                new THREE.Vector3(x, tickHeight, 0),
            ]),
            new THREE.LineBasicMaterial({ color: 0x9ab0d0 }),
        );
        group.add(tick);
        if (i === 0 || i === subdivisions) {
            const label = makeTextSprite(i === 0 ? "0" : `${Number(length.toFixed(3))}`, "#bfd0e8");
            const labelHeight = Math.max(length * 0.14, 1e-4);
            setSpriteHeight(label, labelHeight);
            label.position.set(x, tickHeight + labelHeight * 0.9, 0);
            group.add(label);
        }
    }
    group.position.copy(position);
    return group;
}

function toThreeMatrix(rowMatrix) {
    return new THREE.Matrix4().fromArray(rowMatrix);
}

function disposeChildren(group) {
    for (const child of [...group.children]) {
        group.remove(child);
        disposeNode(child);
    }
}

/**
 * Создаёт сцену-обёртку.
 * @param {{container: HTMLElement, canvas: HTMLCanvasElement, onError?: Function}} options
 */
export function createPreviewScene({ container, canvas, onError = null }) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141922);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.001, 100000);
    const controls = new OrbitController(camera, canvas);
    controls.rotateSpeed = 0.006;

    const hemi = new THREE.HemisphereLight(0xffffff, 0x3a4658, 2.0);
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(3, 5, 4);
    const fill = new THREE.DirectionalLight(0x88aaff, 1.0);
    fill.position.set(-4, 1, -3);
    scene.add(hemi, key, fill);

    const helperRoot = new THREE.Group();
    const characterRoot = new THREE.Group();
    const weaponRoot = new THREE.Group();
    const markerRoot = new THREE.Group();
    scene.add(helperRoot, characterRoot, weaponRoot, markerRoot);

    const textureCache = new Map();
    let lastModel = null;
    let lastModelDataRef = null;
    let lastCharacter = null;
    let lastCharacterDataRef = null;
    let lastTransforms = null;
    let flags = { grid: true, axes: true, bbox: true, wireframe: false, markers: true, vFlip: "auto" };
    let disposed = false;
    let needsRender = true;
    let viewInitialized = false;

    function resize() {
        const width = Math.max(1, container.clientWidth || 1);
        const height = Math.max(1, container.clientHeight || 1);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        needsRender = true;
    }

    if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(resize).observe(container);
    }
    window.addEventListener("resize", resize);
    resize();

    function loadTexture(url, flipY = false) {
        if (!url) return Promise.resolve(null);
        const key = `${url}|${flipY ? "flip" : "normal"}`;
        if (textureCache.has(key)) return Promise.resolve(textureCache.get(key));
        return new Promise((resolve) => {
            const loader = new THREE.TextureLoader();
            loader.load(
                url,
                (texture) => {
                    texture.colorSpace = THREE.SRGBColorSpace;
                    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
                    // PZ .x: V не переворачиваем; новые FBX (base/pack): flipY в режиме «авто».
                    // Ручной режим flip/normal применяется к текстуре любого формата.
                    texture.flipY = Boolean(flipY);
                    texture.userData.sharedTexture = true;
                    texture.needsUpdate = true;
                    textureCache.set(key, texture);
                    resolve(texture);
                },
                undefined,
                () => resolve(null),
            );
        });
    }

    function disposeTextureCache() {
        for (const texture of textureCache.values()) texture.dispose();
        textureCache.clear();
    }

    function buildMeshGroup(group, meshes, materialOptions) {
        disposeChildren(group);
        for (const meshData of meshes) {
            const object = buildMeshObject(meshData, materialOptions);
            group.add(object);
        }
    }

    async function refreshModelMaterialAndTexture() {
        if (lastModel?.meshes?.length) {
            const materialOptions = { doubleSide: true, wireframe: flags.wireframe };
            buildMeshGroup(weaponRoot, lastModel.meshes, materialOptions);
            const flipY = resolveFlipY(flags.vFlip, lastModel.format);
            const texture = lastModel.texture?.url ? await loadTexture(lastModel.texture.url, flipY) : null;
            if (texture) {
                for (const child of weaponRoot.children) {
                    if (child.isMesh && child.material) {
                        child.material.map = texture;
                        child.material.color.set(0xffffff);
                        child.material.needsUpdate = true;
                    }
                }
            }
        }
        if (lastCharacter?.meshes?.length) {
            const materialOptions = { doubleSide: true, wireframe: flags.wireframe };
            buildMeshGroup(characterRoot, lastCharacter.meshes, materialOptions);
            const flipY = resolveFlipY(flags.vFlip, lastCharacter.format ?? "x");
            const texture = lastCharacter.texture?.url ? await loadTexture(lastCharacter.texture.url, flipY) : null;
            if (texture) {
                for (const child of characterRoot.children) {
                    if (child.isMesh && child.material) {
                        child.material.map = texture;
                        child.material.color.set(0xffffff);
                        child.material.needsUpdate = true;
                    }
                }
            }
        }
        needsRender = true;
    }

    function computeBounds() {
        const box = new THREE.Box3();
        let has = false;
        if (lastTransforms?.characterMatrix && characterRoot.children.length > 0) {
            characterRoot.updateMatrixWorld(true);
            for (const child of characterRoot.children) {
                box.expandByObject(child);
                has = true;
            }
        }
        if (lastTransforms?.weaponMatrix && weaponRoot.children.length > 0) {
            weaponRoot.updateMatrixWorld(true);
            for (const child of weaponRoot.children) {
                box.expandByObject(child);
                has = true;
            }
        }
        if (!has) {
            box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
        }
        return box;
    }

    function rebuildHelpers() {
        disposeChildren(helperRoot);
        const box = computeBounds();
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 0.05);
        const groundY = box.min.y;
        if (flags.grid) {
            const grid = makeMetreGrid(
                Math.floor(box.min.x - 0.5),
                Math.ceil(box.max.x + 0.5),
                Math.floor(box.min.z - 0.5),
                Math.ceil(box.max.z + 0.5),
                groundY,
            );
            helperRoot.add(grid);
            // Линейка масштаба 1 м вдоль X на переднем плане сетки.
            const rulerLength = niceSize(Math.max(0.1, Math.min(1, maxDim)));
            const ruler = makeRuler(rulerLength, new THREE.Vector3(
                center.x - rulerLength / 2,
                groundY + maxDim * 0.005,
                box.max.z + Math.max(0.05, maxDim * 0.08),
            ));
            helperRoot.add(ruler);
        }
        if (flags.axes) {
            const axes = new THREE.AxesHelper(Math.max(0.1, maxDim * 0.35));
            axes.position.set(center.x, groundY, center.z);
            helperRoot.add(axes);
        }
        if (flags.bbox) {
            const helper = makeBboxHelper(box.clone(), 0x4f8cff);
            helperRoot.add(helper);
        }
        if (flags.markers && lastTransforms?.markers?.length) {
            disposeChildren(markerRoot);
            for (const marker of lastTransforms.markers) {
                const sprite = makeTextSprite(marker.name);
                const pos = marker.position;
                const labelHeight = Math.max(maxDim * 0.08, 0.008);
                sprite.position.set(pos[0], pos[1] + labelHeight * 0.8, pos[2]);
                setSpriteHeight(sprite, labelHeight);
                markerRoot.add(sprite);
                const dot = new THREE.Mesh(
                    new THREE.SphereGeometry(Math.max(0.004, maxDim * 0.008), 10, 8),
                    new THREE.MeshBasicMaterial({ color: 0xffdd66 }),
                );
                dot.position.set(pos[0], pos[1], pos[2]);
                markerRoot.add(dot);
            }
        } else {
            disposeChildren(markerRoot);
        }
        needsRender = true;
    }

    function applyTransforms() {
        if (lastTransforms?.characterMatrix) {
            characterRoot.visible = true;
            characterRoot.matrixAutoUpdate = false;
            characterRoot.matrix.copy(toThreeMatrix(lastTransforms.characterMatrix));
            characterRoot.updateMatrixWorld(true);
        } else {
            characterRoot.visible = false;
            characterRoot.matrixAutoUpdate = true;
        }
        if (lastTransforms?.weaponMatrix) {
            weaponRoot.visible = true;
            weaponRoot.matrixAutoUpdate = false;
            weaponRoot.matrix.copy(toThreeMatrix(lastTransforms.weaponMatrix));
            weaponRoot.updateMatrixWorld(true);
        } else {
            weaponRoot.visible = false;
            weaponRoot.matrixAutoUpdate = true;
        }
        needsRender = true;
    }

    function fitCamera() {
        const box = computeBounds();
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const radius = Math.max(0.05, 0.5 * Math.hypot(size.x, size.y, size.z));
        const fov = (camera.fov * Math.PI) / 180;
        const distance = (radius / Math.sin(fov / 2)) * 1.35;
        controls.target.copy(center);
        controls.minDistance = Math.max(radius * 0.05, 0.0001);
        controls.maxDistance = Math.max(radius * 60, 10);
        camera.near = Math.max(radius * 0.001, 0.0001);
        camera.far = Math.max(radius * 300, 100);
        camera.updateProjectionMatrix();
        controls.distance = distance;
        controls.update();
        viewInitialized = true;
        needsRender = true;
    }

    async function setModel(modelData) {
        if (disposed) return;
        if (modelData && modelData === lastModelDataRef && lastModel) return;
        lastModelDataRef = modelData ?? null;
        lastModel = modelData && modelData.ok ? modelData : null;
        if (!lastModel) disposeChildren(weaponRoot);
        await refreshModelMaterialAndTexture();
        if (!disposed) needsRender = true;
    }

    async function setCharacter(characterData) {
        if (disposed) return;
        if (characterData && characterData === lastCharacterDataRef && lastCharacter) return;
        lastCharacterDataRef = characterData ?? null;
        lastCharacter = characterData && characterData.ok ? characterData : null;
        if (!lastCharacter) disposeChildren(characterRoot);
        else await refreshModelMaterialAndTexture();
        if (!disposed) needsRender = true;
    }

    function setTransforms(transforms, { fit = false } = {}) {
        lastTransforms = transforms ?? null;
        applyTransforms();
        rebuildHelpers();
        if (fit || !viewInitialized) fitCamera();
    }

    function setFlags(nextFlags) {
        flags = { ...flags, ...nextFlags };
        rebuildHelpers();
        if (lastModel || lastCharacter) refreshModelMaterialAndTexture();
    }

    function setFlipY(flipY) {
        setFlags({ vFlip: flipY ? "flip" : "normal" });
    }

    function resetCamera() {
        fitCamera();
    }

    function render() {
        if (disposed) return;
        controls.update();
        renderer.render(scene, camera);
    }

    let raf = null;
    function loop() {
        if (disposed) return;
        raf = requestAnimationFrame(loop);
        render();
    }
    raf = requestAnimationFrame(loop);

    function destroy() {
        disposed = true;
        if (raf !== null) cancelAnimationFrame(raf);
        window.removeEventListener("resize", resize);
        disposeNode(scene);
        disposeTextureCache();
        renderer.dispose();
    }

    return {
        setModel,
        setCharacter,
        setTransforms,
        setFlags,
        setFlipY,
        resetCamera,
        fitCamera,
        destroy,
        getCamera: () => camera,
        getScene: () => scene,
    };
}
