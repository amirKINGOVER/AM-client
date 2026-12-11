import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import JSZip from 'jszip';
import type { AccountSession, ClientProfile } from '../src/types/client.ts';
import { APP_VERSION } from '../src/utils/version.ts';
import { DATA_ROOT, getProfileDir, getProfileModsDir } from './store.ts';
import { getStoredMcAuthCredentials } from './auth.ts';

const execFileAsync = promisify(execFile);
const USER_AGENT = `AM-CLIENT/${APP_VERSION} (amclient.dev)`;
const JAVA_RUNTIME_MANIFEST_URL =
  'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

const javaProbeCache = new Map<
  string,
  { available: boolean; path: string; version: string | null; major: number }
>();

export interface LaunchProgress {
  profileId: string;
  active: boolean;
  stage: string;
  detail: string;
  completed: number;
  total: number;
  updatedAt: number;
}

const progressMap = new Map<string, LaunchProgress>();

export function getLaunchProgress(profileId: string): LaunchProgress | null {
  return progressMap.get(profileId) || null;
}

function setLaunchProgress(
  profileId: string,
  stage: string,
  detail: string,
  completed = 0,
  total = 0,
  active = true
): void {
  progressMap.set(profileId, {
    profileId,
    active,
    stage,
    detail,
    completed,
    total,
    updatedAt: Date.now(),
  });
}

export function clearLaunchProgress(profileId: string): void {
  const prev = progressMap.get(profileId);
  if (prev) {
    progressMap.set(profileId, { ...prev, active: false, updatedAt: Date.now() });
  }
}

export function getSharedMinecraftDir(): string {
  const platform = os.platform();
  if (platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, '.minecraft');
  }
  if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'minecraft');
  }
  return path.join(os.homedir(), '.minecraft');
}

function getMojangOsName(): 'windows' | 'osx' | 'linux' {
  const p = os.platform();
  if (p === 'win32') return 'windows';
  if (p === 'darwin') return 'osx';
  return 'linux';
}

function getMojangArch(): 'x86' | 'arm64' | 'x64' {
  if (os.arch() === 'ia32') return 'x86';
  if (os.arch() === 'arm64') return 'arm64';
  return 'x64';
}

function getPistonRuntimePlatformKey(): string {
  const p = os.platform();
  const a = os.arch();
  if (p === 'win32') {
    if (a === 'arm64') return 'windows-arm64';
    if (a === 'ia32') return 'windows-x86';
    return 'windows-x64';
  }
  if (p === 'darwin') {
    return a === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  }
  return a === 'ia32' ? 'linux-i386' : 'linux';
}

export async function probeJavaBinary(
  javaExec: string
): Promise<{ available: boolean; path: string; version: string | null; major: number }> {
  try {
    const { stderr, stdout } = await execFileAsync(javaExec, ['-version'], {
      timeout: 3000,
      windowsHide: true,
    });
    const out = (stderr || stdout || '').trim();
    const match = out.match(/version "([^"]+)"/);
    const version = match ? match[1] : out.split('\n')[0] || null;
    let major = 0;
    if (version) {
      if (version.startsWith('1.')) {
        major = parseInt(version.split('.')[1] || '0', 10) || 0;
      } else {
        major = parseInt(version.split('.')[0] || '0', 10) || 0;
      }
    }
    return { available: true, path: javaExec, version, major };
  } catch {
    return { available: false, path: javaExec, version: null, major: 0 };
  }
}

