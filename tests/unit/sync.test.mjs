import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { syncWorkspace, needsInstall } from '../../server/sync.mjs';

function makeTempRepo({ git = false, lock = '{"v":1}', modules = false, syncMark = null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ishi-sync-'));
  if (git) mkdirSync(path.join(dir, '.git'));
  if (lock !== null) writeFileSync(path.join(dir, 'package-lock.json'), lock);
  if (modules) mkdirSync(path.join(dir, 'node_modules'));
  if (modules && syncMark !== null) writeFileSync(path.join(dir, 'node_modules', '.lock-sync'), syncMark);
  return dir;
}

test('.git があるときだけ git pull --ff-only を呼ぶ', () => {
  const withGit = makeTempRepo({ git: true, modules: true, syncMark: '{"v":1}' });
  const withoutGit = makeTempRepo({ git: false, modules: true, syncMark: '{"v":1}' });
  try {
    const calls1 = [];
    const r1 = syncWorkspace({ root: withGit, run: (cmd, args) => calls1.push([cmd, args]), log: () => {} });
    assert.deepEqual(r1, { ok: true, pulled: true, installed: false });
    assert.deepEqual(calls1, [['git', ['pull', '--ff-only']]]);

    const calls2 = [];
    const r2 = syncWorkspace({ root: withoutGit, run: (cmd, args) => calls2.push([cmd, args]), log: () => {} });
    assert.deepEqual(r2, { ok: true, pulled: false, installed: false });
    assert.deepEqual(calls2, []);
  } finally {
    rmSync(withGit, { recursive: true, force: true });
    rmSync(withoutGit, { recursive: true, force: true });
  }
});

test('git pull が失敗してもオフライン続行できる', () => {
  const dir = makeTempRepo({ git: true, modules: true, syncMark: '{"v":1}' });
  try {
    const logs = [];
    const r = syncWorkspace({
      root: dir,
      run: (cmd) => { if (cmd === 'git') throw new Error('offline'); },
      log: (m) => logs.push(m),
    });
    assert.deepEqual(r, { ok: true, pulled: false, installed: false });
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
      log: () => {},
    });
    assert.deepEqual(r, { ok: true, pulled: false, installed: true });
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
    const r = syncWorkspace({ root: dir, run: (cmd, args) => calls.push([cmd, args]), log: () => {} });
    assert.deepEqual(r, { ok: true, pulled: false, installed: true });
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
      log: () => {},
    });
    assert.deepEqual(rFresh, { ok: false, pulled: false, installed: false });

    const logs = [];
    const rExisting = syncWorkspace({
      root: existing,
      run: () => { throw new Error('network error'); },
      log: (m) => logs.push(m),
    });
    assert.deepEqual(rExisting, { ok: true, pulled: false, installed: false });
    assert.ok(logs.some((m) => m.includes('スキップ')));
  } finally {
    rmSync(fresh, { recursive: true, force: true });
    rmSync(existing, { recursive: true, force: true });
  }
});
