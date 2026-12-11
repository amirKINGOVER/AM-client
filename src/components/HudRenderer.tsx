import React from 'react';
import type {
  CrosshairConfig,
  HudElementConfig,
  HudModuleId,
  ScoreboardCustomConfig,
} from '../types/client.ts';

export interface LiveHudTelemetry {
  fps: number;
  frameTimeMs: number;
  lmbCps: number;
  rmbCps: number;
  pressedKeys: {
    w: boolean;
    a: boolean;
    s: boolean;
    d: boolean;
    space: boolean;
    lmb: boolean;
    rmb: boolean;
  };
  coords: { x: number; y: number; z: number; yaw: number; biome: string };
  usedRamMb: number;
  maxRamMb: number;
  sprintActive: boolean;
  zoomActive: boolean;
  fullbrightActive: boolean;
}

interface HudRendererProps {
  hudElements: HudElementConfig[];
  crosshair: CrosshairConfig;
  scoreboard: ScoreboardCustomConfig;
  guiScale: number; // 0..4
  telemetry: LiveHudTelemetry;
  editable?: boolean;
  selectedId?: HudModuleId | null;
  onSelectElement?: (id: HudModuleId) => void;
  onDragStartElement?: (id: HudModuleId, e: React.PointerEvent) => void;
}

function getCardinal(yaw: number): string {
  const norm = ((yaw % 360) + 360) % 360;
  if (norm >= 315 || norm < 45) return 'S (+Z)';
  if (norm >= 45 && norm < 135) return 'W (-X)';
  if (norm >= 135 && norm < 225) return 'N (-Z)';
  return 'E (+X)';
}