function collectCandidateJavaExecutables(
  customJavaPath?: string,
  componentHint?: string
): string[] {
  const candidates: string[] = [];
  const isWin = os.platform() === 'win32';
  const javaExeName = isWin ? 'java.exe' : 'java';

  if (customJavaPath && customJavaPath.trim()) {
    candidates.push(customJavaPath.trim());
  }

  // Cached Mojang runtimes inside AM CLIENT data directory
  const runtimesRoot = path.join(DATA_ROOT, 'runtimes');
  if (componentHint) {
    const hinted = path.join(runtimesRoot, componentHint, 'bin', javaExeName);
    if (fs.existsSync(hinted)) candidates.push(hinted);
  }
  if (fs.existsSync(runtimesRoot)) {
    for (const entry of fs.readdirSync(runtimesRoot)) {
      const binPath = path.join(runtimesRoot, entry, 'bin', javaExeName);
      if (fs.existsSync(binPath)) candidates.push(binPath);
    }
  }

  if (isWin) {
    const runtimeKey = getPistonRuntimePlatformKey();
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const mcRuntimeRoots = [
      path.join(
        localAppData,
        'Packages',
        'Microsoft.4297127D64EC6_8wekyb3d8bbwe',
        'LocalCache',
        'Local',
        'runtime'
      ),
      'C:\\Program Files (x86)\\Minecraft Launcher\\runtime',
      'C:\\XboxGames\\Minecraft Launcher\\Content\\runtime',
    ];

    for (const root of mcRuntimeRoots) {
      if (!fs.existsSync(root)) continue;
      const orderedComponents = componentHint
        ? [componentHint, ...fs.readdirSync(root).filter((c) => c !== componentHint)]
        : fs.readdirSync(root);
      for (const comp of orderedComponents) {
        const directBin = path.join(root, comp, runtimeKey, comp, 'bin', 'java.exe');
        if (fs.existsSync(directBin)) candidates.push(directBin);
      }
    }

    const jdkVendorRoots = [
      'C:\\Program Files\\Eclipse Adoptium',
      'C:\\Program Files\\Java',
      'C:\\Program Files\\Microsoft',
      'C:\\Program Files\\Zulu',
      'C:\\Program Files\\BellSoft',
    ];
    for (const vendorRoot of jdkVendorRoots) {
      if (!fs.existsSync(vendorRoot)) continue;
      for (const folder of fs.readdirSync(vendorRoot)) {
        const bin = path.join(vendorRoot, folder, 'bin', 'java.exe');
        if (fs.existsSync(bin)) candidates.push(bin);
      }
    }
  }

  if (!candidates.includes('java')) {
    candidates.push('java');
  }

  return Array.from(new Set(candidates));
}

export async function findBestJavaRuntime(
  customJavaPath = 'java',
  requiredMajor = 21,
  componentHint?: string
): Promise<{ available: boolean; path: string; version: string | null; major: number }> {
  const cacheKey = `${customJavaPath}|${requiredMajor}|${componentHint || ''}`;
  const cached = javaProbeCache.get(cacheKey);
  if (
    cached &&
    cached.available &&
    cached.major >= requiredMajor &&
    (cached.path === 'java' || fs.existsSync(cached.path))
  ) {
    return cached;
  }

  const candidates = collectCandidateJavaExecutables(customJavaPath, componentHint);
  const probed = await Promise.all(candidates.map((c) => probeJavaBinary(c)));

  let bestFallback: { available: boolean; path: string; version: string | null; major: number } | null =
    null;

  for (const info of probed) {
    if (!info.available) continue;
    if (info.major >= requiredMajor) {
      javaProbeCache.set(cacheKey, info);
      return info;
    }
    if (!bestFallback || info.major > bestFallback.major) {
      bestFallback = info;
    }
  }

  return bestFallback || { available: false, path: customJavaPath, version: null, major: 0 };
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return (await res.json()) as T;
}

