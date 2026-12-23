import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Download,
  ExternalLink,
  Gamepad2,
  Globe,
  Home,
  Keyboard,
  Layers,
  LayoutGrid,
  Menu,
  Package,
  Play,
  Server,
  Settings,
  User,
  X,
} from 'lucide-react';
import { clientApi } from './api/clientApi.ts';
import { AccountModal } from './components/AccountModal.tsx';
import { ClientModsView } from './components/ClientModsView.tsx';
import { HudEditorView } from './components/HudEditorView.tsx';
import { InGameViewport } from './components/InGameViewport.tsx';
import { KeybindsView } from './components/KeybindsView.tsx';
import { LauncherHomeView } from './components/LauncherHomeView.tsx';
import { LaunchServerView } from './components/LaunchServerView.tsx';
import { ModBrowserView } from './components/ModBrowserView.tsx';
import { ModpackSettingsModal } from './components/ModpackSettingsModal.tsx';
import { PerformanceView } from './components/PerformanceView.tsx';
import { ProfilesView } from './components/ProfilesView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TitleBar } from './components/TitleBar.tsx';
import { WebsitePage } from './components/WebsitePage.tsx';
import { TRANSLATIONS } from './i18n/translations.ts';
import { APP_VERSION, isNewerVersion } from './utils/version.ts';
import emblemImg from './assets/images/am_client_emblem_1796711610331.jpg';
import type {
  ClientAppState,
  ClientProfile,
  ClientSelfUpdateStatus,
  GitHubRepoInfo,
  LaunchProgress,
  LaunchReport,
  LauncherSettings,
  SystemMetrics,
} from './types/client.ts';

type NavTab =
  | 'launcher'
  | 'profiles'
  | 'mods'
  | 'modules'
  | 'hud'
  | 'keybinds'
  | 'performance'
  | 'server'
  | 'settings';

function getInitialSurfaceMode(): 'website' | 'launcher' {
  if (typeof window !== 'undefined') {
    if (window.location.hash === '#launcher') return 'launcher';
    if (window.location.hash === '#website') return 'website';
    if ('__TAURI_INTERNALS__' in window) return 'launcher';
    if (/Electron/i.test(window.navigator.userAgent)) return 'launcher';
  }
  return 'website';
}

