// 投影の合わせ方（config/layout.json）。四隅の補正（面ごと）・表示設定・黒く塗る区域（扉・窓など映したくない所）。
//   { count, edges, reply, surfaces: [{ id, targetPoints: [[x,y]×4], sourcePoints: [[x,y]×4] }], masks: [[[x,y], ...], ...] }
// masks の点は画面の幅と高さを 1 とした割合（画面の大きさが変わってもずれない）。

export const LAYOUT_LIMITS = { surfaces: 6, masks: 20, points: 40 };
const SURFACE_ID_RE = /^surface([2-6])?$/;
const GUIDE_COLORS = ['#4ef2d2', '#ff70a6', '#ffd166', '#70a1ff', '#b388ff', '#ff9f43'];
const SHADE_TOP = { tint: 'rgba(255,255,255,0.07)', shadeAlpha: 0 };
const SHADE_LEFT = { tint: 'rgba(120,210,255,0.04)', shadeAlpha: 0.08 };
const SHADE_RIGHT = { tint: 'rgba(6,12,28,0.28)', shadeAlpha: 0.28 };

const finite = (n) => Number.isFinite(Number(n));
const pt = (p) => Array.isArray(p) && p.length >= 2 && finite(p[0]) && finite(p[1]);
const clampCount = (n) => Math.min(LAYOUT_LIMITS.surfaces, Math.max(1, Math.round(n)));
const round1 = (v) => Math.round(v * 10) / 10;

export function sanitizeLayout(raw = {}) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const count = o.count !== undefined && o.count !== null && o.count !== '' && finite(o.count)
    ? clampCount(Number(o.count))
    : null;
  const edges = typeof o.edges === 'boolean' ? o.edges : null;
  const reply = typeof o.reply === 'boolean' ? o.reply : null;

  const seen = new Set();
  const surfaces = [];
  for (const s of (Array.isArray(o.surfaces) ? o.surfaces : [])) {
    if (!s || typeof s.id !== 'string' || !SURFACE_ID_RE.test(s.id) || seen.has(s.id)) continue;
    if (![s.targetPoints, s.sourcePoints].every((ps) => Array.isArray(ps) && ps.length === 4 && ps.every(pt))) continue;
    seen.add(s.id);
    surfaces.push({
      id: s.id,
      targetPoints: s.targetPoints.map(([x, y]) => [+x, +y]),
      sourcePoints: s.sourcePoints.map(([x, y]) => [+x, +y]),
    });
    if (surfaces.length >= LAYOUT_LIMITS.surfaces) break;
  }

  const masks = (Array.isArray(o.masks) ? o.masks : [])
    .filter((m) => Array.isArray(m) && m.length >= 3 && m.every(pt))
    .slice(0, LAYOUT_LIMITS.masks)
    .map((m) => m.slice(0, LAYOUT_LIMITS.points).map(([x, y]) => [Math.min(1, Math.max(0, +x)), Math.min(1, Math.max(0, +y))]));

  return { count, edges, reply, surfaces, masks };
}

/** 投影面の数（config/show.json の surfaces、1〜6）。 */
export const surfaceCount = (show = {}) => clampCount(Number(show.surfaces) || 1);
export const surfaceIds = (n) => Array.from({ length: n }, (_, i) => (i === 0 ? 'surface' : `surface${i + 1}`));

/** 保存済みの配置を優先し、未指定の項目は show.json と既定値で補う。 */
export function resolveLayout(rawLayout = {}, show = {}) {
  const clean = sanitizeLayout(rawLayout);
  const count = clean.count ?? surfaceCount(show);
  const edges = clean.edges ?? (count >= 2);
  const reply = clean.reply ?? true;
  return { ...clean, count, edges, reply };
}

const SPEC_PRESETS = {
  1: {
    labels: ['1: 全体'],
    crops: [[0, 0, 1, 1]],
    shades: [{ tint: null, shadeAlpha: 0 }],
  },
  2: {
    labels: ['1: 左面', '2: 右面'],
    crops: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]],
    shades: [
      { tint: 'rgba(255,255,255,0.05)', shadeAlpha: 0.04 },
      { tint: 'rgba(8,14,28,0.22)', shadeAlpha: 0.22 },
    ],
  },
  3: {
    labels: ['1: 上面', '2: 左面', '3: 右面'],
    crops: [[0, 0, 0.5, 0.42], [0, 0.42, 0.5, 0.58], [0.5, 0.42, 0.5, 0.58]],
    shades: [SHADE_TOP, SHADE_LEFT, SHADE_RIGHT],
  },
  4: {
    labels: ['1: 左上', '2: 右上', '3: 左下', '4: 右下'],
    crops: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
    shades: [
      { tint: 'rgba(255,255,255,0.05)', shadeAlpha: 0.04 },
      { tint: 'rgba(120,210,255,0.04)', shadeAlpha: 0.12 },
      { tint: 'rgba(120,210,255,0.03)', shadeAlpha: 0.14 },
      { tint: 'rgba(6,12,28,0.24)', shadeAlpha: 0.24 },
    ],
  },
  5: {
    labels: ['1: 上面', '2: 左面', '3: 右面', '4: 面4', '5: 面5'],
    crops: [
      [0, 0, 0.5, 0.42],
      [0, 0.42, 0.5, 0.58],
      [0.5, 0.42, 0.5, 0.58],
      [0.5, 0, 0.25, 0.42],
      [0.75, 0, 0.25, 0.42],
    ],
    shades: [SHADE_TOP, SHADE_LEFT, SHADE_RIGHT, SHADE_LEFT, SHADE_RIGHT],
  },
  6: {
    labels: ['1: 箱1 上面', '2: 箱1 左面', '3: 箱1 右面', '4: 箱2 上面', '5: 箱2 左面', '6: 箱2 右面'],
    crops: [
      [0, 0, 0.25, 0.42],
      [0, 0.42, 0.25, 0.58],
      [0.25, 0.42, 0.25, 0.58],
      [0.5, 0, 0.25, 0.42],
      [0.5, 0.42, 0.25, 0.58],
      [0.75, 0.42, 0.25, 0.58],
    ],
    shades: [SHADE_TOP, SHADE_LEFT, SHADE_RIGHT, SHADE_TOP, SHADE_LEFT, SHADE_RIGHT],
  },
};

