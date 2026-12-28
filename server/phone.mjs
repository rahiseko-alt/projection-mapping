// 来場者のスマホから参加する（同じ Wi-Fi の中だけ）。画面の QR コードを読むと /phone が開き、
// 言葉を送る・画面をなでて光を動かす・カメラに映った動きや色を伝える、ができる。送れるのはこの3つだけで、回数にも上限がある。
import os from 'node:os';

export const PHONE_LIMITS = { textChars: 40, speechEveryMs: 5000, touchesPerSec: 15, visionPerSec: 15, fieldLen: 24 * 14 };

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FIELD_RE = new RegExp(`^[0-9a-f]{${PHONE_LIMITS.fieldLen}}$`);

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : +n.toFixed(4);
}

const VIRTUAL_IFACE_RE = /(vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|tailscale|zerotier|bluetooth|loopback|hamachi|^tun|^tap|^utun|^br-|^virbr)/i;
const PHYSICAL_IFACE_RE = /(wi-?fi|wlan|ethernet|en0|eth0)/i;
const PRIVATE_IPV4_RE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** このパソコンの、同じ Wi-Fi から届く住所（IPv4）を選ぶ。仮想アダプタは後回しにし、無ければ null。 */
export function lanAddress(ifaces = os.networkInterfaces()) {
  const candidates = [];
  for (const [name, list] of Object.entries(ifaces || {})) {
    for (const i of list || []) {
      if (!i || (i.family !== 'IPv4' && i.family !== 4) || i.internal || !i.address) continue;
      const isVirt = VIRTUAL_IFACE_RE.test(name);
      const isPhys = !isVirt && PHYSICAL_IFACE_RE.test(name);
      const isPriv = PRIVATE_IPV4_RE.test(i.address);
      const score = (isVirt ? 0 : 10) + (isPriv ? 4 : 0) + (isPhys ? 2 : 0);
      candidates.push({ address: i.address, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || null;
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
