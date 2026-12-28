// 受付役: 映像の本体（ブラウザ）を配り、WebSocket で様子と言葉を受け取り、司令塔へ渡す。
// 起動: npm start → Chrome で http://localhost:8787 を開く。
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { exec, execFile } from 'node:child_process';
import { isOpen, justClosed, sanitizeSchedule } from '../shared/schedule.mjs';
import { launchShow } from './launch.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { createPhoneGate, lanAddress, listLanAddresses, detectDefaultRouteIp, isLoopback } from './phone.mjs';
import { ensurePhoneCert } from './tls.mjs';
import { sanitizeLayout, resolveLayout } from '../shared/layout.mjs';
import { writeFile } from 'node:fs/promises';
import { createLog } from './log.mjs';
import { createDirector } from './director.mjs';
import { createBrain } from './brain.mjs';
import { loadLearned, loadNotes, loadPresetOverrides, loadCustomForms } from './learned.mjs';
import { mergePresets } from '../shared/scene.mjs';
import { createMapmap } from './mapmap.mjs';
import { listMedia, MEDIA_TYPES } from './media.mjs';
import { createReadStream, rmSync } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { PID_FILE_REL, readPidFile } from './sync.mjs';
import { listWatercolors, importWatercolorBuffer, MAX_IMPORT_BYTES } from './watercolor.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8787);
const mediaDir = path.join(root, 'media');
const ROUTES = [
  ['/shared/', path.join(root, 'shared')],
  ['/vendor/maptastic/', path.join(root, 'node_modules/maptastic/src')],
  ['/vendor/acorn/', path.join(root, 'node_modules/acorn/dist')],
  ['/vendor/three/', path.join(root, 'node_modules/three/build')],
  ['/vendor/matter/', path.join(root, 'node_modules/matter-js/build')],
  ['/', path.join(root, 'stage')],
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const show = await readFile(path.join(root, 'config/show.json'), 'utf8').then(JSON.parse).catch(() => ({}));
// スマホから参加: show.json の "phone": true か ISHI_PHONE=1 のとき最初から開く。操作板のボタンから後で開くこともできる。
const PHONE = show.phone === true || process.env.ISHI_PHONE === '1';
const LAN = PHONE ? lanAddress() : null;
const phoneUrl = LAN ? `http://${LAN}:${PORT}/phone` : null;
const phoneToken = crypto.randomBytes(8).toString('hex');
const PHONE_FILES = new Set(['/phone', '/phone.html', '/shared/phone-vision.mjs']);

function isAllowedLocalPost(req) {
  const localOrigins = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
  const origin = req.headers.origin;
  const fetchSite = req.headers['sec-fetch-site'];
  return !((origin && !localOrigins.includes(origin)) || (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none'));
}

function validPhoneToken(candidate) {
  if (typeof candidate !== 'string') return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(phoneToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

let phoneHttpsServer = null;
let phoneHttpsInfo = null;
let phoneHttpsPromise = null;

async function buildPhonePayload(info) {
  const targetUrl = info.url || info.localHttpsUrl;
  const svg = targetUrl
    ? await QRCode.toString(targetUrl, { type: 'svg', margin: 1, color: { dark: '#000000', light: '#ffffff' } })
    : null;
  return { ...info, enabled: true, svg };
}

async function handlePhoneHttps(req, res) {
  const reqUrl = new URL(req.url, 'https://localhost');
  let p;
  try { p = decodeURIComponent(reqUrl.pathname); } catch { res.writeHead(400).end(); return; }
  if (p === '/phone-signal' && req.method === 'POST') {
    await handlePhoneSignalPost(req, res, reqUrl, { requireToken: true });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (!PHONE_FILES.has(p)) { res.writeHead(403).end(); return; }
  if (p === '/phone') p = '/phone.html';
  const file = p === '/shared/phone-vision.mjs'
    ? path.join(root, 'shared/phone-vision.mjs')
    : path.join(root, 'stage/phone.html');
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    }).end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('not found');
  }
}

async function listenHttps(srv, preferredPort) {
  try {
    await new Promise((ok, ng) => {
      const onErr = (err) => { srv.off('listening', onListen); ng(err); };
      const onListen = () => { srv.off('error', onErr); ok(); };
      srv.once('error', onErr);
      srv.once('listening', onListen);
      srv.listen(preferredPort, '0.0.0.0');
    });
  } catch (err) {
    if (err && err.code === 'EADDRINUSE' && preferredPort !== 0) {
      await new Promise((ok, ng) => {
        const onErr = (e) => { srv.off('listening', onListen); ng(e); };
        const onListen = () => { srv.off('error', onErr); ok(); };
        srv.once('error', onErr);
        srv.once('listening', onListen);
        srv.listen(0, '0.0.0.0');
      });
    } else {
      throw err;
    }
  }
  const addr = srv.address();
  return addr && typeof addr === 'object' ? addr.port : preferredPort;
}

async function ensurePhoneHttps({ selectedIp = null } = {}) {
  const routeIp = await detectDefaultRouteIp();
  const candidates = listLanAddresses(undefined, { preferredIp: routeIp });
  const chosenIp = (selectedIp && candidates.some((c) => c.address === selectedIp))
    ? selectedIp
    : (candidates[0]?.address || null);

  if (phoneHttpsInfo) {
    phoneHttpsInfo.candidates = candidates;
    if (selectedIp && candidates.some((c) => c.address === selectedIp)) {
      phoneHttpsInfo.lanIp = selectedIp;
      phoneHttpsInfo.httpsUrl = `https://${selectedIp}:${phoneHttpsInfo.port}/phone?k=${phoneToken}`;
      phoneHttpsInfo.url = phoneHttpsInfo.httpsUrl;
      phoneHttpsInfo.httpUrl = PHONE ? `http://${selectedIp}:${PORT}/phone` : null;
      console.log(`スマホカメラ接続URL（切替）: ${phoneHttpsInfo.url}`);
    }
    return buildPhonePayload(phoneHttpsInfo);
  }
  if (phoneHttpsPromise) return phoneHttpsPromise;
  phoneHttpsPromise = (async () => {
    const { key, cert } = await ensurePhoneCert(path.join(root, 'logs/.phone-cert.json'), {
      lanIp: chosenIp,
      lanIps: candidates.map((c) => c.address),
    });
    const srv = https.createServer({ key, cert }, (req, res) => {
      handlePhoneHttps(req, res).catch((e) => { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); });
    });
    const preferredPort = Number(process.env.PHONE_HTTPS_PORT || (PORT + 1));
    const port = await listenHttps(srv, preferredPort);
    srv.on('upgrade', (req, socket, head) => {
      const reqUrl = new URL(req.url, 'https://localhost');
      const origin = req.headers.origin;
      const allowedOrigins = new Set([
        `https://localhost:${port}`,
        `https://127.0.0.1:${port}`,
        ...(phoneHttpsInfo?.candidates || candidates).map((c) => `https://${c.address}:${port}`),
      ]);
      const tokOk = validPhoneToken(reqUrl.searchParams.get('k'));
      if (reqUrl.pathname === '/phone-ws' && tokOk && (!origin || allowedOrigins.has(origin))) {
        return phones.handleUpgrade(req, socket, head, (ws) => phones.emit('connection', ws, req));
      }
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
    });
    phoneHttpsServer = srv;
    phoneHttpsInfo = {
      lanIp: chosenIp,
      candidates,
      port,
      httpsUrl: chosenIp ? `https://${chosenIp}:${port}/phone?k=${phoneToken}` : null,
      httpUrl: chosenIp && PHONE ? `http://${chosenIp}:${PORT}/phone` : null,
      localHttpsUrl: `https://127.0.0.1:${port}/phone?k=${phoneToken}`,
      url: chosenIp ? `https://${chosenIp}:${port}/phone?k=${phoneToken}` : null,
    };
    if (phoneHttpsInfo.url) console.log(`スマホカメラ接続URL: ${phoneHttpsInfo.url}`);
    return buildPhonePayload(phoneHttpsInfo);
  })().catch((err) => {
    phoneHttpsPromise = null;
    throw err;
  });
  return phoneHttpsPromise;
}

const customForms = await loadCustomForms(root);
for (const s of customForms.skipped) console.log(`新しい場面を読み込めませんでした: ${s.file}（${s.errors.join(' / ')}）`);

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); });
});
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  // ほかの機械（スマホ）から見られるのは、スマホ用のページと通信口だけ
  if (p === '/phone-signal' && req.method === 'POST') {
    if (!isLoopback(req.socket.remoteAddress) && !PHONE) { res.writeHead(403).end(); return; }
    await handlePhoneSignalPost(req, res, url, { requireToken: false });
    return;
  }
  if (!isLoopback(req.socket.remoteAddress)) { if (!PHONE || !PHONE_FILES.has(p)) { res.writeHead(403).end(); return; } }
  if (p === '/phone') p = '/phone.html';
  if (p === '/api/layout') {
    const file = path.join(root, 'config/layout.json');
    if (req.method === 'PUT') {
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 65536) { res.writeHead(413).end(); return; } }
      let layout; try { layout = sanitizeLayout(JSON.parse(body)); } catch { res.writeHead(400).end(); return; }
      await writeFile(file, JSON.stringify(layout, null, 2) + '\n');
      res.writeHead(204).end(); return;
    }
    const layout = resolveLayout(await readFile(file, 'utf8').then(JSON.parse).catch(() => ({})), show);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(layout)); return;
  }
  if (p === '/api/phone' && req.method === 'GET') {
    if (phoneHttpsInfo) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(await buildPhonePayload(phoneHttpsInfo)));
      return;
    }
    const body = phoneUrl
      ? { enabled: true, url: phoneUrl, httpUrl: phoneUrl, httpsUrl: null, svg: await QRCode.toString(phoneUrl, { type: 'svg', margin: 1, color: { dark: '#000000', light: '#ffffff' } }) }
      : { enabled: false, url: null };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body)); return;
  }
  if (p === '/api/phone/enable' && req.method === 'POST') {
    if (!isAllowedLocalPost(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: '許可されていない送信元です' }));
      return;
    }
    let selectedIp = null;
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) break;
      }
      if (body.trim()) {
        const parsed = JSON.parse(body);
        if (parsed && typeof parsed.ip === 'string') selectedIp = parsed.ip.trim();
      }
    } catch {}
    try {
      const payload = await ensurePhoneHttps({ selectedIp });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(payload));
    } catch (e) {
      console.error('スマホカメラ用の接続準備に失敗しました:', e);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'スマホカメラ用の接続を準備できませんでした' }));
    }
    return;
  }
  if (p === '/api/media') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(await listMedia(mediaDir))); return; }
  if (p === '/api/watercolors' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ items: await listWatercolors(root) }));
    return;
  }
  if (p === '/api/watercolors/import' && req.method === 'POST') {
    if (!isAllowedLocalPost(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: '許可されていない送信元です' }));
      return;
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_IMPORT_BYTES) {
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'ファイルが大きすぎます' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    }
    let filename = 'upload.bin';
    try { if (req.headers['x-file-name']) filename = decodeURIComponent(String(req.headers['x-file-name'])); } catch {}
    const r = await importWatercolorBuffer({ root, filename, buffer: Buffer.concat(chunks) });
    if (!r.added.length) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: '読み込める画像が見つかりませんでした', skipped: r.skipped }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ added: r.added, skipped: r.skipped, items: await listWatercolors(root) }));
    return;
  }
  if (p.startsWith('/media/')) { await sendMedia(req, res, p); return; }
  if (p === '/api/forms') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(customForms.loaded)); return; }
  if (p === '/') p = '/index.html';
  const hit = ROUTES.find(([prefix]) => p.startsWith(prefix));
  const file = path.join(hit[1], p.slice(hit[0].length));
  if (!(file === hit[1] || file.startsWith(hit[1] + path.sep))) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
}

