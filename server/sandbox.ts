import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import type { InstalledMod, SandboxingScanResult } from '../src/types/client.ts';
import { getProfileModsDir, loadState, updateProfileInState } from './store.ts';

export type SandboxMode = 'standard' | 'strict';

export interface JarScanVerdict {
  status: 'safe' | 'warning' | 'blocked';
  score: number;
  reasons: string[];
  scannedAt: string;
}

const MAX_ZIP_ENTRIES = 600;
const MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_SCAN_BYTES = 20 * 1024 * 1024;

// Well-known, widely audited Fabric ecosystem mods that legitimately use low-level
// reflection or networking hooks and are safe to reduce noise on in standard mode.
const VERIFIED_MOD_SLUGS = new Set([
  'fabric-api',
  'fabric-language-kotlin',
  'sodium',
  'lithium',
  'iris',
  'indium',
  'ferritecore',
  'ferrite-core',
  'modmenu',
  'cloth-config',
  'entityculling',
  'immediatelyfast',
  'dynamic-fps',
  'reeses-sodium-options',
  'sodium-extra',
  'jade',
  'jei',
  'roughly-enough-items',
  'appleskin',
  'xaeros-minimap',
  'xaeros-world-map',
  'journeymap',
  'mouse-tweaks',
  'clumps',
  'continuity',
  'lambdynamiclights',
  'litematica',
  'tweakeroo',
  'malilib',
  'betterf3',
  'spark',
  'create-fabric',
  'waystones',
  'patchouli',
  'trinkets',
  'geckolib',
  'zoomify',
  'modernfix',
  'starlight',
  'krypton',
  'memoryleakfix',
  'lazydfu',
  'voicechat',
  'simple-voice-chat',
]);

interface HeuristicRule {
  id: string;
  weight: number;
  label: string;
  patterns: RegExp[];
}

const HEURISTIC_RULES: HeuristicRule[] = [
  {
    id: 'discord_stealer',
    weight: 60,
    label: 'Accesses Discord local token storage paths',
    patterns: [
      /discord[\\/]+local\s+storage[\\/]+leveldb/i,
      /discordcanary[\\/]+local\s+storage/i,
      /discordptb[\\/]+local\s+storage/i,
      /Lightcord[\\/]+Local\s+Storage/i,
    ],
  },
  {
    id: 'browser_creds',
    weight: 55,
    label: 'References browser credential or cookie databases',
    patterns: [
      /Google[\\/]+Chrome[\\/]+User\s+Data/i,
      /Login\s+Data/i,
      /Local\s+State/i,
      /Microsoft[\\/]+Edge[\\/]+User\s+Data/i,
      /BraveSoftware[\\/]+Brave-Browser/i,
    ],
  },
  {
    id: 'webhook_exfil',
    weight: 50,
    label: 'Contains hardcoded Discord webhook exfiltration URL',
    patterns: [
      /discord(?:app)?\.com\/api\/webhooks\/\d+/i,
      /api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/i,
    ],
  },
  {
    id: 'mc_session_steal',
    weight: 45,
    label: 'Reads Minecraft launcher authentication token files',
    patterns: [
      /launcher_profiles\.json/i,
      /launcher_accounts\.json/i,
      /feather[\\/]+accounts\.json/i,
      /\.lunarclient[\\/]+settings[\\/]+game[\\/]+accounts/i,
      /PrismLauncher[\\/]+accounts\.json/i,
    ],
  },
  {
    id: 'sensitive_os_paths',
    weight: 45,
    label: 'Targets sensitive system credential directories (.ssh / .aws)',
    patterns: [/[\\/]\.ssh[\\/]+id_rsa/i, /[\\/]\.aws[\\/]+credentials/i],
  },
  {
    id: 'shell_exec',
    weight: 30,
    label: 'Invokes OS command execution APIs (Runtime.exec / ProcessBuilder)',
    patterns: [
      /java\/lang\/ProcessBuilder/,
      /getRuntime\(\)Ljava\/lang\/Runtime;[\s\S]{0,120}exec/i,
      /cmd\.exe\s*\/c/i,
      /powershell(?:\.exe)?\s+-(?:enc|encodedcommand|w\s+hidden|executionpolicy\s+bypass)/i,
      /\/bin\/sh\s+-c/i,
    ],
  },
  {
    id: 'native_or_remote_loader',
    weight: 28,
    label: 'Uses dynamic remote class loading or native library injection',
    patterns: [
      /java\/net\/URLClassLoader/,
      /defineClass/,
      /java\/lang\/System[\s\S]{0,60}loadLibrary/,
      /powershell.*DownloadString/i,
      /curl\s+-fsSL/i,
      /wget\s+-q/i,
    ],
  },
  {
    id: 'crypto_obfuscation',
    weight: 25,
    label: 'Heavy reflection combined with Base64 payload decoding',
    patterns: [
      /java\/util\/Base64\$Decoder/,
      /javax\/crypto\/Cipher/,
    ],
  },
  {
    id: 'suspicious_file_exec',
    weight: 30,
    label: 'Drops or references executable payloads (.exe / .ps1 / .bat / .vbs)',
    patterns: [
      /(?:svchost|updater|stage\d|payload|rat|grabber)\.(?:exe|ps1|bat|vbs|scr)/i,
      /AppData[\\/]+Roaming[\\/]+Microsoft[\\/]+Windows[\\/]+Start Menu/i,
    ],
  },
];

