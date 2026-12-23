import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Cpu,
  Download,
  FilePlus2,
  FolderOpen,
  Gamepad2,
  Layers,
  MonitorDown,
  Package,
  Play,
  RefreshCw,
  Server,
  Settings,
  Sliders,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  AccountSession,
  ClientProfile,
  LaunchProgress,
  LaunchReport,
  MinecraftVersion,
  SystemMetrics,
} from '../types/client.ts';
import { clientApi } from '../api/clientApi.ts';
import heroBackdropImg from '../assets/images/am_client_hero_backdrop_1796711611791.jpg';

interface LauncherHomeViewProps {
  profile: ClientProfile;
  profiles: ClientProfile[];
  account: AccountSession | null;
  systemMetrics: SystemMetrics | null;
  launching: boolean;
  launchProgress: LaunchProgress | null;
  launchReport: LaunchReport | null;
  onSelectProfile: (id: string) => void;
  onLaunch: () => void;
  onEnterGameViewport: () => void;
  onNavigate: (tab: string) => void;
  onOpenModpackSettings?: (profile: ClientProfile) => void;
  onRefreshState: () => Promise<void>;
}

export const LauncherHomeView: React.FC<LauncherHomeViewProps> = ({
  profile,
  profiles,
  account,
  systemMetrics,
  launching,
  launchProgress,
  launchReport,
  onSelectProfile,
  onLaunch,
  onEnterGameViewport,
  onNavigate,
  onOpenModpackSettings,
  onRefreshState,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [mcVersions, setMcVersions] = useState<MinecraftVersion[]>([]);
  const [refreshingMc, setRefreshingMc] = useState(false);
  const [updatingVersion, setUpdatingVersion] = useState(false);
  const [installingPack, setInstallingPack] = useState(false);
  const [uploadingMod, setUploadingMod] = useState(false);
  const jarUploadRef = useRef<HTMLInputElement | null>(null);
  const [packMessage, setPackMessage] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [incompatibleMods, setIncompatibleMods] = useState<
    Array<{ projectId: string; title: string; reason: string }>
  >([]);

  const enabledModsCount = profile.mods.filter((m) => m.enabled).length;
  const enabledModulesCount = profile.modules.filter((m) => m.enabled).length;

  const loadMcVersions = async (forceRefresh = false) => {
    setRefreshingMc(true);
    try {
      const list = await clientApi.getMinecraftVersions(false, forceRefresh);
      setMcVersions(list);
    } catch (err) {
      setPackError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch Minecraft updates from Mojang'
      );
    } finally {
      setRefreshingMc(false);
    }
  };

  useEffect(() => {
    loadMcVersions(false);
  }, []);

  const latestRelease = mcVersions[0]?.id || '26.4';
  const hasNewerMc = Boolean(latestRelease && latestRelease !== profile.mcVersion);

  const handleMcVersionChange = async (nextMcVersion: string) => {
    setUpdatingVersion(true);
    setPackError(null);
    setPackMessage(null);
    setIncompatibleMods([]);
    try {
      const report = await clientApi.switchProfileVersion(profile.id, nextMcVersion);
      await onRefreshState();
      if (report.updatedMods.length > 0) {
        setPackMessage(
          `Updated ${profile.name} to Minecraft ${nextMcVersion} (Fabric ${report.profile.fabricVersion}). Upgraded: ${report.updatedMods.join(', ')}.`
        );
      } else {
        setPackMessage(
          `Updated ${profile.name} to Minecraft ${nextMcVersion} (Fabric ${report.profile.fabricVersion}).`
        );
      }
      if (report.incompatibleMods.length > 0) {
        setIncompatibleMods(report.incompatibleMods);
      }
    } catch (err) {
      setPackError(err instanceof Error ? err.message : 'Failed to update Minecraft version');
    } finally {
      setUpdatingVersion(false);
    }
  };

  const handleDisableIncompatible = async () => {
    for (const item of incompatibleMods) {
      const mod = profile.mods.find((m) => m.projectId === item.projectId);
      if (mod && mod.enabled) {
        await clientApi.toggleMod(profile.id, mod.projectId);
      }
    }
    setIncompatibleMods([]);
    await onRefreshState();
    setPackMessage(
      `Disabled incompatible mods so Minecraft ${profile.mcVersion} can launch cleanly.`
    );
  };

  const handleInstallOptimizationPack = async () => {
    setInstallingPack(true);
    setPackError(null);
    setPackMessage(null);
    try {
      const result = await clientApi.installOptimizationPack(profile.id);
      await onRefreshState();
      if (result.installed.length > 0) {
        setPackMessage(
          `Downloaded ${result.installed.map((m) => m.title).join(', ')} into ${profile.name}.`
        );
      } else if (result.errors.length === 0) {
        setPackMessage('Core optimization mods are already installed in this profile.');
      }
      if (result.errors && result.errors.length > 0) {
        setPackError(result.errors.join(' '));
      }
    } catch (err) {
      setPackError(err instanceof Error ? err.message : 'Failed to install optimization pack');
    } finally {
      setInstallingPack(false);
    }
  };

  const handleToggleMod = async (modId: string) => {
    await clientApi.toggleMod(profile.id, modId);
    await onRefreshState();
  };

  const handleUninstallMod = async (modId: string) => {
    await clientApi.uninstallMod(profile.id, modId);
    await onRefreshState();
  };

  const handleUploadModsHome = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (selected.length === 0) return;

    const jarFiles = selected.filter((f) => f.name.toLowerCase().endsWith('.jar'));
    if (jarFiles.length === 0) {
      setPackError('Please select .jar mod files.');
      return;
    }
    if (jarFiles.reduce((acc, f) => acc + f.size, 0) > 30 * 1024 * 1024) {
      setPackError('Selected .jar batch exceeds 30 MB limit.');
      return;
    }

    setUploadingMod(true);
    setPackError(null);
    setPackMessage(null);
    try {
      const payload = await Promise.all(
        jarFiles.map(
          (file) =>
            new Promise<{ fileName: string; base64Data: string }>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  resolve({ fileName: file.name, base64Data: reader.result });
                } else {
                  reject(new Error(`Unable to read ${file.name}`));
                }
              };
              reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
              reader.readAsDataURL(file);
            })
        )
      );
      const res = await clientApi.uploadMods(profile.id, payload);
      await onRefreshState();
      if (res.installed.length > 0) {
        setPackMessage(
          `Uploaded ${res.installed.map((m) => m.title).join(', ')} into ${profile.name}.`
        );
      }
      if (res.errors.length > 0) {
        setPackError(res.errors.join(' · '));
      }
    } catch (err) {
      setPackError(err instanceof Error ? err.message : 'Failed to upload .jar mods');
    } finally {
      setUploadingMod(false);
    }
  };

  return (
    <div className="space-y-8">
      <input
        ref={jarUploadRef}
        type="file"
        accept=".jar"
        multiple
        className="hidden"
        onChange={handleUploadModsHome}
      />
      {/* Hero Launch Showcase */}
      <section className="relative rounded-xl overflow-hidden border border-white/10 bg-[#0E1119] min-h-[340px] flex flex-col justify-between">
        {!heroImgFailed ? (
          <img
            src={heroBackdropImg}
            alt="AM CLIENT 2.0 Voxel Landscape Backdrop"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#131826] via-[#0E1119] to-[#080A0F]" />
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-[#080A0F] via-[#080A0F]/65 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#080A0F]/90 via-[#080A0F]/45 to-transparent" />

        <div className="relative z-10 p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-8 flex-1">
          <div className="space-y-4 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-300 font-medium">
              <span>Minecraft Java Edition {profile.mcVersion}</span>
              <span aria-hidden="true">·</span>
              <span>Fabric Loader {profile.fabricVersion}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                {account && (
                  <img
                    src={account.customAvatarUrl || account.skinUrl}
                    alt={account.username}
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 rounded object-cover"
                  />
                )}
                {account ? account.username : 'Guest Player Session'}
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              {profile.customIconUrl && (
                <img
                  src={profile.customIconUrl}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-xl object-cover border border-white/15 shrink-0"
                />
              )}
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
                {profile.name}
              </h1>
            </div>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              Modular Fabric runtime with custom HUD layout, conflict-free
              keybinds, Modrinth &amp; CurseForge mods, and Sodium-grade render
              controls.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={onLaunch}
                disabled={launching}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 shadow-lg shadow-violet-950/40 disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                {launching ? 'Preparing Launch...' : 'Launch AM Client'}
              </button>

              <button
                onClick={() => onNavigate('server')}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium text-emerald-200 bg-[#141926]/90 hover:bg-[#1C2233] border border-emerald-500/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Server className="w-4 h-4 text-emerald-400" />
                Launch Server
              </button>

              <button
                onClick={onEnterGameViewport}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium text-slate-200 bg-[#141926]/90 hover:bg-[#1C2233] border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Gamepad2 className="w-4 h-4 text-cyan-400" />
                Open Interactive Viewport
              </button>

              <a
                href={clientApi.getDesktopBundleUrl(profile.id)}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium text-slate-200 bg-[#141926]/85 hover:bg-[#1C2233] border border-cyan-500/30 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4 text-cyan-400" />
                Download Desktop Installer (.zip)
              </a>

              <a
                href={clientApi.getExportUrl(profile.id)}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium text-slate-300 bg-[#141926]/70 hover:bg-[#1C2233] border border-white/10 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4 text-violet-400" />
                Export .mrpack
              </a>
            </div>

            {launching && launchProgress && (
              <div className="mt-2 p-3 rounded-lg bg-[#0D111A]/95 border border-cyan-500/30 space-y-2 max-w-xl">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-cyan-300">
                    {launchProgress.stage}
                  </span>
                  {launchProgress.total > 0 && (
                    <span className="font-mono text-slate-300 tabular-nums">
                      {launchProgress.completed} / {launchProgress.total}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-300">{launchProgress.detail}</div>
                {launchProgress.total > 0 && (
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((launchProgress.completed / launchProgress.total) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Quick Profile & Minecraft Update Selector */}
          <div className="w-full lg:w-80 bg-[#0D1018]/90 backdrop-blur-md border border-white/10 rounded-lg p-4 space-y-3 shrink-0">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Profile</span>
              <div className="flex items-center gap-2">
                {onOpenModpackSettings && (
                  <button
                    onClick={() => onOpenModpackSettings(profile)}
                    className="p-1 rounded text-slate-300 hover:text-cyan-300 hover:bg-white/10 transition-colors cursor-pointer"
                    title="Modpack Settings"
                    aria-label={`Open settings for ${profile.name}`}
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => onNavigate('profiles')}
                  className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                >
                  Manage All
                </button>
              </div>
            </div>
            <select
              value={profile.id}
              onChange={(e) => onSelectProfile(e.target.value)}
              aria-label="Select active Minecraft profile"
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#161B28] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.mcVersion})
                </option>
              ))}
            </select>

            <div className="space-y-1.5 pt-1 border-t border-white/8">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <div className="flex items-center gap-1.5">
                  <span>Minecraft Version</span>
                  <button
                    onClick={() => loadMcVersions(true)}
                    disabled={refreshingMc}
                    title="Refresh Minecraft updates from Mojang"
                    aria-label="Refresh Minecraft updates"
                    className="text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshingMc ? 'animate-spin' : ''}`} />
                  </button>
                </div>
                {hasNewerMc && latestRelease && (
                  <button
                    onClick={() => handleMcVersionChange(latestRelease)}
                    disabled={updatingVersion}
                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-medium cursor-pointer"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                    Update to {latestRelease}
                  </button>
                )}
              </div>
              <select
                value={profile.mcVersion}
                disabled={updatingVersion}
                onChange={(e) => handleMcVersionChange(e.target.value)}
                aria-label="Select Minecraft update version"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#161B28] border border-white/10 text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {mcVersions.length > 0 ? (
                  mcVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      Minecraft {v.id}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="26.4">Minecraft 26.4</option>
                    <option value="1.21.4">Minecraft 1.21.4</option>
                    <option value="1.21.1">Minecraft 1.21.1</option>
                  </>
                )}
              </select>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums pt-1">
              <span>Xmx: {profile.ramMb} MB</span>
              <span>{enabledModsCount} mods active</span>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Metric Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Installed Fabric Mods</span>
            <Layers className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {enabledModsCount}
            <span className="text-sm text-slate-500 font-normal ml-1.5">
              / {profile.mods.length} total
            </span>
          </div>
          <button
            onClick={() => onNavigate('mods')}
            className="text-xs text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
          >
            Browse Modrinth &amp; CurseForge
          </button>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Client HUD & Utility Modules</span>
            <Sliders className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {enabledModulesCount}
            <span className="text-sm text-slate-500 font-normal ml-1.5">
              / {profile.modules.length} active
            </span>
          </div>
          <button
            onClick={() => onNavigate('hud')}
            className="text-xs text-violet-400 hover:text-violet-300 font-medium cursor-pointer"
          >
            Customize In-Game HUD
          </button>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>JVM Memory Ceiling</span>
            <Cpu className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {(profile.ramMb / 1024).toFixed(1)} GB
            <span className="text-sm text-slate-500 font-normal ml-1.5">
              ({profile.ramMb} MB)
            </span>
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums">
            Host Free:{' '}
            {systemMetrics
              ? `${(systemMetrics.freeMemoryMb / 1024).toFixed(1)} / ${(systemMetrics.totalMemoryMb / 1024).toFixed(1)} GB`
              : 'Reading...'}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Render & Culling</span>
            <FolderOpen className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {profile.performance.renderDistance} Chunks
          </div>
          <div className="text-xs text-slate-400">
            Entity Culling {profile.performance.entityCulling ? 'Enabled' : 'Disabled'} ·{' '}
            {profile.performance.maxFps >= 260
              ? 'Uncapped FPS'
              : `${profile.performance.maxFps} FPS Cap`}
          </div>
        </div>
      </section>

      {/* Downloaded & Installed Mods in Active Profile */}
      <section className="rounded-xl bg-[#0E1119] border border-white/10 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Downloaded Mods in {profile.name} ({profile.mods.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              All Fabric `.jar` mods currently downloaded to{' '}
              <span className="font-mono text-slate-300">{profile.gameDir}/mods</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => jarUploadRef.current?.click()}
              disabled={uploadingMod}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60 transition-colors cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              {uploadingMod ? 'Uploading...' : 'Upload .jar Mod'}
            </button>
            <button
              onClick={handleInstallOptimizationPack}
              disabled={installingPack}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {installingPack
                ? 'Downloading Mods...'
                : 'Install Core Mods (Sodium, Lithium, Iris, Mod Menu)'}
            </button>
            <button
              onClick={() => onNavigate('mods')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#141926] hover:bg-[#1C2233] text-slate-200 border border-white/10 transition-colors cursor-pointer"
            >
              Browse Modrinth &amp; CurseForge
            </button>
          </div>
        </div>

        {packMessage && (
          <div className="p-3 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-xs text-cyan-200">
            {packMessage}
          </div>
        )}

        {packError && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200 leading-relaxed">
            {packError}
          </div>
        )}

        {incompatibleMods.length > 0 && (
          <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-semibold text-amber-200">
                Update Compatibility Error — {incompatibleMods.length} mod(s) are not released for Minecraft {profile.mcVersion} yet
              </div>
              <button
                onClick={handleDisableIncompatible}
                className="px-3 py-1.5 rounded-md text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-400/30 transition-colors cursor-pointer self-start"
              >
                Disable Incompatible Mods
              </button>
            </div>
            <div className="space-y-1 text-xs text-amber-100/85">
              {incompatibleMods.map((item) => (
                <div key={item.projectId}>
                  • <span className="font-semibold">{item.title}:</span> {item.reason}
                </div>
              ))}
            </div>
          </div>
        )}

        {profile.mods.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <Package className="w-7 h-7 text-slate-600 mx-auto" />
            <div className="text-sm font-medium text-white">
              No mods downloaded in this profile yet
            </div>
            <p className="text-xs text-slate-400 max-w-lg mx-auto">
              Click "Install Core Mods" above to download Fabric API, Sodium,
              Lithium, Iris, and Mod Menu directly from Modrinth, or open the
              Mod Browser to search thousands of Fabric mods.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/6 rounded-lg border border-white/8 bg-[#0A0D14]">
            {profile.mods.map((mod) => (
              <div
                key={mod.projectId}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {mod.iconUrl ? (
                    <img
                      src={mod.iconUrl}
                      alt={mod.title}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-lg bg-[#161B28] object-cover shrink-0 border border-white/10"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-[#161B28] border border-white/10 flex items-center justify-center shrink-0">
                      <Package className="w-4 h-4 text-slate-500" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-semibold truncate ${
                          mod.enabled ? 'text-white' : 'text-slate-500 line-through'
                        }`}
                      >
                        {mod.title}
                      </span>
                      {mod.isAutoDependency && (
                        <span className="text-xs text-cyan-400">
                          Dependency
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 font-mono tabular-nums truncate">
                      {mod.versionNumber} · {mod.fileName} ·{' '}
                      {(mod.fileSize / 1024).toFixed(0)} KB
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleToggleMod(mod.projectId)}
                    className={`px-3 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      mod.enabled
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                        : 'bg-white/5 text-slate-400 border-white/10'
                    }`}
                  >
                    {mod.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    onClick={() => handleUninstallMod(mod.projectId)}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    aria-label={`Remove ${mod.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Windows .EXE & Desktop Installer Info */}
      <section className="rounded-xl bg-[#0E1119] border border-white/8 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <MonitorDown className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-white">
              Desktop Installer & Windows .EXE Build
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
              Use <span className="text-slate-200 font-medium">Download Desktop Installer (.zip)</span> to
              get all downloaded `.jar` mods plus <code className="text-cyan-300">Install-AM-Client.bat</code> for
              your local Minecraft Launcher. To compile AM CLIENT 2.0 itself into a
              Windows <code className="text-cyan-300">.exe</code> app, download the
              project source and run <code className="text-cyan-300">Build-Windows-EXE.bat</code> on Windows.
            </p>
          </div>
        </div>
        <a
          href={clientApi.getDesktopBundleUrl(profile.id)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0 self-start md:self-center"
        >
          <Download className="w-3.5 h-3.5" />
          Download Desktop .zip
        </a>
      </section>

      {/* Launch Verification Report (shown after launching) */}
      {launchReport && (
        <section className="rounded-xl bg-[#0E1119] border border-white/10 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/8 pb-4">
            <div className="flex items-center gap-3">
              <Terminal className="w-5 h-5 text-cyan-400" />
              <div>
                <h2 className="text-base font-semibold text-white">
                  Pre-Launch Verification & JVM Command
                </h2>
                <p className="text-xs text-slate-400">
                  Generated options.txt, amclient.json, and verified Fabric{' '}
                  {launchReport.fabricVersion} runtime
                </p>
              </div>
            </div>
            <button
              onClick={onEnterGameViewport}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Gamepad2 className="w-4 h-4" />
              Enter Live Game Viewport
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {launchReport.steps.map((step) => (
              <div
                key={step.stage}
                className="flex items-start gap-3 p-3.5 rounded-lg bg-[#131824] border border-white/6"
              >
                {step.status === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : step.status === 'error' ? (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    {step.stage}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {step.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {launchReport.errors.length > 0 && (
            <div className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 space-y-2">
              <div className="font-semibold text-rose-300">
                Launch Error Log
              </div>
              {launchReport.errors.map((errText, i) => (
                <pre
                  key={i}
                  className="font-mono whitespace-pre-wrap break-words text-rose-100/90 bg-black/30 p-3 rounded border border-rose-500/20"
                >
                  {errText}
                </pre>
              ))}
            </div>
          )}

          {launchReport.warnings.length > 0 && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200 space-y-1">
              {launchReport.warnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-400">
              Generated Java Launch Command
            </div>
            <pre className="p-3.5 rounded-lg bg-[#07090D] border border-white/8 text-xs font-mono text-cyan-200 overflow-x-auto whitespace-pre-wrap break-all">
              {launchReport.commandLine}
            </pre>
          </div>
        </section>
      )}
    </div>
  );
};
