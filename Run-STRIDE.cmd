@echo off
setlocal
cd /d "%~dp0"
title STRIDE - Store and reconstruction worker
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.16 or newer first.
  pause
  exit /b 1
)
node scripts/run.mjs %*
if errorlevel 1 (
  echo STRIDE could not start. Check the message above.
  pause
  exit /b 1
)
endlocal