async function downloadFileSafe(
  url: string,
  destPath: string,
  expectedSize?: number
): Promise<void> {
  if (fs.existsSync(destPath)) {
    const stat = fs.statSync(destPath);
    if (stat.size > 0 && (!expectedSize || stat.size === expectedSize)) {
      return;
    }
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) {
        throw new Error(`Download failed (${res.status}) for ${url}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const tmpPath = `${destPath}.tmp-${Date.now()}`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, destPath);
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Failed to download ${url}`);
}

async function runBatchDownloads(
  tasks: Array<() => Promise<void>>,
  concurrency: number,
  onStep?: (done: number, total: number) => void
): Promise<void> {
  if (tasks.length === 0) return;
  let index = 0;
  let completed = 0;
  const total = tasks.length;

  async function worker() {
    while (true) {
      const current = index++;
      if (current >= total) break;
      await tasks[current]();
      completed++;
      if (onStep && (completed % 15 === 0 || completed === total)) {
        onStep(completed, total);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, total) }, () => worker());
  await Promise.all(workers);
}

async function ensureMojangJavaRuntime(
  profileId: string,
  component: string,
  requiredMajor: number,
  customJavaPath: string
): Promise<{ path: string; version: string | null; major: number }> {
  const existing = await findBestJavaRuntime(customJavaPath, requiredMajor, component);
  if (existing.available && existing.major >= requiredMajor) {
    return existing;
  }

  // Automatically download the official Mojang Java runtime (e.g. Java 21 or Java 25)
  const platformKey = getPistonRuntimePlatformKey();
  setLaunchProgress(
    profileId,
    'Java Runtime',
    `Downloading Mojang ${component} (Java ${requiredMajor})...`,
    0,
    1
  );

  const allRuntimes = await fetchJson<
    Record<
      string,
      Record<
        string,
        Array<{
          manifest?: { url: string; sha1?: string; size?: number };
          version?: { name: string };
        }>
      >
    >
  >(JAVA_RUNTIME_MANIFEST_URL);

  const platformRuntimes = allRuntimes[platformKey] || {};
  const componentList =
    platformRuntimes[component] ||
    platformRuntimes['java-runtime-delta'] ||
    platformRuntimes['java-runtime-gamma'];

  const runtimeEntry = componentList?.[0];
  if (!runtimeEntry?.manifest?.url) {
    if (existing.available) {
      return existing;
    }
    throw new Error(
      `Java ${requiredMajor} runtime (${component}) is required for this Minecraft version and could not be downloaded for ${platformKey}.`
    );
  }

  const runtimeManifest = await fetchJson<{
    files: Record<
      string,
      {
        type: 'file' | 'directory' | 'link';
        executable?: boolean;
        target?: string;
        downloads?: { raw?: { url: string; size?: number } };
      }
    >;
  }>(runtimeEntry.manifest.url);

  const installDir = path.join(DATA_ROOT, 'runtimes', component);
  fs.mkdirSync(installDir, { recursive: true });

  const fileTasks: Array<() => Promise<void>> = [];
  const symlinks: Array<{ dest: string; target: string }> = [];

  for (const [relPath, entry] of Object.entries(runtimeManifest.files)) {
    const dest = path.join(installDir, relPath);
    if (entry.type === 'directory') {
      fs.mkdirSync(dest, { recursive: true });
    } else if (entry.type === 'link' && entry.target) {
      symlinks.push({ dest, target: entry.target });
    } else if (entry.type === 'file' && entry.downloads?.raw?.url) {
      const rawUrl = entry.downloads.raw.url;
      const size = entry.downloads.raw.size;
      const isExec = Boolean(entry.executable);
      fileTasks.push(async () => {
        await downloadFileSafe(rawUrl, dest, size);
        if (isExec && os.platform() !== 'win32') {
          try {
            fs.chmodSync(dest, 0o755);
          } catch {
            // ignore
          }
        }
      });
    }
  }

  await runBatchDownloads(fileTasks, 16, (done, total) => {
    setLaunchProgress(
      profileId,
      'Java Runtime',
      `Downloading Java ${requiredMajor} runtime (${done}/${total} files)...`,
      done,
      total
    );
  });

  for (const link of symlinks) {
    try {
      if (!fs.existsSync(link.dest)) {
        fs.mkdirSync(path.dirname(link.dest), { recursive: true });
        fs.symlinkSync(link.target, link.dest);
      }
    } catch {
      // ignore symlink failure on Windows without admin
    }
  }

  const javaBin = path.join(
    installDir,
    'bin',
    os.platform() === 'win32' ? 'java.exe' : 'java'
  );
  const verified = await probeJavaBinary(javaBin);
  if (!verified.available) {
    throw new Error(`Downloaded Java runtime at ${javaBin} failed verification.`);
  }
  return verified;
}

interface MojangRule {
  action: 'allow' | 'disallow';
  os?: { name?: string; arch?: string; version?: string };
  features?: Record<string, boolean>;
}

function evaluateRules(
  rules: MojangRule[] | undefined,
  features: Record<string, boolean>
): boolean {
  if (!rules || rules.length === 0) return true;
  const currentOs = getMojangOsName();
  const currentArch = getMojangArch();

  let allowed = false;
  for (const rule of rules) {
    let matches = true;
    if (rule.os) {
      if (rule.os.name && rule.os.name !== currentOs) matches = false;
      if (rule.os.arch && rule.os.arch !== currentArch) matches = false;
    }
    if (rule.features) {
      for (const [featKey, featVal] of Object.entries(rule.features)) {
        if (Boolean(features[featKey]) !== Boolean(featVal)) {
          matches = false;
          break;
        }
      }
    }
    if (matches) {
      allowed = rule.action === 'allow';
    }
  }
  return allowed;
}

function mavenNameToPath(mavenName: string): string {
  const [coords, extPart] = mavenName.split('@');
  const ext = extPart || 'jar';
  const parts = coords.split(':');
  const group = parts[0].replace(/\./g, '/');
  const artifact = parts[1];
  const version = parts[2];
  const classifier = parts[3] ? `-${parts[3]}` : '';
  return `${group}/${artifact}/${version}/${artifact}-${version}${classifier}.${ext}`;
}

function mavenGroupArtifact(mavenName: string): string {
  const parts = mavenName.split(':')[0] ? mavenName.split(':') : [];
  if (parts.length >= 2) {
    const classifier = parts[3] ? `:${parts[3]}` : '';
    return `${parts[0]}:${parts[1]}${classifier}`;
  }
  return mavenName;
}

interface VanillaVersionJson {
  id: string;
  type?: string;
  mainClass: string;
  javaVersion?: { component?: string; majorVersion?: number };
  assetIndex: { id: string; url: string; sha1?: string; size?: number };
  downloads: { client: { url: string; sha1?: string; size?: number } };
  minecraftArguments?: string;
  arguments?: {
    jvm?: Array<string | { rules?: MojangRule[]; value: string | string[] }>;
    game?: Array<string | { rules?: MojangRule[]; value: string | string[] }>;
  };
  libraries: Array<{
    name: string;
    rules?: MojangRule[];
    natives?: Record<string, string>;
    downloads?: {
      artifact?: { path: string; url: string; size?: number };
      classifiers?: Record<string, { path: string; url: string; size?: number }>;
    };
  }>;
}

interface FabricProfileJson {
  id: string;
  inheritsFrom: string;
  mainClass: string;
  arguments?: {
    jvm?: string[];
    game?: string[];
  };
  libraries: Array<{
    name: string;
    url?: string;
    size?: number;
  }>;
}

function resolveArgList(
  entries: Array<string | { rules?: MojangRule[]; value: string | string[] }> | undefined,
  features: Record<string, boolean>,
  vars: Record<string, string>
): string[] {
  if (!entries) return [];
  const out: string[] = [];

  const applyVars = (raw: string) =>
    raw.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (_m, key) =>
      vars[key] !== undefined ? vars[key] : ''
    );

  for (const entry of entries) {
    if (typeof entry === 'string') {
      out.push(applyVars(entry));
    } else if (evaluateRules(entry.rules, features)) {
      const values = Array.isArray(entry.value) ? entry.value : [entry.value];
      for (const v of values) {
        out.push(applyVars(v));
      }
    }
  }
  return out;
}

