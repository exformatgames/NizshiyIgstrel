/**
 * Deterministic 32x32 item icon stubs and the generated 512x512 pack poster.
 * Pixel art uses the built-in 5x7 font; no canvas/native dependencies.
 */

import { encodePng } from "./png.js";

const FONT_5X7 = {
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
    X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    0: ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    5: ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    6: ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
};

export const ITEM_TYPE_PALETTE = Object.freeze({
    mod: [47, 111, 143],
    body: [122, 82, 46],
    caliber: [140, 112, 43],
    ammo: [143, 62, 54],
    battery: [46, 122, 78],
    magazine: [96, 78, 143],
    platform: [80, 80, 92],
    weapon: [80, 80, 92],
});

const ITEM_ID_PREFIXES = {
    mod: ["IgstrelMod"],
    body: ["IgstrelBody"],
    caliber: [],
    ammoType: [],
    ammo: ["IgstrelAmmo"],
    magazine: ["IgstrelMag"],
    battery: ["IgstrelBattery"],
    platform: [],
    weapon: [],
};

class Canvas {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.data = new Uint8Array(width * height * 4);
    }

    setPixel(x, y, color) {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
            return;
        }
        const offset = (y * this.width + x) * 4;
        this.data[offset] = color[0];
        this.data[offset + 1] = color[1];
        this.data[offset + 2] = color[2];
        this.data[offset + 3] = color.length > 3 ? color[3] : 255;
    }

    fill(color) {
        for (let y = 0; y < this.height; y += 1) {
            for (let x = 0; x < this.width; x += 1) {
                this.setPixel(x, y, color);
            }
        }
    }
}

function clampByte(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
}

function shade(color, factor) {
    return [
        clampByte(color[0] * factor),
        clampByte(color[1] * factor),
        clampByte(color[2] * factor),
        color.length > 3 ? color[3] : 255,
    ];
}

function mix(a, b, amount) {
    return [
        clampByte(a[0] + (b[0] - a[0]) * amount),
        clampByte(a[1] + (b[1] - a[1]) * amount),
        clampByte(a[2] + (b[2] - a[2]) * amount),
        a.length > 3 ? a[3] : 255,
    ];
}

export function hashString(value) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
}

function stripPrefix(type, id) {
    const prefixes = ITEM_ID_PREFIXES[type] || [];
    for (const prefix of prefixes) {
        if (id.startsWith(prefix) && id.length > prefix.length) {
            return id.slice(prefix.length);
        }
    }
    return id;
}

function monogramFromWords(text, { singleWordLetters = 3 } = {}) {
    const cleaned = text.replace(/[^A-Za-z0-9]+/g, " ");
    const words = cleaned.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) || [];
    if (words.length === 0) {
        return "?";
    }
    if (words.length === 1) {
        return words[0].slice(0, singleWordLetters).toUpperCase();
    }
    return words.slice(0, 3).map((word) => word[0]).join("").toUpperCase();
}

/**
 * 1-3 characters shown on the generated icon/poster.
 */
export function monogramForItem(type, id) {
    const rest = stripPrefix(type, id);
    return monogramFromWords(rest).slice(0, 3) || "?";
}

export function monogramForPack(packId) {
    const rest = packId.startsWith("IgstrelPack") && packId.length > "IgstrelPack".length
        ? packId.slice("IgstrelPack".length)
        : packId;
    return monogramFromWords(rest).slice(0, 3) || "?";
}

function drawMonogram(canvas, text, { scale, color, shadow, gap = 0, centerX, centerY }) {
    const glyphs = [...text].map((character) => FONT_5X7[character] || FONT_5X7["?"]);
    const width = glyphs.length * 5 * scale + Math.max(0, glyphs.length - 1) * gap;
    const height = 7 * scale;
    const startX = Math.round(centerX - width / 2);
    const startY = Math.round(centerY - height / 2);

    const drawPass = (offsetX, offsetY, passColor) => {
        let cursor = startX + offsetX;
        for (const glyph of glyphs) {
            for (let gy = 0; gy < 7; gy += 1) {
                for (let gx = 0; gx < 5; gx += 1) {
                    if (glyph[gy][gx] !== "1") {
                        continue;
                    }
                    for (let py = 0; py < scale; py += 1) {
                        for (let px = 0; px < scale; px += 1) {
                            canvas.setPixel(cursor + gx * scale + px, startY + offsetY + gy * scale + py, passColor);
                        }
                    }
                }
            }
            cursor += 5 * scale + gap;
        }
    };

    if (shadow) {
        drawPass(Math.max(1, Math.round(scale / 3)), Math.max(1, Math.round(scale / 3)), shadow);
    }
    drawPass(0, 0, color);
}