export function isVerifiedModSlug(slug?: string | null): boolean {
  if (!slug) return false;
  return VERIFIED_MOD_SLUGS.has(slug.trim().toLowerCase());
}

/**
 * Statically scans a .jar buffer for suspicious or malicious patterns.
 * Uses strict entry-count and decompression caps to stay resilient against zip bombs.
 */
export async function scanJarBuffer(
  buffer: Buffer,
  meta: {
    fileName?: string;
    slug?: string;
    mode?: SandboxMode;
  } = {}
): Promise<JarScanVerdict> {
  const mode: SandboxMode = meta.mode === 'strict' ? 'strict' : 'standard';
  const scannedAt = new Date().toISOString();
  const blockThreshold = mode === 'strict' ? 40 : 60;
  const warnThreshold = mode === 'strict' ? 20 : 28;
  const verified = isVerifiedModSlug(meta.slug);

  if (!buffer || buffer.byteLength < 64 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    return {
      status: 'blocked',
      score: 100,
      reasons: ['Invalid JAR/ZIP archive signature'],
      scannedAt,
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return {
      status: 'warning',
      score: 35,
      reasons: ['Archive could not be parsed for static inspection'],
      scannedAt,
    };
  }

  const matchedRuleIds = new Set<string>();
  const reasons: string[] = [];
  let score = 0;

  let entriesInspected = 0;
  let totalBytesRead = 0;
  let nestedExecutableCount = 0;
  let hasReflection = false;
  let hasBase64 = false;
  let hasExternalIpUrl = false;
  let hasFabricManifest = false;

  const entries = Object.entries(zip.files);
  for (const [entryPath, fileObj] of entries) {
    if (fileObj.dir) continue;
    const lowerPath = entryPath.toLowerCase();

    if (lowerPath === 'fabric.mod.json') {
      hasFabricManifest = true;
    }

    if (
      lowerPath.endsWith('.exe') ||
      lowerPath.endsWith('.bat') ||
      lowerPath.endsWith('.ps1') ||
      lowerPath.endsWith('.vbs') ||
      lowerPath.endsWith('.scr') ||
      lowerPath.endsWith('.sh')
    ) {
      nestedExecutableCount += 1;
    }

    const shouldInspect =
      lowerPath.endsWith('.class') ||
      lowerPath.endsWith('.json') ||
      lowerPath.endsWith('.txt') ||
      lowerPath.endsWith('.properties') ||
      lowerPath.endsWith('.cfg') ||
      lowerPath.endsWith('.toml') ||
      lowerPath.endsWith('.mcmeta') ||
      lowerPath.endsWith('.js');

    if (!shouldInspect) continue;
    if (entriesInspected >= MAX_ZIP_ENTRIES || totalBytesRead >= MAX_TOTAL_SCAN_BYTES) {
      break;
    }

    const approxSize = Number(
      (fileObj as unknown as { _data?: { uncompressedSize?: number } })._data
        ?.uncompressedSize || 0
    );
    if (approxSize > MAX_ENTRY_BYTES) continue;

    try {
      const bytes = await fileObj.async('nodebuffer');
      if (bytes.byteLength > MAX_ENTRY_BYTES) continue;
      totalBytesRead += bytes.byteLength;
      entriesInspected += 1;

      const ascii = bytes.toString('latin1');
      if (!hasReflection && ascii.includes('java/lang/reflect/Method')) {
        hasReflection = true;
      }
      if (!hasBase64 && ascii.includes('java/util/Base64')) {
        hasBase64 = true;
      }
      if (
        !hasExternalIpUrl &&
        /https?:\/\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d{2,5})?\//.test(ascii)
      ) {
        hasExternalIpUrl = true;
      }

      for (const rule of HEURISTIC_RULES) {
        if (matchedRuleIds.has(rule.id)) continue;
        if (rule.patterns.some((re) => re.test(ascii))) {
          matchedRuleIds.add(rule.id);
          // Skip noisy generic reflection/loader rules for well-known verified mods in standard mode
          if (
            verified &&
            mode === 'standard' &&
            (rule.id === 'native_or_remote_loader' ||
              rule.id === 'crypto_obfuscation' ||
              rule.id === 'shell_exec')
          ) {
            continue;
          }
          score += rule.weight;
          reasons.push(rule.label);
        }
      }
    } catch {
      // Skip unreadable entry cleanly
    }
  }

  if (nestedExecutableCount > 0) {
    score += 65;
    reasons.push(`Contains ${nestedExecutableCount} embedded executable/script file(s)`);
  }

  if (hasExternalIpUrl && (!verified || mode === 'strict')) {
    score += 35;
    reasons.push('Connects directly to a hardcoded raw IP address URL');
  }

  if (hasReflection && hasBase64 && !verified) {
    score += 20;
    reasons.push('Combines Base64 decoding with runtime method reflection');
  }

  if (!hasFabricManifest && mode === 'strict' && !verified) {
    score += 15;
    reasons.push('Missing fabric.mod.json metadata manifest');
  }

  if (verified && mode === 'standard' && score < blockThreshold) {
    score = Math.max(0, Math.min(score, 20));
  }

  const finalScore = Math.min(100, score);
  let status: JarScanVerdict['status'] = 'safe';
  if (finalScore >= blockThreshold) {
    status = 'blocked';
  } else if (finalScore >= warnThreshold) {
    status = 'warning';
  }

  return {
    status,
    score: finalScore,
    reasons,
    scannedAt,
  };
}

