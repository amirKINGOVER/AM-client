import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Download,
  Monitor,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import { SandboxingWarningModal } from './SandboxingWarningModal.tsx';
import type {
  ClientProfile,
  LauncherSettings,
  SandboxingScanResult,
} from '../types/client.ts';

interface ModpackSettingsModalProps {
  open: boolean;
  profile: ClientProfile | null;
  settings?: LauncherSettings;
  onUpdateSettings?: (patch: Partial<LauncherSettings>) => Promise<void>;
  onClose: () => void;
  onRefreshState: () => Promise<void>;
}

type ModalTab = 'general' | 'jvm' | 'video' | 'mods' | 'sandboxing';

const JVM_PRESETS = [
  {
    name: 'G1GC Balanced',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions',
  },
  {
    name: 'Generational ZGC',
    args: '-XX:+UseZGC -XX:+ZGenerational -XX:+AlwaysPreTouch',
  },
  {
    name: 'Heavy Modpack (Aikar)',
    args: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M',
  },
];

export const ModpackSettingsModal: React.FC<ModpackSettingsModalProps> = ({
  open,
  profile,
  settings,
  onUpdateSettings,
  onClose,
  onRefreshState,
}) => {
  const [tab, setTab] = useState<ModalTab>('general');
  const [draftName, setDraftName] = useState('');
  const [draftLoader, setDraftLoader] = useState<'fabric' | 'vanilla'>('fabric');
  const [draftGameDir, setDraftGameDir] = useState('');
  const [draftRamMb, setDraftRamMb] = useState(4096);
  const [draftJvmArgs, setDraftJvmArgs] = useState('');
  const [draftAccent, setDraftAccent] =
    useState<ClientProfile['iconVariant']>('violet');
  const [draftVideo, setDraftVideo] = useState<ClientProfile['minecraftSettings'] | null>(null);
  const [draftPerf, setDraftPerf] = useState<ClientProfile['performance'] | null>(null);

  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [sandboxWarningOpen, setSandboxWarningOpen] = useState(false);
  const [scanSummary, setScanSummary] = useState<SandboxingScanResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !profile) return;
    setTab('general');
    setDraftName(profile.name);
    setDraftLoader(profile.loaderType);
    setDraftGameDir(profile.gameDir);
    setDraftRamMb(profile.ramMb);
    setDraftJvmArgs(profile.jvmArgs);
    setDraftAccent(profile.iconVariant);
    setDraftVideo({ ...profile.minecraftSettings });
    setDraftPerf({ ...profile.performance });
    setNotice(null);
    setError(null);
    setScanSummary(null);
    setSandboxWarningOpen(false);
  }, [open, profile?.id]);

  if (!open || !profile || !draftVideo || !draftPerf) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await clientApi.updateProfile(profile.id, {
        name: draftName.trim() || profile.name,
        loaderType: draftLoader,
        gameDir: draftGameDir.trim() || profile.gameDir,
        ramMb: draftRamMb,
        jvmArgs: draftJvmArgs,
        iconVariant: draftAccent,
        minecraftSettings: draftVideo,
        performance: draftPerf,
      });
      await onRefreshState();
      setNotice('Modpack settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleScanMods = async () => {
    setScanning(true);
    setError(null);
    setNotice(null);
    try {
      const report = await clientApi.scanProfileSandbox(
        profile.id,
        settings?.sandboxingMode || 'standard'
      );
      setScanSummary(report);
      await onRefreshState();
      setNotice(
        `Scanned ${report.scanned} mod(s): ${report.safe} safe, ${report.warnings} warning(s), ${report.blocked} blocked.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sandbox scan failed');
    } finally {
      setScanning(false);
    }
  };

  const handleTrustMod = async (modId: string) => {
    try {
      await clientApi.trustMod(profile.id, modId, true);
      await onRefreshState();
      setNotice('Mod marked as trusted and re-enabled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to trust mod');
    }
  };

  const handleToggleMod = async (modId: string) => {
    try {
      await clientApi.toggleMod(profile.id, modId);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle mod');
    }
  };

  const handleRemoveMod = async (modId: string) => {
    try {
      await clientApi.uninstallMod(profile.id, modId);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove mod');
    }
  };

  const tabs: Array<{
    id: ModalTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'general', label: 'General', icon: Settings },
    { id: 'jvm', label: 'Memory & JVM', icon: Cpu },
    { id: 'video', label: 'Video & Performance', icon: Monitor },
    { id: 'mods', label: `Mods (${profile.mods.length})`, icon: ShieldCheck },
    { id: 'sandboxing', label: 'Sandboxing Beta', icon: ShieldAlert },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modpack-settings-title"
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-xl bg-[#0E1119] border border-white/12 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/8 bg-[#0B0E16]">
          <div className="flex items-center gap-3 min-w-0">
            <Sliders className="w-5 h-5 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="modpack-settings-title"
                className="text-base font-bold text-white truncate"
              >
                {profile.name} — Modpack Settings
              </h2>
              <div className="text-xs text-slate-400 font-mono tabular-nums">
                MC {profile.mcVersion} · Fabric {profile.fabricVersion} ·{' '}
                {profile.mods.length} mods
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/6 cursor-pointer"
            aria-label="Close modpack settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tab bar */}
        <div className="flex items-center gap-1 px-4 py-2.5 border-b border-white/8 bg-[#0A0D14] overflow-x-auto">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${active ? 'text-cyan-400' : 'text-slate-500'}`}
                />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {notice && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200">
              {notice}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200">
              {error}
            </div>
          )}

          {tab === 'general' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">
                  Modpack / Profile Name
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">Mod Loader</label>
                  <select
                    value={draftLoader}
                    onChange={(e) =>
                      setDraftLoader(
                        e.target.value === 'vanilla' ? 'vanilla' : 'fabric'
                      )
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="fabric">Fabric ({profile.fabricVersion})</option>
                    <option value="vanilla">Vanilla (No Mods)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">Card Accent</label>
                  <div className="grid grid-cols-4 gap-2">
                    {(['violet', 'cyan', 'cobalt', 'emerald'] as const).map(
                      (c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setDraftAccent(c)}
                          className={`py-2 rounded-lg text-xs font-medium capitalize border transition-colors cursor-pointer ${
                            draftAccent === c
                              ? 'bg-white/12 border-white/35 text-white'
                              : 'bg-[#080A0F] border-white/8 text-slate-400 hover:text-white'
                          }`}
                        >
                          {c}
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Game Directory</label>
                <input
                  type="text"
                  value={draftGameDir}
                  onChange={(e) => setDraftGameDir(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                />
              </div>

              <div className="flex flex-wrap gap-2.5 pt-3 border-t border-white/8">
                <a
                  href={clientApi.getExportUrl(profile.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#141926] hover:bg-[#1C2233] text-slate-200 border border-white/10 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-violet-400" />
                  Export .mrpack
                </a>
                <a
                  href={clientApi.getDesktopBundleUrl(profile.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#141926] hover:bg-[#1C2233] text-slate-200 border border-white/10 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  Desktop Installer (.zip)
                </a>
              </div>
            </div>
          )}

          {tab === 'jvm' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">RAM Allocation (Xmx)</span>
                  <span className="font-mono text-cyan-300 tabular-nums">
                    {draftRamMb} MB ({(draftRamMb / 1024).toFixed(1)} GB)
                  </span>
                </div>
                <input
                  type="range"
                  min={1024}
                  max={16384}
                  step={512}
                  value={draftRamMb}
                  onChange={(e) => setDraftRamMb(Number(e.target.value))}
                  className="w-full accent-cyan-500"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-slate-400">
                    JVM Launch Arguments
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {JVM_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => setDraftJvmArgs(preset.args)}
                        className="px-2.5 py-1 rounded text-[11px] font-medium bg-[#141926] hover:bg-[#1D2436] text-cyan-300 border border-white/10 cursor-pointer whitespace-nowrap"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={draftJvmArgs}
                  onChange={(e) => setDraftJvmArgs(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-cyan-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>
          )}

          {tab === 'video' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Render Distance</span>
                    <span className="font-mono text-cyan-300 tabular-nums">
                      {draftPerf.renderDistance} chunks
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={32}
                    value={draftPerf.renderDistance}
                    onChange={(e) =>
                      setDraftPerf({
                        ...draftPerf,
                        renderDistance: Number(e.target.value),
                      })
                    }
                    className="w-full accent-cyan-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Simulation Distance</span>
                    <span className="font-mono text-violet-300 tabular-nums">
                      {draftPerf.simulationDistance} chunks
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={32}
                    value={draftPerf.simulationDistance}
                    onChange={(e) =>
                      setDraftPerf({
                        ...draftPerf,
                        simulationDistance: Number(e.target.value),
                      })
                    }
                    className="w-full accent-violet-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Field of View (FOV)</span>
                    <span className="font-mono text-cyan-300 tabular-nums">
                      {draftVideo.fov}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={110}
                    value={draftVideo.fov}
                    onChange={(e) =>
                      setDraftVideo({
                        ...draftVideo,
                        fov: Number(e.target.value),
                      })
                    }
                    className="w-full accent-cyan-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">Max FPS</span>
                    <span className="font-mono text-emerald-300 tabular-nums">
                      {draftPerf.maxFps >= 260 ? 'Unlimited' : `${draftPerf.maxFps} FPS`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={260}
                    step={10}
                    value={draftPerf.maxFps}
                    onChange={(e) =>
                      setDraftPerf({
                        ...draftPerf,
                        maxFps: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Width</label>
                  <input
                    type="number"
                    value={draftVideo.width}
                    onChange={(e) =>
                      setDraftVideo({
                        ...draftVideo,
                        width: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Height</label>
                  <input
                    type="number"
                    value={draftVideo.height}
                    onChange={(e) =>
                      setDraftVideo({
                        ...draftVideo,
                        height: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Graphics</label>
                  <select
                    value={draftPerf.graphicsQuality}
                    onChange={(e) =>
                      setDraftPerf({
                        ...draftPerf,
                        graphicsQuality: e.target
                          .value as ClientProfile['performance']['graphicsQuality'],
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  >
                    <option value="fast">Fast</option>
                    <option value="fancy">Fancy</option>
                    <option value="fabulous">Fabulous</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Gamma (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={draftVideo.gamma}
                    onChange={(e) =>
                      setDraftVideo({
                        ...draftVideo,
                        gamma: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/8 text-xs">
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Launch in Fullscreen</span>
                  <input
                    type="checkbox"
                    checked={draftVideo.fullscreen}
                    onChange={(e) =>
                      setDraftVideo({
                        ...draftVideo,
                        fullscreen: e.target.checked,
                      })
                    }
                    className="accent-cyan-500"
                  />
                </label>
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Raw Mouse Input</span>
                  <input
                    type="checkbox"
                    checked={draftVideo.rawInput}
                    onChange={(e) =>
                      setDraftVideo({
                        ...draftVideo,
                        rawInput: e.target.checked,
                      })
                    }
                    className="accent-cyan-500"
                  />
                </label>
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Enable VSync</span>
                  <input
                    type="checkbox"
                    checked={draftPerf.vsync}
                    onChange={(e) =>
                      setDraftPerf({ ...draftPerf, vsync: e.target.checked })
                    }
                    className="accent-cyan-500"
                  />
                </label>
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Async Entity Culling</span>
                  <input
                    type="checkbox"
                    checked={draftPerf.entityCulling}
                    onChange={(e) =>
                      setDraftPerf({
                        ...draftPerf,
                        entityCulling: e.target.checked,
                      })
                    }
                    className="accent-cyan-500"
                  />
                </label>
              </div>
            </div>
          )}

          {tab === 'mods' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[#090C12] border border-white/8">
                <div className="text-xs text-slate-300">
                  Sandboxing Beta is{' '}
                  <strong
                    className={
                      settings?.sandboxingBeta
                        ? 'text-amber-300'
                        : 'text-slate-400'
                    }
                  >
                    {settings?.sandboxingBeta
                      ? `Enabled (${settings.sandboxingMode || 'standard'})`
                      : 'Disabled (manual scan still available)'}
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={handleScanMods}
                  disabled={scanning || profile.mods.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {scanning ? 'Scanning .jar files...' : 'Scan All Mods'}
                </button>
              </div>

              {scanSummary && (
                <div className="text-xs font-mono tabular-nums text-slate-300 flex flex-wrap gap-3">
                  <span>Scanned: {scanSummary.scanned}</span>
                  <span className="text-emerald-400">Safe: {scanSummary.safe}</span>
                  <span className="text-amber-400">Warnings: {scanSummary.warnings}</span>
                  <span className="text-rose-400">Blocked: {scanSummary.blocked}</span>
                </div>
              )}

              {profile.mods.length === 0 ? (
                <div className="text-xs text-slate-400 py-8 text-center">
                  No mods installed in this modpack yet.
                </div>
              ) : (
                <div className="rounded-lg border border-white/8 divide-y divide-white/6 bg-[#080A0F]">
                  {profile.mods.map((mod) => {
                    const statusLabel = mod.sandboxTrusted
                      ? 'Trusted'
                      : mod.sandboxStatus === 'blocked'
                        ? 'Blocked'
                        : mod.sandboxStatus === 'warning'
                          ? 'Warning'
                          : mod.sandboxStatus === 'safe'
                            ? 'Safe'
                            : 'Unscanned';
                    const statusColor =
                      mod.sandboxTrusted || mod.sandboxStatus === 'safe'
                        ? 'text-emerald-400'
                        : mod.sandboxStatus === 'blocked'
                          ? 'text-rose-400'
                          : mod.sandboxStatus === 'warning'
                            ? 'text-amber-400'
                            : 'text-slate-500';

                    return (
                      <div
                        key={mod.projectId}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span
                              className={`font-semibold truncate ${
                                mod.enabled
                                  ? 'text-white'
                                  : 'text-slate-500 line-through'
                              }`}
                            >
                              {mod.title}
                            </span>
                            <span className={`font-mono ${statusColor}`}>
                              · {statusLabel}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono truncate">
                            {mod.fileName}
                            {mod.sandboxReasons && mod.sandboxReasons.length > 0
                              ? ` · ${mod.sandboxReasons[0]}`
                              : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {(mod.sandboxStatus === 'blocked' ||
                            mod.sandboxStatus === 'warning') &&
                            !mod.sandboxTrusted && (
                              <button
                                type="button"
                                onClick={() => handleTrustMod(mod.projectId)}
                                className="px-2.5 py-1 rounded text-[11px] font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 cursor-pointer whitespace-nowrap"
                              >
                                Trust &amp; Allow
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => handleToggleMod(mod.projectId)}
                            className={`px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                              mod.enabled
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                                : 'bg-white/5 text-slate-400 border-white/10'
                            }`}
                          >
                            {mod.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveMod(mod.projectId)}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            aria-label={`Remove ${mod.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'sandboxing' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-500/8 border border-amber-500/30 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-400" />
                      <span className="text-sm font-semibold text-white">
                        Sandboxing Beta Protection
                      </span>
                      <span className="text-[11px] font-mono text-amber-300">
                        · {settings?.sandboxingBeta ? 'Active' : 'Off'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Automatically scans mods installed or uploaded into this
                      modpack and quarantines suspicious <code className="text-amber-200">.jar</code>{' '}
                      files before Minecraft launches.
                    </p>
                  </div>

                  {onUpdateSettings && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={Boolean(settings?.sandboxingBeta)}
                        onChange={(e) => {
                          if (e.target.checked && !settings?.sandboxingBeta) {
                            setSandboxWarningOpen(true);
                          } else {
                            void onUpdateSettings({ sandboxingBeta: false });
                          }
                        }}
                        className="w-4 h-4 accent-amber-400"
                      />
                      {settings?.sandboxingBeta ? 'Enabled' : 'Enable'}
                    </label>
                  )}
                </div>

                <div className="p-3 rounded-lg bg-black/30 border border-amber-500/20 flex items-start gap-2.5 text-xs text-amber-100/90">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    Beta warning: heuristic scanning may occasionally block
                    trusted mods by mistake. You can always restore a safe mod
                    below using <strong className="text-white">Trust &amp; Allow</strong>.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Sensitivity Mode
                  </label>
                  <select
                    value={settings?.sandboxingMode || 'standard'}
                    onChange={(e) =>
                      onUpdateSettings?.({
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
                      Strict (Aggressive heuristic screening)
                    </option>
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleScanMods}
                    disabled={scanning || profile.mods.length === 0}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35 disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {scanning
                      ? 'Scanning Modpack...'
                      : `Scan ${profile.mods.length} Mod(s) Now`}
                  </button>
                </div>
              </div>

              {scanSummary && (
                <div className="text-xs font-mono tabular-nums text-slate-300 flex flex-wrap gap-3 p-3 rounded-lg bg-[#080A0F] border border-white/8">
                  <span>Scanned: {scanSummary.scanned}</span>
                  <span className="text-emerald-400">Safe: {scanSummary.safe}</span>
                  <span className="text-amber-400">Warnings: {scanSummary.warnings}</span>
                  <span className="text-rose-400">Blocked: {scanSummary.blocked}</span>
                </div>
              )}

              {profile.mods.length > 0 && (
                <div className="rounded-lg border border-white/8 divide-y divide-white/6 bg-[#080A0F]">
                  {profile.mods.map((mod) => {
                    const isFlagged =
                      !mod.sandboxTrusted &&
                      (mod.sandboxStatus === 'blocked' ||
                        mod.sandboxStatus === 'warning');
                    return (
                      <div
                        key={mod.projectId}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-white truncate">
                            {mod.title}{' '}
                            <span
                              className={`font-mono ${
                                mod.sandboxTrusted || mod.sandboxStatus === 'safe'
                                  ? 'text-emerald-400'
                                  : mod.sandboxStatus === 'blocked'
                                    ? 'text-rose-400'
                                    : mod.sandboxStatus === 'warning'
                                      ? 'text-amber-400'
                                      : 'text-slate-500'
                              }`}
                            >
                              ·{' '}
                              {mod.sandboxTrusted
                                ? 'Trusted'
                                : mod.sandboxStatus === 'blocked'
                                  ? 'Blocked'
                                  : mod.sandboxStatus === 'warning'
                                    ? 'Warning'
                                    : mod.sandboxStatus === 'safe'
                                      ? 'Safe'
                                      : 'Unscanned'}
                            </span>
                          </div>
                          {mod.sandboxReasons && mod.sandboxReasons.length > 0 && (
                            <div className="text-[11px] text-slate-400 truncate">
                              {mod.sandboxReasons[0]}
                            </div>
                          )}
                        </div>
                        {isFlagged && (
                          <button
                            type="button"
                            onClick={() => handleTrustMod(mod.projectId)}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Trust &amp; Allow
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/8 bg-[#0A0D14] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      <SandboxingWarningModal
        open={sandboxWarningOpen}
        onCancel={() => setSandboxWarningOpen(false)}
        onConfirm={async () => {
          setSandboxWarningOpen(false);
          await onUpdateSettings?.({ sandboxingBeta: true });
          setNotice(
            'Sandboxing Beta enabled. New mods in this modpack will be scanned automatically.'
          );
        }}
      />
    </div>
  );
};