function fitScale(canvas, glyphCount, { maxWidth, maxHeight, gap = 0 }) {
    for (let scale = 64; scale >= 1; scale -= 1) {
        const width = glyphCount * 5 * scale + Math.max(0, glyphCount - 1) * gap;
        const height = 7 * scale;
        if (width <= maxWidth && height <= maxHeight) {
            return scale;
        }
    }
    return 1;
}

/**
 * 32x32 RGBA PNG placeholder: palette by item type + 1-3 letters from the id.
 * @param {string} type
 * @param {string} id
 * @returns {Buffer}
 */
export function makeItemPlaceholder(type, id) {
    const width = 32;
    const height = 32;
    const canvas = new Canvas(width, height);
    const base = ITEM_TYPE_PALETTE[type] || ITEM_TYPE_PALETTE.mod;
    const hash = hashString(`${type}:${id}`);
    const stripeOffset = hash % 9;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            let color = base;
            if ((x + y + stripeOffset) % 9 < 2) {
                color = mix(base, [255, 255, 255], 0.08);
            }
            if (x === 0 || y === 0) {
                color = mix(base, [255, 255, 255], 0.24);
            }
            if (x === width - 1 || y === height - 1) {
                color = shade(base, 0.58);
            }
            if (x === 1 || y === 1) {
                color = shade(base, 0.8);
            }
            canvas.setPixel(x, y, color);
        }
    }

    const text = monogramForItem(type, id);
    const scale = fitScale(canvas, text.length, {
        maxWidth: width - 2,
        maxHeight: height - 2,
    });
    drawMonogram(canvas, text, {
        scale,
        centerX: width / 2,
        centerY: height / 2 - 0.5,
        color: [245, 248, 252, 255],
        shadow: mix(base, [0, 0, 0], 0.7),
    });

    return encodePng(width, height, canvas.data);
}

/**
 * 512x512 poster placeholder, deterministic from the pack id.
 * @param {string} packId
 * @returns {Buffer}
 */
export function makePackPoster(packId) {
    const width = 512;
    const height = 512;
    const canvas = new Canvas(width, height);
    const hash = hashString(`poster:${packId}`);
    const hue = hash % 360;
    const primary = hslToRgb(hue / 360, 0.38, 0.23);
    const secondary = hslToRgb(((hue + 28) % 360) / 360, 0.42, 0.14);

    for (let y = 0; y < height; y += 1) {
        const amount = y / (height - 1);
        for (let x = 0; x < width; x += 1) {
            let color = mix(primary, secondary, amount * 0.55);
            if (((x + y + (hash % 24)) % 46) < 2) {
                color = mix(color, [255, 255, 255], 0.045);
            }
            const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
            if (edge < 3) {
                color = shade(color, 0.45);
            } else if (edge < 8) {
                color = mix(color, [255, 255, 255], 0.08);
            }
            canvas.setPixel(x, y, color);
        }
    }

    const text = monogramForPack(packId);
    const gap = 18;
    const scale = fitScale(canvas, text.length, {
        maxWidth: width - 110,
        maxHeight: height - 190,
        gap,
    });
    drawMonogram(canvas, text, {
        scale,
        gap,
        centerX: width / 2,
        centerY: height / 2 - 8,
        color: [244, 247, 250, 255],
        shadow: [10, 14, 18, 255],
    });

    const underlineWidth = 170;
    for (let y = 391; y < 399; y += 1) {
        for (let x = (width - underlineWidth) / 2; x < (width + underlineWidth) / 2; x += 1) {
            canvas.setPixel(x, y, [232, 238, 244, 255]);
        }
    }

    return encodePng(width, height, canvas.data);
}

function hslToRgb(h, s, l) {
    if (s === 0) {
        const value = clampByte(l * 255);
        return [value, value, value];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hueToRgb = (t) => {
        let value = t;
        if (value < 0) value += 1;
        if (value > 1) value -= 1;
        if (value < 1 / 6) return p + (q - p) * 6 * value;
        if (value < 1 / 2) return q;
        if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
        return p;
    };
    return [
        clampByte(hueToRgb(h + 1 / 3) * 255),
        clampByte(hueToRgb(h) * 255),
        clampByte(hueToRgb(h - 1 / 3) * 255),
    ];
}
