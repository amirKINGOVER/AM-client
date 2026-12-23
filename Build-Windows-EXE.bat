@echo off
setlocal
title Build AM CLIENT 2.0 (Rust / Tauri v2)

echo ==================================================
echo   AM CLIENT 2.0 - Rust (Tauri v2) Windows Builder
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20+ is required. Install from https://nodejs.org
  pause
  exit /b 1
)

where cargo >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Rust (cargo) is required to build the native Tauri v2 app.
  echo Install Rust from https://rustup.rs and restart this terminal.
  pause
  exit /b 1
)

where bun >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Bun is required to compile the standalone backend sidecar.
  echo Install Bun with: powershell -c "irm bun.sh/install.ps1 | iex"
  pause
  exit /b 1
)

echo [1/5] Closing any running instance and cleaning old Electron output...
taskkill /f /im "AM CLIENT 2.0.exe" >nul 2>nul
taskkill /f /im "am-backend.exe" >nul 2>nul
if exist dist-electron (
  powershell -NoProfile -Command "Remove-Item -Path 'dist-electron' -Recurse -Force -ErrorAction SilentlyContinue"
)

echo [2/5] Installing project dependencies...
call npm install --no-package-lock --legacy-peer-deps
if errorlevel 1 goto :build_error

echo [3/5] Building frontend UI (dist/)...
call npm run build
if errorlevel 1 goto :build_error

echo [4/5] Compiling standalone backend sidecar for Windows x64...
if not exist src-tauri\binaries mkdir src-tauri\binaries
call bun build --compile --external vite --target=bun-windows-x64 server.ts --outfile src-tauri\binaries\am-backend-x86_64-pc-windows-msvc.exe
if errorlevel 1 goto :build_error

echo [5/5] Building native Rust / Tauri v2 Windows installers...
call npx --yes @tauri-apps/cli@^2 build --bundles nsis,msi
if errorlevel 1 goto :build_error

echo.
echo ==================================================
echo   Rust Tauri v2 Build Complete!
echo   Check:
echo   - src-tauri\target\release\bundle\nsis\*.exe
echo   - src-tauri\target\release\bundle\msi\*.msi
echo ==================================================
pause
exit /b 0

:build_error
echo.
echo [FAILED] Build stopped due to an error above.
pause
exit /b 1