// 動画は少しずつ送る（ブラウザが繰り返し再生や頭出しをするため）
async function sendMedia(req, res, p) {
  const file = path.join(mediaDir, p.slice('/media/'.length));
  const type = MEDIA_TYPES[path.extname(file).toLowerCase()];
  if (!file.startsWith(mediaDir + path.sep) || !type) { res.writeHead(403).end(); return; }
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) { res.writeHead(404).end(); return; }
  const extra = type === 'image/svg+xml'
    ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff' }
    : { 'X-Content-Type-Options': 'nosniff' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m) {
    const start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ...extra });
    createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': st.size, ...extra });
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }
}

// このパソコンで開いた映像の本体だけをつなぐ（ほかのサイトのページからはつながせない）
const wss = new WebSocketServer({ noServer: true });
const phones = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const origin = req.headers.origin;
  const local = isLoopback(req.socket.remoteAddress);
  const localOrigins = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
  if (pathname === '/ws' && local && localOrigins.includes(origin)) return wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  if (pathname === '/phone-ws' && PHONE && (origin === `http://${LAN}:${PORT}` || (local && localOrigins.includes(origin)))) return phones.handleUpgrade(req, socket, head, (ws) => phones.emit('connection', ws, req));
  socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy();
});
const httpPhones = new Map();
const totalPhoneCount = () => phones.clients.size + httpPhones.size;

