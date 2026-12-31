@echo off
setlocal
cd /d "%~dp0"

echo [1/3] Pulling latest code...
git pull
if errorlevel 1 goto :fail

echo.
echo [2/3] Installing dependencies...
call npm install
if errorlevel 1 goto :fail

echo.
echo [3/3] Building...
call npm run build
if errorlevel 1 goto :fail

echo.
echo Done. Load the plugin from the dist folder in Pixcall.
pause
exit /b 0

:fail
echo.
echo Failed. See the error above.
pause
exit /b 1
