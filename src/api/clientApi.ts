import type {
  AccountSession,
  ClientAppState,
  ClientProfile,
  ClientSelfUpdateStatus,
  FabricLoaderVersion,
  GitHubRepoInfo,
  InstalledMod,
  LaunchProgress,
  LaunchReport,
  LauncherSettings,
  LocalServerStatus,
  MinecraftVersion,
  ModrinthProjectDetail,
  ModrinthSearchHit,
  ModrinthVersion,
  SandboxingScanResult,
  ServerConfig,
  ServerInstance,
  ServerSoftware,
  ServerSoftwareInfo,
  ServerSoftwareVersionsResponse,
  SystemMetrics,
} from '../types/client.ts';

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const clientApi = {
  getState: () => apiRequest<ClientAppState>('/api/state'),

  updateSettings: (patch: Partial<LauncherSettings>) =>
    apiRequest<LauncherSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  setActiveProfile: (profileId: string) =>
    apiRequest<{ activeProfileId: string }>('/api/profiles/active', {
      method: 'POST',
      body: JSON.stringify({ profileId }),
    }),

  createProfile: (payload: {
    name: string;
    mcVersion: string;
    fabricVersion: string;
    iconVariant: ClientProfile['iconVariant'];
    ramMb: number;
  }) =>
    apiRequest<ClientProfile>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProfile: (profileId: string, patch: Partial<ClientProfile>) =>
    apiRequest<ClientProfile>(`/api/profiles/${encodeURIComponent(profileId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  updateProfileAvatar: (profileId: string, customIconUrl: string | null) =>
    apiRequest<ClientProfile>(
      `/api/profiles/${encodeURIComponent(profileId)}/avatar`,
      {
        method: 'POST',
        body: JSON.stringify({ customIconUrl }),
      }
    ),

  duplicateProfile: (profileId: string, name?: string) =>
    apiRequest<ClientProfile>(
      `/api/profiles/${encodeURIComponent(profileId)}/duplicate`,
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      }
    ),

  deleteProfile: (profileId: string) =>
    apiRequest<ClientAppState>(
      `/api/profiles/${encodeURIComponent(profileId)}`,
      { method: 'DELETE' }
    ),

  launchProfile: (profileId: string) =>
    apiRequest<LaunchReport>(
      `/api/profiles/${encodeURIComponent(profileId)}/launch`,
      { method: 'POST' }
    ),

  getLaunchProgress: (profileId: string) =>
    apiRequest<{ progress: LaunchProgress | null }>(
      `/api/profiles/${encodeURIComponent(profileId)}/launch-progress`
    ),

  getExportUrl: (profileId: string) =>
    `/api/profiles/${encodeURIComponent(profileId)}/export`,

  getDesktopBundleUrl: (profileId: string) =>
    `/api/profiles/${encodeURIComponent(profileId)}/desktop-bundle`,

  switchProfileVersion: (profileId: string, mcVersion: string) =>
    apiRequest<{
      profile: ClientProfile;
      updatedMods: string[];
      incompatibleMods: Array<{ projectId: string; title: string; reason: string }>;
    }>(`/api/profiles/${encodeURIComponent(profileId)}/switch-version`, {
      method: 'POST',
      body: JSON.stringify({ mcVersion }),
    }),

  getMinecraftVersions: (snapshots = false, refresh = false) =>
    apiRequest<MinecraftVersion[]>(
      `/api/minecraft/versions?snapshots=${snapshots}&refresh=${refresh}`
    ),

  getFabricLoaders: (mcVersion: string) =>
    apiRequest<FabricLoaderVersion[]>(
      `/api/fabric/loaders/${encodeURIComponent(mcVersion)}`
    ),

  searchModrinth: (params: {
    query?: string;
    category?: string;
    mcVersion?: string;
    index?: string;
    offset?: number;
    limit?: number;
    projectType?: 'mod' | 'modpack';
  }) => {
    const qs = new URLSearchParams();
    if (params.query) qs.set('query', params.query);
    if (params.category) qs.set('category', params.category);
    if (params.mcVersion) qs.set('mcVersion', params.mcVersion);
    if (params.index) qs.set('index', params.index);
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.projectType) qs.set('projectType', params.projectType);
    return apiRequest<{
      hits: ModrinthSearchHit[];
      total_hits: number;
      offset: number;
      limit: number;
    }>(`/api/modrinth/search?${qs.toString()}`);
  },

  installModpack: (payload: {
    projectId: string;
    versionId?: string;
    createNewProfile?: boolean;
    targetProfileId?: string;
    profileName?: string;
  }) =>
    apiRequest<{
      profile: ClientProfile;
      installedCount: number;
      overridesCount: number;
      errors: string[];
      createdNewProfile: boolean;
      state: ClientAppState;
    }>('/api/modpacks/install', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadModpack: (payload: {
    fileName: string;
    base64Data: string;
    createNewProfile?: boolean;
    targetProfileId?: string;
    profileName?: string;
  }) =>
    apiRequest<{
      profile: ClientProfile;
      installedCount: number;
      overridesCount: number;
      errors: string[];
      createdNewProfile: boolean;
      state: ClientAppState;
    }>('/api/modpacks/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getModrinthProject: (id: string) =>
    apiRequest<ModrinthProjectDetail>(
      `/api/modrinth/project/${encodeURIComponent(id)}`
    ),

  getModrinthVersions: (id: string, mcVersion?: string) => {
    const qs = mcVersion ? `?mcVersion=${encodeURIComponent(mcVersion)}` : '';
    return apiRequest<ModrinthVersion[]>(
      `/api/modrinth/project/${encodeURIComponent(id)}/versions${qs}`
    );
  },

  installMod: (profileId: string, projectId: string, versionId?: string) =>
    apiRequest<{
      installed: InstalledMod[];
      skipped: string[];
      profile: ClientProfile;
    }>(`/api/profiles/${encodeURIComponent(profileId)}/mods/install`, {
      method: 'POST',
      body: JSON.stringify({ projectId, versionId }),
    }),

  installOptimizationPack: (profileId: string) =>
    apiRequest<{
      installed: InstalledMod[];
      skipped: string[];
      errors: string[];
      profile: ClientProfile;
    }>(`/api/profiles/${encodeURIComponent(profileId)}/mods/install-pack`, {
      method: 'POST',
    }),

  toggleMod: (profileId: string, modId: string) =>
    apiRequest<InstalledMod>(
      `/api/profiles/${encodeURIComponent(profileId)}/mods/${encodeURIComponent(modId)}/toggle`,
      { method: 'PATCH' }
    ),

  uninstallMod: (profileId: string, modId: string) =>
    apiRequest<{ deleted: boolean }>(
      `/api/profiles/${encodeURIComponent(profileId)}/mods/${encodeURIComponent(modId)}`,
      { method: 'DELETE' }
    ),

  checkModUpdates: (profileId: string) =>
    apiRequest<ClientProfile>(
      `/api/profiles/${encodeURIComponent(profileId)}/mods/check-updates`,
      { method: 'POST' }
    ),

  searchCurseForge: (params: {
    query?: string;
    category?: string;
    mcVersion?: string;
    index?: string;
    offset?: number;
    limit?: number;
    projectType?: 'mod' | 'modpack';
  }) => {
    const qs = new URLSearchParams();
    if (params.query) qs.set('query', params.query);
    if (params.category) qs.set('category', params.category);
    if (params.mcVersion) qs.set('mcVersion', params.mcVersion);
    if (params.index) qs.set('index', params.index);
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.projectType) qs.set('projectType', params.projectType);
    return apiRequest<{
      hits: ModrinthSearchHit[];
      total_hits: number;
      offset: number;
      limit: number;
    }>(`/api/curseforge/search?${qs.toString()}`);
  },

  getCurseForgeProject: (
    id: string,
    mcVersion?: string,
    projectType: 'mod' | 'modpack' = 'mod'
  ) => {
    const qs = new URLSearchParams({ projectType });
    if (mcVersion) qs.set('mcVersion', mcVersion);
    return apiRequest<{
      detail: ModrinthProjectDetail;
      versions: ModrinthVersion[];
    }>(`/api/curseforge/project/${encodeURIComponent(id)}?${qs.toString()}`);
  },

  installCurseForgeMod: (
    profileId: string,
    projectId: string,
    versionId?: string
  ) =>
    apiRequest<{
      installed: InstalledMod[];
      skipped: string[];
      profile: ClientProfile;
    }>(
      `/api/profiles/${encodeURIComponent(profileId)}/mods/install-curseforge`,
      {
        method: 'POST',
        body: JSON.stringify({ projectId, versionId }),
      }
    ),

  installCurseForgeModpack: (payload: {
    projectId: string;
    versionId?: string;
    createNewProfile?: boolean;
    targetProfileId?: string;
    profileName?: string;
  }) =>
    apiRequest<{
      profile: ClientProfile;
      installedCount: number;
      overridesCount: number;
      errors: string[];
      createdNewProfile: boolean;
      state: ClientAppState;
    }>('/api/curseforge/modpacks/install', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadMods: (
    profileId: string,
    files: Array<{ fileName: string; base64Data: string }>
  ) =>
    apiRequest<{
      installed: InstalledMod[];
      errors: string[];
      profile: ClientProfile;
      state: ClientAppState;
    }>(`/api/profiles/${encodeURIComponent(profileId)}/mods/upload`, {
      method: 'POST',
      body: JSON.stringify({ files }),
    }),

  scanProfileSandbox: (profileId: string, mode?: 'standard' | 'strict') =>
    apiRequest<SandboxingScanResult & { profile: ClientProfile }>(
      `/api/profiles/${encodeURIComponent(profileId)}/mods/scan-sandbox`,
      {
        method: 'POST',
        body: JSON.stringify({ mode }),
      }
    ),

  trustMod: (profileId: string, modId: string, trusted = true) =>
    apiRequest<{ mod: InstalledMod; profile: ClientProfile }>(
      `/api/profiles/${encodeURIComponent(profileId)}/mods/${encodeURIComponent(modId)}/trust`,
      {
        method: 'POST',
        body: JSON.stringify({ trusted }),
      }
    ),

  getServerSoftwareCatalog: () =>
    apiRequest<ServerSoftwareInfo[]>('/api/server-software'),

  getServerSoftwareVersions: (software: ServerSoftware, mcVersion?: string) => {
    const qs = mcVersion ? `?mcVersion=${encodeURIComponent(mcVersion)}` : '';
    return apiRequest<ServerSoftwareVersionsResponse>(
      `/api/server-software/${encodeURIComponent(software)}/versions${qs}`
    );
  },

  listServers: () => apiRequest<ServerInstance[]>('/api/servers'),

  createServer: (payload: {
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
  }) =>
    apiRequest<ServerInstance>('/api/servers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateServer: (
    serverId: string,
    patch: {
      name?: string;
      mcVersion?: string;
      software?: ServerSoftware;
      softwareVersion?: string;
      iconVariant?: ServerInstance['iconVariant'];
      config?: Partial<ServerConfig>;
    }
  ) =>
    apiRequest<ServerInstance>(`/api/servers/${encodeURIComponent(serverId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteServer: (serverId: string) =>
    apiRequest<{ deleted: boolean; servers: ServerInstance[] }>(
      `/api/servers/${encodeURIComponent(serverId)}`,
      { method: 'DELETE' }
    ),

  startDedicatedServer: (serverId: string) =>
    apiRequest<LocalServerStatus>(
      `/api/servers/${encodeURIComponent(serverId)}/start`,
      { method: 'POST' }
    ),

  importProfileModsToServer: (serverId: string, profileId: string) =>
    apiRequest<{ copied: number; skipped: number; server: ServerInstance }>(
      `/api/servers/${encodeURIComponent(serverId)}/import-profile`,
      {
        method: 'POST',
        body: JSON.stringify({ profileId }),
      }
    ),

  toggleServerMod: (serverId: string, modId: string) =>
    apiRequest<ServerInstance>(
      `/api/servers/${encodeURIComponent(serverId)}/mods/${encodeURIComponent(modId)}/toggle`,
      { method: 'PATCH' }
    ),

  removeServerMod: (serverId: string, modId: string) =>
    apiRequest<ServerInstance>(
      `/api/servers/${encodeURIComponent(serverId)}/mods/${encodeURIComponent(modId)}`,
      { method: 'DELETE' }
    ),

  getDedicatedServerExportUrl: (serverId: string) =>
    `/api/servers/${encodeURIComponent(serverId)}/export`,

  getServerStatus: () => apiRequest<LocalServerStatus>('/api/server/status'),

  getServerConfig: (profileId: string) =>
    apiRequest<ServerConfig>(`/api/server/${encodeURIComponent(profileId)}/config`),

  updateServerConfig: (profileId: string, patch: Partial<ServerConfig>) =>
    apiRequest<ServerConfig>(`/api/server/${encodeURIComponent(profileId)}/config`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  startLocalServer: (profileId: string) =>
    apiRequest<LocalServerStatus>(
      `/api/server/${encodeURIComponent(profileId)}/start`,
      { method: 'POST' }
    ),

  stopLocalServer: () =>
    apiRequest<LocalServerStatus>('/api/server/stop', { method: 'POST' }),

  sendServerCommand: (command: string) =>
    apiRequest<LocalServerStatus>('/api/server/command', {
      method: 'POST',
      body: JSON.stringify({ command }),
    }),

  getServerExportUrl: (profileId: string) =>
    `/api/server/${encodeURIComponent(profileId)}/export`,

  getAuthStatus: () =>
    apiRequest<{
      account: AccountSession | null;
      accounts: AccountSession[];
      activeAccountId: string | null;
      microsoftOAuthConfigured: boolean;
      microsoftBrowserAuthSupported?: boolean;
      lastMicrosoftAuth?: {
        at: number;
        ok: boolean;
        error?: string;
        username?: string;
      } | null;
    }>('/api/auth/status'),

  getMicrosoftBrowserUrl: () =>
    apiRequest<{ url: string }>('/api/auth/microsoft/browser-url'),

  completeMicrosoftAuthCode: (codeOrUrl: string) =>
    apiRequest<ClientAppState>('/api/auth/microsoft/code', {
      method: 'POST',
      body: JSON.stringify({ code: codeOrUrl }),
    }),

  startMicrosoftDeviceCode: () =>
    apiRequest<{
      device_code: string;
      user_code: string;
      verification_uri: string;
      expires_in: number;
      interval: number;
      message: string;
    }>('/api/auth/microsoft/device-code', { method: 'POST' }),

  pollMicrosoftDeviceCode: (deviceCode: string) =>
    apiRequest<{
      status: 'pending' | 'authorized';
      account?: AccountSession;
      accounts?: AccountSession[];
      activeAccountId?: string | null;
    }>('/api/auth/microsoft/poll', {
      method: 'POST',
      body: JSON.stringify({ deviceCode }),
    }),

  verifyMojangUsername: (username: string) =>
    apiRequest<ClientAppState>('/api/auth/mojang-lookup', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),

  loginOffline: (username: string) =>
    apiRequest<ClientAppState>('/api/auth/offline', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),

  loginModrinth: (payload: { token?: string; username?: string }) =>
    apiRequest<ClientAppState>('/api/auth/modrinth', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  switchActiveAccount: (accountId: string) =>
    apiRequest<ClientAppState>('/api/accounts/active', {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    }),

  updateAccountAvatar: (accountId: string, customAvatarUrl: string | null) =>
    apiRequest<ClientAppState>(
      `/api/accounts/${encodeURIComponent(accountId)}/avatar`,
      {
        method: 'PATCH',
        body: JSON.stringify({ customAvatarUrl }),
      }
    ),

  deleteAccount: (accountId: string) =>
    apiRequest<ClientAppState>(
      `/api/accounts/${encodeURIComponent(accountId)}`,
      { method: 'DELETE' }
    ),

  logout: () =>
    apiRequest<{ loggedOut: boolean; state: ClientAppState }>(
      '/api/auth/logout',
      { method: 'POST' }
    ),

  getGitHubInfo: (refresh = false) =>
    apiRequest<GitHubRepoInfo>(`/api/github/info?refresh=${refresh}`),

  getSelfUpdateStatus: () =>
    apiRequest<ClientSelfUpdateStatus>('/api/updates/status'),

  startSelfUpdate: (autoApply = true) =>
    apiRequest<ClientSelfUpdateStatus>('/api/updates/start', {
      method: 'POST',
      body: JSON.stringify({ autoApply }),
    }),

  applySelfUpdate: () =>
    apiRequest<ClientSelfUpdateStatus>('/api/updates/apply', {
      method: 'POST',
    }),

  cancelSelfUpdate: () =>
    apiRequest<ClientSelfUpdateStatus>('/api/updates/cancel', {
      method: 'POST',
    }),

  getExeDownloadUrl: () => '/api/download/exe',

  getWindowsBuilderUrl: () => '/api/download/windows-builder',

  getNetlifyBundleUrl: () => '/api/download/netlify-bundle',

  getSystemMetrics: () => apiRequest<SystemMetrics>('/api/system/metrics'),
};