async function handlePhoneMessage(m, { replyOk, getLastCamGesture, setLastCamGesture }) {
  if (m.type === 'ping') return;
  if (m.type === 'speech') { if (replyOk) replyOk(); await director.onSpeech(m.text); }
  else if (m.type === 'touch') { broadcast({ type: 'touch', x: m.x, y: m.y, tap: m.tap }); if (m.tap) await director.onGesture({ kind: 'phone' }); }
  else if (m.type === 'vision') {
    broadcast({ ...m, type: 'phone_vision' });
    if (m.burst && Date.now() - getLastCamGesture() > 1500) {
      setLastCamGesture(Date.now());
      await director.onGesture({ kind: 'phone_cam' });
    }
  } else if (m.type === 'vision_stop') {
    broadcast({ type: 'phone_vision_stop' });
  }
}

setInterval(() => {
  const now = Date.now();
  let removed = 0;
  for (const [id, entry] of httpPhones.entries()) {
    if (now - entry.lastSeen > 15000) {
      httpPhones.delete(id);
      removed++;
    }
  }
  if (removed > 0) {
    broadcast({ type: 'phones', count: totalPhoneCount() });
    if (totalPhoneCount() === 0) broadcast({ type: 'phone_vision_stop' });
  }
}, 5000).unref();

