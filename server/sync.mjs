// 起動時の自動同期:
// 1) 前に動いている版があれば自動で止める（二重起動を防ぐ）
// 2) .git があれば本流 origin/main へ強制的に揃える（追跡外の個人データは消さない）
// 3) 部品（node_modules）が足りないか更新されていれば入れ直す
// 外部依存を持たない（npm install より前に動くため Node 標準機能だけを使う）。
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCK_NAME = 'package-lock.json';
const SYNC_MARK = '.lock-sync';
export const PID_FILE_REL = path.join('logs', '.server.pid');

function defaultRun(cmd, args, opts = {}) {
  if (process.platform === 'win32' && cmd === 'npm') {
    execFileSync('cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`], { stdio: 'inherit', ...opts });
    return;
  }
  execFileSync(cmd, args, { stdio: 'inherit', ...opts });
}

function defaultStopPortOwner(port) {
  const safePort = Number(port);
  if (!Number.isInteger(safePort) || safePort <= 0 || safePort > 65535) return false;
  if (process.platform === 'win32') {
    const ps = `Get-NetTCPConnection -LocalPort ${safePort} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -ne ${process.pid} } | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue; Write-Output $_ }`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 8000,
    });
    return out.trim().length > 0;
  }
  return false;
}

/** 前に動いていた受付役（PID ファイル・対象ポート）を止める。 */
export function stopPreviousServer({
  root,
  port = 8787,
  killPid = (pid) => process.kill(pid, 'SIGTERM'),
  stopPortOwner = defaultStopPortOwner,
  log = console.log,
} = {}) {
  let stopped = false;
  const pidFile = path.join(root, PID_FILE_REL);
  if (existsSync(pidFile)) {
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
      try {
        killPid(pid);
        stopped = true;
      } catch {
        // すでに終了している場合は無視
      }
    }
    rmSync(pidFile, { force: true });
  }
  try {
    if (stopPortOwner(port)) stopped = true;
  } catch {
    // 確認できない環境ではスキップ
  }
  if (stopped) log('前に動いていた版を終了しました');
  return stopped;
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

/** 前の版の停止・origin/main への強制同期・部品の準備を行う。 */
export function syncWorkspace({
  root,
  port = Number(process.env.PORT || 8787),
  run = defaultRun,
  killPid,
  stopPortOwner,
  log = console.log,
} = {}) {
  let pulled = false;
  let installed = false;

  const stopped = stopPreviousServer({
    root,
    port,
    ...(killPid ? { killPid } : {}),
    ...(stopPortOwner ? { stopPortOwner } : {}),
    log,
  });

  if (existsSync(path.join(root, '.git'))) {
    log('最新版を確認しています...');
    try {
      run('git', ['fetch', 'origin', 'main'], { cwd: root, timeout: 15000 });
      // 追跡外の個人データ（media/・config/*.json・logs/ 等）は消さず、本体だけ origin/main へ揃える
      run('git', ['checkout', '-f', '-B', 'main', 'origin/main'], { cwd: root, timeout: 15000 });
      run('git', ['reset', '--hard', 'origin/main'], { cwd: root, timeout: 15000 });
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
        return { ok: false, pulled, installed: false, stopped };
      }
    }
  }

  return { ok: true, pulled, installed, stopped };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const res = syncWorkspace({ root });
  if (!res.ok) process.exit(1);
}
