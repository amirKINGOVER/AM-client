export type ModCategory =
  | 'all'
  | 'optimization'
  | 'utility'
  | 'worldgen'
  | 'technology'
  | 'magic'
  | 'equipment'
  | 'mobs'
  | 'decoration';

export interface MinecraftVersion {
  id: string;
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha';
  url: string;
  releaseTime: string;
  sha1: string;
}

export interface FabricLoaderVersion {
  version: string;
  stable: boolean;
  maven: string;
}

export interface ModrinthSearchHit {
  project_id: string;
  project_type: string;
  slug: string;
  author: string;
  title: string;
  description: string;
  categories: string[];
  display_categories: string[];
  versions: string[];
  downloads: number;
  follows: number;
  icon_url: string;
  date_created: string;
  date_modified: string;
  latest_version: string;
  license: string;
  client_side: 'required' | 'optional' | 'unsupported' | 'unknown';
  server_side: 'required' | 'optional' | 'unsupported' | 'unknown';
  source?: 'modrinth' | 'curseforge';
  sourceUrl?: string;
}

export interface ModrinthDependency {
  version_id: string | null;
  project_id: string | null;
  file_name: string | null;
  dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded';
}

export interface ModrinthVersionFile {
  hashes: {
    sha512: string;
    sha1: string;
  };
  url: string;
  filename: string;
  primary: boolean;
  size: number;
}

export interface ModrinthVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  changelog: string;
  dependencies: ModrinthDependency[];
  game_versions: string[];
  version_type: 'release' | 'beta' | 'alpha';
  loaders: string[];
  featured: boolean;
  date_published: string;
  downloads: number;
  files: ModrinthVersionFile[];
}

export interface ModrinthProjectDetail {
  id: string;
  slug: string;
  title: string;
  description: string;
  body: string;
  categories: string[];
  client_side: string;
  server_side: string;
  downloads: number;
  followers: number;
  icon_url: string | null;
  source_url: string | null;
  issues_url: string | null;
  wiki_url: string | null;
  discord_url: string | null;
  license: {
    id: string;
    name: string;
    url: string | null;
  };
  versions: string[];
  game_versions: string[];
  loaders: string[];
  gallery: Array<{
    url: string;
    featured: boolean;
    title: string | null;
    description: string | null;
  }>;
}

export interface InstalledMod {
  projectId: string;
  slug: string;
  title: string;
  author: string;
  description: string;
  iconUrl: string;
  versionId: string;
  versionNumber: string;
  fileName: string;
  fileSize: number;
  sha512: string;
  downloadUrl: string;
  gameVersions: string[];
  loaders: string[];
  enabled: boolean;
  installedAt: string;
  dependencies: string[];
  isAutoDependency?: boolean;
  sandboxStatus?: 'safe' | 'warning' | 'blocked' | 'unscanned';
  sandboxScore?: number;
  sandboxReasons?: string[];
  sandboxTrusted?: boolean;
  sandboxScannedAt?: string;
  updateAvailable?: {
    versionId: string;
    versionNumber: string;
  } | null;
}

export type HudModuleId =
  | 'fps'
  | 'cps'
  | 'keystrokes'
  | 'coordinates'
  | 'armor'
  | 'potions'
  | 'scoreboard'
  | 'memory';

export interface HudElementConfig {
  id: HudModuleId;
  label: string;
  enabled: boolean;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  scale: number; // 0.6..2.0
  bgOpacity: number; // 0..1
  textShadow: boolean;
  showBackground: boolean;
  accentColor: string;
  compact: boolean;
}

export type CrosshairStyle = 'cross' | 'dot' | 'circle' | 't-shape' | 'chevron';

export interface CrosshairConfig {
  enabled: boolean;
  style: CrosshairStyle;
  size: number;
  thickness: number;
  gap: number;
  outline: boolean;
  dotCenter: boolean;
  dynamicSpread: boolean;
  color: string;
}

export interface ScoreboardCustomConfig {
  enabled: boolean;
  showNumbers: boolean;
  compactHeader: boolean;
  title: string;
  lines: Array<{ label: string; value: string; color?: string }>;
}

export type ClientModuleCategory = 'hud' | 'combat' | 'movement' | 'render' | 'performance' | 'utility';

export interface ClientModule {
  id: string;
  name: string;
  category: ClientModuleCategory;
  description: string;
  enabled: boolean;
  keybindId: string | null;
  minMcVersion: string;
  requiresFabricApi: boolean;
  settings: Record<string, string | number | boolean>;
}

