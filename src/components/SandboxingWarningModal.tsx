import React from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';

interface SandboxingWarningModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const SandboxingWarningModal: React.FC<SandboxingWarningModalProps> = ({
  open,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sandboxing-warning-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#0E1119] border border-amber-500/35 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/8 bg-amber-500/5">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
            <h2
              id="sandboxing-warning-title"
              className="text-base font-bold text-white"
            >
              Enable Sandboxing Beta?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/6 cursor-pointer"
            aria-label="Close warning dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm text-slate-300 leading-relaxed">
          <p>
            When <strong className="text-white">Sandboxing Beta</strong> is
            enabled, AM CLIENT statically inspects every{' '}
            <code className="text-cyan-300">.jar</code> mod you install, upload,
            or scan for suspicious behaviors such as token theft, hidden
            webhooks, OS command execution, or embedded executables. Flagged
            mods are automatically disabled (quarantined as{' '}
            <code className="text-amber-300">.jar.disabled</code>).
          </p>

          <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-amber-100 leading-relaxed">
              <div className="font-semibold text-amber-200">
                Beta False-Positive Warning
              </div>
              <p>
                Because automated heuristic scanning is still in Beta,{' '}
                <strong>
                  it may occasionally flag or block legitimate, trusted mods
                </strong>{' '}
                that use reflection, networking, or update checkers. If a safe mod
                is blocked by mistake, you can click{' '}
                <strong className="text-white">Trust &amp; Allow</strong> in the
                Mod Browser or Modpack Settings at any time.
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-400">
            Note: Sandboxing Beta provides an extra layer of local screening and
            does not replace downloading mods from trusted sources.
          </p>
        </div>

        <div className="px-6 py-4 border-t border-white/8 bg-[#0A0D14] flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[#080A0F] bg-amber-400 hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            I Understand, Enable Sandboxing Beta
          </button>
        </div>
      </div>
    </div>
  );
};
