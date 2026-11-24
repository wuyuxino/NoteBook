@echo off
setlocal
echo Stopping LocalNote on port 5173 ...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173" ^| findstr "LISTENING"') do (
  taskkill /PID %%a /F >nul 2>nul
  echo killed PID %%a
)
echo Done.
timeout /t 2 >nul
