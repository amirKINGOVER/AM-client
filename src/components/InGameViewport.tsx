import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Sliders, X } from 'lucide-react';
import type { ClientProfile, KeybindEntry } from '../types/client.ts';
import { HudRenderer, type LiveHudTelemetry } from './HudRenderer.tsx';

interface InGameViewportProps {
  profile: ClientProfile;
  onUpdateProfile: (patch: Partial<ClientProfile>) => Promise<void>;
  onExit: () => void;
}

interface VoxelBlock {
  x: number;
  y: number;
  z: number;
  color: string;
  isEntity?: boolean;
  label?: string;
}

const WORLD_BLOCKS: VoxelBlock[] = (() => {
  const blocks: VoxelBlock[] = [];
  // Obsidian & basalt arena pillars
  for (let x = -18; x <= 18; x += 6) {
    for (let z = -18; z <= 18; z += 6) {
      if (Math.abs(x) < 6 && Math.abs(z) < 6) continue;
      const height = ((Math.abs(x) + Math.abs(z)) % 4) + 2;
      for (let y = 0; y < height; y++) {
        blocks.push({
          x,
          y,
          z,
          color: y === height - 1 ? '#06b6d4' : '#1e293b',
        });
      }
    }
  }
  // Entities (test dummies / crystal targets)
  blocks.push({ x: 0, y: 1, z: -8, color: '#8b5cf6', isEntity: true, label: 'Target Dummy' });
  blocks.push({ x: 5, y: 1, z: -11, color: '#3b82f6', isEntity: true, label: 'Armor Stand' });
  blocks.push({ x: -6, y: 1, z: -12, color: '#22d3ee', isEntity: true, label: 'End Crystal' });
  return blocks;
})();

function matchesKeybind(e: KeyboardEvent, kb: KeybindEntry | undefined): boolean {
  if (!kb) return false;
  if (e.code !== kb.keyCode) return false;
  if (kb.modifiers.ctrl && !e.ctrlKey) return false;
  if (kb.modifiers.shift && !e.shiftKey) return false;
  if (kb.modifiers.alt && !e.altKey) return false;
  return true;
}

