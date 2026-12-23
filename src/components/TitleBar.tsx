import React, { useState } from 'react';
import {
  Box,
  Minus,
  Sparkles,
  Square,
  Copy,
  X,
} from 'lucide-react';
import { APP_VERSION } from '../utils/version.ts';

interface TitleBarProps {
  activeLabel?: string;
  profileName?: string;
  profileVersion?: string;
  launching?: boolean;
  onOpenServers?: () => void;
  onOpenWebsite?: () => void;
}

type TauriWindowApi = {
  invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
};

function getTauriInvoke(): TauriWindowApi['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriWindowApi })
    .__TAURI_INTERNALS__;
  if (internals && typeof internals.invoke === 'function') {
    return internals.invoke;
  }
  return null;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  activeLabel,
  profileName,
  profileVersion,
  launching = false,
  onOpenServers,
}) => {
  const [maximized, setMaximized] = useState(false);

  const handleMinimize = async () => {
    const invoke = getTauriInvoke();
    if (invoke) {
      await invoke('am_window_minimize').catch(() =>
        invoke('plugin:window|minimize', { label: 'main' }).catch(() => {})
      );
      return;
    }
  };

  const handleToggleMaximize = async () => {
    const invoke = getTauriInvoke();
    if (invoke) {
      const next = await invoke('am_window_toggle_maximize').catch(() => null);
      if (typeof next === 'boolean') {
        setMaximized(next);
      } else {
        await invoke('plugin:window|toggle_maximize', { label: 'main' }).catch(() => {});
        setMaximized((prev) => !prev);
      }
      return;
    }
    setMaximized((prev) => !prev);
  };

  const handleClose = async () => {
    const invoke = getTauriInvoke();
    if (invoke) {
      await invoke('am_window_close').catch(() =>
        invoke('plugin:window|close', { label: 'main' }).catch(() => {})
      );
    }
  };

  const isTauri = Boolean(getTauriInvoke());

  return (
    <div
      data-tauri-drag-region
      onDoubleClick={() => void handleToggleMaximize()}
      className="am-drag-region h-[42px] px-3 bg-[#0C101A]/95 border-b border-white/8 flex items-center justify-between gap-3 sticky top-0 z-50 backdrop-blur-md shrink-0"
    >
      {/* Left: Playful SKLauncher / Modrinth-style Brand Strip */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2.5 min-w-0"
      >
        <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-emerald-400 via-cyan-400 to-violet-500 flex items-center justify-center shadow-sm shadow-emerald-500/20 shrink-0 rotate-[-3deg] hover:rotate-3 transition-transform">
          <Box className="w-3.5 h-3.5 text-[#06090F] stroke-[2.5]" />
        </div>

        <div className="flex items-baseline gap-2 min-w-0">
          <span className="font-display font-extrabold text-[13px] tracking-tight text-white whitespace-nowrap">
            AM CLIENT
          </span>
          <span className="text-[11px] font-mono font-semibold text-emerald-400 whitespace-nowrap">
            v{APP_VERSION}
          </span>
        </div>

        <span
          className={`hidden sm:inline-flex items-center gap-1.5 ml-1 text-[11px] font-medium whitespace-nowrap ${
            launching ? 'text-amber-300' : 'text-slate-400'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              launching
                ? 'bg-amber-400 animate-pulse'
                : 'bg-emerald-400'
            }`}
          />
          {launching ? 'Launching...' : isTauri ? 'Rust Native' : 'Ready'}
        </span>
      </div>

      {/* Center: Draggable Playful Session Breadcrumb */}
      <div
        data-tauri-drag-region
        className="hidden md:flex items-center gap-2 min-w-0 text-xs text-slate-400"
      >
        {activeLabel && (
          <span className="font-medium text-slate-200 truncate">
            {activeLabel}
          </span>
        )}
        {profileName && (
          <>
            <Sparkles className="w-3 h-3 text-emerald-400/80 shrink-0" />
            <span className="font-mono text-[11px] text-cyan-300 truncate max-w-[240px]">
              {profileName}
              {profileVersion ? ` · ${profileVersion}` : ''}
            </span>
          </>
        )}
      </div>

      {/* Right: Quick Action + Rounded Playful Window Controls */}
      <div className="am-no-drag flex items-center gap-1.5 shrink-0">
        {onOpenServers && (
          <button
            type="button"
            onClick={onOpenServers}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-300 border border-emerald-500/25 transition-colors cursor-pointer whitespace-nowrap mr-1"
          >
            Servers
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleMinimize()}
          title="Minimize"
          aria-label="Minimize window"
          className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleToggleMaximize()}
          title={maximized ? 'Restore' : 'Maximize'}
          aria-label={maximized ? 'Restore window' : 'Maximize window'}
          className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/15 active:scale-95 transition-all cursor-pointer"
        >
          {maximized ? (
            <Copy className="w-3 h-3" />
          ) : (
            <Square className="w-3 h-3" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleClose()}
          title="Close"
          aria-label="Close window"
          className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-rose-500 active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
