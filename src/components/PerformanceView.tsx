import React, { useEffect, useState } from 'react';
import { Activity, Cpu, Gauge, MemoryStick } from 'lucide-react';
import type { ClientProfile, PerformanceConfig, SystemMetrics } from '../types/client.ts';

interface PerformanceViewProps {
  profile: ClientProfile;
  systemMetrics: SystemMetrics | null;
  onUpdateProfile: (patch: Partial<ClientProfile>) => Promise<void>;
}

export const PerformanceView: React.FC<PerformanceViewProps> = ({
  profile,
  systemMetrics,
  onUpdateProfile,
}) => {
  const [liveFps, setLiveFps] = useState(60);
  const [frameHistory, setFrameHistory] = useState<number[]>([]);
  const [jsHeapMb, setJsHeapMb] = useState<number | null>(null);

  // Real browser requestAnimationFrame FPS & JS heap monitor
  useEffect(() => {
    let rafId = 0;
    let frames = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      frames++;
      if (now - lastTime >= 500) {
        const fps = Math.round((frames * 1000) / (now - lastTime));
        setLiveFps(fps);
        setFrameHistory((prev) => [...prev.slice(-29), fps]);
        frames = 0;
        lastTime = now;

        const perfMem = (
          performance as unknown as {
            memory?: { usedJSHeapSize: number };
          }
        ).memory;
        if (perfMem) {
          setJsHeapMb(Math.round(perfMem.usedJSHeapSize / (1024 * 1024)));
        }
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const updatePerf = (patch: Partial<PerformanceConfig>) => {
    onUpdateProfile({
      performance: { ...profile.performance, ...patch },
    });
  };

  const perf = profile.performance;
  const maxHist = Math.max(60, ...frameHistory);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">
          Performance & Render Engine
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Sodium-inspired chunk culling, entity distance scaling, JVM heap
          allocation, and frame pacing controls synced directly to{' '}
          <code className="text-slate-300">options.txt</code> and the interactive
          viewport.
        </p>
      </div>

      {/* Real-time Telemetry Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Measured Viewport Frame Rate</span>
            <Gauge className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold text-white font-mono tabular-nums">
            {liveFps} FPS
          </div>
          <div className="flex items-end gap-1 h-8 pt-1">
            {frameHistory.map((val, i) => (
              <div
                key={i}
                className="flex-1 rounded-t bg-cyan-500/60"
                style={{
                  height: `${Math.max(15, Math.round((val / maxHist) * 100))}%`,
                }}
              />
            ))}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Host System Memory</span>
            <MemoryStick className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-2xl font-bold text-white font-mono tabular-nums">
            {systemMetrics
              ? `${(systemMetrics.usedMemoryMb / 1024).toFixed(1)} / ${(systemMetrics.totalMemoryMb / 1024).toFixed(1)} GB`
              : 'Reading...'}
          </div>
          <p className="text-xs text-slate-400 font-mono tabular-nums">
            JVM -Xmx Cap: {profile.ramMb} MB
            {jsHeapMb !== null ? ` · UI Heap: ${jsHeapMb} MB` : ''}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1119] border border-white/8 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Processor & Thread Budget</span>
            <Cpu className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-lg font-semibold text-white truncate">
            {systemMetrics ? `${systemMetrics.cpuCount} Logical Cores` : 'Reading...'}
          </div>
          <p className="text-xs text-slate-400 truncate">
            {systemMetrics ? systemMetrics.cpuModel : 'Detecting hardware...'}
          </p>
        </div>
      </div>

      {/* Video & Optimization Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-5">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">
              Chunk & Entity Pipeline
            </h2>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Render Distance</span>
                <span className="font-mono text-cyan-300 tabular-nums">
                  {perf.renderDistance} chunks
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={32}
                step={1}
                value={perf.renderDistance}
                onChange={(e) =>
                  updatePerf({ renderDistance: Number(e.target.value) })
                }
                className="w-full accent-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Simulation Distance</span>
                <span className="font-mono text-cyan-300 tabular-nums">
                  {perf.simulationDistance} chunks
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={32}
                step={1}
                value={perf.simulationDistance}
                onChange={(e) =>
                  updatePerf({ simulationDistance: Number(e.target.value) })
                }
                className="w-full accent-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Entity Render Distance</span>
                <span className="font-mono text-violet-300 tabular-nums">
                  {perf.entityDistance}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={500}
                step={25}
                value={perf.entityDistance}
                onChange={(e) =>
                  updatePerf({ entityDistance: Number(e.target.value) })
                }
                className="w-full accent-violet-500"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Max Framerate Cap</span>
                <span className="font-mono text-violet-300 tabular-nums">
                  {perf.maxFps >= 260 ? 'Unlimited' : `${perf.maxFps} FPS`}
                </span>
              </div>
              <input
                type="range"
                min={30}
                max={260}
                step={10}
                value={perf.maxFps}
                onChange={(e) =>
                  updatePerf({ maxFps: Number(e.target.value) })
                }
                className="w-full accent-violet-500"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">
                  Chunk Builder Threads
                </span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {perf.chunkUpdateThreads} threads
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={16}
                step={1}
                value={perf.chunkUpdateThreads}
                onChange={(e) =>
                  updatePerf({ chunkUpdateThreads: Number(e.target.value) })
                }
                className="w-full accent-blue-500"
              />
            </div>
          </div>
        </div>

        <div className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-5">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <MemoryStick className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold text-white">
              Quality & JVM Allocation
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Graphics Quality</label>
              <select
                value={perf.graphicsQuality}
                onChange={(e) =>
                  updatePerf({
                    graphicsQuality: e.target.value as PerformanceConfig['graphicsQuality'],
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
              >
                <option value="fast">Fast</option>
                <option value="fancy">Fancy</option>
                <option value="fabulous">Fabulous!</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Smooth Lighting</label>
              <select
                value={perf.smoothLighting}
                onChange={(e) =>
                  updatePerf({
                    smoothLighting: e.target.value as PerformanceConfig['smoothLighting'],
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
              >
                <option value="off">Off</option>
                <option value="minimum">Minimum</option>
                <option value="maximum">Maximum</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Particles</label>
              <select
                value={perf.particles}
                onChange={(e) =>
                  updatePerf({
                    particles: e.target.value as PerformanceConfig['particles'],
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white"
              >
                <option value="all">All</option>
                <option value="decreased">Decreased</option>
                <option value="minimal">Minimal</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">
                Profile RAM ({profile.ramMb} MB)
              </label>
              <input
                type="range"
                min={2048}
                max={16384}
                step={512}
                value={profile.ramMb}
                onChange={(e) =>
                  onUpdateProfile({ ramMb: Number(e.target.value) })
                }
                className="w-full accent-violet-500 mt-2"
              />
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/8 text-xs">
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>
                Entity Culling (Skip occluded off-screen entity passes)
              </span>
              <input
                type="checkbox"
                checked={perf.entityCulling}
                onChange={(e) =>
                  updatePerf({ entityCulling: e.target.checked })
                }
                className="accent-cyan-500"
              />
            </label>

            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Vertical Sync (VSync)</span>
              <input
                type="checkbox"
                checked={perf.vsync}
                onChange={(e) => updatePerf({ vsync: e.target.checked })}
                className="accent-cyan-500"
              />
            </label>

            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Distance Fog Optimization</span>
              <input
                type="checkbox"
                checked={perf.alwaysOnTopFog}
                onChange={(e) =>
                  updatePerf({ alwaysOnTopFog: e.target.checked })
                }
                className="accent-cyan-500"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
