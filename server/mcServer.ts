import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import JSZip from 'jszip';
import type {
  LocalServerStatus,
  ServerConfig,
  ServerInstance,
  ServerModEntry,
  ServerSoftware,
  ServerSoftwareInfo,
  ServerSoftwareVersionsResponse,
} from '../src/types/client.ts';
import { DEFAULT_SERVER_CONFIG } from '../src/data/defaults.ts';
import {
  DATA_ROOT,
  getProfileModsDir,
  loadState,
  saveState,
  updateProfileInState,
} from './store.ts';
import { findBestJavaRuntime } from './minecraftLauncher.ts';
import { APP_VERSION } from '../src/utils/version.ts';

const SERVERS_ROOT = path.join(DATA_ROOT, 'servers');
const USER_AGENT = `AM-CLIENT/${APP_VERSION} (https://github.com/amirKINGOVER/AM-client)`;

const ALLOWED_SERVER_HOSTS = new Set([
  'piston-data.mojang.com',
  'piston-meta.mojang.com',
  'launchermeta.mojang.com',
  'launcher.mojang.com',
  'meta.fabricmc.net',
  'maven.fabricmc.net',
  'meta.quiltmc.org',
  'maven.quiltmc.org',
  'files.minecraftforge.net',
  'maven.minecraftforge.net',
  'maven.neoforged.net',
  'fill.papermc.io',
  'fill-data.papermc.io',
  'api.purpurmc.org',
]);

export const SERVER_SOFTWARE_CATALOG: ServerSoftwareInfo[] = [
  {
    id: 'paper',
    name: 'Paper',
    category: 'plugin',
    description: 'High-performance plugin server (Spigot/Bukkit compatible) via PaperMC v3.',
    supportsMods: false,
    supportsPlugins: true,
  },
  {
    id: 'purpur',
    name: 'Purpur',
    category: 'plugin',
    description: 'Feature-rich fork of Paper with extra gameplay & optimization toggles.',
    supportsMods: false,
    supportsPlugins: true,
  },
  {
    id: 'fabric',
    name: 'Fabric',
    category: 'modded',
    description: 'Lightweight modern mod loader — ideal for AM CLIENT Fabric modpacks.',
    supportsMods: true,
    supportsPlugins: false,
  },
  {
    id: 'quilt',
    name: 'Quilt',
    category: 'modded',
    description: 'Open Fabric-compatible mod loader with modern tooling.',
    supportsMods: true,
    supportsPlugins: false,
  },
  {
    id: 'forge',
    name: 'Forge',
    category: 'modded',
    description: 'Classic Minecraft mod loader for large modpacks.',
    supportsMods: true,
    supportsPlugins: false,
  },
  {
    id: 'neoforge',
    name: 'NeoForge',
    category: 'modded',
    description: 'Modern community fork of Forge for 1.20.4+ modpacks.',
    supportsMods: true,
    supportsPlugins: false,
  },
  {
    id: 'vanilla',
    name: 'Vanilla',
    category: 'vanilla',
    description: 'Official unmodified Mojang Minecraft Java server.',
    supportsMods: false,
    supportsPlugins: false,
  },
  {
    id: 'folia',
    name: 'Folia',
    category: 'plugin',
    description: 'Regionized multithreaded Paper fork for high player counts.',
    supportsMods: false,
    supportsPlugins: true,
  },
  {
    id: 'velocity',
    name: 'Velocity',
    category: 'proxy',
    description: 'Modern high-speed proxy server for linking multiple Minecraft servers.',
    supportsMods: false,
    supportsPlugins: true,
  },
  {
    id: 'waterfall',
    name: 'Waterfall',
    category: 'proxy',
    description: 'Legacy BungeeCord-compatible proxy server maintained by PaperMC.',
    supportsMods: false,
    supportsPlugins: true,
  },
];

const VALID_SOFTWARE_IDS = new Set<ServerSoftware>(
  SERVER_SOFTWARE_CATALOG.map((s) => s.id)
);

const CLIENT_ONLY_MOD_SLUGS = new Set([
  'sodium',
  'iris',
  'indium',
  'modmenu',
  'entityculling',
  'immediatelyfast',
  'dynamic-fps',
  'reeses-sodium-options',
  'sodium-extra',
  'continuity',
  'lambdynamiclights',
  'cit-resewn',
  'betterf3',
  'zoomify',
  'ok-zoomer',
  'litematica',
  'mouse-tweaks',
  'appleskin',
  'xaeros-minimap',
  'xaeros-world-map',
  'controlling',
  'searchables',
  'replaymod',
  'essential',
  'cull-leaves',
  'moreculling',
  'blur',
  'capes',
  'waveycapes',
  'skinlayers3d',
  '3dskinlayers',
  'sound-physics-remastered',
  'ambient-sounds',
  'presence-footsteps',
  'euphoria-patches',
  'polytone',
  'custom-hud',
]);

const MAX_LOG_LINES = 300;
const MAX_COMMAND_LENGTH = 256;

const versionsCache = new Map<
  string,
  { fetchedAt: number; data: ServerSoftwareVersionsResponse }
>();

let activeServerProc: ChildProcessWithoutNullStreams | null = null;
let cachedJavaLookup: {
  javaPath: string;
  checkedAt: number;
  result: { available: boolean; path: string; version: string | null; major: number };
} | null = null;
let exitHooksRegistered = false;

function registerProcessExitHooks(): void {
  if (exitHooksRegistered) return;
  exitHooksRegistered = true;
  const killActiveServer = () => {
    if (activeServerProc) {
      try {
        activeServerProc.kill('SIGTERM');
      } catch {
        // ignore shutdown error
      }
      activeServerProc = null;
    }
  };
  process.once('exit', killActiveServer);
  process.once('SIGINT', () => {
    killActiveServer();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    killActiveServer();
    process.exit(0);
  });
}

let serverState: LocalServerStatus = {
  state: 'stopped',
  serverId: null,
  profileId: null,
  profileName: null,
  mcVersion: null,
  engine: null,
  softwareVersion: null,
  port: null,
  pid: null,
  startedAt: null,
  javaAvailable: false,
  javaVersion: null,
  lanAddresses: [],
  publicAddress: null,
  logs: [],
  error: null,
  modsCopied: 0,
  modsSkipped: 0,
};

