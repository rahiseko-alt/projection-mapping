import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  syncWorkspace,
  needsInstall,
  stopPreviousServer,
  readPidFile,
  readGeneration,
  bumpGeneration,
  GEN_FILE_REL,
} from '../../server/sync.mjs';
import { runShowLoop } from '../../server/show.mjs';

function makeTempRepo({ git = false, lock = '{"v":1}', modules = false, syncMark = null, pid = null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ishi-sync-'));
  if (git) mkdirSync(path.join(dir, '.git'));
  if (lock !== null) writeFileSync(path.join(dir, 'package-lock.json'), lock);
  if (modules) mkdirSync(path.join(dir, 'node_modules'));
  if (modules && syncMark !== null) writeFileSync(path.join(dir, 'node_modules', '.lock-sync'), syncMark);
  if (pid !== null) {
    mkdirSync(path.join(dir, 'logs'), { recursive: true });
    writeFileSync(path.join(dir, 'logs', '.server.pid'), typeof pid === 'string' ? pid : String(pid));
  }
  return dir;
}

function makeFakeChild() {
  const child = new EventEmitter();
  child.kill = () => {
    queueMicrotask(() => child.emit('exit', 0));
  };
  return child;
}

function gitRun(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

test('.git があるとき明示 refspec で origin/main へ強制同期する（個人データは消す命令を呼ばない）', () => {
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
      ['git', ['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']],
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
    assert.deepEqual(calls, [['git', ['fetch', 'origin', '+refs/heads/main:refs/remotes/origin/main']]]);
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

test('readPidFile は JSON 形式と旧数値形式の両方に対応し、不正値は null を返す', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ishi-pid-'));
  try {
    const f = path.join(dir, '.server.pid');
    assert.equal(readPidFile(f), null);

    writeFileSync(f, JSON.stringify({ pid: 12345, port: 8787, script: 'server/index.mjs' }) + '\n');
    assert.deepEqual(readPidFile(f), { pid: 12345, script: 'server/index.mjs' });

    writeFileSync(f, '67890\n');
    assert.deepEqual(readPidFile(f), { pid: 67890, script: '' });

    writeFileSync(f, 'not-a-pid');
    assert.equal(readPidFile(f), null);

    writeFileSync(f, '{"pid": -1}');
    assert.equal(readPidFile(f), null);

    writeFileSync(f, '{broken json');
    assert.equal(readPidFile(f), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stopPreviousServer は世代トークンを更新し、検証済みの旧 PID を止めてポート解放も呼ぶ', () => {
  const other = makeTempRepo({ pid: JSON.stringify({ pid: 999999, port: 8787, script: 'server/index.mjs' }) });
  const self = makeTempRepo({ pid: process.pid });
  try {
    const killed = [];
    const ports = [];
    const logs = [];
    const stopped1 = stopPreviousServer({
      root: other,
      port: 8787,
      verifyPid: () => true,
      killPid: (p) => killed.push(p),
      isPidAlive: () => false,
      sleepMs: () => {},
      stopPortOwner: (port) => { ports.push(port); return true; },
      log: (m) => logs.push(m),
    });
    assert.equal(stopped1, true);
    assert.deepEqual(killed, [999999]);
    assert.deepEqual(ports, [8787]);
    assert.equal(existsSync(path.join(other, 'logs', '.server.pid')), false);
    assert.equal(existsSync(path.join(other, GEN_FILE_REL)), true);
    assert.ok(readGeneration(other).length > 0);
    assert.ok(logs.some((m) => m.includes('終了')));

    const prevGen = readGeneration(other);
    stopPreviousServer({
      root: other,
      port: 8787,
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.notEqual(readGeneration(other), prevGen);

    const killedSelf = [];
    const stopped2 = stopPreviousServer({
      root: self,
      port: 8787,
      verifyPid: () => true,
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
        verifyPid: () => true,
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

test('stopPreviousServer は verifyPid が false のとき PID を kill せず、ファイル削除とポート確認のみ行う', () => {
  const recycled = makeTempRepo({ pid: 555555 });
  try {
    const killed = [];
    const ports = [];
    const stopped = stopPreviousServer({
      root: recycled,
      port: 8787,
      verifyPid: () => false,
      killPid: (p) => killed.push(p),
      stopPortOwner: (port) => { ports.push(port); return false; },
      log: () => {},
    });
    assert.equal(stopped, false);
    assert.deepEqual(killed, []);
    assert.deepEqual(ports, [8787]);
    assert.equal(existsSync(path.join(recycled, 'logs', '.server.pid')), false);
  } finally {
    rmSync(recycled, { recursive: true, force: true });
  }
});

test('stopPreviousServer は終了待ちポーリングし、時間半分を超えて生存していたら forceKillPid を呼ぶ', () => {
  const dir = makeTempRepo({ pid: 444444 });
  try {
    const events = [];
    let checks = 0;
    const stopped = stopPreviousServer({
      root: dir,
      port: 8787,
      verifyPid: () => true,
      killPid: (p) => events.push(['SIGTERM', p]),
      forceKillPid: (p) => events.push(['SIGKILL', p]),
      isPidAlive: () => {
        checks += 1;
        return checks < 4;
      },
      sleepMs: (ms) => events.push(['sleep', ms]),
      waitTimeoutMs: 40,
      pollIntervalMs: 10,
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.equal(stopped, true);
    assert.deepEqual(events[0], ['SIGTERM', 444444]);
    assert.ok(events.some((e) => e[0] === 'sleep' && e[1] === 10));
    if (process.platform !== 'win32') {
      assert.ok(events.some((e) => e[0] === 'SIGKILL' && e[1] === 444444));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runShowLoop は世代が同じなら再起動し、稼働中または待機中に世代が変わったら終了する', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ishi-show-'));
  try {
    // 1. 世代が同じなら再起動する（abort で停止）
    const ac = new AbortController();
    let spawns = 0;
    const r1 = await runShowLoop({
      root: dir,
      restartDelayMs: 5,
      signal: ac.signal,
      log: () => {},
      spawnServer: () => {
        spawns += 1;
        const child = makeFakeChild();
        queueMicrotask(() => {
          if (spawns >= 2) ac.abort();
          child.emit('exit', 1);
        });
        return child;
      },
      sleep: async () => {},
    });
    assert.deepEqual(r1, { runs: 2, reason: 'aborted' });

    // 2. サーバー稼働中に別起動で世代が更新されたら再起動しない
    const r2 = await runShowLoop({
      root: dir,
      restartDelayMs: 5,
      log: () => {},
      spawnServer: () => {
        const child = makeFakeChild();
        queueMicrotask(() => {
          bumpGeneration(dir);
          child.emit('exit', 0);
        });
        return child;
      },
      sleep: async () => {},
    });
    assert.deepEqual(r2, { runs: 1, reason: 'superseded' });

    // 3. 10秒待機中に別起動で世代が更新されたら再起動しない
    const r3 = await runShowLoop({
      root: dir,
      restartDelayMs: 5,
      log: () => {},
      spawnServer: () => {
        const child = makeFakeChild();
        queueMicrotask(() => child.emit('exit', 1));
        return child;
      },
      sleep: async () => {
        bumpGeneration(dir);
      },
    });
    assert.deepEqual(r3, { runs: 1, reason: 'superseded' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('実 git 統合テスト: single-branch/別ブランチ/force-push/ファイル削除でも本体は最新に揃い個人データは残る', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'ishi-git-e2e-'));
  const remoteDir = path.join(base, 'remote.git');
  const seedDir = path.join(base, 'seed');
  const localDir = path.join(base, 'local');
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test User',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test User',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  const g = (cwd, args) => execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

  try {
    mkdirSync(remoteDir, { recursive: true });
    g(remoteDir, ['init', '--bare', '-b', 'main']);

    g(base, ['clone', remoteDir, seedDir]);
    mkdirSync(path.join(seedDir, 'config', 'forms'), { recursive: true });
    mkdirSync(path.join(seedDir, 'media'), { recursive: true });
    writeFileSync(path.join(seedDir, '.gitignore'), [
      'node_modules/',
      'logs/',
      'media/*',
      '!media/README.md',
      'config/layout.json',
      'config/show.json',
      'config/learned.json',
      'config/presets.json',
      'docs/agent/改善記録/',
      'config/forms/*.json',
      '!config/forms/aurora.json',
      '!config/forms/ripple.json',
      '',
    ].join('\n'));
    writeFileSync(path.join(seedDir, 'app.txt'), 'v1\n');
    writeFileSync(path.join(seedDir, 'delete-me.txt'), 'obsolete\n');
    writeFileSync(path.join(seedDir, 'config', 'forms', 'aurora.json'), '{"id":"aurora"}\n');
    writeFileSync(path.join(seedDir, 'media', 'README.md'), '# media\n');
    writeFileSync(path.join(seedDir, 'package-lock.json'), '{"lockfileVersion":3}\n');
    g(seedDir, ['checkout', '-B', 'main']);
    g(seedDir, ['add', '.']);
    g(seedDir, ['commit', '-m', 'initial v1']);
    g(seedDir, ['push', '-u', 'origin', 'main']);

    // ローカルを --single-branch で clone し、別ブランチに切り替え、追跡ファイルを汚す
    g(base, ['clone', '--single-branch', '--branch', 'main', remoteDir, localDir]);
    g(localDir, ['checkout', '-b', 'old-branch']);
    writeFileSync(path.join(localDir, 'app.txt'), 'dirty local edit\n');

    // 追跡外の個人データ 8 点を作成
    const personalFiles = [
      ['media/illust/my-cat.png', 'png-data'],
      ['config/layout.json', '{"surfaces":3}'],
      ['config/show.json', '{"phone":true}'],
      ['config/learned.json', '{"byForm":[]}'],
      ['config/presets.json', '{"flow":{}}'],
      ['config/forms/my-custom.json', '{"id":"my-custom"}'],
      ['logs/2026-12-27.jsonl', '{"event":"hi"}\n'],
      ['docs/agent/改善記録/2026-12-27.md', '# note\n'],
    ];
    for (const [rel, content] of personalFiles) {
      const full = path.join(localDir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content);
    }

    // npm install をスキップするための .lock-sync
    mkdirSync(path.join(localDir, 'node_modules'), { recursive: true });
    writeFileSync(path.join(localDir, 'node_modules', '.lock-sync'), '{"lockfileVersion":3}\n');

    // リモート main をファイル削除＋amend force-push で大幅更新
    writeFileSync(path.join(seedDir, 'app.txt'), 'v2-force-pushed\n');
    rmSync(path.join(seedDir, 'delete-me.txt'));
    g(seedDir, ['add', '-A']);
    g(seedDir, ['commit', '--amend', '-m', 'rewritten v2']);
    g(seedDir, ['push', '--force', 'origin', 'main']);
    const remoteHead = g(remoteDir, ['rev-parse', 'refs/heads/main']);

    // 実際の syncWorkspace を実行
    const res = syncWorkspace({
      root: localDir,
      stopPortOwner: () => false,
      log: () => {},
    });
    assert.deepEqual(res, { ok: true, pulled: true, installed: false, stopped: false });
    assert.equal(g(localDir, ['rev-parse', '--abbrev-ref', 'HEAD']), 'main');
    assert.equal(g(localDir, ['rev-parse', 'HEAD']), remoteHead);
    assert.equal(readFileSync(path.join(localDir, 'app.txt'), 'utf8'), 'v2-force-pushed\n');
    assert.equal(existsSync(path.join(localDir, 'delete-me.txt')), false);

    // 個人データが 8 点とも内容そのまま残っていること
    for (const [rel, content] of personalFiles) {
      assert.equal(readFileSync(path.join(localDir, rel), 'utf8'), content, `${rel} should be preserved`);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
