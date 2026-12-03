@echo off
chcp 65001 >nul
cd /d "%~dp0"
set AR_LAN=1
node server.js
pause
