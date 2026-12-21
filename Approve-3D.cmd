@echo off
cd /d "%~dp0"
echo Approving every 3D model waiting in Studio review...
call npm run catalog:discover -- --approve
echo.
pause
