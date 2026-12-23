import fs from 'fs';
import os from 'os';
import path from 'path';
import JSZip from 'jszip';
import type {
  ClientProfile,
  FabricLoaderVersion,
  GitHubRepoInfo,
  InstalledMod,
  LaunchReport,
  MinecraftVersion,
  ModrinthProjectDetail,
  ModrinthSearchHit,
  ModrinthVersion,
  SystemMetrics,
} from '../src/types/client.ts';
import { createDefaultProfile } from '../src/data/defaults.ts';
import { APP_VERSION } from '../src/utils/version.ts';
import {
  computeDirSizeBytes,
  createProfileInState,
  DATA_ROOT,
  ensureProfileDirectories,
  getProfileDir,
  getProfileModsDir,
  importOptionsTxtIntoProfile,
  loadState,
  reconcileProfileModsFromDisk,
  syncProfileFiles,
  updateProfileInState,
} from './store.ts';
import {
  findBestJavaRuntime,
  launchMinecraftDirectly,
} from './minecraftLauncher.ts';
import { scanJarBuffer } from './sandbox.ts';

const USER_AGENT = `AM-CLIENT/${APP_VERSION} (amclient.dev)`;

interface CachedItem<T> {
  data: T;
  expiresAt: number;
}

let mcVersionCache: CachedItem<MinecraftVersion[]> | null = null;
const fabricCache = new Map<string, CachedItem<FabricLoaderVersion[]>>();

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Upstream API error (${res.status}) for ${url}: ${errText}`);
  }
  return (await res.json()) as T;
}

export async function getMinecraftVersions(
  includeSnapshots = false,
  forceRefresh = false
): Promise<MinecraftVersion[]> {
  if (!forceRefresh && mcVersionCache && Date.now() < mcVersionCache.expiresAt) {
    return includeSnapshots
      ? mcVersionCache.data
      : mcVersionCache.data.filter((v) => v.type === 'release');
  }

  const manifest = await fetchJson<{
    versions: MinecraftVersion[];
  }>('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');

  // Keep all official releases plus recent snapshots (2024+)
  const filtered = manifest.versions.filter((v) => {
    if (v.type === 'release') return true;
    if (v.type === 'snapshot') {
      const year = new Date(v.releaseTime).getFullYear();
      return year >= 2024;
    }
    return false;
  });

  mcVersionCache = {
    data: filtered,
    expiresAt: Date.now() + 15 * 60 * 1000,
  };

  return includeSnapshots
    ? filtered
    : filtered.filter((v) => v.type === 'release');
}

export async function getFabricLoadersForMc(
  mcVersion: string
): Promise<FabricLoaderVersion[]> {
  const cached = fabricCache.get(mcVersion);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  try {
    const raw = await fetchJson<
      Array<{ loader: { version: string; stable: boolean; maven: string } }>
    >(
      `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`
    );

    const loaders = raw.slice(0, 20).map((entry) => ({
      version: entry.loader.version,
      stable: entry.loader.stable,
      maven: entry.loader.maven,
    }));

    fabricCache.set(mcVersion, {
      data: loaders,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });

    return loaders;
  } catch {
    // Fallback: fetch generic loader list if MC version is brand new or snapshot unsupported
    const generic = await fetchJson<
      Array<{ version: string; stable: boolean; maven: string }>
    >('https://meta.fabricmc.net/v2/versions/loader');
    return generic.slice(0, 15);
  }
}

export async function searchModrinthMods(params: {
  query?: string;
  category?: string;
  mcVersion?: string;
  index?: string;
  offset?: number;
  limit?: number;
  projectType?: 'mod' | 'modpack';
}): Promise<{
  hits: ModrinthSearchHit[];
  total_hits: number;
  offset: number;
  limit: number;
}> {
  const pType = params.projectType === 'modpack' ? 'modpack' : 'mod';
  const facets: string[][] = [
    [`project_type:${pType}`],
    ['categories:fabric'],
  ];

  if (params.category && params.category !== 'all') {
    facets.push([`categories:${params.category}`]);
  }
  if (params.mcVersion && params.mcVersion !== 'all') {
    facets.push([`versions:${params.mcVersion}`]);
  }

  const searchParams = new URLSearchParams({
    query: params.query || '',
    facets: JSON.stringify(facets),
    index: params.index || 'downloads',
    offset: String(params.offset ?? 0),
    limit: String(params.limit ?? 20),
  });

  return fetchJson(
    `https://api.modrinth.com/v2/search?${searchParams.toString()}`
  );
}

export async function getModrinthProject(
  idOrSlug: string
): Promise<ModrinthProjectDetail> {
  return fetchJson(
    `https://api.modrinth.com/v2/project/${encodeURIComponent(idOrSlug)}`
  );
}

export async function getModrinthVersions(
  idOrSlug: string,
  mcVersion?: string
): Promise<ModrinthVersion[]> {
  const qs = new URLSearchParams({
    loaders: JSON.stringify(['fabric']),
  });
  if (mcVersion) {
    qs.set('game_versions', JSON.stringify([mcVersion]));
  }
  return fetchJson(
    `https://api.modrinth.com/v2/project/${encodeURIComponent(idOrSlug)}/version?${qs.toString()}`
  );
}

