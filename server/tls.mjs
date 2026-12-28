// スマホカメラを同じ Wi-Fi の中から安全に開けるよう、手元用の自己署名 TLS 証明書を作る。
// 外部ライブラリに依存せず Node.js 標準の crypto だけで X.509 v3（ECDSA P-256）を生成する。
import crypto from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

function derLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  let v = n;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.concat(body);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}

const derSeq = (...items) => derTag(0x30, items);
const derSet = (...items) => derTag(0x31, items);
const derBool = (v) => derTag(0x01, Buffer.from([v ? 0xff : 0x00]));
const derOctet = (buf) => derTag(0x04, buf);
const derUtf8 = (s) => derTag(0x0c, Buffer.from(String(s), 'utf8'));
const derBitString = (buf) => derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));

function derInt(value) {
  let buf;
  if (typeof value === 'number') {
    if (value === 0) return derTag(0x02, Buffer.from([0x00]));
    const bytes = [];
    let v = value;
    while (v > 0) {
      bytes.unshift(v & 0xff);
      v >>>= 8;
    }
    buf = Buffer.from(bytes);
  } else {
    buf = Buffer.from(value);
  }
  // 先頭ビットが立っていると負数扱いになるため 0x00 を付ける
  let start = 0;
  while (start < buf.length - 1 && buf[start] === 0) start++;
  buf = buf.subarray(start);
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0x00]), buf]);
  return derTag(0x02, buf);
}

function derOid(oid) {
  const parts = String(oid).split('.').map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    if (v === 0) { out.push(0); continue; }
    const tmp = [];
    while (v > 0) {
      tmp.unshift(v & 0x7f);
      v >>>= 7;
    }
    for (let j = 0; j < tmp.length - 1; j++) tmp[j] |= 0x80;
    out.push(...tmp);
  }
  return derTag(0x06, Buffer.from(out));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function derUtcTime(date) {
  const y = String(date.getUTCFullYear()).slice(-2);
  const s = `${y}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(s, 'ascii'));
}

function ipv4ToBytes(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || ''));
  if (!m) return null;
  const nums = m.slice(1).map(Number);
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return Buffer.from(nums);
}

function derToPem(label, der) {
  const b64 = der.toString('base64');
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

function buildExtension(oid, valueDer, critical = false) {
  const items = [derOid(oid)];
  if (critical) items.push(derBool(true));
  items.push(derOctet(valueDer));
  return derSeq(...items);
}

export function generateSelfSignedCert({
  hosts = ['localhost'],
  ips = ['127.0.0.1'],
  commonName = 'IshiNoHikari',
  days = 365,
} = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });

  const serialBytes = crypto.randomBytes(16);
  serialBytes[0] &= 0x7f;
  if (serialBytes[0] === 0) serialBytes[0] = 1;

  const sigAlg = derSeq(derOid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256
  const name = derSeq(derSet(derSeq(derOid('2.5.4.3'), derUtf8(commonName))));

  const now = Date.now();
  const notBefore = new Date(now - 24 * 3600 * 1000);
  const notAfter = new Date(now + days * 24 * 3600 * 1000);
  const validity = derSeq(derUtcTime(notBefore), derUtcTime(notAfter));

  const sanEntries = [];
  for (const h of [...new Set(hosts.filter(Boolean))]) {
    sanEntries.push(derTag(0x82, Buffer.from(String(h), 'ascii'))); // [2] dNSName
  }
  for (const ip of [...new Set(ips.filter(Boolean))]) {
    const b = ipv4ToBytes(ip);
    if (b) sanEntries.push(derTag(0x87, b)); // [7] iPAddress
  }

  const extensions = derSeq(
    buildExtension('2.5.29.19', derSeq(), true), // basicConstraints: CA:FALSE
    buildExtension('2.5.29.15', derTag(0x03, Buffer.from([0x07, 0x80])), true), // keyUsage: digitalSignature
    buildExtension('2.5.29.37', derSeq(derOid('1.3.6.1.5.5.7.3.1'))), // extKeyUsage: serverAuth
    buildExtension('2.5.29.17', derSeq(...sanEntries)), // subjectAltName
  );

  const tbs = derSeq(
    derTag(0xa0, derInt(2)), // v3
    derInt(serialBytes),
    sigAlg,
    name,
    validity,
    name,
    spkiDer,
    derTag(0xa3, extensions),
  );

  const sig = crypto.sign('sha256', tbs, privateKey);
  const certDer = derSeq(tbs, sigAlg, derBitString(sig));

  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: derToPem('CERTIFICATE', certDer),
    hosts: [...new Set(hosts.filter(Boolean))],
    ips: [...new Set(ips.filter(Boolean))],
    notAfter: notAfter.toISOString(),
  };
}

export async function ensurePhoneCert(certPath, { lanIp = null, lanIps = [] } = {}) {
  const wantedIps = [...new Set([
    '127.0.0.1',
    ...[lanIp, ...(Array.isArray(lanIps) ? lanIps : [])].filter((ip) => ip && ipv4ToBytes(ip)),
  ])];
  try {
    const saved = JSON.parse(await readFile(certPath, 'utf8'));
    if (saved && typeof saved.key === 'string' && typeof saved.cert === 'string') {
      const x509 = new crypto.X509Certificate(saved.cert);
      const expiresAt = Date.parse(x509.validTo);
      const validLongEnough = Number.isFinite(expiresAt) && expiresAt - Date.now() > 30 * 24 * 3600 * 1000;
      const ipsOk = wantedIps.every((ip) => x509.checkIP(ip) === ip);
      if (validLongEnough && ipsOk) return { key: saved.key, cert: saved.cert };
    }
  } catch {
    // 証明書がまだ無い・壊れている・期限切れ・IP変更時は新しく作り直す
  }
  const generated = generateSelfSignedCert({ hosts: ['localhost'], ips: wantedIps });
  await mkdir(path.dirname(certPath), { recursive: true });
  await writeFile(certPath, JSON.stringify(generated, null, 2) + '\n', { mode: 0o600 });
  return { key: generated.key, cert: generated.cert };
}
