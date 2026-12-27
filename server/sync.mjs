// 起動時の自動同期: .git があれば最新版を取り込み、部品が足りないか更新されていれば入れ直す。
// 外部依存を持たない（npm install より前に動くため Node 標準機能だけを使う）。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCK_NAME = 'package-lock.json';
const SYNC_MARK = '.lock-sync';

function defaultRun(cmd, args, opts = {}) {
  const isWinNpm = process.platform === 'win32' && cmd === 'npm';
  execFileSync(isWinNpm ? 'npm.cmd' : cmd, args, {
    stdio: 'inherit',
    shell: isWinNpm,
    ...opts,
  });
}

/** 部品（node_modules）の新規導入または入れ直しが必要かどうか。 */
export function needsInstall(root) {
  const modulesDir = path.join(root, 'node_modules');
  if (!existsSync(modulesDir)) return true;
  const lockFile = path.join(root, LOCK_NAME);
  if (!existsSync(lockFile)) return false;
  const markFile = path.join(modulesDir, SYNC_MARK);
  if (!existsSync(markFile)) return true;
  return !readFileSync(lockFile).equals(readFileSync(markFile));
}

function saveSyncMark(root) {
  const modulesDir = path.join(root, 'node_modules');
  const lockFile = path.join(root, LOCK_NAME);
  if (existsSync(modulesDir) && existsSync(lockFile)) {
    writeFileSync(path.join(modulesDir, SYNC_MARK), readFileSync(lockFile));
  }
}

/** 最新版の取得と部品の準備を行う。 */
export function syncWorkspace({ root, run = defaultRun, log = console.log } = {}) {
  let pulled = false;
  let installed = false;

  if (existsSync(path.join(root, '.git'))) {
    log('最新版を確認しています...');
    try {
      run('git', ['pull', '--ff-only'], { cwd: root, timeout: 15000 });
      pulled = true;
    } catch {
      log('最新の確認をスキップしました（手元の内容でそのまま起動します）');
    }
  }

  if (needsInstall(root)) {
    const hadModules = existsSync(path.join(root, 'node_modules'));
    log('部品を準備しています（1〜2分かかることがあります）...');
    try {
      run('npm', ['install'], { cwd: root });
      saveSyncMark(root);
      installed = true;
    } catch {
      if (hadModules) {
        log('部品の更新をスキップしました（手元の部品でそのまま起動します）');
      } else {
        log('部品の準備に失敗しました。ネットにつながっているか確かめてください。');
        return { ok: false, pulled, installed: false };
      }
    }
  }

  return { ok: true, pulled, installed };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const res = syncWorkspace({ root });
  if (!res.ok) process.exit(1);
}
