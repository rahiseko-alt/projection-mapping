import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const html = readFileSync(path.join(root, 'stage/index.html'), 'utf8');

function extractSection(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  assert.ok(s >= 0, `Missing marker: ${startMarker}`);
  const e = endMarker ? src.indexOf(endMarker, s) : src.length;
  assert.ok(e > s, `Missing end marker: ${endMarker}`);
  return src.slice(s, e);
}

const panelHtml = extractSection(html, '<div id="panel">', '<script ');
const moreIdx = panelHtml.indexOf('id="morePanel"');
const basicHtml = moreIdx >= 0 ? panelHtml.slice(0, moreIdx) : panelHtml;
const moreHtml = moreIdx >= 0 ? panelHtml.slice(moreIdx) : '';

test('操作板は表（基本）と折りたたみ式 #morePanel の2段構成になっている', () => {
  assert.match(panelHtml, /id="helpToggle"[^>]*>説明を表示<\/button>/);
  assert.match(panelHtml, /id="moreToggle"[^>]*aria-controls="morePanel"[^>]*aria-expanded="false"[^>]*>くわしい設定を開く<\/button>/);
  assert.match(panelHtml, /id="morePanel"[^>]*\bhidden\b/);

  // 表（基本）にあるもの
  for (const id of ['go', 'snd', 'illustToggle', 'calib', 'talk', 'illustBar', 'err']) {
    assert.ok(basicHtml.includes(`id="${id}"`), `basic panel should contain #${id}`);
  }
  for (let n = 1; n <= 6; n++) {
    assert.ok(basicHtml.includes(`data-faces="${n}"`), `basic panel should contain data-faces="${n}"`);
  }
  assert.ok(basicHtml.includes('箱(3面)'), 'basic panel should contain 箱(3面)');

  // くわしい設定にあるもの・見出し
  for (const heading of ['映し方・箱の調整', '声・音・スマホ', 'カメラの確認・表示', 'キーボード操作のめやす']) {
    assert.ok(moreHtml.includes(heading), `morePanel should contain heading: ${heading}`);
  }
  for (const id of ['resetLayout', 'maskEditBtn', 'edges', 'replyToggle', 'bgo', 'mic', 'ear', 'vol', 'qrToggle', 'camv', 'shadow', 'body']) {
    assert.ok(moreHtml.includes(`id="${id}"`), `morePanel should contain #${id}`);
  }
});

test('旧表記「配置をやり直す」が無く、「角の位置だけ戻す」と K/Q ボタンがある', () => {
  assert.equal(html.includes('配置をやり直す'), false, 'deprecated label 配置をやり直す must be removed');
  assert.match(moreHtml, /id="resetLayout"[^>]*>角の位置だけ戻す<\/button>/);
  assert.match(moreHtml, /id="maskEditBtn"[^>]*>黒く塗る区域\(K\)<\/button>/);
  assert.match(moreHtml, /id="qrToggle"[^>]*>QRコード\(Q\)<\/button>/);
});

test('各操作にマウスオーバー補足（title）と1行説明（.help）がある', () => {
  const controlIds = [
    'helpToggle',
    'go',
    'snd',
    'illustToggle',
    'calib',
    'moreToggle',
    'resetLayout',
    'maskEditBtn',
    'edges',
    'replyToggle',
    'bgo',
    'mic',
    'ear',
    'vol',
    'qrToggle',
    'camv',
    'shadow',
    'body',
  ];
  for (const id of controlIds) {
    const tagRe = new RegExp(`<[^>]*id="${id}"[^>]*title="([^"]+)"`);
    const m = tagRe.exec(panelHtml);
    assert.ok(m && m[1].trim().length > 0, `#${id} should have a non-empty title attribute`);
  }

  const helps = [...panelHtml.matchAll(/class="help">([^<]+)<\/span>/g)].map((m) => m[1].trim());
  assert.ok(helps.length >= 16, `expected at least 16 .help captions, got ${helps.length}`);
  const avoidWords = [
    'シーン',
    'モード',
    'エフェクト',
    'レイヤー',
    'キャンバス',
    'ウィンドウ',
    'ワイヤーフレーム',
    'ボーダー',
    'テストパターン',
    'デバッグ枠',
    'マスク',
    'クリッピング',
    'レイアウト設定',
    'プロファイル',
    'スプライト',
    'デフォーム画像',
    '工場出荷時リセット',
    '全データ消去',
    '配置をやり直す',
  ];
  for (const h of helps) {
    assert.ok(h.length > 0);
    for (const bad of avoidWords) {
      assert.equal(h.includes(bad), false, `help caption should avoid "${bad}": ${h}`);
    }
  }
});

