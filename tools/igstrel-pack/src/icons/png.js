/**
 * Minimal PNG encoder/inspector on top of node:zlib. No external packages.
 * Encoder always produces 8-bit RGBA (color type 6), no interlace, filter 0.
 */

import { deflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let crcTable = null;

function getCrcTable() {
    if (crcTable !== null) {
        return crcTable;
    }
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let value = n;
        for (let bit = 0; bit < 8; bit += 1) {
            value = (value & 1) !== 0 ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
        }
        crcTable[n] = value >>> 0;
    }
    return crcTable;
}

export function crc32(bytes) {
    const table = getCrcTable();
    let value = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
        value = table[(value ^ bytes[i]) & 0xff] ^ (value >>> 8);
    }
    return (value ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
    const typeBytes = Buffer.from(type, "ascii");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
    return Buffer.concat([length, typeBytes, data, crc]);
}

/**
 * Encode straight-alpha RGBA pixels as PNG.
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rgba row-major RGBA, length width*height*4
 * @returns {Buffer}
 */
export function encodePng(width, height, rgba) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
        throw new Error("PNG dimensions must be positive integers");
    }
    if (width > 0x7fffffff || height > 0x7fffffff) {
        throw new Error("PNG dimensions are too large");
    }
    if (!(rgba instanceof Uint8Array) || rgba.length !== width * height * 4) {
        throw new Error("RGBA buffer length must be width*height*4");
    }

    const bytesPerRow = width * 4;
    const raw = Buffer.alloc((bytesPerRow + 1) * height);
    for (let y = 0; y < height; y += 1) {
        const target = y * (bytesPerRow + 1);
        raw[target] = 0; // filter type None
        raw.set(rgba.subarray(y * bytesPerRow, (y + 1) * bytesPerRow), target + 1);
    }

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 6;  // color type: RGBA
    ihdr[10] = 0; // compression
    ihdr[11] = 0; // filter
    ihdr[12] = 0; // interlace

    const idat = deflateSync(raw, { level: 9 });
    return Buffer.concat([
        PNG_SIGNATURE,
        makeChunk("IHDR", ihdr),
        makeChunk("IDAT", idat),
        makeChunk("IEND", Buffer.alloc(0)),
    ]);
}

/**
 * Read PNG signature + IHDR without decompressing pixels.
 * @param {Uint8Array} bytes
 * @returns {{ok:true,width:number,height:number,bitDepth:number,colorType:number}
 *   | {ok:false,reason:string}}
 */
export function inspectPng(bytes) {
    if (!(bytes instanceof Uint8Array)) {
        return { ok: false, reason: "not-bytes" };
    }
    if (bytes.length < 33) {
        return { ok: false, reason: "too-short" };
    }
    for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
        if (bytes[i] !== PNG_SIGNATURE[i]) {
            return { ok: false, reason: "signature" };
        }
    }
    if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
        return { ok: false, reason: "ihdr" };
    }
    const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    if (width === 0 || height === 0) {
        return { ok: false, reason: "dimensions" };
    }
    return {
        ok: true,
        width,
        height,
        bitDepth: bytes[24],
        colorType: bytes[25],
    };
}

export { PNG_SIGNATURE };
