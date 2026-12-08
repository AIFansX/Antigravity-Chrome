/**
 * Pure Node.js PNG icon generator (zero external dependencies).
 * Generates exact 16x16, 48x48, and 128x128 RGBA PNG icons for Manifest V3.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, "..", "extension", "icons");

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function blendPixel(rgba, width, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= width || y >= width) return;
  const idx = (y * width + x) * 4;
  const srcA = clamp(a, 0, 1);
  const dstA = rgba[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  rgba[idx] = Math.round((r * srcA + rgba[idx] * dstA * (1 - srcA)) / outA);
  rgba[idx + 1] = Math.round((g * srcA + rgba[idx + 1] * dstA * (1 - srcA)) / outA);
  rgba[idx + 2] = Math.round((b * srcA + rgba[idx + 2] * dstA * (1 - srcA)) / outA);
  rgba[idx + 3] = Math.round(outA * 255);
}

function roundedRectSignedDist(px, py, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(px - cx) - halfW + radius;
  const dy = Math.abs(py - cy) - halfH + radius;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const half = size * 0.46;
  const radius = size * 0.24;

  // Draw crisp anti-aliased shield/pilot emblem
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;

      // 1. Rounded square background with deep slate-indigo gradient
      const bgDist = roundedRectSignedDist(px, py, cx, cy, half, half, radius);
      const bgAlpha = clamp(0.5 - bgDist, 0, 1);
      if (bgAlpha > 0) {
        const t = (x + y) / (2 * size);
        const r = Math.round(15 + t * 22);
        const g = Math.round(23 + t * 48);
        const b = Math.round(42 + t * 88);
        blendPixel(rgba, size, x, y, r, g, b, bgAlpha);
      }

      // 2. Outer compass/pilot ring (emerald-cyan)
      const distCenter = Math.hypot(px - cx, py - cy);
      const ringR = size * 0.28;
      const ringHalfThickness = Math.max(0.9, size * 0.048);
      const ringDist = Math.abs(distCenter - ringR) - ringHalfThickness;
      const ringAlpha = clamp(0.5 - ringDist, 0, 1);
      if (ringAlpha > 0) {
        blendPixel(rgba, size, x, y, 56, 189, 248, ringAlpha);
      }

      // 3. Center pilot core dot (mint-emerald)
      const dotR = size * 0.11;
      const dotAlpha = clamp(0.5 - (distCenter - dotR), 0, 1);
      if (dotAlpha > 0) {
        blendPixel(rgba, size, x, y, 52, 211, 153, dotAlpha);
      }

      // 4. Subtle top-right directional pointer chevron
      const dx = (px - cx) / size;
      const dy = (py - cy) / size;
      const diag = Math.abs(dx + dy);
      if (dx > 0.08 && dy < -0.08 && distCenter < size * 0.36 && diag < 0.055) {
        blendPixel(rgba, size, x, y, 248, 250, 252, 0.95);
      }
    }
  }
  return encodePng(size, size, rgba);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of [16, 48, 128]) {
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  const png = renderIcon(size);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${size}x${size}, ${png.length} bytes)`);
}
