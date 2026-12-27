@echo off
chcp 65001 > nul
cd /d "%~dp0"
echo 意思を持つ光 を起動します。この画面は閉じないでください（閉じると止まります）。
where node > nul 2>&1
if errorlevel 1 (
  echo Node.js が入っていません。https://nodejs.org/ja から LTS を入れてから、もう一度開いてください。
  pause
  exit /b 1
)
(
  node server/sync.mjs || (pause & exit /b 1)
  set "ISHI_OPEN=1"
  node server/index.mjs
  pause
  exit /b
)
