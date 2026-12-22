@echo off
setlocal
cd /d "%~dp0"
title STRIDE - GPU 3D shape model setup
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.16 or newer first.
  pause
  exit /b 1
)
node scripts/setup-gpu.mjs %*
echo.
pause
endlocal
