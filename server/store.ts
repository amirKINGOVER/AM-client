import fs from 'fs';
import path from 'path';
import type {
  AccountSession,
  ClientAppState,
  ClientProfile,
  LauncherSettings,
  ServerInstance,
} from '../src/types/client.ts';
import {
  createDefaultProfile,
  DEFAULT_LAUNCHER_SETTINGS,
  DEFAULT_SERVER_CONFIG,
} from '../src/data/defaults.ts';

export const DATA_ROOT = process.env.AM_DATA_DIR
  ? path.resolve(process.env.AM_DATA_DIR)
  : path.resolve(process.cwd(), 'am_client_data');
export const PROFILES_ROOT = path.join(DATA_ROOT, 'profiles');
export const SERVERS_ROOT = path.join(DATA_ROOT, 'servers');
const STATE_FILE = path.join(DATA_ROOT, 'state.json');

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writeFileAtomic(filePath: string, content: string): void {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function copyDirRecursive(srcDir: string, dstDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  ensureDir(dstDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export function getProfileDir(profileId: string): string {
  const safeId = profileId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(PROFILES_ROOT, safeId);
}

export function getProfileModsDir(profileId: string): string {
  return path.join(getProfileDir(profileId), 'mods');
}

export function getProfileConfigDir(profileId: string): string {
  return path.join(getProfileDir(profileId), 'config');
}

export function ensureProfileDirectories(profileId: string): void {
  ensureDir(getProfileDir(profileId));
  ensureDir(getProfileModsDir(profileId));
  ensureDir(getProfileConfigDir(profileId));
  ensureDir(path.join(getProfileDir(profileId), 'resourcepacks'));
  ensureDir(path.join(getProfileDir(profileId), 'shaderpacks'));
}

function parseOptionsTxt(raw: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx);
    const val = line.slice(colonIdx + 1);
    map.set(key, val);
  }
  return map;
}

function serializeOptionsTxt(map: Map<string, string>): string {
  const lines: string[] = [];
  for (const [k, v] of map.entries()) {
    lines.push(`${k}:${v}`);
  }
  return lines.join('\n') + '\n';
}

function buildManagedOptionsMap(profile: ClientProfile): Record<string, string> {
  const particlesCode =
    profile.performance.particles === 'all'
      ? 0
      : profile.performance.particles === 'decreased'
        ? 1
        : 2;
  const aoCode =
    profile.performance.smoothLighting === 'off'
      ? 0
      : profile.performance.smoothLighting === 'minimum'
        ? 1
        : 2;
  const graphicsMode =
    profile.performance.graphicsQuality === 'fast'
      ? 0
      : profile.performance.graphicsQuality === 'fancy'
        ? 1
        : 2;

  return {
    renderDistance: String(profile.performance.renderDistance),
    simulationDistance: String(profile.performance.simulationDistance),
    entityDistanceScaling: (profile.performance.entityDistance / 100).toFixed(2),
    graphicsMode: String(graphicsMode),
    ao: String(aoCode),
    particles: String(particlesCode),
    enableVsync: String(Boolean(profile.performance.vsync)),
    maxFps: String(
      profile.performance.maxFps >= 260 ? 260 : profile.performance.maxFps
    ),
    guiScale: String(profile.minecraftSettings.guiScale),
    fov: ((profile.minecraftSettings.fov - 70) / 40).toFixed(2),
    gamma: (profile.minecraftSettings.gamma / 100).toFixed(2),
    fullscreen: String(Boolean(profile.minecraftSettings.fullscreen)),
    rawMouseInput: String(Boolean(profile.minecraftSettings.rawInput)),
    overrideWidth: String(profile.minecraftSettings.width),
    overrideHeight: String(profile.minecraftSettings.height),
  };
}

/**
 * Reads in-game settings from Minecraft's options.txt back into the profile
 * so in-game changes (graphics, FOV, render distance, fullscreen, etc.) persist
 * in the launcher UI instead of being forgotten or reverted.
 */
export function importOptionsTxtIntoProfile(profile: ClientProfile): ClientProfile {
  const optionsTxtPath = path.join(getProfileDir(profile.id), 'options.txt');
  if (!fs.existsSync(optionsTxtPath)) return profile;

  try {
    const map = parseOptionsTxt(fs.readFileSync(optionsTxtPath, 'utf-8'));
    if (map.size === 0) return profile;

    const perf = { ...profile.performance };
    const mc = { ...profile.minecraftSettings };

    const clamp = (n: number, min: number, max: number) =>
      Math.min(max, Math.max(min, n));

    const num = (key: string): number | null => {
      const raw = map.get(key);
      if (raw === undefined) return null;
      const parsed = Number.parseFloat(raw);
      return Number.isFinite(parsed) ? parsed : null;
    };

    const boolVal = (key: string): boolean | null => {
      const raw = map.get(key);
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      return null;
    };

    const rd = num('renderDistance');
    if (rd !== null) perf.renderDistance = clamp(Math.round(rd), 2, 32);

    const sd = num('simulationDistance');
    if (sd !== null) perf.simulationDistance = clamp(Math.round(sd), 5, 32);

    const eds = num('entityDistanceScaling');
    if (eds !== null) perf.entityDistance = clamp(Math.round(eds * 100), 50, 500);

    const gm = num('graphicsMode');
    if (gm !== null) {
      perf.graphicsQuality = gm === 0 ? 'fast' : gm === 1 ? 'fancy' : 'fabulous';
    }

    const ao = num('ao');
    if (ao !== null) {
      perf.smoothLighting = ao === 0 ? 'off' : ao === 1 ? 'minimum' : 'maximum';
    }

    const pt = num('particles');
    if (pt !== null) {
      perf.particles = pt === 0 ? 'all' : pt === 1 ? 'decreased' : 'minimal';
    }

    const vs = boolVal('enableVsync');
    if (vs !== null) perf.vsync = vs;

    const mf = num('maxFps');
    if (mf !== null) perf.maxFps = clamp(Math.round(mf), 30, 260);

    const gs = num('guiScale');
    if (gs !== null) mc.guiScale = clamp(Math.round(gs), 0, 4) as 0 | 1 | 2 | 3 | 4;

    const fov = num('fov');
    if (fov !== null) mc.fov = clamp(Math.round(70 + fov * 40), 30, 120);

    const gamma = num('gamma');
    if (gamma !== null) mc.gamma = clamp(Math.round(gamma * 100), 0, 500);

    const fsFlag = boolVal('fullscreen');
    if (fsFlag !== null) mc.fullscreen = fsFlag;

    const rawIn = boolVal('rawMouseInput');
    if (rawIn !== null) mc.rawInput = rawIn;

    const ow = num('overrideWidth');
    if (ow !== null && ow >= 320) mc.width = Math.round(ow);

    const oh = num('overrideHeight');
    if (oh !== null && oh >= 240) mc.height = Math.round(oh);

    return {
      ...profile,
      performance: perf,
      minecraftSettings: mc,
    };
  } catch {
    return profile;
  }
}

/**
 * Registers any .jar or .jar.disabled mods dropped directly into the profile's
 * mods directory so they stay tracked and never get overwritten or lost.
 */
export function reconcileProfileModsFromDisk(profile: ClientProfile): ClientProfile {
  const modsDir = getProfileModsDir(profile.id);
  if (!fs.existsSync(modsDir)) return profile;

  const knownFiles = new Set<string>();
  for (const m of profile.mods) {
    knownFiles.add(m.fileName.toLowerCase());
    knownFiles.add(`${m.fileName.toLowerCase()}.disabled`);
  }

  const discovered = [...profile.mods];
  let changed = false;

  for (const entry of fs.readdirSync(modsDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    const isDisabled = lower.endsWith('.jar.disabled');
    const isJar = lower.endsWith('.jar') || isDisabled;
    if (!isJar) continue;

    const cleanFileName = isDisabled
      ? entry.name.slice(0, -'.disabled'.length)
      : entry.name;

    if (
      knownFiles.has(lower) ||
      knownFiles.has(cleanFileName.toLowerCase())
    ) {
      continue;
    }

    const fullPath = path.join(modsDir, entry.name);
    const stat = fs.statSync(fullPath);
    const cleanSlug = cleanFileName
      .replace(/\.jar$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');

    discovered.push({
      projectId: `local-${cleanSlug}`,
      slug: cleanSlug,
      title: cleanFileName.replace(/\.jar$/i, ''),
      author: 'Local Mod',
      description: 'Detected in profile mods directory.',
      iconUrl: '',
      versionId: 'local-file',
      versionNumber: profile.mcVersion,
      fileName: cleanFileName,
      fileSize: stat.size,
      sha512: '',
      downloadUrl: '',
      gameVersions: [profile.mcVersion],
      loaders: ['fabric'],
      enabled: !isDisabled,
      installedAt: stat.mtime.toISOString(),
      dependencies: [],
      isAutoDependency: false,
      updateAvailable: null,
    });
    knownFiles.add(cleanFileName.toLowerCase());
    changed = true;
  }

  return changed ? { ...profile, mods: discovered } : profile;
}

export function syncProfileFiles(
  profile: ClientProfile,
  opts: { syncManagedOptions?: boolean } = {}
): {
  optionsTxtPath: string;
  configPath: string;
} {
  ensureProfileDirectories(profile.id);
  const profileDir = getProfileDir(profile.id);
  const configDir = getProfileConfigDir(profile.id);

  // Losslessly merge/preserve Minecraft options.txt so in-game settings,
  // resourcePacks, keybinds, sound volumes, and language are NEVER wiped!
  const optionsTxtPath = path.join(profileDir, 'options.txt');
  const existed = fs.existsSync(optionsTxtPath);
  let originalContent = '';
  let optionsMap = new Map<string, string>();
  if (existed) {
    try {
      originalContent = fs.readFileSync(optionsTxtPath, 'utf-8');
      optionsMap = parseOptionsTxt(originalContent);
    } catch {
      optionsMap = new Map<string, string>();
    }
  }

  if (!optionsMap.has('version')) {
    optionsMap.set('version', '4189');
  }

  const managed = buildManagedOptionsMap(profile);
  const shouldOverwriteManaged = Boolean(opts.syncManagedOptions) || !existed;
  for (const [key, val] of Object.entries(managed)) {
    if (shouldOverwriteManaged || !optionsMap.has(key)) {
      optionsMap.set(key, val);
    }
  }

  const nextContent = serializeOptionsTxt(optionsMap);
  if (!existed || nextContent !== originalContent) {
    writeFileAtomic(optionsTxtPath, nextContent);
  }

  // Write AM CLIENT Fabric config JSON without disturbing other mod configs in config/
  const configPath = path.join(configDir, 'amclient.json');
  const configPayload = {
    schemaVersion: 2,
    profileId: profile.id,
    mcVersion: profile.mcVersion,
    fabricLoader: profile.fabricVersion,
    modules: profile.modules,
    hudElements: profile.hudElements,
    crosshair: profile.crosshair,
    scoreboard: profile.scoreboard,
    keybinds: profile.keybinds,
    performance: profile.performance,
  };
  writeFileAtomic(configPath, JSON.stringify(configPayload, null, 2));

  return { optionsTxtPath, configPath };
}

export function validateImageDataUrl(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') {
    throw new Error('Invalid image payload.');
  }
  const trimmed = value.trim();
  if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    throw new Error('Image must be a valid PNG, JPEG, WEBP, or GIF upload.');
  }
  if (trimmed.length > 3 * 1024 * 1024) {
    throw new Error('Image exceeds maximum allowed size (2 MB).');
  }
  return trimmed;
}

function syncActiveAccountOnState(state: ClientAppState): ClientAppState {
  const accounts = Array.isArray(state.accounts) ? state.accounts : [];
  const active =
    (state.activeAccountId
      ? accounts.find((a) => a.id === state.activeAccountId)
      : null) || null;
  state.accounts = accounts;
  state.activeAccountId = active ? active.id : null;
  state.account = active;
  return state;
}

function createInitialState(): ClientAppState {
  const competitive = createDefaultProfile(
    'pvp-1-21-4',
    'Competitive PvP 1.21.4',
    '1.21.4',
    '0.16.10',
    'cyan'
  );
  const survival = createDefaultProfile(
    'fabric-plus-1-21-1',
    'Fabric Optimization 1.21.1',
    '1.21.1',
    '0.16.10',
    'violet'
  );
  survival.ramMb = 6144;
  survival.performance.renderDistance = 16;

  ensureProfileDirectories(competitive.id);
  ensureProfileDirectories(survival.id);
  syncProfileFiles(competitive);
  syncProfileFiles(survival);

  return {
    activeProfileId: competitive.id,
    profiles: [competitive, survival],
    servers: [],
    activeServerId: null,
    account: null,
    accounts: [],
    activeAccountId: null,
    settings: structuredClone(DEFAULT_LAUNCHER_SETTINGS),
  };
}

export function loadState(): ClientAppState {
  ensureDir(DATA_ROOT);
  ensureDir(PROFILES_ROOT);

  if (!fs.existsSync(STATE_FILE)) {
    const initial = createInitialState();
    saveState(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ClientAppState>;
    if (!parsed.profiles || parsed.profiles.length === 0) {
      const initial = createInitialState();
      saveState(initial);
      return initial;
    }

    const hydratedProfiles = parsed.profiles.map((p) => {
      ensureProfileDirectories(p.id);
      const withDiskMods = reconcileProfileModsFromDisk(p);
      return importOptionsTxtIntoProfile(withDiskMods);
    });

    // Migrate legacy single-account state to multi-account list
    let accounts: AccountSession[] = Array.isArray(parsed.accounts)
      ? parsed.accounts.map((acc) => ({
          ...acc,
          id: acc.id || `${acc.type}-${acc.uuid || acc.username}`,
        }))
      : [];

    let activeAccountId = parsed.activeAccountId ?? null;
    if (accounts.length === 0 && parsed.account) {
      const migrated: AccountSession = {
        ...parsed.account,
        id:
          parsed.account.id ||
          `${parsed.account.type}-${parsed.account.uuid || parsed.account.username}`,
      };
      accounts = [migrated];
      activeAccountId = migrated.id;
    }

    const hydratedServers: ServerInstance[] = Array.isArray(parsed.servers)
      ? parsed.servers.map((srv) => ({
          ...srv,
          software: srv.software || srv.config?.engine || 'fabric',
          softwareVersion: srv.softwareVersion || srv.config?.softwareVersion || 'latest',
          linkedProfileId: srv.linkedProfileId ?? null,
          iconVariant: srv.iconVariant || 'emerald',
          config: {
            ...structuredClone(DEFAULT_SERVER_CONFIG),
            ...(srv.config || {}),
            engine: srv.config?.engine || srv.software || 'fabric',
            softwareVersion:
              srv.config?.softwareVersion || srv.softwareVersion || 'latest',
          },
          mods: Array.isArray(srv.mods) ? srv.mods : [],
        }))
      : [];

    const activeServerId =
      parsed.activeServerId && hydratedServers.some((s) => s.id === parsed.activeServerId)
        ? parsed.activeServerId
        : hydratedServers[0]?.id ?? null;

    const merged: ClientAppState = syncActiveAccountOnState({
      activeProfileId: parsed.activeProfileId || hydratedProfiles[0].id,
      profiles: hydratedProfiles,
      servers: hydratedServers,
      activeServerId,
      account: null,
      accounts,
      activeAccountId,
      settings: {
        ...structuredClone(DEFAULT_LAUNCHER_SETTINGS),
        ...(parsed.settings || {}),
      },
    });

    return merged;
  } catch {
    const initial = createInitialState();
    saveState(initial);
    return initial;
  }
}

export function saveState(state: ClientAppState): void {
  ensureDir(DATA_ROOT);
  const normalized = syncActiveAccountOnState(state);
  writeFileAtomic(STATE_FILE, JSON.stringify(normalized, null, 2));
}

export function getActiveProfile(state: ClientAppState): ClientProfile {
  return (
    state.profiles.find((p) => p.id === state.activeProfileId) ||
    state.profiles[0]
  );
}

export function updateProfileInState(
  profileId: string,
  updater: (p: ClientProfile) => ClientProfile,
  syncOpts: { syncManagedOptions?: boolean } = {}
): ClientProfile | null {
  const state = loadState();
  const idx = state.profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return null;

  const updated = updater({
    ...state.profiles[idx],
    updatedAt: new Date().toISOString(),
  });
  state.profiles[idx] = updated;
  saveState(state);
  syncProfileFiles(updated, syncOpts);
  return updated;
}

export function createProfileInState(profile: ClientProfile): ClientProfile {
  ensureProfileDirectories(profile.id);
  syncProfileFiles(profile, { syncManagedOptions: true });
  const state = loadState();
  state.profiles.push(profile);
  state.activeProfileId = profile.id;
  saveState(state);
  return profile;
}

export function duplicateProfileInState(
  sourceId: string,
  newName?: string
): ClientProfile | null {
  const state = loadState();
  const source = state.profiles.find((p) => p.id === sourceId);
  if (!source) return null;

  const newId = `profile-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const clone: ClientProfile = {
    ...structuredClone(source),
    id: newId,
    name: newName?.trim() || `${source.name} (Copy)`,
    gameDir: `am_client_data/profiles/${newId}`,
    createdAt: now,
    updatedAt: now,
    lastLaunchedAt: null,
  };

  ensureProfileDirectories(newId);

  const srcDir = getProfileDir(source.id);
  const dstDir = getProfileDir(newId);
  copyDirRecursive(path.join(srcDir, 'mods'), path.join(dstDir, 'mods'));
  copyDirRecursive(path.join(srcDir, 'config'), path.join(dstDir, 'config'));
  copyDirRecursive(path.join(srcDir, 'resourcepacks'), path.join(dstDir, 'resourcepacks'));
  copyDirRecursive(path.join(srcDir, 'shaderpacks'), path.join(dstDir, 'shaderpacks'));

  const srcOptions = path.join(srcDir, 'options.txt');
  const dstOptions = path.join(dstDir, 'options.txt');
  if (fs.existsSync(srcOptions)) {
    fs.copyFileSync(srcOptions, dstOptions);
  }

  state.profiles.push(clone);
  state.activeProfileId = newId;
  saveState(state);
  syncProfileFiles(clone, { syncManagedOptions: false });
  return clone;
}

export function deleteProfileInState(profileId: string): ClientAppState | null {
  const state = loadState();
  if (state.profiles.length <= 1) return null;
  const exists = state.profiles.some((p) => p.id === profileId);
  if (!exists) return null;

  state.profiles = state.profiles.filter((p) => p.id !== profileId);
  if (state.activeProfileId === profileId) {
    state.activeProfileId = state.profiles[0].id;
  }

  const profileDir = getProfileDir(profileId);
  if (fs.existsSync(profileDir)) {
    fs.rmSync(profileDir, { recursive: true, force: true });
  }

  saveState(state);
  return state;
}

export function updateSettingsInState(
  patch: Partial<LauncherSettings>
): LauncherSettings {
  const state = loadState();
  state.settings = { ...state.settings, ...patch };
  saveState(state);
  return state.settings;
}

export function upsertAccountInState(account: AccountSession): ClientAppState {
  const state = loadState();
  const existingIdx = state.accounts.findIndex((a) => a.id === account.id);
  if (existingIdx >= 0) {
    const existing = state.accounts[existingIdx];
    state.accounts[existingIdx] = {
      ...account,
      customAvatarUrl:
        account.customAvatarUrl !== undefined
          ? account.customAvatarUrl
          : existing.customAvatarUrl ?? null,
    };
  } else {
    state.accounts.push(account);
  }
  state.activeAccountId = account.id;
  saveState(state);
  return loadState();
}

export function switchActiveAccountInState(
  accountId: string
): ClientAppState | null {
  const state = loadState();
  if (!state.accounts.some((a) => a.id === accountId)) {
    return null;
  }
  state.activeAccountId = accountId;
  saveState(state);
  return loadState();
}

export function deleteAccountInState(
  accountId: string
): ClientAppState | null {
  const state = loadState();
  if (!state.accounts.some((a) => a.id === accountId)) {
    return null;
  }
  state.accounts = state.accounts.filter((a) => a.id !== accountId);
  if (state.activeAccountId === accountId) {
    state.activeAccountId = state.accounts[0]?.id || null;
  }
  saveState(state);
  return loadState();
}

export function updateAccountAvatarInState(
  accountId: string,
  customAvatarUrl: string | null
): ClientAppState | null {
  const state = loadState();
  const idx = state.accounts.findIndex((a) => a.id === accountId);
  if (idx === -1) return null;
  state.accounts[idx] = {
    ...state.accounts[idx],
    customAvatarUrl,
  };
  saveState(state);
  return loadState();
}

export function setAccountInState(account: AccountSession | null): void {
  if (account) {
    upsertAccountInState(account);
    return;
  }
  const state = loadState();
  state.activeAccountId = null;
  state.account = null;
  saveState(state);
}

export function computeDirSizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += computeDirSizeBytes(full);
    } else if (entry.isFile()) {
      total += fs.statSync(full).size;
    }
  }
  return total;
}