export async function installModToProfile(
  profileId: string,
  projectId: string,
  requestedVersionId?: string,
  visited = new Set<string>(),
  isAutoDependency = false
): Promise<{ installed: InstalledMod[]; skipped: string[] }> {
  if (visited.has(projectId)) {
    return { installed: [], skipped: [] };
  }
  visited.add(projectId);

  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) {
    throw new Error('Profile not found');
  }

  // Already installed?
  const existing = profile.mods.find((m) => m.projectId === projectId);
  if (existing && !requestedVersionId) {
    return { installed: [], skipped: [existing.title] };
  }

  const project = await getModrinthProject(projectId);
  let versions = requestedVersionId
    ? await getModrinthVersions(project.id)
    : await getModrinthVersions(project.id, profile.mcVersion);

  if (versions.length === 0) {
    const anyFabric = await getModrinthVersions(project.id);
    const latestSupported = anyFabric[0]?.game_versions?.[0];
    if (anyFabric.length === 0) {
      throw new Error(
        `No Fabric-compatible versions found for ${project.title}.`
      );
    }
    throw new Error(
      `No Fabric release of "${project.title}" supports Minecraft ${profile.mcVersion} yet (latest supported: ${latestSupported || 'earlier version'}).`
    );
  }

  const targetVersion =
    (requestedVersionId
      ? versions.find((v) => v.id === requestedVersionId)
      : undefined) ||
    versions.find((v) => v.version_type === 'release') ||
    versions[0];

  const primaryFile =
    targetVersion.files.find((f) => f.primary) || targetVersion.files[0];
  if (!primaryFile) {
    throw new Error(`No downloadable JAR file found for ${project.title}.`);
  }

  const newlyInstalled: InstalledMod[] = [];
  const skipped: string[] = [];

  // Resolve required dependencies recursively
  const requiredDeps = targetVersion.dependencies.filter(
    (d) => d.dependency_type === 'required' && d.project_id
  );
  for (const dep of requiredDeps) {
    if (dep.project_id) {
      const depRes = await installModToProfile(
        profileId,
        dep.project_id,
        dep.version_id || undefined,
        visited,
        true
      );
      newlyInstalled.push(...depRes.installed);
      skipped.push(...depRes.skipped);
    }
  }

  // Download actual .jar file from Modrinth CDN to profile's mods folder
  ensureProfileDirectories(profileId);
  const modsDir = getProfileModsDir(profileId);

  const jarRes = await fetch(primaryFile.url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!jarRes.ok) {
    throw new Error(
      `Failed to download ${primaryFile.filename} (${jarRes.status})`
    );
  }
  const buffer = Buffer.from(await jarRes.arrayBuffer());
  const safeFileName = path
    .basename(primaryFile.filename)
    .replace(/[^a-zA-Z0-9._+-]/g, '_');
  const filePath = path.resolve(modsDir, safeFileName);
  if (!filePath.startsWith(path.resolve(modsDir) + path.sep)) {
    throw new Error('Invalid mod destination path.');
  }
  fs.writeFileSync(filePath, buffer);

  // Remove previous jar if replacing an existing version
  if (existing) {
    const oldSafe = path.basename(existing.fileName);
    const oldEnabledPath = path.resolve(modsDir, oldSafe);
    const oldDisabledPath = path.resolve(modsDir, `${oldSafe}.disabled`);
    if (oldSafe !== safeFileName) {
      if (oldEnabledPath.startsWith(path.resolve(modsDir) + path.sep) && fs.existsSync(oldEnabledPath)) {
        fs.unlinkSync(oldEnabledPath);
      }
      if (oldDisabledPath.startsWith(path.resolve(modsDir) + path.sep) && fs.existsSync(oldDisabledPath)) {
        fs.unlinkSync(oldDisabledPath);
      }
    }
  }

  let sandboxFields: Partial<InstalledMod> = {};
  let nextEnabled = existing ? existing.enabled : true;
  if (state.settings.sandboxingBeta && !existing?.sandboxTrusted) {
    const verdict = await scanJarBuffer(buffer, {
      fileName: safeFileName,
      slug: project.slug,
      mode: state.settings.sandboxingMode || 'standard',
    });
    sandboxFields = {
      sandboxStatus: verdict.status,
      sandboxScore: verdict.score,
      sandboxReasons: verdict.reasons,
      sandboxScannedAt: verdict.scannedAt,
    };
    if (verdict.status === 'blocked') {
      nextEnabled = false;
    }
  }

  const installedMod: InstalledMod = {
    projectId: project.id,
    slug: project.slug,
    title: project.title,
    author: project.slug,
    description: project.description,
    iconUrl: project.icon_url || '',
    versionId: targetVersion.id,
    versionNumber: targetVersion.version_number,
    fileName: safeFileName,
    fileSize: primaryFile.size || buffer.byteLength,
    sha512: primaryFile.hashes?.sha512 || '',
    downloadUrl: primaryFile.url,
    gameVersions: targetVersion.game_versions,
    loaders: targetVersion.loaders,
    enabled: nextEnabled,
    installedAt: new Date().toISOString(),
    dependencies: requiredDeps
      .map((d) => d.project_id)
      .filter((id): id is string => Boolean(id)),
    isAutoDependency: existing ? existing.isAutoDependency : isAutoDependency,
    updateAvailable: null,
    ...sandboxFields,
    ...(existing?.sandboxTrusted ? { sandboxTrusted: true, sandboxStatus: 'safe' } : {}),
  };

  if (!installedMod.enabled && fs.existsSync(filePath)) {
    fs.renameSync(filePath, `${filePath}.disabled`);
  }

  updateProfileInState(profileId, (p) => {
    const withoutOld = p.mods.filter((m) => m.projectId !== installedMod.projectId);
    return {
      ...p,
      mods: [...withoutOld, installedMod],
    };
  });

  newlyInstalled.push(installedMod);
  return { installed: newlyInstalled, skipped };
}

export function toggleModInProfile(
  profileId: string,
  projectId: string
): InstalledMod | null {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) return null;
  const mod = profile.mods.find((m) => m.projectId === projectId);
  if (!mod) return null;

  const modsDir = path.resolve(getProfileModsDir(profileId));
  const safeBase = path.basename(mod.fileName);
  const enabledPath = path.resolve(modsDir, safeBase);
  const disabledPath = path.resolve(modsDir, `${safeBase}.disabled`);
  if (
    !enabledPath.startsWith(modsDir + path.sep) ||
    !disabledPath.startsWith(modsDir + path.sep)
  ) {
    return null;
  }

  const nextEnabled = !mod.enabled;
  if (nextEnabled && fs.existsSync(disabledPath)) {
    fs.renameSync(disabledPath, enabledPath);
  } else if (!nextEnabled && fs.existsSync(enabledPath)) {
    fs.renameSync(enabledPath, disabledPath);
  }

  let updatedMod: InstalledMod | null = null;
  updateProfileInState(profileId, (p) => ({
    ...p,
    mods: p.mods.map((m) => {
      if (m.projectId === projectId) {
        updatedMod = { ...m, enabled: nextEnabled };
        return updatedMod;
      }
      return m;
    }),
  }));

  return updatedMod;
}

export function uninstallModFromProfile(
  profileId: string,
  projectId: string
): boolean {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) return false;
  const mod = profile.mods.find((m) => m.projectId === projectId);
  if (!mod) return false;

  const modsDir = path.resolve(getProfileModsDir(profileId));
  const safeBase = path.basename(mod.fileName);
  const enabledPath = path.resolve(modsDir, safeBase);
  const disabledPath = path.resolve(modsDir, `${safeBase}.disabled`);

  if (enabledPath.startsWith(modsDir + path.sep) && fs.existsSync(enabledPath)) {
    fs.unlinkSync(enabledPath);
  }
  if (disabledPath.startsWith(modsDir + path.sep) && fs.existsSync(disabledPath)) {
    fs.unlinkSync(disabledPath);
  }

  updateProfileInState(profileId, (p) => ({
    ...p,
    mods: p.mods.filter((m) => m.projectId !== projectId),
  }));
  return true;
}

export async function checkProfileModUpdates(profileId: string) {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile not found');

  const updates: Record<
    string,
    { versionId: string; versionNumber: string } | null
  > = {};

  for (const mod of profile.mods) {
    if (
      mod.projectId.startsWith('cf-') ||
      mod.projectId.startsWith('local-') ||
      mod.projectId.startsWith('upload-') ||
      mod.projectId.startsWith('override-') ||
      mod.projectId.startsWith('pack-')
    ) {
      updates[mod.projectId] = null;
      continue;
    }
    try {
      const versions = await getModrinthVersions(
        mod.projectId,
        profile.mcVersion
      );
      const latest =
        versions.find((v) => v.version_type === 'release') || versions[0];
      if (latest && latest.id !== mod.versionId) {
        updates[mod.projectId] = {
          versionId: latest.id,
          versionNumber: latest.version_number,
        };
      } else {
        updates[mod.projectId] = null;
      }
    } catch {
      updates[mod.projectId] = null;
    }
  }

  const updatedProfile = updateProfileInState(profileId, (p) => ({
    ...p,
    mods: p.mods.map((m) => ({
      ...m,
      updateAvailable: updates[m.projectId] ?? null,
    })),
  }));

  return updatedProfile;
}

