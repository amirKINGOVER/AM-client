import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { getGitHubRepoInfo } from './apis.ts';
import type { ClientSelfUpdateStatus } from '../src/types/client.ts';

const TRUSTED_REPO_PREFIX = '/amirKINGOVER/AM-client/releases/download/';

function getCurrentAppVersion(): string {
  try {
    const appRoot = process.env.AM_APP_ROOT || process.cwd();
    const pkgPath = path.join(appRoot, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        version?: string;
      };
      if (pkg.version) return String(pkg.version).trim();
    }
  } catch {
    // ignore read error
  }
  return '2.1.0';
}

function parseSemver(tagOrVersion: string | null | undefined): [number, number, number] | null {
  if (!tagOrVersion) return null;
  const cleaned = tagOrVersion.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.');
  if (parts.length < 2) return null;
  const major = Number.parseInt(parts[0] || '0', 10);
  const minor = Number.parseInt(parts[1] || '0', 10);
  const patch = Number.parseInt(parts[2] || '0', 10);
  if (Number.isNaN(major) || Number.isNaN(minor) || Number.isNaN(patch)) {
    return null;
  }
  return [major, minor, patch];
}

function isNewerVersion(candidate: string | null | undefined, current: string): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function detectUpdaterMode(): {
  supported: boolean;
  mode: 'portable' | 'setup' | 'unsupported';
  portableTarget: string | null;
  execPath: string | null;
  installDir: string | null;
} {
  const isWin = process.platform === 'win32';
  const isPackaged = process.env.AM_IS_PACKAGED === '1';
  const portableExe = (process.env.AM_PORTABLE_EXE || process.env.PORTABLE_EXECUTABLE_FILE || '').trim();
  const execPath = (process.env.AM_EXEC_PATH || '').trim() || (isPackaged ? process.execPath : '');

  if (!isWin || !isPackaged || !execPath) {
    return {
      supported: false,
      mode: 'unsupported',
      portableTarget: null,
      execPath: execPath || null,
      installDir: null,
    };
  }

  if (portableExe) {
    return {
      supported: true,
      mode: 'portable',
      portableTarget: path.resolve(portableExe),
      execPath: path.resolve(execPath),
      installDir: path.dirname(path.resolve(portableExe)),
    };
  }

  const resolvedExec = path.resolve(execPath);
  return {
    supported: true,
    mode: 'setup',
    portableTarget: null,
    execPath: resolvedExec,
    installDir: path.dirname(resolvedExec),
  };
}

function isTrustedGitHubDownloadUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    if (u.hostname === 'github.com') {
      return u.pathname.startsWith(TRUSTED_REPO_PREFIX);
    }
    return false;
  } catch {
    return false;
  }
}

function isTrustedRedirectFinalUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    return (
      u.hostname === 'github.com' ||
      u.hostname.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

const initialMode = detectUpdaterMode();

let updateStatus: ClientSelfUpdateStatus = {
  supported: initialMode.supported,
  mode: initialMode.mode,
  state: 'idle',
  currentVersion: getCurrentAppVersion(),
  targetVersion: null,
  assetName: null,
  downloadedBytes: 0,
  totalBytes: 0,
  percent: 0,
  error: null,
  message: null,
};

let downloadedFilePath: string | null = null;
let activeAbortController: AbortController | null = null;
let activeDownloadPromise: Promise<ClientSelfUpdateStatus> | null = null;

function refreshRuntimeCapabilities(): ReturnType<typeof detectUpdaterMode> {
  const modeInfo = detectUpdaterMode();
  updateStatus.supported = modeInfo.supported;
  updateStatus.mode = modeInfo.mode;
  updateStatus.currentVersion = getCurrentAppVersion();
  return modeInfo;
}

export function getSelfUpdateStatus(): ClientSelfUpdateStatus {
  refreshRuntimeCapabilities();
  return { ...updateStatus };
}

export function cancelSelfUpdate(): ClientSelfUpdateStatus {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  activeDownloadPromise = null;
  if (updateStatus.state === 'downloading' || updateStatus.state === 'checking') {
    updateStatus = {
      ...updateStatus,
      state: 'idle',
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      message: 'Update cancelled.',
      error: null,
    };
  }
  return getSelfUpdateStatus();
}

export async function startSelfUpdate(options?: {
  autoApply?: boolean;
}): Promise<ClientSelfUpdateStatus> {
  const modeInfo = refreshRuntimeCapabilities();
  const autoApply = options?.autoApply !== false;

  if (!modeInfo.supported) {
    updateStatus = {
      ...updateStatus,
      state: 'error',
      error:
        process.platform === 'linux'
          ? 'On Linux, download the latest .AppImage or .deb package directly from GitHub Releases or the AM CLIENT website.'
          : 'In-app automatic update runs inside the installed Windows desktop app. Download and launch AM CLIENT 2.0 on Windows to use one-click updates.',
    };
    return getSelfUpdateStatus();
  }

  if (updateStatus.state === 'ready' && downloadedFilePath && fs.existsSync(downloadedFilePath)) {
    if (autoApply) {
      return applySelfUpdate();
    }
    return getSelfUpdateStatus();
  }

  if (activeDownloadPromise) {
    return activeDownloadPromise;
  }

  activeDownloadPromise = (async () => {
    const abortCtrl = new AbortController();
    activeAbortController = abortCtrl;
    try {
      updateStatus = {
        ...updateStatus,
        state: 'checking',
        error: null,
        message: 'Checking GitHub Releases for latest version...',
      };

      const gh = await getGitHubRepoInfo(true);
      const currentVer = getCurrentAppVersion();
      updateStatus.currentVersion = currentVer;

      if (!gh.latestReleaseTag || !isNewerVersion(gh.latestReleaseTag, currentVer)) {
        updateStatus = {
          ...updateStatus,
          state: 'up_to_date',
          targetVersion: gh.latestReleaseTag || `v${currentVer}`,
          downloadedBytes: 0,
          totalBytes: 0,
          percent: 100,
          message: `You are already on the latest version (v${currentVer}).`,
          error: null,
        };
        return getSelfUpdateStatus();
      }

      const preferredAsset =
        modeInfo.mode === 'portable'
          ? gh.exeAssets.find((a) => a.name.toLowerCase().includes('portable')) ||
            gh.exeAssets[0]
          : gh.exeAssets.find((a) => a.name.toLowerCase().includes('setup')) ||
            gh.exeAssets[0];

      if (!preferredAsset || !isTrustedGitHubDownloadUrl(preferredAsset.downloadUrl)) {
        throw new Error('No verified Windows release asset found for this update.');
      }

      const safeFileName = path
        .basename(preferredAsset.name)
        .replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!safeFileName.toLowerCase().endsWith('.exe')) {
        throw new Error('Release asset is not a valid Windows executable.');
      }

      const updateDir = path.resolve(os.tmpdir(), 'am-client-updates');
      fs.mkdirSync(updateDir, { recursive: true });
      const targetExePath = path.resolve(updateDir, safeFileName);
      const partExePath = path.resolve(updateDir, `${safeFileName}.part`);
      if (
        !targetExePath.startsWith(updateDir + path.sep) ||
        !partExePath.startsWith(updateDir + path.sep)
      ) {
        throw new Error('Invalid update staging path.');
      }

      updateStatus = {
        ...updateStatus,
        state: 'downloading',
        targetVersion: gh.latestReleaseTag,
        assetName: safeFileName,
        downloadedBytes: 0,
        totalBytes: preferredAsset.size || 0,
        percent: 0,
        error: null,
        message: `Downloading ${gh.latestReleaseTag}...`,
      };

      // Reuse already verified file if exact size & PE header match
      if (fs.existsSync(targetExePath)) {
        const existingStat = fs.statSync(targetExePath);
        if (
          existingStat.size > 1024 * 1024 &&
          (!preferredAsset.size || existingStat.size === preferredAsset.size) &&
          hasPeMagicHeader(targetExePath)
        ) {
          downloadedFilePath = targetExePath;
          updateStatus = {
            ...updateStatus,
            state: 'ready',
            downloadedBytes: existingStat.size,
            totalBytes: existingStat.size,
            percent: 100,
            message: `Update ${gh.latestReleaseTag} ready to apply.`,
          };
          if (autoApply) {
            return await applySelfUpdate();
          }
          return getSelfUpdateStatus();
        }
      }

      const res = await fetch(preferredAsset.downloadUrl, {
        signal: abortCtrl.signal,
        headers: { 'User-Agent': 'AM-CLIENT-Updater/2.0' },
      });
      if (!res.ok || !res.body) {
        throw new Error(`Failed to download update (${res.status}).`);
      }
      if (res.url && !isTrustedRedirectFinalUrl(res.url)) {
        throw new Error('Blocked untrusted redirect host during update download.');
      }

      const headerLen = Number.parseInt(res.headers.get('content-length') || '0', 10);
      const expectedTotal =
        headerLen > 0 ? headerLen : preferredAsset.size > 0 ? preferredAsset.size : 0;

      updateStatus.totalBytes = expectedTotal;

      const writeStream = fs.createWriteStream(partExePath);
      const reader = res.body.getReader();
      let received = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            received += value.byteLength;
            await new Promise<void>((resolve, reject) => {
              writeStream.write(value, (err) => (err ? reject(err) : resolve()));
            });
            const pct =
              expectedTotal > 0
                ? Math.min(99, Math.round((received / expectedTotal) * 100))
                : 0;
            updateStatus.downloadedBytes = received;
            updateStatus.percent = pct;
          }
        }
        await new Promise<void>((resolve, reject) => {
          writeStream.end(() => resolve());
          writeStream.on('error', reject);
        });
      } catch (err) {
        writeStream.destroy();
        try {
          if (fs.existsSync(partExePath)) fs.unlinkSync(partExePath);
        } catch {
          // ignore cleanup error
        }
        throw err;
      }

      const finalStat = fs.statSync(partExePath);
      if (finalStat.size < 1024 * 1024 || !hasPeMagicHeader(partExePath)) {
        try {
          fs.unlinkSync(partExePath);
        } catch {
          // ignore
        }
        throw new Error('Downloaded update file failed integrity verification.');
      }

      if (fs.existsSync(targetExePath)) {
        fs.unlinkSync(targetExePath);
      }
      fs.renameSync(partExePath, targetExePath);
      downloadedFilePath = targetExePath;

      updateStatus = {
        ...updateStatus,
        state: 'ready',
        downloadedBytes: finalStat.size,
        totalBytes: expectedTotal || finalStat.size,
        percent: 100,
        error: null,
        message: `Update ${gh.latestReleaseTag} downloaded and ready.`,
      };

      if (autoApply) {
        return await applySelfUpdate();
      }
      return getSelfUpdateStatus();
    } catch (err) {
      if (abortCtrl.signal.aborted) {
        return getSelfUpdateStatus();
      }
      updateStatus = {
        ...updateStatus,
        state: 'error',
        error: err instanceof Error ? err.message : 'Failed to download update.',
      };
      return getSelfUpdateStatus();
    } finally {
      activeAbortController = null;
      activeDownloadPromise = null;
    }
  })();

  return activeDownloadPromise;
}