export const CrosshairSvg: React.FC<{
  config: CrosshairConfig;
  isClicking?: boolean;
}> = ({ config, isClicking = false }) => {
  if (!config.enabled) return null;
  const spread = config.dynamicSpread && isClicking ? 3 : 0;
  const gap = config.gap + spread;
  const size = config.size;
  const half = 32;
  const t = config.thickness;

  return (
    <svg
      width={64}
      height={64}
      viewBox="0 0 64 64"
      className="pointer-events-none select-none"
      style={{
        filter: config.outline
          ? 'drop-shadow(0 0 1px rgba(0,0,0,0.95)) drop-shadow(0 0 1px rgba(0,0,0,0.95))'
          : undefined,
      }}
    >
      {config.style === 'cross' && (
        <g fill={config.color}>
          <rect x={half - t / 2} y={half - gap - size} width={t} height={size} />
          <rect x={half - t / 2} y={half + gap} width={t} height={size} />
          <rect x={half - gap - size} y={half - t / 2} width={size} height={t} />
          <rect x={half + gap} y={half - t / 2} width={size} height={t} />
        </g>
      )}

      {config.style === 't-shape' && (
        <g fill={config.color}>
          <rect x={half - t / 2} y={half + gap} width={t} height={size} />
          <rect x={half - gap - size} y={half - t / 2} width={size} height={t} />
          <rect x={half + gap} y={half - t / 2} width={size} height={t} />
        </g>
      )}

      {config.style === 'circle' && (
        <circle
          cx={half}
          cy={half}
          r={Math.max(4, gap + size * 0.6)}
          fill="none"
          stroke={config.color}
          strokeWidth={t}
        />
      )}

      {config.style === 'chevron' && (
        <polyline
          points={`${half - size},${half + size * 0.6} ${half},${half - size * 0.4} ${half + size},${half + size * 0.6}`}
          fill="none"
          stroke={config.color}
          strokeWidth={t}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {(config.style === 'dot' || config.dotCenter) && (
        <rect
          x={half - Math.max(1, t / 2)}
          y={half - Math.max(1, t / 2)}
          width={Math.max(2, t)}
          height={Math.max(2, t)}
          fill={config.color}
        />
      )}
    </svg>
  );
};

export const HudRenderer: React.FC<HudRendererProps> = ({
  hudElements,
  crosshair,
  scoreboard,
  guiScale,
  telemetry,
  editable = false,
  selectedId = null,
  onSelectElement,
  onDragStartElement,
}) => {
  const guiFactor =
    guiScale === 0
      ? 1
      : guiScale === 1
        ? 0.8
        : guiScale === 2
          ? 1
          : guiScale === 3
            ? 1.15
            : 1.3;

  const renderModuleContent = (el: HudElementConfig) => {
    const textShadow = el.textShadow
      ? '1px 1px 0px rgba(0,0,0,0.85)'
      : undefined;

    switch (el.id) {
      case 'fps':
        return (
          <div
            className="px-2.5 py-1.5 font-mono text-xs tabular-nums whitespace-nowrap"
            style={{ textShadow }}
          >
            <span className="font-bold" style={{ color: el.accentColor }}>
              {telemetry.fps}
            </span>{' '}
            <span className="text-slate-200">FPS</span>
            {!el.compact && (
              <span className="text-slate-400 ml-2">
                {telemetry.frameTimeMs.toFixed(1)} ms
              </span>
            )}
          </div>
        );

      case 'cps':
        return (
          <div
            className="px-2.5 py-1.5 font-mono text-xs tabular-nums whitespace-nowrap"
            style={{ textShadow }}
          >
            <span className="font-bold" style={{ color: el.accentColor }}>
              {telemetry.lmbCps}
            </span>
            <span className="text-slate-400 mx-1">|</span>
            <span className="font-bold" style={{ color: el.accentColor }}>
              {telemetry.rmbCps}
            </span>{' '}
            <span className="text-slate-200">CPS</span>
          </div>
        );

      case 'coordinates':
        return (
          <div
            className="px-2.5 py-1.5 font-mono text-xs tabular-nums space-y-0.5 whitespace-nowrap"
            style={{ textShadow }}
          >
            <div className="flex items-center gap-2">
              <span style={{ color: el.accentColor }} className="font-bold">
                XYZ
              </span>
              <span className="text-slate-100">
                {Math.round(telemetry.coords.x)} /{' '}
                {Math.round(telemetry.coords.y)} /{' '}
                {Math.round(telemetry.coords.z)}
              </span>
            </div>
            {!el.compact && (
              <div className="text-[11px] text-slate-300">
                Facing {getCardinal(telemetry.coords.yaw)} ·{' '}
                {telemetry.coords.biome}
              </div>
            )}
          </div>
        );

      case 'memory':
        return (
          <div
            className="px-2.5 py-1.5 font-mono text-xs tabular-nums whitespace-nowrap"
            style={{ textShadow }}
          >
            <span style={{ color: el.accentColor }} className="font-bold">
              MEM
            </span>{' '}
            <span className="text-slate-100">
              {telemetry.usedRamMb} / {telemetry.maxRamMb} MB
            </span>
          </div>
        );

      case 'keystrokes': {
        const keyCls = (active: boolean) =>
          `flex items-center justify-center rounded text-[11px] font-mono font-bold transition-colors ${
            active
              ? 'text-black'
              : 'bg-black/45 text-slate-100 border border-white/10'
          }`;
        return (
          <div className="p-1.5 space-y-1 select-none" style={{ textShadow }}>
            <div className="grid grid-cols-3 gap-1 w-[108px]">
              <div />
              <div
                className={`h-8 ${keyCls(telemetry.pressedKeys.w)}`}
                style={
                  telemetry.pressedKeys.w
                    ? { backgroundColor: el.accentColor }
                    : undefined
                }
              >
                W
              </div>
              <div />
              <div
                className={`h-8 ${keyCls(telemetry.pressedKeys.a)}`}
                style={
                  telemetry.pressedKeys.a
                    ? { backgroundColor: el.accentColor }
                    : undefined
                }
              >
                A
              </div>
              <div
                className={`h-8 ${keyCls(telemetry.pressedKeys.s)}`}
                style={
                  telemetry.pressedKeys.s
                    ? { backgroundColor: el.accentColor }
                    : undefined
                }
              >
                S
              </div>
              <div
                className={`h-8 ${keyCls(telemetry.pressedKeys.d)}`}
                style={
                  telemetry.pressedKeys.d
                    ? { backgroundColor: el.accentColor }
                    : undefined
                }
              >
                D
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1 w-[108px]">
              <div
                className={`h-7 ${keyCls(telemetry.pressedKeys.lmb)}`}
                style={
                  telemetry.pressedKeys.lmb
                    ? { backgroundColor: el.accentColor }
                    : undefined
                }
              >
                LMB {telemetry.lmbCps}
              </div>
              <div
                className={`h-7 ${keyCls(telemetry.pressedKeys.rmb)}`}
                style={
                  telemetry.pressedKeys.rmb
                    ? { backgroundColor: el.accentColor }
                    : undefined
                }
              >
                RMB {telemetry.rmbCps}
              </div>
            </div>
            <div
              className={`h-6 w-[108px] ${keyCls(telemetry.pressedKeys.space)}`}
              style={
                telemetry.pressedKeys.space
                  ? { backgroundColor: el.accentColor }
                  : undefined
              }
            >
              ───
            </div>
          </div>
        );
      }

      case 'armor': {
        const armorPieces = [
          { slot: 'Helm', pct: 94 },
          { slot: 'Chest', pct: 88 },
          { slot: 'Legs', pct: 91 },
          { slot: 'Boots', pct: 82 },
        ];
        return (
          <div
            className="px-2.5 py-2 font-mono text-[11px] tabular-nums space-y-1 min-w-[116px]"
            style={{ textShadow }}
          >
            {armorPieces.map((a) => (
              <div key={a.slot} className="flex items-center justify-between gap-3">
                <span className="text-slate-300">{a.slot}</span>
                <div className="flex items-center gap-1.5">
                  <div className="w-10 h-1.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${a.pct}%`,
                        backgroundColor: el.accentColor,
                      }}
                    />
                  </div>
                  <span className="text-slate-100">{a.pct}%</span>
                </div>
              </div>
            ))}
          </div>
        );
      }

      case 'potions': {
        const effects = [
          { name: 'Speed II', timer: '02:44', color: '#38bdf8' },
          { name: 'Strength I', timer: '01:18', color: '#f87171' },
          { name: 'Fire Res', timer: '06:52', color: '#fb923c' },
        ];
        return (
          <div
            className="px-2.5 py-2 font-mono text-[11px] tabular-nums space-y-1 min-w-[138px]"
            style={{ textShadow }}
          >
            {effects.map((ef) => (
              <div
                key={ef.name}
                className="flex items-center justify-between gap-3"
              >
                <span style={{ color: ef.color }} className="font-medium">
                  {ef.name}
                </span>
                <span className="text-slate-200">{ef.timer}</span>
              </div>
            ))}
          </div>
        );
      }

      case 'scoreboard': {
        if (!scoreboard.enabled) return null;
        return (
          <div
            className="px-3 py-2 font-mono text-[11px] tabular-nums min-w-[155px] space-y-1"
            style={{ textShadow }}
          >
            <div
              className="text-center font-bold tracking-wide pb-1 border-b border-white/10"
              style={{ color: el.accentColor }}
            >
              {scoreboard.title}
            </div>
            {scoreboard.lines.map((line, i) => (
              <div
                key={`${line.label}-${i}`}
                className="flex items-center justify-between gap-3"
              >
                <span className="text-slate-300">{line.label}</span>
                <span
                  style={{ color: line.color || '#f8fafc' }}
                  className="font-semibold"
                >
                  {line.value}
                  {scoreboard.showNumbers && (
                    <span className="text-rose-400 ml-2">{scoreboard.lines.length - i}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        );
      }
    }
  };

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden select-none">
      {/* Center Crosshair */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <CrosshairSvg
          config={crosshair}
          isClicking={telemetry.pressedKeys.lmb || telemetry.pressedKeys.rmb}
        />
      </div>

      {/* Sprint / Zoom / Fullbright status indicator */}
      {(telemetry.sprintActive ||
        telemetry.zoomActive ||
        telemetry.fullbrightActive) && (
        <div className="absolute bottom-14 left-3 px-2.5 py-1 rounded bg-black/55 text-[11px] font-mono text-cyan-300">
          {[
            telemetry.sprintActive ? '[Sprinting (Toggled)]' : '',
            telemetry.zoomActive ? '[Zoom 4.0x]' : '',
            telemetry.fullbrightActive ? '[Fullbright]' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </div>
      )}

      {/* Draggable HUD Modules */}
      {hudElements
        .filter((el) => el.enabled)
        .map((el) => {
          const isSelected = selectedId === el.id;
          return (
            <div
              key={el.id}
              onPointerDown={(e) => {
                if (!editable) return;
                e.stopPropagation();
                onSelectElement?.(el.id);
                onDragStartElement?.(el.id, e);
              }}
              style={{
                left: `${el.x}%`,
                top: `${el.y}%`,
                transform: `scale(${(el.scale * guiFactor).toFixed(3)})`,
                transformOrigin: 'top left',
                backgroundColor: el.showBackground
                  ? `rgba(8, 10, 15, ${el.bgOpacity})`
                  : 'transparent',
              }}
              className={`absolute rounded-md transition-shadow ${
                editable
                  ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
                  : 'pointer-events-none'
              } ${
                isSelected
                  ? 'ring-2 ring-cyan-400 shadow-lg shadow-cyan-500/20'
                  : editable
                    ? 'ring-1 ring-white/15 hover:ring-white/40'
                    : ''
              }`}
            >
              {renderModuleContent(el)}
            </div>
          );
        })}
    </div>
  );
};
