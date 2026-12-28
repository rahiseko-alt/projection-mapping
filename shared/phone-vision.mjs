// スマホカメラの映像から「動きの位置」「急な動き」「物の形（粗い升目）」「代表の色」を取り出す。
// 映像そのものは送らず、この解析結果（座標・色・升目）だけを同じ Wi-Fi のパソコンへ送る。

export const VISION_GRID = { w: 24, h: 14 };
export const FIELD_LEN = VISION_GRID.w * VISION_GRID.h;
export const ANALYZE_SIZE = { w: 48, h: 28 };

const HEX = '0123456789abcdef';

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h / 6) * 360, s, l };
}

function hslToRgb(h, s, l) {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s <= 0) {
    const v = Math.round(clamp01(l) * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(clamp01(hue2rgb(hn + 1 / 3)) * 255),
    Math.round(clamp01(hue2rgb(hn)) * 255),
    Math.round(clamp01(hue2rgb(hn - 1 / 3)) * 255),
  ];
}

function rgbToHex(r, g, b) {
  const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function hslToHex(h, s, l) {
  const [r, g, b] = hslToRgb(h, clamp01(s), clamp01(l));
  return rgbToHex(r, g, b);
}

/** 1つの代表色から、投影で映える3色（主色・なじみ色・明るいハイライト）を作る。 */
export function paletteFromColor(hex) {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(String(hex || ''));
  if (!m) return ['#7fe3d0', '#3aa8c1', '#e8fff9'];
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  const { h, s, l } = rgbToHsl(r, g, b);
  const sat = Math.max(0.55, Math.min(0.96, s));
  const lum = Math.max(0.48, Math.min(0.72, l));
  return [
    hslToHex(h, sat, lum),
    hslToHex(h + 28, Math.max(0.45, sat * 0.9), Math.max(0.38, lum - 0.1)),
    hslToHex(h - 14, Math.min(0.85, sat * 0.65), Math.min(0.92, lum + 0.24)),
  ];
}

/** 0〜255 の配列を 1 升 1 文字の 16 進文字列へ圧縮する。 */
export function encodeField(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const v = Math.max(0, Math.min(255, bytes[i] | 0));
    out += HEX[v >>> 4];
  }
  return out;
}

/** 16 進文字列を 0〜255 の配列へ戻す。形式が違えば null。 */
export function decodeField(hex, len = FIELD_LEN) {
  if (typeof hex !== 'string' || hex.length !== len) return null;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const n = parseInt(hex[i], 16);
    if (Number.isNaN(n)) return null;
    out[i] = n * 17;
  }
  return out;
}

function lumaOf(r, g, b) {
  return r * 0.299 + g * 0.587 + b * 0.114;
}

function pickDominantColor(rgba, mask, w, h, { useCenterFallback = true } = {}) {
  const buckets = new Array(12).fill(0).map(() => ({ w: 0, r: 0, g: 0, b: 0 }));
  let totalWeight = 0;
  const samplePixel = (idx, weightScale = 1) => {
    const o = idx * 4;
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    const { h, s, l } = rgbToHsl(r, g, b);
    if (l < 0.08 || l > 0.94 || s < 0.18) return;
    const wt = s * (1 - Math.abs(l - 0.52) * 1.1) * weightScale;
    if (wt <= 0.01) return;
    const bi = Math.floor(((h % 360) + 360) % 360 / 30) % 12;
    const bk = buckets[bi];
    bk.w += wt;
    bk.r += r * wt;
    bk.g += g * wt;
    bk.b += b * wt;
    totalWeight += wt;
  };

  let count = 0;
  if (mask) {
    for (let i = 0; i < w * h; i++) {
      if (mask[i] > 0.18) {
        samplePixel(i, mask[i]);
        count++;
      }
    }
  }
  if (totalWeight < 0.4 && useCenterFallback) {
    const x0 = Math.floor(w * 0.3), x1 = Math.ceil(w * 0.7);
    const y0 = Math.floor(h * 0.3), y1 = Math.ceil(h * 0.7);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        samplePixel(y * w + x, 0.7);
        count++;
      }
    }
  }
  if (totalWeight <= 0.01) return { color: null, colorStrength: 0 };

  let best = buckets[0];
  for (let i = 1; i < buckets.length; i++) {
    if (buckets[i].w > best.w) best = buckets[i];
  }
  if (best.w <= 0.01) return { color: null, colorStrength: 0 };
  const color = rgbToHex(best.r / best.w, best.g / best.w, best.b / best.w);
  const strength = clamp01((best.w / Math.max(1, count * 0.18)) * 0.9 + (best.w / totalWeight) * 0.35);
  return { color, colorStrength: +strength.toFixed(3) };
}

