@echo off
setlocal
title Build AM CLIENT 2.0 Windows EXE

echo ==================================================
echo   AM CLIENT 2.0 - Windows .EXE Builder
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20+ is required. Install from https://nodejs.org
  pause
  exit /b 1
)

echo [1/6] Closing any running instance and clearing old cache...
taskkill /f /im "AM CLIENT 2.0.exe" >nul 2>nul
if exist dist-electron (
  powershell -NoProfile -Command "Remove-Item -Path 'dist-electron' -Recurse -Force -ErrorAction SilentlyContinue"
)
if exist package-lock.json del /f /q package-lock.json
if exist node_modules (
  powershell -NoProfile -Command "Remove-Item -Path 'node_modules' -Recurse -Force -ErrorAction SilentlyContinue"
)
if exist node_modules (
  ren node_modules "node_modules_old_%RANDOM%" >nul 2>nul
)

echo [2/6] Installing project dependencies...
call npm install --no-package-lock --legacy-peer-deps
if errorlevel 1 goto :build_error

echo [3/6] Installing Electron and Electron Builder...
call npm install -D electron electron-builder --no-package-lock --legacy-peer-deps
if errorlevel 1 goto :build_error

echo [4/6] Running binary setup scripts for esbuild and electron...
if exist node_modules\esbuild\install.js call node node_modules\esbuild\install.js
if exist node_modules\electron\install.js (
  if not exist node_modules\electron\dist\electron.exe call node node_modules\electron\install.js
)

echo [5/6] Building production client UI and backend server...
call npm run build
if errorlevel 1 (
  echo [WARN] Native Vite/Rolldown binding failed, installing WASM fallback...
  call npm install -D @rolldown/binding-wasm32-wasi --force --no-package-lock --legacy-peer-deps
  if errorlevel 1 goto :build_error
  call npm run build
  if errorlevel 1 goto :build_error
)

if not exist dist-server mkdir dist-server
call npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist-server/server.mjs
if errorlevel 1 goto :build_error

echo [6/6] Packaging Windows .EXE installer into dist-electron\...
call npx electron-builder --win --config electron-builder.json
if errorlevel 1 goto :build_error

echo.
echo ==================================================
echo   Build complete! Check the dist-electron\ folder:
echo   - AM-CLIENT-2.0-Setup-2.0.1.exe / Portable-2.0.1.exe
echo ==================================================
pause
exit /b 0

:build_error
echo.
echo [FAILED] Build stopped due to an error above.
pause
exit /b 1
