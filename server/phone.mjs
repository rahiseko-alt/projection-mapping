// 来場者のスマホから参加する（同じ Wi-Fi の中だけ）。画面の QR コードを読むと /phone が開き、
// 言葉を送る・画面をなでて光を動かす・カメラに映った動きや色を伝える、ができる。送れるのはこの3つだけで、回数にも上限がある。
import os from 'node:os';
import dgram from 'node:dgram';

export const PHONE_LIMITS = { textChars: 40, speechEveryMs: 5000, touchesPerSec: 15, visionPerSec: 15, fieldLen: 24 * 14 };

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FIELD_RE = new RegExp(`^[0-9a-f]{${PHONE_LIMITS.fieldLen}}$`);

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : +n.toFixed(4);
}

const VIRTUAL_IFACE_RE = /(vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|tailscale|zerotier|bluetooth|loopback|hamachi|ローカル エリア接続\*|仮想|^tun|^tap|^utun|^br-|^virbr)/i;
const PHYSICAL_IFACE_RE = /(wi-?fi|wlan|ethernet|イーサネット|en0|eth0|wlan0)/i;
const HOST_ONLY_GATEWAY_RE = /^(192\.168\.56\.1|192\.168\.137\.1)$/;

/** OS の経路表から、実際に外へ出るのに使うローカル IPv4 住所を調べる（通信は送らない）。 */
export async function detectDefaultRouteIp({ timeoutMs = 300 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch {}
      resolve(val);
    };
    let socket;
    try {
      socket = dgram.createSocket('udp4');
    } catch {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.once('error', () => finish(null));
    try {
      socket.connect(80, '8.8.8.8', () => {
        try {
          const addr = socket.address()?.address;
          finish(typeof addr === 'string' && addr !== '0.0.0.0' && addr !== '127.0.0.1' ? addr : null);
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

/** 同じ Wi-Fi から届く候補 IPv4 一覧を優先順に返す。WSL 等の仮想住所（例: 172.27.80.1）は後回しにする。 */
export function listLanAddresses(ifaces = os.networkInterfaces(), { preferredIp = null } = {}) {
  const bestByIp = new Map();
  for (const [name, list] of Object.entries(ifaces || {})) {
    for (const i of list || []) {
      if (!i || (i.family !== 'IPv4' && i.family !== 4) || i.internal || !i.address) continue;
      const isVirt = VIRTUAL_IFACE_RE.test(name);
      const isPhys = !isVirt && PHYSICAL_IFACE_RE.test(name);
      let score = 0;
      if (preferredIp && i.address === preferredIp && !isVirt) score += 1000;
      if (!isVirt) score += 50;
      if (/^192\.168\./.test(i.address) && !HOST_ONLY_GATEWAY_RE.test(i.address)) score += 20;
      else if (/^10\./.test(i.address)) score += 15;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(i.address)) score += 5;
      if (isPhys) score += 6;
      if (/\.1$/.test(i.address)) score -= 30;
      if (i.netmask === '255.255.240.0' && /^172\.(1[6-9]|2\d|3[01])\./.test(i.address)) score -= 25;
      const prev = bestByIp.get(i.address);
      if (!prev || score > prev.score) {
        bestByIp.set(i.address, { address: i.address, name, score });
      }
    }
  }
  return [...bestByIp.values()]
    .sort((a, b) => b.score - a.score)
    .map(({ address, name }) => ({ address, name }));
}

/** このパソコンの、同じ Wi-Fi から届く最有力住所（IPv4）を選ぶ。無ければ null。 */
export function lanAddress(ifaces = os.networkInterfaces(), opts = {}) {
  return listLanAddresses(ifaces, opts)[0]?.address || null;
}

/** 1台のスマホから届く合図を、決まりの範囲と回数に収める。 */
export function createPhoneGate({ now = () => Date.now() } = {}) {
  let lastSpeech = -Infinity, windowStart = 0, touches = 0, visionWindow = 0, visions = 0;
  return {
    accept(raw) {
      let m; try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
      if (!m || typeof m !== 'object') return null;
      const t = now();
      if (m.type === 'speech') {
        const text = String(m.text || '').replace(/[\u0000-\u001f]/g, ' ').trim();
        if (!text || t - lastSpeech < PHONE_LIMITS.speechEveryMs) return null;
        lastSpeech = t;
        return { type: 'speech', text: [...text].slice(0, PHONE_LIMITS.textChars).join('') };
      }
      if (m.type === 'touch') {
        const x = Number(m.x), y = Number(m.y);
        if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
        if (t - windowStart >= 1000) { windowStart = t; touches = 0; }
        if (++touches > PHONE_LIMITS.touchesPerSec) return null;
        return { type: 'touch', x: +x.toFixed(4), y: +y.toFixed(4), tap: !!m.tap };
      }
      if (m.type === 'vision') {
        if (t - visionWindow >= 1000) { visionWindow = t; visions = 0; }
        if (++visions > PHONE_LIMITS.visionPerSec) return null;
        const rawPts = Array.isArray(m.points) ? m.points : [];
        const points = [];
        for (const p of rawPts) {
          if (points.length >= 2) break;
          if (!p || typeof p !== 'object') continue;
          const x = Number(p.x), y = Number(p.y);
          if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) continue;
          points.push({
            x: +x.toFixed(4),
            y: +y.toFixed(4),
            strength: clamp01(p.strength ?? 0.5),
            kind: p.kind === 'object' ? 'object' : 'motion',
          });
        }
        const color = typeof m.color === 'string' && HEX_COLOR_RE.test(m.color) ? m.color.toLowerCase() : null;
        const field = typeof m.field === 'string' && FIELD_RE.test(m.field) ? m.field : null;
        return {
          type: 'vision',
          points,
          burst: !!m.burst,
          motion: clamp01(m.motion),
          brightness: clamp01(m.brightness),
          color,
          colorStrength: clamp01(m.colorStrength),
          field,
          useColor: m.useColor !== false,
        };
      }
      if (m.type === 'vision_stop') {
        return { type: 'vision_stop' };
      }
      if (m.type === 'ping') {
        return { type: 'ping' };
      }
      return null;
    },
  };
}

/** そのつながりが、このパソコン自身からか。 */
export const isLoopback = (addr = '') => addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
