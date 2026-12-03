@echo off
chcp 65001 >nul
cd /d "%~dp0"
set AR_ONLINE=1
node server.js
pause