function appendLog(
  level: 'info' | 'warn' | 'error' | 'cmd',
  rawLine: string
): void {
  const line = String(rawLine || '').replace(/\r/g, '').trimEnd();
  if (!line) return;
  const ts = new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  serverState.logs.push({ ts, level, line: line.slice(0, 500) });
  if (serverState.logs.length > MAX_LOG_LINES) {
    serverState.logs.splice(0, serverState.logs.length - MAX_LOG_LINES);
  }
}

function sanitizePropValue(value: unknown, maxLen = 180): string {
  return String(value ?? '')
    .replace(/[\r\n\0]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeSoftware(value: unknown): ServerSoftware {
  const s = String(value || 'fabric').toLowerCase() as ServerSoftware;
  return VALID_SOFTWARE_IDS.has(s) ? s : 'fabric';
}

function isModdedSoftware(software: ServerSoftware): boolean {
  return (
    software === 'fabric' ||
    software === 'quilt' ||
    software === 'forge' ||
    software === 'neoforge'
  );
}

function isPluginSoftware(software: ServerSoftware): boolean {
  return (
    software === 'paper' ||
    software === 'purpur' ||
    software === 'folia' ||
    software === 'velocity' ||
    software === 'waterfall'
  );
}

function isAllowedServerDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_SERVER_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function getSafeServerDir(id: string): string {
  const safeId = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new Error('Invalid server ID.');
  }
  const resolved = path.resolve(SERVERS_ROOT, safeId);
  if (!resolved.startsWith(SERVERS_ROOT + path.sep)) {
    throw new Error('Invalid server directory path.');
  }
  return resolved;
}

function getServerModsDir(serverId: string, software: ServerSoftware): string {
  const folder = isPluginSoftware(software) ? 'plugins' : 'mods';
  return path.join(getSafeServerDir(serverId), folder);
}

function getDetectedLanAddresses(): string[] {
  const out: string[] = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal && iface.address) {
        out.push(iface.address);
      }
    }
  }
  return out;
}

function clampPort(value: unknown, fallback = 25565): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1024, Math.min(65535, n));
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeServerConfig(
  base: ServerConfig,
  patch: Partial<ServerConfig>
): ServerConfig {
  const gamemodes: ServerConfig['gamemode'][] = [
    'survival',
    'creative',
    'adventure',
    'spectator',
  ];
  const diffs: ServerConfig['difficulty'][] = [
    'peaceful',
    'easy',
    'normal',
    'hard',
  ];
  const tunnels: ServerConfig['tunnelProvider'][] = [
    'playit',
    'playhosting',
    'none',
  ];

  return {
    engine: patch.engine !== undefined ? normalizeSoftware(patch.engine) : base.engine,
    softwareVersion:
      patch.softwareVersion !== undefined
        ? sanitizePropValue(patch.softwareVersion, 64) || 'latest'
        : base.softwareVersion || 'latest',
    port: patch.port !== undefined ? clampPort(patch.port, base.port) : base.port,
    maxPlayers:
      patch.maxPlayers !== undefined
        ? clampInt(patch.maxPlayers, 1, 500, base.maxPlayers)
        : base.maxPlayers,
    gamemode:
      patch.gamemode && gamemodes.includes(patch.gamemode)
        ? patch.gamemode
        : base.gamemode,
    difficulty:
      patch.difficulty && diffs.includes(patch.difficulty)
        ? patch.difficulty
        : base.difficulty,
    viewDistance:
      patch.viewDistance !== undefined
        ? clampInt(patch.viewDistance, 4, 32, base.viewDistance)
        : base.viewDistance,
    motd:
      patch.motd !== undefined
        ? sanitizePropValue(patch.motd, 120) || base.motd
        : base.motd,
    onlineMode: patch.onlineMode !== undefined ? Boolean(patch.onlineMode) : base.onlineMode,
    pvp: patch.pvp !== undefined ? Boolean(patch.pvp) : base.pvp,
    whitelist: patch.whitelist !== undefined ? Boolean(patch.whitelist) : base.whitelist,
    hardcore: patch.hardcore !== undefined ? Boolean(patch.hardcore) : base.hardcore,
    spawnProtection:
      patch.spawnProtection !== undefined
        ? clampInt(patch.spawnProtection, 0, 64, base.spawnProtection)
        : base.spawnProtection,
    ramMb:
      patch.ramMb !== undefined
        ? clampInt(patch.ramMb, 512, 32768, base.ramMb)
        : base.ramMb,
    jvmArgs:
      patch.jvmArgs !== undefined
        ? sanitizePropValue(patch.jvmArgs, 400)
        : base.jvmArgs,
    eulaAccepted:
      patch.eulaAccepted !== undefined ? Boolean(patch.eulaAccepted) : base.eulaAccepted,
    skipClientOnlyMods:
      patch.skipClientOnlyMods !== undefined
        ? Boolean(patch.skipClientOnlyMods)
        : base.skipClientOnlyMods,
    tunnelProvider:
      patch.tunnelProvider && tunnels.includes(patch.tunnelProvider)
        ? patch.tunnelProvider
        : base.tunnelProvider,
    customPublicAddress:
      patch.customPublicAddress !== undefined
        ? sanitizePropValue(patch.customPublicAddress, 120)
        : base.customPublicAddress,
  };
}

function buildServerPropertiesContent(cfg: ServerConfig): string {
  return [
    '# Generated by AM CLIENT 2.0 Launch Server',
    `server-port=${cfg.port}`,
    `query.port=${cfg.port}`,
    `motd=${sanitizePropValue(cfg.motd, 120)}`,
    `gamemode=${cfg.gamemode}`,
    `difficulty=${cfg.difficulty}`,
    `max-players=${cfg.maxPlayers}`,
    `view-distance=${cfg.viewDistance}`,
    `online-mode=${cfg.onlineMode}`,
    `pvp=${cfg.pvp}`,
    `white-list=${cfg.whitelist}`,
    `hardcore=${cfg.hardcore}`,
    `spawn-protection=${cfg.spawnProtection}`,
    'enable-command-block=true',
    'level-name=world',
    'level-type=minecraft\\:normal',
    'allow-flight=true',
    'sync-chunk-writes=true',
    '',
  ].join('\n');
}

function isLikelyClientOnlyMod(slug: string, fileName: string): boolean {
  const s = (slug || '').toLowerCase();
  const f = (fileName || '').toLowerCase();
  if (CLIENT_ONLY_MOD_SLUGS.has(s)) return true;
  for (const key of CLIENT_ONLY_MOD_SLUGS) {
    if (
      f.startsWith(`${key}-`) ||
      f.startsWith(`${key}_`) ||
      f.includes(`-${key}-`)
    ) {
      return true;
    }
  }
  return false;
}

