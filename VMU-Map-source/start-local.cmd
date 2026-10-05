@echo off
cd /d "%~dp0"
if not exist node_modules\leaflet\dist\leaflet.js call npm.cmd install
call npm.cmd run build
if errorlevel 1 (
  pause
  exit /b 1
)
echo Mo trinh duyet tai http://127.0.0.1:5173
call npm.cmd run dev
