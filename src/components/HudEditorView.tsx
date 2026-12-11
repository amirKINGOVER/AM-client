import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, LayoutGrid, RotateCcw } from 'lucide-react';
import {
  DEFAULT_CROSSHAIR,
  DEFAULT_HUD_ELEMENTS,
  DEFAULT_SCOREBOARD,
} from '../data/defaults.ts';
import type {
  ClientProfile,
  CrosshairStyle,
  HudElementConfig,
  HudModuleId,
} from '../types/client.ts';
import { HudRenderer, type LiveHudTelemetry } from './HudRenderer.tsx';
import cavernBannerImg from '../assets/images/am_client_cavern_banner_1796711612709.jpg';

interface HudEditorViewProps {
  profile: ClientProfile;
  onUpdateProfile: (patch: Partial<ClientProfile>) => Promise<void>;
}

export const HudEditorView: React.FC<HudEditorViewProps> = ({
  profile,
  onUpdateProfile,
}) => {
  const [elements, setElements] = useState<HudElementConfig[]>(
    profile.hudElements
  );
  const [selectedId, setSelectedId] = useState<HudModuleId>('fps');
  const [activeToolTab, setActiveToolTab] = useState<
    'hud' | 'crosshair' | 'scoreboard'
  >('hud');
  const [bgFailed, setBgFailed] = useState(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    id: HudModuleId;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    setElements(profile.hudElements);
  }, [profile.id, profile.hudElements]);

  const selectedElement =
    elements.find((e) => e.id === selectedId) || elements[0];

  const handleDragStart = (id: HudModuleId, e: React.PointerEvent) => {
    const el = elements.find((item) => item.id === id);
    if (!el) return;
    dragStateRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      origX: el.x,
      origY: el.y,
    };
  };

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      const box = canvasRef.current?.getBoundingClientRect();
      if (!drag || !box) return;

      const dxPct = ((e.clientX - drag.startX) / box.width) * 100;
      const dyPct = ((e.clientY - drag.startY) / box.height) * 100;

      const nextX = Math.max(0, Math.min(88, Math.round((drag.origX + dxPct) * 2) / 2));
      const nextY = Math.max(0, Math.min(88, Math.round((drag.origY + dyPct) * 2) / 2));

      setElements((prev) =>
        prev.map((item) =>
          item.id === drag.id ? { ...item, x: nextX, y: nextY } : item
        )
      );
    };

    const handleUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        setElements((current) => {
          onUpdateProfile({ hudElements: current });
          return current;
        });
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [onUpdateProfile]);

  const updateSelectedElement = (patch: Partial<HudElementConfig>) => {
    const next = elements.map((el) =>
      el.id === selectedElement.id ? { ...el, ...patch } : el
    );
    setElements(next);
    onUpdateProfile({ hudElements: next });
  };

  const handleResetHud = () => {
    const defaults = structuredClone(DEFAULT_HUD_ELEMENTS);
    setElements(defaults);
    onUpdateProfile({
      hudElements: defaults,
      crosshair: structuredClone(DEFAULT_CROSSHAIR),
      scoreboard: structuredClone(DEFAULT_SCOREBOARD),
    });
  };

  const previewTelemetry: LiveHudTelemetry = {
    fps: 240,
    frameTimeMs: 4.1,
    lmbCps: 11,
    rmbCps: 4,
    pressedKeys: {
      w: true,
      a: false,
      s: false,
      d: false,
      space: false,
      lmb: false,
      rmb: false,
    },
    coords: { x: 142, y: 68, z: -319, yaw: 185, biome: 'Basalt Peaks' },
    usedRamMb: Math.round(profile.ramMb * 0.42),
    maxRamMb: profile.ramMb,
    sprintActive: true,
    zoomActive: false,
    fullbrightActive: false,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            In-Game HUD & Crosshair Studio
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Drag any HUD widget directly on the preview canvas to reposition it.
            Changes sync immediately to your live game viewport and
            amclient.json.
          </p>
        </div>

        <button
          onClick={handleResetHud}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#0E1119] hover:bg-[#161B28] text-slate-300 border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset HUD Layout
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive Drag Canvas */}
        <div className="xl:col-span-8 space-y-3">
          <div
            ref={canvasRef}
            className="relative aspect-video w-full rounded-xl overflow-hidden border border-white/10 bg-[#07090E] select-none"
          >
            {!bgFailed ? (
              <img
                src={cavernBannerImg}
                alt="In-game cavern backdrop for HUD placement"
                referrerPolicy="no-referrer"
                onError={() => setBgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-75 pointer-events-none"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-[#080A0F] to-slate-950" />
            )}

            {/* Subtle alignment grid */}
            <div
              className="absolute inset-0 pointer-events-none opacity-15"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)',
                backgroundSize: '10% 10%',
              }}
            />

            <HudRenderer
              hudElements={elements}
              crosshair={profile.crosshair}
              scoreboard={profile.scoreboard}
              guiScale={profile.minecraftSettings.guiScale}
              telemetry={previewTelemetry}
              editable
              selectedId={selectedId}
              onSelectElement={setSelectedId}
              onDragStartElement={handleDragStart}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400 px-1">
            <span>
              Tip: Drag any box to move it. Click a widget to customize its
              scale, opacity, and accent color.
            </span>
            <div className="flex items-center gap-2">
              <span>GUI Scale:</span>
              {([0, 1, 2, 3, 4] as const).map((gs) => (
                <button
                  key={gs}
                  onClick={() =>
                    onUpdateProfile({
                      minecraftSettings: {
                        ...profile.minecraftSettings,
                        guiScale: gs,
                      },
                    })
                  }
                  className={`px-2.5 py-1 rounded font-mono cursor-pointer ${
                    profile.minecraftSettings.guiScale === gs
                      ? 'bg-cyan-600 text-white'
                      : 'bg-[#0E1119] text-slate-400 border border-white/10 hover:text-white'
                  }`}
                >
                  {gs === 0 ? 'Auto' : gs}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Inspector Panel */}
        <div className="xl:col-span-4 rounded-xl bg-[#0E1119] border border-white/10 overflow-hidden">
          <div className="grid grid-cols-3 border-b border-white/8 text-xs font-medium">
            <button
              onClick={() => setActiveToolTab('hud')}
              className={`py-3 flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeToolTab === 'hud'
                  ? 'bg-[#151B28] text-cyan-300 border-b-2 border-cyan-400'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Widgets
            </button>
            <button
              onClick={() => setActiveToolTab('crosshair')}
              className={`py-3 flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeToolTab === 'crosshair'
                  ? 'bg-[#151B28] text-cyan-300 border-b-2 border-cyan-400'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              Crosshair
            </button>
            <button
              onClick={() => setActiveToolTab('scoreboard')}
              className={`py-3 flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeToolTab === 'scoreboard'
                  ? 'bg-[#151B28] text-cyan-300 border-b-2 border-cyan-400'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Scoreboard
            </button>
          </div>

          <div className="p-5 space-y-5">
            {activeToolTab === 'hud' && selectedElement && (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-400">
                    HUD Widget
                  </label>
                  <select
                    value={selectedId}
                    onChange={(e) => setSelectedId(e.target.value as HudModuleId)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
                  >
                    {elements.map((el) => (
                      <option key={el.id} value={el.id}>
                        {el.label} ({el.enabled ? 'Visible' : 'Hidden'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-300">Show on HUD</span>
                  <button
                    onClick={() =>
                      updateSelectedElement({ enabled: !selectedElement.enabled })
                    }
                    className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                      selectedElement.enabled
                        ? 'bg-cyan-600 text-white'
                        : 'bg-white/8 text-slate-400'
                    }`}
                  >
                    {selectedElement.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-slate-400 block mb-1">
                      X Position ({selectedElement.x}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={88}
                      step={0.5}
                      value={selectedElement.x}
                      onChange={(e) =>
                        updateSelectedElement({ x: Number(e.target.value) })
                      }
                      className="w-full accent-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-1">
                      Y Position ({selectedElement.y}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={88}
                      step={0.5}
                      value={selectedElement.y}
                      onChange={(e) =>
                        updateSelectedElement({ y: Number(e.target.value) })
                      }
                      className="w-full accent-cyan-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-slate-400">
                    <span>Widget Scale</span>
                    <span className="font-mono">{selectedElement.scale.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.6}
                    step={0.05}
                    value={selectedElement.scale}
                    onChange={(e) =>
                      updateSelectedElement({ scale: Number(e.target.value) })
                    }
                    className="w-full accent-violet-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-slate-400">
                    <span>Background Opacity</span>
                    <span className="font-mono">
                      {Math.round(selectedElement.bgOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.95}
                    step={0.05}
                    value={selectedElement.bgOpacity}
                    onChange={(e) =>
                      updateSelectedElement({
                        bgOpacity: Number(e.target.value),
                      })
                    }
                    className="w-full accent-violet-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Background</span>
                    <input
                      type="checkbox"
                      checked={selectedElement.showBackground}
                      onChange={(e) =>
                        updateSelectedElement({
                          showBackground: e.target.checked,
                        })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Text Shadow</span>
                    <input
                      type="checkbox"
                      checked={selectedElement.textShadow}
                      onChange={(e) =>
                        updateSelectedElement({ textShadow: e.target.checked })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Compact Mode</span>
                    <input
                      type="checkbox"
                      checked={selectedElement.compact}
                      onChange={(e) =>
                        updateSelectedElement({ compact: e.target.checked })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-300">
                    <span>Accent</span>
                    <input
                      type="color"
                      value={selectedElement.accentColor}
                      onChange={(e) =>
                        updateSelectedElement({ accentColor: e.target.value })
                      }
                      className="w-7 h-5 rounded bg-transparent border-0 cursor-pointer"
                    />
                  </label>
                </div>
              </>
            )}

            {activeToolTab === 'crosshair' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-300">
                    Custom Crosshair
                  </span>
                  <button
                    onClick={() =>
                      onUpdateProfile({
                        crosshair: {
                          ...profile.crosshair,
                          enabled: !profile.crosshair.enabled,
                        },
                      })
                    }
                    className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                      profile.crosshair.enabled
                        ? 'bg-cyan-600 text-white'
                        : 'bg-white/8 text-slate-400'
                    }`}
                  >
                    {profile.crosshair.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">Style</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      ['cross', 'dot', 'circle', 't-shape', 'chevron'] as CrosshairStyle[]
                    ).map((style) => (
                      <button
                        key={style}
                        onClick={() =>
                          onUpdateProfile({
                            crosshair: { ...profile.crosshair, style },
                          })
                        }
                        className={`px-2 py-1.5 rounded text-xs capitalize cursor-pointer ${
                          profile.crosshair.style === style
                            ? 'bg-violet-600 text-white'
                            : 'bg-[#080A0F] text-slate-400 border border-white/10'
                        }`}
                      >
                        {style}
                      </button>
                    ))}
                  </div>
                </div>

                {[
                  { key: 'size', label: 'Arm Length', min: 2, max: 20, step: 1 },
                  { key: 'thickness', label: 'Thickness', min: 1, max: 6, step: 0.5 },
                  { key: 'gap', label: 'Center Gap', min: 0, max: 14, step: 1 },
                ].map((ctrl) => (
                  <div key={ctrl.key} className="space-y-1">
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>{ctrl.label}</span>
                      <span className="font-mono">
                        {profile.crosshair[ctrl.key as 'size' | 'thickness' | 'gap']}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={ctrl.min}
                      max={ctrl.max}
                      step={ctrl.step}
                      value={
                        profile.crosshair[ctrl.key as 'size' | 'thickness' | 'gap']
                      }
                      onChange={(e) =>
                        onUpdateProfile({
                          crosshair: {
                            ...profile.crosshair,
                            [ctrl.key]: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full accent-cyan-500"
                    />
                  </div>
                ))}

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                    <span>Outline</span>
                    <input
                      type="checkbox"
                      checked={profile.crosshair.outline}
                      onChange={(e) =>
                        onUpdateProfile({
                          crosshair: {
                            ...profile.crosshair,
                            outline: e.target.checked,
                          },
                        })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                    <span>Center Dot</span>
                    <input
                      type="checkbox"
                      checked={profile.crosshair.dotCenter}
                      onChange={(e) =>
                        onUpdateProfile({
                          crosshair: {
                            ...profile.crosshair,
                            dotCenter: e.target.checked,
                          },
                        })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                    <span>Dynamic Spread</span>
                    <input
                      type="checkbox"
                      checked={profile.crosshair.dynamicSpread}
                      onChange={(e) =>
                        onUpdateProfile({
                          crosshair: {
                            ...profile.crosshair,
                            dynamicSpread: e.target.checked,
                          },
                        })
                      }
                      className="accent-cyan-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-slate-300">
                    <span>Color</span>
                    <input
                      type="color"
                      value={profile.crosshair.color}
                      onChange={(e) =>
                        onUpdateProfile({
                          crosshair: {
                            ...profile.crosshair,
                            color: e.target.value,
                          },
                        })
                      }
                      className="w-7 h-5 rounded bg-transparent border-0 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            )}

            {activeToolTab === 'scoreboard' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-300">
                    Custom Scoreboard
                  </span>
                  <button
                    onClick={() =>
                      onUpdateProfile({
                        scoreboard: {
                          ...profile.scoreboard,
                          enabled: !profile.scoreboard.enabled,
                        },
                      })
                    }
                    className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                      profile.scoreboard.enabled
                        ? 'bg-cyan-600 text-white'
                        : 'bg-white/8 text-slate-400'
                    }`}
                  >
                    {profile.scoreboard.enabled ? 'Visible' : 'Hidden'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-slate-400">
                    Scoreboard Title
                  </label>
                  <input
                    type="text"
                    value={profile.scoreboard.title}
                    onChange={(e) =>
                      onUpdateProfile({
                        scoreboard: {
                          ...profile.scoreboard,
                          title: e.target.value,
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#080A0F] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                  <span>Show Red Sidebar Numbers</span>
                  <input
                    type="checkbox"
                    checked={profile.scoreboard.showNumbers}
                    onChange={(e) =>
                      onUpdateProfile({
                        scoreboard: {
                          ...profile.scoreboard,
                          showNumbers: e.target.checked,
                        },
                      })
                    }
                    className="accent-cyan-500"
                  />
                </label>

                <div className="space-y-2 pt-2 border-t border-white/8">
                  <div className="text-xs font-medium text-slate-400">
                    Sidebar Entries
                  </div>
                  {profile.scoreboard.lines.map((line, idx) => (
                    <div key={idx} className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={line.label}
                        onChange={(e) => {
                          const nextLines = [...profile.scoreboard.lines];
                          nextLines[idx] = { ...line, label: e.target.value };
                          onUpdateProfile({
                            scoreboard: {
                              ...profile.scoreboard,
                              lines: nextLines,
                            },
                          });
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono rounded bg-[#080A0F] border border-white/10 text-slate-200"
                      />
                      <input
                        type="text"
                        value={line.value}
                        onChange={(e) => {
                          const nextLines = [...profile.scoreboard.lines];
                          nextLines[idx] = { ...line, value: e.target.value };
                          onUpdateProfile({
                            scoreboard: {
                              ...profile.scoreboard,
                              lines: nextLines,
                            },
                          });
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono rounded bg-[#080A0F] border border-white/10 text-cyan-300"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