export interface KeybindEntry {
  id: string;
  action: string;
  category: 'Client' | 'Movement' | 'HUD' | 'Combat' | 'Utility';
  moduleId: string | null;
  keyCode: string;
  modifiers: {
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
  };
  defaultKeyCode: string;
}

export interface PerformanceConfig {
  renderDistance: number; // 2..32 chunks
  simulationDistance: number; // 5..32 chunks
  entityDistance: number; // 50..500 %
  entityCulling: boolean;
  graphicsQuality: 'fast' | 'fancy' | 'fabulous';
  smoothLighting: 'off' | 'minimum' | 'maximum';
  particles: 'all' | 'decreased' | 'minimal';
  vsync: boolean;
  maxFps: number; // 30..260 (260 = unlimited)
  chunkUpdateThreads: number;
  memoryMonitor: boolean;
  alwaysOnTopFog: boolean;
}

export interface MinecraftGameSettings {
  guiScale: 0 | 1 | 2 | 3 | 4; // 0=Auto, 1=Small, 2=Normal, 3=Large, 4=Huge
  fov: number;
  gamma: number; // 0..500 (Fullbright > 100)
  fullscreen: boolean;
  width: number;
  height: number;
  rawInput: boolean;
}

export type TunnelProvider = 'playit' | 'playhosting' | 'none';

export type ServerSoftware =
  | 'vanilla'
  | 'fabric'
  | 'quilt'
  | 'forge'
  | 'neoforge'
  | 'paper'
  | 'purpur'
  | 'folia'
  | 'velocity'
  | 'waterfall';

export interface ServerModEntry {
  id: string;
  projectId: string;
  slug: string;
  title: string;
  fileName: string;
  versionNumber: string;
  sourceProfileId?: string;
  enabled: boolean;
  addedAt: string;
  sandboxStatus?: 'safe' | 'warning' | 'blocked' | 'unscanned';
}

export interface ServerConfig {
  engine: ServerSoftware;
  softwareVersion: string;
  port: number;
  maxPlayers: number;
  gamemode: 'survival' | 'creative' | 'adventure' | 'spectator';
  difficulty: 'peaceful' | 'easy' | 'normal' | 'hard';
  viewDistance: number;
  motd: string;
  onlineMode: boolean;
  pvp: boolean;
  whitelist: boolean;
  hardcore: boolean;
  spawnProtection: number;
  ramMb: number;
  jvmArgs: string;
  eulaAccepted: boolean;
  skipClientOnlyMods: boolean;
  tunnelProvider: TunnelProvider;
  customPublicAddress: string;
}

export interface ServerInstance {
  id: string;
  name: string;
  mcVersion: string;
  software: ServerSoftware;
  softwareVersion: string;
  linkedProfileId: string | null;
  iconVariant: 'emerald' | 'cyan' | 'violet' | 'amber';
  createdAt: string;
  updatedAt: string;
  lastStartedAt: string | null;
  config: ServerConfig;
  mods: ServerModEntry[];
}

export interface ServerSoftwareInfo {
  id: ServerSoftware;
  name: string;
  category: 'vanilla' | 'modded' | 'plugin' | 'proxy';
  description: string;
  supportsMods: boolean;
  supportsPlugins: boolean;
}

export interface ServerSoftwareVersionsResponse {
  software: ServerSoftware;
  mcVersions: string[];
  selectedMcVersion: string;
  builds: Array<{ id: string; label: string; stable: boolean }>;
  note?: string;
}

export interface ClientProfile {
  id: string;
  name: string;
  mcVersion: string;
  fabricVersion: string;
  loaderType: 'fabric' | 'vanilla';
  iconVariant: 'violet' | 'cyan' | 'cobalt' | 'emerald';
  customIconUrl?: string | null;
  gameDir: string;
  ramMb: number;
  jvmArgs: string;
  createdAt: string;
  updatedAt: string;
  lastLaunchedAt: string | null;
  mods: InstalledMod[];
  modules: ClientModule[];
  hudElements: HudElementConfig[];
  crosshair: CrosshairConfig;
  scoreboard: ScoreboardCustomConfig;
  keybinds: KeybindEntry[];
  performance: PerformanceConfig;
  minecraftSettings: MinecraftGameSettings;
  serverConfig?: Partial<ServerConfig>;
}

