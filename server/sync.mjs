// 起動時の自動同期:
// 1) 世代番号を進めて古い展示用ループの自動再起動を防ぎ、前に動いている版を安全に止める
// 2) .git があれば本流 origin/main へ強制的に揃える（追跡外の個人データは消さない）
// 3) 部品（node_modules）が足りないか更新されていれば入れ直す
// 外部依存を持たない（npm install より前に動くため Node 標準機能だけを使う）。
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCK_NAME = 'package-lock.json';
const SYNC_MARK = '.lock-sync';
const FETCH_REFSPEC = '+refs/heads/main:refs/remotes/origin/main';
export const PID_FILE_REL = path.join('logs', '.server.pid');
export const GEN_FILE_REL = path.join('logs', '.server.gen');

function defaultRun(cmd, args, opts = {}) {
  if (process.platform === 'win32' && cmd === 'npm') {
    execFileSync('cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`], { stdio: 'inherit', ...opts });
    return;
  }
  execFileSync(cmd, args, { stdio: 'inherit', ...opts });
}

/** 現在の起動世代トークンを読む。無ければ空文字。 */
export function readGeneration(root) {
  try {
    return readFileSync(path.join(root, GEN_FILE_REL), 'utf8').trim();
  } catch {
    return '';
  }
}

/** 新しい起動世代トークンを書いて返す（古い show.mjs のゾンビ再起動を防ぐ）。 */
export function bumpGeneration(root) {
  const genFile = path.join(root, GEN_FILE_REL);
  mkdirSync(path.dirname(genFile), { recursive: true });
  const token = `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  writeFileSync(genFile, `${token}\n`);
  return token;
}

/** PID ファイルを読む（新JSON形式・旧数値形式の両対応）。不正なら null。 */
export function readPidFile(pidFile) {
  if (!existsSync(pidFile)) return null;
  let raw;
  try {
    raw = readFileSync(pidFile, 'utf8').trim();
  } catch {
    return null;
  }
  if (!raw) return null;
  if (raw.startsWith('{')) {
    try {
      const obj = JSON.parse(raw);
      const pid = Number(obj?.pid);
      if (!Number.isInteger(pid) || pid <= 0) return null;
      return { pid, script: typeof obj?.script === 'string' ? obj.script : '' };
    } catch {
      return null;
    }
  }
  const pid = Number(raw);
  if (!Number.isInteger(pid) || pid <= 0) return null;
  return { pid, script: '' };
}

function isOurServerCommand(cmdLine) {
  return /node/i.test(cmdLine) && /index\.mjs/i.test(cmdLine);
}

function defaultVerifyPid(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    if (process.platform === 'linux') {
      const cmdLine = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
      return isOurServerCommand(cmdLine);
    }
    if (process.platform === 'win32') {
      const ps = `$p = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}' -ErrorAction SilentlyContinue; if ($p) { $p.Name + ' ' + $p.CommandLine }`;
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 5000,
      });
      return isOurServerCommand(out);
    }
    if (process.platform === 'darwin') {
      const out = execFileSync('ps', ['-p', String(pid), '-o', 'command='], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 5000,
      });
      return isOurServerCommand(out);
    }
  } catch {
    return false;
  }
  return false;
}

function defaultIsPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
}

function defaultSleepMs(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function defaultStopPortOwner(port) {
  const safePort = Number(port);
  if (!Number.isInteger(safePort) || safePort <= 0 || safePort > 65535) return false;
  if (process.platform === 'win32') {
    const ps = `Get-NetTCPConnection -LocalPort ${safePort} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -ne ${process.pid} -and ((Get-Process -Id $_ -ErrorAction SilentlyContinue).ProcessName -ieq 'node') } | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue; Wait-Process -Id $_ -Timeout 5 -ErrorAction SilentlyContinue; Write-Output $_ }`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 12000,
    });
    return out.trim().length > 0;
  }
  return false;
}

/** 前に動いていた受付役（世代更新・PID検証＆終了待ち・対象ポート）を止める。 */
export function stopPreviousServer({
  root,
  port = 8787,
  killPid = (pid) => process.kill(pid, 'SIGTERM'),
  forceKillPid = (pid) => process.kill(pid, 'SIGKILL'),
  verifyPid = defaultVerifyPid,
  isPidAlive = defaultIsPidAlive,
  sleepMs = defaultSleepMs,
  waitTimeoutMs = 5000,
  pollIntervalMs = 100,
  stopPortOwner = defaultStopPortOwner,
  log = console.log,
} = {}) {
  try {
    bumpGeneration(root);
  } catch {
    // 読み取り専用環境では世代ファイルの更新をスキップ
  }

  let stopped = false;
  const pidFile = path.join(root, PID_FILE_REL);
  if (existsSync(pidFile)) {
    const info = readPidFile(pidFile);
    if (info && info.pid !== process.pid) {
      let isTarget = false;
      try {
        isTarget = Boolean(verifyPid(info.pid));
      } catch {
        isTarget = false;
      }
      if (isTarget) {
        let signaled = false;
        try {
          killPid(info.pid);
          signaled = true;
          stopped = true;
        } catch {
          // すでに終了している場合は無視
        }
        if (signaled) {
          let waited = 0;
          let forceSent = false;
          const forceAfter = Math.floor(waitTimeoutMs / 2);
          while (waited < waitTimeoutMs) {
            let alive = false;
            try {
              alive = Boolean(isPidAlive(info.pid));
            } catch {
              alive = false;
            }
            if (!alive) break;
            if (!forceSent && process.platform !== 'win32' && waited >= forceAfter) {
              forceSent = true;
              try {
                forceKillPid(info.pid);
              } catch {
                // すでに終了している場合は無視
              }
            }
            sleepMs(pollIntervalMs);
            waited += pollIntervalMs;
          }
        }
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
  forceKillPid,
  verifyPid,
  isPidAlive,
  sleepMs,
  waitTimeoutMs,
  pollIntervalMs,
  stopPortOwner,
  log = console.log,
} = {}) {
  let pulled = false;
  let installed = false;

  const stopped = stopPreviousServer({
    root,
    port,
    ...(killPid ? { killPid } : {}),
    ...(forceKillPid ? { forceKillPid } : {}),
    ...(verifyPid ? { verifyPid } : {}),
    ...(isPidAlive ? { isPidAlive } : {}),
    ...(sleepMs ? { sleepMs } : {}),
    ...(waitTimeoutMs !== undefined ? { waitTimeoutMs } : {}),
    ...(pollIntervalMs !== undefined ? { pollIntervalMs } : {}),
    ...(stopPortOwner ? { stopPortOwner } : {}),
    log,
  });

  if (existsSync(path.join(root, '.git'))) {
    log('最新版を確認しています...');
    try {
      run('git', ['fetch', 'origin', FETCH_REFSPEC], { cwd: root, timeout: 15000 });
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