export async function exportProfileMrpack(profileId: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile not found');

  const { optionsTxtPath, configPath } = syncProfileFiles(profile, {
    syncManagedOptions: false,
  });

  const zip = new JSZip();

  const indexJson = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: `${profile.mcVersion}-amclient-${profile.id}`,
    name: profile.name,
    summary: `Exported from AM CLIENT 2.0 (Minecraft ${profile.mcVersion}, Fabric ${profile.fabricVersion})`,
    files: profile.mods
      .filter((m) => m.enabled && m.downloadUrl)
      .map((m) => ({
        path: `mods/${m.fileName}`,
        hashes: {
          sha512: m.sha512,
        },
        env: {
          client: 'required',
          server: 'optional',
        },
        downloads: [m.downloadUrl],
        fileSize: m.fileSize,
      })),
    dependencies: {
      minecraft: profile.mcVersion,
      'fabric-loader': profile.fabricVersion,
    },
  };

  zip.file('modrinth.index.json', JSON.stringify(indexJson, null, 2));

  if (fs.existsSync(optionsTxtPath)) {
    zip.file('overrides/options.txt', fs.readFileSync(optionsTxtPath, 'utf-8'));
  }
  if (fs.existsSync(configPath)) {
    zip.file(
      'overrides/config/amclient.json',
      fs.readFileSync(configPath, 'utf-8')
    );
  }

  const launchScriptSh = buildLaunchCommand(profile, state.account?.username || 'Player', state.account?.uuid || '00000000-0000-0000-0000-000000000000');
  zip.file('overrides/launch.sh', `#!/usr/bin/env bash\n${launchScriptSh.commandLine}\n`);

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  const slugName = profile.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return {
    buffer,
    filename: `${slugName || 'am-client-profile'}.mrpack`,
  };
}

export async function exportDesktopBundle(profileId: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile not found');

  const { optionsTxtPath, configPath } = syncProfileFiles(profile, {
    syncManagedOptions: false,
  });
  const profileDir = getProfileDir(profile.id);
  const modsDir = getProfileModsDir(profile.id);
  const zip = new JSZip();

  // Include actual downloaded .jar mods from profile folder
  for (const mod of profile.mods.filter((m) => m.enabled)) {
    const jarPath = path.join(modsDir, mod.fileName);
    if (fs.existsSync(jarPath)) {
      zip.file(`mods/${mod.fileName}`, fs.readFileSync(jarPath));
    }
  }

  // Also include modpack overrides (config/, resourcepacks/, shaderpacks/) if present
  const addExtraDirToZip = (subFolder: string) => {
    const fullSub = path.join(profileDir, subFolder);
    if (!fs.existsSync(fullSub)) return;
    const walk = (dir: string, relBase: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const rel = `${relBase}/${entry.name}`;
        if (entry.isDirectory()) {
          walk(full, rel);
        } else if (entry.isFile()) {
          zip.file(rel, fs.readFileSync(full));
        }
      }
    };
    walk(fullSub, subFolder);
  };
  addExtraDirToZip('config');
  addExtraDirToZip('resourcepacks');
  addExtraDirToZip('shaderpacks');

  if (fs.existsSync(optionsTxtPath)) {
    zip.file('options.txt', fs.readFileSync(optionsTxtPath, 'utf-8'));
  }
  if (fs.existsSync(configPath)) {
    zip.file('config/amclient.json', fs.readFileSync(configPath, 'utf-8'));
  }

  const installerUrl =
    'https://maven.fabricmc.net/net/fabricmc/fabric-installer/1.0.1/fabric-installer-1.0.1.jar';

  const batScript = [
    '@echo off',
    'setlocal',
    `title AM CLIENT 2.0 Installer - ${profile.name}`,
    'echo ====================================================',
    `echo   AM CLIENT 2.0 Desktop Installer (${profile.name})`,
    `echo   Minecraft ${profile.mcVersion} + Fabric ${profile.fabricVersion}`,
    'echo ====================================================',
    'where java >nul 2>nul',
    'if errorlevel 1 (',
    '  echo [ERROR] Java 21 is required. Install Adoptium Temurin 21 from https://adoptium.net',
    '  pause',
    '  exit /b 1',
    ')',
    'set "MC_DIR=%APPDATA%\\.minecraft"',
    'if not exist "%MC_DIR%" mkdir "%MC_DIR%"',
    'if not exist "%MC_DIR%\\mods" mkdir "%MC_DIR%\\mods"',
    'if not exist "%MC_DIR%\\config" mkdir "%MC_DIR%\\config"',
    'if not exist "%MC_DIR%\\launcher_profiles.json" echo {"profiles":{}}>"%MC_DIR%\\launcher_profiles.json"',
    'echo Downloading official Fabric Installer...',
    `powershell -Command "Invoke-WebRequest -Uri '${installerUrl}' -OutFile '%TEMP%\\fabric-installer.jar'"`,
    `echo Installing Fabric Loader ${profile.fabricVersion} for Minecraft ${profile.mcVersion}...`,
    `java -jar "%TEMP%\\fabric-installer.jar" client -mcversion ${profile.mcVersion} -loader ${profile.fabricVersion} -dir "%MC_DIR%" -downloadMinecraft`,
    'echo Copying AM CLIENT 2.0 mods, modpack overrides, and configuration...',
    'if exist "%~dp0mods\\*.jar" copy /Y "%~dp0mods\\*.jar" "%MC_DIR%\\mods\\" >nul',
    'if exist "%~dp0config" xcopy /E /I /Y "%~dp0config" "%MC_DIR%\\config" >nul',
    'if exist "%~dp0resourcepacks" xcopy /E /I /Y "%~dp0resourcepacks" "%MC_DIR%\\resourcepacks" >nul',
    'if exist "%~dp0shaderpacks" xcopy /E /I /Y "%~dp0shaderpacks" "%MC_DIR%\\shaderpacks" >nul',
    'if exist "%~dp0options.txt" copy /Y "%~dp0options.txt" "%MC_DIR%\\options.txt" >nul',
    'echo.',
    'echo Opening Minecraft Launcher...',
    'if exist "C:\\XboxGames\\Minecraft Launcher\\Content\\Minecraft.exe" (',
    '  start "" "C:\\XboxGames\\Minecraft Launcher\\Content\\Minecraft.exe"',
    ') else if exist "C:\\Program Files (x86)\\Minecraft Launcher\\MinecraftLauncher.exe" (',
    '  start "" "C:\\Program Files (x86)\\Minecraft Launcher\\MinecraftLauncher.exe"',
    ') else (',
    '  start "" "explorer.exe" "shell:AppsFolder\\Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft"',
    ')',
    `echo Installed! Select "fabric-loader-${profile.mcVersion}" inside Minecraft Launcher and click Play.`,
    'pause',
  ].join('\r\n');

  const shScript = [
    '#!/usr/bin/env bash',
    'set -e',
    `echo "AM CLIENT 2.0 Installer — ${profile.name} (MC ${profile.mcVersion} / Fabric ${profile.fabricVersion})"`,
    'if ! command -v java >/dev/null 2>&1; then',
    '  echo "Error: Java 21 is required. Install from https://adoptium.net"',
    '  exit 1',
    'fi',
    'if [ "$(uname)" = "Darwin" ]; then',
    '  MC_DIR="$HOME/Library/Application Support/minecraft"',
    'else',
    '  MC_DIR="$HOME/.minecraft"',
    'fi',
    'mkdir -p "$MC_DIR/mods" "$MC_DIR/config"',
    `curl -fsSL "${installerUrl}" -o /tmp/fabric-installer.jar`,
    `java -jar /tmp/fabric-installer.jar client -mcversion ${profile.mcVersion} -loader ${profile.fabricVersion} -dir "$MC_DIR"`,
    'cp -f "$(dirname "$0")"/mods/*.jar "$MC_DIR/mods/" 2>/dev/null || true',
    'cp -rf "$(dirname "$0")"/config/* "$MC_DIR/config/" 2>/dev/null || true',
    'cp -rf "$(dirname "$0")"/resourcepacks/* "$MC_DIR/resourcepacks/" 2>/dev/null || true',
    'cp -rf "$(dirname "$0")"/shaderpacks/* "$MC_DIR/shaderpacks/" 2>/dev/null || true',
    'cp -f "$(dirname "$0")/options.txt" "$MC_DIR/options.txt"',
    `echo "Done! Open Minecraft Launcher, select fabric-loader-${profile.mcVersion}, and click Play."`,
  ].join('\n');

  const readmeTxt = [
    `AM CLIENT 2.0 — Desktop Profile Installer (${profile.name})`,
    `Minecraft ${profile.mcVersion} · Fabric Loader ${profile.fabricVersion}`,
    '',
    'HOW TO INSTALL AND RUN REAL MINECRAFT JAVA EDITION:',
    '1. Extract all files in this .zip into a folder.',
    '2. Ensure Java 21 (https://adoptium.net) and the official Minecraft Launcher are installed.',
    '3. On Windows: double-click Install-AM-Client.bat',
    '   On macOS/Linux: run chmod +x install-am-client.sh && ./install-am-client.sh',
    `4. Open Minecraft Launcher, pick the "fabric-loader-${profile.mcVersion}" installation, and click Play.`,
    '',
    `Recommended JVM Flags (${profile.ramMb} MB RAM):`,
    `-Xms${Math.max(512, Math.round(profile.ramMb / 2))}M -Xmx${profile.ramMb}M ${profile.jvmArgs}`,
  ].join('\n');

  zip.file('Install-AM-Client.bat', batScript);
  zip.file('install-am-client.sh', shScript);
  zip.file('README-DESKTOP.txt', readmeTxt);

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  const slugName = profile.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return {
    buffer,
    filename: `am-client-2.0-${slugName || 'profile'}-desktop.zip`,
  };
}

function isSafeDownloadUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resolveConfinedPath(baseDir: string, relativePath: string): string | null {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0')) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalized);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

interface ModpackInstallOptions {
  createNewProfile?: boolean;
  targetProfileId?: string;
  profileName?: string;
  iconUrl?: string;
}

interface ModpackInstallResult {
  profile: ClientProfile;
  installedCount: number;
  overridesCount: number;
  errors: string[];
  createdNewProfile: boolean;
}

async function applyModpackArchiveToProfile(
  archiveBuffer: Buffer,
  fallbackTitle: string,
  options: ModpackInstallOptions = {}
): Promise<ModpackInstallResult> {
  const zip = await JSZip.loadAsync(archiveBuffer);
  const indexFile = zip.file('modrinth.index.json');

  let targetProfile: ClientProfile | undefined;
  let createdNewProfile = false;
  const errors: string[] = [];
  let overridesCount = 0;
  const newMods: InstalledMod[] = [];

  if (indexFile) {
    const indexJson = JSON.parse(await indexFile.async('text')) as {
      name?: string;
      summary?: string;
      dependencies?: Record<string, string>;
      files?: Array<{
        path: string;
        hashes?: { sha512?: string; sha1?: string };
        env?: { client?: string; server?: string };
        downloads?: string[];
        fileSize?: number;
      }>;
    };

    const mcVersion = indexJson.dependencies?.minecraft || '1.21.4';
    let fabricVersion = indexJson.dependencies?.['fabric-loader'] || '';
    if (!fabricVersion) {
      const loaders = await getFabricLoadersForMc(mcVersion).catch(() => []);
      fabricVersion = (loaders.find((l) => l.stable) || loaders[0])?.version || '0.16.10';
    }

    const state = loadState();
    if (options.createNewProfile !== false && (!options.targetProfileId || options.createNewProfile)) {
      const newId = `modpack-${Date.now().toString(36)}`;
      const packName = (options.profileName || indexJson.name || fallbackTitle).trim().slice(0, 48);
      targetProfile = createProfileInState(
        createDefaultProfile(newId, packName, mcVersion, fabricVersion, 'cyan')
      );
      if (options.iconUrl) {
        targetProfile =
          updateProfileInState(targetProfile.id, (p) => ({
            ...p,
            customIconUrl: options.iconUrl,
          })) || targetProfile;
      }
      createdNewProfile = true;
    } else {
      targetProfile = state.profiles.find((p) => p.id === options.targetProfileId);
      if (!targetProfile) throw new Error('Target profile not found.');
    }

    ensureProfileDirectories(targetProfile.id);
    const profileDir = getProfileDir(targetProfile.id);
    const modsDir = getProfileModsDir(targetProfile.id);

    const files = (indexJson.files || []).filter(
      (f) => f.env?.client !== 'unsupported' && Array.isArray(f.downloads) && f.downloads.length > 0
    );

    const queue = [...files];
    const workers = Array.from({ length: Math.min(8, Math.max(1, queue.length)) }, async () => {
      while (queue.length > 0) {
        const entry = queue.shift();
        if (!entry) break;
        const safeDest = resolveConfinedPath(profileDir, entry.path);
        if (!safeDest) {
          errors.push(`Skipped unsafe path: ${entry.path}`);
          continue;
        }
        const dlUrl = entry.downloads?.find((u) => isSafeDownloadUrl(u));
        if (!dlUrl) {
          errors.push(`Skipped non-HTTPS URL for ${entry.path}`);
          continue;
        }
        try {
          const res = await fetch(dlUrl, { headers: { 'User-Agent': USER_AGENT } });
          if (!res.ok) {
            errors.push(`Failed (${res.status}) downloading ${path.basename(entry.path)}`);
            continue;
          }
          const buf = Buffer.from(await res.arrayBuffer());
          fs.mkdirSync(path.dirname(safeDest), { recursive: true });
          fs.writeFileSync(safeDest, buf);

          const normalizedRel = entry.path.replace(/\\/g, '/').replace(/^\/+/, '');
          if (normalizedRel.startsWith('mods/') && normalizedRel.toLowerCase().endsWith('.jar')) {
            const jarName = path.basename(safeDest);
            const cleanSlug = jarName.replace(/\.jar$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
            newMods.push({
              projectId: `pack-${cleanSlug}`,
              slug: cleanSlug,
              title: jarName.replace(/\.jar$/i, ''),
              author: indexJson.name || 'Modpack',
              description: `Included in modpack ${indexJson.name || fallbackTitle}`,
              iconUrl: options.iconUrl || '',
              versionId: 'modpack-bundled',
              versionNumber: mcVersion,
              fileName: jarName,
              fileSize: entry.fileSize || buf.byteLength,
              sha512: entry.hashes?.sha512 || '',
              downloadUrl: dlUrl,
              gameVersions: [mcVersion],
              loaders: ['fabric'],
              enabled: true,
              installedAt: new Date().toISOString(),
              dependencies: [],
              isAutoDependency: false,
              updateAvailable: null,
            });
          } else {
            overridesCount++;
          }
        } catch (err) {
          errors.push(
            `Download error for ${path.basename(entry.path)}: ${err instanceof Error ? err.message : 'failed'}`
          );
        }
      }
    });
    await Promise.all(workers);

    // Extract overrides/ and client-overrides/ safely into profileDir
    for (const [entryName, file] of Object.entries(zip.files)) {
      if (file.dir) continue;
      let rel = '';
      if (entryName.startsWith('overrides/')) {
        rel = entryName.slice('overrides/'.length);
      } else if (entryName.startsWith('client-overrides/')) {
        rel = entryName.slice('client-overrides/'.length);
      } else {
        continue;
      }
      const dest = resolveConfinedPath(profileDir, rel);
      if (!dest) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const content = await file.async('nodebuffer');
      fs.writeFileSync(dest, content);
      if (rel.startsWith('mods/') && rel.toLowerCase().endsWith('.jar')) {
        const jarName = path.basename(dest);
        const cleanSlug = jarName.replace(/\.jar$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        newMods.push({
          projectId: `override-${cleanSlug}`,
          slug: cleanSlug,
          title: jarName.replace(/\.jar$/i, ''),
          author: indexJson.name || 'Modpack Override',
          description: `Override mod from ${indexJson.name || fallbackTitle}`,
          iconUrl: options.iconUrl || '',
          versionId: 'override',
          versionNumber: mcVersion,
          fileName: jarName,
          fileSize: content.byteLength,
          sha512: '',
          downloadUrl: '',
          gameVersions: [mcVersion],
          loaders: ['fabric'],
          enabled: true,
          installedAt: new Date().toISOString(),
          dependencies: [],
          isAutoDependency: false,
          updateAvailable: null,
        });
      } else {
        overridesCount++;
      }
    }

    // Ensure modsDir exists cleanly
    if (!fs.existsSync(modsDir)) fs.mkdirSync(modsDir, { recursive: true });
  } else {
    // Plain .zip modpack bundle (uploaded .zip with .jar mods, optional config/resourcepacks/shaderpacks)
    const state = loadState();
    const active = state.profiles.find((p) => p.id === (options.targetProfileId || state.activeProfileId)) || state.profiles[0];
    if (options.createNewProfile) {
      const newId = `modpack-${Date.now().toString(36)}`;
      const packName = (options.profileName || fallbackTitle).trim().slice(0, 48);
      targetProfile = createProfileInState(
        createDefaultProfile(newId, packName, active.mcVersion, active.fabricVersion, 'violet')
      );
      createdNewProfile = true;
    } else {
      targetProfile = active;
    }

    ensureProfileDirectories(targetProfile.id);
    const profileDir = getProfileDir(targetProfile.id);
    const modsDir = getProfileModsDir(targetProfile.id);

    for (const [entryName, file] of Object.entries(zip.files)) {
      if (file.dir) continue;
      const cleanName = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
      if (cleanName.toLowerCase().endsWith('.jar')) {
        const jarBase = path.basename(cleanName);
        if (!jarBase || jarBase.includes('..')) continue;
        const jarDest = resolveConfinedPath(modsDir, jarBase);
        if (!jarDest) continue;
        const buf = await file.async('nodebuffer');
        fs.writeFileSync(jarDest, buf);
        const cleanSlug = jarBase.replace(/\.jar$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        newMods.push({
          projectId: `upload-${cleanSlug}`,
          slug: cleanSlug,
          title: jarBase.replace(/\.jar$/i, ''),
          author: 'Uploaded Modpack',
          description: `Imported from ${fallbackTitle}`,
          iconUrl: '',
          versionId: 'uploaded',
          versionNumber: targetProfile.mcVersion,
          fileName: jarBase,
          fileSize: buf.byteLength,
          sha512: '',
          downloadUrl: '',
          gameVersions: [targetProfile.mcVersion],
          loaders: ['fabric'],
          enabled: true,
          installedAt: new Date().toISOString(),
          dependencies: [],
          isAutoDependency: false,
          updateAvailable: null,
        });
      } else if (
        cleanName.startsWith('config/') ||
        cleanName.startsWith('resourcepacks/') ||
        cleanName.startsWith('shaderpacks/') ||
        cleanName === 'options.txt'
      ) {
        const dest = resolveConfinedPath(profileDir, cleanName);
        if (!dest) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, await file.async('nodebuffer'));
        overridesCount++;
      }
    }
  }

  // Merge newMods into targetProfile.mods
  const dedupedByFile = new Map<string, InstalledMod>();
  for (const existing of targetProfile.mods) {
    dedupedByFile.set(existing.fileName, existing);
  }
  for (const m of newMods) {
    dedupedByFile.set(m.fileName, m);
  }

  const updatedProfile =
    updateProfileInState(targetProfile.id, (p) => ({
      ...p,
      mods: Array.from(dedupedByFile.values()),
    })) || targetProfile;

  return {
    profile: updatedProfile,
    installedCount: newMods.length,
    overridesCount,
    errors,
    createdNewProfile,
  };
}

export async function installModpackFromModrinth(
  projectId: string,
  versionId?: string,
  options: ModpackInstallOptions = {}
): Promise<ModpackInstallResult> {
  const project = await getModrinthProject(projectId);
  const versions = await getModrinthVersions(project.id);
  if (versions.length === 0) {
    throw new Error(`No Fabric releases found for modpack "${project.title}".`);
  }

  const targetVersion =
    (versionId ? versions.find((v) => v.id === versionId) : undefined) ||
    versions.find((v) => v.version_type === 'release') ||
    versions[0];

  const primaryFile =
    targetVersion.files.find((f) => f.primary) || targetVersion.files[0];
  if (!primaryFile) {
    throw new Error(`No .mrpack file found for modpack "${project.title}".`);
  }

  const res = await fetch(primaryFile.url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Failed to download modpack archive (${res.status}).`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  return applyModpackArchiveToProfile(buffer, project.title, {
    ...options,
    profileName: options.profileName || project.title,
    iconUrl: project.icon_url || undefined,
  });
}

export async function installUploadedModpack(
  fileName: string,
  base64Data: string,
  options: ModpackInstallOptions = {}
): Promise<ModpackInstallResult> {
  if (!fileName || !base64Data) {
    throw new Error('Modpack fileName and data are required.');
  }
  const cleanName = path.basename(fileName);
  const ext = path.extname(cleanName).toLowerCase();
  if (ext !== '.mrpack' && ext !== '.zip') {
    throw new Error('Uploaded modpack must be a .mrpack or .zip archive.');
  }

  const strippedBase64 = base64Data.includes(',')
    ? base64Data.split(',')[1]
    : base64Data;
  const buffer = Buffer.from(strippedBase64, 'base64');
  if (buffer.byteLength === 0) {
    throw new Error('Uploaded modpack archive is empty.');
  }
  if (buffer.byteLength > 45 * 1024 * 1024) {
    throw new Error('Uploaded modpack archive exceeds 45 MB limit.');
  }

  const defaultName = cleanName.replace(/\.(mrpack|zip)$/i, '');
  return applyModpackArchiveToProfile(buffer, defaultName, {
    ...options,
    profileName: options.profileName || defaultName,
  });
}

export async function installStarterOptimizationPack(profileId: string): Promise<{
  installed: InstalledMod[];
  skipped: string[];
  errors: string[];
}> {
  const packSlugs = ['fabric-api', 'sodium', 'lithium', 'iris', 'modmenu'];
  const allInstalled: InstalledMod[] = [];
  const allSkipped: string[] = [];
  const errors: string[] = [];

  for (const slug of packSlugs) {
    try {
      const res = await installModToProfile(profileId, slug);
      allInstalled.push(...res.installed);
      allSkipped.push(...res.skipped);
    } catch (err) {
      errors.push(
        err instanceof Error ? err.message : `Failed to install ${slug}`
      );
    }
  }

  return { installed: allInstalled, skipped: allSkipped, errors };
}

export async function switchProfileMinecraftVersion(
  profileId: string,
  targetMcVersion: string
): Promise<{
  profile: ReturnType<typeof loadState>['profiles'][number];
  updatedMods: string[];
  incompatibleMods: Array<{ projectId: string; title: string; reason: string }>;
}> {
  const loaders = await getFabricLoadersForMc(targetMcVersion);
  const stable = loaders.find((l) => l.stable) || loaders[0];
  if (!stable) {
    throw new Error(`No Fabric Loader found for Minecraft ${targetMcVersion}.`);
  }

  const updated = updateProfileInState(profileId, (p) => ({
    ...p,
    mcVersion: targetMcVersion,
    fabricVersion: stable.version,
  }));
  if (!updated) {
    throw new Error('Profile not found');
  }

  const updatedMods: string[] = [];
  const incompatibleMods: Array<{ projectId: string; title: string; reason: string }> = [];

  for (const mod of updated.mods) {
    try {
      const compatVersions = await getModrinthVersions(mod.projectId, targetMcVersion);
      const release = compatVersions.find((v) => v.version_type === 'release') || compatVersions[0];
      if (release) {
        if (release.id !== mod.versionId) {
          await installModToProfile(profileId, mod.projectId, release.id);
          updatedMods.push(`${mod.title} -> ${release.version_number}`);
        }
      } else {
        incompatibleMods.push({
          projectId: mod.projectId,
          title: mod.title,
          reason: `No Fabric release on Modrinth supports Minecraft ${targetMcVersion} yet (currently ${mod.gameVersions[0] || 'older'}).`,
        });
      }
    } catch (err) {
      incompatibleMods.push({
        projectId: mod.projectId,
        title: mod.title,
        reason: err instanceof Error ? err.message : 'Compatibility check failed',
      });
    }
  }

  const finalState = loadState();
  const finalProfile = finalState.profiles.find((p) => p.id === profileId) || updated;

  return {
    profile: finalProfile,
    updatedMods,
    incompatibleMods,
  };
}

export async function detectJavaRuntime(javaPath = 'java'): Promise<{
  available: boolean;
  version: string | null;
}> {
  const found = await findBestJavaRuntime(javaPath, 17);
  return {
    available: found.available,
    version: found.version,
  };
}

export async function getSystemMetrics(): Promise<SystemMetrics> {
  const state = loadState();
  const totalMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeMb = Math.round(os.freemem() / (1024 * 1024));
  const cpus = os.cpus();
  const java = await detectJavaRuntime(state.settings.javaPath || 'java');

  return {
    totalMemoryMb: totalMb,
    freeMemoryMb: freeMb,
    usedMemoryMb: totalMb - freeMb,
    cpuModel: cpus[0]?.model || 'Unknown CPU',
    cpuCount: cpus.length,
    platform: `${os.platform()} ${os.arch()}`,
    javaAvailable: java.available,
    javaVersion: java.version,
    dataDirBytes: computeDirSizeBytes(DATA_ROOT),
  };
}

function buildLaunchCommand(
  profile: ReturnType<typeof loadState>['profiles'][number],
  username: string,
  uuid: string
) {
  const modsDir = getProfileModsDir(profile.id);
  const ramMin = Math.min(1024, Math.max(512, Math.round(profile.ramMb / 2)));
  const customArgs = profile.jvmArgs
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const jvmArgs = [
    `-Xms${ramMin}M`,
    `-Xmx${profile.ramMb}M`,
    ...customArgs,
    `-Dfabric.addMods=${modsDir}`,
    `-Dminecraft.launcher.brand=AM-CLIENT`,
    `-Dminecraft.launcher.version=${APP_VERSION}`,
  ];

  const gameArgs = [
    `--username`,
    username,
    `--uuid`,
    uuid,
    `--version`,
    `fabric-loader-${profile.fabricVersion}-${profile.mcVersion}`,
    `--gameDir`,
    profile.gameDir,
    `--width`,
    String(profile.minecraftSettings.width),
    `--height`,
    String(profile.minecraftSettings.height),
    ...(profile.minecraftSettings.fullscreen ? ['--fullscreen'] : []),
  ];

  const mainClass =
    profile.loaderType === 'fabric'
      ? 'net.fabricmc.loader.impl.launch.knot.KnotClient'
      : 'net.minecraft.client.main.Main';

  const commandLine = `java ${jvmArgs.join(' ')} ${mainClass} ${gameArgs.join(' ')}`;
  return { jvmArgs, gameArgs, commandLine };
}

export async function prepareLaunchProfile(
  profileId: string
): Promise<LaunchReport> {
  const state = loadState();
  const rawProfile = state.profiles.find((p) => p.id === profileId);
  if (!rawProfile) {
    throw new Error('Profile not found');
  }

  // Reconcile any disk changes (in-game options.txt tweaks, resourcePacks, manually added mods)
  const profile = importOptionsTxtIntoProfile(reconcileProfileModsFromDisk(rawProfile));

  const steps: LaunchReport['steps'] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  // 1. Sync config without overwriting in-game options.txt keys
  const { optionsTxtPath, configPath } = syncProfileFiles(profile, {
    syncManagedOptions: false,
  });
  steps.push({
    stage: 'Configuration Sync',
    status: 'ok',
    detail: `Preserved in-game options.txt, resource packs, and amclient.json for "${profile.name}".`,
  });

  // 2 & 3. Run JVM check & Fabric Loader check concurrently for faster launch
  const [java, fabricCheck] = await Promise.all([
    detectJavaRuntime(state.settings.javaPath || 'java'),
    profile.loaderType === 'fabric'
      ? getFabricLoadersForMc(profile.mcVersion)
          .then((loaders) => ({
            ok: true as const,
            valid: loaders.some((l) => l.version === profile.fabricVersion),
          }))
          .catch(() => ({ ok: false as const, valid: false }))
      : Promise.resolve(null),
  ]);

  if (java.available) {
    steps.push({
      stage: 'JVM Runtime Check',
      status: 'ok',
      detail: `Java runtime detected (${java.version}) with ${profile.ramMb} MB heap ceiling.`,
    });
  } else {
    warnings.push(
      'Local JVM executable not found in server container; launching interactive AM CLIENT 2.0 Web Viewport with full HUD/Mod configuration and generated launch script.'
    );
    steps.push({
      stage: 'JVM Runtime Check',
      status: 'warn',
      detail: 'Server sandbox lacks desktop JVM/X11; interactive client viewport & launch script ready.',
    });
  }

  if (profile.loaderType === 'fabric' && fabricCheck) {
    if (fabricCheck.ok) {
      steps.push({
        stage: 'Fabric Loader Verification',
        status: fabricCheck.valid ? 'ok' : 'warn',
        detail: fabricCheck.valid
          ? `Verified Fabric Loader ${profile.fabricVersion} for Minecraft ${profile.mcVersion}.`
          : `Fabric Loader ${profile.fabricVersion} selected (custom/unlisted for ${profile.mcVersion}).`,
      });
    } else {
      steps.push({
        stage: 'Fabric Loader Verification',
        status: 'warn',
        detail: `Offline check for Fabric Loader ${profile.fabricVersion}.`,
      });
    }
  }

  // 4. Verify installed mods & jar integrity on disk
  const modsDir = getProfileModsDir(profile.id);
  const enabledMods = profile.mods.filter((m) => m.enabled);
  const disabledMods = profile.mods.filter((m) => !m.enabled);
  let missingFiles = 0;
  const mismatchedMods: string[] = [];

  for (const mod of enabledMods) {
    const jarPath = path.join(modsDir, mod.fileName);
    if (!fs.existsSync(jarPath)) {
      missingFiles++;
    }
    if (
      Array.isArray(mod.gameVersions) &&
      mod.gameVersions.length > 0 &&
      !mod.gameVersions.includes(profile.mcVersion)
    ) {
      mismatchedMods.push(`${mod.title} (${mod.gameVersions[0]})`);
    }
  }

  if (missingFiles > 0) {
    warnings.push(`${missingFiles} mod archive(s) missing from mods directory.`);
  }

  if (mismatchedMods.length > 0) {
    warnings.push(
      `Version mismatch for Minecraft ${profile.mcVersion}: ${mismatchedMods.join(', ')} are built for an older Minecraft version and may crash on launch until updated or disabled.`
    );
  }

  // Check Fabric API dependency requirement across enabled client modules & mods
  const needsFabricApi =
    profile.modules.some((m) => m.enabled && m.requiresFabricApi) &&
    enabledMods.length > 0 &&
    !enabledMods.some((m) => m.slug === 'fabric-api' || m.projectId === 'P7dR8mSH');

  if (needsFabricApi) {
    warnings.push(
      'Some enabled Fabric modules recommend Fabric API in the mods folder for full native compatibility.'
    );
  }

  steps.push({
    stage: 'Mod Integrity & Compatibility',
    status: missingFiles > 0 || mismatchedMods.length > 0 ? 'warn' : 'ok',
    detail:
      mismatchedMods.length > 0
        ? `${mismatchedMods.length} active mod(s) do not target Minecraft ${profile.mcVersion} yet.`
        : `${enabledMods.length} active Fabric mods verified for Minecraft ${profile.mcVersion} (${disabledMods.length} disabled).`,
  });

  // Update lastLaunchedAt
  updateProfileInState(profile.id, (p) => ({
    ...p,
    lastLaunchedAt: new Date().toISOString(),
  }));

  const account = state.account;
  const cmd = buildLaunchCommand(
    profile,
    account?.username || 'Player',
    account?.uuid || '00000000-0000-0000-0000-000000000000'
  );

  let launchedLocalDesktop = false;
  let finalCommandLine = cmd.commandLine;
  let finalJavaAvailable = java.available;
  let finalJavaVersion = java.version;

  const isDesktopHost =
    os.platform() === 'win32' ||
    os.platform() === 'darwin' ||
    Boolean(process.env.ELECTRON_RUN);

  // Launch Minecraft Java Edition directly (never delegate to the Official Minecraft Launcher)
  if (isDesktopHost) {
    try {
      const direct = await launchMinecraftDirectly(
        profile,
        account,
        state.settings.javaPath || 'java'
      );
      finalCommandLine = direct.commandLine;
      finalJavaAvailable = true;
      if (direct.javaVersion) {
        finalJavaVersion = direct.javaVersion;
      }

      if (direct.launched) {
        launchedLocalDesktop = true;
        steps.push({
          stage: 'Direct Minecraft Launch',
          status: 'ok',
          detail: `Launched Minecraft ${profile.mcVersion} directly (PID ${direct.pid ?? 'active'}) in ${getProfileDir(profile.id)} with ${enabledMods.length} mod(s).`,
        });
      } else {
        const msg =
          direct.crashOutput ||
          `Minecraft exited before reaching the title screen. Log: ${direct.logPath}`;
        errors.push(msg);
        steps.push({
          stage: 'Direct Minecraft Launch',
          status: 'error',
          detail: `Minecraft failed to stay running (log saved to ${direct.logPath}).`,
        });
      }
    } catch (launchErr) {
      const msg =
        launchErr instanceof Error ? launchErr.message : 'Direct Minecraft launch failed';
      errors.push(msg);
      steps.push({
        stage: 'Direct Minecraft Launch',
        status: 'error',
        detail: msg,
      });
    }
  }

  return {
    ready: errors.length === 0,
    profileId: profile.id,
    profileName: profile.name,
    mcVersion: profile.mcVersion,
    fabricVersion: profile.fabricVersion,
    javaDetected: finalJavaAvailable,
    javaVersion: finalJavaVersion,
    modsVerified: enabledMods.length,
    modsDisabled: disabledMods.length,
    warnings,
    errors,
    commandLine: finalCommandLine,
    jvmArgs: cmd.jvmArgs,
    optionsTxtPath,
    configPath,
    launchedLocalDesktop,
    steps,
  };
}

const GITHUB_REPO_OWNER = 'amirKINGOVER';
const GITHUB_REPO_NAME = 'AM-client';
let githubInfoCache: CachedItem<GitHubRepoInfo> | null = null;

export function findLocalCompiledExe(): { filePath: string; fileName: string } | null {
  const appRoot = process.env.AM_APP_ROOT || process.cwd();
  const candidates = [
    path.join(appRoot, 'src-tauri', 'target', 'release', 'bundle', 'nsis'),
    path.join(appRoot, 'dist-electron'),
  ];
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    const entries = fs.readdirSync(dir);
    const setupExe = entries.find(
      (f) => f.toLowerCase().endsWith('.exe') && f.toLowerCase().includes('setup')
    );
    const anyExe = setupExe || entries.find((f) => f.toLowerCase().endsWith('.exe'));
    if (anyExe) {
      return {
        filePath: path.join(dir, anyExe),
        fileName: anyExe,
      };
    }
  }
  return null;
}

export async function getGitHubRepoInfo(forceRefresh = false): Promise<GitHubRepoInfo> {
  const localExe = findLocalCompiledExe();
  if (!forceRefresh && githubInfoCache && Date.now() < githubInfoCache.expiresAt) {
    return {
      ...githubInfoCache.data,
      localExeAvailable: Boolean(localExe),
      localExeName: localExe?.fileName || null,
    };
  }

  const fallback: GitHubRepoInfo = {
    repoUrl: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`,
    cloneUrl: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}.git`,
    releasesUrl: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`,
    stars: 0,
    forks: 0,
    openIssues: 0,
    defaultBranch: 'main',
    license: 'Open Source',
    latestReleaseTag: null,
    exeAssets: [],
    linuxAssets: [],
    localExeAvailable: Boolean(localExe),
    localExeName: localExe?.fileName || null,
  };

  try {
    const repoRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`,
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' } }
    );
    if (repoRes.ok) {
      const repoJson = (await repoRes.json()) as {
        stargazers_count?: number;
        forks_count?: number;
        open_issues_count?: number;
        default_branch?: string;
        license?: { spdx_id?: string; name?: string } | null;
      };
      fallback.stars = repoJson.stargazers_count ?? 0;
      fallback.forks = repoJson.forks_count ?? 0;
      fallback.openIssues = repoJson.open_issues_count ?? 0;
      fallback.defaultBranch = repoJson.default_branch || 'main';
      if (repoJson.license?.spdx_id && repoJson.license.spdx_id !== 'NOASSERTION') {
        fallback.license = repoJson.license.spdx_id;
      }
    }

    const relRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`,
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' } }
    );
    if (relRes.ok) {
      const releases = (await relRes.json()) as Array<{
        tag_name: string;
        assets?: Array<{
          name: string;
          size: number;
          browser_download_url: string;
          download_count: number;
        }>;
      }>;
      for (const rel of releases) {
        const assets = rel.assets || [];
        const exes = assets.filter((a) =>
          a.name.toLowerCase().endsWith('.exe')
        );
        const linuxFiles = assets.filter((a) => {
          const lower = a.name.toLowerCase();
          return lower.endsWith('.appimage') || lower.endsWith('.deb');
        });
        if (exes.length > 0 || linuxFiles.length > 0) {
          fallback.latestReleaseTag = rel.tag_name;
          fallback.exeAssets = exes.map((a) => ({
            name: a.name,
            size: a.size,
            downloadUrl: a.browser_download_url,
            downloads: a.download_count || 0,
          }));
          fallback.linuxAssets = linuxFiles.map((a) => ({
            name: a.name,
            size: a.size,
            downloadUrl: a.browser_download_url,
            downloads: a.download_count || 0,
          }));
          break;
        }
      }
      if (!fallback.latestReleaseTag && releases[0]?.tag_name) {
        fallback.latestReleaseTag = releases[0].tag_name;
      }
    }
  } catch {
    // keep fallback metadata if GitHub rate-limited or offline
  }

  githubInfoCache = {
    data: fallback,
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
  return fallback;
}

export async function exportWindowsBuilderBundle(): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const appRoot = process.env.AM_APP_ROOT || process.cwd();
  const zip = new JSZip();
  const skipDirs = new Set([
    'node_modules',
    'dist',
    'dist-server',
    'dist-electron',
    'am_client_data',
    '.git',
    'target',
    'binaries',
  ]);

  const walkAdd = (dir: string, relBase: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(entry.name) || entry.name === '.DS_Store') continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walkAdd(fullPath, relPath);
      } else if (entry.isFile()) {
        zip.file(relPath, fs.readFileSync(fullPath));
      }
    }
  };

  walkAdd(appRoot, '');

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return {
    buffer,
    filename: 'AM-CLIENT-2.0-Windows-EXE-Builder.zip',
  };
}

