import { test } from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { createStretchMesh, detectHandGrab, computeImageRect } from '../../shared/stretch.mjs';

const RECT = { x: 100, y: 100, w: 400, h: 400 };

function makeHand({ palm = 0.1, pinchDist = 0.2, curled = 0 } = {}) {
  const lm = Array.from({ length: 21 }, () => [0.5, 0.5]);
  lm[0] = [0.5, 0.6];
  lm[9] = [0.5, 0.6 - palm];
  lm[4] = [0.5 - pinchDist / 2, 0.45];
  lm[8] = [0.5 + pinchDist / 2, 0.45];
  const tips = [8, 12, 16, 20];
  tips.forEach((idx, i) => {
    if (i < curled) {
      lm[idx] = [0.5, 0.6 - palm * 0.6];
    } else if (idx !== 8) {
      lm[idx] = [0.5 + (i - 1.5) * 0.04, 0.6 - palm * 2.1];
    }
  });
  return lm;
}

test('createStretchMesh は指定した格子数で rect 内に頂点を配置する', () => {
  const mesh = createStretchMesh({ Matter, cols: 9, rows: 9, rect: RECT });
  const pts = mesh.getPoints();
  assert.equal(pts.length, 81);
  assert.ok(Math.abs(pts[0].x - 100) < 1e-3 && Math.abs(pts[0].y - 100) < 1e-3);
  assert.ok(Math.abs(pts[80].x - 500) < 1e-3 && Math.abs(pts[80].y - 500) < 1e-3);
  assert.equal(mesh.getMode(), 'rubber');
});

test('片手で引っ張ると中央付近の頂点が大きく右へ伸び、ゴムモードで離すと戻る', () => {
  const mesh = createStretchMesh({ Matter, cols: 9, rows: 9, rect: RECT, mode: 'rubber' });
  const centerIdx = 4 * 9 + 4; // (300, 300)
  mesh.step([{ id: 'h0', x: 300, y: 300, grab: true }]);
  for (let i = 0; i < 20; i++) {
    mesh.step([{ id: 'h0', x: 300 + (i + 1) * 7, y: 300, grab: true }], 16.67);
  }
  const pulled = mesh.getPoints()[centerIdx];
  assert.ok(Number.isFinite(pulled.x) && Number.isFinite(pulled.y));
  assert.ok(pulled.x - 300 > 30, `expected dx > 30, got ${pulled.x - 300}`);

  // 手を離すと元に戻る
  let res;
  for (let i = 0; i < 120; i++) {
    res = mesh.step([], 16.67);
  }
  assert.ok(res.maxDisplacement < 15, `expected return near rest, got ${res.maxDisplacement}`);
});

test('両手で同時に左右へ引っ張るとイラストが引き伸ばされる', () => {
  const mesh = createStretchMesh({ Matter, cols: 9, rows: 9, rect: RECT, mode: 'rubber' });
  const leftIdx = 4 * 9 + 1;  // (150, 300)
  const rightIdx = 4 * 9 + 7; // (450, 300)
  const initSpan = mesh.getPoints()[rightIdx].x - mesh.getPoints()[leftIdx].x;
  mesh.step([
    { id: 'L', x: 180, y: 300, grab: true },
    { id: 'R', x: 420, y: 300, grab: true },
  ]);
  for (let i = 0; i < 18; i++) {
    mesh.step([
      { id: 'L', x: 180 - (i + 1) * 6, y: 300, grab: true },
      { id: 'R', x: 420 + (i + 1) * 6, y: 300, grab: true },
    ], 16.67);
  }
  const pts = mesh.getPoints();
  assert.ok(pts[leftIdx].x < 150 - 20, `left should move left, got ${pts[leftIdx].x}`);
  assert.ok(pts[rightIdx].x > 450 + 20, `right should move right, got ${pts[rightIdx].x}`);
  assert.ok(pts[rightIdx].x - pts[leftIdx].x > initSpan + 40);
});