test('キーボード操作・QR/黒く塗る区域ボタンの同期関数が存在する', () => {
  assert.ok(html.includes('function setMaskEdit('), 'setMaskEdit helper should exist');
  assert.ok(html.includes('setCalibrate(false)'), 'setMaskEdit should exit calibration before editing masks');
  assert.ok(html.includes("classList.toggle('show-help'"), 'helpToggle should toggle .show-help on #panel');
  assert.ok(html.includes('classList.contains(\'on\')'), 'toggleQr should sync aria-pressed from actual QR visibility');
});

test('初期状態に戻すボタンと操作板内インライン確認バーが表（基本）にある', () => {
  assert.match(basicHtml, /id="resetAll"[^>]*aria-expanded="false"[^>]*aria-controls="resetConfirm"[^>]*title="([^"]+)"[^>]*>初期状態に戻す<\/button>/);
  assert.match(basicHtml, /id="resetConfirm"[^>]*\bhidden\b/);
  assert.match(basicHtml, /id="resetConfirmOk"[^>]*>戻す<\/button>/);
  assert.match(basicHtml, /id="resetConfirmCancel"[^>]*>やめる<\/button>/);
  assert.match(basicHtml, /id="resetNote"/);
  assert.match(basicHtml, /id="resetAll"[\s\S]{0,220}class="help">([^<]+)<\/span>/);
  assert.equal(basicHtml.includes('工場出荷時リセット'), false);
  assert.equal(basicHtml.includes('全データ消去'), false);
});

test('完全リセット処理と Escape 優先順・localStorage 保護が実装されている', () => {
  assert.ok(html.includes('initialLayout'), 'stage should import initialLayout');
  for (const name of ['INITIAL_SCENE', 'function stopCamera(', 'function stopVoice(', 'function setResetConfirm(', 'async function resetToInitialState(']) {
    assert.ok(html.includes(name), `missing ${name}`);
  }
  const keyIdx = html.indexOf("addEventListener('keydown'");
  const keyBlock = html.slice(keyIdx);
  const confirmEscIdx = keyBlock.indexOf("resetConfirm");
  const calibEscIdx = keyBlock.indexOf('mapper.configActive');
  assert.ok(confirmEscIdx >= 0 && calibEscIdx > confirmEscIdx, 'Escape must cancel #resetConfirm before exiting calibration');
  assert.match(html, /try\s*\{\s*localStorage\.removeItem\('maptastic\.layers'\)\s*;?\s*\}\s*catch/);
  assert.equal(html.includes('if(!(await startCam(gen))){stopCameraTracks(video.srcObject)'), false, 'stale startCam must not stop a newer stream');
  assert.ok(html.includes('let qrGen=0;'), 'toggleQr should guard against stale /api/phone responses');
  assert.match(html, /try\s*\{\s*rec\.start\(\)/, 'rec.start should be guarded against synchronous exceptions');
});

test('水彩の旅ボタン・操作バー・Wショートカット・リセット解除が実装されている', () => {
  assert.match(basicHtml, /id="watercolorToggle"[^>]*title="([^"]+)"[^>]*>水彩の旅<\/button>/);
  assert.match(basicHtml, /id="watercolorBar"[^>]*\bhidden\b/);
  for (const id of ['watercolorSelect', 'wcPrev', 'wcNext', 'wcRevealMode', 'wcFill', 'wcImportBtn', 'wcImportFile', 'wcStatus']) {
    assert.ok(basicHtml.includes(`id="${id}"`), `basic panel should contain #${id}`);
  }
  assert.ok(moreHtml.includes('W 水彩の旅'), 'keyboard note should mention W 水彩の旅');
  const talkStart = html.indexOf('function talk(');
  const talkEnd = html.indexOf("$('talk').onsubmit", talkStart);
  assert.ok(html.slice(talkStart, talkEnd).includes('pickWatercolorByKeyword'), 'talk() should route keywords to watercolors');
  const resetStart = html.indexOf('async function resetToInitialState(');
  const resetEnd = html.indexOf('function drawMasks(', resetStart);
  assert.ok(html.slice(resetStart, resetEnd).includes('await setWatercolorOn(false);'), 'resetToInitialState() should turn off watercolor mode');
  assert.ok(html.includes("e.key==='w'||e.key==='W'"), 'keydown should handle W shortcut');
  assert.ok(html.includes('titleCrop'), 'stage should pass first surface crop as titleCrop (ADR-0001)');
  assert.ok(html.includes('wcShowGen'), 'showWatercolorAt should guard against stale loadItem completions');
  assert.ok(html.includes('watercolorView.clearState()'), 'resetToInitialState should clear watercolor view buffers');
  const serverSrc = readFileSync(path.join(root, 'server/index.mjs'), 'utf8');
  assert.ok(serverSrc.includes('sec-fetch-site') && serverSrc.includes('localOrigins.includes(origin)'), 'import endpoint should enforce local Origin/Sec-Fetch-Site');
});

