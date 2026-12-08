/**
 * Pure Node.js PNG icon generator (zero external dependencies).
 * Generates Antigravity-styled 16x16, 48x48, and 128x128 RGBA PNG icons
 * using 4x4 supersampled signed-distance fields (SDF) for studio-grade anti-aliasing.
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
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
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
    raw[y * (stride + 1)] = 0;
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

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}

function sdRoundedBox(px, py, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(px - cx) - halfW + radius;
  const dy = Math.abs(py - cy) - halfH + radius;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Smooth quadratic Bezier approximation via dense polyline (exact for icon scale)
function buildBezierPoints(p0, p1, p2, steps = 20) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    pts.push([
      mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
      mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
    ]);
  }
  return pts;
}

function sdPolyline(px, py, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const seg = sdSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (seg < d) d = seg;
  }
  return d;
}

// 4-point Gemini / Antigravity diamond sparkle star SDF (bounded cleanly)
function sdSparkle(px, py, cx, cy, r) {
  const dx = Math.abs(px - cx);
  const dy = Math.abs(py - cy);
  const radial = Math.hypot(dx, dy);
  if (radial > r * 1.4) return radial - r * 0.4;
  const p = 0.58;
  const val = Math.pow(dx / r, p) + Math.pow(dy / r, p);
  return Math.max((val - 1) * r * 0.42, radial - r);
}

// Normalized coordinates: [-1, 1] x [-1, 1]
// Sculptural Google Antigravity soaring levitating "A" arch (lifted cleanly above horizon)
const LEFT_LEG = buildBezierPoints([-0.46, 0.44], [-0.25, -0.22], [0.0, -0.58], 28);
const RIGHT_LEG = buildBezierPoints([0.0, -0.58], [0.25, -0.22], [0.46, 0.44], 28);
const LEVITATE_ARC = buildBezierPoints([-0.3, 0.14], [0.0, -0.02], [0.3, 0.14], 20);
const ORBIT_RING = buildBezierPoints([-0.42, 0.64], [0.0, 0.74], [0.42, 0.64], 20);

function mixColor(c1, c2, t) {
  const k = clamp(t, 0, 1);
  return [lerp(c1[0], c2[0], k), lerp(c1[1], c2[1], k), lerp(c1[2], c2[2], k)];
}

function over(dst, srcR, srcG, srcB, srcA) {
  const sa = clamp(srcA, 0, 1);
  const da = dst[3];
  const outA = sa + da * (1 - sa);
  if (outA <= 1e-6) return [0, 0, 0, 0];
  return [
    (srcR * sa + dst[0] * da * (1 - sa)) / outA,
    (srcG * sa + dst[1] * da * (1 - sa)) / outA,
    (srcB * sa + dst[2] * da * (1 - sa)) / outA,
    outA,
  ];
}

// Antigravity prism gradient: Google Blue -> Sky Cyan -> Indigo -> Radiant Violet
function antigravityGradient(nx, ny) {
  const t = clamp((nx + 0.52) * 0.78 + (-ny + 0.52) * 0.22, 0, 1);
  const cBlue = [59, 130, 246]; // #3B82F6
  const cCyan = [34, 211, 238]; // #22D3EE
  const cIndigo = [129, 140, 248]; // #818CF8
  const cViolet = [192, 132, 252]; // #C084FC

  if (t < 0.34) return mixColor(cBlue, cCyan, t / 0.34);
  if (t < 0.68) return mixColor(cCyan, cIndigo, (t - 0.34) / 0.34);
  return mixColor(cIndigo, cViolet, (t - 0.68) / 0.32);
}

function sampleIcon(nx, ny, size) {
  const pxScale = 2 / size;
  let col = [0, 0, 0, 0];

  // 1. Sleek dark-space squircle tile
  const boxD = sdRoundedBox(nx, ny, 0, 0, 0.91, 0.91, 0.44);
  const boxAlpha = 1 - smoothstep(-pxScale * 0.65, pxScale * 0.65, boxD);
  if (boxAlpha <= 0) return col;

  // Deep crisp midnight slate-navy base
  const bgT = clamp((nx + 1) * 0.35 + (ny + 1) * 0.45, 0, 1);
  let bg = mixColor([10, 15, 32], [18, 25, 52], bgT);

  // Subtle radial ambient aura behind glyph
  const glowCenter = Math.exp(-((nx * 1.15) ** 2 + ((ny + 0.08) * 1.15) ** 2) * 2.2);
  bg = [
    clamp(bg[0] + glowCenter * 24, 0, 255),
    clamp(bg[1] + glowCenter * 34, 0, 255),
    clamp(bg[2] + glowCenter * 78, 0, 255),
  ];

  // Subtle top bevel sheen
  const sheen = smoothstep(0.05, -0.92, ny) * 0.12;
  bg = mixColor(bg, [255, 255, 255], sheen);
  col = over(col, bg[0], bg[1], bg[2], boxAlpha);

  // Crisp luminous border rim
  const rimWidth = Math.max(0.03, pxScale * 1.1);
  const rimDist = Math.abs(boxD + rimWidth * 0.6) - rimWidth * 0.45;
  const rimAlpha = (1 - smoothstep(-pxScale * 0.6, pxScale * 0.6, rimDist)) * boxAlpha;
  if (rimAlpha > 0) {
    const rimCol = mixColor([96, 165, 250], [192, 132, 252], clamp((nx + 1) * 0.5, 0, 1));
    col = over(col, rimCol[0], rimCol[1], rimCol[2], rimAlpha * 0.52);
  }

  // 2. Sculptural Antigravity soaring "A" arch + floating wave crossbar
  const stroke = size <= 16 ? 0.145 : 0.122;
  const dLeft = sdPolyline(nx, ny, LEFT_LEG) - stroke;
  const dRight = sdPolyline(nx, ny, RIGHT_LEG) - stroke;
  const dArch = smin(dLeft, dRight, 0.085);

  const barStroke = size <= 16 ? 0.075 : 0.062;
  const dBar = sdPolyline(nx, ny, LEVITATE_ARC) - barStroke;
  const dGlyph = smin(dArch, dBar, 0.055);

  // Soft controlled neon halo behind the A
  if (dGlyph < 0.22) {
    const halo = Math.exp(-Math.max(dGlyph, 0) * 12) * 0.34;
    const hCol = antigravityGradient(nx, ny);
    col = over(col, hCol[0], hCol[1], hCol[2], halo * boxAlpha);
  }

  // Sharp luminous Antigravity A with smooth specular highlight
  const glyphAlpha = (1 - smoothstep(-pxScale * 0.55, pxScale * 0.55, dGlyph)) * boxAlpha;
  if (glyphAlpha > 0) {
    let gCol = antigravityGradient(nx, ny);
    const apexBoost = Math.exp(-((nx * 2.2) ** 2 + ((ny + 0.52) * 2.2) ** 2)) * 0.36;
    const coreHighlight = smoothstep(0.0, -stroke * 0.85, dGlyph) * 0.18;
    gCol = mixColor(gCol, [255, 255, 255], clamp(apexBoost + coreHighlight, 0, 0.52));
    col = over(col, gCol[0], gCol[1], gCol[2], glyphAlpha);
  }

  // 3. Cleanly separated emerald-cyan zero-gravity levitation arc underneath
  if (size >= 32) {
    const dOrbit = sdPolyline(nx, ny, ORBIT_RING) - 0.03;
    const orbitAlpha = (1 - smoothstep(-pxScale * 0.6, pxScale * 0.6, dOrbit)) * boxAlpha;
    if (orbitAlpha > 0) {
      const oCol = mixColor([34, 211, 238], [52, 211, 153], clamp((nx + 0.45) / 0.9, 0, 1));
      col = over(col, oCol[0], oCol[1], oCol[2], orbitAlpha * 0.9);
    }
  }

  // 4. Crisp jewel-like Gemini / Antigravity 4-point star (top-right, no edge streaks)
  const starX = 0.46;
  const starY = -0.46;
  const starR = size <= 16 ? 0.25 : 0.21;
  const starRadial = Math.hypot(nx - starX, ny - starY);
  if (starRadial < starR * 1.9) {
    const starGlow = Math.exp(-starRadial * starRadial * 16) * 0.48;
    col = over(col, 186, 230, 253, starGlow * boxAlpha);
  }
  const dStar = sdSparkle(nx, ny, starX, starY, starR);
  const starAlpha = (1 - smoothstep(-pxScale * 0.55, pxScale * 0.55, dStar)) * boxAlpha;
  if (starAlpha > 0) {
    col = over(col, 255, 255, 255, starAlpha);
  }

  return col;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4x4 = 16x supersampling per pixel
  const invTotal = 1 / (ss * ss);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const fx = x + (sx + 0.5) / ss;
          const fy = y + (sy + 0.5) / ss;
          const nx = (fx / size) * 2 - 1;
          const ny = (fy / size) * 2 - 1;
          const [r, g, b, a] = sampleIcon(nx, ny, size);
          // Premultiplied alpha accumulation for clean edge filtering
          rAcc += r * a;
          gAcc += g * a;
          bAcc += b * a;
          aAcc += a;
        }
      }

      const outA = aAcc * invTotal;
      const idx = (y * size + x) * 4;
      if (outA > 1e-5) {
        rgba[idx] = Math.round(clamp(rAcc / aAcc, 0, 255));
        rgba[idx + 1] = Math.round(clamp(gAcc / aAcc, 0, 255));
        rgba[idx + 2] = Math.round(clamp(bAcc / aAcc, 0, 255));
        rgba[idx + 3] = Math.round(clamp(outA * 255, 0, 255));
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