export const InGameViewport: React.FC<InGameViewportProps> = ({
  profile,
  onUpdateProfile,
  onExit,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inGameMenuOpen, setInGameMenuOpen] = useState(false);
  const [activeHotbar, setActiveHotbar] = useState(0);
  const [hitboxesVisible, setHitboxesVisible] = useState(
    profile.modules.find((m) => m.id === 'hitboxes')?.enabled ?? false
  );
  const [sprintActive, setSprintActive] = useState(
    profile.modules.find((m) => m.id === 'toggle_sprint')?.enabled ?? true
  );
  const [fullbrightActive, setFullbrightActive] = useState(
    profile.modules.find((m) => m.id === 'fullbright')?.enabled ?? false
  );
  const [zoomActive, setZoomActive] = useState(false);

  const playerRef = useRef({
    x: 0,
    y: 1.8,
    z: 6,
    vy: 0,
    yaw: 180,
    pitch: 0,
  });

  const keysRef = useRef({
    w: false,
    a: false,
    s: false,
    d: false,
    space: false,
    lmb: false,
    rmb: false,
  });

  const lmbClicksRef = useRef<number[]>([]);
  const rmbClicksRef = useRef<number[]>([]);
  const draggingLookRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });

  const [telemetry, setTelemetry] = useState<LiveHudTelemetry>({
    fps: 60,
    frameTimeMs: 16.6,
    lmbCps: 0,
    rmbCps: 0,
    pressedKeys: { ...keysRef.current },
    coords: { x: 0, y: 64, z: 6, yaw: 180, biome: 'Obsidian Arena' },
    usedRamMb: Math.round(profile.ramMb * 0.38),
    maxRamMb: profile.ramMb,
    sprintActive,
    zoomActive,
    fullbrightActive,
  });

  // Sync keybinds & movement keys
  useEffect(() => {
    const kbModMenu = profile.keybinds.find((k) => k.id === 'kb_mod_menu');
    const kbSprint = profile.keybinds.find((k) => k.id === 'kb_toggle_sprint');
    const kbZoom = profile.keybinds.find((k) => k.id === 'kb_zoom');
    const kbFullbright = profile.keybinds.find((k) => k.id === 'kb_fullbright');
    const kbHitboxes = profile.keybinds.find((k) => k.id === 'kb_hitboxes');

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setInGameMenuOpen((v) => !v);
        return;
      }

      if (matchesKeybind(e, kbModMenu)) {
        e.preventDefault();
        setInGameMenuOpen((v) => !v);
        return;
      }

      if (!e.repeat && matchesKeybind(e, kbSprint)) {
        setSprintActive((v) => !v);
      }
      if (matchesKeybind(e, kbZoom)) {
        setZoomActive(true);
      }
      if (!e.repeat && matchesKeybind(e, kbFullbright)) {
        setFullbrightActive((v) => !v);
      }
      if (!e.repeat && matchesKeybind(e, kbHitboxes)) {
        setHitboxesVisible((v) => !v);
      }

      if (e.code >= 'Digit1' && e.code <= 'Digit9') {
        setActiveHotbar(Number(e.code.replace('Digit', '')) - 1);
      }

      if (e.code === 'KeyW') keysRef.current.w = true;
      if (e.code === 'KeyA') keysRef.current.a = true;
      if (e.code === 'KeyS') keysRef.current.s = true;
      if (e.code === 'KeyD') keysRef.current.d = true;
      if (e.code === 'Space') {
        keysRef.current.space = true;
        if (playerRef.current.y <= 1.82) {
          playerRef.current.vy = 0.24;
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (matchesKeybind(e, kbZoom)) {
        setZoomActive(false);
      }
      if (e.code === 'KeyW') keysRef.current.w = false;
      if (e.code === 'KeyA') keysRef.current.a = false;
      if (e.code === 'KeyS') keysRef.current.s = false;
      if (e.code === 'KeyD') keysRef.current.d = false;
      if (e.code === 'Space') keysRef.current.space = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [profile.keybinds]);

  // Real 3D Voxel Render Loop + FPS & CPS Telemetry
  useEffect(() => {
    let rafId = 0;
    let lastRender = performance.now();
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    let currentFps = 60;
    let currentFrameMs = 16.6;

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);

      const minInterval =
        profile.performance.maxFps >= 260
          ? 0
          : 1000 / profile.performance.maxFps;
      const elapsed = now - lastRender;
      if (elapsed < minInterval) return;

      lastRender = now;
      fpsFrames++;
      if (now - fpsWindowStart >= 300) {
        currentFps = Math.round((fpsFrames * 1000) / (now - fpsWindowStart));
        currentFrameMs = (now - fpsWindowStart) / Math.max(1, fpsFrames);
        fpsFrames = 0;
        fpsWindowStart = now;
      }

      // Prune CPS windows (> 1000ms)
      lmbClicksRef.current = lmbClicksRef.current.filter((t) => now - t <= 1000);
      rmbClicksRef.current = rmbClicksRef.current.filter((t) => now - t <= 1000);

      // Update physics
      const p = playerRef.current;
      const speed = sprintActive ? 0.19 : 0.12;
      const rad = (p.yaw * Math.PI) / 180;
      const forwardX = -Math.sin(rad);
      const forwardZ = Math.cos(rad);
      const rightX = Math.cos(rad);
      const rightZ = Math.sin(rad);

      if (!inGameMenuOpen) {
        if (keysRef.current.w) {
          p.x += forwardX * speed;
          p.z += forwardZ * speed;
        }
        if (keysRef.current.s) {
          p.x -= forwardX * speed;
          p.z -= forwardZ * speed;
        }
        if (keysRef.current.a) {
          p.x -= rightX * speed;
          p.z -= rightZ * speed;
        }
        if (keysRef.current.d) {
          p.x += rightX * speed;
          p.z += rightZ * speed;
        }
        p.y += p.vy;
        p.vy -= 0.015;
        if (p.y < 1.8) {
          p.y = 1.8;
          p.vy = 0;
        }
      }

      // Draw 3D projected scene
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = (canvas.width = canvas.clientWidth);
          const h = (canvas.height = canvas.clientHeight);

          const brightnessBoost = fullbrightActive
            ? 1.45
            : Math.max(0.55, profile.minecraftSettings.gamma / 100);

          // Sky & Ground Gradient
          const horizonY = h / 2 + p.pitch * 3;
          const skyGrad = ctx.createLinearGradient(0, 0, 0, Math.max(1, horizonY));
          skyGrad.addColorStop(0, fullbrightActive ? '#1a2238' : '#070a14');
          skyGrad.addColorStop(1, fullbrightActive ? '#263554' : '#111827');
          ctx.fillStyle = skyGrad;
          ctx.fillRect(0, 0, w, Math.max(0, horizonY));

          const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
          groundGrad.addColorStop(0, fullbrightActive ? '#1e293b' : '#0d111a');
          groundGrad.addColorStop(1, '#06080c');
          ctx.fillStyle = groundGrad;
          ctx.fillRect(0, horizonY, w, h - horizonY);

          // FOV & Zoom projection
          const effectiveFov = zoomActive
            ? profile.minecraftSettings.fov / 4
            : profile.minecraftSettings.fov;
          const focal = (w / 2) / Math.tan(((effectiveFov * Math.PI) / 180) / 2);
          const maxRenderUnits = profile.performance.renderDistance * 3.5;
          const entityMaxUnits =
            (maxRenderUnits * profile.performance.entityDistance) / 100;

          const project = (wx: number, wy: number, wz: number) => {
            const dx = wx - p.x;
            const dy = wy - p.y;
            const dz = wz - p.z;
            const cosY = Math.cos(rad);
            const sinY = Math.sin(rad);
            const rx = dx * cosY + dz * sinY;
            const rz = -dx * sinY + dz * cosY;
            if (rz <= 0.35) return null;
            return {
              sx: w / 2 + (rx * focal) / rz,
              sy: horizonY - (dy * focal) / rz,
              rz,
            };
          };

          // Ground grid lines (culled by renderDistance)
          ctx.strokeStyle = `rgba(34, 211, 238, ${Math.min(0.22, 0.1 * brightnessBoost)})`;
          ctx.lineWidth = 1;
          for (let gx = -24; gx <= 24; gx += 3) {
            const a = project(gx, 0, -24);
            const b = project(gx, 0, 24);
            if (a && b && a.rz < maxRenderUnits) {
              ctx.beginPath();
              ctx.moveTo(a.sx, a.sy);
              ctx.lineTo(b.sx, b.sy);
              ctx.stroke();
            }
          }
          for (let gz = -24; gz <= 24; gz += 3) {
            const a = project(-24, 0, gz);
            const b = project(24, 0, gz);
            if (a && b && a.rz < maxRenderUnits) {
              ctx.beginPath();
              ctx.moveTo(a.sx, a.sy);
              ctx.lineTo(b.sx, b.sy);
              ctx.stroke();
            }
          }

          // Sort blocks back-to-front (painter's algorithm)
          const visible = WORLD_BLOCKS.map((blk) => {
            const proj = project(blk.x, blk.y + 0.5, blk.z);
            return { blk, proj };
          })
            .filter(
              (item): item is { blk: VoxelBlock; proj: NonNullable<ReturnType<typeof project>> } => {
                if (!item.proj) return false;
                if (item.proj.rz > maxRenderUnits) return false;
                if (item.blk.isEntity && profile.performance.entityCulling && item.proj.rz > entityMaxUnits) {
                  return false;
                }
                return true;
              }
            )
            .sort((a, b) => b.proj.rz - a.proj.rz);

          for (const { blk, proj } of visible) {
            const boxSize = Math.max(4, focal / proj.rz);
            const fogAlpha = profile.performance.alwaysOnTopFog
              ? Math.max(0.15, 1 - proj.rz / maxRenderUnits)
              : 1;

            ctx.save();
            ctx.globalAlpha = fogAlpha;
            ctx.fillStyle = blk.color;
            ctx.fillRect(
              proj.sx - boxSize / 2,
              proj.sy - boxSize / 2,
              boxSize,
              blk.isEntity ? boxSize * 1.8 : boxSize
            );

            ctx.strokeStyle = 'rgba(255,255,255,0.18)';
            ctx.lineWidth = 1;
            ctx.strokeRect(
              proj.sx - boxSize / 2,
              proj.sy - boxSize / 2,
              boxSize,
              blk.isEntity ? boxSize * 1.8 : boxSize
            );

            // F3+B Custom Hitbox Overlay
            if (blk.isEntity && hitboxesVisible) {
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.5;
              ctx.strokeRect(
                proj.sx - boxSize / 2 - 2,
                proj.sy - boxSize / 2 - 2,
                boxSize + 4,
                boxSize * 1.8 + 4
              );
              ctx.strokeStyle = '#ef4444';
              ctx.beginPath();
              ctx.moveTo(proj.sx - boxSize / 2, proj.sy - boxSize * 0.15);
              ctx.lineTo(proj.sx + boxSize / 2, proj.sy - boxSize * 0.15);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }

      setTelemetry({
        fps: currentFps,
        frameTimeMs: currentFrameMs,
        lmbCps: lmbClicksRef.current.length,
        rmbCps: rmbClicksRef.current.length,
        pressedKeys: { ...keysRef.current },
        coords: {
          x: p.x,
          y: 62 + p.y,
          z: p.z,
          yaw: p.yaw,
          biome: 'Obsidian Arena',
        },
        usedRamMb: Math.round(profile.ramMb * 0.41),
        maxRamMb: profile.ramMb,
        sprintActive,
        zoomActive,
        fullbrightActive,
      });
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [
    profile.performance,
    profile.minecraftSettings.fov,
    profile.minecraftSettings.gamma,
    profile.ramMb,
    sprintActive,
    zoomActive,
    fullbrightActive,
    hitboxesVisible,
    inGameMenuOpen,
  ]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (inGameMenuOpen) return;
    const now = performance.now();
    if (e.button === 0) {
      keysRef.current.lmb = true;
      lmbClicksRef.current.push(now);
      draggingLookRef.current = true;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
    } else if (e.button === 2) {
      keysRef.current.rmb = true;
      rmbClicksRef.current.push(now);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingLookRef.current || inGameMenuOpen) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    playerRef.current.yaw += dx * 0.28;
    playerRef.current.pitch = Math.max(
      -55,
      Math.min(55, playerRef.current.pitch + dy * 0.25)
    );
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.button === 0) {
      keysRef.current.lmb = false;
      draggingLookRef.current = false;
    } else if (e.button === 2) {
      keysRef.current.rmb = false;
    }
  };

  const toggleModuleInGame = (id: string) => {
    const nextModules = profile.modules.map((m) =>
      m.id === id ? { ...m, enabled: !m.enabled } : m
    );
    onUpdateProfile({ modules: nextModules });
  };

  const guiFactor =
    profile.minecraftSettings.guiScale === 0
      ? 1
      : 0.75 + profile.minecraftSettings.guiScale * 0.12;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#06080d] flex flex-col select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Top Viewport Control Strip */}
      <div className="h-11 px-4 bg-[#0B0E16]/95 border-b border-white/10 flex items-center justify-between gap-4 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-white/8 hover:bg-white/15 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Exit to Launcher
          </button>
          <span className="text-xs text-slate-400 hidden sm:inline">
            {profile.name} · MC {profile.mcVersion} · Fabric {profile.fabricVersion}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="hidden md:inline font-mono">
            Drag to Look · WASD Move · Space Jump · LMB/RMB Click Test · R-Shift Mod Menu
          </span>
          <button
            onClick={() => setInGameMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-violet-600/80 hover:bg-violet-500 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            Mod Menu
          </button>
        </div>
      </div>

      {/* Live 3D Canvas + HUD Layer */}
      <div
        className="relative flex-1 overflow-hidden cursor-crosshair"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        <HudRenderer
          hudElements={profile.hudElements}
          crosshair={profile.crosshair}
          scoreboard={profile.scoreboard}
          guiScale={profile.minecraftSettings.guiScale}
          telemetry={telemetry}
        />

        {/* Minecraft Hotbar */}
        <div
          className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 p-1 rounded bg-black/65 border border-white/15 pointer-events-auto"
          style={{ transform: `translateX(-50%) scale(${guiFactor})` }}
        >
          {Array.from({ length: 9 }).map((_, idx) => {
            const labels = ['Sword', 'Pick', 'Pearls', 'GApple', 'Blocks', 'Bow', 'Water', 'Axe', 'Food'];
            return (
              <button
                key={idx}
                onClick={() => setActiveHotbar(idx)}
                className={`w-10 h-10 rounded flex flex-col items-center justify-center text-[10px] font-mono transition-colors cursor-pointer ${
                  activeHotbar === idx
                    ? 'bg-cyan-500/25 border-2 border-cyan-300 text-white'
                    : 'bg-white/5 border border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <span className="text-[9px] opacity-60">{idx + 1}</span>
                <span>{labels[idx]}</span>
              </button>
            );
          })}
        </div>

        {/* In-Game Quick Mod Menu Overlay */}
        {inGameMenuOpen && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-30">
            <div className="w-full max-w-2xl rounded-xl bg-[#0E1119] border border-white/15 shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
                <span className="text-sm font-semibold text-white">
                  AM CLIENT 2.0 — In-Game Module Menu
                </span>
                <button
                  onClick={() => setInGameMenuOpen(false)}
                  className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[65vh] overflow-y-auto">
                {profile.modules.map((mod) => (
                  <button
                    key={mod.id}
                    onClick={() => toggleModuleInGame(mod.id)}
                    className={`p-3 rounded-lg border text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                      mod.enabled
                        ? 'bg-cyan-500/12 border-cyan-500/35 text-white'
                        : 'bg-[#141824] border-white/8 text-slate-400'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">
                        {mod.name}
                      </div>
                      <div className="text-[11px] opacity-75 capitalize">
                        {mod.category}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-mono ${
                        mod.enabled ? 'text-cyan-300' : 'text-slate-500'
                      }`}
                    >
                      {mod.enabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
