import 'dotenv/config';
import express from 'express';
import path from 'path';
import {
  checkProfileModUpdates,
  exportDesktopBundle,
  exportNetlifyDistBundle,
  exportProfileMrpack,
  exportWindowsBuilderBundle,
  findLocalCompiledExe,
  getFabricLoadersForMc,
  getGitHubRepoInfo,
  getMinecraftVersions,
  getModrinthProject,
  getModrinthVersions,
  getSystemMetrics,
  installModpackFromModrinth,
  installModToProfile,
  installStarterOptimizationPack,
  installUploadedModpack,
  prepareLaunchProfile,
  searchModrinthMods,
  switchProfileMinecraftVersion,
  toggleModInProfile,
  uninstallModFromProfile,
} from './server/apis.ts';
import {
  getCurseForgeProjectDetailAndVersions,
  installCurseForgeModToProfile,
  installCurseForgeModpackToProfile,
  searchCurseForgeMods,
  uploadCustomModsToProfile,
} from './server/curseforge.ts';
import {
  createOfflineAccount,
  deleteAccount,
  exchangeMicrosoftAuthCode,
  getAuthConfiguration,
  getMicrosoftBrowserAuthUrl,
  loginModrinthAccount,
  logoutAccount,
  pollMicrosoftDeviceCode,
  recordMicrosoftAuthEvent,
  startMicrosoftDeviceCode,
  switchActiveAccount,
  updateAccountAvatar,
  verifyMojangUsername,
} from './server/auth.ts';
import { APP_VERSION } from './src/utils/version.ts';
import {
  applySelfUpdate,
  cancelSelfUpdate,
  getSelfUpdateStatus,
  startSelfUpdate,
} from './server/updater.ts';
import {
  deleteProfileInState,
  duplicateProfileInState,
  ensureProfileDirectories,
  loadState,
  saveState,
  syncProfileFiles,
  updateProfileInState,
  updateSettingsInState,
  validateImageDataUrl,
} from './server/store.ts';
import { createDefaultProfile } from './src/data/defaults.ts';
import { getLaunchProgress } from './server/minecraftLauncher.ts';
import { scanProfileMods, trustModInProfile } from './server/sandbox.ts';
import {
  createServerInstance,
  deleteServerInstance,
  exportDedicatedServerZip,
  exportServerBundleZip,
  getLocalServerStatus,
  getServerConfigForProfile,
  getServerInstance,
  getServerSoftwareCatalog,
  getServerSoftwareVersions,
  importProfileModsToServer,
  listServerInstances,
  removeServerMod,
  sendLocalServerCommand,
  startDedicatedServer,
  startLocalServer,
  stopLocalServer,
  toggleServerMod,
  updateServerConfigForProfile,
  updateServerInstance,
} from './server/mcServer.ts';
import type {
  ClientProfile,
  ModCategory,
  ServerConfig,
  ServerInstance,
  ServerSoftware,
} from './src/types/client.ts';

