// 展示用の起動見張り役: 予期せず止まったら 10 秒後に起動し直す。
// ただし新しい起動（sync.mjs が世代番号を更新したとき）に切り替わったら、自分は静かに終了する。
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGeneration, bumpGeneration } from './sync.mjs';

function defaultSpawnServer(root) {
  return spawn(process.execPath, [path.join(root, 'server/index.mjs')], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ISHI_SHOW: '1' },
  });
}

function defaultSleep(ms, signal) {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function waitForExit(child, signal) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(code);
    };
    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // すでに終了している場合は無視
      }
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    child.once('exit', (code) => finish(code));
    child.once('error', () => finish(1));
  });
}

/** 展示用受付役の見張りループを実行する。 */
export async function runShowLoop({
  root,
  restartDelayMs = 10000,
  spawnServer = defaultSpawnServer,
  sleep = defaultSleep,
  log = console.log,
  signal,
} = {}) {
  const myGen = readGeneration(root) || bumpGeneration(root);
  let runs = 0;

  while (!signal?.aborted) {
    if (readGeneration(root) !== myGen) {
      log('新しい版に切り替わったため、この展示用画面を終了します');
      return { runs, reason: 'superseded' };
    }

    runs += 1;
    const child = spawnServer(root);
    await waitForExit(child, signal);

    if (signal?.aborted) {
      return { runs, reason: 'aborted' };
    }
    if (readGeneration(root) !== myGen) {
      log('新しい版に切り替わったため、この展示用画面を終了します');
      return { runs, reason: 'superseded' };
    }

    log('止まったので、10秒後に起動し直します（やめるときはこの画面を閉じる）。');
    await sleep(restartDelayMs, signal);
  }

  return { runs, reason: 'aborted' };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const ac = new AbortController();
  const stop = () => ac.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await runShowLoop({ root, signal: ac.signal });
}