function findCentroids(weights, w, h, kind, mirror, maxPoints = 2) {
  let sum = 0, sx = 0, sy = 0, peak = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const wt = weights[y * w + x];
      if (wt <= 0.12) continue;
      sum += wt;
      sx += (x + 0.5) * wt;
      sy += (y + 0.5) * wt;
      if (wt > peak) peak = wt;
    }
  }
  const minSum = kind === 'motion' ? 1.4 : 2.2;
  if (sum < minSum) return [];

  const toPt = (px, py, st) => ({
    x: +clamp01(mirror ? 1 - px / w : px / w).toFixed(4),
    y: +clamp01(py / h).toFixed(4),
    strength: +clamp01(st).toFixed(3),
    kind,
  });

  const cx = sx / sum;
  const cy = sy / sum;
  const pts = [toPt(cx, cy, Math.max(peak, sum / (w * h * 0.12)))];
  if (maxPoints < 2) return pts;

  // 2つ目の塊（両手など）: 全体重心から最も離れた活発な画素を種にして、2つの塊へ分ける
  // （左右対称に両手を動かしたときも、平均が真ん中に潰れないようにする）
  let farX = cx, farY = cy, farDistSq = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (weights[y * w + x] <= 0.18) continue;
      const dx = (x + 0.5 - cx) / w;
      const dy = (y + 0.5 - cy) / h;
      const dSq = dx * dx + dy * dy;
      if (dSq > farDistSq) {
        farDistSq = dSq;
        farX = x + 0.5;
        farY = y + 0.5;
      }
    }
  }
  const minDistSq = 0.24 * 0.24;
  if (farDistSq < minDistSq * 0.5) return pts;

  // 1つ目の種は「far から最も遠い活発な画素」
  let seed1X = cx, seed1Y = cy, oppDistSq = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (weights[y * w + x] <= 0.18) continue;
      const dx = (x + 0.5 - farX) / w;
      const dy = (y + 0.5 - farY) / h;
      const dSq = dx * dx + dy * dy;
      if (dSq > oppDistSq) {
        oppDistSq = dSq;
        seed1X = x + 0.5;
        seed1Y = y + 0.5;
      }
    }
  }
  if (oppDistSq < minDistSq) return pts;

  let c1x = seed1X, c1y = seed1Y, c2x = farX, c2y = farY;
  let sum1 = 0, sum2 = 0, peak1 = 0, peak2 = 0;
  for (let iter = 0; iter < 2; iter++) {
    let sx1 = 0, sy1 = 0, sx2 = 0, sy2 = 0;
    sum1 = 0; sum2 = 0; peak1 = 0; peak2 = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const wt = weights[y * w + x];
        if (wt <= 0.12) continue;
        const px = x + 0.5, py = y + 0.5;
        const d1 = ((px - c1x) / w) ** 2 + ((py - c1y) / h) ** 2;
        const d2 = ((px - c2x) / w) ** 2 + ((py - c2y) / h) ** 2;
        if (d1 <= d2) {
          sum1 += wt; sx1 += px * wt; sy1 += py * wt; if (wt > peak1) peak1 = wt;
        } else {
          sum2 += wt; sx2 += px * wt; sy2 += py * wt; if (wt > peak2) peak2 = wt;
        }
      }
    }
    if (sum1 > 0.01) { c1x = sx1 / sum1; c1y = sy1 / sum1; }
    if (sum2 > 0.01) { c2x = sx2 / sum2; c2y = sy2 / sum2; }
  }
  const sepSq = ((c1x - c2x) / w) ** 2 + ((c1y - c2y) / h) ** 2;
  if (sepSq >= minDistSq && sum1 >= Math.max(1.2, sum * 0.16) && sum2 >= Math.max(1.2, sum * 0.16)) {
    return [
      toPt(c1x, c1y, Math.max(peak1, sum1 / (w * h * 0.1))),
      toPt(c2x, c2y, Math.max(peak2, sum2 / (w * h * 0.1))),
    ];
  }
  return pts;
}