function validateSafeJvmArgs(raw: string): string[] {
  const blockedPrefixes = [
    '-xms',
    '-xmx',
    '-jar',
    '-cp',
    '-classpath',
    '-javaagent',
    '-agentlib',
    '-agentpath',
  ];
  return String(raw || '')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => {
      if (!t.startsWith('-')) return false;
      if (/[;&|`$<>()"'^%]/.test(t)) return false;
      const lower = t.toLowerCase();
      return !blockedPrefixes.some((p) => lower === p || lower.startsWith(p));
    })
    .slice(0, 24);
}

async function fetchBufferWithAllowlist(url: string): Promise<Buffer> {
  if (!isAllowedServerDownloadUrl(url)) {
    throw new Error(`Blocked untrusted server download URL: ${url}`);
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Failed downloading from official host (${res.status}).`);
  }
  if (res.url && !isAllowedServerDownloadUrl(res.url)) {
    throw new Error('Blocked untrusted redirect host during server download.');
  }
  return Buffer.from(await res.arrayBuffer());
}

async function fetchJsonWithAllowlist<T>(url: string): Promise<T> {
  const buf = await fetchBufferWithAllowlist(url);
  return JSON.parse(buf.toString('utf-8')) as T;
}

// ============================================================
// LIVE SERVER SOFTWARE & BUILD VERSION CATALOG
// ============================================================

export function getServerSoftwareCatalog(): ServerSoftwareInfo[] {
  return SERVER_SOFTWARE_CATALOG;
}

function flattenPaperVersions(versionGroups: Record<string, string[]>): string[] {
  const list: string[] = [];
  for (const arr of Object.values(versionGroups || {})) {
    if (Array.isArray(arr)) {
      for (const v of arr) {
        if (typeof v === 'string' && !list.includes(v)) list.push(v);
      }
    }
  }
  return list;
}

export async function getServerSoftwareVersions(
  rawSoftware: string,
  requestedMcVersion?: string
): Promise<ServerSoftwareVersionsResponse> {
  const software = normalizeSoftware(rawSoftware);
  const cacheKey = `${software}::${requestedMcVersion || ''}`;
  const cached = versionsCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60_000) {
    return cached.data;
  }

  let data: ServerSoftwareVersionsResponse;
  try {
    if (software === 'paper' || software === 'folia' || software === 'velocity' || software === 'waterfall') {
      const projectMeta = await fetchJsonWithAllowlist<{
        versions: Record<string, string[]>;
      }>(`https://fill.papermc.io/v3/projects/${software}`);
      const mcVersions = flattenPaperVersions(projectMeta.versions);
      const selectedMc =
        requestedMcVersion && mcVersions.includes(requestedMcVersion)
          ? requestedMcVersion
          : mcVersions.find((v) => !v.includes('rc') && !v.includes('SNAPSHOT')) ||
            mcVersions[0] ||
            '1.21.4';
      let builds: ServerSoftwareVersionsResponse['builds'] = [];
      try {
        const buildList = await fetchJsonWithAllowlist<
          Array<{ id: number; channel?: string }>
        >(`https://fill.papermc.io/v3/projects/${software}/versions/${encodeURIComponent(selectedMc)}/builds`);
        builds = (Array.isArray(buildList) ? buildList : [])
          .slice(0, 30)
          .map((b) => ({
            id: String(b.id),
            label: `Build #${b.id}${b.channel === 'STABLE' ? ' (Stable)' : b.channel ? ` (${b.channel})` : ''}`,
            stable: b.channel === 'STABLE',
          }));
      } catch {
        builds = [{ id: 'latest', label: 'Latest Build', stable: true }];
      }
      data = { software, mcVersions, selectedMcVersion: selectedMc, builds };
    } else if (software === 'purpur') {
      const meta = await fetchJsonWithAllowlist<{ versions: string[] }>(
        'https://api.purpurmc.org/v2/purpur'
      );
      const mcVersions = [...(meta.versions || [])].reverse();
      const selectedMc =
        requestedMcVersion && mcVersions.includes(requestedMcVersion)
          ? requestedMcVersion
          : mcVersions[0] || '1.21.4';
      let builds: ServerSoftwareVersionsResponse['builds'] = [];
      try {
        const bData = await fetchJsonWithAllowlist<{
          builds: { latest?: string; all?: string[] };
        }>(`https://api.purpurmc.org/v2/purpur/${encodeURIComponent(selectedMc)}`);
        const all = [...(bData.builds?.all || [])].reverse().slice(0, 30);
        builds = all.map((id) => ({
          id,
          label: `Build #${id}${id === bData.builds?.latest ? ' (Latest)' : ''}`,
          stable: true,
        }));
      } catch {
        builds = [{ id: 'latest', label: 'Latest Build', stable: true }];
      }
      data = { software, mcVersions, selectedMcVersion: selectedMc, builds };
    } else if (software === 'fabric') {
      const [games, loaders] = await Promise.all([
        fetchJsonWithAllowlist<Array<{ version: string; stable: boolean }>>(
          'https://meta.fabricmc.net/v2/versions/game'
        ),
        fetchJsonWithAllowlist<Array<{ version: string; stable: boolean }>>(
          'https://meta.fabricmc.net/v2/versions/loader'
        ),
      ]);
      const mcVersions = games.filter((g) => g.stable).map((g) => g.version).slice(0, 60);
      const selectedMc =
        requestedMcVersion && mcVersions.includes(requestedMcVersion)
          ? requestedMcVersion
          : mcVersions[0] || '1.21.4';
      const builds = loaders.slice(0, 30).map((l) => ({
        id: l.version,
        label: `Loader ${l.version}${l.stable ? ' (Stable)' : ' (Beta)'}`,
        stable: l.stable,
      }));
      data = { software, mcVersions, selectedMcVersion: selectedMc, builds };
    } else if (software === 'quilt') {
      const [games, loaders] = await Promise.all([
        fetchJsonWithAllowlist<Array<{ version: string; stable: boolean }>>(
          'https://meta.quiltmc.org/v3/versions/game'
        ),
        fetchJsonWithAllowlist<Array<{ version: string }>>(
          'https://meta.quiltmc.org/v3/versions/loader'
        ),
      ]);
      const mcVersions = games.filter((g) => g.stable).map((g) => g.version).slice(0, 60);
      const selectedMc =
        requestedMcVersion && mcVersions.includes(requestedMcVersion)
          ? requestedMcVersion
          : mcVersions[0] || '1.21.4';
      const builds = loaders.slice(0, 30).map((l) => ({
        id: l.version,
        label: `Loader ${l.version}${!l.version.includes('beta') ? ' (Stable)' : ''}`,
        stable: !l.version.includes('beta'),
      }));
      data = { software, mcVersions, selectedMcVersion: selectedMc, builds };
    } else if (software === 'forge') {
      const promo = await fetchJsonWithAllowlist<{
        promos: Record<string, string>;
      }>('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
      const byMc = new Map<string, Array<{ id: string; label: string; stable: boolean }>>();
      for (const [key, forgeVer] of Object.entries(promo.promos || {})) {
        const m = key.match(/^(\d+\.\d+(?:\.\d+)?)-(recommended|latest)$/);
        if (!m) continue;
        const mc = m[1];
        const kind = m[2];
        const arr = byMc.get(mc) || [];
        arr.push({
          id: forgeVer,
          label: `Forge ${forgeVer} (${kind})`,
          stable: kind === 'recommended',
        });
        byMc.set(mc, arr);
      }
      const mcVersions = [...byMc.keys()].reverse();
      const selectedMc =
        requestedMcVersion && byMc.has(requestedMcVersion)
          ? requestedMcVersion
          : mcVersions[0] || '1.21.4';
      data = {
        software,
        mcVersions,
        selectedMcVersion: selectedMc,
        builds: byMc.get(selectedMc) || [{ id: 'latest', label: 'Latest', stable: true }],
        note: 'Forge servers download the official Forge installer JAR (run --installServer on first launch).',
      };
    } else if (software === 'neoforge') {
      const meta = await fetchJsonWithAllowlist<{ versions: string[] }>(
        'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge'
      );
      const versions = [...(meta.versions || [])].reverse().filter((v) => !v.startsWith('0.'));
      const mcMap = new Map<string, Array<{ id: string; label: string; stable: boolean }>>();
      for (const nv of versions.slice(0, 200)) {
        const m = nv.match(/^(\d+)\.(\d+)\./);
        if (!m) continue;
        const mc = `1.${m[1]}.${m[2]}`;
        const arr = mcMap.get(mc) || [];
        arr.push({
          id: nv,
          label: `NeoForge ${nv}${!nv.includes('beta') ? ' (Stable)' : ''}`,
          stable: !nv.includes('beta'),
        });
        mcMap.set(mc, arr);
      }
      const mcVersions = [...mcMap.keys()];
      const selectedMc =
        requestedMcVersion && mcMap.has(requestedMcVersion)
          ? requestedMcVersion
          : mcVersions[0] || '1.21.4';
      data = {
        software,
        mcVersions,
        selectedMcVersion: selectedMc,
        builds: (mcMap.get(selectedMc) || []).slice(0, 30),
        note: 'NeoForge downloads the official NeoForge installer JAR (run --installServer on first launch).',
      };
    } else {
      // Vanilla
      const manifest = await fetchJsonWithAllowlist<{
        versions: Array<{ id: string; type: string }>;
      }>('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
      const mcVersions = manifest.versions
        .filter((v) => v.type === 'release')
        .map((v) => v.id)
        .slice(0, 60);
      const selectedMc =
        requestedMcVersion && mcVersions.includes(requestedMcVersion)
          ? requestedMcVersion
          : mcVersions[0] || '1.21.4';
      data = {
        software: 'vanilla',
        mcVersions,
        selectedMcVersion: selectedMc,
        builds: [{ id: selectedMc, label: `Official ${selectedMc}`, stable: true }],
      };
    }
  } catch (err) {
    const fallbackMc = requestedMcVersion || '1.21.4';
    data = {
      software,
      mcVersions: ['1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4'],
      selectedMcVersion: fallbackMc,
      builds: [{ id: 'latest', label: 'Latest Stable', stable: true }],
      note:
        err instanceof Error
          ? `Using fallback version list (${err.message}).`
          : 'Using fallback version list.',
    };
  }

  versionsCache.set(cacheKey, { fetchedAt: Date.now(), data });
  return data;
}

// ============================================================
// DEDICATED PERSISTENT SERVER INSTANCES (CRUD + MODS)
// ============================================================

export function listServerInstances(): ServerInstance[] {
  const state = loadState();
  return state.servers || [];
}

export function getServerInstance(serverId: string): ServerInstance | null {
  const state = loadState();
  return (state.servers || []).find((s) => s.id === serverId) || null;
}

export function createServerInstance(input: {
  name: string;
  mcVersion: string;
  software: ServerSoftware;
  softwareVersion?: string;
  ramMb?: number;
  port?: number;
  motd?: string;
  iconVariant?: ServerInstance['iconVariant'];
  sourceProfileId?: string | null;
  eulaAccepted?: boolean;
}): ServerInstance {
  const state = loadState();
  const software = normalizeSoftware(input.software);
  const mcVersion = sanitizePropValue(input.mcVersion, 32) || '1.21.4';
  const softwareVersion = sanitizePropValue(input.softwareVersion, 64) || 'latest';
  const slug = String(input.name || 'server')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  const id = `srv-${slug || 'mc'}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();

  const port = clampPort(
    input.port ?? state.settings.defaultServerPort ?? 25565
  );
  const ramMb = clampInt(input.ramMb ?? 4096, 512, 32768, 4096);

  const server: ServerInstance = {
    id,
    name: sanitizePropValue(input.name, 64) || `Minecraft ${mcVersion} Server`,
    mcVersion,
    software,
    softwareVersion,
    linkedProfileId: input.sourceProfileId || null,
    iconVariant: input.iconVariant || 'emerald',
    createdAt: now,
    updatedAt: now,
    lastStartedAt: null,
    config: {
      ...structuredClone(DEFAULT_SERVER_CONFIG),
      engine: software,
      softwareVersion,
      port,
      ramMb,
      motd:
        sanitizePropValue(input.motd, 120) ||
        `${sanitizePropValue(input.name, 48) || 'AM CLIENT'} (${software.toUpperCase()} ${mcVersion})`,
      eulaAccepted: Boolean(input.eulaAccepted ?? state.settings.autoAcceptServerEula),
      tunnelProvider: state.settings.defaultTunnelProvider || 'playit',
    },
    mods: [],
  };

  const serverDir = getSafeServerDir(id);
  fs.mkdirSync(serverDir, { recursive: true });
  fs.mkdirSync(getServerModsDir(id, software), { recursive: true });

  state.servers = [...(state.servers || []), server];
  state.activeServerId = id;
  saveState(state);

  if (input.sourceProfileId && isModdedSoftware(software)) {
    importProfileModsToServer(id, input.sourceProfileId);
    return getServerInstance(id) || server;
  }

  return server;
}

export function updateServerInstance(
  serverId: string,
  patch: {
    name?: string;
    mcVersion?: string;
    software?: ServerSoftware;
    softwareVersion?: string;
    iconVariant?: ServerInstance['iconVariant'];
    config?: Partial<ServerConfig>;
  }
): ServerInstance | null {
  const state = loadState();
  const list = state.servers || [];
  const idx = list.findIndex((s) => s.id === serverId);
  if (idx === -1) return null;

  const existing = list[idx];
  const nextSoftware =
    patch.software !== undefined ? normalizeSoftware(patch.software) : existing.software;
  const nextSoftwareVersion =
    patch.softwareVersion !== undefined
      ? sanitizePropValue(patch.softwareVersion, 64) || 'latest'
      : existing.softwareVersion;
  const nextMc =
    patch.mcVersion !== undefined
      ? sanitizePropValue(patch.mcVersion, 32) || existing.mcVersion
      : existing.mcVersion;

  const nextConfig = sanitizeServerConfig(existing.config, {
    ...(patch.config || {}),
    engine: patch.config?.engine ?? nextSoftware,
    softwareVersion: patch.config?.softwareVersion ?? nextSoftwareVersion,
  });

  // Reset cached jar if software/version changed so next start downloads the selected version
  if (
    nextSoftware !== existing.software ||
    nextSoftwareVersion !== existing.softwareVersion ||
    nextMc !== existing.mcVersion
  ) {
    const dir = getSafeServerDir(serverId);
    const oldJar = path.join(dir, 'server-runtime.jar');
    if (fs.existsSync(oldJar)) {
      try {
        fs.unlinkSync(oldJar);
      } catch {
        // ignore
      }
    }
  }

  const updated: ServerInstance = {
    ...existing,
    name: patch.name !== undefined ? sanitizePropValue(patch.name, 64) || existing.name : existing.name,
    mcVersion: nextMc,
    software: nextSoftware,
    softwareVersion: nextSoftwareVersion,
    iconVariant: patch.iconVariant || existing.iconVariant,
    updatedAt: new Date().toISOString(),
    config: nextConfig,
  };

  list[idx] = updated;
  state.servers = list;
  saveState(state);
  return updated;
}

export function deleteServerInstance(serverId: string): boolean {
  const state = loadState();
  const list = state.servers || [];
  if (!list.some((s) => s.id === serverId)) return false;

  if (serverState.serverId === serverId && activeServerProc) {
    throw new Error('Stop this server before deleting it.');
  }

  state.servers = list.filter((s) => s.id !== serverId);
  if (state.activeServerId === serverId) {
    state.activeServerId = state.servers[0]?.id ?? null;
  }
  saveState(state);

  const dir = getSafeServerDir(serverId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return true;
}

export function importProfileModsToServer(
  serverId: string,
  profileId: string
): { copied: number; skipped: number; server: ServerInstance } {
  const state = loadState();
  const servers = state.servers || [];
  const srvIdx = servers.findIndex((s) => s.id === serverId);
  if (srvIdx === -1) throw new Error('Server not found.');
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile/Modpack not found.');

  const server = servers[srvIdx];
  const srcDir = getProfileModsDir(profileId);
  const dstDir = getServerModsDir(serverId, server.software);
  fs.mkdirSync(dstDir, { recursive: true });

  let copied = 0;
  let skipped = 0;
  const nextMods: ServerModEntry[] = [...server.mods];

  for (const mod of profile.mods) {
    if (!mod.enabled) {
      skipped += 1;
      continue;
    }
    if (
      server.config.skipClientOnlyMods &&
      isLikelyClientOnlyMod(mod.slug, mod.fileName)
    ) {
      skipped += 1;
      continue;
    }
    const safeName = path.basename(mod.fileName);
    const src = path.resolve(srcDir, safeName);
    const dst = path.resolve(dstDir, safeName);
    if (
      src.startsWith(srcDir + path.sep) &&
      dst.startsWith(dstDir + path.sep) &&
      fs.existsSync(src)
    ) {
      fs.copyFileSync(src, dst);
      if (!nextMods.some((m) => m.fileName.toLowerCase() === safeName.toLowerCase())) {
        nextMods.push({
          id: `smod-${Date.now().toString(36)}-${copied}`,
          projectId: mod.projectId,
          slug: mod.slug,
          title: mod.title,
          fileName: safeName,
          versionNumber: mod.versionNumber,
          sourceProfileId: profileId,
          enabled: true,
          addedAt: new Date().toISOString(),
          sandboxStatus: mod.sandboxStatus || 'unscanned',
        });
      }
      copied += 1;
    } else {
      skipped += 1;
    }
  }

  const updated: ServerInstance = {
    ...server,
    linkedProfileId: profileId,
    updatedAt: new Date().toISOString(),
    mods: nextMods,
  };
  servers[srvIdx] = updated;
  state.servers = servers;
  saveState(state);

  return { copied, skipped, server: updated };
}

export function toggleServerMod(serverId: string, modId: string): ServerInstance | null {
  const state = loadState();
  const servers = state.servers || [];
  const srvIdx = servers.findIndex((s) => s.id === serverId);
  if (srvIdx === -1) return null;

  const srv = servers[srvIdx];
  const modsDir = getServerModsDir(serverId, srv.software);
  const nextMods = srv.mods.map((m) => {
    if (m.id !== modId) return m;
    const safeName = path.basename(m.fileName);
    const enabledPath = path.resolve(modsDir, safeName);
    const disabledPath = path.resolve(modsDir, `${safeName}.disabled`);
    if (m.enabled) {
      if (enabledPath.startsWith(modsDir + path.sep) && fs.existsSync(enabledPath)) {
        fs.renameSync(enabledPath, disabledPath);
      }
    } else {
      if (disabledPath.startsWith(modsDir + path.sep) && fs.existsSync(disabledPath)) {
        fs.renameSync(disabledPath, enabledPath);
      }
    }
    return { ...m, enabled: !m.enabled };
  });

  servers[srvIdx] = { ...srv, updatedAt: new Date().toISOString(), mods: nextMods };
  state.servers = servers;
  saveState(state);
  return servers[srvIdx];
}

export function removeServerMod(serverId: string, modId: string): ServerInstance | null {
  const state = loadState();
  const servers = state.servers || [];
  const srvIdx = servers.findIndex((s) => s.id === serverId);
  if (srvIdx === -1) return null;

  const srv = servers[srvIdx];
  const target = srv.mods.find((m) => m.id === modId);
  if (!target) return srv;

  const modsDir = getServerModsDir(serverId, srv.software);
  const safeName = path.basename(target.fileName);
  for (const cand of [
    path.resolve(modsDir, safeName),
    path.resolve(modsDir, `${safeName}.disabled`),
  ]) {
    if (cand.startsWith(modsDir + path.sep) && fs.existsSync(cand)) {
      fs.unlinkSync(cand);
    }
  }

  servers[srvIdx] = {
    ...srv,
    updatedAt: new Date().toISOString(),
    mods: srv.mods.filter((m) => m.id !== modId),
  };
  state.servers = servers;
  saveState(state);
  return servers[srvIdx];
}

// ============================================================
// RUNTIME DOWNLOADER & PROCESS LAUNCHER
// ============================================================

async function resolveServerDownloadUrl(
  software: ServerSoftware,
  mcVersion: string,
  softwareVersion: string
): Promise<{ url: string; jarName: string; installerHint?: string }> {
  if (software === 'paper' || software === 'folia' || software === 'velocity' || software === 'waterfall') {
    const builds = await fetchJsonWithAllowlist<
      Array<{
        id: number;
        channel?: string;
        downloads?: { 'server:default'?: { url?: string; name?: string } };
      }>
    >(
      `https://fill.papermc.io/v3/projects/${software}/versions/${encodeURIComponent(mcVersion)}/builds`
    );
    if (!Array.isArray(builds) || builds.length === 0) {
      throw new Error(`No ${software} builds found for Minecraft ${mcVersion}.`);
    }
    const chosen =
      softwareVersion && softwareVersion !== 'latest'
        ? builds.find((b) => String(b.id) === softwareVersion) || builds[0]
        : builds.find((b) => b.channel === 'STABLE') || builds[0];
    const dlUrl = chosen.downloads?.['server:default']?.url;
    if (!dlUrl) {
      throw new Error(`No downloadable JAR for ${software} ${mcVersion} build #${chosen.id}.`);
    }
    return { url: dlUrl, jarName: 'server-runtime.jar' };
  }

  if (software === 'purpur') {
    const build =
      softwareVersion && softwareVersion !== 'latest' ? softwareVersion : 'latest';
    const url = `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(mcVersion)}/${encodeURIComponent(build)}/download`;
    return { url, jarName: 'server-runtime.jar' };
  }

  if (software === 'fabric') {
    const loaderVer =
      softwareVersion && softwareVersion !== 'latest' ? softwareVersion : '0.16.10';
    const url = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVer)}/1.0.1/server/jar`;
    return { url, jarName: 'server-runtime.jar' };
  }

  if (software === 'quilt') {
    const loaderVer =
      softwareVersion && softwareVersion !== 'latest' ? softwareVersion : '0.27.1';
    const url = `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVer)}/server/jar`;
    return { url, jarName: 'server-runtime.jar' };
  }

  if (software === 'forge') {
    const ver = `${mcVersion}-${softwareVersion}`;
    const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${encodeURIComponent(ver)}/forge-${encodeURIComponent(ver)}-installer.jar`;
    return {
      url,
      jarName: `forge-${ver}-installer.jar`,
      installerHint: 'Forge installer downloaded. Run with --installServer if launching manually.',
    };
  }

  if (software === 'neoforge') {
    const url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${encodeURIComponent(softwareVersion)}/neoforge-${encodeURIComponent(softwareVersion)}-installer.jar`;
    return {
      url,
      jarName: `neoforge-${softwareVersion}-installer.jar`,
      installerHint: 'NeoForge installer downloaded. Run with --installServer if launching manually.',
    };
  }

  // Vanilla
  const manifest = await fetchJsonWithAllowlist<{
    versions: Array<{ id: string; url: string }>;
  }>('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
  const entry = manifest.versions.find((v) => v.id === mcVersion);
  if (!entry) {
    throw new Error(`Minecraft ${mcVersion} was not found in Mojang manifest.`);
  }
  const meta = await fetchJsonWithAllowlist<{
    downloads?: { server?: { url?: string } };
  }>(entry.url);
  const url = meta.downloads?.server?.url;
  if (!url) {
    throw new Error(`No dedicated server JAR available for Minecraft ${mcVersion}.`);
  }
  return { url, jarName: 'server-runtime.jar' };
}

async function getCachedJavaRuntime(javaPath: string) {
  const now = Date.now();
  if (
    cachedJavaLookup &&
    cachedJavaLookup.javaPath === javaPath &&
    now - cachedJavaLookup.checkedAt < 30_000
  ) {
    return cachedJavaLookup.result;
  }
  const result = await findBestJavaRuntime(javaPath, 17);
  cachedJavaLookup = { javaPath, checkedAt: now, result };
  return result;
}

export async function getLocalServerStatus(): Promise<LocalServerStatus> {
  const state = loadState();
  const java = await getCachedJavaRuntime(state.settings.javaPath || 'java');
  serverState.javaAvailable = java.available;
  serverState.javaVersion = java.version;
  serverState.lanAddresses = getDetectedLanAddresses();
  return {
    ...serverState,
    logs: [...serverState.logs],
  };
}

export async function startDedicatedServer(
  serverId: string
): Promise<LocalServerStatus> {
  registerProcessExitHooks();
  cachedJavaLookup = null;

  if (
    activeServerProc ||
    serverState.state === 'running' ||
    serverState.state === 'preparing'
  ) {
    throw new Error('A local server instance is already running. Stop it first.');
  }

  const state = loadState();
  const srv = (state.servers || []).find((s) => s.id === serverId);
  if (!srv) throw new Error('Server instance not found.');

  if (!srv.config.eulaAccepted && srv.software !== 'velocity' && srv.software !== 'waterfall') {
    throw new Error('You must accept the Minecraft EULA before starting this server.');
  }

  const java = await findBestJavaRuntime(state.settings.javaPath || 'java', 17);
  if (!java.available || !java.path) {
    serverState = {
      ...serverState,
      state: 'error',
      serverId: srv.id,
      profileId: srv.linkedProfileId,
      profileName: srv.name,
      mcVersion: srv.mcVersion,
      engine: srv.software,
      softwareVersion: srv.softwareVersion,
      port: srv.config.port,
      javaAvailable: false,
      javaVersion: null,
      error:
        'Java 17/21 runtime was not detected on this machine. Install Java to host locally, or use "Export Server Pack (.zip)" for PlayHosting / Aternos.',
      lanAddresses: getDetectedLanAddresses(),
    };
    appendLog('error', serverState.error || 'Java not found.');
    return getLocalServerStatus();
  }

  const serverDir = getSafeServerDir(srv.id);
  fs.mkdirSync(serverDir, { recursive: true });
  fs.mkdirSync(getServerModsDir(srv.id, srv.software), { recursive: true });

  serverState = {
    state: 'preparing',
    serverId: srv.id,
    profileId: srv.linkedProfileId,
    profileName: srv.name,
    mcVersion: srv.mcVersion,
    engine: srv.software,
    softwareVersion: srv.softwareVersion,
    port: srv.config.port,
    pid: null,
    startedAt: new Date().toISOString(),
    javaAvailable: true,
    javaVersion: java.version,
    lanAddresses: getDetectedLanAddresses(),
    publicAddress: srv.config.customPublicAddress || null,
    logs: [],
    error: null,
    modsCopied: srv.mods.filter((m) => m.enabled).length,
    modsSkipped: srv.mods.filter((m) => !m.enabled).length,
  };

  try {
    appendLog(
      'info',
      `Preparing ${srv.software.toUpperCase()} (${srv.softwareVersion}) server "${srv.name}" · MC ${srv.mcVersion}...`
    );
    fs.writeFileSync(path.join(serverDir, 'eula.txt'), 'eula=true\n', 'utf-8');
    fs.writeFileSync(
      path.join(serverDir, 'server.properties'),
      buildServerPropertiesContent(srv.config),
      'utf-8'
    );

    const jarName = 'server-runtime.jar';
    const jarPath = path.resolve(serverDir, jarName);
    if (!fs.existsSync(jarPath) || fs.statSync(jarPath).size < 50 * 1024) {
      const resolved = await resolveServerDownloadUrl(
        srv.software,
        srv.mcVersion,
        srv.softwareVersion
      );
      appendLog('info', `Downloading ${srv.software.toUpperCase()} binary from official host...`);
      const buf = await fetchBufferWithAllowlist(resolved.url);
      fs.writeFileSync(path.resolve(serverDir, resolved.jarName), buf);
      if (resolved.installerHint) {
        appendLog('warn', resolved.installerHint);
      }
      if (resolved.jarName !== jarName) {
        serverState.state = 'stopped';
        return getLocalServerStatus();
      }
    }

    const minRam = Math.max(512, Math.min(2048, Math.round(srv.config.ramMb / 2)));
    const safeArgs = [
      `-Xms${minRam}M`,
      `-Xmx${srv.config.ramMb}M`,
      ...validateSafeJvmArgs(srv.config.jvmArgs),
      '-jar',
      jarName,
      'nogui',
    ];

    appendLog('info', `Starting ${srv.software.toUpperCase()} on 127.0.0.1:${srv.config.port}...`);
    const proc = spawn(java.path, safeArgs, {
      cwd: serverDir,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    activeServerProc = proc;
    serverState.state = 'running';
    serverState.pid = proc.pid ?? null;

    proc.stdout.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
        if (line.trim()) appendLog('info', line);
      }
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
        if (line.trim()) appendLog('warn', line);
      }
    });
    proc.on('close', (code) => {
      appendLog('info', `Server exited with code ${code ?? 0}.`);
      activeServerProc = null;
      serverState.pid = null;
      serverState.state = 'stopped';
    });
    proc.on('error', (err) => {
      appendLog('error', `Process error: ${err.message}`);
      activeServerProc = null;
      serverState.pid = null;
      serverState.state = 'error';
      serverState.error = err.message;
    });

    // Update lastStartedAt
    const s2 = loadState();
    const list = s2.servers || [];
    const idx = list.findIndex((x) => x.id === serverId);
    if (idx >= 0) {
      list[idx].lastStartedAt = new Date().toISOString();
      s2.servers = list;
      saveState(s2);
    }

    return getLocalServerStatus();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to start server.';
    appendLog('error', msg);
    serverState.state = 'error';
    serverState.error = msg;
    activeServerProc = null;
    serverState.pid = null;
    return getLocalServerStatus();
  }
}

export async function exportDedicatedServerZip(serverId: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const srv = getServerInstance(serverId);
  if (!srv) throw new Error('Server instance not found.');

  const zip = new JSZip();
  zip.file('server.properties', buildServerPropertiesContent(srv.config));
  zip.file(
    'eula.txt',
    `# Accept Minecraft EULA (https://aka.ms/MinecraftEULA) before running\neula=${srv.config.eulaAccepted ? 'true' : 'false'}\n`
  );

  const folderName = isPluginSoftware(srv.software) ? 'plugins' : 'mods';
  const modsDir = getServerModsDir(srv.id, srv.software);
  const included: string[] = [];
  if (fs.existsSync(modsDir)) {
    for (const m of srv.mods) {
      if (!m.enabled) continue;
      const safeName = path.basename(m.fileName);
      const src = path.resolve(modsDir, safeName);
      if (src.startsWith(modsDir + path.sep) && fs.existsSync(src)) {
        zip.file(`${folderName}/${safeName}`, fs.readFileSync(src));
        included.push(safeName);
      }
    }
  }

  let resolvedUrl = '';
  let jarName = 'server.jar';
  try {
    const res = await resolveServerDownloadUrl(
      srv.software,
      srv.mcVersion,
      srv.softwareVersion
    );
    resolvedUrl = res.url;
    jarName = res.jarName;
  } catch {
    resolvedUrl = '';
  }

  const minRam = Math.max(512, Math.min(2048, Math.round(srv.config.ramMb / 2)));
  const safeJvmFlags = validateSafeJvmArgs(srv.config.jvmArgs).join(' ');
  const safeBatTitle = String(srv.name || 'Server')
    .replace(/[\r\n&|<>"^%]/g, '')
    .trim()
    .slice(0, 60);

  const startBat = [
    '@echo off',
    `title AM CLIENT Server - ${safeBatTitle}`,
    resolvedUrl
      ? `if not exist "${jarName}" (\r\n  echo Downloading ${srv.software.toUpperCase()} server JAR...\r\n  powershell -Command "Invoke-WebRequest -Uri '${resolvedUrl}' -OutFile '${jarName}'"\r\n)`
      : `if not exist "${jarName}" (\r\n  echo Place ${srv.software.toUpperCase()} ${srv.mcVersion} server.jar in this folder.\r\n  pause\r\n  exit /b 1\r\n)`,
    `java -Xms${minRam}M -Xmx${srv.config.ramMb}M ${safeJvmFlags} -jar ${jarName} nogui`,
    'pause',
    '',
  ].join('\r\n');

  const startSh = [
    '#!/usr/bin/env bash',
    'set -e',
    resolvedUrl
      ? `if [ ! -f "${jarName}" ]; then\n  echo "Downloading ${srv.software.toUpperCase()} server JAR..."\n  curl -fsSL "${resolvedUrl}" -o "${jarName}"\nfi`
      : `if [ ! -f "${jarName}" ]; then\n  echo "Place ${srv.software.toUpperCase()} ${srv.mcVersion} server.jar in this folder."\n  exit 1\nfi`,
    `exec java -Xms${minRam}M -Xmx${srv.config.ramMb}M ${safeJvmFlags} -jar ${jarName} nogui`,
    '',
  ].join('\n');

  const readme = [
    `AM CLIENT 2.0 — Dedicated Server Bundle (${srv.name})`,
    `Software: ${srv.software.toUpperCase()} (${srv.softwareVersion}) | MC ${srv.mcVersion}`,
    `Localhost Address: 127.0.0.1:${srv.config.port}`,
    '',
    '1. RUN ON YOUR PC: start.bat (Windows) or ./start.sh (Linux/macOS)',
    `2. SHARE ONLINE WITH playit.gg: forward local port ${srv.config.port}`,
    `3. UPLOAD TO PLAYHOSTING / ATERNOS: upload server.properties & ${folderName}/`,
    `Included ${folderName} (${included.length}): ${included.join(', ') || 'None'}`,
    '',
  ].join('\n');

  zip.file('start.bat', startBat);
  zip.file('start.sh', startSh);
  zip.file('README-SERVER.txt', readme);

  const slug = srv.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return {
    buffer,
    filename: `am-server-${slug || srv.id}-${srv.software}-${srv.mcVersion}.zip`,
  };
}

export async function stopLocalServer(): Promise<LocalServerStatus> {
  if (!activeServerProc) {
    serverState.state = 'stopped';
    serverState.pid = null;
    return getLocalServerStatus();
  }

  serverState.state = 'stopping';
  appendLog('info', 'Sending graceful stop command...');
  const proc = activeServerProc;

  try {
    proc.stdin.write('stop\n');
  } catch {
    // ignore
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (activeServerProc === proc) {
        try {
          proc.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
      resolve();
    }, 6000);
    proc.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });

  activeServerProc = null;
  serverState.state = 'stopped';
  serverState.pid = null;
  return getLocalServerStatus();
}