function hasPeMagicHeader(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(2);
    fs.readSync(fd, buf, 0, 2, 0);
    fs.closeSync(fd);
    return buf[0] === 0x4d && buf[1] === 0x5a; // 'MZ'
  } catch {
    return false;
  }
}

export async function applySelfUpdate(): Promise<ClientSelfUpdateStatus> {
  const modeInfo = refreshRuntimeCapabilities();
  if (!modeInfo.supported) {
    throw new Error('Self-update installation is only supported inside the Windows desktop app.');
  }
  const updateDir = path.resolve(os.tmpdir(), 'am-client-updates');
  if (
    !downloadedFilePath ||
    !downloadedFilePath.startsWith(updateDir + path.sep) ||
    !fs.existsSync(downloadedFilePath)
  ) {
    throw new Error('No downloaded update package ready to apply.');
  }

  updateStatus = {
    ...updateStatus,
    state: 'applying',
    error: null,
    message: `Installing ${updateStatus.targetVersion || 'update'} and restarting AM CLIENT...`,
  };

  const scriptPath = path.resolve(updateDir, 'am-client-updater.ps1');
  if (!scriptPath.startsWith(updateDir + path.sep)) {
    throw new Error('Invalid updater script path.');
  }

  const psScript = [
    'param(',
    '  [int]$ParentPid,',
    '  [string]$Mode,',
    '  [string]$DownloadedExe,',
    '  [string]$TargetExe,',
    '  [string]$InstallDir',
    ')',
    "$ErrorActionPreference = 'SilentlyContinue'",
    'if ($ParentPid -gt 0) {',
    '  for ($i = 0; $i -lt 40; $i++) {',
    '    $proc = Get-Process -Id $ParentPid -ErrorAction SilentlyContinue',
    '    if (-not $proc) { break }',
    '    Start-Sleep -Milliseconds 200',
    '  }',
    '}',
    '# Ensure all Electron child/renderer processes release locks before replacing binaries',
    "Get-Process -Name 'AM CLIENT 2.0' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue",
    'Start-Sleep -Milliseconds 700',
    'Unblock-File -LiteralPath $DownloadedExe -ErrorAction SilentlyContinue',
    "if ($Mode -eq 'portable' -and $TargetExe) {",
    '  $copied = $false',
    '  for ($i = 0; $i -lt 45; $i++) {',
    '    try {',
    '      Copy-Item -LiteralPath $DownloadedExe -Destination $TargetExe -Force -ErrorAction Stop',
    '      $copied = $true',
    '      break',
    '    } catch {',
    '      Start-Sleep -Milliseconds 350',
    '    }',
    '  }',
    '  if ($copied) {',
    '    Remove-Item -LiteralPath $DownloadedExe -Force -ErrorAction SilentlyContinue',
    '    Start-Process -FilePath $TargetExe',
    '  }',
    '} elseif ($InstallDir) {',
    '  $proc = Start-Process -FilePath $DownloadedExe -ArgumentList "/S", "/D=$InstallDir" -PassThru',
    '  $finished = $false',
    '  if ($proc) {',
    '    $finished = $proc.WaitForExit(120000)',
    '  }',
    '  if (-not $finished -or ($proc -and $proc.ExitCode -ne 0)) {',
    '    if ($proc -and -not $proc.HasExited) {',
    '      try { $proc.Kill() } catch {}',
    '    }',
    '    # Fallback: launch Setup visibly so user is never left hanging silently',
    '    Start-Process -FilePath $DownloadedExe',
    '  } else {',
    '    Start-Sleep -Milliseconds 1400',
    "    $launchExe = Join-Path $InstallDir 'AM CLIENT 2.0.exe'",
    '    if (-not (Test-Path -LiteralPath $launchExe) -and $TargetExe -and (Test-Path -LiteralPath $TargetExe)) {',
    '      $launchExe = $TargetExe',
    '    }',
    "    $runningNew = Get-Process -Name 'AM CLIENT 2.0' -ErrorAction SilentlyContinue",
    '    if (-not $runningNew -and (Test-Path -LiteralPath $launchExe)) {',
    '      Start-Process -FilePath $launchExe',
    '    }',
    '    Remove-Item -LiteralPath $DownloadedExe -Force -ErrorAction SilentlyContinue',
    '  }',
    '}',
    'Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue',
    '',
  ].join('\r\n');

  fs.writeFileSync(scriptPath, psScript, 'utf8');

  const targetExeArg =
    modeInfo.mode === 'portable'
      ? modeInfo.portableTarget || ''
      : modeInfo.execPath || '';
  const installDirArg = modeInfo.installDir || '';

  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      scriptPath,
      '-ParentPid',
      String(process.pid),
      '-Mode',
      modeInfo.mode,
      '-DownloadedExe',
      downloadedFilePath,
      '-TargetExe',
      targetExeArg,
      '-InstallDir',
      installDirArg,
    ],
    {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }
  );
  child.unref();

  const quitHook = (globalThis as { __amRequestAppRestartQuit?: () => void })
    .__amRequestAppRestartQuit;
  if (typeof quitHook === 'function') {
    quitHook();
  }

  return getSelfUpdateStatus();
}
