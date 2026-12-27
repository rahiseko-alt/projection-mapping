@echo off
chcp 65001 > nul
cd /d "%~dp0"
echo 展示用に起動します。この画面は閉じないでください（閉じると止まります）。
where node > nul 2>&1
if errorlevel 1 (
  echo Node.js が入っていません。https://nodejs.org/ja から LTS を入れてから、もう一度開いてください。
  pause
  exit /b 1
)
node server/sync.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
set ISHI_SHOW=1
:loop
call npm start
echo 止まったので、10秒後に起動し直します（やめるときはこの画面を閉じる）。
timeout /t 10 > nul
goto loop
