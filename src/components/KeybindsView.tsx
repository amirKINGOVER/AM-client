import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Keyboard, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { DEFAULT_KEYBINDS } from '../data/defaults.ts';
import type { ClientProfile, KeybindEntry } from '../types/client.ts';

interface KeybindsViewProps {
  profile: ClientProfile;
  onUpdateProfile: (patch: Partial<ClientProfile>) => Promise<void>;
}

function formatCombo(kb: KeybindEntry): string {
  const parts: string[] = [];
  if (kb.modifiers.ctrl) parts.push('Ctrl');
  if (kb.modifiers.shift) parts.push('Shift');
  if (kb.modifiers.alt) parts.push('Alt');
  parts.push(
    kb.keyCode
      .replace(/^Key/, '')
      .replace(/^Digit/, '')
      .replace('ShiftRight', 'R-Shift')
      .replace('ShiftLeft', 'L-Shift')
      .replace('AltLeft', 'L-Alt')
  );
  return parts.join(' + ');
}

function comboSignature(kb: KeybindEntry): string {
  return `${kb.modifiers.ctrl ? '1' : '0'}-${kb.modifiers.shift ? '1' : '0'}-${kb.modifiers.alt ? '1' : '0'}-${kb.keyCode}`;
}

export const KeybindsView: React.FC<KeybindsViewProps> = ({
  profile,
  onUpdateProfile,
}) => {
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [showAdd, setShowAdd] = useState(false);
  const [newAction, setNewAction] = useState('');
  const [newCategory, setNewCategory] =
    useState<KeybindEntry['category']>('Utility');

  const conflictMap = useMemo(() => {
    const counts = new Map<string, string[]>();
    for (const kb of profile.keybinds) {
      if (!kb.keyCode || kb.keyCode === 'Unbound') continue;
      const sig = comboSignature(kb);
      const list = counts.get(sig) || [];
      list.push(kb.action);
      counts.set(sig, list);
    }
    return counts;
  }, [profile.keybinds]);

  useEffect(() => {
    if (!recordingId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setRecordingId(null);
        return;
      }

      // Allow pure modifier keys only if they are right/left specific and released or standalone
      const isModifierOnly =
        e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.key === 'Meta';
      if (isModifierOnly && e.code !== 'ShiftRight' && e.code !== 'AltLeft') {
        return;
      }

      const nextKeybinds = profile.keybinds.map((kb) =>
        kb.id === recordingId
          ? {
              ...kb,
              keyCode: e.code,
              modifiers: {
                ctrl: isModifierOnly ? false : e.ctrlKey,
                shift: isModifierOnly ? false : e.shiftKey,
                alt: isModifierOnly ? false : e.altKey,
              },
            }
          : kb
      );
      setRecordingId(null);
      onUpdateProfile({ keybinds: nextKeybinds });
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [recordingId, profile.keybinds, onUpdateProfile]);

  const resetOne = (id: string) => {
    const next = profile.keybinds.map((kb) =>
      kb.id === id
        ? {
            ...kb,
            keyCode: kb.defaultKeyCode,
            modifiers: { ctrl: false, shift: false, alt: false },
          }
        : kb
    );
    onUpdateProfile({ keybinds: next });
  };

  const resetAll = () => {
    onUpdateProfile({ keybinds: structuredClone(DEFAULT_KEYBINDS) });
  };

  const registerCustomBind = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAction.trim()) return;
    const entry: KeybindEntry = {
      id: `kb_custom_${Date.now().toString(36)}`,
      action: newAction.trim(),
      category: newCategory,
      moduleId: null,
      keyCode: 'KeyK',
      modifiers: { ctrl: false, shift: false, alt: false },
      defaultKeyCode: 'KeyK',
    };
    onUpdateProfile({ keybinds: [...profile.keybinds, entry] });
    setNewAction('');
    setShowAdd(false);
  };

  const removeCustomBind = (id: string) => {
    onUpdateProfile({
      keybinds: profile.keybinds.filter((k) => k.id !== id),
    });
  };

  const totalConflicts = Array.from(conflictMap.values()).filter(
    (list) => list.length > 1
  ).length;

  const categories = ['All', 'Client', 'Movement', 'HUD', 'Combat', 'Utility'];
  const visibleBinds = profile.keybinds.filter(
    (kb) => categoryFilter === 'All' || kb.category === categoryFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Controls & Keybind Manager
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Assign keyboard shortcuts to client mods, detect overlapping
            bindings, and save per-profile control schemes.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Register Mod Keybind
          </button>
          <button
            onClick={resetAll}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#0E1119] hover:bg-[#161B28] text-slate-300 border border-white/10 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset All
          </button>
        </div>
      </div>

      {totalConflicts > 0 && (
        <div className="flex items-center gap-3 p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Detected {totalConflicts} conflicting key assignment(s). Rebind one
            of the highlighted shortcuts below to avoid overlapping triggers
            in-game.
          </span>
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={registerCustomBind}
          className="p-4 rounded-xl bg-[#0E1119] border border-white/10 flex flex-col sm:flex-row gap-3 items-end"
        >
          <div className="flex-1 w-full space-y-1">
            <label className="text-xs text-slate-400">
              Mod / Action Label
            </label>
            <input
              type="text"
              required
              value={newAction}
              onChange={(e) => setNewAction(e.target.value)}
              placeholder="e.g. Toggle Waypoints Overlay"
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="w-full sm:w-40 space-y-1">
            <label className="text-xs text-slate-400">Category</label>
            <select
              value={newCategory}
              onChange={(e) =>
                setNewCategory(e.target.value as KeybindEntry['category'])
              }
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white focus:outline-none focus:border-cyan-500"
            >
              <option value="Client">Client</option>
              <option value="Movement">Movement</option>
              <option value="HUD">HUD</option>
              <option value="Combat">Combat</option>
              <option value="Utility">Utility</option>
            </select>
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Add Binding
          </button>
        </form>
      )}

      {/* Category Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              categoryFilter === cat
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                : 'bg-[#0E1119] text-slate-400 hover:text-white border border-white/8'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Keybind Table */}
      <div className="rounded-xl bg-[#0E1119] border border-white/10 divide-y divide-white/6">
        {visibleBinds.map((kb) => {
          const isRecording = recordingId === kb.id;
          const sig = comboSignature(kb);
          const conflicts = (conflictMap.get(sig) || []).filter(
            (name) => name !== kb.action
          );
          const hasConflict = conflicts.length > 0;

          return (
            <div
              key={kb.id}
              className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <Keyboard className="w-4 h-4 text-slate-500 shrink-0" />
                  <span className="text-sm font-medium text-white">
                    {kb.action}
                  </span>
                  <span className="text-xs text-slate-500">{kb.category}</span>
                </div>

                {hasConflict && (
                  <div className="flex items-center gap-1.5 text-xs text-amber-300 mt-1 ml-6">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Conflicts with: {conflicts.join(', ')}</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5 shrink-0 ml-6 sm:ml-0">
                <button
                  onClick={() => setRecordingId(isRecording ? null : kb.id)}
                  className={`min-w-[136px] px-3.5 py-2 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                    isRecording
                      ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                      : hasConflict
                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-200 hover:border-amber-400'
                        : 'bg-[#080A0F] border-white/12 text-slate-100 hover:border-white/30'
                  }`}
                >
                  {isRecording ? 'Press any key...' : formatCombo(kb)}
                </button>

                <button
                  onClick={() => resetOne(kb.id)}
                  disabled={
                    kb.keyCode === kb.defaultKeyCode &&
                    !kb.modifiers.ctrl &&
                    !kb.modifiers.shift &&
                    !kb.modifiers.alt
                  }
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 disabled:opacity-30 transition-colors cursor-pointer"
                  title="Reset keybind"
                  aria-label={`Reset ${kb.action}`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>

                {kb.id.startsWith('kb_custom_') && (
                  <button
                    onClick={() => removeCustomBind(kb.id)}
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    title="Delete custom keybind"
                    aria-label={`Delete ${kb.action}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
