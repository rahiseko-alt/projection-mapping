import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneGate, lanAddress, listLanAddresses, isLoopback, PHONE_LIMITS } from '../../server/phone.mjs';

test('スマホからの言葉は40字まで、5秒に1回まで', () => {
  let t = 0; const g = createPhoneGate({ now: () => t });
  const a = g.accept(JSON.stringify({ type: 'speech', text: 'あ'.repeat(60) }));
  assert.equal([...a.text].length, PHONE_LIMITS.textChars);
  t = 1000; assert.equal(g.accept({ type: 'speech', text: 'もう一回' }), null);
  t = 6000; assert.equal(g.accept({ type: 'speech', text: 'もう一回' }).text, 'もう一回');
});

test('なでる合図は画面の中の位置だけ、1秒に15回まで', () => {
  let t = 0; const g = createPhoneGate({ now: () => t });
  assert.equal(g.accept({ type: 'touch', x: 2, y: 0.5 }), null);
  let ok = 0; for (let i = 0; i < 30; i++) if (g.accept({ type: 'touch', x: 0.5, y: 0.5 })) ok++;
  assert.equal(ok, 15);
  t = 1000; assert.ok(g.accept({ type: 'touch', x: 0.1, y: 0.9, tap: true }).tap);
});

test('ほかの種類の合図や壊れた合図は受け取らない', () => {
  const g = createPhoneGate();
  assert.equal(g.accept('{bad'), null);
  assert.equal(g.accept({ type: 'scene', scene: { form: 'rain' } }), null);
});

test('同じ Wi-Fi の住所を選び、自分自身の住所は見分ける', () => {
  const ifaces = { lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }], wifi: [{ family: 'IPv6', address: 'fe80::1', internal: false }, { family: 'IPv4', address: '192.168.1.23', internal: false }] };
  assert.equal(lanAddress(ifaces), '192.168.1.23');
  assert.equal(lanAddress({}), null);
  assert.ok(isLoopback('::ffff:127.0.0.1'));
  assert.ok(!isLoopback('192.168.1.5'));
});

test('仮想アダプタ（WSL/VirtualBox）より Wi-Fi を優先して選ぶ', () => {
  const ifaces = {
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.24.0.1', internal: false }],
    'VirtualBox Host-Only': [{ family: 'IPv4', address: '192.168.56.1', internal: false }],
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.23', internal: false }],
  };
  assert.equal(lanAddress(ifaces), '192.168.1.23');
});

test('名前の分からない WSL2 住所（172.27.80.1/20）を避け、Wi-Fi や preferredIp を優先する', () => {
  const ifaces = {
    'イーサネット 2': [{ family: 'IPv4', address: '172.27.80.1', netmask: '255.255.240.0', internal: false }],
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.15', netmask: '255.255.255.0', internal: false }],
  };
  assert.equal(lanAddress(ifaces), '192.168.1.15');
  const list = listLanAddresses(ifaces);
  assert.equal(list.length, 2);
  assert.equal(list[0].address, '192.168.1.15');
  assert.equal(list[1].address, '172.27.80.1');

  const unnamed = {
    'Adapter A': [{ family: 'IPv4', address: '192.168.10.5', netmask: '255.255.255.0', internal: false }],
    'Adapter B': [{ family: 'IPv4', address: '10.0.0.42', netmask: '255.255.255.0', internal: false }],
  };
  assert.equal(lanAddress(unnamed, { preferredIp: '10.0.0.42' }), '10.0.0.42');
});

test('ping の疎通確認合図を受け付ける', () => {
  const g = createPhoneGate();
  assert.deepEqual(g.accept({ type: 'ping' }), { type: 'ping' });
});