export function createPhoneVisionAnalyzer({
  w = ANALYZE_SIZE.w,
  h = ANALYZE_SIZE.h,
  gw = VISION_GRID.w,
  gh = VISION_GRID.h,
} = {}) {
  const n = w * h;
  let prevLuma = null;
  let bgLuma = null, bgR = null, bgG = null, bgB = null;
  let needBg = true;
  let smoothMotion = 0;
  let lastBurstAt = -Infinity;

  const motionMap = new Float32Array(n);
  const fgMap = new Float32Array(n);
  const activeMask = new Float32Array(n);
  const cellRaw = new Uint8Array(gw * gh);

  function captureBackground() {
    needBg = true;
  }

  function reset() {
    prevLuma = null;
    bgLuma = null;
    bgR = null;
    bgG = null;
    bgB = null;
    needBg = true;
    smoothMotion = 0;
    lastBurstAt = -Infinity;
  }

  function analyze(rgba, { now = Date.now(), mirror = false, sensitivity = 1 } = {}) {
    const sens = Math.max(0.4, Math.min(2.5, Number(sensitivity) || 1));
    const motionThresh = 18 / sens;
    const fgThresh = 26 / sens;

    const luma = new Float32Array(n);
    let brightSum = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const y = lumaOf(rgba[o], rgba[o + 1], rgba[o + 2]);
      luma[i] = y;
      brightSum += y;
    }

    if (!bgLuma || needBg) {
      bgLuma = new Float32Array(luma);
      bgR = new Float32Array(n);
      bgG = new Float32Array(n);
      bgB = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        bgR[i] = rgba[o];
        bgG[i] = rgba[o + 1];
        bgB[i] = rgba[o + 2];
      }
      needBg = false;
    }
    if (!prevLuma) prevLuma = new Float32Array(luma);

    let motionActive = 0;
    let fgActive = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const dm = Math.abs(luma[i] - prevLuma[i]);
      const dfL = Math.abs(luma[i] - bgLuma[i]);
      const dfC = (Math.abs(r - bgR[i]) + Math.abs(g - bgG[i]) + Math.abs(b - bgB[i])) / 3;
      const df = Math.max(dfL, dfC * 1.15);

      const mNorm = dm > motionThresh ? clamp01((dm - motionThresh) / 65) : 0;
      const fNorm = df > fgThresh ? clamp01((df - fgThresh) / 70) : 0;
      motionMap[i] = mNorm;
      fgMap[i] = fNorm;
      activeMask[i] = Math.max(mNorm, fNorm);
      if (mNorm > 0.15) motionActive++;
      if (fNorm > 0.15) fgActive++;

      // 静止している背景だけをごくゆっくり学習し、カメラ前の物は残す
      if (dm < 8 && df < 18) {
        const a = 0.008;
        bgLuma[i] += (luma[i] - bgLuma[i]) * a;
        bgR[i] += (r - bgR[i]) * a;
        bgG[i] += (g - bgG[i]) * a;
        bgB[i] += (b - bgB[i]) * a;
      }
      prevLuma[i] = luma[i];
    }

    const motionRatio = motionActive / n;
    const fgRatio = fgActive / n;
    const burst = motionRatio > 0.14 && motionRatio > smoothMotion * 1.9 + 0.05 && now - lastBurstAt > 450;
    if (burst) lastBurstAt = now;
    smoothMotion = smoothMotion * 0.78 + motionRatio * 0.22;

    let points = findCentroids(motionMap, w, h, 'motion', mirror, 2);
    if (!points.length && fgRatio >= 0.03 && fgRatio <= 0.75) {
      points = findCentroids(fgMap, w, h, 'object', mirror, 2);
    }

    const sx = w / gw, sy = h / gh;
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const srcGx = mirror ? gw - 1 - gx : gx;
        const x0 = Math.floor(srcGx * sx), x1 = Math.max(x0 + 1, Math.floor((srcGx + 1) * sx));
        const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
        let sum = 0, cnt = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            sum += activeMask[y * w + x];
            cnt++;
          }
        }
        cellRaw[gy * gw + gx] = Math.round(clamp01(sum / Math.max(1, cnt)) * 255);
      }
    }

    const { color, colorStrength } = pickDominantColor(rgba, activeMask, w, h, { useCenterFallback: true });
    return {
      points,
      burst,
      motion: +clamp01(motionRatio * 3.2).toFixed(3),
      brightness: +clamp01(brightSum / (n * 255)).toFixed(3),
      color,
      colorStrength,
      field: encodeField(cellRaw),
    };
  }

  return { captureBackground, reset, analyze };
}

/** 静止画（写真撮影フォールバック）から物の位置・輪郭・代表色を取り出す。 */
export function analyzeStaticImage(rgba, w, h, gw = VISION_GRID.w, gh = VISION_GRID.h) {
  const n = w * h;
  let lumSum = 0;
  const lumas = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const y = lumaOf(rgba[o], rgba[o + 1], rgba[o + 2]);
    lumas[i] = y;
    lumSum += y;
  }
  const avgLuma = lumSum / Math.max(1, n);
  const contrast = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    contrast[i] = clamp01(Math.abs(lumas[i] - avgLuma) / 95);
  }
  const cellRaw = new Uint8Array(gw * gh);
  const sx = w / gw, sy = h / gh;
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor(gx * sx), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * sx));
      const y0 = Math.floor(gy * sy), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * sy));
      let sum = 0, cnt = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) { sum += contrast[y * w + x]; cnt++; }
      }
      cellRaw[gy * gw + gx] = Math.round(clamp01(sum / Math.max(1, cnt)) * 255);
    }
  }
  const points = findCentroids(contrast, w, h, 'object', false, 1);
  if (!points.length) points.push({ x: 0.5, y: 0.5, strength: 0.8, kind: 'object' });
  const { color, colorStrength } = pickDominantColor(rgba, contrast, w, h, { useCenterFallback: true });
  return {
    points,
    burst: true,
    motion: 0.65,
    brightness: +clamp01(avgLuma / 255).toFixed(3),
    color,
    colorStrength,
    field: encodeField(cellRaw),
  };
}
