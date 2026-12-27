import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { syncWorkspace, needsInstall, stopPreviousServer } from '../../server/sync.mjs';

function makeTempRepo({ git = false, lock = '{"v":1}', modules = false, syncMark = null, pid = null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ishi-sync-'));
  if (git) mkdirSync(path.join(dir, '.git'));
  if (lock !== null) writeFileSync(path.join(dir, 'package-lock.json'), lock);
  if (modules) mkdirSync(path.join(dir, 'node_modules'));
  if (modules && syncMark !== null) writeFileSync(path.join(dir, 'node_modules', '.lock-sync'), syncMark);
  if (pid !== null) {
    mkdirSync(path.join(dir, 'logs'), { recursive: true });
    writeFileSync(path.join(dir, 'logs', '.server.pid'), String(pid));
  }
  return dir;
}

test('.git があるとき origin/main へ強制同期する（個人データは消す命令を呼ばない）', () => {
  const withGit = makeTempRepo({ git: true, modules: true, syncMark: '{"v":1}' });
  const withoutGit = makeTempRepo({ git: false, modules: true, syncMark: '{"v":1}' });
  try {
    const calls1 = [];
    const r1 = syncWorkspace({
      root: withGit,
      run: (cmd, args) => calls1.push([cmd, args]),
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.deepEqual(r1, { ok: true, pulled: true, installed: false, stopped: false });
    assert.deepEqual(calls1, [
      ['git', ['fetch', 'origin', 'main']],
      ['git', ['checkout', '-f', '-B', 'main', 'origin/main']],
      ['git', ['reset', '--hard', 'origin/main']],
    ]);

    const calls2 = [];
    const r2 = syncWorkspace({
      root: withoutGit,
      run: (cmd, args) => calls2.push([cmd, args]),
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.deepEqual(r2, { ok: true, pulled: false, installed: false, stopped: false });
    assert.deepEqual(calls2, []);
  } finally {
    rmSync(withGit, { recursive: true, force: true });
    rmSync(withoutGit, { recursive: true, force: true });
  }
});

test('git fetch が失敗したときは checkout/reset を呼ばずにオフライン続行する', () => {
  const dir = makeTempRepo({ git: true, modules: true, syncMark: '{"v":1}' });
  try {
    const calls = [];
    const logs = [];
    const r = syncWorkspace({
      root: dir,
      run: (cmd, args) => {
        calls.push([cmd, args]);
        if (cmd === 'git' && args[0] === 'fetch') throw new Error('offline');
      },
      stopPortOwner: () => false,
      log: (m) => logs.push(m),
    });
    assert.deepEqual(r, { ok: true, pulled: false, installed: false, stopped: false });
    assert.deepEqual(calls, [['git', ['fetch', 'origin', 'main']]]);
    assert.ok(logs.some((m) => m.includes('スキップ')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('node_modules が無いとき npm install を呼び、.lock-sync を保存する', () => {
  const dir = makeTempRepo({ lock: '{"v":2}', modules: false });
  try {
    assert.equal(needsInstall(dir), true);
    const calls = [];
    const r = syncWorkspace({
      root: dir,
      run: (cmd, args) => {
        calls.push([cmd, args]);
        mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
      },
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.deepEqual(r, { ok: true, pulled: false, installed: true, stopped: false });
    assert.deepEqual(calls, [['npm', ['install']]]);
    assert.equal(readFileSync(path.join(dir, 'node_modules', '.lock-sync'), 'utf8'), '{"v":2}');
    assert.equal(needsInstall(dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('package-lock.json が更新されたら npm install を再実行する', () => {
  const dir = makeTempRepo({ lock: '{"v":3}', modules: true, syncMark: '{"v":2}' });
  try {
    assert.equal(needsInstall(dir), true);
    const calls = [];
    const r = syncWorkspace({
      root: dir,
      run: (cmd, args) => calls.push([cmd, args]),
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.deepEqual(r, { ok: true, pulled: false, installed: true, stopped: false });
    assert.deepEqual(calls, [['npm', ['install']]]);
    assert.equal(readFileSync(path.join(dir, 'node_modules', '.lock-sync'), 'utf8'), '{"v":3}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('npm install 失敗時: 初回は ok:false、既存部品ありは続行 ok:true', () => {
  const fresh = makeTempRepo({ modules: false });
  const existing = makeTempRepo({ lock: '{"v":2}', modules: true, syncMark: '{"v":1}' });
  try {
    const rFresh = syncWorkspace({
      root: fresh,
      run: () => { throw new Error('network error'); },
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.deepEqual(rFresh, { ok: false, pulled: false, installed: false, stopped: false });

    const logs = [];
    const rExisting = syncWorkspace({
      root: existing,
      run: () => { throw new Error('network error'); },
      stopPortOwner: () => false,
      log: (m) => logs.push(m),
    });
    assert.deepEqual(rExisting, { ok: true, pulled: false, installed: false, stopped: false });
    assert.ok(logs.some((m) => m.includes('スキップ')));
  } finally {
    rmSync(fresh, { recursive: true, force: true });
    rmSync(existing, { recursive: true, force: true });
  }
});

test('stopPreviousServer は別プロセスの PID を止め、ポート解放も呼ぶ（自分は止めない）', () => {
  const other = makeTempRepo({ pid: 999999 });
  const self = makeTempRepo({ pid: process.pid });
  try {
    const killed = [];
    const ports = [];
    const logs = [];
    const stopped1 = stopPreviousServer({
      root: other,
      port: 8787,
      killPid: (p) => killed.push(p),
      stopPortOwner: (port) => { ports.push(port); return true; },
      log: (m) => logs.push(m),
    });
    assert.equal(stopped1, true);
    assert.deepEqual(killed, [999999]);
    assert.deepEqual(ports, [8787]);
    assert.equal(existsSync(path.join(other, 'logs', '.server.pid')), false);
    assert.ok(logs.some((m) => m.includes('終了')));

    const killedSelf = [];
    const stopped2 = stopPreviousServer({
      root: self,
      port: 8787,
      killPid: (p) => { killedSelf.push(p); throw new Error('ESRCH'); },
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.equal(stopped2, false);
    assert.deepEqual(killedSelf, []);

    // kill が失敗しても落ちない
    const dead = makeTempRepo({ pid: 888888 });
    try {
      const stopped3 = stopPreviousServer({
        root: dead,
        port: 8787,
        killPid: () => { throw new Error('ESRCH'); },
        stopPortOwner: () => { throw new Error('unavailable'); },
        log: () => {},
      });
      assert.equal(stopped3, false);
      assert.equal(existsSync(path.join(dead, 'logs', '.server.pid')), false);
    } finally {
      rmSync(dead, { recursive: true, force: true });
    }
  } finally {
    rmSync(other, { recursive: true, force: true });
    rmSync(self, { recursive: true, force: true });
  }
});
