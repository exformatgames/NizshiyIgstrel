/**
 * Минимальные орбитальные контролы для прототипа спайка (без examples/jsm):
 * ЛКМ — вращение, ПКМ/Shift+ЛКМ — панорама, колесо — зум, два пальца — пинч.
 */

import * as THREE from "/vendor/three.module.js";

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

export class OrbitController {
    constructor(camera, domElement) {
        this.camera = camera;
        this.domElement = domElement;
        this.target = new THREE.Vector3();
        this.yaw = Math.PI * 0.22;
        this.pitch = 0.28;
        this.distance = 1;
        this.minDistance = 1e-4;
        this.maxDistance = 1e6;
        this.rotateSpeed = 0.006;
        this.zoomSpeed = 0.0015;
        this.pointers = new Map();
        this.pointerMode = null;
        this.lastX = 0;
        this.lastY = 0;
        this.pinchDistance = 0;
        this._bind();
        this.update();
    }

    _bind() {
        const element = this.domElement;
        element.addEventListener("contextmenu", (event) => event.preventDefault());

        element.addEventListener("pointerdown", (event) => {
            try {
                element.setPointerCapture(event.pointerId);
            } catch {
                // Синтетические события в тестах могут не поддерживать захват.
            }
            this.pointers.set(event.pointerId, {
                x: event.clientX,
                y: event.clientY,
                button: event.button,
            });
            if (this.pointers.size === 1) {
                this.lastX = event.clientX;
                this.lastY = event.clientY;
                this.pointerMode = event.button === 2 || event.shiftKey ? "pan" : "rotate";
            } else if (this.pointers.size === 2) {
                this.pinchDistance = this._pointerDistance();
                this.pointerMode = "pinch";
            }
        });

        element.addEventListener("pointermove", (event) => {
            if (!this.pointers.has(event.pointerId)) return;
            this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (this.pointers.size === 2) {
                const distance = this._pointerDistance();
                if (this.pinchDistance > 0 && distance > 0) {
                    this.distance = clamp(
                        this.distance * (this.pinchDistance / distance),
                        this.minDistance,
                        this.maxDistance,
                    );
                }
                this.pinchDistance = distance;
                this.update();
                return;
            }
            if (this.pointers.size !== 1) return;
            const dx = event.clientX - this.lastX;
            const dy = event.clientY - this.lastY;
            this.lastX = event.clientX;
            this.lastY = event.clientY;
            if (this.pointerMode === "pan") {
                this._pan(dx, dy);
            } else {
                this.yaw -= dx * this.rotateSpeed;
                this.pitch = clamp(this.pitch + dy * this.rotateSpeed, -1.5, 1.5);
            }
            this.update();
        });

        const endPointer = (event) => {
            this.pointers.delete(event.pointerId);
            if (this.pointers.size === 1) {
                const remaining = [...this.pointers.values()][0];
                this.lastX = remaining.x;
                this.lastY = remaining.y;
                this.pointerMode = "rotate";
            } else if (this.pointers.size === 0) {
                this.pointerMode = null;
            }
        };
        element.addEventListener("pointerup", endPointer);
        element.addEventListener("pointercancel", endPointer);

        element.addEventListener("wheel", (event) => {
            event.preventDefault();
            this.distance = clamp(
                this.distance * Math.exp(event.deltaY * this.zoomSpeed),
                this.minDistance,
                this.maxDistance,
            );
            this.update();
        }, { passive: false });
    }

    _pointerDistance() {
        const points = [...this.pointers.values()];
        if (points.length < 2) return 0;
        return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    }

    _pan(dx, dy) {
        this.camera.updateMatrixWorld();
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
        const height = this.domElement.clientHeight || 1;
        const fov = (this.camera.fov * Math.PI) / 180;
        const worldPerPixel = (2 * this.distance * Math.tan(fov / 2)) / height;
        this.target.addScaledVector(right, -dx * worldPerPixel);
        this.target.addScaledVector(up, dy * worldPerPixel);
    }

    setView({ target, distance, yaw = this.yaw, pitch = this.pitch }) {
        this.target.copy(target);
        this.distance = distance;
        this.yaw = yaw;
        this.pitch = pitch;
        this.update();
    }

    update() {
        const cosPitch = Math.cos(this.pitch);
        const sinPitch = Math.sin(this.pitch);
        const cosYaw = Math.cos(this.yaw);
        const sinYaw = Math.sin(this.yaw);
        this.camera.position.set(
            this.target.x + this.distance * cosPitch * sinYaw,
            this.target.y + this.distance * sinPitch,
            this.target.z + this.distance * cosPitch * cosYaw,
        );
        this.camera.lookAt(this.target);
        this.camera.updateMatrixWorld();
    }
}
