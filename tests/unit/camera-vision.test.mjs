import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALYZE_SIZE,
  VISION_GRID,
  createCameraVisionAnalyzer,
  paletteFromColor,
  rgbToHsl,
} from '../../shared/camera-vision.mjs';

function makeFrame(r, g, b, w = ANALYZE_SIZE.w, h = ANALYZE_SIZE.h) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function paintRect(buf, x0, y0, x1, y1, r, g, b, w = ANALYZE_SIZE.w) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * w + x) * 4;
      buf[o] = r;
      buf[o + 1] = g;
      buf[o + 2] = b;
      buf[o + 3] = 255;
    }
  }
}

test('createCameraVisionAnalyzer は動きの位置・両手の2点・急な動き・静止した物・代表色を検出する', () => {
  const an = createCameraVisionAnalyzer();
  const bg = makeFrame(20, 20, 24);
  const f0 = an.analyze(bg, { now: 0, mirror: false });
  assert.equal(f0.points.length, 0);
  assert.equal(f0.burst, false);
  assert.ok(f0.field instanceof Uint8Array);
  assert.equal(f0.field.length, VISION_GRID.w * VISION_GRID.h);

  // 右下に赤い物を置く → 動き点と赤系カラーを検出
  const f1Buf = makeFrame(20, 20, 24);
  paintRect(f1Buf, 34, 16, 44, 24, 235, 40, 45);
  const f1 = an.analyze(f1Buf, { now: 100, mirror: false });
  assert.ok(f1.points.length >= 1);
  assert.equal(f1.points[0].kind, 'motion');
  assert.ok(f1.points[0].x > 0.6 && f1.points[0].y > 0.55);
  assert.ok(f1.color && f1.colorStrength > 0.25);
  const hsl = rgbToHsl(
    parseInt(f1.color.slice(1, 3), 16),
    parseInt(f1.color.slice(3, 5), 16),
    parseInt(f1.color.slice(5, 7), 16),
  );
  assert.ok(hsl.h < 25 || hsl.h > 335, `expected reddish hue, got ${hsl.h}`);

  // 静止しても背景との差で「object」として検出し続ける
  const f2 = an.analyze(f1Buf, { now: 200, mirror: false });
  assert.ok(f2.points.length >= 1);
  assert.equal(f2.points[0].kind, 'object');

  // 左右対称に離れた2つの青い動き（両手）→ 潰れずに2点検出
  an.analyze(makeFrame(20, 20, 24), { now: 300, mirror: false });
  const twoHands = makeFrame(20, 20, 24);
  paintRect(twoHands, 3, 10, 10, 18, 40, 120, 240);
  paintRect(twoHands, 38, 10, 45, 18, 40, 120, 240);
  const f3 = an.analyze(twoHands, { now: 400, mirror: false });
  assert.equal(f3.points.length, 2);
  const xs = f3.points.map((p) => p.x).sort((a, b) => a - b);
  assert.ok(xs[0] < 0.3 && xs[1] > 0.7);

  // 画面が大きく変化すると burst が立つ
  const bigMove = makeFrame(240, 220, 60);
  const f4 = an.analyze(bigMove, { now: 1000, mirror: false });
  assert.equal(f4.burst, true);

  // captureBackground 後は現在の画面が背景として覚え直される
  an.captureBackground();
  const f5 = an.analyze(bigMove, { now: 1200, mirror: false });
  assert.equal(f5.points.length, 0);

  // mirror: true で左右反転する
  const anMirror = createCameraVisionAnalyzer();
  anMirror.analyze(makeFrame(20, 20, 24), { now: 0, mirror: true });
  const rightBox = makeFrame(20, 20, 24);
  paintRect(rightBox, 36, 10, 44, 18, 250, 210, 40);
  const fm = anMirror.analyze(rightBox, { now: 100, mirror: true });
  assert.ok(fm.points[0].x < 0.35, `expected mirrored x < 0.35, got ${fm.points[0].x}`);
});

test('paletteFromColor は有効な3色を返す', () => {
  const pal = paletteFromColor('#e63946');
  assert.equal(pal.length, 3);
  for (const c of pal) assert.match(c, /^#[0-9a-f]{6}$/);
});
