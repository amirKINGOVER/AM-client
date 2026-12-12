import React, { useState } from 'react';
import { Download, Globe, Monitor, Palette, RefreshCw, Terminal } from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import { APP_VERSION, isNewerVersion } from '../utils/version.ts';
import type {
  AccentPalette,
  ClientProfile,
  ClientSelfUpdateStatus,
  GitHubRepoInfo,
  LauncherSettings,
  SupportedLanguage,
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
}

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
}) => {
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateResult, setUpdateResult] = useState<{
    github: GitHubRepoInfo;
    latestMc: string;
    checkedAt: string;
  } | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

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
        <h1 className="text-2xl font-bold text-white">
          Client & Launcher Settings
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure appearance, localization, Java runtime paths, JVM arguments,
          and Minecraft client options.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* General & Language */}
        <section className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-5">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <Globe className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">
              General & Language
            </h2>
          </div>

          <div className="space-y-4">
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

            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Auto-update & check AM CLIENT 2.0 releases on startup</span>
              <input
                type="checkbox"
                checked={settings.autoUpdateClient}
                onChange={(e) =>
                  onUpdateSettings({ autoUpdateClient: e.target.checked })
                }
                className="accent-cyan-500"
              />
            </label>

            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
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

            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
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

            <div className="pt-3 border-t border-white/8 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-white">
                    Client Version v{APP_VERSION}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Checks GitHub Releases & Mojang manifest
                  </div>
                </div>
                <button
                  onClick={handleCheckUpdates}
                  disabled={checkingUpdates}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingUpdates ? 'animate-spin' : ''}`}
                  />
                  {checkingUpdates ? 'Checking...' : 'Check Updates'}
                </button>
              </div>

              {updateError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200">
                  {updateError}
                </div>
              )}

              {updateResult && (
                <div className="p-3 rounded-lg bg-[#080A0F] border border-white/10 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Latest GitHub Release:</span>
                    <span className="font-mono text-cyan-300">
                      {updateResult.github.latestReleaseTag
                        ? isNewerVersion(updateResult.github.latestReleaseTag, APP_VERSION)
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
                  {isNewerVersion(updateResult.github.latestReleaseTag, APP_VERSION) && (
                    <div className="pt-1.5 border-t border-white/8 space-y-2">
                      {selfUpdateStatus?.supported ? (
                        <>
                          {selfUpdateStatus.state === 'downloading' ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-cyan-200">
                                <span>
                                  Downloading {selfUpdateStatus.targetVersion}...{' '}
                                  {selfUpdateStatus.percent}%
                                </span>
                                {onCancelSelfUpdate && (
                                  <button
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
                              onClick={() => onStartSelfUpdate?.(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Update to {updateResult.github.latestReleaseTag} Now
                            </button>
                          )}
                          {selfUpdateStatus.state === 'error' && selfUpdateStatus.error && (
                            <div className="text-rose-300 text-[11px]">
                              {selfUpdateStatus.error}
                            </div>
                          )}
                        </>
                      ) : (
                        updateResult.github.exeAssets.length > 0 && (
                          <a
                            href={updateResult.github.exeAssets[0].downloadUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-cyan-400 hover:text-cyan-300 font-medium"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download {updateResult.github.exeAssets[0].name}
                          </a>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Appearance */}
        <section className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-5">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <Palette className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold text-white">Appearance</h2>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Primary Accent</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'violet', label: 'Violet', swatch: 'bg-violet-500' },
                    { id: 'cyan', label: 'Cyan', swatch: 'bg-cyan-500' },
                    { id: 'blue', label: 'Cobalt', swatch: 'bg-blue-500' },
                  ] as Array<{ id: AccentPalette; label: string; swatch: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => onUpdateSettings({ accent: item.id })}
                    className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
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
              <label className="text-xs text-slate-400">Density</label>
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
        </section>

        {/* Launcher & Java */}
        <section className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-5">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <Terminal className="w-4 h-4 text-blue-400" />
            <h2 className="text-base font-semibold text-white">
              Launcher & JVM Runtime
            </h2>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">
                Java Executable Path
              </label>
              <input
                type="text"
                value={settings.javaPath}
                onChange={(e) => onUpdateSettings({ javaPath: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">
                Profile Game Directory
              </label>
              <input
                type="text"
                value={profile.gameDir}
                onChange={(e) => onUpdateProfile({ gameDir: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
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
                  className="text-xs bg-[#080A0F] border border-white/10 rounded px-2 py-1 text-cyan-300"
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
                rows={3}
                value={profile.jvmArgs}
                onChange={(e) => onUpdateProfile({ jvmArgs: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-cyan-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>
        </section>

        {/* Minecraft Game Settings */}
        <section className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-5">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <Monitor className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">
              Minecraft Video & Input ({profile.name})
            </h2>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Field of View (FOV)</span>
                <span className="font-mono text-cyan-300">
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
                <span className="font-mono text-violet-300">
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
                <label className="text-xs text-slate-400">Window Width</label>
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
                <label className="text-xs text-slate-400">Window Height</label>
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
        </section>
      </div>
    </div>
  );
};