async function handlePhoneSignalPost(req, res, reqUrl, { requireToken }) {
  if (requireToken && !validPhoneToken(reqUrl.searchParams.get('k'))) {
    res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'unauthorized' }));
    return;
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16384) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'payload too large' }));
      return;
    }
  }
  let raw;
  try { raw = JSON.parse(body); } catch {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'invalid json' }));
    return;
  }
  if (!raw || typeof raw !== 'object') {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'invalid json' }));
    return;
  }
  const cid = String(raw.cid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'anon';
  let entry = httpPhones.get(cid);
  if (!entry) {
    if (httpPhones.size >= 32) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'too many phones' }));
      return;
    }
    entry = { gate: createPhoneGate(), lastSeen: Date.now(), lastCamGesture: 0 };
    httpPhones.set(cid, entry);
    broadcast({ type: 'phones', count: totalPhoneCount() });
  }
  entry.lastSeen = Date.now();
  const m = entry.gate.accept(raw);
  if (!m || !open) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      .end(JSON.stringify({ ok: true, accepted: false }));
    return;
  }
  try {
    await handlePhoneMessage(m, {
      getLastCamGesture: () => entry.lastCamGesture,
      setLastCamGesture: (v) => { entry.lastCamGesture = v; },
    });
  } catch (e) { console.error(e); }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    .end(JSON.stringify({ ok: true, accepted: true, type: m.type }));
}

phones.on('connection', (ws) => {
  const gate = createPhoneGate();
  let lastCamGesture = 0;
  broadcast({ type: 'phones', count: totalPhoneCount() });
  ws.on('close', () => {
    broadcast({ type: 'phones', count: totalPhoneCount() });
    if (totalPhoneCount() === 0) broadcast({ type: 'phone_vision_stop' });
  });
  ws.on('message', async (data) => {
    const m = gate.accept(String(data));
    if (!m || !open) return;
    try {
      await handlePhoneMessage(m, {
        replyOk: () => ws.send(JSON.stringify({ type: 'ok' })),
        getLastCamGesture: () => lastCamGesture,
        setLastCamGesture: (v) => { lastCamGesture = v; },
      });
    } catch (e) { console.error(e); }
  });
});
const broadcast = (msg) => { const s = JSON.stringify(msg); for (const c of wss.clients) if (c.readyState === 1) c.send(s); };
const log = createLog(path.join(root, 'logs'));
// 頭脳は、このパソコンの Claude Code のログイン（または ANTHROPIC_API_KEY）で動く。ISHI_BRAIN=off で止める。
const brain = process.env.ISHI_BRAIN === 'off'
  ? null
  : createBrain({ getLearned: () => loadLearned(root), getNotes: () => loadNotes(root) });
const mapmap = createMapmap();
const presets = mergePresets(await loadPresetOverrides(root));
const director = createDirector({ brain, log, presets, broadcast: (m) => { broadcast(m); if (m.type === 'scene') mapmap.onScene(m.scene); } });

