import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALYZE_SIZE,
  VISION_GRID,
  FIELD_LEN,
  createPhoneVisionAnalyzer,
  analyzeStaticImage,
  encodeField,
  decodeField,
  paletteFromColor,
  rgbToHsl,
} from '../../shared/phone-vision.mjs';
import { createPhoneGate, PHONE_LIMITS } from '../../server/phone.mjs';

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

test('encodeField と decodeField は 336 升目を往復でき、不正文字列を拒否する', () => {
  const src = new Uint8Array(FIELD_LEN);
  for (let i = 0; i < FIELD_LEN; i++) src[i] = (i * 17) & 0xff;
  const enc = encodeField(src);
  assert.equal(enc.length, FIELD_LEN);
  const dec = decodeField(enc);
  assert.ok(dec instanceof Uint8Array);
  assert.equal(dec.length, FIELD_LEN);
  assert.equal(dec[0], 0);
  assert.equal(dec[15], 255);
  assert.equal(decodeField('bad'), null);
  assert.equal(decodeField('Z'.repeat(FIELD_LEN)), null);
});

test('createPhoneVisionAnalyzer は動きの位置・2点・急な動き・静止した物・代表色を検出する', () => {
  const an = createPhoneVisionAnalyzer();
  const bg = makeFrame(20, 20, 24);
  const f0 = an.analyze(bg, { now: 0 });
  assert.equal(f0.points.length, 0);
  assert.equal(f0.burst, false);
  assert.equal(f0.field.length, FIELD_LEN);

  // 右下に赤い物を置く → 動き点と赤系カラーを検出
  const f1Buf = makeFrame(20, 20, 24);
  paintRect(f1Buf, 34, 16, 44, 24, 235, 40, 45);
  const f1 = an.analyze(f1Buf, { now: 100 });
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

  // そのまま静止しても背景との差で「object」として検出し続ける
  const f2 = an.analyze(f1Buf, { now: 200 });
  assert.ok(f2.points.length >= 1);
  assert.equal(f2.points[0].kind, 'object');

  // 左右に離れた2つの青い動き（両手）→ 2点検出
  an.analyze(makeFrame(20, 20, 24), { now: 300 });
  const twoHands = makeFrame(20, 20, 24);
  paintRect(twoHands, 3, 10, 10, 18, 40, 120, 240);
  paintRect(twoHands, 38, 10, 45, 18, 40, 120, 240);
  const f3 = an.analyze(twoHands, { now: 400 });
  assert.equal(f3.points.length, 2);
  const xs = f3.points.map((p) => p.x).sort((a, b) => a - b);
  assert.ok(xs[0] < 0.3 && xs[1] > 0.7);

  // 画面が大きく変化すると burst が立つ
  const bigMove = makeFrame(240, 220, 60);
  const f4 = an.analyze(bigMove, { now: 1000 });
  assert.equal(f4.burst, true);

  // mirror: true で左右反転する
  const anMirror = createPhoneVisionAnalyzer();
  anMirror.analyze(makeFrame(20, 20, 24), { now: 0, mirror: true });
  const rightBox = makeFrame(20, 20, 24);
  paintRect(rightBox, 36, 10, 44, 18, 250, 210, 40);
  const fm = anMirror.analyze(rightBox, { now: 100, mirror: true });
  assert.ok(fm.points[0].x < 0.35, `expected mirrored x < 0.35, got ${fm.points[0].x}`);
});

test('paletteFromColor と analyzeStaticImage が有効な3色と輪郭を返す', () => {
  const pal = paletteFromColor('#e63946');
  assert.equal(pal.length, 3);
  for (const c of pal) assert.match(c, /^#[0-9a-f]{6}$/);

  const img = makeFrame(25, 25, 30);
  paintRect(img, 14, 6, 34, 22, 40, 170, 250);
  const res = analyzeStaticImage(img, ANALYZE_SIZE.w, ANALYZE_SIZE.h, VISION_GRID.w, VISION_GRID.h);
  assert.equal(res.burst, true);
  assert.ok(res.points.length >= 1);
  assert.equal(res.field.length, FIELD_LEN);
  assert.ok(res.color && res.colorStrength > 0.2);
});

test('createPhoneGate は vision / vision_stop を検証・制限する', () => {
  let t = 0;
  const g = createPhoneGate({ now: () => t });
  const validField = 'a'.repeat(FIELD_LEN);
  const accepted = g.accept({
    type: 'vision',
    points: [
      { x: 0.2, y: 0.4, strength: 0.9, kind: 'motion' },
      { x: 1.5, y: 0.4, strength: 0.5, kind: 'object' },
      { x: 0.7, y: 0.8, strength: 0.4, kind: 'object' },
    ],
    burst: 1,
    motion: 1.8,
    brightness: -0.2,
    color: '#FF3366',
    colorStrength: 0.7,
    field: validField,
    useColor: true,
  });
  assert.ok(accepted);
  assert.equal(accepted.points.length, 2); // 無効な x:1.5 を除外
  assert.equal(accepted.burst, true);
  assert.equal(accepted.motion, 1);
  assert.equal(accepted.brightness, 0);
  assert.equal(accepted.color, '#ff3366');
  assert.equal(accepted.field, validField);

  const badField = g.accept({ type: 'vision', field: 'ZZZ', color: 'red' });
  assert.equal(badField.field, null);
  assert.equal(badField.color, null);

  let ok = 0;
  for (let i = 0; i < 30; i++) if (g.accept({ type: 'vision' })) ok++;
  assert.equal(ok, PHONE_LIMITS.visionPerSec - 2);
  t = 1000;
  assert.ok(g.accept({ type: 'vision', field: validField }));
  assert.deepEqual(g.accept({ type: 'vision_stop' }), { type: 'vision_stop' });
});