let pendingNetlifyBuild: Promise<void> | null = null;

export async function exportNetlifyDistBundle(): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const appRoot = process.env.AM_APP_ROOT || process.cwd();
  const distDir = path.join(appRoot, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');

  if (process.env.NODE_ENV !== 'production' || !fs.existsSync(indexHtmlPath)) {
    if (!pendingNetlifyBuild) {
      pendingNetlifyBuild = (async () => {
        const { build } = await import('vite');
        await build({
          root: appRoot,
          logLevel: 'silent',
        });
      })().finally(() => {
        pendingNetlifyBuild = null;
      });
    }
    await pendingNetlifyBuild;
  }

  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error('Production dist/ directory failed to build for Netlify export.');
  }

  const zip = new JSZip();
  const walkAdd = (dir: string, relBase: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      // Static assets are bundled into dist/assets/* via ES imports; skip redundant dist/src copies
      if (!relBase && entry.name === 'src' && entry.isDirectory()) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (relPath === 'assets/aistudio' && entry.isDirectory()) {
        continue;
      }
      if (entry.isDirectory()) {
        walkAdd(fullPath, relPath);
      } else if (entry.isFile()) {
        zip.file(relPath, fs.readFileSync(fullPath));
      }
    }
  };

  walkAdd(distDir, '');
  zip.file('_redirects', '/* /index.html 200\n');
  zip.file('.nojekyll', '');
  zip.file('404.html', fs.readFileSync(indexHtmlPath));

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return {
    buffer,
    filename: 'AM-CLIENT-2.0-Netlify-Site.zip',
  };
}