export function sendLocalServerCommand(command: string): LocalServerStatus {
  if (!activeServerProc || serverState.state !== 'running') {
    throw new Error('Server is not currently running.');
  }
  const clean = String(command || '').replace(/[\r\n\0]/g, '').trim();
  if (!clean) throw new Error('Command cannot be empty.');
  if (clean.length > MAX_COMMAND_LENGTH) {
    throw new Error(`Command exceeds ${MAX_COMMAND_LENGTH} characters.`);
  }
  const stripped = clean.startsWith('/') ? clean.slice(1) : clean;
  if (/[\x00-\x1f\x7f]/.test(stripped)) {
    throw new Error('Command contains invalid control characters.');
  }
  activeServerProc.stdin.write(`${stripped}\n`);
  appendLog('cmd', `> ${stripped}`);
  return {
    ...serverState,
    logs: [...serverState.logs],
  };
}

// Legacy profile-linked helpers preserved for backward compatibility
export function getServerConfigForProfile(profileId: string): ServerConfig {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile not found.');
  return {
    ...structuredClone(DEFAULT_SERVER_CONFIG),
    port: state.settings.defaultServerPort || 25565,
    tunnelProvider: state.settings.defaultTunnelProvider || 'playit',
    eulaAccepted: Boolean(state.settings.autoAcceptServerEula),
    ...(profile.serverConfig || {}),
  };
}

