import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  WATERCOLOR_THEMES,
  WATERCOLOR_CATALOG,
  inferThemeFromName,
  inferThemeFromRgb,
  describeWatercolorItem,
  pickWatercolorByKeyword,
  computeWatercolorRect,
  computeTitlePillRect,
} from '../../shared/watercolor.mjs';
import { surfaceSpecs } from '../../shared/layout.mjs';
import { sanitizeScene, LIMITS } from '../../shared/scene.mjs';
import { sanitizeSound } from '../../shared/sound.mjs';
import {
  detectImageExt,
  sanitizeImageName,
  extractZipImages,
  importWatercolorBuffer,
  listWatercolors,
} from '../../server/watercolor.mjs';

function makeMinimalJpeg() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function makeMinimalPng() {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { name, data, method = 0 } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = method === 8 ? deflateRawSync(data) : data;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, comp);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + comp.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('WATERCOLOR_THEMES と 30 枚カタログがすべて場面・音の決まりに収まる', () => {
  const themeIds = Object.keys(WATERCOLOR_THEMES);
  assert.equal(themeIds.length, 8);
  for (const id of themeIds) {
    const t = WATERCOLOR_THEMES[id];
    const sr = sanitizeScene(t.scene);
    assert.deepEqual(sr.errors, [], `theme ${id} scene errors`);
    const snd = sanitizeSound(t.sound);
    assert.deepEqual(snd, t.sound, `theme ${id} sound should already be sanitized`);
  }

  const catalogEntries = Object.entries(WATERCOLOR_CATALOG);
  assert.equal(catalogEntries.length, 30);
  for (const [file, info] of catalogEntries) {
    assert.ok(WATERCOLOR_THEMES[info.theme], `${file} unknown theme: ${info.theme}`);
    assert.ok(info.title && info.region && Array.isArray(info.keys) && info.keys.length >= 2);
    assert.ok([...info.reply].length <= LIMITS.reply, `${file} reply exceeds ${LIMITS.reply} chars`);
  }
});

test('pickWatercolorByKeyword は旅先一致・複数一致の巡回・前後移動を正しく処理する', () => {
  const items = [
    describeWatercolorItem({ filename: 'upload-9a96174b.jpg', url: '/media/watercolor/a.jpg' }), // 金閣寺（京都）
    describeWatercolorItem({ filename: 'upload-e35c52a7.jpg', url: '/media/watercolor/b.jpg' }), // 福井駅恐竜
    describeWatercolorItem({ filename: 'upload-bffe9ef7.jpg', url: '/media/watercolor/c.jpg' }), // 清水寺（京都）
    describeWatercolorItem({ filename: 'upload-a35e63cf.jpg', url: '/media/watercolor/d.jpg' }), // 別府海地獄
    describeWatercolorItem({ filename: 'upload-d7277c37.jpg', url: '/media/watercolor/e.jpg' }), // 天橋立（京都）
  ];

  assert.equal(pickWatercolorByKeyword('恐竜', items, 0).index, 1);
  assert.equal(pickWatercolorByKeyword('海地獄に行きたい', items, 0).index, 3);
  assert.equal(pickWatercolorByKeyword('京都', items, 0).index, 2);
  assert.equal(pickWatercolorByKeyword('京都', items, 2).index, 4);
  assert.equal(pickWatercolorByKeyword('京都', items, 4).index, 0);
  assert.equal(pickWatercolorByKeyword('次へ', items, 1).index, 2);
  assert.equal(pickWatercolorByKeyword('前へ', items, 0).index, 4);
  assert.equal(pickWatercolorByKeyword('知らない言葉', items, 1).matched, false);
  assert.equal(pickWatercolorByKeyword('知らない言葉', items, 1).index, 2);
  assert.equal(pickWatercolorByKeyword('京都', [], 0), null);
});