export interface AccountSession {
  id: string;
  type: 'microsoft' | 'mojang_verified' | 'offline' | 'modrinth';
  username: string;
  uuid: string;
  skinUrl: string;
  customAvatarUrl?: string | null;
  modrinthId?: string;
  modrinthRole?: string;
  authenticatedAt: string;
  expiresAt?: string;
}

export type SupportedLanguage = 'en' | 'es' | 'fr' | 'de' | 'ja';
export type AccentPalette = 'violet' | 'cyan' | 'blue';

export interface LauncherSettings {
  language: SupportedLanguage;
  accent: AccentPalette;
  uiScale: 'compact' | 'comfortable';
  reducedMotion: boolean;
  closeOnLaunch: boolean;
  autoCheckModUpdates: boolean;
  autoUpdateClient: boolean;
  defaultRamMb: number;
  javaPath: string;
  defaultGameDir: string;
  sandboxingBeta: boolean;
  sandboxingMode: 'standard' | 'strict';
  defaultServerPort: number;
  defaultTunnelProvider: TunnelProvider;
  autoAcceptServerEula: boolean;
  preferredDesktopRuntime?: 'rust' | 'electron';
}

export interface ClientAppState {
  activeProfileId: string;
  profiles: ClientProfile[];
  servers?: ServerInstance[];
  activeServerId?: string | null;
  account: AccountSession | null;
  accounts: AccountSession[];
  activeAccountId: string | null;
  settings: LauncherSettings;
}

export interface SystemMetrics {
  totalMemoryMb: number;
  freeMemoryMb: number;
  usedMemoryMb: number;
  cpuModel: string;
  cpuCount: number;
  platform: string;
  javaAvailable: boolean;
  javaVersion: string | null;
  dataDirBytes: number;
}

export interface LaunchReport {
  ready: boolean;
  profileId: string;
  profileName: string;
  mcVersion: string;
  fabricVersion: string;
  javaDetected: boolean;
  javaVersion: string | null;
  modsVerified: number;
  modsDisabled: number;
  warnings: string[];
  errors: string[];
  commandLine: string;
  jvmArgs: string[];
  optionsTxtPath: string;
  configPath: string;
  launchedLocalDesktop?: boolean;
  steps: Array<{
    stage: string;
    status: 'ok' | 'warn' | 'error';
    detail: string;
  }>;
}

export interface LaunchProgress {
  profileId: string;
  active: boolean;
  stage: string;
  detail: string;
  completed: number;
  total: number;
  updatedAt: number;
}

export interface GitHubRepoInfo {
  repoUrl: string;
  cloneUrl: string;
  releasesUrl: string;
  stars: number;
  forks: number;
  openIssues: number;
  defaultBranch: string;
  license: string;
  latestReleaseTag: string | null;
  exeAssets: Array<{
    name: string;
    size: number;
    downloadUrl: string;
    downloads: number;
  }>;
  linuxAssets?: Array<{
    name: string;
    size: number;
    downloadUrl: string;
    downloads: number;
  }>;
  localExeAvailable: boolean;
  localExeName: string | null;
}

export interface SandboxingScanResult {
  scanned: number;
  safe: number;
  warnings: number;
  blocked: number;
  trusted: number;
  mode: 'standard' | 'strict';
  results: Array<{
    projectId: string;
    title: string;
    fileName: string;
    status: 'safe' | 'warning' | 'blocked';
    score: number;
    reasons: string[];
    quarantined: boolean;
  }>;
}

export interface LocalServerStatus {
  state: 'stopped' | 'preparing' | 'running' | 'stopping' | 'error';
  serverId?: string | null;
  profileId: string | null;
  profileName: string | null;
  mcVersion: string | null;
  engine: ServerSoftware | null;
  softwareVersion?: string | null;
  port: number | null;
  pid: number | null;
  startedAt: string | null;
  javaAvailable: boolean;
  javaVersion: string | null;
  lanAddresses: string[];
  publicAddress: string | null;
  logs: Array<{ ts: string; level: 'info' | 'warn' | 'error' | 'cmd'; line: string }>;
  error: string | null;
  modsCopied: number;
  modsSkipped: number;
}

export interface ClientSelfUpdateStatus {
  supported: boolean;
  mode: 'portable' | 'setup' | 'unsupported';
  state:
    | 'idle'
    | 'checking'
    | 'downloading'
    | 'ready'
    | 'applying'
    | 'up_to_date'
    | 'error';
  currentVersion: string;
  targetVersion: string | null;
  assetName: string | null;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  error: string | null;
  message: string | null;
}