export function quarantineModFile(modsDir: string, fileName: string): boolean {
  const safeBase = path.basename(fileName);
  const enabledPath = path.resolve(modsDir, safeBase);
  const disabledPath = path.resolve(modsDir, `${safeBase}.disabled`);
  if (
    !enabledPath.startsWith(modsDir + path.sep) ||
    !disabledPath.startsWith(modsDir + path.sep)
  ) {
    return false;
  }
  if (fs.existsSync(enabledPath)) {
    fs.renameSync(enabledPath, disabledPath);
    return true;
  }
  return false;
}

export async function scanProfileMods(
  profileId: string,
  requestedMode?: SandboxMode
): Promise<SandboxingScanResult> {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) {
    throw new Error('Profile not found');
  }

  const mode: SandboxMode =
    requestedMode || state.settings.sandboxingMode || 'standard';
  const autoBlock = Boolean(state.settings.sandboxingBeta);
  const modsDir = getProfileModsDir(profileId);

  let safe = 0;
  let warnings = 0;
  let blocked = 0;
  let trusted = 0;
  const results: SandboxingScanResult['results'] = [];
  const nextMods: InstalledMod[] = [];

  for (const mod of profile.mods) {
    if (mod.sandboxTrusted) {
      trusted += 1;
      safe += 1;
      nextMods.push({
        ...mod,
        sandboxStatus: 'safe',
        sandboxScore: mod.sandboxScore ?? 0,
      });
      results.push({
        projectId: mod.projectId,
        title: mod.title,
        fileName: mod.fileName,
        status: 'safe',
        score: 0,
        reasons: ['Marked as trusted by user'],
        quarantined: false,
      });
      continue;
    }

    const safeBase = path.basename(mod.fileName);
    const enabledPath = path.resolve(modsDir, safeBase);
    const disabledPath = path.resolve(modsDir, `${safeBase}.disabled`);
    const targetPath =
      enabledPath.startsWith(modsDir + path.sep) && fs.existsSync(enabledPath)
        ? enabledPath
        : disabledPath.startsWith(modsDir + path.sep) && fs.existsSync(disabledPath)
          ? disabledPath
          : null;

    if (!targetPath) {
      nextMods.push({
        ...mod,
        sandboxStatus: mod.sandboxStatus || 'unscanned',
      });
      continue;
    }

    const buffer = fs.readFileSync(targetPath);
    const verdict = await scanJarBuffer(buffer, {
      fileName: mod.fileName,
      slug: mod.slug,
      mode,
    });

    let quarantined = false;
    let enabled = mod.enabled;
    if (autoBlock && verdict.status === 'blocked' && mod.enabled) {
      quarantined = quarantineModFile(modsDir, mod.fileName);
      if (quarantined) enabled = false;
    }

    if (verdict.status === 'blocked') blocked += 1;
    else if (verdict.status === 'warning') warnings += 1;
    else safe += 1;

    nextMods.push({
      ...mod,
      enabled,
      sandboxStatus: verdict.status,
      sandboxScore: verdict.score,
      sandboxReasons: verdict.reasons,
      sandboxScannedAt: verdict.scannedAt,
    });

    results.push({
      projectId: mod.projectId,
      title: mod.title,
      fileName: mod.fileName,
      status: verdict.status,
      score: verdict.score,
      reasons: verdict.reasons,
      quarantined,
    });
  }

  updateProfileInState(profileId, (p) => ({
    ...p,
    mods: nextMods,
  }));

  return {
    scanned: results.length,
    safe,
    warnings,
    blocked,
    trusted,
    mode,
    results,
  };
}