export function updateServerConfigForProfile(
  profileId: string,
  patch: Partial<ServerConfig>
): ServerConfig {
  const current = getServerConfigForProfile(profileId);
  const next = sanitizeServerConfig(current, patch);
  const updated = updateProfileInState(profileId, (p) => ({
    ...p,
    serverConfig: next,
  }));
  if (!updated) throw new Error('Profile not found.');
  return next;
}

export async function startLocalServer(profileId: string): Promise<LocalServerStatus> {
  const state = loadState();
  const existing = (state.servers || []).find((s) => s.linkedProfileId === profileId);
  if (existing) {
    return startDedicatedServer(existing.id);
  }
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile not found.');
  const cfg = getServerConfigForProfile(profileId);
  const created = createServerInstance({
    name: `${profile.name} Server`,
    mcVersion: profile.mcVersion,
    software: cfg.engine,
    softwareVersion: cfg.softwareVersion,
    ramMb: cfg.ramMb,
    port: cfg.port,
    motd: cfg.motd,
    sourceProfileId: profileId,
    eulaAccepted: cfg.eulaAccepted,
  });
  return startDedicatedServer(created.id);
}

export async function exportServerBundleZip(profileId: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const state = loadState();
  const existing = (state.servers || []).find((s) => s.linkedProfileId === profileId);
  if (existing) {
    return exportDedicatedServerZip(existing.id);
  }
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Profile not found.');
  const cfg = getServerConfigForProfile(profileId);
  const created = createServerInstance({
    name: `${profile.name} Server`,
    mcVersion: profile.mcVersion,
    software: cfg.engine,
    softwareVersion: cfg.softwareVersion,
    ramMb: cfg.ramMb,
    port: cfg.port,
    motd: cfg.motd,
    sourceProfileId: profileId,
    eulaAccepted: cfg.eulaAccepted,
  });
  return exportDedicatedServerZip(created.id);
}
