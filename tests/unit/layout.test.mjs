import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAYOUT_LIMITS,
  sanitizeLayout,
  resolveLayout,
  surfaceCount,
  surfaceIds,
  surfaceSpecs,
  defaultSurfaceQuads,
  initialLayout,
} from '../../shared/layout.mjs';

const quad = [[0, 0], [100, 0], [100, 50], [0, 50]];
const signedArea = (pts) => {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
};

test('四隅の補正・表示設定・黒く塗る区域を決まりの形に収める', () => {
  assert.equal(LAYOUT_LIMITS.surfaces, 6);
  const l = sanitizeLayout({
    count: 3.4,
    edges: false,
    reply: true,
    surfaces: [
      { id: 'surface', targetPoints: quad, sourcePoints: quad },
      { id: 'evil', targetPoints: quad, sourcePoints: quad },
      { id: 'surface0', targetPoints: quad, sourcePoints: quad },
      { id: 'surface1', targetPoints: quad, sourcePoints: quad },
      { id: 'surface7', targetPoints: quad, sourcePoints: quad },
      { id: 'surface', targetPoints: [[1, 1], [2, 1], [2, 2], [1, 2]], sourcePoints: quad },
      { id: 'surface2', targetPoints: [[0, 0]], sourcePoints: quad },
      { id: 'surface6', targetPoints: quad, sourcePoints: quad },
    ],
    masks: [[[0.1, 0.1], [0.2, 0.1], [0.2, 2]], [[0, 0], [1, 1]], 'x'],
  });
  assert.equal(l.count, 3);
  assert.equal(l.edges, false);
  assert.equal(l.reply, true);
  assert.deepEqual(l.surfaces.map((s) => s.id), ['surface', 'surface6']);
  assert.deepEqual(l.surfaces[0].targetPoints, quad); // 重複は先頭を保持
  assert.equal(l.masks.length, 1);
  assert.deepEqual(l.masks[0][2], [0.2, 1]); // 画面の外は端に寄せる
});

test('壊れた中身なら空の既定形にする', () => {
  assert.deepEqual(sanitizeLayout(null), { count: null, edges: null, reply: null, surfaces: [], masks: [] });
  assert.deepEqual(sanitizeLayout({ count: 'abc', edges: 'yes', reply: 1 }), { count: null, edges: null, reply: null, surfaces: [], masks: [] });
  assert.equal(sanitizeLayout({ count: 99 }).count, 6);
  assert.equal(sanitizeLayout({ count: 0 }).count, 1);
});

test('resolveLayout は保存値を優先し、未指定は show.json と既定値で補う', () => {
  assert.deepEqual(resolveLayout({}, {}), { count: 1, edges: false, reply: true, surfaces: [], masks: [] });
  assert.deepEqual(resolveLayout({}, { surfaces: 3 }), { count: 3, edges: true, reply: true, surfaces: [], masks: [] });
  const saved = resolveLayout({ count: 2, edges: false, reply: false, surfaces: [], masks: [] }, { surfaces: 4 });
  assert.equal(saved.count, 2);
  assert.equal(saved.edges, false);
  assert.equal(saved.reply, false);
});

test('投影面は1〜6枚', () => {
  assert.equal(surfaceCount({}), 1);
  assert.equal(surfaceCount({ surfaces: 3 }), 3);
  assert.equal(surfaceCount({ surfaces: 9 }), 6);
  assert.deepEqual(surfaceIds(6), ['surface', 'surface2', 'surface3', 'surface4', 'surface5', 'surface6']);
});

test('surfaceSpecs は各面のラベル・ガイド色・立体展開の切り出し・陰影を返す', () => {
  for (let n = 1; n <= 6; n++) {
    const specs = surfaceSpecs(n);
    assert.equal(specs.length, n);
    for (const s of specs) {
      assert.ok(s.id && s.label && s.guideColor);
      const [x, y, w, h] = s.crop;
      assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 + 1e-9 && y + h <= 1 + 1e-9);
      assert.equal(typeof s.shade.shadeAlpha, 'number');
    }
  }
  const one = surfaceSpecs(1);
  assert.deepEqual(one[0].crop, [0, 0, 1, 1]);
  assert.equal(one[0].shade.shadeAlpha, 0);

  const three = surfaceSpecs(3);
  assert.deepEqual(three.map((s) => s.label), ['1: 上面', '2: 左面', '3: 右面']);
  assert.equal(three[0].crop[1] + three[0].crop[3], three[1].crop[1]); // 上面の下端と左面の上端が接続
  assert.equal(three[1].crop[0] + three[1].crop[2], three[2].crop[0]); // 左面の右端と右面の左端が接続
});

test('defaultSurfaceQuads は1〜6面で画面内の正方向四角形を作り、3面は箱の見取り図で頂点を共有する', () => {
  const W = 1280, H = 720;
  for (let n = 1; n <= 6; n++) {
    const quads = defaultSurfaceQuads(n, W, H);
    assert.equal(quads.length, n);
    for (const q of quads) {
      assert.equal(q.sourcePoints.length, 4);
      assert.equal(q.targetPoints.length, 4);
      for (const [x, y] of q.targetPoints) {
        assert.ok(Number.isFinite(x) && Number.isFinite(y));
        assert.ok(x >= 0 && x <= W && y >= 0 && y <= H);
      }
      assert.ok(signedArea(q.targetPoints) > 0, `count=${n} id=${q.id} should be clockwise/positive area`);
    }
  }
  const [top, left, right] = defaultSurfaceQuads(3, W, H).map((q) => q.targetPoints);
  assert.deepEqual(top[2], left[1]); // C
  assert.deepEqual(top[2], right[0]); // C
  assert.deepEqual(top[3], left[0]); // TL
  assert.deepEqual(top[1], right[1]); // TR
  assert.deepEqual(left[2], right[3]); // B

  const six = defaultSurfaceQuads(6, W, H).map((q) => q.targetPoints);
  const avgX = (pts) => pts.reduce((a, p) => a + p[0], 0) / pts.length;
  assert.ok(avgX(six[0]) < avgX(six[3])); // 箱1が左、箱2が右
});

test('initialLayout は1面・フチの光切・返事の文字入・黒く塗る区域なしの初期配置を返す', () => {
  const init = initialLayout(1280, 720);
  assert.deepEqual(init, {
    count: 1,
    edges: false,
    reply: true,
    surfaces: defaultSurfaceQuads(1, 1280, 720),
    masks: [],
  });
  const cleaned = sanitizeLayout(init);
  assert.deepEqual(cleaned, init);
  const resolved = resolveLayout(cleaned, { surfaces: 3 });
  assert.equal(resolved.count, 1);
  assert.equal(resolved.edges, false);
  assert.equal(resolved.reply, true);
  assert.deepEqual(resolved.masks, []);
});


