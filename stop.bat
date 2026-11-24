@echo off
setlocal
if not defined PORT set PORT=5173
echo Stopping LocalNote on port %PORT% ...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%PORT% " ^| findstr "LISTENING"') do (
  taskkill /PID %%a /F >nul 2>nul
  echo killed PID %%a
)
echo Done.
timeout /t 2 >nul