export function trustModInProfile(
  profileId: string,
  projectId: string,
  trusted = true
): InstalledMod | null {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) return null;
  const mod = profile.mods.find((m) => m.projectId === projectId);
  if (!mod) return null;

  const modsDir = getProfileModsDir(profileId);
  const safeBase = path.basename(mod.fileName);
  const enabledPath = path.resolve(modsDir, safeBase);
  const disabledPath = path.resolve(modsDir, `${safeBase}.disabled`);

  let nextEnabled = mod.enabled;
  if (
    trusted &&
    !mod.enabled &&
    disabledPath.startsWith(modsDir + path.sep) &&
    enabledPath.startsWith(modsDir + path.sep) &&
    fs.existsSync(disabledPath)
  ) {
    fs.renameSync(disabledPath, enabledPath);
    nextEnabled = true;
  }

  let updatedMod: InstalledMod | null = null;
  updateProfileInState(profileId, (p) => ({
    ...p,
    mods: p.mods.map((m) => {
      if (m.projectId !== projectId) return m;
      updatedMod = {
        ...m,
        enabled: nextEnabled,
        sandboxTrusted: trusted,
        sandboxStatus: trusted ? 'safe' : m.sandboxStatus || 'unscanned',
      };
      return updatedMod;
    }),
  }));

  return updatedMod;
}
