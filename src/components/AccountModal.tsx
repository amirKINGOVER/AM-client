import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import type { AccountSession, ClientAppState } from '../types/client.ts';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  account: AccountSession | null;
  accounts: AccountSession[];
  activeAccountId: string | null;
  microsoftOAuthConfigured: boolean;
  onStateUpdated: (nextState: ClientAppState) => void;
}

type ProviderTab = 'microsoft' | 'offline' | 'modrinth' | 'mojang';

function getProviderLabel(type: AccountSession['type']): string {
  switch (type) {
    case 'microsoft':
      return 'Microsoft Official';
    case 'modrinth':
      return 'Modrinth Account';
    case 'mojang_verified':
      return 'Mojang Verified';
    case 'offline':
    default:
      return 'Offline Account';
  }
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  account,
  accounts,
  activeAccountId,
  microsoftOAuthConfigured,
  onStateUpdated,
}) => {
  const [providerTab, setProviderTab] = useState<ProviderTab>('microsoft');
  const [offlineName, setOfflineName] = useState('');
  const [mojangName, setMojangName] = useState('');
  const [modrinthToken, setModrinthToken] = useState('');
  const [modrinthUsername, setModrinthUsername] = useState('');
  const [msRedirectInput, setMsRedirectInput] = useState('');
  const [msBrowserFlowStartedAt, setMsBrowserFlowStartedAt] = useState<number | null>(null);
  const [msBrowserAuthUrl, setMsBrowserAuthUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarTargetId, setAvatarTargetId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [deviceFlow, setDeviceFlow] = useState<{
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    interval: number;
  } | null>(null);

  useEffect(() => {
    if (!deviceFlow) return;
    const timer = setInterval(async () => {
      try {
        const res = await clientApi.pollMicrosoftDeviceCode(
          deviceFlow.deviceCode
        );
        if (res.status === 'authorized') {
          const fresh = await clientApi.getState();
          onStateUpdated(fresh);
          setDeviceFlow(null);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Microsoft authentication failed'
        );
        setDeviceFlow(null);
      }
    }, Math.max(deviceFlow.interval, 4) * 1000);

    return () => clearInterval(timer);
  }, [deviceFlow, onStateUpdated]);

  useEffect(() => {
    if (!msBrowserFlowStartedAt) return;
    const timer = setInterval(async () => {
      try {
        const status = await clientApi.getAuthStatus();
        const ev = status.lastMicrosoftAuth;
        if (ev && ev.at >= msBrowserFlowStartedAt) {
          if (ev.ok) {
            const fresh = await clientApi.getState();
            onStateUpdated(fresh);
            setMsBrowserFlowStartedAt(null);
            setMsBrowserAuthUrl(null);
            setMsRedirectInput('');
          } else if (ev.error) {
            setError(ev.error);
            setMsBrowserFlowStartedAt(null);
          }
        }
      } catch {
        // ignore transient poll failures
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [msBrowserFlowStartedAt, onStateUpdated]);

  if (!open) return null;

  const handleStartMicrosoftBrowserLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const { url } = await clientApi.getMicrosoftBrowserUrl();
      setMsBrowserAuthUrl(url);
      setMsBrowserFlowStartedAt(Date.now());
      window.open(url, '_blank', 'width=520,height=700');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to open Microsoft login'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteMicrosoftCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msRedirectInput.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const next = await clientApi.completeMicrosoftAuthCode(msRedirectInput);
      onStateUpdated(next);
      setMsRedirectInput('');
      setMsBrowserFlowStartedAt(null);
      setMsBrowserAuthUrl(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to verify Microsoft authorization code'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStartMicrosoftOAuth = async () => {
    setLoading(true);
    setError(null);
    try {
      const flow = await clientApi.startMicrosoftDeviceCode();
      setDeviceFlow({
        deviceCode: flow.device_code,
        userCode: flow.user_code,
        verificationUri: flow.verification_uri,
        interval: flow.interval,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to initiate Microsoft OAuth'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOfflineLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offlineName.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const next = await clientApi.loginOffline(offlineName);
      onStateUpdated(next);
      setOfflineName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Offline sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleModrinthLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modrinthToken.trim() && !modrinthUsername.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const next = await clientApi.loginModrinth({
        token: modrinthToken.trim() || undefined,
        username: modrinthUsername.trim() || undefined,
      });
      onStateUpdated(next);
      setModrinthToken('');
      setModrinthUsername('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Modrinth sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleMojangLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mojangName.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const next = await clientApi.verifyMojangUsername(mojangName);
      onStateUpdated(next);
      setMojangName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccount = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const next = await clientApi.switchActiveAccount(id);
      onStateUpdated(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch account');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAccount = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const next = await clientApi.deleteAccount(id);
      onStateUpdated(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove account');
    } finally {
      setLoading(false);
    }
  };

  const handlePickAvatar = (id: string) => {
    setAvatarTargetId(id);
    fileInputRef.current?.click();
  };

  const handleAvatarFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = avatarTargetId;
    e.target.value = '';
    if (!file || !targetId) return;

    if (file.size > 2 * 1024 * 1024) {
      setError('Profile photo must be smaller than 2 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setLoading(true);
      setError(null);
      try {
        const next = await clientApi.updateAccountAvatar(targetId, dataUrl);
        onStateUpdated(next);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to update profile photo'
        );
      } finally {
        setLoading(false);
        setAvatarTargetId(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetAvatar = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const next = await clientApi.updateAccountAvatar(id, null);
      onStateUpdated(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset photo');
    } finally {
      setLoading(false);
    }
  };

  const handleLogoutActive = async () => {
    setLoading(true);
    try {
      const res = await clientApi.logout();
      onStateUpdated(res.state);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleAvatarFileSelected}
      />

      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-[#10131C] border border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/8 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            <h2
              id="account-modal-title"
              className="text-lg font-semibold text-white"
            >
              Accounts Manager ({accounts.length})
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close account modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          {error && (
            <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200 leading-relaxed">
              {error}
            </div>
          )}

          {/* Saved Multi-Account Switcher */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Users className="w-3.5 h-3.5 text-cyan-400" />
                <span>Saved Accounts</span>
              </div>
              {account && (
                <button
                  onClick={handleLogoutActive}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3 h-3" />
                  Deactivate Session
                </button>
              )}
            </div>

            {accounts.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#161B28] border border-white/8 text-xs text-slate-300 leading-relaxed">
                No accounts added yet. Add a Microsoft, Offline, Modrinth, or
                Mojang account below — you can save multiple accounts and switch
                between them at any time.
              </div>
            ) : (
              <div className="divide-y divide-white/6 rounded-lg border border-white/8 bg-[#141926]">
                {accounts.map((acc) => {
                  const isActive = acc.id === activeAccountId;
                  const avatarSrc = acc.customAvatarUrl || acc.skinUrl;
                  return (
                    <div
                      key={acc.id}
                      className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isActive ? 'bg-cyan-500/[0.06]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={avatarSrc}
                          alt={`${acc.username} avatar`}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-lg bg-slate-800 object-cover shrink-0 border border-white/15"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-white truncate">
                              {acc.username}
                            </span>
                            {isActive && (
                              <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                            )}
                          </div>
                          <div className="text-xs text-slate-400 truncate">
                            {getProviderLabel(acc.type)}
                            {acc.modrinthRole ? ` · ${acc.modrinthRole}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">
                            {acc.uuid}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handlePickAvatar(acc.id)}
                          disabled={loading}
                          title="Change account photo"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Camera className="w-3.5 h-3.5 text-cyan-400" />
                          Photo
                        </button>

                        {acc.customAvatarUrl && (
                          <button
                            onClick={() => handleResetAvatar(acc.id)}
                            disabled={loading}
                            title="Reset to default avatar"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-amber-200 bg-white/5 hover:bg-amber-500/10 border border-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reset
                          </button>
                        )}

                        {isActive ? (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-cyan-300 bg-cyan-500/15 border border-cyan-500/30 whitespace-nowrap shrink-0">
                            <Check className="w-3.5 h-3.5" />
                            Active
                          </span>
                        ) : (
                          <button
                            onClick={() => handleSwitchAccount(acc.id)}
                            disabled={loading}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Switch
                          </button>
                        )}

                        <button
                          onClick={() => handleDeleteAccount(acc.id)}
                          disabled={loading}
                          title={`Delete ${acc.username}`}
                          aria-label={`Delete ${acc.username}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-white/10 transition-colors cursor-pointer shrink-0"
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

          {/* Add New Account Provider Selector */}
          <div className="space-y-4 pt-4 border-t border-white/8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-violet-400" />
                <h3 className="text-sm font-semibold text-white">
                  Add Account
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0B0E16] border border-white/10">
                {(
                  [
                    { id: 'microsoft', label: 'Microsoft' },
                    { id: 'offline', label: 'Offline' },
                    { id: 'modrinth', label: 'Modrinth' },
                    { id: 'mojang', label: 'Mojang Lookup' },
                  ] as Array<{ id: ProviderTab; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setProviderTab(tab.id);
                      setError(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      providerTab === tab.id
                        ? 'bg-violet-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {providerTab === 'microsoft' && (
              <div className="p-4 rounded-lg bg-[#141926] border border-white/8 space-y-4">
                <div>
                  <div className="text-sm font-semibold text-white">
                    Official Microsoft Minecraft Account (OAuth 2.0)
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Sign in with your real Microsoft / Xbox Live account that owns Minecraft Java Edition for multiplayer servers, official skins, and auto-refreshing sessions.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleStartMicrosoftBrowserLogin}
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    Sign in with Microsoft (Official)
                  </button>

                  {microsoftOAuthConfigured && !deviceFlow && (
                    <button
                      type="button"
                      onClick={handleStartMicrosoftOAuth}
                      disabled={loading}
                      className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium bg-[#181E2E] hover:bg-[#1F273B] text-slate-200 border border-white/10 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Use Device Code
                    </button>
                  )}
                </div>

                {msBrowserFlowStartedAt && (
                  <form
                    onSubmit={handleCompleteMicrosoftCode}
                    className="p-3.5 rounded-lg bg-[#0D1018] border border-cyan-500/30 space-y-2.5"
                  >
                    <div className="text-xs text-slate-300 leading-relaxed">
                      In the Desktop app, sign in inside the Microsoft window and it completes automatically. If signing in via web browser, paste the final redirect URL (<code className="text-cyan-300">https://login.live.com/oauth20_desktop.srf?code=...</code>) below:
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={msRedirectInput}
                        onChange={(e) => setMsRedirectInput(e.target.value)}
                        placeholder="Paste redirect URL or ?code=..."
                        className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#080A0F] border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                      />
                      <button
                        type="submit"
                        disabled={loading || !msRedirectInput.trim()}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Verify Code
                      </button>
                    </div>
                    {msBrowserAuthUrl && (
                      <a
                        href={msBrowserAuthUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300"
                      >
                        Re-open Microsoft Login Page
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </form>
                )}

                {deviceFlow && (
                  <div className="p-4 rounded-lg bg-[#0D1018] border border-cyan-500/30 space-y-3">
                    <div className="text-xs text-slate-300">
                      Open the Microsoft verification page and enter this
                      one-time code:
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <code className="px-3 py-2 rounded bg-black/50 text-cyan-300 font-mono text-lg font-bold tracking-wider">
                        {deviceFlow.userCode}
                      </code>
                      <a
                        href={deviceFlow.verificationUri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-xs font-medium transition-colors"
                      >
                        Open Microsoft Login
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <p className="text-xs text-slate-400">
                      Waiting for browser confirmation...
                    </p>
                  </div>
                )}
              </div>
            )}

            {providerTab === 'offline' && (
              <form
                onSubmit={handleOfflineLogin}
                className="p-4 rounded-lg bg-[#141926] border border-white/8 space-y-3"
              >
                <div>
                  <div className="text-sm font-semibold text-white">
                    Offline Player Account
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Play immediately with any username using deterministic
                    OfflinePlayer UUIDv3 without requiring a Microsoft license.
                  </p>
                </div>
                <div className="flex gap-2.5">
                  <input
                    type="text"
                    value={offlineName}
                    onChange={(e) => setOfflineName(e.target.value)}
                    placeholder="Enter username (3–16 characters)"
                    maxLength={16}
                    className="flex-1 px-3.5 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="submit"
                    disabled={loading || offlineName.trim().length < 3}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <WifiOff className="w-4 h-4" />
                    Add Offline Account
                  </button>
                </div>
              </form>
            )}

            {providerTab === 'modrinth' && (
              <form
                onSubmit={handleModrinthLogin}
                className="p-4 rounded-lg bg-[#141926] border border-white/8 space-y-3"
              >
                <div>
                  <div className="text-sm font-semibold text-white">
                    Modrinth Account
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Sign in with a Modrinth Personal Access Token (stored only
                    on the local server) or verify by your Modrinth username.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={modrinthUsername}
                    onChange={(e) => setModrinthUsername(e.target.value)}
                    placeholder="Modrinth Username (optional if using PAT)"
                    className="px-3.5 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="password"
                    value={modrinthToken}
                    onChange={(e) => setModrinthToken(e.target.value)}
                    placeholder="Personal Access Token (mrp_...)"
                    className="px-3.5 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <a
                    href="https://modrinth.com/settings/pats"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300"
                  >
                    Create Modrinth Token
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="submit"
                    disabled={
                      loading ||
                      (!modrinthToken.trim() && !modrinthUsername.trim())
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Connect Modrinth
                  </button>
                </div>
              </form>
            )}

            {providerTab === 'mojang' && (
              <form
                onSubmit={handleMojangLookup}
                className="p-4 rounded-lg bg-[#141926] border border-white/8 space-y-3"
              >
                <div>
                  <div className="text-sm font-semibold text-white">
                    Mojang Java Profile Lookup
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Fetches your live Minecraft UUID and skin texture from
                    api.mojang.com.
                  </p>
                </div>
                <div className="flex gap-2.5">
                  <input
                    type="text"
                    value={mojangName}
                    onChange={(e) => setMojangName(e.target.value)}
                    placeholder="Enter Minecraft username (e.g. Notch)"
                    maxLength={16}
                    className="flex-1 px-3.5 py-2 text-sm rounded-lg bg-[#080A0F] border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                  />
                  <button
                    type="submit"
                    disabled={loading || mojangName.trim().length < 3}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Verify Profile
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