test('スマホカメラをつなぐボタン・反応バー・HTTPS自動起動・リセット解除が実装されている', () => {
  assert.match(basicHtml, /id="phoneCamBtn"[^>]*title="([^"]+)"[^>]*>スマホカメラをつなぐ<\/button>/);
  assert.match(basicHtml, /id="phoneCamBar"[^>]*\bhidden\b/);
  for (const id of ['phoneCamSwatch', 'phoneCamStatus', 'phoneColorSync', 'phoneAuraToggle', 'phoneCamHideQr']) {
    assert.ok(basicHtml.includes(`id="${id}"`), `basic panel should contain #${id}`);
  }
  assert.ok(html.includes('/api/phone/enable'), 'toggleQr should call /api/phone/enable on demand');
  assert.ok(html.includes('function onPhoneVision('), 'stage should define onPhoneVision');
  assert.ok(html.includes('function clearPhoneVision('), 'stage should define clearPhoneVision');
  assert.ok(html.includes('function drawPhoneAura('), 'stage should define drawPhoneAura');
  assert.ok(html.includes('paletteFromColor'), 'stage should sync colors via paletteFromColor');
  const resetStart = html.indexOf('async function resetToInitialState(');
  const resetEnd = html.indexOf('function drawMasks(', resetStart);
  assert.ok(html.slice(resetStart, resetEnd).includes('clearPhoneVision();'), 'resetToInitialState should clear phone vision');

  const serverSrc = readFileSync(path.join(root, 'server/index.mjs'), 'utf8');
  assert.ok(serverSrc.includes("p === '/api/phone/enable'"), 'server should expose POST /api/phone/enable');
  assert.ok(serverSrc.includes('ensurePhoneHttps'), 'server should start companion HTTPS server');
  assert.ok(serverSrc.includes("broadcast({ ...m, type: 'phone_vision' })"), 'phone_vision broadcast must not let m.type overwrite type');
  assert.ok(serverSrc.includes("p === '/phone-signal'"), 'server should handle POST /phone-signal fallback');

  const phoneHtml = readFileSync(path.join(root, 'stage/phone.html'), 'utf8');
  assert.ok(phoneHtml.includes('/shared/phone-vision.mjs'), 'phone.html should import shared analyzer');
  assert.ok(phoneHtml.includes('capture="environment"'), 'phone.html should include photo fallback');
  assert.ok(phoneHtml.includes('camera') || phoneHtml.includes('カメラを始めて映す'), 'phone.html should offer live camera button');
  assert.ok(phoneHtml.includes('/phone-signal'), 'phone.html should include HTTPS POST fallback');
  assert.ok(phoneHtml.includes('{ video: true, audio: false }'), 'phone.html should fall back to basic video constraints');
  for (const bad of ['映像配信', 'ミラーリング', 'ライブストリーミング', 'シーン', 'モード', 'レイヤー', 'キャンバス']) {
    assert.equal(phoneHtml.includes(bad), false, `phone.html should avoid "${bad}"`);
  }
});
