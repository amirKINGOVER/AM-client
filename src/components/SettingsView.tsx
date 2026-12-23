import React, { useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Download,
  ExternalLink,
  Globe,
  Monitor,
  Palette,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import { APP_VERSION, isNewerVersion } from '../utils/version.ts';
import { SandboxingWarningModal } from './SandboxingWarningModal.tsx';
import type {
  AccentPalette,
  ClientProfile,
  ClientSelfUpdateStatus,
  GitHubRepoInfo,
  LauncherSettings,
  SupportedLanguage,
  TunnelProvider,
} from '../types/client.ts';

interface SettingsViewProps {
  profile: ClientProfile;
  settings: LauncherSettings;
  selfUpdateStatus?: ClientSelfUpdateStatus | null;
  onStartSelfUpdate?: (autoApply?: boolean) => Promise<void>;
  onApplySelfUpdate?: () => Promise<void>;
  onCancelSelfUpdate?: () => Promise<void>;
  onUpdateSettings: (patch: Partial<LauncherSettings>) => Promise<void>;
  onUpdateProfile: (patch: Partial<ClientProfile>) => Promise<void>;
  onRefreshState?: () => Promise<void>;
}

type SettingsSection =
  | 'general'
  | 'appearance'
  | 'security'
  | 'runtime'
  | 'java'
  | 'video'
  | 'server'
  | 'updates';

const SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'general',
    label: 'General & Language',
    description: 'Localization & startup behavior',
    icon: Globe,
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'Accent colors, density & motion',
    icon: Palette,
  },
  {
    id: 'security',
    label: 'Security & Sandboxing',
    description: 'Sandboxing Beta mod protection',
    icon: ShieldCheck,
  },
  {
    id: 'runtime',
    label: 'Switch Electron / Rust',
    description: 'Desktop engine info & selector',
    icon: Cpu,
  },
  {
    id: 'java',
    label: 'Java & JVM Runtime',
    description: 'Java path, directories & flags',
    icon: Terminal,
  },
  {
    id: 'video',
    label: 'Minecraft Video & Input',
    description: 'FOV, gamma, resolution & input',
    icon: Monitor,
  },
  {
    id: 'server',
    label: 'Server & Networking',
    description: 'Localhost port & tunneling defaults',
    icon: Server,
  },
  {
    id: 'updates',
    label: 'Updates & Platforms',
    description: 'Windows .exe & Linux packages',
    icon: Download,
  },
];

