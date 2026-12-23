import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import type {
  ClientProfile,
  InstalledMod,
  ModCategory,
  ModrinthProjectDetail,
  ModrinthSearchHit,
  ModrinthVersion,
} from '../src/types/client.ts';
import { createDefaultProfile } from '../src/data/defaults.ts';
import {
  createProfileInState,
  ensureProfileDirectories,
  getProfileDir,
  getProfileModsDir,
  loadState,
  reconcileProfileModsFromDisk,
  updateProfileInState,
} from './store.ts';
import { scanJarBuffer } from './sandbox.ts';

const CF_FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AM-CLIENT/2.0',
  Accept: 'application/json',
};

const CURATED_CURSEFORGE_MOD_SLUGS: Array<{
  slug: string;
  category: ModCategory;
}> = [
  { slug: 'sodium', category: 'optimization' },
  { slug: 'lithium', category: 'optimization' },
  { slug: 'immediatelyfast', category: 'optimization' },
  { slug: 'dynamic-fps', category: 'optimization' },
  { slug: 'reeses-sodium-options', category: 'optimization' },
  { slug: 'fabric-api', category: 'utility' },
  { slug: 'modmenu', category: 'utility' },
  { slug: 'cloth-config', category: 'utility' },
  { slug: 'fabric-language-kotlin', category: 'utility' },
  { slug: 'jei', category: 'utility' },
  { slug: 'roughly-enough-items', category: 'utility' },
  { slug: 'jade', category: 'utility' },
  { slug: 'appleskin', category: 'utility' },
  { slug: 'xaeros-minimap', category: 'utility' },
  { slug: 'xaeros-world-map', category: 'utility' },
  { slug: 'journeymap', category: 'utility' },
  { slug: 'mouse-tweaks', category: 'utility' },
  { slug: 'clumps', category: 'optimization' },
  { slug: 'continuity', category: 'decoration' },
  { slug: 'lambdynamiclights', category: 'decoration' },
  { slug: 'cit-resewn', category: 'decoration' },
  { slug: 'litematica', category: 'utility' },
  { slug: 'tweakeroo', category: 'utility' },
  { slug: 'malilib', category: 'utility' },
  { slug: 'betterf3', category: 'utility' },
  { slug: 'spark', category: 'optimization' },
  { slug: 'create-fabric', category: 'technology' },
  { slug: 'waystones', category: 'worldgen' },
  { slug: 'patchouli', category: 'magic' },
  { slug: 'trinkets', category: 'equipment' },
  { slug: 'geckolib', category: 'mobs' },
  { slug: 'zoomify', category: 'utility' },
];

const CURATED_CURSEFORGE_MODPACK_SLUGS: Array<{
  slug: string;
  category: ModCategory;
}> = [
  { slug: 'better-mc-fabric-bmc2', category: 'all' },
  { slug: 'all-of-fabric-7', category: 'technology' },
  { slug: 'prominence-2-rpg', category: 'magic' },
  { slug: 'rlcraft', category: 'mobs' },
  { slug: 'all-the-mods-10', category: 'technology' },
  { slug: 'dawn-craft', category: 'worldgen' },
  { slug: 'skyfactory-4', category: 'technology' },
];

interface CfWidgetFile {
  id: number;
  url: string;
  display: string;
  name: string;
  type: 'release' | 'beta' | 'alpha' | string;
  version: string;
  filesize: number;
  versions: string[];
  downloads: number;
  uploaded_at: string;
}

interface CfWidgetProject {
  id: number;
  title: string;
  summary: string;
  game: string;
  type: string;
  urls?: { curseforge?: string };
  thumbnail?: string;
  downloads?: { monthly?: number; total?: number };
  members?: Array<{ title?: string; username?: string }>;
  categories?: string[];
  files?: CfWidgetFile[];
}

const cfProjectCache = new Map<
  string,
  { data: CfWidgetProject; expiresAt: number }
>();

function isSafeCurseForgeCdnUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    return (
      u.hostname === 'mediafilez.forgecdn.net' ||
      u.hostname === 'edge.forgecdn.net' ||
      u.hostname.endsWith('.forgecdn.net')
    );
  } catch {
    return false;
  }
}

export function buildCurseForgeCdnUrl(fileId: number, fileName: string): string {
  const high = Math.floor(fileId / 1000);
  const low = fileId % 1000;
  return `https://mediafilez.forgecdn.net/files/${high}/${low}/${encodeURIComponent(fileName)}`;
}