test('粘土モードは離しても変形が残り、reset で初期位置に戻る', () => {
  const mesh = createStretchMesh({ Matter, cols: 9, rows: 9, rect: RECT, mode: 'clay' });
  const centerIdx = 4 * 9 + 4;
  mesh.step([{ id: 'h0', x: 300, y: 300, grab: true }]);
  for (let i = 0; i < 20; i++) {
    mesh.step([{ id: 'h0', x: 420, y: 260, grab: true }], 16.67);
  }
  for (let i = 0; i < 40; i++) {
    mesh.step([], 16.67);
  }
  const afterRelease = mesh.getPoints()[centerIdx];
  assert.ok(Math.hypot(afterRelease.x - 300, afterRelease.y - 300) > 25, 'clay mode should preserve deformation');

  mesh.reset();
  const afterReset = mesh.getPoints()[centerIdx];
  assert.ok(Math.hypot(afterReset.x - 300, afterReset.y - 300) < 0.01);
});

test('極端な座標に引っ張っても有限値かつクランプ内に収まる', () => {
  const mesh = createStretchMesh({ Matter, cols: 9, rows: 9, rect: RECT });
  mesh.step([{ id: 'h0', x: 300, y: 300, grab: true }]);
  for (let i = 0; i < 30; i++) {
    mesh.step([{ id: 'h0', x: 99999, y: -99999, grab: true }], 16.67);
  }
  const maxStretch = Math.max(RECT.w, RECT.h) * 0.95 + 1;
  for (const p of mesh.getPoints()) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
    assert.ok(p.x >= RECT.x - maxStretch && p.x <= RECT.x + RECT.w + maxStretch);
    assert.ok(p.y >= RECT.y - maxStretch && p.y <= RECT.y + RECT.h + maxStretch);
  }
});

test('writePositions は Three.js の中心原点・Y上向き座標へ書き込む', () => {
  const mesh = createStretchMesh({ Matter, cols: 3, rows: 3, rect: { x: 100, y: 50, w: 200, h: 100 } });
  const arr = new Float32Array(9 * 3);
  mesh.writePositions(arr, 1000, 600);
  // 左上 (100, 50) -> (-400, 250, 0)
  assert.ok(Math.abs(arr[0] - (-400)) < 1e-3);
  assert.ok(Math.abs(arr[1] - 250) < 1e-3);
  assert.equal(arr[2], 0);
  // 右下 (300, 150) -> (-200, 150, 0)
  assert.ok(Math.abs(arr[24] - (-200)) < 1e-3);
  assert.ok(Math.abs(arr[25] - 150) < 1e-3);
});

test('detectHandGrab はつまみ・グー・パーを正しく見分ける', () => {
  const mapPoint = (nx, ny) => ({ x: nx * 1000, y: ny * 1000 });
  const pinch = detectHandGrab(makeHand({ pinchDist: 0.02, curled: 0 }), mapPoint);
  assert.equal(pinch.pinch, true);
  assert.equal(pinch.fist, false);
  assert.equal(pinch.grab, true);
  assert.ok(Math.abs(pinch.x - 500) < 1e-3 && Math.abs(pinch.y - 450) < 1e-3);

  const fist = detectHandGrab(makeHand({ pinchDist: 0.2, curled: 4 }), mapPoint);
  assert.equal(fist.fist, true);
  assert.equal(fist.grab, true);

  const open = detectHandGrab(makeHand({ pinchDist: 0.2, curled: 0 }), mapPoint);
  assert.equal(open.pinch, false);
  assert.equal(open.fist, false);
  assert.equal(open.grab, false);
});

test('computeImageRect は縦横比を保って中央に収める', () => {
  const r = computeImageRect(800, 400, 1000, 1000, 0.7, 0.5);
  assert.ok(Math.abs(r.w - 700) < 1e-3);
  assert.ok(Math.abs(r.h - 350) < 1e-3);
  assert.ok(Math.abs(r.x - 150) < 1e-3);
  assert.ok(Math.abs(r.y - 325) < 1e-3);
});