const PORT = 3000;

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // --- Client State & Settings ---
  app.get('/api/state', (_req, res) => {
    const state = loadState();
    res.json(state);
  });

  app.patch('/api/settings', (req, res) => {
    const updated = updateSettingsInState(req.body || {});
    res.json(updated);
  });

  app.post('/api/profiles/active', (req, res) => {
    const { profileId } = req.body as { profileId: string };
    const state = loadState();
    if (!state.profiles.some((p) => p.id === profileId)) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    state.activeProfileId = profileId;
    saveState(state);
    res.json({ activeProfileId: profileId });
  });

  // --- Profiles CRUD ---
  app.post('/api/profiles', (req, res) => {
    const { name, mcVersion, fabricVersion, iconVariant, ramMb } = req.body as {
      name: string;
      mcVersion?: string;
      fabricVersion?: string;
      iconVariant?: ClientProfile['iconVariant'];
      ramMb?: number;
    };

    if (!name || !name.trim()) {
      res.status(400).json({ error: 'Profile name is required' });
      return;
    }

    const id = `profile-${Date.now().toString(36)}`;
    const profile = createDefaultProfile(
      id,
      name.trim(),
      mcVersion || '1.21.4',
      fabricVersion || '0.16.10',
      iconVariant || 'violet'
    );
    if (ramMb && Number.isFinite(ramMb)) {
      profile.ramMb = ramMb;
    }

    ensureProfileDirectories(id);
    syncProfileFiles(profile);

    const state = loadState();
    state.profiles.push(profile);
    state.activeProfileId = id;
    saveState(state);

    res.status(201).json(profile);
  });

  app.patch('/api/profiles/:id', (req, res) => {
    try {
      const { id } = req.params;
      const patch = { ...(req.body as Partial<ClientProfile>) };
      if ('customIconUrl' in patch) {
        patch.customIconUrl = validateImageDataUrl(patch.customIconUrl);
      }
      const syncManagedOptions =
        'performance' in patch || 'minecraftSettings' in patch;
      const updated = updateProfileInState(
        id,
        (existing) => ({
          ...existing,
          ...patch,
          id: existing.id,
        }),
        { syncManagedOptions }
      );

      if (!updated) {
        res.status(404).json({ error: 'Profile not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid profile update',
      });
    }
  });

  app.post('/api/profiles/:id/avatar', (req, res) => {
    try {
      const { customIconUrl } = (req.body || {}) as { customIconUrl?: string | null };
      const validated = validateImageDataUrl(customIconUrl);
      const updated = updateProfileInState(req.params.id, (existing) => ({
        ...existing,
        customIconUrl: validated,
      }));
      if (!updated) {
        res.status(404).json({ error: 'Profile not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid profile image',
      });
    }
  });

  app.post('/api/profiles/:id/duplicate', (req, res) => {
    const { id } = req.params;
    const { name } = (req.body || {}) as { name?: string };
    const cloned = duplicateProfileInState(id, name);
    if (!cloned) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.status(201).json(cloned);
  });

  app.delete('/api/profiles/:id', (req, res) => {
    const { id } = req.params;
    const nextState = deleteProfileInState(id);
    if (!nextState) {
      res
        .status(400)
        .json({ error: 'Cannot delete the last remaining profile or profile not found.' });
      return;
    }
    res.json(nextState);
  });

  app.post('/api/profiles/:id/launch', async (req, res) => {
    try {
      const report = await prepareLaunchProfile(req.params.id);
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to prepare launch',
      });
    }
  });

  app.get('/api/profiles/:id/launch-progress', (req, res) => {
    res.json({ progress: getLaunchProgress(req.params.id) });
  });

  app.get('/api/profiles/:id/export', async (req, res) => {
    try {
      const { buffer, filename } = await exportProfileMrpack(req.params.id);
      res.setHeader('Content-Type', 'application/x-modrinth-modpack+zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`
      );
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Export failed',
      });
    }
  });

  app.get('/api/profiles/:id/desktop-bundle', async (req, res) => {
    try {
      const { buffer, filename } = await exportDesktopBundle(req.params.id);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`
      );
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Desktop bundle export failed',
      });
    }
  });

  app.post('/api/profiles/:id/switch-version', async (req, res) => {
    try {
      const { mcVersion } = req.body as { mcVersion?: string };
      if (!mcVersion) {
        res.status(400).json({ error: 'mcVersion is required' });
        return;
      }
      const report = await switchProfileMinecraftVersion(req.params.id, mcVersion);
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to switch Minecraft version',
      });
    }
  });

  // --- Minecraft & Fabric Meta APIs ---
  app.get('/api/minecraft/versions', async (req, res) => {
    try {
      const snapshots = req.query.snapshots === 'true';
      const refresh = req.query.refresh === 'true';
      const versions = await getMinecraftVersions(snapshots, refresh);
      res.json(versions);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch Minecraft versions',
      });
    }
  });

  app.get('/api/fabric/loaders/:mcVersion', async (req, res) => {
    try {
      const loaders = await getFabricLoadersForMc(req.params.mcVersion);
      res.json(loaders);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch Fabric loaders',
      });
    }
  });

  // --- Modrinth API & Profile Mod / Modpack Management ---
  app.get('/api/modrinth/search', async (req, res) => {
    try {
      const projectType =
        req.query.projectType === 'modpack' ? 'modpack' : 'mod';
      const result = await searchModrinthMods({
        query: String(req.query.query || ''),
        category: String(req.query.category || 'all'),
        mcVersion: String(req.query.mcVersion || 'all'),
        index: String(req.query.index || 'downloads'),
        offset: Number(req.query.offset || 0),
        limit: Number(req.query.limit || 20),
        projectType,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Modrinth search failed',
      });
    }
  });

  app.post('/api/modpacks/install', async (req, res) => {
    try {
      const {
        projectId,
        versionId,
        createNewProfile,
        targetProfileId,
        profileName,
      } = (req.body || {}) as {
        projectId?: string;
        versionId?: string;
        createNewProfile?: boolean;
        targetProfileId?: string;
        profileName?: string;
      };
      if (!projectId) {
        res.status(400).json({ error: 'projectId is required' });
        return;
      }
      const result = await installModpackFromModrinth(projectId, versionId, {
        createNewProfile,
        targetProfileId,
        profileName,
      });
      res.json({ ...result, state: loadState() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Modpack installation failed',
      });
    }
  });

  app.post('/api/modpacks/upload', async (req, res) => {
    try {
      const {
        fileName,
        base64Data,
        createNewProfile,
        targetProfileId,
        profileName,
      } = (req.body || {}) as {
        fileName?: string;
        base64Data?: string;
        createNewProfile?: boolean;
        targetProfileId?: string;
        profileName?: string;
      };
      if (!fileName || !base64Data) {
        res.status(400).json({ error: 'fileName and base64Data are required' });
        return;
      }
      const result = await installUploadedModpack(fileName, base64Data, {
        createNewProfile,
        targetProfileId,
        profileName,
      });
      res.json({ ...result, state: loadState() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Modpack upload failed',
      });
    }
  });

  app.get('/api/modrinth/project/:id', async (req, res) => {
    try {
      const project = await getModrinthProject(req.params.id);
      res.json(project);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load Modrinth project',
      });
    }
  });

  app.get('/api/modrinth/project/:id/versions', async (req, res) => {
    try {
      const mcVersion = req.query.mcVersion ? String(req.query.mcVersion) : undefined;
      const versions = await getModrinthVersions(req.params.id, mcVersion);
      res.json(versions);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load mod versions',
      });
    }
  });

  app.post('/api/profiles/:id/mods/install', async (req, res) => {
    try {
      const { projectId, versionId } = req.body as {
        projectId: string;
        versionId?: string;
      };
      if (!projectId) {
        res.status(400).json({ error: 'projectId is required' });
        return;
      }
      const result = await installModToProfile(req.params.id, projectId, versionId);
      const state = loadState();
      const updatedProfile = state.profiles.find((p) => p.id === req.params.id);
      res.json({ ...result, profile: updatedProfile });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Mod installation failed',
      });
    }
  });

  app.post('/api/profiles/:id/mods/install-pack', async (req, res) => {
    try {
      const result = await installStarterOptimizationPack(req.params.id);
      const state = loadState();
      const updatedProfile = state.profiles.find((p) => p.id === req.params.id);
      res.json({ ...result, profile: updatedProfile });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Pack installation failed',
      });
    }
  });

  app.patch('/api/profiles/:id/mods/:modId/toggle', (req, res) => {
    const mod = toggleModInProfile(req.params.id, req.params.modId);
    if (!mod) {
      res.status(404).json({ error: 'Mod not found in profile' });
      return;
    }
    res.json(mod);
  });

  app.delete('/api/profiles/:id/mods/:modId', (req, res) => {
    const ok = uninstallModFromProfile(req.params.id, req.params.modId);
    if (!ok) {
      res.status(404).json({ error: 'Mod not found in profile' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/profiles/:id/mods/check-updates', async (req, res) => {
    try {
      const profile = await checkProfileModUpdates(req.params.id);
      res.json(profile);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to check updates',
      });
    }
  });

  // --- CurseForge API & Custom .JAR Mod Upload ---
  app.get('/api/curseforge/search', async (req, res) => {
    try {
      const projectType =
        req.query.projectType === 'modpack' ? 'modpack' : 'mod';
      const result = await searchCurseForgeMods({
        query: String(req.query.query || ''),
        category: String(req.query.category || 'all') as ModCategory,
        mcVersion: String(req.query.mcVersion || 'all'),
        index: String(req.query.index || 'downloads'),
        offset: Number(req.query.offset || 0),
        limit: Number(req.query.limit || 24),
        projectType,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'CurseForge search failed',
      });
    }
  });

  app.get('/api/curseforge/project/:id', async (req, res) => {
    try {
      const mcVersion = req.query.mcVersion
        ? String(req.query.mcVersion)
        : undefined;
      const projectType =
        req.query.projectType === 'modpack' ? 'modpack' : 'mod';
      const result = await getCurseForgeProjectDetailAndVersions(
        req.params.id,
        mcVersion,
        projectType
      );
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error ? err.message : 'Failed to load CurseForge project',
      });
    }
  });

  app.get('/api/curseforge/project/:id/versions', async (req, res) => {
    try {
      const mcVersion = req.query.mcVersion
        ? String(req.query.mcVersion)
        : undefined;
      const projectType =
        req.query.projectType === 'modpack' ? 'modpack' : 'mod';
      const result = await getCurseForgeProjectDetailAndVersions(
        req.params.id,
        mcVersion,
        projectType
      );
      res.json(result.versions);
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to load CurseForge versions',
      });
    }
  });

  app.post('/api/profiles/:id/mods/install-curseforge', async (req, res) => {
    try {
      const { projectId, versionId } = (req.body || {}) as {
        projectId?: string;
        versionId?: string;
      };
      if (!projectId) {
        res.status(400).json({ error: 'projectId is required' });
        return;
      }
      const result = await installCurseForgeModToProfile(
        req.params.id,
        projectId,
        versionId
      );
      const state = loadState();
      const updatedProfile = state.profiles.find((p) => p.id === req.params.id);
      res.json({ ...result, profile: updatedProfile });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'CurseForge mod installation failed',
      });
    }
  });

  app.post('/api/curseforge/modpacks/install', async (req, res) => {
    try {
      const {
        projectId,
        versionId,
        createNewProfile,
        targetProfileId,
        profileName,
      } = (req.body || {}) as {
        projectId?: string;
        versionId?: string;
        createNewProfile?: boolean;
        targetProfileId?: string;
        profileName?: string;
      };
      if (!projectId) {
        res.status(400).json({ error: 'projectId is required' });
        return;
      }
      const result = await installCurseForgeModpackToProfile(
        projectId,
        versionId,
        {
          createNewProfile,
          targetProfileId,
          profileName,
        }
      );
      res.json({ ...result, state: loadState() });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'CurseForge modpack installation failed',
      });
    }
  });

  app.post('/api/profiles/:id/mods/upload', async (req, res) => {
    try {
      const { files } = (req.body || {}) as {
        files?: Array<{ fileName: string; base64Data: string }>;
      };
      if (!Array.isArray(files) || files.length === 0) {
        res.status(400).json({ error: 'No .jar mod files provided' });
        return;
      }
      const result = await uploadCustomModsToProfile(req.params.id, files);
      res.json({ ...result, state: loadState() });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error ? err.message : 'Custom mod upload failed',
      });
    }
  });

  // --- Sandboxing Beta (Static JAR Malware Scanner & Trust Override) ---
  app.post('/api/profiles/:id/mods/scan-sandbox', async (req, res) => {
    try {
      const mode =
        req.body?.mode === 'strict'
          ? 'strict'
          : req.body?.mode === 'standard'
            ? 'standard'
            : undefined;
      const report = await scanProfileMods(req.params.id, mode);
      const state = loadState();
      const profile = state.profiles.find((p) => p.id === req.params.id);
      res.json({ ...report, profile });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Sandbox scan failed',
      });
    }
  });

  app.post('/api/profiles/:id/mods/:modId/trust', (req, res) => {
    const trusted = req.body?.trusted !== false;
    const mod = trustModInProfile(req.params.id, req.params.modId, trusted);
    if (!mod) {
      res.status(404).json({ error: 'Mod not found in profile' });
      return;
    }
    const state = loadState();
    const profile = state.profiles.find((p) => p.id === req.params.id);
    res.json({ mod, profile });
  });

  // --- Dedicated Persistent Servers & All Server Software Versions ---
  app.get('/api/server-software', (_req, res) => {
    res.json(getServerSoftwareCatalog());
  });

  app.get('/api/server-software/:software/versions', async (req, res) => {
    try {
      const mcVersion =
        typeof req.query.mcVersion === 'string' && req.query.mcVersion.trim()
          ? req.query.mcVersion.trim()
          : undefined;
      res.json(await getServerSoftwareVersions(req.params.software, mcVersion));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch software versions',
      });
    }
  });

  app.get('/api/servers', (_req, res) => {
    res.json(listServerInstances());
  });

  app.post('/api/servers', (req, res) => {
    try {
      const body = (req.body || {}) as {
        name?: string;
        mcVersion?: string;
        software?: ServerSoftware;
        softwareVersion?: string;
        ramMb?: number;
        port?: number;
        motd?: string;
        iconVariant?: ServerInstance['iconVariant'];
        sourceProfileId?: string | null;
        eulaAccepted?: boolean;
      };
      const server = createServerInstance({
        name: String(body.name || 'My Minecraft Server'),
        mcVersion: String(body.mcVersion || '1.21.4'),
        software: body.software || 'paper',
        softwareVersion: body.softwareVersion,
        ramMb: body.ramMb,
        port: body.port,
        motd: body.motd,
        iconVariant: body.iconVariant,
        sourceProfileId: body.sourceProfileId || null,
        eulaAccepted: body.eulaAccepted,
      });
      res.status(201).json(server);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create server',
      });
    }
  });

  app.get('/api/servers/:serverId', (req, res) => {
    const srv = getServerInstance(req.params.serverId);
    if (!srv) {
      res.status(404).json({ error: 'Server not found' });
      return;
    }
    res.json(srv);
  });

  app.patch('/api/servers/:serverId', (req, res) => {
    try {
      const updated = updateServerInstance(req.params.serverId, req.body || {});
      if (!updated) {
        res.status(404).json({ error: 'Server not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update server',
      });
    }
  });

  app.delete('/api/servers/:serverId', (req, res) => {
    try {
      const deleted = deleteServerInstance(req.params.serverId);
      if (!deleted) {
        res.status(404).json({ error: 'Server not found' });
        return;
      }
      res.json({ deleted: true, servers: listServerInstances() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete server',
      });
    }
  });

  app.post('/api/servers/:serverId/start', async (req, res) => {
    try {
      res.json(await startDedicatedServer(req.params.serverId));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to start server',
      });
    }
  });

  app.post('/api/servers/:serverId/import-profile', (req, res) => {
    try {
      const profileId = String(req.body?.profileId || '');
      if (!profileId) {
        res.status(400).json({ error: 'profileId is required' });
        return;
      }
      res.json(importProfileModsToServer(req.params.serverId, profileId));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to import profile mods',
      });
    }
  });

  app.patch('/api/servers/:serverId/mods/:modId/toggle', (req, res) => {
    const updated = toggleServerMod(req.params.serverId, req.params.modId);
    if (!updated) {
      res.status(404).json({ error: 'Server or mod not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/servers/:serverId/mods/:modId', (req, res) => {
    const updated = removeServerMod(req.params.serverId, req.params.modId);
    if (!updated) {
      res.status(404).json({ error: 'Server or mod not found' });
      return;
    }
    res.json(updated);
  });

  app.get('/api/servers/:serverId/export', async (req, res) => {
    try {
      const { buffer, filename } = await exportDedicatedServerZip(req.params.serverId);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Server export failed',
      });
    }
  });

  // --- Launch Server (Localhost Minecraft Dedicated Server + Tunneling Export) ---
  app.get('/api/server/status', async (_req, res) => {
    try {
      res.json(await getLocalServerStatus());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load server status',
      });
    }
  });

  app.get('/api/server/:profileId/config', (req, res) => {
    try {
      res.json(getServerConfigForProfile(req.params.profileId));
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Profile not found',
      });
    }
  });

  app.patch('/api/server/:profileId/config', (req, res) => {
    try {
      const updated = updateServerConfigForProfile(
        req.params.profileId,
        (req.body || {}) as Partial<ServerConfig>
      );
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid server config',
      });
    }
  });

  app.post('/api/server/:profileId/start', async (req, res) => {
    try {
      const status = await startLocalServer(req.params.profileId);
      res.json(status);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to start server',
      });
    }
  });

  app.post('/api/server/stop', async (_req, res) => {
    try {
      res.json(await stopLocalServer());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to stop server',
      });
    }
  });

  app.post('/api/server/command', (req, res) => {
    try {
      const cmd = String(req.body?.command || '');
      res.json(sendLocalServerCommand(cmd));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to send command',
      });
    }
  });

  app.get('/api/server/:profileId/export', async (req, res) => {
    try {
      const { buffer, filename } = await exportServerBundleZip(req.params.profileId);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Server export failed',
      });
    }
  });

  // --- Authentication (Microsoft OAuth, Offline, Modrinth, Mojang & Multi-Account) ---
  app.get('/api/auth/status', (_req, res) => {
    res.json(getAuthConfiguration());
  });

  app.get('/api/auth/microsoft/browser-url', (_req, res) => {
    res.json({ url: getMicrosoftBrowserAuthUrl() });
  });

  app.post('/api/auth/microsoft/code', async (req, res) => {
    try {
      const { code } = (req.body || {}) as { code?: string };
      const nextState = await exchangeMicrosoftAuthCode(code || '');
      res.json(nextState);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Microsoft sign-in failed',
      });
    }
  });

  app.post('/api/auth/microsoft/event', (req, res) => {
    const { ok, error, username } = (req.body || {}) as {
      ok?: boolean;
      error?: string;
      username?: string;
    };
    recordMicrosoftAuthEvent({
      ok: Boolean(ok),
      error: typeof error === 'string' ? error : undefined,
      username: typeof username === 'string' ? username : undefined,
    });
    res.json({ recorded: true });
  });

  app.post('/api/auth/microsoft/device-code', async (_req, res) => {
    try {
      const data = await startMicrosoftDeviceCode();
      res.json(data);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Device code failed',
      });
    }
  });

  app.post('/api/auth/microsoft/poll', async (req, res) => {
    try {
      const { deviceCode } = req.body as { deviceCode: string };
      const result = await pollMicrosoftDeviceCode(deviceCode);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'OAuth polling failed',
      });
    }
  });

  app.post('/api/auth/mojang-lookup', async (req, res) => {
    try {
      const { username } = req.body as { username: string };
      const nextState = await verifyMojangUsername(username);
      res.json(nextState);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Username verification failed',
      });
    }
  });

  app.post('/api/auth/offline', (req, res) => {
    try {
      const { username } = (req.body || {}) as { username?: string };
      const nextState = createOfflineAccount(username || '');
      res.json(nextState);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Offline login failed',
      });
    }
  });

  app.post('/api/auth/modrinth', async (req, res) => {
    try {
      const { token, username } = (req.body || {}) as {
        token?: string;
        username?: string;
      };
      const nextState = await loginModrinthAccount({ token, username });
      res.json(nextState);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Modrinth sign-in failed',
      });
    }
  });

  app.post('/api/accounts/active', (req, res) => {
    const { accountId } = (req.body || {}) as { accountId?: string };
    if (!accountId) {
      res.status(400).json({ error: 'accountId is required' });
      return;
    }
    const nextState = switchActiveAccount(accountId);
    if (!nextState) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    res.json(nextState);
  });

  app.patch('/api/accounts/:id/avatar', (req, res) => {
    try {
      const { customAvatarUrl } = (req.body || {}) as {
        customAvatarUrl?: string | null;
      };
      const nextState = updateAccountAvatar(
        req.params.id,
        customAvatarUrl ?? null
      );
      if (!nextState) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      res.json(nextState);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid avatar image',
      });
    }
  });

  app.delete('/api/accounts/:id', (req, res) => {
    const nextState = deleteAccount(req.params.id);
    if (!nextState) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    res.json(nextState);
  });

  app.post('/api/auth/logout', (_req, res) => {
    logoutAccount();
    res.json({ loggedOut: true, state: loadState() });
  });

  // --- GitHub Open Source & Windows .EXE Downloads ---
  app.get('/api/github/info', async (req, res) => {
    try {
      const refresh = req.query.refresh === 'true';
      const info = await getGitHubRepoInfo(refresh);
      res.json(info);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch GitHub info',
      });
    }
  });

  app.get('/api/updates/status', (_req, res) => {
    res.json(getSelfUpdateStatus());
  });

  app.post('/api/updates/start', (req, res) => {
    const autoApply = req.body?.autoApply !== false;
    // Start async streaming download immediately and return current status
    void startSelfUpdate({ autoApply });
    res.json(getSelfUpdateStatus());
  });

  app.post('/api/updates/apply', async (_req, res) => {
    try {
      const status = await applySelfUpdate();
      res.json(status);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to apply update',
      });
    }
  });

  app.post('/api/updates/cancel', (_req, res) => {
    res.json(cancelSelfUpdate());
  });

  app.get('/api/download/exe', async (_req, res) => {
    try {
      const localExe = findLocalCompiledExe();
      if (localExe) {
        res.download(localExe.filePath, localExe.fileName);
        return;
      }
      const gh = await getGitHubRepoInfo();
      if (gh.exeAssets.length > 0) {
        res.redirect(302, gh.exeAssets[0].downloadUrl);
        return;
      }
      // Fallback: serve complete Windows .EXE Builder package so user can build or download from GitHub Releases
      const { buffer, filename } = await exportWindowsBuilderBundle();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to serve .exe download',
      });
    }
  });

  app.get('/api/download/windows-builder', async (_req, res) => {
    try {
      const { buffer, filename } = await exportWindowsBuilderBundle();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build Windows source bundle',
      });
    }
  });

  app.get('/api/download/netlify-bundle', async (_req, res) => {
    try {
      const { buffer, filename } = await exportNetlifyDistBundle();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build Netlify static bundle',
      });
    }
  });

  // --- Real System Metrics ---
  app.get('/api/system/metrics', async (_req, res) => {
    try {
      const metrics = await getSystemMetrics();
      res.json(metrics);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to read system metrics',
      });
    }
  });

  // --- Vite / Static Frontend Serving ---
  if (process.env.NODE_ENV === 'production') {
    const appRoot = process.env.AM_APP_ROOT || process.cwd();
    const distPath = path.resolve(appRoot, 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const preferredPort = Number(process.env.AM_PORT || process.env.PORT || PORT);
  const bindHost = process.env.AM_IS_PACKAGED === '1' ? '127.0.0.1' : '0.0.0.0';

  const listenWithFallback = (portToTry: number, host: string) =>
    new Promise<{ server: import('http').Server; port: number }>((resolve, reject) => {
      const server = app.listen(portToTry, host, () => {
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : portToTry;
        resolve({ server, port: boundPort });
      });
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && portToTry !== 0) {
          const fallbackServer = app.listen(0, host, () => {
            const addr = fallbackServer.address();
            const boundPort = typeof addr === 'object' && addr ? addr.port : 0;
            resolve({ server: fallbackServer, port: boundPort });
          });
          fallbackServer.once('error', reject);
        } else {
          reject(err);
        }
      });
    });

  const { server: httpServer, port: actualPort } = await listenWithFallback(
    preferredPort,
    bindHost
  );
  httpServer.requestTimeout = 10 * 60 * 1000;
  (globalThis as { __amServerUrl?: string }).__amServerUrl = `http://127.0.0.1:${actualPort}`;
  console.log(`AM CLIENT ${APP_VERSION} server running on http://127.0.0.1:${actualPort}`);
}

bootstrap();