function extractCurseForgeSlugOrId(rawInput: string): {
  kind?: 'mc-mods' | 'modpacks';
  slugOrId: string;
} {
  const trimmed = rawInput.trim();
  const urlMatch = trimmed.match(
    /curseforge\.com\/minecraft\/(mc-mods|modpacks)\/([a-zA-Z0-9_-]+)/i
  );
  if (urlMatch) {
    return {
      kind: urlMatch[1].toLowerCase() as 'mc-mods' | 'modpacks',
      slugOrId: urlMatch[2].toLowerCase(),
    };
  }
  const cfPrefix = trimmed.replace(/^cf-/i, '');
  if (/^\d+$/.test(cfPrefix)) {
    return { slugOrId: cfPrefix };
  }
  return {
    slugOrId: trimmed
      .toLowerCase()
      .replace(/[^a-z0-9\s_-]/g, '')
      .trim()
      .replace(/\s+/g, '-'),
  };
}

async function fetchCfWidget(
  slugOrId: string,
  kind: 'mc-mods' | 'modpacks' = 'mc-mods'
): Promise<CfWidgetProject | null> {
  const clean = slugOrId.replace(/^cf-/i, '').trim();
  if (!clean) return null;
  const cacheKey = `${kind}:${clean}`;
  const cached = cfProjectCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const endpoint = /^\d+$/.test(clean)
    ? `https://api.cfwidget.com/${encodeURIComponent(clean)}`
    : `https://api.cfwidget.com/minecraft/${kind}/${encodeURIComponent(clean)}`;

  try {
    const res = await fetch(endpoint, { headers: CF_FETCH_HEADERS });
    if (!res.ok) return null;
    const data = (await res.json()) as CfWidgetProject;
    if (!data || !data.id || !data.title) return null;
    cfProjectCache.set(cacheKey, {
      data,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return data;
  } catch {
    return null;
  }
}

function mapCfWidgetToHit(
  proj: CfWidgetProject,
  slugHint: string,
  categoryHint: ModCategory,
  projectType: 'mod' | 'modpack'
): ModrinthSearchHit {
  const files = proj.files || [];
  const mcSet = new Set<string>();
  for (const f of files.slice(0, 60)) {
    for (const v of f.versions || []) {
      if (/^\d+\.\d+(\.\d+)?$/.test(v)) mcSet.add(v);
    }
    if (f.version && /^\d+\.\d+(\.\d+)?$/.test(f.version)) {
      mcSet.add(f.version);
    }
  }
  const author =
    proj.members?.[0]?.username || proj.members?.[0]?.title || 'CurseForge';
  const latestFile = files[0];
  return {
    project_id: `cf-${proj.id}`,
    project_type: projectType,
    slug: slugHint,
    author,
    title: proj.title,
    description: proj.summary || '',
    categories: [
      ...(proj.categories || []).map((c) => c.toLowerCase()),
      categoryHint,
    ],
    display_categories: proj.categories || [categoryHint],
    versions: Array.from(mcSet),
    downloads: proj.downloads?.total ?? 0,
    follows: proj.downloads?.monthly ?? 0,
    icon_url: proj.thumbnail || '',
    date_created: latestFile?.uploaded_at || '',
    date_modified: latestFile?.uploaded_at || '',
    latest_version: latestFile ? String(latestFile.id) : '',
    license: 'CurseForge',
    client_side: 'required',
    server_side: 'optional',
    source: 'curseforge',
    sourceUrl: proj.urls?.curseforge,
  };
}

interface OfficialCfMod {
  id: number;
  slug: string;
  name: string;
  summary: string;
  downloadCount: number;
  thumbsUpCount?: number;
  authors?: Array<{ name: string }>;
  logo?: { thumbnailUrl?: string; url?: string } | null;
  categories?: Array<{ name: string; slug: string }>;
  links?: { websiteUrl?: string };
  latestFilesIndexes?: Array<{
    gameVersion: string;
    fileId: number;
    filename: string;
    modLoader?: number;
  }>;
  latestFiles?: Array<{
    id: number;
    displayName: string;
    fileName: string;
    releaseType: number;
    fileLength: number;
    downloadUrl: string | null;
    fileDate: string;
    gameVersions: string[];
    downloadCount: number;
    hashes?: Array<{ value: string; algo: number }>;
  }>;
}

function getCurseForgeApiKey(): string {
  return (process.env.CURSEFORGE_API_KEY || '').trim();
}

export async function searchCurseForgeMods(params: {
  query?: string;
  category?: ModCategory;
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
  const projectType = params.projectType === 'modpack' ? 'modpack' : 'mod';
  const offset = params.offset ?? 0;
  const limit = params.limit ?? 24;
  const apiKey = getCurseForgeApiKey();

  if (apiKey) {
    const qs = new URLSearchParams({
      gameId: '432',
      classId: projectType === 'modpack' ? '4471' : '6',
      index: String(offset),
      pageSize: String(limit),
      sortField:
        params.index === 'updated'
          ? '3'
          : params.index === 'relevance'
            ? '1'
            : '6',
      sortOrder: 'desc',
    });
    if (projectType === 'mod') {
      qs.set('modLoaderType', '4'); // Fabric
    }
    if (params.mcVersion && params.mcVersion !== 'all') {
      qs.set('gameVersion', params.mcVersion);
    }
    if (params.query?.trim()) {
      qs.set('searchFilter', params.query.trim());
    }

    const res = await fetch(
      `https://api.curseforge.com/v1/mods/search?${qs.toString()}`,
      {
        headers: {
          ...CF_FETCH_HEADERS,
          'x-api-key': apiKey,
        },
      }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        data: OfficialCfMod[];
        pagination?: { totalCount?: number };
      };
      const hits: ModrinthSearchHit[] = (json.data || []).map((m) => ({
        project_id: `cf-${m.id}`,
        project_type: projectType,
        slug: m.slug,
        author: m.authors?.[0]?.name || 'CurseForge',
        title: m.name,
        description: m.summary || '',
        categories: (m.categories || []).map((c) => c.slug),
        display_categories: (m.categories || []).map((c) => c.name),
        versions: Array.from(
          new Set((m.latestFilesIndexes || []).map((f) => f.gameVersion))
        ),
        downloads: m.downloadCount || 0,
        follows: m.thumbsUpCount || 0,
        icon_url: m.logo?.thumbnailUrl || m.logo?.url || '',
        date_created: m.latestFiles?.[0]?.fileDate || '',
        date_modified: m.latestFiles?.[0]?.fileDate || '',
        latest_version: m.latestFiles?.[0]
          ? String(m.latestFiles[0].id)
          : '',
        license: 'CurseForge',
        client_side: 'required',
        server_side: 'optional',
        source: 'curseforge',
        sourceUrl: m.links?.websiteUrl,
      }));
      return {
        hits,
        total_hits: json.pagination?.totalCount ?? hits.length,
        offset,
        limit,
      };
    }
  }

  // Keyless live CurseForge catalog + direct slug / URL / project-ID lookup
  const kind: 'mc-mods' | 'modpacks' =
    projectType === 'modpack' ? 'modpacks' : 'mc-mods';
  const catalog =
    projectType === 'modpack'
      ? CURATED_CURSEFORGE_MODPACK_SLUGS
      : CURATED_CURSEFORGE_MOD_SLUGS;

  const queryRaw = (params.query || '').trim();
  const queryLower = queryRaw.toLowerCase();

  let matchedSlugs = catalog.filter((entry) => {
    if (
      params.category &&
      params.category !== 'all' &&
      projectType === 'mod' &&
      entry.category !== params.category
    ) {
      return false;
    }
    if (!queryLower) return true;
    const readable = entry.slug.replace(/-/g, ' ');
    return entry.slug.includes(queryLower) || readable.includes(queryLower);
  });

  // Direct slug / URL / numeric ID probe when searching
  let directHit: ModrinthSearchHit | null = null;
  if (queryRaw) {
    const parsedQuery = extractCurseForgeSlugOrId(queryRaw);
    if (parsedQuery.slugOrId) {
      const targetKind = parsedQuery.kind || kind;
      const directProj = await fetchCfWidget(parsedQuery.slugOrId, targetKind);
      if (directProj) {
        directHit = mapCfWidgetToHit(
          directProj,
          parsedQuery.slugOrId,
          params.category || 'all',
          targetKind === 'modpacks' ? 'modpack' : projectType
        );
      }
    }
  }

  // Cap live cfwidget fetches when browsing all
  if (!queryLower && matchedSlugs.length > limit) {
    matchedSlugs = matchedSlugs.slice(offset, offset + limit);
  }

  const fetched = await Promise.all(
    matchedSlugs.map(async (entry) => {
      const proj = await fetchCfWidget(entry.slug, kind);
      if (!proj) return null;
      return mapCfWidgetToHit(proj, entry.slug, entry.category, projectType);
    })
  );

  let results = fetched.filter((h): h is ModrinthSearchHit => Boolean(h));

  if (directHit && !results.some((r) => r.project_id === directHit!.project_id)) {
    results = [directHit, ...results];
  }

  // Filter by MC version & Fabric loader when applicable
  if (params.mcVersion && params.mcVersion !== 'all' && projectType === 'mod') {
    const filteredByMc = results.filter(
      (h) => h.versions.length === 0 || h.versions.includes(params.mcVersion!)
    );
    if (filteredByMc.length > 0 || !queryRaw) {
      results = filteredByMc;
    }
  }

  if (params.index === 'updated') {
    results.sort((a, b) =>
      (b.date_modified || '').localeCompare(a.date_modified || '')
    );
  } else {
    results.sort((a, b) => b.downloads - a.downloads);
  }

  return {
    hits: results,
    total_hits: results.length,
    offset,
    limit,
  };
}

export async function getCurseForgeProjectDetailAndVersions(
  idOrSlug: string,
  mcVersion?: string,
  projectType: 'mod' | 'modpack' = 'mod'
): Promise<{
  detail: ModrinthProjectDetail;
  versions: ModrinthVersion[];
}> {
  const cleanId = idOrSlug.replace(/^cf-/i, '').trim();
  const apiKey = getCurseForgeApiKey();

  if (apiKey && /^\d+$/.test(cleanId)) {
    const headers = { ...CF_FETCH_HEADERS, 'x-api-key': apiKey };
    const [modRes, filesRes] = await Promise.all([
      fetch(`https://api.curseforge.com/v1/mods/${cleanId}`, { headers }),
      fetch(
        `https://api.curseforge.com/v1/mods/${cleanId}/files?pageSize=50${
          mcVersion && mcVersion !== 'all'
            ? `&gameVersion=${encodeURIComponent(mcVersion)}`
            : ''
        }${projectType === 'mod' ? '&modLoaderType=4' : ''}`,
        { headers }
      ),
    ]);
    if (modRes.ok && filesRes.ok) {
      const modJson = (await modRes.json()) as { data: OfficialCfMod };
      const filesJson = (await filesRes.json()) as {
        data: NonNullable<OfficialCfMod['latestFiles']>;
      };
      const m = modJson.data;
      const versions: ModrinthVersion[] = (filesJson.data || []).map((f) => {
        const sha1 = f.hashes?.find((h) => h.algo === 1)?.value || '';
        const dlUrl =
          f.downloadUrl || buildCurseForgeCdnUrl(f.id, f.fileName);
        return {
          id: String(f.id),
          project_id: `cf-${m.id}`,
          name: f.displayName || f.fileName,
          version_number: f.displayName || f.fileName,
          changelog: '',
          dependencies: [],
          game_versions: f.gameVersions || [],
          version_type:
            f.releaseType === 1
              ? 'release'
              : f.releaseType === 2
                ? 'beta'
                : 'alpha',
          loaders: ['fabric'],
          featured: f.releaseType === 1,
          date_published: f.fileDate,
          downloads: f.downloadCount || 0,
          files: [
            {
              hashes: { sha512: '', sha1 },
              url: dlUrl,
              filename: f.fileName,
              primary: true,
              size: f.fileLength || 0,
            },
          ],
        };
      });
      return {
        detail: {
          id: `cf-${m.id}`,
          slug: m.slug,
          title: m.name,
          description: m.summary || '',
          body: m.summary || '',
          categories: (m.categories || []).map((c) => c.name),
          client_side: 'required',
          server_side: 'optional',
          downloads: m.downloadCount || 0,
          followers: m.thumbsUpCount || 0,
          icon_url: m.logo?.thumbnailUrl || m.logo?.url || null,
          source_url: m.links?.websiteUrl || null,
          issues_url: null,
          wiki_url: null,
          discord_url: null,
          license: { id: 'CurseForge', name: 'CurseForge', url: m.links?.websiteUrl || null },
          versions: versions.map((v) => v.id),
          game_versions: Array.from(new Set(versions.flatMap((v) => v.game_versions))),
          loaders: ['fabric'],
          gallery: [],
        },
        versions,
      };
    }
  }

  const kind: 'mc-mods' | 'modpacks' =
    projectType === 'modpack' ? 'modpacks' : 'mc-mods';
  let proj = await fetchCfWidget(cleanId, kind);
  if (!proj && kind === 'mc-mods') {
    proj = await fetchCfWidget(cleanId, 'modpacks');
  }
  if (!proj) {
    throw new Error(`CurseForge project "${idOrSlug}" could not be loaded.`);
  }

  let cfFiles = proj.files || [];
  if (projectType === 'mod') {
    const fabricFiles = cfFiles.filter(
      (f) =>
        f.versions?.some((v) => v.toLowerCase() === 'fabric') ||
        f.name.toLowerCase().includes('fabric') ||
        f.display.toLowerCase().includes('fabric') ||
        (!f.name.toLowerCase().includes('forge') &&
          !f.name.toLowerCase().includes('neoforge'))
    );
    if (fabricFiles.length > 0) {
      cfFiles = fabricFiles;
    }
  }

  if (mcVersion && mcVersion !== 'all') {
    const versionMatches = cfFiles.filter(
      (f) =>
        f.version === mcVersion ||
        f.versions?.includes(mcVersion)
    );
    if (versionMatches.length > 0) {
      cfFiles = versionMatches;
    }
  }

  const versions: ModrinthVersion[] = cfFiles.slice(0, 40).map((f) => {
    const gameVersions = (f.versions || []).filter((v) =>
      /^\d+\.\d+(\.\d+)?$/.test(v)
    );
    if (gameVersions.length === 0 && f.version) {
      gameVersions.push(f.version);
    }
    return {
      id: String(f.id),
      project_id: `cf-${proj!.id}`,
      name: f.display || f.name,
      version_number: f.display || f.name,
      changelog: '',
      dependencies: [],
      game_versions: gameVersions,
      version_type:
        f.type === 'release' || f.type === 'beta' || f.type === 'alpha'
          ? f.type
          : 'release',
      loaders: ['fabric'],
      featured: f.type === 'release',
      date_published: f.uploaded_at || '',
      downloads: f.downloads || 0,
      files: [
        {
          hashes: { sha512: '', sha1: '' },
          url: buildCurseForgeCdnUrl(f.id, f.name),
          filename: f.name,
          primary: true,
          size: f.filesize || 0,
        },
      ],
    };
  });

  const detail: ModrinthProjectDetail = {
    id: `cf-${proj.id}`,
    slug: cleanId,
    title: proj.title,
    description: proj.summary || '',
    body: proj.summary || '',
    categories: proj.categories || ['CurseForge'],
    client_side: 'required',
    server_side: 'optional',
    downloads: proj.downloads?.total ?? 0,
    followers: proj.downloads?.monthly ?? 0,
    icon_url: proj.thumbnail || null,
    source_url: proj.urls?.curseforge || null,
    issues_url: null,
    wiki_url: null,
    discord_url: null,
    license: {
      id: 'CurseForge',
      name: 'CurseForge',
      url: proj.urls?.curseforge || null,
    },
    versions: versions.map((v) => v.id),
    game_versions: Array.from(new Set(versions.flatMap((v) => v.game_versions))),
    loaders: ['fabric'],
    gallery: [],
  };

  return { detail, versions };
}

export async function installCurseForgeModToProfile(
  profileId: string,
  projectIdOrSlug: string,
  requestedFileId?: string
): Promise<{ installed: InstalledMod[]; skipped: string[] }> {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) {
    throw new Error('Profile not found');
  }

  const { detail, versions } = await getCurseForgeProjectDetailAndVersions(
    projectIdOrSlug,
    requestedFileId ? undefined : profile.mcVersion,
    'mod'
  );

  if (versions.length === 0) {
    throw new Error(
      `No compatible Fabric files found on CurseForge for "${detail.title}" (${profile.mcVersion}).`
    );
  }

  // Strictly match profile.mcVersion when no explicit file requested
  const compatibleForMc = requestedFileId
    ? versions
    : versions.filter(
        (v) =>
          v.game_versions.length === 0 ||
          v.game_versions.includes(profile.mcVersion)
      );

  if (compatibleForMc.length === 0 && !requestedFileId) {
    throw new Error(
      `No Fabric release of "${detail.title}" on CurseForge supports Minecraft ${profile.mcVersion}.`
    );
  }

  const chosenVersion =
    (requestedFileId
      ? versions.find((v) => v.id === requestedFileId)
      : undefined) ||
    compatibleForMc.find((v) => v.version_type === 'release') ||
    compatibleForMc[0];

  const primaryFile = chosenVersion?.files[0];
  if (!primaryFile || !isSafeCurseForgeCdnUrl(primaryFile.url)) {
    throw new Error(`No verified CurseForge CDN file available for ${detail.title}.`);
  }

  const existing = profile.mods.find((m) => m.projectId === detail.id);
  if (existing && !requestedFileId) {
    return { installed: [], skipped: [existing.title] };
  }

  ensureProfileDirectories(profileId);
  const modsDir = getProfileModsDir(profileId);

  const jarRes = await fetch(primaryFile.url, {
    headers: { 'User-Agent': CF_FETCH_HEADERS['User-Agent'] },
  });
  if (!jarRes.ok) {
    throw new Error(
      `Failed downloading ${primaryFile.filename} from CurseForge (${jarRes.status})`
    );
  }
  const buffer = Buffer.from(await jarRes.arrayBuffer());
  if (buffer.byteLength < 64 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error(`Downloaded file ${primaryFile.filename} is not a valid .jar archive.`);
  }

  const safeName = path
    .basename(primaryFile.filename)
    .replace(/[^a-zA-Z0-9._+-]/g, '_');
  const destPath = path.resolve(modsDir, safeName);
  if (!destPath.startsWith(modsDir + path.sep)) {
    throw new Error('Invalid mod destination path.');
  }

  fs.writeFileSync(destPath, buffer);

  if (existing && existing.fileName !== safeName) {
    const oldEnabled = path.join(modsDir, existing.fileName);
    const oldDisabled = path.join(modsDir, `${existing.fileName}.disabled`);
    if (fs.existsSync(oldEnabled)) fs.unlinkSync(oldEnabled);
    if (fs.existsSync(oldDisabled)) fs.unlinkSync(oldDisabled);
  }

  const sha512 = crypto.createHash('sha512').update(buffer).digest('hex');

  let sandboxFields: Partial<InstalledMod> = {};
  let nextEnabled = true;
  if (state.settings.sandboxingBeta && !existing?.sandboxTrusted) {
    const verdict = await scanJarBuffer(buffer, {
      fileName: safeName,
      slug: detail.slug,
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
      fs.renameSync(destPath, `${destPath}.disabled`);
    }
  }

  const installedMod: InstalledMod = {
    projectId: detail.id,
    slug: detail.slug,
    title: detail.title,
    author: 'CurseForge',
    description: detail.description,
    iconUrl: detail.icon_url || '',
    versionId: chosenVersion.id,
    versionNumber: chosenVersion.version_number,
    fileName: safeName,
    fileSize: buffer.byteLength,
    sha512,
    downloadUrl: primaryFile.url,
    gameVersions: chosenVersion.game_versions,
    loaders: ['fabric'],
    enabled: nextEnabled,
    installedAt: new Date().toISOString(),
    dependencies: [],
    isAutoDependency: false,
    updateAvailable: null,
    ...sandboxFields,
    ...(existing?.sandboxTrusted ? { sandboxTrusted: true, sandboxStatus: 'safe' } : {}),
  };

  updateProfileInState(profileId, (p) => {
    const filtered = p.mods.filter((m) => m.projectId !== detail.id);
    return {
      ...p,
      mods: [installedMod, ...filtered],
    };
  });

  return { installed: [installedMod], skipped: [] };
}

export async function installCurseForgeModpackToProfile(
  projectIdOrSlug: string,
  requestedFileId?: string,
  options: {
    createNewProfile?: boolean;
    targetProfileId?: string;
    profileName?: string;
  } = {}
): Promise<{
  profile: ClientProfile;
  installedCount: number;
  overridesCount: number;
  errors: string[];
  createdNewProfile: boolean;
}> {
  const { detail, versions } = await getCurseForgeProjectDetailAndVersions(
    projectIdOrSlug,
    undefined,
    'modpack'
  );
  if (versions.length === 0) {
    throw new Error(`No downloadable modpack archive found on CurseForge for ${detail.title}.`);
  }
  const targetVer =
    (requestedFileId
      ? versions.find((v) => v.id === requestedFileId)
      : undefined) ||
    versions.find((v) => v.version_type === 'release') ||
    versions[0];

  const primaryFile = targetVer.files[0];
  if (!primaryFile || !isSafeCurseForgeCdnUrl(primaryFile.url)) {
    throw new Error(`No valid CurseForge archive URL for ${detail.title}.`);
  }

  const zipRes = await fetch(primaryFile.url, {
    headers: { 'User-Agent': CF_FETCH_HEADERS['User-Agent'] },
  });
  if (!zipRes.ok) {
    throw new Error(`Failed downloading modpack archive (${zipRes.status})`);
  }
  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  const zip = await JSZip.loadAsync(zipBuf);

  const manifestEntry = zip.file('manifest.json');
  if (!manifestEntry) {
    throw new Error('CurseForge modpack archive does not contain manifest.json.');
  }
  const manifest = JSON.parse(await manifestEntry.async('string')) as {
    name?: string;
    minecraft?: {
      version?: string;
      modLoaders?: Array<{ id: string; primary?: boolean }>;
    };
    overrides?: string;
    files?: Array<{ projectID: number; fileID: number; required?: boolean }>;
  };

  const mcVersion = manifest.minecraft?.version || targetVer.game_versions[0] || '1.21.4';
  const fabricLoaderObj = manifest.minecraft?.modLoaders?.find((m) =>
    m.id.toLowerCase().startsWith('fabric-')
  );
  const fabricVersion = fabricLoaderObj
    ? fabricLoaderObj.id.replace(/^fabric-/i, '')
    : '0.16.10';

  const state = loadState();
  let targetProfile: ClientProfile | undefined;
  let createdNewProfile = false;

  if (options.createNewProfile !== false && (!options.targetProfileId || options.createNewProfile)) {
    const newId = `cfpack-${Date.now().toString(36)}`;
    const packName = (options.profileName || manifest.name || detail.title)
      .trim()
      .slice(0, 48);
    targetProfile = createProfileInState(
      createDefaultProfile(newId, packName, mcVersion, fabricVersion, 'cyan')
    );
    if (detail.icon_url) {
      targetProfile =
        updateProfileInState(targetProfile.id, (p) => ({
          ...p,
          customIconUrl: detail.icon_url,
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

  const errors: string[] = [];
  const newMods: InstalledMod[] = [];
  const modFiles = manifest.files || [];
  const queue = [...modFiles];

  const workers = Array.from(
    { length: Math.min(6, Math.max(1, queue.length)) },
    async () => {
      while (queue.length > 0) {
        const entry = queue.shift();
        if (!entry) break;
        try {
          const proj = await fetchCfWidget(String(entry.projectID), 'mc-mods');
          const fileMeta = proj?.files?.find((f) => f.id === entry.fileID);
          if (!proj || !fileMeta) {
            errors.push(`Skipped project ${entry.projectID} (file ${entry.fileID} metadata unavailable)`);
            continue;
          }
          const cdnUrl = buildCurseForgeCdnUrl(fileMeta.id, fileMeta.name);
          if (!isSafeCurseForgeCdnUrl(cdnUrl)) continue;
          const res = await fetch(cdnUrl, {
            headers: { 'User-Agent': CF_FETCH_HEADERS['User-Agent'] },
          });
          if (!res.ok) {
            errors.push(`Failed (${res.status}) downloading ${fileMeta.name}`);
            continue;
          }
          const buf = Buffer.from(await res.arrayBuffer());
          const safeName = path
            .basename(fileMeta.name)
            .replace(/[^a-zA-Z0-9._+-]/g, '_');
          const destPath = path.resolve(modsDir, safeName);
          if (!destPath.startsWith(modsDir + path.sep)) continue;
          fs.writeFileSync(destPath, buf);

          const sha512 = crypto.createHash('sha512').update(buf).digest('hex');
          newMods.push({
            projectId: `cf-${proj.id}`,
            slug: safeName.replace(/\.jar$/i, '').toLowerCase(),
            title: proj.title || safeName.replace(/\.jar$/i, ''),
            author: 'CurseForge',
            description: proj.summary || `Included in ${manifest.name || detail.title}`,
            iconUrl: proj.thumbnail || '',
            versionId: String(fileMeta.id),
            versionNumber: fileMeta.display || mcVersion,
            fileName: safeName,
            fileSize: buf.byteLength,
            sha512,
            downloadUrl: cdnUrl,
            gameVersions: [mcVersion],
            loaders: ['fabric'],
            enabled: true,
            installedAt: new Date().toISOString(),
            dependencies: [],
            isAutoDependency: false,
            updateAvailable: null,
          });
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Failed mod ${entry.projectID}`
          );
        }
      }
    }
  );
  await Promise.all(workers);

  let overridesCount = 0;
  const overridesPrefix = `${(manifest.overrides || 'overrides').replace(/\/+$/, '')}/`;
  for (const [entryPath, zipObj] of Object.entries(zip.files)) {
    if (zipObj.dir || !entryPath.startsWith(overridesPrefix)) continue;
    const rel = entryPath.slice(overridesPrefix.length);
    if (!rel) continue;
    const resolvedDest = path.resolve(profileDir, rel);
    if (!resolvedDest.startsWith(profileDir + path.sep)) continue;
    const data = await zipObj.async('nodebuffer');
    fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
    fs.writeFileSync(resolvedDest, data);
    overridesCount += 1;
  }

  const updated = updateProfileInState(targetProfile.id, (p) => {
    const existingNames = new Set(newMods.map((m) => m.fileName.toLowerCase()));
    const kept = p.mods.filter((m) => !existingNames.has(m.fileName.toLowerCase()));
    return {
      ...p,
      mods: [...newMods, ...kept],
    };
  });

  const reconciled = reconcileProfileModsFromDisk(updated || targetProfile);
  const finalProfile =
    updateProfileInState(targetProfile.id, () => reconciled) || reconciled;

  return {
    profile: finalProfile,
    installedCount: newMods.length,
    overridesCount,
    errors,
    createdNewProfile,
  };
}

export async function uploadCustomModsToProfile(
  profileId: string,
  files: Array<{ fileName: string; base64Data: string }>
): Promise<{
  installed: InstalledMod[];
  errors: string[];
  profile: ClientProfile;
}> {
  const state = loadState();
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) {
    throw new Error('Target profile / modpack not found.');
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('No .jar mod files provided.');
  }

  ensureProfileDirectories(profileId);
  const modsDir = getProfileModsDir(profileId);

  const installed: InstalledMod[] = [];
  const errors: string[] = [];

  for (const item of files) {
    const rawName = path.basename(item.fileName || '').trim();
    const safeFileName = rawName.replace(/[^a-zA-Z0-9._+-]/g, '_');
    if (!safeFileName.toLowerCase().endsWith('.jar')) {
      errors.push(`Skipped "${rawName || 'unknown'}": only .jar mod files are supported.`);
      continue;
    }

    const rawB64 = String(item.base64Data || '').replace(
      /^data:[^;]+;base64,/,
      ''
    );
    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.byteLength < 64 || buffer.byteLength > 35 * 1024 * 1024) {
      errors.push(`Skipped "${safeFileName}": file must be between 64 bytes and 35 MB.`);
      continue;
    }
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      errors.push(`Skipped "${safeFileName}": invalid JAR/ZIP archive signature.`);
      continue;
    }

    const destPath = path.resolve(modsDir, safeFileName);
    if (!destPath.startsWith(modsDir + path.sep)) {
      errors.push(`Skipped "${safeFileName}": invalid target path.`);
      continue;
    }

    // Parse Fabric metadata inside the .jar when present
    let modTitle = safeFileName.replace(/\.jar$/i, '');
    let modSlug = modTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    let modVersion = 'Custom';
    let modAuthor = 'Custom Upload';
    let modDesc = `Manually uploaded mod (${safeFileName})`;
    let modLoader = profile.loaderType === 'vanilla' ? 'vanilla' : 'fabric';
    let deps: string[] = [];

    try {
      const zip = await JSZip.loadAsync(buffer);
      const fabricMeta = zip.file('fabric.mod.json');
      if (fabricMeta) {
        const metaJson = JSON.parse(await fabricMeta.async('string')) as {
          id?: string;
          name?: string;
          version?: string;
          description?: string;
          authors?: Array<string | { name?: string }>;
          depends?: Record<string, unknown>;
        };
        if (metaJson.name) modTitle = metaJson.name;
        if (metaJson.id) modSlug = metaJson.id;
        if (metaJson.version) modVersion = metaJson.version;
        if (metaJson.description) modDesc = metaJson.description;
        if (Array.isArray(metaJson.authors) && metaJson.authors.length > 0) {
          const first = metaJson.authors[0];
          modAuthor =
            typeof first === 'string' ? first : first?.name || modAuthor;
        }
        if (metaJson.depends && typeof metaJson.depends === 'object') {
          deps = Object.keys(metaJson.depends);
        }
        modLoader = 'fabric';
      }
    } catch {
      // keep safe filename fallback if jar metadata isn't readable JSON
    }

    // Remove disabled copy if re-uploading enabled mod
    const disabledTwin = path.resolve(modsDir, `${safeFileName}.disabled`);
    if (disabledTwin.startsWith(modsDir + path.sep) && fs.existsSync(disabledTwin)) {
      fs.unlinkSync(disabledTwin);
    }

    fs.writeFileSync(destPath, buffer);
    const sha512 = crypto.createHash('sha512').update(buffer).digest('hex');

    let sandboxFields: Partial<InstalledMod> = {};
    let modEnabled = true;
    if (state.settings.sandboxingBeta) {
      const verdict = await scanJarBuffer(buffer, {
        fileName: safeFileName,
        slug: modSlug,
        mode: state.settings.sandboxingMode || 'standard',
      });
      sandboxFields = {
        sandboxStatus: verdict.status,
        sandboxScore: verdict.score,
        sandboxReasons: verdict.reasons,
        sandboxScannedAt: verdict.scannedAt,
      };
      if (verdict.status === 'blocked') {
        modEnabled = false;
        fs.renameSync(destPath, `${destPath}.disabled`);
        errors.push(
          `Blocked by Sandboxing Beta: "${modTitle}" (${verdict.reasons[0] || 'suspicious pattern'}). You can review or Trust & Allow it inside Mod Browser.`
        );
      }
    }

    installed.push({
      projectId: `local-${modSlug}`,
      slug: modSlug,
      title: modTitle,
      author: modAuthor,
      description: modDesc,
      iconUrl: '',
      versionId: 'local-upload',
      versionNumber: modVersion,
      fileName: safeFileName,
      fileSize: buffer.byteLength,
      sha512,
      downloadUrl: '',
      gameVersions: [profile.mcVersion],
      loaders: [modLoader],
      enabled: modEnabled,
      installedAt: new Date().toISOString(),
      dependencies: deps,
      isAutoDependency: false,
      updateAvailable: null,
      ...sandboxFields,
    });
  }

  const updatedProfile =
    updateProfileInState(profileId, (p) => {
      const uploadedNames = new Set(
        installed.map((m) => m.fileName.toLowerCase())
      );
      const uploadedIds = new Set(installed.map((m) => m.projectId));
      const kept = p.mods.filter(
        (m) =>
          !uploadedNames.has(m.fileName.toLowerCase()) &&
          !uploadedIds.has(m.projectId)
      );
      return {
        ...p,
        mods: [...installed, ...kept],
      };
    }) || profile;

  return {
    installed,
    errors,
    profile: updatedProfile,
  };
}