test('inferThemeFromName / inferThemeFromRgb / describeWatercolorItem / computeWatercolorRect', () => {
  assert.equal(inferThemeFromName('kyoto-maple.jpg'), 'maple');
  assert.equal(inferThemeFromName('春_桜.png'), 'sakura');
  assert.equal(inferThemeFromName('onsen_trip.webp'), 'steam');
  assert.equal(inferThemeFromName('fukui-dino.jpg'), 'roar');
  assert.equal(inferThemeFromName('DSC_0001.jpg'), null);

  assert.equal(inferThemeFromRgb(30, 120, 220), 'water');
  assert.equal(inferThemeFromRgb(220, 90, 60), 'maple');
  assert.equal(inferThemeFromRgb(210, 180, 120), 'sand');

  const unknown = describeWatercolorItem({ filename: 'my-sea.png', url: '/media/watercolor/my-sea.png' });
  assert.equal(unknown.theme, 'water');
  assert.equal(unknown.autoTheme, false);

  const fallback = describeWatercolorItem({ filename: 'photo.jpg', url: '/media/watercolor/photo.jpg', rgbHint: { r: 220, g: 120, b: 190 } });
  assert.equal(fallback.theme, 'sakura');
  assert.equal(fallback.autoTheme, true);

  const wide = computeWatercolorRect(1600, 800, 1280, 720, 0.05);
  assert.ok(wide.w > wide.h && wide.x >= 0 && wide.y >= 0 && wide.x + wide.w <= 1280);
  const tall = computeWatercolorRect(600, 1200, 1280, 720, 0.05);
  assert.ok(tall.h > tall.w && tall.x >= 0 && tall.y >= 0 && tall.y + tall.h <= 720);
});