export default function App() {
  const [surfaceMode, setSurfaceMode] = useState<'website' | 'launcher'>(
    getInitialSurfaceMode
  );
  const [appState, setAppState] = useState<ClientAppState | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('launcher');
  const [systemMetrics, setSystemMetrics] = useState<SystemMetrics | null>(null);
  const [msOAuthConfigured, setMsOAuthConfigured] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [inGameOpen, setInGameOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchProgress, setLaunchProgress] = useState<LaunchProgress | null>(null);
  const [launchReport, setLaunchReport] = useState<LaunchReport | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [emblemFailed, setEmblemFailed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [availableClientUpdate, setAvailableClientUpdate] =
    useState<GitHubRepoInfo | null>(null);
  const [dismissedUpdateBanner, setDismissedUpdateBanner] = useState(false);
  const [selfUpdateStatus, setSelfUpdateStatus] =
    useState<ClientSelfUpdateStatus | null>(null);
  const [modpackSettingsProfileId, setModpackSettingsProfileId] = useState<
    string | null
  >(null);

  const openLauncherMode = () => {
    setSurfaceMode('launcher');
    if (typeof window !== 'undefined') {
      window.location.hash = 'launcher';
    }
  };

  const openWebsiteMode = () => {
    setSurfaceMode('website');
    if (typeof window !== 'undefined') {
      window.location.hash = 'website';
    }
  };

  const refreshState = useCallback(async () => {
    try {
      const [state, authStatus, metrics] = await Promise.all([
        clientApi.getState(),
        clientApi.getAuthStatus(),
        clientApi.getSystemMetrics(),
      ]);
      setAppState(state);
      setMsOAuthConfigured(authStatus.microsoftOAuthConfigured);
      setSystemMetrics(metrics);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to connect to AM CLIENT backend'
      );
    }
  }, []);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  useEffect(() => {
    if (surfaceMode !== 'launcher') return;
    clientApi
      .getSelfUpdateStatus()
      .then((status) => setSelfUpdateStatus(status))
      .catch(() => {});
  }, [surfaceMode]);

  useEffect(() => {
    if (
      !selfUpdateStatus ||
      (selfUpdateStatus.state !== 'checking' &&
        selfUpdateStatus.state !== 'downloading' &&
        selfUpdateStatus.state !== 'applying')
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      clientApi
        .getSelfUpdateStatus()
        .then((status) => setSelfUpdateStatus(status))
        .catch(() => {});
    }, 350);
    return () => window.clearInterval(timer);
  }, [selfUpdateStatus?.state]);

  const handleStartSelfUpdate = useCallback(async (autoApply = true) => {
    setDismissedUpdateBanner(false);
    const status = await clientApi.startSelfUpdate(autoApply);
    setSelfUpdateStatus(status);
  }, []);

  const handleApplySelfUpdate = useCallback(async () => {
    const status = await clientApi.applySelfUpdate();
    setSelfUpdateStatus(status);
  }, []);

  const handleCancelSelfUpdate = useCallback(async () => {
    const status = await clientApi.cancelSelfUpdate();
    setSelfUpdateStatus(status);
  }, []);

  useEffect(() => {
    if (
      surfaceMode !== 'launcher' ||
      !appState?.settings.autoUpdateClient ||
      availableClientUpdate
    ) {
      return;
    }
    let cancelled = false;
    Promise.all([
      clientApi.getGitHubInfo(false),
      clientApi.getSelfUpdateStatus(),
    ])
      .then(([info, updStatus]) => {
        if (cancelled) return;
        setSelfUpdateStatus(updStatus);
        if (
          info.latestReleaseTag &&
          isNewerVersion(info.latestReleaseTag, APP_VERSION)
        ) {
          setAvailableClientUpdate(info);
          if (updStatus.supported && updStatus.state === 'idle') {
            clientApi
              .startSelfUpdate(false)
              .then((st) => {
                if (!cancelled) setSelfUpdateStatus(st);
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {
        // ignore silent background update check failure
      });
    return () => {
      cancelled = true;
    };
  }, [surfaceMode, appState?.settings.autoUpdateClient, availableClientUpdate]);

  if (surfaceMode === 'website') {
    return <WebsitePage onOpenLauncher={openLauncherMode} />;
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#080A0F] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full p-6 rounded-xl bg-[#0E1119] border border-white/10 space-y-4">
          <h1 className="text-lg font-bold">Desktop Launcher Backend Required</h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            The interactive Modrinth and Java Launcher runs locally inside the Windows .exe app or full-stack server. On static hosting like Netlify, use the official website to download the Windows client or clone from GitHub.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={openWebsiteMode}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
            >
              Back to Website
            </button>
            <button
              onClick={refreshState}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-[#141926] hover:bg-[#1C2233] text-slate-200 border border-white/10 cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!appState) {
    return (
      <div className="min-h-screen bg-[#080A0F] text-slate-300 flex items-center justify-center">
        <div className="text-sm font-mono">Loading AM CLIENT {APP_VERSION}...</div>
      </div>
    );
  }

  const activeProfile =
    appState.profiles.find((p) => p.id === appState.activeProfileId) ||
    appState.profiles[0];

  const t = TRANSLATIONS[appState.settings.language] || TRANSLATIONS.en;

  const accentButtonClass =
    appState.settings.accent === 'cyan'
      ? 'bg-cyan-600 hover:bg-cyan-500'
      : appState.settings.accent === 'blue'
        ? 'bg-blue-600 hover:bg-blue-500'
        : 'bg-violet-600 hover:bg-violet-500';

  const handleSelectProfile = async (id: string) => {
    await clientApi.setActiveProfile(id);
    await refreshState();
  };

  const handleUpdateProfile = async (patch: Partial<ClientProfile>) => {
    const updated = await clientApi.updateProfile(activeProfile.id, patch);
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            profiles: prev.profiles.map((p) =>
              p.id === updated.id ? updated : p
            ),
          }
        : prev
    );
  };

  const handleUpdateSettings = async (patch: Partial<LauncherSettings>) => {
    const updated = await clientApi.updateSettings(patch);
    setAppState((prev) => (prev ? { ...prev, settings: updated } : prev));
  };

  const handleLaunch = async () => {
    setLaunching(true);
    setLaunchProgress(null);
    setActiveTab('launcher');
    const pollTimer = window.setInterval(async () => {
      try {
        const res = await clientApi.getLaunchProgress(activeProfile.id);
        if (res.progress) {
          setLaunchProgress(res.progress);
        }
      } catch {
        // ignore transient polling errors
      }
    }, 500);
    try {
      const report = await clientApi.launchProfile(activeProfile.id);
      setLaunchReport(report);
      await refreshState();
      if (!report.launchedLocalDesktop && report.errors.length === 0) {
        setInGameOpen(true);
      }
    } finally {
      window.clearInterval(pollTimer);
      setLaunching(false);
      setLaunchProgress(null);
    }
  };

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'launcher', label: t.navLauncher, icon: Home },
    { id: 'profiles', label: t.navProfiles, icon: Layers },
    { id: 'mods', label: t.navModBrowser, icon: Package },
    { id: 'modules', label: t.navClientMods, icon: Cpu },
    { id: 'hud', label: t.navHudEditor, icon: LayoutGrid },
    { id: 'keybinds', label: t.navKeybinds, icon: Keyboard },
    { id: 'performance', label: t.navPerformance, icon: Activity },
    { id: 'server', label: t.navServer, icon: Server },
    { id: 'settings', label: t.navSettings, icon: Settings },
  ];

  const currentNavLabel =
    navItems.find((n) => n.id === activeTab)?.label || t.navLauncher;

  return (
    <div className="min-h-screen bg-[#080A0F] text-[#F1F5F9] flex flex-col">
      {/* Custom Playful SKLauncher / Modrinth-Style Frameless Titlebar */}
      <TitleBar
        activeLabel={currentNavLabel}
        profileName={activeProfile.name}
        profileVersion={activeProfile.mcVersion}
        launching={launching}
        onOpenServers={() => setActiveTab('server')}
      />

      <div className="flex-1 flex min-h-0">
      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/70 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-[42px] left-0 z-40 h-[calc(100vh-42px)] w-64 bg-[#0B0E16] border-r border-white/8 flex flex-col justify-between transition-transform lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 space-y-6 overflow-y-auto">
          {/* Brand Header */}
          <div className="flex items-center justify-between px-2 pt-1">
            <div className="flex items-center gap-3 min-w-0">
              {!emblemFailed ? (
                <img
                  src={emblemImg}
                  alt="AM CLIENT 2.0 Emblem"
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemFailed(true)}
                  className="w-8 h-8 rounded-lg object-cover border border-white/15 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-cyan-500 flex items-center justify-center font-display font-bold text-xs text-white shrink-0">
                  AM
                </div>
              )}
              <span className="font-display font-bold text-base tracking-tight text-white whitespace-nowrap shrink-0">
                AM CLIENT 2.0
              </span>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 text-slate-400 hover:text-white"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1" aria-label="Main navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white/8 text-white'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-cyan-400' : 'text-slate-500'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Account & Viewport Dock */}
        <div className="p-4 border-t border-white/8 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={openWebsiteMode}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium bg-[#111521] hover:bg-[#171C2C] text-slate-300 hover:text-white border border-white/8 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-violet-400" />
              Website
            </button>
            <a
              href="https://github.com/amirKINGOVER/AM-client"
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium bg-[#111521] hover:bg-[#171C2C] text-slate-300 hover:text-white border border-white/8 transition-colors whitespace-nowrap"
            >
              GitHub
              <ExternalLink className="w-3 h-3 text-cyan-400" />
            </a>
          </div>

          <button
            onClick={() => setInGameOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-[#131826] hover:bg-[#192033] text-cyan-300 border border-cyan-500/20 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Gamepad2 className="w-3.5 h-3.5" />
            Live In-Game Viewport
          </button>

          <button
            onClick={() => setAccountModalOpen(true)}
            className="w-full flex items-center gap-3 p-2.5 rounded-lg bg-[#111521] hover:bg-[#171C2C] border border-white/8 transition-colors text-left cursor-pointer"
          >
            {appState.account ? (
              <>
                <img
                  src={appState.account.customAvatarUrl || appState.account.skinUrl}
                  alt={appState.account.username}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded object-cover bg-slate-800 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">
                    {appState.account.username}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {appState.account.type === 'microsoft'
                      ? 'Microsoft Official'
                      : appState.account.type === 'modrinth'
                        ? 'Modrinth Account'
                        : appState.account.type === 'mojang_verified'
                          ? 'Mojang Verified'
                          : 'Offline Account'}
                    {appState.accounts.length > 1
                      ? ` · ${appState.accounts.length} saved`
                      : ''}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="w-8 h-8 rounded bg-white/8 flex items-center justify-center shrink-0">
                  <User className="w-4 h-4 text-slate-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white">
                    {t.signIn}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {appState.accounts.length > 0
                      ? `${appState.accounts.length} saved accounts`
                      : 'Microsoft / Offline / Modrinth'}
                  </div>
                </div>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar (3-zone contract) */}
        <header className="h-14 px-6 border-b border-white/8 bg-[#080A0F]/90 backdrop-blur-md sticky top-[42px] z-20 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-400 truncate">
              <span className="font-medium text-white whitespace-nowrap shrink-0">
                {currentNavLabel}
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate font-mono text-xs text-slate-300">
                {activeProfile.name} ({activeProfile.mcVersion})
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={handleLaunch}
              disabled={launching}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${accentButtonClass}`}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {launching ? t.launching : t.launchGame}
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main
          className={`flex-1 w-full max-w-[1280px] mx-auto ${
            appState.settings.uiScale === 'compact' ? 'p-5' : 'p-6 sm:p-8'
          }`}
        >
          {(availableClientUpdate ||
            (selfUpdateStatus &&
              (selfUpdateStatus.state === 'downloading' ||
                selfUpdateStatus.state === 'ready' ||
                selfUpdateStatus.state === 'applying' ||
                selfUpdateStatus.state === 'checking'))) &&
            !dismissedUpdateBanner && (
              <div className="mb-6 p-3.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-100 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    {selfUpdateStatus?.state === 'downloading' ? (
                      <span>
                        Downloading AM CLIENT{' '}
                        <strong className="font-mono text-white">
                          {selfUpdateStatus.targetVersion}
                        </strong>{' '}
                        ({selfUpdateStatus.percent}%
                        {selfUpdateStatus.totalBytes > 0
                          ? ` · ${(selfUpdateStatus.downloadedBytes / (1024 * 1024)).toFixed(1)} / ${(selfUpdateStatus.totalBytes / (1024 * 1024)).toFixed(1)} MB`
                          : ''}
                        )
                      </span>
                    ) : selfUpdateStatus?.state === 'ready' ? (
                      <span>
                        Update{' '}
                        <strong className="font-mono text-white">
                          {selfUpdateStatus.targetVersion}
                        </strong>{' '}
                        downloaded — ready to apply without setup wizard.
                      </span>
                    ) : selfUpdateStatus?.state === 'applying' ? (
                      <span>
                        Installing{' '}
                        <strong className="font-mono text-white">
                          {selfUpdateStatus.targetVersion}
                        </strong>{' '}
                        and restarting AM CLIENT...
                      </span>
                    ) : (
                      <span>
                        AM CLIENT update{' '}
                        <strong className="font-mono text-white">
                          {availableClientUpdate?.latestReleaseTag ||
                            selfUpdateStatus?.targetVersion}
                        </strong>{' '}
                        is ready.
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {selfUpdateStatus?.supported ? (
                      selfUpdateStatus.state === 'downloading' ||
                      selfUpdateStatus.state === 'checking' ? (
                        <button
                          onClick={handleCancelSelfUpdate}
                          className="px-3 py-1.5 rounded-md font-medium bg-[#141926] hover:bg-[#1C2233] text-slate-200 border border-white/10 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Cancel
                        </button>
                      ) : selfUpdateStatus.state === 'ready' ? (
                        <button
                          onClick={handleApplySelfUpdate}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Restart &amp; Update
                        </button>
                      ) : selfUpdateStatus.state === 'applying' ? (
                        <span className="px-3 py-1.5 rounded-md font-semibold bg-emerald-600/40 text-emerald-200 whitespace-nowrap">
                          Restarting...
                        </span>
                      ) : (
                        <button
                          onClick={() => handleStartSelfUpdate(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Update Now
                        </button>
                      )
                    ) : availableClientUpdate ? (
                      <a
                        href={
                          availableClientUpdate.exeAssets[0]?.downloadUrl ||
                          availableClientUpdate.releasesUrl
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download Update
                      </a>
                    ) : null}
                    {selfUpdateStatus?.state !== 'applying' && (
                      <button
                        onClick={() => setDismissedUpdateBanner(true)}
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                        aria-label="Dismiss update banner"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {selfUpdateStatus?.state === 'downloading' && (
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 transition-all duration-200"
                      style={{ width: `${selfUpdateStatus.percent}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          {activeTab === 'launcher' && (
            <LauncherHomeView
              profile={activeProfile}
              profiles={appState.profiles}
              account={appState.account}
              systemMetrics={systemMetrics}
              launching={launching}
              launchProgress={launchProgress}
              launchReport={launchReport}
              onSelectProfile={handleSelectProfile}
              onLaunch={handleLaunch}
              onEnterGameViewport={() => setInGameOpen(true)}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
              onOpenModpackSettings={(p) => setModpackSettingsProfileId(p.id)}
              onRefreshState={refreshState}
            />
          )}

          {activeTab === 'profiles' && (
            <ProfilesView
              profiles={appState.profiles}
              activeProfileId={activeProfile.id}
              onSelectProfile={handleSelectProfile}
              onOpenModsTab={async (profileId) => {
                if (profileId && profileId !== activeProfile.id) {
                  await handleSelectProfile(profileId);
                }
                setActiveTab('mods');
              }}
              onOpenModpackSettings={(p) => setModpackSettingsProfileId(p.id)}
              onProfilesUpdated={() => {}}
              onRefreshState={refreshState}
            />
          )}

          {activeTab === 'mods' && (
            <ModBrowserView
              profile={activeProfile}
              profiles={appState.profiles}
              sandboxingMode={appState.settings.sandboxingMode || 'standard'}
              onOpenModpackSettings={(p) => setModpackSettingsProfileId(p.id)}
              onSelectProfile={handleSelectProfile}
              onRefreshState={refreshState}
            />
          )}

          {activeTab === 'modules' && (
            <ClientModsView
              profile={activeProfile}
              onUpdateProfile={handleUpdateProfile}
              onJumpToKeybinds={() => setActiveTab('keybinds')}
            />
          )}

          {activeTab === 'hud' && (
            <HudEditorView
              profile={activeProfile}
              onUpdateProfile={handleUpdateProfile}
            />
          )}

          {activeTab === 'keybinds' && (
            <KeybindsView
              profile={activeProfile}
              onUpdateProfile={handleUpdateProfile}
            />
          )}

          {activeTab === 'performance' && (
            <PerformanceView
              profile={activeProfile}
              systemMetrics={systemMetrics}
              onUpdateProfile={handleUpdateProfile}
            />
          )}

          {activeTab === 'server' && (
            <LaunchServerView
              profile={activeProfile}
              profiles={appState.profiles}
              onSelectProfile={handleSelectProfile}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              profile={activeProfile}
              settings={appState.settings}
              selfUpdateStatus={selfUpdateStatus}
              onStartSelfUpdate={handleStartSelfUpdate}
              onApplySelfUpdate={handleApplySelfUpdate}
              onCancelSelfUpdate={handleCancelSelfUpdate}
              onUpdateSettings={handleUpdateSettings}
              onUpdateProfile={handleUpdateProfile}
              onRefreshState={refreshState}
            />
          )}
        </main>
      </div>
      </div>

      {/* Modpack Settings Modal (Gear Button) */}
      <ModpackSettingsModal
        open={Boolean(modpackSettingsProfileId)}
        profile={
          modpackSettingsProfileId
            ? appState.profiles.find((p) => p.id === modpackSettingsProfileId) ||
              null
            : null
        }
        settings={appState.settings}
        onUpdateSettings={handleUpdateSettings}
        onClose={() => setModpackSettingsProfileId(null)}
        onRefreshState={refreshState}
      />

      {/* Account Session Modal */}
      <AccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        account={appState.account}
        accounts={appState.accounts || []}
        activeAccountId={appState.activeAccountId || null}
        microsoftOAuthConfigured={msOAuthConfigured}
        onStateUpdated={(nextState) => setAppState(nextState)}
      />

      {/* Live Interactive Game Viewport */}
      {inGameOpen && (
        <InGameViewport
          profile={activeProfile}
          onUpdateProfile={handleUpdateProfile}
          onExit={() => setInGameOpen(false)}
        />
      )}
    </div>
  );
}
