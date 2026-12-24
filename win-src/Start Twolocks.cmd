@echo off
title Twolocks practice (local)
cd /d "%~dp0"
"runtime\node.exe" "app\launcher.mjs"
echo.
echo Twolocks has stopped. You can close this window.
pause >nul
