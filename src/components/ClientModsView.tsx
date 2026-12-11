import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Keyboard, Search, Sliders } from 'lucide-react';
import type {
  ClientModule,
  ClientModuleCategory,
  ClientProfile,
} from '../types/client.ts';

interface ClientModsViewProps {
  profile: ClientProfile;
  onUpdateProfile: (patch: Partial<ClientProfile>) => Promise<void>;
  onJumpToKeybinds: () => void;
}

const MODULE_CATEGORIES: Array<{ id: 'all' | ClientModuleCategory; label: string }> = [
  { id: 'all', label: 'All Modules' },
  { id: 'hud', label: 'HUD' },
  { id: 'movement', label: 'Movement' },
  { id: 'render', label: 'Render' },
  { id: 'combat', label: 'Combat' },
  { id: 'performance', label: 'Performance' },
  { id: 'utility', label: 'Utility' },
];

export const ClientModsView: React.FC<ClientModsViewProps> = ({
  profile,
  onUpdateProfile,
  onJumpToKeybinds,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | ClientModuleCategory>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const hasFabricApi = profile.mods.some(
    (m) => m.enabled && (m.slug === 'fabric-api' || m.projectId === 'P7dR8mSH')
  );

  const toggleModule = async (id: string) => {
    const nextModules = profile.modules.map((m) =>
      m.id === id ? { ...m, enabled: !m.enabled } : m
    );
    await onUpdateProfile({ modules: nextModules });
  };

  const updateModuleSetting = async (
    id: string,
    key: string,
    value: string | number | boolean
  ) => {
    const nextModules = profile.modules.map((m) =>
      m.id === id ? { ...m, settings: { ...m.settings, [key]: value } } : m
    );
    await onUpdateProfile({ modules: nextModules });
  };

  const filtered = profile.modules.filter((m) => {
    if (category !== 'all' && m.category !== category) return false;
    if (
      search.trim() &&
      !m.name.toLowerCase().includes(search.toLowerCase()) &&
      !m.description.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Built-In Client Modules
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Independent Fabric & Mixin client modules with persistent per-profile
            settings and keybind hooks.
          </p>
        </div>

        <button
          onClick={onJumpToKeybinds}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#0E1119] hover:bg-[#161B28] text-slate-200 border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Keyboard className="w-4 h-4 text-cyan-400" />
          Manage Keybinds
        </button>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search built-in client modules..."
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg bg-[#0E1119] border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {MODULE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setCategory(cat.id)}
              className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat.id
                  ? 'bg-violet-600 text-white'
                  : 'bg-[#0E1119] text-slate-400 hover:text-white border border-white/8'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((mod: ClientModule) => {
          const isExpanded = expandedId === mod.id;
          const boundKey = mod.keybindId
            ? profile.keybinds.find((k) => k.id === mod.keybindId)
            : null;

          return (
            <div
              key={mod.id}
              className={`rounded-xl border transition-colors ${
                mod.enabled
                  ? 'bg-[#0F1420] border-cyan-500/25'
                  : 'bg-[#0E1119] border-white/8'
              }`}
            >
              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-white truncate">
                        {mod.name}
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5">
                      <span className="capitalize">{mod.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">MC {mod.minMcVersion}+</span>
                      {mod.requiresFabricApi && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              hasFabricApi ? 'text-emerald-400' : 'text-amber-300'
                            }
                          >
                            {hasFabricApi
                              ? 'Fabric API Ready'
                              : 'Uses Fabric API'}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => toggleModule(mod.id)}
                    role="switch"
                    aria-checked={mod.enabled}
                    aria-label={`Toggle ${mod.name}`}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                      mod.enabled ? 'bg-cyan-500' : 'bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        mod.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                  {mod.description}
                </p>

                <div className="flex items-center justify-between pt-2 border-t border-white/6">
                  <div className="text-xs text-slate-400 font-mono">
                    {boundKey ? `Keybind: ${boundKey.keyCode}` : 'Always active when enabled'}
                  </div>

                  <button
                    onClick={() =>
                      setExpandedId(isExpanded ? null : mod.id)
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    Configure
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="px-5 pb-5 pt-3 border-t border-white/8 space-y-3 bg-[#0B0E16] rounded-b-xl">
                  {Object.entries(mod.settings).map(([key, val]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-4"
                    >
                      <label className="text-xs text-slate-300 capitalize">
                        {key.replace(/([A-Z])/g, ' $1').trim()}
                      </label>

                      {typeof val === 'boolean' ? (
                        <button
                          onClick={() =>
                            updateModuleSetting(mod.id, key, !val)
                          }
                          className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                            val
                              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/35'
                              : 'bg-white/5 text-slate-400 border border-white/10'
                          }`}
                        >
                          {val ? 'On' : 'Off'}
                        </button>
                      ) : typeof val === 'number' ? (
                        <input
                          type="number"
                          value={val}
                          onChange={(e) =>
                            updateModuleSetting(
                              mod.id,
                              key,
                              Number(e.target.value)
                            )
                          }
                          className="w-24 px-2.5 py-1 text-xs font-mono rounded bg-[#080A0F] border border-white/10 text-white text-right focus:outline-none focus:border-cyan-500"
                        />
                      ) : (
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            updateModuleSetting(mod.id, key, e.target.value)
                          }
                          className="w-36 px-2.5 py-1 text-xs font-mono rounded bg-[#080A0F] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
