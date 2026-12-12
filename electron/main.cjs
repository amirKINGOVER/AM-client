const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

let mainWindow = null;
let serverProc = null;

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
      app.exit(0);
    }, 250);
  };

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
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#080A0F',
    title: 'AM CLIENT 2.0',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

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
        try {
          const parsed = new URL(targetUrl);
          const code = parsed.searchParams.get('code');
          const errMsg =
            parsed.searchParams.get('error_description') ||
            parsed.searchParams.get('error');
          if (code) {
            await fetch('http://localhost:3000/api/auth/microsoft/code', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code }),
            }).catch(() => {});
          } else if (errMsg) {
            await fetch('http://localhost:3000/api/auth/microsoft/event', {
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

  const tryLoad = () => {
    fetch('http://localhost:3000/api/state')
      .then(() => mainWindow && mainWindow.loadURL('http://localhost:3000'))
      .catch(() => setTimeout(tryLoad, 350));
  };
  tryLoad();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  await startBackendServer();
  createWindow();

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