// ---- 展示の時間割（config/show.json）。閉まると映像と音を止め、自動で振り返る ----
const schedule = sanitizeSchedule(show);
let open = isOpen(schedule);
function checkSchedule() {
  const now = isOpen(schedule);
  if (now === open) return;
  const closed = justClosed(open, now);
  open = now;
  director.setOpen(open);
  broadcast({ type: 'power', open });
  log.write({ type: 'power', open });
  console.log(open ? '展示の時間になりました' : '展示の時間が終わりました');
  if (closed && show.autoReview !== false) {
    console.log('振り返りをしています…');
    execFile(process.execPath, [path.join(root, 'server/review.mjs')], { cwd: root }, (e, out) => console.log(e ? `振り返りに失敗: ${e.message}` : '振り返りが終わりました（docs/agent/改善記録/）'));
  }
}
director.setOpen(open);
if (!schedule.always) setInterval(checkSchedule, 30000);

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'power', open }));
  ws.on('message', async (data) => {
    let m; try { m = JSON.parse(data); } catch { return; }
    try {
      if (m.type === 'speech') await director.onSpeech(String(m.text || '').slice(0, 200));
      else if (m.type === 'audience') await director.onAudience(m);
      else if (m.type === 'gesture') await director.onGesture(m);
    } catch (e) { console.error(e); }
  });
});

const pidFile = path.join(root, PID_FILE_REL);
function removeOwnPid() {
  try {
    if (readPidFile(pidFile)?.pid === process.pid) rmSync(pidFile, { force: true });
  } catch {}
}
function shutdown() {
  removeOwnPid();
  if (phoneHttpsServer) {
    try { phoneHttpsServer.close(); } catch {}
    phoneHttpsServer = null;
  }
  process.exit(0);
}
process.on('exit', removeOwnPid);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, PHONE ? '0.0.0.0' : '127.0.0.1', () => {
  mkdir(path.dirname(pidFile), { recursive: true })
    .then(() => writeFile(pidFile, JSON.stringify({ pid: process.pid, port: PORT, script: 'server/index.mjs' }) + '\n'))
    .catch(() => {});
  if (PHONE) {
    ensurePhoneHttps()
      .then((info) => console.log(info.url ? `スマホカメラから参加: 同じ Wi-Fi で ${info.url} （画面の Q または「スマホカメラをつなぐ」で QR コードを出す）` : 'スマホから参加: Wi-Fi の住所が見つかりません'))
      .catch((e) => console.log(`スマホカメラ用の HTTPS を開けませんでした: ${e.message}`));
  }
  console.log(`意思を持つ光: http://localhost:${PORT} を Chrome で開いてください`);
  if (!schedule.always) console.log(`展示の時間割: ${show.open}〜${show.close}（いまは${open ? '開いています' : '閉まっています'}）`);
  // show.bat から起動したときは、展示用の Chrome を全画面で開く
  // 画面がつながっていなければ開く。受付役が起動し直したときは、開いたままの画面が数秒でつなぎ直すので開かない。
  // 展示用の Chrome が落ちたときは、1分つながらなければ開き直す。
  if (process.env.ISHI_SHOW === '1') {
    let lastSeen = 0;
    const openShow = () => { const r = launchShow({ url: `http://localhost:${PORT}`, root, show }); console.log(r.ok ? '展示用の Chrome を開きました（止めるときは Alt+F4、そのあと黒い画面も閉じる）' : r.reason); lastSeen = Date.now(); };
    setTimeout(() => { if (wss.clients.size === 0) openShow(); }, 8000);
    setInterval(() => { if (wss.clients.size > 0) lastSeen = Date.now(); else if (Date.now() - lastSeen > 60000) openShow(); }, 10000);
  }
  // start.bat から起動したときは、Chrome（無ければふだんのブラウザ）で自動で開く
  else if (process.env.ISHI_OPEN === '1' && process.platform === 'win32') {
    const url = `http://localhost:${PORT}`;
    exec(`start "" chrome --new-window ${url}`, (e) => { if (e) exec(`start "" ${url}`); });
  }
  if (customForms.loaded.length) console.log(`新しい場面: ${customForms.loaded.map((f) => f.name).join('・')}`);
  console.log(brain ? '頭脳: Claude（準備中…）' : '頭脳: なし（キーワードで反応）');
  // 最初の1回は立ち上がりに時間がかかるので、来場者の前に一度だけ試しておく
  if (brain) brain.decide({ trigger: 'warmup', audience: { people: 0 }, history: [] })
    .then(() => console.log('頭脳: Claude（準備できました）'))
    .catch((e) => console.log(`頭脳: Claude につながりません（${e.message}）。キーワードで反応します。Claude Code にログインしているか確かめてください`));
});