const JVM_PRESETS = [
  {
    name: 'G1GC Balanced (Recommended)',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions',
  },
  {
    name: 'Generational ZGC (Low Latency)',
    args: '-XX:+UseZGC -XX:+ZGenerational -XX:+AlwaysPreTouch',
  },
  {
    name: 'Aikar Server/Heavy Modpack Flags',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M',
  },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  settings,
  selfUpdateStatus,
  onStartSelfUpdate,
  onApplySelfUpdate,
  onCancelSelfUpdate,
  onUpdateSettings,
  onUpdateProfile,
  onRefreshState,
}) => {
  const [section, setSection] = useState<SettingsSection>('general');
  const [sandboxWarningOpen, setSandboxWarningOpen] = useState(false);
  const [scanningActive, setScanningActive] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateResult, setUpdateResult] = useState<{
    github: GitHubRepoInfo;
    latestMc: string;
    checkedAt: string;
  } | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [ramDraft, setRamDraft] = useState(String(settings.defaultRamMb || 4096));
  const [portDraft, setPortDraft] = useState(String(settings.defaultServerPort || 25565));

  React.useEffect(() => {
    setRamDraft(String(settings.defaultRamMb || 4096));
  }, [settings.defaultRamMb]);

  React.useEffect(() => {
    setPortDraft(String(settings.defaultServerPort || 25565));
  }, [settings.defaultServerPort]);

  const handleToggleSandboxing = (checked: boolean) => {
    if (checked && !settings.sandboxingBeta) {
      setSandboxWarningOpen(true);
      return;
    }
    void onUpdateSettings({ sandboxingBeta: false });
  };

  const handleConfirmEnableSandboxing = async () => {
    setSandboxWarningOpen(false);
    await onUpdateSettings({ sandboxingBeta: true });
    setScanNotice('Sandboxing Beta enabled. New mods will be scanned automatically.');
  };

  const handleScanNow = async () => {
    setScanningActive(true);
    setScanNotice(null);
    try {
      const report = await clientApi.scanProfileSandbox(
        profile.id,
        settings.sandboxingMode || 'standard'
      );
      if (onRefreshState) await onRefreshState();
      setScanNotice(
        `Scanned ${report.scanned} mod(s) in "${profile.name}": ${report.safe} safe, ${report.warnings} warning(s), ${report.blocked} blocked.`
      );
    } catch (err) {
      setScanNotice(
        err instanceof Error ? err.message : 'Unable to scan profile mods'
      );
    } finally {
      setScanningActive(false);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setUpdateError(null);
    try {
      const [github, mcList] = await Promise.all([
        clientApi.getGitHubInfo(true),
        clientApi.getMinecraftVersions(false, true),
      ]);
      setUpdateResult({
        github,
        latestMc: mcList[0]?.id || profile.mcVersion,
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      setUpdateError(
        err instanceof Error ? err.message : 'Unable to check for updates'
      );
    } finally {
      setCheckingUpdates(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Settings</h1>
        <p className="text-sm text-slate-400 mt-1">
          Every launcher setting organized by category — including Sandboxing
          Beta, Java runtime, local server defaults, and Windows/Linux updates.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sub-Navigation Rail (Horizontal scroll on mobile) */}
        <nav
          aria-label="Settings sections"
          className="lg:col-span-3 flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0 lg:sticky lg:top-20"
        >
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-left transition-colors whitespace-nowrap lg:whitespace-normal shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-[#121726] border-cyan-500/35 text-white'
                    : 'bg-[#0E1119] border-white/6 text-slate-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active
                      ? item.id === 'security'
                        ? 'text-amber-400'
                        : 'text-cyan-400'
                      : 'text-slate-500'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">
                    {item.label}
                  </div>
                  <div className="hidden lg:block text-[11px] text-slate-500 truncate">
                    {item.description}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Right Active Section Panel */}
        <div className="lg:col-span-9 p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-6">
          {section === 'general' && (
            <div className="space-y-5">
              <div className="border-b border-white/8 pb-3">
                <h2 className="text-base font-semibold text-white">
                  General &amp; Language
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Control interface localization and automatic startup checks.
                </p>
              </div>

              <div className="space-y-4 max-w-xl">
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Interface Language
                  </label>
                  <select
                    value={settings.language}
                    onChange={(e) =>
                      onUpdateSettings({
                        language: e.target.value as SupportedLanguage,
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="en">English (US)</option>
                    <option value="es">Español</option>
                    <option value="fr">Français</option>
                    <option value="de">Deutsch</option>
                    <option value="ja">日本語</option>
                  </select>
                </div>

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer py-1">
                  <span>Auto-update &amp; check AM CLIENT releases on startup</span>
                  <input
                    type="checkbox"
                    checked={settings.autoUpdateClient}
                    onChange={(e) =>
                      onUpdateSettings({ autoUpdateClient: e.target.checked })
                    }
                    className="accent-cyan-500"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer py-1">
                  <span>Auto-check Modrinth mod updates on launch</span>
                  <input
                    type="checkbox"
                    checked={settings.autoCheckModUpdates}
                    onChange={(e) =>
                      onUpdateSettings({ autoCheckModUpdates: e.target.checked })
                    }
                    className="accent-cyan-500"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer py-1">
                  <span>Minimize launcher when game viewport opens</span>
                  <input
                    type="checkbox"
                    checked={settings.closeOnLaunch}
                    onChange={(e) =>
                      onUpdateSettings({ closeOnLaunch: e.target.checked })
                    }
                    className="accent-cyan-500"
                  />
                </label>

                <div className="space-y-1.5 pt-2">
                  <label className="text-xs text-slate-400">
                    Default Memory Allocation for New Profiles (MB)
                  </label>
                  <input
                    type="number"
                    min={1024}
                    max={32768}
                    step={512}
                    value={ramDraft}
                    onChange={(e) => setRamDraft(e.target.value)}
                    onBlur={() => {
                      const n = Math.max(1024, Math.min(32768, Math.round(Number(ramDraft) || 4096)));
                      setRamDraft(String(n));
                      void onUpdateSettings({ defaultRamMb: n });
                    }}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {section === 'appearance' && (
            <div className="space-y-5">
              <div className="border-b border-white/8 pb-3">
                <h2 className="text-base font-semibold text-white">
                  Appearance
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Personalize accent color, interface spacing, and animation
                  transitions.
                </p>
              </div>

              <div className="space-y-5 max-w-xl">
                <div className="space-y-2">
                  <label className="text-xs text-slate-400">
                    Primary Accent
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        { id: 'violet', label: 'Violet', swatch: 'bg-violet-500' },
                        { id: 'cyan', label: 'Cyan', swatch: 'bg-cyan-500' },
                        { id: 'blue', label: 'Cobalt', swatch: 'bg-blue-500' },
                      ] as Array<{ id: AccentPalette; label: string; swatch: string }>
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onUpdateSettings({ accent: item.id })}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          settings.accent === item.id
                            ? 'bg-white/10 border-white/30 text-white'
                            : 'bg-[#080A0F] border-white/8 text-slate-400 hover:text-white'
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${item.swatch}`} />
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">Layout Density</label>
                  <select
                    value={settings.uiScale}
                    onChange={(e) =>
                      onUpdateSettings({
                        uiScale: e.target.value as LauncherSettings['uiScale'],
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Reduced Motion Transitions</span>
                  <input
                    type="checkbox"
                    checked={settings.reducedMotion}
                    onChange={(e) =>
                      onUpdateSettings({ reducedMotion: e.target.checked })
                    }
                    className="accent-cyan-500"
                  />
                </label>
              </div>
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-5">
              <div className="border-b border-white/8 pb-3">
                <h2 className="text-base font-semibold text-white">
                  Security &amp; Sandboxing Beta
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Automatically inspect and quarantine suspicious or untrusted{' '}
                  <code className="text-cyan-300">.jar</code> mods before they
                  run.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-amber-500/8 border border-amber-500/30 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-400" />
                      <span className="text-sm font-semibold text-white">
                        Sandboxing Beta
                      </span>
                      <span className="text-[11px] font-mono text-amber-300">
                        · {settings.sandboxingBeta ? 'Active' : 'Off'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
                      Scans installed and uploaded mods statically for token
                      stealers, hidden webhooks, OS command execution, remote
                      loaders, and embedded executables. High-risk mods are
                      automatically disabled (<code className="text-amber-200">.jar.disabled</code>).
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={Boolean(settings.sandboxingBeta)}
                      onChange={(e) => handleToggleSandboxing(e.target.checked)}
                      className="w-4 h-4 accent-amber-400"
                    />
                    {settings.sandboxingBeta ? 'Enabled' : 'Enable'}
                  </label>
                </div>

                <div className="p-3 rounded-lg bg-black/30 border border-amber-500/20 flex items-start gap-2.5 text-xs text-amber-100/90">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    Warning: Because Sandboxing Beta uses automated heuristic
                    checks, it may occasionally flag or block trusted mods by
                    mistake. You can restore any mod with{' '}
                    <strong className="text-white">Trust &amp; Allow</strong> in
                    Mod Browser or the Modpack Settings modal.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Sensitivity Mode
                  </label>
                  <select
                    value={settings.sandboxingMode || 'standard'}
                    onChange={(e) =>
                      onUpdateSettings({
                        sandboxingMode:
                          e.target.value === 'strict' ? 'strict' : 'standard',
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="standard">
                      Standard (Recommended — fewer false positives)
                    </option>
                    <option value="strict">
                      Strict (Flags reflection &amp; unsigned JARs aggressively)
                    </option>
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleScanNow}
                    disabled={scanningActive || profile.mods.length === 0}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35 disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {scanningActive
                      ? 'Scanning Profile Mods...'
                      : `Scan "${profile.name}" Now`}
                  </button>
                </div>
              </div>

              {scanNotice && (
                <div className="p-3 rounded-lg bg-[#080A0F] border border-white/10 text-xs text-cyan-200">
                  {scanNotice}
                </div>
              )}
            </div>
          )}

          {section === 'runtime' && (() => {
            const isTauri =
              typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
            const isElectron =
              typeof window !== 'undefined' &&
              /Electron/i.test(window.navigator.userAgent);
            const activeRuntimeLabel = isTauri
              ? 'Rust Native (Tauri v2)'
              : isElectron
                ? 'Electron (Chromium)'
                : 'Web Browser Preview';
            const preferred = settings.preferredDesktopRuntime || 'rust';

            return (
              <div className="space-y-5">
                <div className="border-b border-white/8 pb-3">
                  <h2 className="text-base font-semibold text-white">
                    Switch Electron / Rust
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Currently running:{' '}
                    <strong className="font-mono text-emerald-300">
                      {activeRuntimeLabel}
                    </strong>
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-amber-500/8 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-100/90 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    Choosing your preferred engine here saves your launcher
                    preference and points updates to that edition. Because Rust
                    (Tauri v2 / native WebView) and Electron (Chromium) are
                    separate compiled programs, a running app cannot swap its
                    own engine binary without launching or installing the other
                    build.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({ preferredDesktopRuntime: 'rust' })
                    }
                    className={`p-5 rounded-xl border text-left transition-all cursor-pointer space-y-2 ${
                      preferred === 'rust'
                        ? 'bg-emerald-500/10 border-emerald-500/45 text-white'
                        : 'bg-[#080A0F] border-white/8 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">
                        Rust Native (Tauri v2)
                      </span>
                      <span className="text-[11px] font-mono text-emerald-400">
                        {isTauri
                          ? 'Active Now'
                          : preferred === 'rust'
                            ? 'Selected'
                            : 'Select'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Lightweight native shell using OS WebView (WebView2 on
                      Windows, WebKitGTK on Linux). Much smaller RAM &amp; disk
                      usage, no Chromium bundled.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateSettings({
                        preferredDesktopRuntime: 'electron',
                      })
                    }
                    className={`p-5 rounded-xl border text-left transition-all cursor-pointer space-y-2 ${
                      preferred === 'electron'
                        ? 'bg-cyan-500/10 border-cyan-500/45 text-white'
                        : 'bg-[#080A0F] border-white/8 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">
                        Electron (Chromium)
                      </span>
                      <span className="text-[11px] font-mono text-cyan-400">
                        {isElectron
                          ? 'Active Now'
                          : preferred === 'electron'
                            ? 'Selected'
                            : 'Select'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Legacy bundled Chromium desktop build. Larger download
                      size and higher RAM usage, kept for fallback compatibility.
                    </p>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href="https://github.com/amirKINGOVER/AM-client/releases"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    Get Rust / Electron Release Builds
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setSection('updates')}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-[#141926] hover:bg-[#1C2233] text-slate-200 border border-white/10 cursor-pointer"
                  >
                    Open Updates &amp; Platforms
                  </button>
                </div>
              </div>
            );
          })()}

          {section === 'java' && (
            <div className="space-y-5">
              <div className="border-b border-white/8 pb-3">
                <h2 className="text-base font-semibold text-white">
                  Java &amp; JVM Runtime
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Configure Java executable path, profile folder, and garbage
                  collector flags for {profile.name}.
                </p>
              </div>

              <div className="space-y-4 max-w-2xl">
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Java Executable Path
                  </label>
                  <input
                    type="text"
                    value={settings.javaPath}
                    onChange={(e) =>
                      onUpdateSettings({ javaPath: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Active Profile Game Directory ({profile.name})
                  </label>
                  <input
                    type="text"
                    value={profile.gameDir}
                    onChange={(e) =>
                      onUpdateProfile({ gameDir: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs text-slate-400">
                      JVM Launch Arguments ({profile.name})
                    </label>
                    <select
                      onChange={(e) => {
                        if (e.target.value) {
                          onUpdateProfile({ jvmArgs: e.target.value });
                        }
                      }}
                      defaultValue=""
                      className="text-xs bg-[#080A0F] border border-white/10 rounded px-2.5 py-1 text-cyan-300"
                    >
                      <option value="" disabled>
                        Load Preset...
                      </option>
                      {JVM_PRESETS.map((p) => (
                        <option key={p.name} value={p.args}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={4}
                    value={profile.jvmArgs}
                    onChange={(e) =>
                      onUpdateProfile({ jvmArgs: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-cyan-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
            </div>
          )}

          {section === 'video' && (
            <div className="space-y-5">
              <div className="border-b border-white/8 pb-3">
                <h2 className="text-base font-semibold text-white">
                  Minecraft Video &amp; Input ({profile.name})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Changes sync losslessly with your profile&apos;s{' '}
                  <code className="text-cyan-300">options.txt</code>.
                </p>
              </div>

              <div className="space-y-5 max-w-xl">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Field of View (FOV)</span>
                    <span className="font-mono text-cyan-300 tabular-nums">
                      {profile.minecraftSettings.fov}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={110}
                    step={1}
                    value={profile.minecraftSettings.fov}
                    onChange={(e) =>
                      onUpdateProfile({
                        minecraftSettings: {
                          ...profile.minecraftSettings,
                          fov: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full accent-cyan-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Brightness / Gamma</span>
                    <span className="font-mono text-violet-300 tabular-nums">
                      {profile.minecraftSettings.gamma}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={500}
                    step={10}
                    value={profile.minecraftSettings.gamma}
                    onChange={(e) =>
                      onUpdateProfile({
                        minecraftSettings: {
                          ...profile.minecraftSettings,
                          gamma: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full accent-violet-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">
                      Window Width
                    </label>
                    <input
                      type="number"
                      value={profile.minecraftSettings.width}
                      onChange={(e) =>
                        onUpdateProfile({
                          minecraftSettings: {
                            ...profile.minecraftSettings,
                            width: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-400">
                      Window Height
                    </label>
                    <input
                      type="number"
                      value={profile.minecraftSettings.height}
                      onChange={(e) =>
                        onUpdateProfile({
                          minecraftSettings: {
                            ...profile.minecraftSettings,
                            height: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-white/8 text-xs">
                  <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                    <span>Launch in Fullscreen</span>
                    <input
                      type="checkbox"
                      checked={profile.minecraftSettings.fullscreen}
                      onChange={(e) =>
                        onUpdateProfile({
                          minecraftSettings: {
                            ...profile.minecraftSettings,
                            fullscreen: e.target.checked,
                          },
                        })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                    <span>Raw Mouse Input</span>
                    <input
                      type="checkbox"
                      checked={profile.minecraftSettings.rawInput}
                      onChange={(e) =>
                        onUpdateProfile({
                          minecraftSettings: {
                            ...profile.minecraftSettings,
                            rawInput: e.target.checked,
                          },
                        })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {section === 'server' && (
            <div className="space-y-5">
              <div className="border-b border-white/8 pb-3">
                <h2 className="text-base font-semibold text-white">
                  Server &amp; Networking Defaults
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Set default port and tunneling integration used by Launch
                  Server.
                </p>
              </div>

              <div className="space-y-4 max-w-xl">
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Default Localhost Server Port
                  </label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={portDraft}
                    onChange={(e) => setPortDraft(e.target.value)}
                    onBlur={() => {
                      const n = Math.max(1024, Math.min(65535, Math.round(Number(portDraft) || 25565)));
                      setPortDraft(String(n));
                      void onUpdateSettings({ defaultServerPort: n });
                    }}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Preferred External Tunnel / Host
                  </label>
                  <select
                    value={settings.defaultTunnelProvider || 'playit'}
                    onChange={(e) =>
                      onUpdateSettings({
                        defaultTunnelProvider: e.target.value as TunnelProvider,
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="playit">
                      playit.gg (Free Tunnel — No Port Forwarding)
                    </option>
                    <option value="playhosting">
                      PlayHosting (Upload Server Pack .zip)
                    </option>
                    <option value="none">Localhost / LAN Only</option>
                  </select>
                </div>

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Pre-check Minecraft EULA for new server profiles</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.autoAcceptServerEula)}
                    onChange={(e) =>
                      onUpdateSettings({
                        autoAcceptServerEula: e.target.checked,
                      })
                    }
                    className="accent-cyan-500"
                  />
                </label>
              </div>
            </div>
          )}

          {section === 'updates' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Updates &amp; Platforms (v{APP_VERSION})
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Official desktop builds for Windows (.exe) and Linux
                    (.AppImage / .deb).
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCheckUpdates}
                  disabled={checkingUpdates}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingUpdates ? 'animate-spin' : ''}`}
                  />
                  {checkingUpdates ? 'Checking...' : 'Check Updates'}
                </button>
              </div>

              {updateError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200">
                  {updateError}
                </div>
              )}

              {updateResult && (
                <div className="p-4 rounded-lg bg-[#080A0F] border border-white/10 space-y-3 text-xs">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Latest GitHub Release:</span>
                    <span className="font-mono text-cyan-300">
                      {updateResult.github.latestReleaseTag
                        ? isNewerVersion(
                            updateResult.github.latestReleaseTag,
                            APP_VERSION
                          )
                          ? `${updateResult.github.latestReleaseTag} (Update available)`
                          : `${updateResult.github.latestReleaseTag} (Up to date)`
                        : `v${APP_VERSION} (Up to date)`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Latest Minecraft Java:</span>
                    <span className="font-mono text-violet-300">
                      {updateResult.latestMc}
                    </span>
                  </div>

                  {isNewerVersion(
                    updateResult.github.latestReleaseTag,
                    APP_VERSION
                  ) &&
                    selfUpdateStatus?.supported && (
                      <div className="pt-2 border-t border-white/8 space-y-2">
                        {selfUpdateStatus.state === 'downloading' ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-cyan-200">
                              <span>
                                Downloading {selfUpdateStatus.targetVersion}...{' '}
                                {selfUpdateStatus.percent}%
                              </span>
                              {onCancelSelfUpdate && (
                                <button
                                  type="button"
                                  onClick={onCancelSelfUpdate}
                                  className="text-slate-400 hover:text-white cursor-pointer"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full bg-cyan-400 transition-all duration-200"
                                style={{ width: `${selfUpdateStatus.percent}%` }}
                              />
                            </div>
                          </div>
                        ) : selfUpdateStatus.state === 'ready' ? (
                          <button
                            type="button"
                            onClick={() => onApplySelfUpdate?.()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Restart &amp; Apply {selfUpdateStatus.targetVersion}
                          </button>
                        ) : selfUpdateStatus.state === 'applying' ? (
                          <div className="text-emerald-300 font-medium">
                            Installing update &amp; restarting AM CLIENT...
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onStartSelfUpdate?.(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Update to {updateResult.github.latestReleaseTag} Now
                          </button>
                        )}
                        {selfUpdateStatus.state === 'error' &&
                          selfUpdateStatus.error && (
                            <div className="text-rose-300 text-[11px]">
                              {selfUpdateStatus.error}
                            </div>
                          )}
                      </div>
                    )}

                  {((updateResult.github.exeAssets &&
                    updateResult.github.exeAssets.length > 0) ||
                    (updateResult.github.linuxAssets &&
                      updateResult.github.linuxAssets.length > 0)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/8">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-400">
                          Windows (x64)
                        </div>
                        {updateResult.github.exeAssets.map((a) => (
                          <a
                            key={a.name}
                            href={a.downloadUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#141926] hover:bg-[#1C2233] text-cyan-300 border border-white/10"
                          >
                            <span className="truncate font-mono">{a.name}</span>
                            <Download className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        ))}
                      </div>
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-400">
                          Linux (x64)
                        </div>
                        {updateResult.github.linuxAssets &&
                        updateResult.github.linuxAssets.length > 0 ? (
                          updateResult.github.linuxAssets.map((a) => (
                            <a
                              key={a.name}
                              href={a.downloadUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#141926] hover:bg-[#1C2233] text-emerald-300 border border-white/10"
                            >
                              <span className="truncate font-mono">{a.name}</span>
                              <Download className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          ))
                        ) : (
                          <div className="text-[11px] text-slate-500 py-2">
                            Built automatically with the next GitHub Release.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg bg-[#080A0F] border border-white/8 space-y-1">
                  <div className="text-xs font-semibold text-white">
                    Windows Desktop — Rust Native (x64)
                  </div>
                  <p className="text-xs text-slate-400">
                    Built on Rust &amp; Tauri v2 (WebView2, no Chromium bloat)
                    as Setup <code className="text-cyan-300">.exe</code> &amp;{' '}
                    <code className="text-cyan-300">.msi</code>.
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-[#080A0F] border border-white/8 space-y-1">
                  <div className="text-xs font-semibold text-white">
                    Linux Desktop — Rust Native (x64)
                  </div>
                  <p className="text-xs text-slate-400">
                    Lightweight Rust &amp; Tauri v2 (WebKitGTK) packages:{' '}
                    <code className="text-emerald-300">.AppImage</code> and{' '}
                    <code className="text-emerald-300">.deb</code>.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <SandboxingWarningModal
        open={sandboxWarningOpen}
        onCancel={() => setSandboxWarningOpen(false)}
        onConfirm={handleConfirmEnableSandboxing}
      />
    </div>
  );
};