export interface DirectLaunchResult {
  launched: boolean;
  pid?: number;
  javaPath: string;
  javaVersion: string | null;
  mcDir: string;
  gameDir: string;
  logPath: string;
  commandLine: string;
  crashOutput?: string;
}

export async function launchMinecraftDirectly(
  profile: ClientProfile,
  account: AccountSession | null,
  customJavaPath = 'java'
): Promise<DirectLaunchResult> {
  const mcDir = getSharedMinecraftDir();
  const profileGameDir = getProfileDir(profile.id);
  const profileModsDir = getProfileModsDir(profile.id);
  const logsDir = path.join(profileGameDir, 'logs');
  const launchLogPath = path.join(logsDir, 'am-launch.log');

  fs.mkdirSync(mcDir, { recursive: true });
  fs.mkdirSync(profileGameDir, { recursive: true });
  fs.mkdirSync(profileModsDir, { recursive: true });
  fs.mkdirSync(logsDir, { recursive: true });

  // 1. Load or download Vanilla version JSON
  setLaunchProgress(
    profile.id,
    'Version Manifest',
    `Resolving Minecraft ${profile.mcVersion} metadata...`
  );
  const vanillaJsonPath = path.join(
    mcDir,
    'versions',
    profile.mcVersion,
    `${profile.mcVersion}.json`
  );
  let vanillaJson: VanillaVersionJson;
  if (fs.existsSync(vanillaJsonPath)) {
    vanillaJson = JSON.parse(
      fs.readFileSync(vanillaJsonPath, 'utf-8')
    ) as VanillaVersionJson;
  } else {
    const manifest = await fetchJson<{
      versions: Array<{ id: string; url: string }>;
    }>('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
    const entry = manifest.versions.find((v) => v.id === profile.mcVersion);
    if (!entry) {
      throw new Error(`Minecraft ${profile.mcVersion} not found in Mojang manifest.`);
    }
    vanillaJson = await fetchJson<VanillaVersionJson>(entry.url);
    fs.mkdirSync(path.dirname(vanillaJsonPath), { recursive: true });
    fs.writeFileSync(vanillaJsonPath, JSON.stringify(vanillaJson, null, 2), 'utf-8');
  }

  // 2. Ensure required Java Runtime (auto-downloads Mojang Java 21 / Java 25 if missing)
  const requiredMajor = vanillaJson.javaVersion?.majorVersion || 21;
  const javaComponent = vanillaJson.javaVersion?.component || 'java-runtime-delta';
  const javaInfo = await ensureMojangJavaRuntime(
    profile.id,
    javaComponent,
    requiredMajor,
    customJavaPath
  );

  // 3. Load or download Fabric profile JSON if loaderType === 'fabric'
  let fabricJson: FabricProfileJson | null = null;
  const effectiveVersionId =
    profile.loaderType === 'fabric'
      ? `fabric-loader-${profile.fabricVersion}-${profile.mcVersion}`
      : profile.mcVersion;

  if (profile.loaderType === 'fabric') {
    const fabricJsonPath = path.join(
      mcDir,
      'versions',
      effectiveVersionId,
      `${effectiveVersionId}.json`
    );
    if (fs.existsSync(fabricJsonPath)) {
      fabricJson = JSON.parse(
        fs.readFileSync(fabricJsonPath, 'utf-8')
      ) as FabricProfileJson;
    } else {
      setLaunchProgress(
        profile.id,
        'Fabric Loader',
        `Downloading Fabric Loader ${profile.fabricVersion} profile...`
      );
      fabricJson = await fetchJson<FabricProfileJson>(
        `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(profile.mcVersion)}/${encodeURIComponent(profile.fabricVersion)}/profile/json`
      );
      fs.mkdirSync(path.dirname(fabricJsonPath), { recursive: true });
      fs.writeFileSync(fabricJsonPath, JSON.stringify(fabricJson, null, 2), 'utf-8');
    }
  }

  // 4. Download Vanilla client .jar + Vanilla libraries + Fabric libraries + Natives
  const clientJarPath = path.join(
    mcDir,
    'versions',
    profile.mcVersion,
    `${profile.mcVersion}.jar`
  );
  const nativesDir = path.join(mcDir, 'versions', effectiveVersionId, 'natives');
  fs.mkdirSync(nativesDir, { recursive: true });

  const libTasks: Array<() => Promise<void>> = [];
  const cpByArtifact = new Map<string, string>();
  const nativeZipPaths: string[] = [];
  const currentMojangOs = getMojangOsName();
  const libChecks: Array<{ localPath: string; url: string; size?: number; fallbackUrl?: string }> = [];

  // Fabric libraries first (take precedence in classpath deduplication)
  if (fabricJson) {
    for (const flib of fabricJson.libraries) {
      const relPath = mavenNameToPath(flib.name);
      const localPath = path.join(mcDir, 'libraries', relPath);
      const baseUrl = (flib.url || 'https://maven.fabricmc.net/').replace(/\/?$/, '/');
      const key = mavenGroupArtifact(flib.name);
      cpByArtifact.set(key, localPath);
      libChecks.push({
        localPath,
        url: `${baseUrl}${relPath}`,
        size: flib.size,
        fallbackUrl: `https://repo1.maven.org/maven2/${relPath}`,
      });
    }
  }

  // Vanilla libraries
  for (const vlib of vanillaJson.libraries) {
    if (!evaluateRules(vlib.rules, {})) continue;

    if (vlib.downloads?.artifact) {
      const art = vlib.downloads.artifact;
      const localPath = path.join(mcDir, 'libraries', art.path);
      const key = mavenGroupArtifact(vlib.name);
      if (!cpByArtifact.has(key)) {
        cpByArtifact.set(key, localPath);
      }
      libChecks.push({ localPath, url: art.url, size: art.size });
    }

    if (vlib.natives && vlib.downloads?.classifiers) {
      const nativeKeyRaw = vlib.natives[currentMojangOs];
      if (nativeKeyRaw) {
        const nativeKey = nativeKeyRaw.replace(
          '${arch}',
          os.arch() === 'ia32' ? '32' : '64'
        );
        const classifier = vlib.downloads.classifiers[nativeKey];
        if (classifier) {
          const nativeJar = path.join(mcDir, 'libraries', classifier.path);
          nativeZipPaths.push(nativeJar);
          libChecks.push({ localPath: nativeJar, url: classifier.url, size: classifier.size });
        }
      }
    }
  }

  const assetIndexId = vanillaJson.assetIndex.id;
  const assetIndexPath = path.join(mcDir, 'assets', 'indexes', `${assetIndexId}.json`);
  const verifiedMarkerPath = path.join(
    mcDir,
    'versions',
    effectiveVersionId,
    '.am-verified.json'
  );

  // Fast-path check: if this exact version + Fabric + asset index was already verified and classpath JARs exist,
  // skip re-statting 3,500+ assets and re-parsing native zips on every launch!
  let fastVerified = false;
  if (fs.existsSync(verifiedMarkerPath) && fs.existsSync(clientJarPath) && fs.existsSync(assetIndexPath)) {
    try {
      const marker = JSON.parse(fs.readFileSync(verifiedMarkerPath, 'utf-8')) as {
        mcVersion?: string;
        fabricVersion?: string;
        loaderType?: string;
        assetIndexId?: string;
      };
      if (
        marker.mcVersion === profile.mcVersion &&
        marker.fabricVersion === profile.fabricVersion &&
        marker.loaderType === profile.loaderType &&
        marker.assetIndexId === assetIndexId
      ) {
        const requiredPaths = [...Array.from(cpByArtifact.values()), clientJarPath];
        await Promise.all(requiredPaths.map((p) => fs.promises.access(p)));
        fastVerified = true;
      }
    } catch {
      fastVerified = false;
    }
  }

  if (!fastVerified) {
    // Only queue missing/size-mismatched files
    const clientValid =
      fs.existsSync(clientJarPath) &&
      fs.statSync(clientJarPath).size > 0 &&
      (!vanillaJson.downloads.client.size ||
        fs.statSync(clientJarPath).size === vanillaJson.downloads.client.size);
    if (!clientValid) {
      libTasks.push(() =>
        downloadFileSafe(
          vanillaJson.downloads.client.url,
          clientJarPath,
          vanillaJson.downloads.client.size
        )
      );
    }

    for (const item of libChecks) {
      const ok =
        fs.existsSync(item.localPath) &&
        fs.statSync(item.localPath).size > 0 &&
        (!item.size || fs.statSync(item.localPath).size === item.size);
      if (!ok) {
        libTasks.push(async () => {
          try {
            await downloadFileSafe(item.url, item.localPath, item.size);
          } catch (err) {
            if (item.fallbackUrl) {
              await downloadFileSafe(item.fallbackUrl, item.localPath);
            } else {
              throw err;
            }
          }
        });
      }
    }

    if (libTasks.length > 0) {
      setLaunchProgress(
        profile.id,
        'Libraries & Client',
        `Downloading Minecraft ${profile.mcVersion} libraries (${libTasks.length} files)...`,
        0,
        libTasks.length
      );
      await runBatchDownloads(libTasks, 24, (done, total) => {
        setLaunchProgress(
          profile.id,
          'Libraries & Client',
          `Downloading libraries & Fabric dependencies (${done}/${total})...`,
          done,
          total
        );
      });
    }

    // Extract legacy natives if present
    for (const zipPath of nativeZipPaths) {
      if (!fs.existsSync(zipPath)) continue;
      const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
      for (const [entryName, file] of Object.entries(zip.files)) {
        if (file.dir || entryName.startsWith('META-INF/')) continue;
        const outPath = path.join(nativesDir, path.basename(entryName));
        if (!fs.existsSync(outPath)) {
          fs.writeFileSync(outPath, await file.async('nodebuffer'));
        }
      }
    }

    // 5. Download Asset Index & Missing Assets (checked concurrently)
    await downloadFileSafe(
      vanillaJson.assetIndex.url,
      assetIndexPath,
      vanillaJson.assetIndex.size
    );

    const assetIndexJson = JSON.parse(fs.readFileSync(assetIndexPath, 'utf-8')) as {
      objects: Record<string, { hash: string; size: number }>;
    };
    const assetTasks: Array<() => Promise<void>> = [];
    const objEntries = Object.values(assetIndexJson.objects || {});
    await Promise.all(
      objEntries.map(async (obj) => {
        const prefix = obj.hash.slice(0, 2);
        const objPath = path.join(mcDir, 'assets', 'objects', prefix, obj.hash);
        try {
          const st = await fs.promises.stat(objPath);
          if (st.size === obj.size) return;
        } catch {
          // missing
        }
        const url = `https://resources.download.minecraft.net/${prefix}/${obj.hash}`;
        assetTasks.push(() => downloadFileSafe(url, objPath, obj.size));
      })
    );

    if (assetTasks.length > 0) {
      setLaunchProgress(
        profile.id,
        'Game Assets',
        `Downloading Minecraft ${profile.mcVersion} assets (0/${assetTasks.length})...`,
        0,
        assetTasks.length
      );
      await runBatchDownloads(assetTasks, 32, (done, total) => {
        setLaunchProgress(
          profile.id,
          'Game Assets',
          `Downloading Minecraft ${profile.mcVersion} assets (${done}/${total})...`,
          done,
          total
        );
      });
    }

    try {
      fs.mkdirSync(path.dirname(verifiedMarkerPath), { recursive: true });
      fs.writeFileSync(
        verifiedMarkerPath,
        JSON.stringify({
          mcVersion: profile.mcVersion,
          fabricVersion: profile.fabricVersion,
          loaderType: profile.loaderType,
          assetIndexId,
          verifiedAt: new Date().toISOString(),
        }),
        'utf-8'
      );
    } catch {
      // non-fatal cache write error
    }
  }

  // 6. Build Classpath & Launch Arguments (with automatic Microsoft token refresh)
  const classpathEntries = [...Array.from(cpByArtifact.values()), clientJarPath];
  const classpathStr = classpathEntries.join(path.delimiter);

  const authCreds = await getStoredMcAuthCredentials(account?.id);
  if (account?.type === 'microsoft' && !authCreds.accessToken) {
    throw new Error(
      `Your official Microsoft session for "${account.username}" has expired. Open Accounts Manager and sign in with Microsoft again.`
    );
  }
  const accessToken = authCreds.accessToken || '0';
  const authXuid = account?.type === 'microsoft' ? authCreds.xuid || '0' : '0';
  const playerUuid = (account?.uuid || '00000000-0000-0000-0000-000000000000').replace(
    /-/g,
    ''
  );
  const playerName = account?.username || 'Player';
  const userType = account?.type === 'microsoft' ? 'msa' : 'legacy';

  const features: Record<string, boolean> = {
    has_custom_resolution: true,
    is_demo_user: false,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };

  const vars: Record<string, string> = {
    natives_directory: nativesDir,
    launcher_name: 'AM-CLIENT',
    launcher_version: APP_VERSION,
    classpath: classpathStr,
    auth_player_name: playerName,
    version_name: effectiveVersionId,
    game_directory: profileGameDir,
    assets_root: path.join(mcDir, 'assets'),
    assets_index_name: assetIndexId,
    auth_uuid: playerUuid,
    auth_access_token: accessToken,
    clientid: '0',
    auth_xuid: authXuid,
    user_type: userType,
    version_type: vanillaJson.type || 'release',
    resolution_width: String(profile.minecraftSettings.width || 1920),
    resolution_height: String(profile.minecraftSettings.height || 1080),
  };

  const ramMin = Math.min(1024, Math.max(512, Math.round(profile.ramMb / 2)));
  const userJvmFlags = profile.jvmArgs
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const perfJvmDefaults = [
    '-XX:+UseG1GC',
    '-XX:+ParallelRefProcEnabled',
    '-XX:MaxGCPauseMillis=50',
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+DisableExplicitGC',
    '-XX:G1NewSizePercent=30',
    '-XX:G1MaxNewSizePercent=40',
    '-XX:G1HeapRegionSize=8M',
    '-XX:G1ReservePercent=20',
    '-XX:InitiatingHeapOccupancyPercent=15',
    '-XX:+PerfDisableSharedMem',
  ];
  const existingKeys = new Set(userJvmFlags.map((f) => f.split('=')[0]));
  const mergedUserJvmFlags = [
    ...userJvmFlags,
    ...perfJvmDefaults.filter((f) => !existingKeys.has(f.split('=')[0])),
  ];

  let vanillaJvmArgs = resolveArgList(vanillaJson.arguments?.jvm, features, vars);
  if (vanillaJvmArgs.length === 0) {
    vanillaJvmArgs = [
      `-Djava.library.path=${nativesDir}`,
      '-cp',
      classpathStr,
    ];
  }
  const fabricJvmArgs = resolveArgList(fabricJson?.arguments?.jvm, features, vars);

  const mainClass = fabricJson?.mainClass || vanillaJson.mainClass;

  let gameArgs = resolveArgList(vanillaJson.arguments?.game, features, vars);
  if (gameArgs.length === 0 && vanillaJson.minecraftArguments) {
    gameArgs = vanillaJson.minecraftArguments
      .split(/\s+/)
      .filter(Boolean)
      .map((token) =>
        token.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (_m, k) => vars[k] || '')
      );
  }
  const fabricGameArgs = resolveArgList(fabricJson?.arguments?.game, features, vars);
  if (profile.minecraftSettings.fullscreen && !gameArgs.includes('--fullscreen')) {
    gameArgs.push('--fullscreen');
  }

  const fullJvmArgs = [
    `-Xms${ramMin}M`,
    `-Xmx${profile.ramMb}M`,
    ...mergedUserJvmFlags,
    ...fabricJvmArgs,
    ...vanillaJvmArgs,
  ];
  const allGameArgs = [...gameArgs, ...fabricGameArgs];
  const fullSpawnArgs = [...fullJvmArgs, mainClass, ...allGameArgs];

  // Ensure -cp doesn't exceed Windows CreateProcess command-line limit using @argfile if large
  const totalLen = fullSpawnArgs.reduce((acc, s) => acc + s.length + 3, 0);
  let spawnArgsToUse = fullSpawnArgs;
  if (totalLen > 24000) {
    const argFilePath = path.join(profileGameDir, 'am-launch.args');
    const escapedLines = fullSpawnArgs.map((arg) =>
      `"${arg.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    );
    fs.writeFileSync(argFilePath, escapedLines.join('\n'), 'utf-8');
    spawnArgsToUse = [`@${argFilePath}`];
  }

  // 7. Spawn Minecraft directly with Java!
  setLaunchProgress(
    profile.id,
    'Starting Minecraft',
    `Launching Minecraft ${profile.mcVersion} (${playerName})...`,
    1,
    1
  );

  const logFd = fs.openSync(launchLogPath, 'w');
  const commandDisplay = `"${javaInfo.path}" ${fullSpawnArgs
    .map((a) => (a.includes(' ') ? `"${a}"` : a))
    .join(' ')}`;

  const result = await new Promise<DirectLaunchResult>((resolve) => {
    let settled = false;
    const child = spawn(javaInfo.path, spawnArgsToUse, {
      cwd: profileGameDir,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
    });

    const finish = (res: DirectLaunchResult) => {
      if (settled) return;
      settled = true;
      try {
        fs.closeSync(logFd);
      } catch {
        // ignore
      }
      resolve(res);
    };

    child.on('error', (err) => {
      finish({
        launched: false,
        javaPath: javaInfo.path,
        javaVersion: javaInfo.version,
        mcDir,
        gameDir: profileGameDir,
        logPath: launchLogPath,
        commandLine: commandDisplay,
        crashOutput: `Failed to spawn Java process: ${err.message}`,
      });
    });

    child.on('exit', (code) => {
      if (settled) return;
      let logTail = '';
      try {
        if (fs.existsSync(launchLogPath)) {
          const lines = fs
            .readFileSync(launchLogPath, 'utf-8')
            .split(/\r?\n/)
            .filter(Boolean);
          logTail = lines.slice(-20).join('\n');
        }
      } catch {
        // ignore
      }
      finish({
        launched: false,
        javaPath: javaInfo.path,
        javaVersion: javaInfo.version,
        mcDir,
        gameDir: profileGameDir,
        logPath: launchLogPath,
        commandLine: commandDisplay,
        crashOutput:
          logTail || `Minecraft exited immediately with status code ${code ?? 'unknown'}.`,
      });
    });

    // If Minecraft stays alive past 1.5s, detach cleanly so it keeps running independently
    setTimeout(() => {
      if (settled) return;
      child.unref();
      finish({
        launched: true,
        pid: child.pid,
        javaPath: javaInfo.path,
        javaVersion: javaInfo.version,
        mcDir,
        gameDir: profileGameDir,
        logPath: launchLogPath,
        commandLine: commandDisplay,
      });
    }, 1500);
  });

  clearLaunchProgress(profile.id);
  return result;
}
