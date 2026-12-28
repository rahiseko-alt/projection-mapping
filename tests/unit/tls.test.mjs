import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import https from 'node:https';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateSelfSignedCert, ensurePhoneCert } from '../../server/tls.mjs';

test('generateSelfSignedCert は X.509 v3 証明書と SAN/IP を生成し https.createServer で使える', async () => {
  const { key, cert } = generateSelfSignedCert({ hosts: ['localhost'], ips: ['127.0.0.1', '192.168.1.42'] });
  const x509 = new crypto.X509Certificate(cert);
  assert.equal(x509.checkHost('localhost'), 'localhost');
  assert.equal(x509.checkIP('127.0.0.1'), '127.0.0.1');
  assert.equal(x509.checkIP('192.168.1.42'), '192.168.1.42');
  assert.ok(Date.parse(x509.validTo) > Date.now() + 300 * 24 * 3600 * 1000);

  const srv = https.createServer({ key, cert }, (req, res) => {
    res.writeHead(200).end('tls-ok');
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const { port } = srv.address();
  try {
    const body = await new Promise((ok, ng) => {
      const req = https.get({ host: '127.0.0.1', port, path: '/', ca: cert }, (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => ok(data));
      });
      req.on('error', ng);
    });
    assert.equal(body, 'tls-ok');
  } finally {
    await new Promise((ok) => srv.close(ok));
  }
});

test('ensurePhoneCert は同じ IP なら再利用し、新しい LAN IP が必要なら再発行する', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ishi-tls-'));
  const certPath = path.join(dir, 'phone-cert.json');
  try {
    const first = await ensurePhoneCert(certPath, { lanIp: '192.168.1.10' });
    const second = await ensurePhoneCert(certPath, { lanIp: '192.168.1.10' });
    assert.equal(first.cert, second.cert);

    const third = await ensurePhoneCert(certPath, { lanIp: '10.0.0.5' });
    assert.notEqual(first.cert, third.cert);
    const x509 = new crypto.X509Certificate(third.cert);
    assert.equal(x509.checkIP('127.0.0.1'), '127.0.0.1');
    assert.equal(x509.checkIP('10.0.0.5'), '10.0.0.5');

    const multi = await ensurePhoneCert(certPath, { lanIps: ['192.168.1.10', '10.0.0.5'] });
    const mx = new crypto.X509Certificate(multi.cert);
    assert.equal(mx.checkIP('127.0.0.1'), '127.0.0.1');
    assert.equal(mx.checkIP('192.168.1.10'), '192.168.1.10');
    assert.equal(mx.checkIP('10.0.0.5'), '10.0.0.5');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