/** 投影面の数ごとのメタ情報（ID・名前・ガイド色・切り出し範囲・陰影）。 */
export function surfaceSpecs(n) {
  const count = clampCount(Number(n) || 1);
  const ids = surfaceIds(count);
  const preset = SPEC_PRESETS[count];
  return ids.map((id, i) => ({
    id,
    label: preset.labels[i],
    guideColor: GUIDE_COLORS[i],
    crop: [...preset.crops[i]],
    shade: { ...preset.shades[i] },
  }));
}

function isoCube(cx, cy, r) {
  const dx = r * 0.8660254;
  const dy = r * 0.5;
  const C = [round1(cx), round1(cy)];
  const T = [round1(cx), round1(cy - r)];
  const TR = [round1(cx + dx), round1(cy - dy)];
  const BR = [round1(cx + dx), round1(cy + dy)];
  const B = [round1(cx), round1(cy + r)];
  const BL = [round1(cx - dx), round1(cy + dy)];
  const TL = [round1(cx - dx), round1(cy - dy)];
  return [
    [T, TR, C, TL],   // 上面
    [TL, C, B, BL],   // 左面
    [C, TR, BR, B],   // 右面
  ];
}

function rectQuad(x0, y0, x1, y1) {
  const a = round1(x0), b = round1(y0), c = round1(x1), d = round1(y1);
  return [[a, b], [c, b], [c, d], [a, d]];
}

/** 投影面の数ごとの初期配置（3面と6面は箱の等角投影見取り図で並べる）。 */
export function defaultSurfaceQuads(n, width = 1280, height = 720) {
  const count = clampCount(Number(n) || 1);
  const W = Math.max(100, Number(width) || 1280);
  const H = Math.max(100, Number(height) || 720);
  const src = [[0, 0], [W, 0], [W, H], [0, H]];
  const ids = surfaceIds(count);

  let quads;
  if (count === 1) {
    quads = [rectQuad(0, 0, W, H)];
  } else if (count === 2) {
    const mx = W * 0.08, my = H * 0.12, gap = W * 0.04;
    const fw = (W - mx * 2 - gap) / 2;
    quads = [
      rectQuad(mx, my, mx + fw, H - my),
      rectQuad(mx + fw + gap, my, W - mx, H - my),
    ];
  } else if (count === 3) {
    quads = isoCube(W * 0.5, H * 0.5, Math.min(W, H) * 0.36);
  } else if (count === 4) {
    const mx = W * 0.08, my = H * 0.1, gx = W * 0.04, gy = H * 0.06;
    const fw = (W - mx * 2 - gx) / 2;
    const fh = (H - my * 2 - gy) / 2;
    quads = [
      rectQuad(mx, my, mx + fw, my + fh),
      rectQuad(mx + fw + gx, my, W - mx, my + fh),
      rectQuad(mx, my + fh + gy, mx + fw, H - my),
      rectQuad(mx + fw + gx, my + fh + gy, W - mx, H - my),
    ];
  } else if (count === 5) {
    quads = [
      ...isoCube(W * 0.33, H * 0.5, Math.min(W * 0.26, H * 0.34)),
      rectQuad(W * 0.62, H * 0.14, W * 0.92, H * 0.47),
      rectQuad(W * 0.62, H * 0.53, W * 0.92, H * 0.86),
    ];
  } else {
    const r = Math.min(W * 0.23, H * 0.34);
    quads = [
      ...isoCube(W * 0.28, H * 0.5, r),
      ...isoCube(W * 0.72, H * 0.5, r),
    ];
  }

  return ids.map((id, i) => ({
    id,
    sourcePoints: src.map((p) => [...p]),
    targetPoints: quads[i].map((p) => [...p]),
  }));
}

/** 「初期状態に戻す」で保存する初期配置（1面・補正なし・黒く塗る区域なし・フチの光切・返事の文字入）。 */
export function initialLayout(width = 1280, height = 720) {
  return {
    count: 1,
    edges: false,
    reply: true,
    surfaces: defaultSurfaceQuads(1, width, height),
    masks: [],
  };
}


