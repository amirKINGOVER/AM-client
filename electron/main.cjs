const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

let mainWindow = null;
let serverProc = null;
let backendBootError = null;

function getBackendBaseUrl() {
  return globalThis.__amServerUrl || 'http://127.0.0.1:3000';
}

function getLoadingSplashHtml(errorMessage) {
  const escapedErr = errorMessage
    ? String(errorMessage).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    : '';
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html>
<head><meta charset="utf-8"><title>AM CLIENT 2.0</title></head>
<body style="margin:0;background:#080A0F;color:#F1F5F9;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">
  <div style="text-align:center;max-width:460px;padding:24px;">
    <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#fff;">AM CLIENT 2.0</div>
    ${
      escapedErr
        ? `<p style="margin-top:12px;font-size:13px;color:#FDA4AF;line-height:1.5;">Startup error: ${escapedErr}</p>`
        : `<p style="margin-top:10px;font-size:13px;color:#94A3B8;">Starting launcher services...</p>`
    }
  </div>
</body>
</html>`)}`;
}

async function startBackendServer() {
  const appRoot = path.resolve(__dirname, '..');
  process.env.AM_APP_ROOT = appRoot;
  process.env.AM_DATA_DIR = path.join(app.getPath('userData'), 'am_client_data');
  process.env.AM_IS_PACKAGED = app.isPackaged ? '1' : '0';
  process.env.AM_EXEC_PATH = process.execPath;
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    process.env.AM_PORTABLE_EXE = process.env.PORTABLE_EXECUTABLE_FILE;
  }

  globalThis.__amRequestAppRestartQuit = () => {
    setTimeout(() => {
      if (serverProc) {
        serverProc.kill();
        serverProc = null;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.destroy();
      }
      try {
        app.releaseSingleInstanceLock();
      } catch {
        // ignore lock release error
      }
      app.exit(0);
    }, 250);
  };

  try {
    if (app.isPackaged) {
      process.env.NODE_ENV = 'production';
      const serverBundle = path.join(appRoot, 'dist-server', 'server.mjs');
      await import(pathToFileURL(serverBundle).href);
    } else {
      const tsxBin = path.join(
        appRoot,
        'node_modules',
        '.bin',
        process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
      );
      const serverEntry = path.join(appRoot, 'server.ts');
      serverProc = spawn(tsxBin, [serverEntry], {
        cwd: appRoot,
        env: { ...process.env, ELECTRON_RUN: '1' },
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });
    }
  } catch (err) {
    backendBootError = err instanceof Error ? err.message : String(err);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(getLoadingSplashHtml(backendBootError));
    }
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: true,
    backgroundColor: '#080A0F',
    title: 'AM CLIENT 2.0',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(getLoadingSplashHtml(backendBootError));
  mainWindow.focus();

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://login.live.com/oauth20_authorize.srf')) {
      const authWin = new BrowserWindow({
        width: 520,
        height: 700,
        parent: mainWindow,
        modal: true,
        backgroundColor: '#080A0F',
        title: 'Sign in with Microsoft — AM CLIENT',
        icon: path.join(__dirname, 'icon.png'),
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
        },
      });

      let handled = false;
      const handleDesktopRedirect = async (targetUrl) => {
        if (handled) return;
        if (!targetUrl.startsWith('https://login.live.com/oauth20_desktop.srf')) {
          return;
        }
        handled = true;
        const baseUrl = getBackendBaseUrl();
        try {
          const parsed = new URL(targetUrl);
          const code = parsed.searchParams.get('code');
          const errMsg =
            parsed.searchParams.get('error_description') ||
            parsed.searchParams.get('error');
          if (code) {
            await fetch(`${baseUrl}/api/auth/microsoft/code`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code }),
            }).catch(() => {});
          } else if (errMsg) {
            await fetch(`${baseUrl}/api/auth/microsoft/event`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ok: false, error: errMsg }),
            }).catch(() => {});
          }
        } catch {
          // ignore malformed redirect
        } finally {
          if (!authWin.isDestroyed()) authWin.close();
        }
      };

      authWin.webContents.on('will-redirect', (_event, navUrl) => {
        handleDesktopRedirect(navUrl);
      });
      authWin.webContents.on('did-navigate', (_event, navUrl) => {
        handleDesktopRedirect(navUrl);
      });
      authWin.webContents.on('did-redirect-navigation', (_event, navUrl) => {
        handleDesktopRedirect(navUrl);
      });
      authWin.loadURL(url);
      return { action: 'deny' };
    }

    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(url);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  let attempts = 0;
  const tryLoad = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (backendBootError) {
      mainWindow.loadURL(getLoadingSplashHtml(backendBootError));
      return;
    }
    const baseUrl = getBackendBaseUrl();
    fetch(`${baseUrl}/api/state`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(baseUrl);
        }
      })
      .catch((err) => {
        attempts += 1;
        if (attempts >= 60) {
          const msg = err instanceof Error ? err.message : 'Backend timeout';
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(getLoadingSplashHtml(msg));
          }
          return;
        }
        setTimeout(tryLoad, 250);
      });
  };
  tryLoad();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    void startBackendServer();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (serverProc) {
      serverProc.kill();
      serverProc = null;
    }
    if (process.platform !== 'darwin') app.quit();
  });
}