test('server/watercolor は安全な画像のみ ZIP（method 0/8）と単体ファイルから media/watercolor/ に保存する', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ishi-wc-'));
  try {
    const jpg = makeMinimalJpeg();
    const png = makeMinimalPng();
    assert.equal(detectImageExt(jpg), '.jpg');
    assert.equal(detectImageExt(png), '.png');
    assert.equal(detectImageExt(Buffer.from('not an image at all')), null);
    assert.equal(sanitizeImageName('../../evil.jpg'), 'evil.jpg');
    assert.equal(sanitizeImageName('.hidden.jpg'), null);

    const zip = buildZip([
      { name: 'album/upload-074326a4.jpg', data: jpg, method: 0 },
      { name: 'nested/sakura.png', data: png, method: 8 },
      { name: '__MACOSX/._upload-074326a4.jpg', data: jpg, method: 0 },
      { name: '../../escape.jpg', data: jpg, method: 0 },
      { name: 'fake.jpg', data: Buffer.from('not-a-jpeg-header-at-all'), method: 0 },
      { name: 'notes.txt', data: Buffer.from('hello'), method: 0 },
    ]);

    const extracted = extractZipImages(zip);
    assert.deepEqual(extracted.files.map((f) => f.name).sort(), ['escape.jpg', 'sakura.png', 'upload-074326a4.jpg']);
    assert.equal(extracted.skipped.length, 2);

    const res = await importWatercolorBuffer({ root: dir, filename: 'trip.zip', buffer: zip });
    assert.deepEqual(res.added.sort(), ['escape.jpg', 'sakura.png', 'upload-074326a4.jpg']);
    assert.equal(existsSync(path.join(dir, 'escape.jpg')), false); // パストラバーサル防止
    assert.deepEqual(readFileSync(path.join(dir, 'media', 'watercolor', 'sakura.png')), png);

    const listed = await listWatercolors(dir);
    assert.equal(listed.length, 3);
    const castle = listed.find((i) => i.file === 'upload-074326a4.jpg');
    assert.equal(castle.title, '名古屋城と満開の桜');
    assert.equal(castle.theme, 'sakura');

    // 不正ファイルは保存せず skipped で返す
    const bad = await importWatercolorBuffer({ root: dir, filename: 'bad.jpg', buffer: Buffer.from('plain text here') });
    assert.equal(bad.added.length, 0);
    assert.equal(bad.skipped.length, 1);

    // 拡張子と中身が一致しない単体画像は検出拡張子で保存し、別回の同名取り込みは上書きせず別名にする
    const dup1 = await importWatercolorBuffer({ root: dir, filename: 'sakura.jpg', buffer: png });
    assert.deepEqual(dup1.added, ['sakura-2.png']);
    assert.equal(existsSync(path.join(dir, 'media', 'watercolor', 'sakura.png')), true);
    assert.equal(existsSync(path.join(dir, 'media', 'watercolor', 'sakura-2.png')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('computeTitlePillRect は 1〜6 面すべてで第1投影面の切り出し範囲内に収まる（ADR-0001）', () => {
  for (let n = 1; n <= 6; n++) {
    const crop = surfaceSpecs(n)[0].crop;
    const box = computeTitlePillRect(1280, 720, crop, 600, 36);
    assert.ok(box.x >= box.rx - 1, `count=${n} left overflow`);
    assert.ok(box.x + box.w <= box.rx + box.rw + 1, `count=${n} right overflow`);
    assert.ok(box.y >= box.ry - 1, `count=${n} top overflow`);
    assert.ok(box.y + box.h <= box.ry + box.rh + 1, `count=${n} bottom overflow`);
  }
});

test('pickWatercolorByKeyword は「駅前」「名前」「二次」に誤反応せず「次へ」「前へ」「京都」で反応する', () => {
  const items = [
    describeWatercolorItem({ filename: 'upload-9a96174b.jpg', url: '/a.jpg' }),
    describeWatercolorItem({ filename: 'upload-e35c52a7.jpg', url: '/b.jpg' }),
  ];
  assert.equal(pickWatercolorByKeyword('駅前', items, 0).matched, false);
  assert.equal(pickWatercolorByKeyword('名前', items, 0).matched, false);
  assert.equal(pickWatercolorByKeyword('二次', items, 0).matched, false);
  assert.equal(pickWatercolorByKeyword('次へ', items, 0).matched, true);
  assert.equal(pickWatercolorByKeyword('前へ', items, 0).matched, true);
  assert.equal(pickWatercolorByKeyword('福井駅前', items, 0).index, 1);
  assert.equal(pickWatercolorByKeyword('福井駅前', items, 0).matched, true);
});

test('extractZipImages は ZIP ボム（偽装 uncompSize・重複 offset・非画像 inflate・件数超過・拡張子不一致）を遮断する', () => {
  const jpg = makeMinimalJpeg();
  const png = makeMinimalPng();

  // 1) method=0 で uncompSize を 10 に偽装し、実サイズ compSize が maxFileBytes を超える
  const fakeMethod0 = buildZip([{ name: 'huge.jpg', data: Buffer.alloc(1024, 0xff), method: 0 }]);
  // central directory の uncompSize を 10 に改ざん
  const cdPos = fakeMethod0.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  fakeMethod0.writeUInt32LE(10, cdPos + 24);
  const r0 = extractZipImages(fakeMethod0, { maxFileBytes: 100 });
  assert.equal(r0.files.length, 0);
  assert.equal(r0.skipped.length, 1);

  // 2) 重複 localOffset を指す CD エントリを拒否
  const dupOff = buildZip([
    { name: 'a.jpg', data: jpg, method: 0 },
    { name: 'b.jpg', data: jpg, method: 0 },
  ]);
  const cd1 = dupOff.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  const cd2 = dupOff.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), cd1 + 4);
  dupOff.writeUInt32LE(dupOff.readUInt32LE(cd1 + 42), cd2 + 42);
  const rDup = extractZipImages(dupOff);
  assert.equal(rDup.files.length, 1);
  assert.ok(rDup.skipped.some((s) => s.reason.includes('重複')));

  // 3) 非画像 deflate が合計上限（maxTotalBytes）を消費して停止すること
  const zeros = Buffer.alloc(2000, 0);
  const bombZip = buildZip([
    { name: 'fake1.jpg', data: zeros, method: 8 },
    { name: 'fake2.jpg', data: zeros, method: 8 },
    { name: 'real.jpg', data: jpg, method: 0 },
  ]);
  const rBomb = extractZipImages(bombZip, { maxFileBytes: 5000, maxTotalBytes: 2500 });
  assert.equal(rBomb.files.length, 0);
  assert.ok(rBomb.skipped.some((s) => s.reason.includes('上限')));

  // 4) エントリ件数上限
  const many = extractZipImages(buildZip([
    { name: '1.jpg', data: jpg, method: 0 },
    { name: '2.jpg', data: jpg, method: 0 },
    { name: '3.jpg', data: jpg, method: 0 },
  ]), { maxEntries: 2 });
  assert.equal(many.files.length, 0);
  assert.ok(many.skipped.some((s) => s.reason.includes('項目数')));

  // 5) 拡張子とマジックバイト不一致（PNG の中身を .jpg で偽装）
  const mismatch = extractZipImages(buildZip([{ name: 'spoof.jpg', data: png, method: 0 }]));
  assert.equal(mismatch.files.length, 0);
  assert.ok(mismatch.skipped.some((s) => s.reason.includes('拡張子')));
});

